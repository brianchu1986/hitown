-- ============================================================================
-- Hi!Town HT-AI01B: Durable Cross-Isolate AI Quotas, Concurrency & Spend Controls
-- Forward-only migration for Supabase project `fgbjokhxdhbrcdlxeuhw`.
--
-- Security & Privacy Guarantees:
-- - Persists ONLY minimal operational telemetry (zero raw prompts/transcripts/PII).
-- - Locked-down RLS: `authenticated` may SELECT own rows only; `anon` denied;
--   all mutations occur exclusively via `service_role` SECURITY DEFINER RPCs.
-- - Transaction-scoped advisory locks serialize concurrent cross-isolate requests.
-- - Auto-reaps abandoned concurrency leases so dead Worker isolates never lock users out.
-- - Cascades/cleans up usage rows automatically when a customer account is deleted.
-- ============================================================================

create table if not exists public.ai_discovery_usage (
  request_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null,
  provider text not null check (provider in ('deepseek', 'openai')),
  model text not null,
  status text not null check (
    status in ('reserved', 'completed', 'failed', 'timeout', 'aborted', 'abandoned')
  ),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0 check (estimated_cost_usd >= 0),
  tool_calls_count integer not null default 0 check (tool_calls_count >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz
);

create index if not exists idx_ai_discovery_usage_date_user
  on public.ai_discovery_usage (usage_date, user_id);

create index if not exists idx_ai_discovery_usage_date_status
  on public.ai_discovery_usage (usage_date, status);

create index if not exists idx_ai_discovery_usage_active_lease
  on public.ai_discovery_usage (user_id, expires_at)
  where status = 'reserved';

-- Lock down table privileges & RLS
alter table public.ai_discovery_usage enable row level security;

revoke all on table public.ai_discovery_usage from public, anon, authenticated;
grant select on table public.ai_discovery_usage to authenticated;
grant all on table public.ai_discovery_usage to service_role;

drop policy if exists ai_discovery_usage_select_own on public.ai_discovery_usage;
create policy ai_discovery_usage_select_own
  on public.ai_discovery_usage
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Automatic cleanup when consumer_profiles row is deleted via hitown_delete_consumer_account
-- (in addition to `references auth.users(id) on delete cascade`)
create or replace function public.hitown_cleanup_ai_usage_on_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.ai_discovery_usage where user_id = old.id;
  return old;
end;
$$;

revoke all on function public.hitown_cleanup_ai_usage_on_profile_delete() from public, anon, authenticated;

drop trigger if exists trg_cleanup_ai_usage_on_profile_delete on public.consumer_profiles;
create trigger trg_cleanup_ai_usage_on_profile_delete
  after delete on public.consumer_profiles
  for each row
  execute function public.hitown_cleanup_ai_usage_on_profile_delete();

-- ============================================================================
-- RPC 1: Atomic Pre-Flight Quota, Concurrency, Token & Spend Cap Reservation
-- ============================================================================
create or replace function public.hitown_reserve_ai_discovery_usage(
  p_request_id text,
  p_user_id uuid,
  p_provider text,
  p_model text,
  p_user_daily_limit integer default 10,
  p_global_daily_limit integer default 200,
  p_user_concurrency_limit integer default 1,
  p_global_daily_token_limit bigint default 500000,
  p_global_daily_spend_cap_usd numeric default 2.000000,
  p_lease_seconds integer default 45,
  p_now timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, timezone('utc', now()));
  v_today date := (v_now at time zone 'utc')::date;
  v_lease_secs integer := greatest(5, least(300, coalesce(p_lease_seconds, 45)));
  v_existing public.ai_discovery_usage%rowtype;
  v_user_active integer := 0;
  v_user_daily integer := 0;
  v_global_daily integer := 0;
  v_global_tokens bigint := 0;
  v_global_spend numeric(12, 6) := 0;
  v_earliest_expiry timestamptz;
  v_retry_after integer := 5;
begin
  if p_request_id is null or length(trim(p_request_id)) = 0 then
    raise exception 'request_id_required' using errcode = '22023';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required' using errcode = '22023';
  end if;
  if p_provider not in ('deepseek', 'openai') then
    raise exception 'invalid_provider' using errcode = '22023';
  end if;
  if p_model is null or length(trim(p_model)) = 0 then
    raise exception 'model_required' using errcode = '22023';
  end if;

  -- Serialize global daily budget checks & per-user concurrency across Cloudflare Worker isolates
  perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || v_today::text));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));

  -- Idempotency check on request_id
  select * into v_existing
  from public.ai_discovery_usage
  where request_id = p_request_id;

  if found then
    if v_existing.user_id <> p_user_id then
      raise exception 'request_id_conflict' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'allowed', true,
      'duplicate', true,
      'request_id', v_existing.request_id,
      'status', v_existing.status,
      'usage_date', v_existing.usage_date
    );
  end if;

  -- Reap abandoned reservations whose lease has expired so dead isolates never permanently block users
  update public.ai_discovery_usage
  set status = 'abandoned',
      completed_at = v_now
  where status = 'reserved'
    and expires_at <= v_now
    and (user_id = p_user_id or usage_date = v_today);

  -- 1. Per-user active concurrency cap
  select count(*)::integer, min(expires_at)
    into v_user_active, v_earliest_expiry
  from public.ai_discovery_usage
  where user_id = p_user_id
    and status = 'reserved'
    and expires_at > v_now;

  if v_user_active >= greatest(1, coalesce(p_user_concurrency_limit, 1)) then
    v_retry_after := greatest(
      1,
      ceil(extract(epoch from (coalesce(v_earliest_expiry, v_now + interval '10 seconds') - v_now)))::integer
    );
    return jsonb_build_object(
      'allowed', false,
      'reason', 'USER_CONCURRENCY_LIMIT',
      'retry_after_seconds', v_retry_after,
      'user_active', v_user_active
    );
  end if;

  -- 2. Per-user daily request cap
  select count(*)::integer
    into v_user_daily
  from public.ai_discovery_usage
  where usage_date = v_today
    and user_id = p_user_id;

  if v_user_daily >= greatest(1, coalesce(p_user_daily_limit, 10)) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'USER_DAILY_LIMIT',
      'retry_after_seconds', 3600,
      'user_daily_used', v_user_daily,
      'user_daily_limit', greatest(1, coalesce(p_user_daily_limit, 10))
    );
  end if;

  -- 3. Global daily request, token, and estimated spend caps
  select
    count(*)::integer,
    coalesce(sum(input_tokens::bigint + output_tokens::bigint), 0)::bigint,
    coalesce(sum(estimated_cost_usd), 0)::numeric(12, 6)
    into v_global_daily, v_global_tokens, v_global_spend
  from public.ai_discovery_usage
  where usage_date = v_today;

  if v_global_daily >= greatest(1, coalesce(p_global_daily_limit, 200)) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_DAILY_LIMIT',
      'retry_after_seconds', 3600,
      'global_daily_used', v_global_daily,
      'global_daily_limit', greatest(1, coalesce(p_global_daily_limit, 200))
    );
  end if;

  if v_global_tokens >= greatest(1, coalesce(p_global_daily_token_limit, 500000)) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_TOKEN_LIMIT',
      'retry_after_seconds', 3600,
      'global_daily_tokens', v_global_tokens,
      'global_daily_token_limit', greatest(1, coalesce(p_global_daily_token_limit, 500000))
    );
  end if;

  if v_global_spend >= greatest(0.000001::numeric, coalesce(p_global_daily_spend_cap_usd, 2.000000)) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_SPEND_CAP',
      'retry_after_seconds', 3600,
      'global_daily_spend_usd', v_global_spend,
      'global_daily_spend_cap_usd', greatest(0.000001::numeric, coalesce(p_global_daily_spend_cap_usd, 2.000000))
    );
  end if;

  -- Insert atomic reservation
  insert into public.ai_discovery_usage (
    request_id,
    user_id,
    usage_date,
    provider,
    model,
    status,
    expires_at,
    created_at
  ) values (
    trim(p_request_id),
    p_user_id,
    v_today,
    p_provider,
    trim(p_model),
    'reserved',
    v_now + make_interval(secs => v_lease_secs),
    v_now
  );

  return jsonb_build_object(
    'allowed', true,
    'duplicate', false,
    'request_id', trim(p_request_id),
    'status', 'reserved',
    'usage_date', v_today,
    'user_daily_used', v_user_daily + 1,
    'global_daily_used', v_global_daily + 1,
    'global_daily_tokens', v_global_tokens,
    'global_daily_spend_usd', v_global_spend
  );
end;
$$;

revoke all on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz
) from public, anon, authenticated;
grant execute on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz
) to service_role;

-- ============================================================================
-- RPC 2: Post-Execution Atomic Reconciliation (Completed / Failed / Timeout / Aborted)
-- ============================================================================
create or replace function public.hitown_reconcile_ai_discovery_usage(
  p_request_id text,
  p_user_id uuid,
  p_status text,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_estimated_cost_usd numeric default 0,
  p_tool_calls_count integer default 0,
  p_latency_ms integer default 0,
  p_now timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, timezone('utc', now()));
  v_existing public.ai_discovery_usage%rowtype;
  v_in integer := greatest(0, coalesce(p_input_tokens, 0));
  v_out integer := greatest(0, coalesce(p_output_tokens, 0));
  v_cost numeric(12, 6) := greatest(0::numeric, coalesce(p_estimated_cost_usd, 0))::numeric(12, 6);
  v_tools integer := greatest(0, coalesce(p_tool_calls_count, 0));
  v_latency integer := greatest(0, coalesce(p_latency_ms, 0));
begin
  if p_request_id is null or length(trim(p_request_id)) = 0 then
    raise exception 'request_id_required' using errcode = '22023';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required' using errcode = '22023';
  end if;
  if p_status not in ('completed', 'failed', 'timeout', 'aborted') then
    raise exception 'invalid_terminal_status' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));

  select * into v_existing
  from public.ai_discovery_usage
  where request_id = trim(p_request_id)
    and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object(
      'reconciled', false,
      'reason', 'NOT_FOUND'
    );
  end if;

  -- Idempotent guard: do not overwrite already-reconciled terminal rows
  if v_existing.status in ('completed', 'failed', 'timeout', 'aborted') then
    return jsonb_build_object(
      'reconciled', true,
      'already_reconciled', true,
      'request_id', v_existing.request_id,
      'status', v_existing.status
    );
  end if;

  update public.ai_discovery_usage
  set status = p_status,
      input_tokens = v_in,
      output_tokens = v_out,
      estimated_cost_usd = v_cost,
      tool_calls_count = v_tools,
      latency_ms = v_latency,
      completed_at = v_now
  where request_id = v_existing.request_id
    and user_id = p_user_id;

  return jsonb_build_object(
    'reconciled', true,
    'already_reconciled', false,
    'request_id', v_existing.request_id,
    'status', p_status,
    'input_tokens', v_in,
    'output_tokens', v_out,
    'estimated_cost_usd', v_cost
  );
end;
$$;

revoke all on function public.hitown_reconcile_ai_discovery_usage(
  text, uuid, text, integer, integer, numeric, integer, integer, timestamptz
) from public, anon, authenticated;
grant execute on function public.hitown_reconcile_ai_discovery_usage(
  text, uuid, text, integer, integer, numeric, integer, integer, timestamptz
) to service_role;
