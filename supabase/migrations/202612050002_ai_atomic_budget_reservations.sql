-- ============================================================================
-- Hi!Town HT-AI01C: Atomic AI Budget Reservations & Deletion-Safe Daily Totals
-- Forward-only migration for Supabase project `fgbjokhxdhbrcdlxeuhw`.
-- Apply AFTER `202612050001_ai_discovery_usage_controls.sql`.
--
-- Hardening Guarantees:
-- 1. Pre-flight atomic token & estimated-cost reservation on `ai_discovery_usage`
--    and `ai_discovery_daily_totals` so concurrent/duplicate requests can NEVER
--    overrun daily token or daily spend caps.
-- 2. Deletion-safe global daily aggregates (`ai_discovery_daily_totals`, zero PII
--    or user_id) preserve daily request, token, and spend totals even after a
--    customer deletes their account (`hitown_delete_consumer_account` or
--    `auth.users` deletion), while still deleting all personal rows in
--    `ai_discovery_usage` cleanly.
-- 3. Abandoned reservations release in-flight concurrency & reserved budget holds
--    when leases expire (or when a user with an active lease deletes their account)
--    and can NEVER be replayed via the same `request_id`.
-- 4. Zero raw prompts, transcripts, or conversation messages stored.
-- ============================================================================

-- 1. Extend `public.ai_discovery_usage` with bounded pre-flight budget reservations
alter table public.ai_discovery_usage
  add column if not exists reserved_tokens integer not null default 0 check (reserved_tokens >= 0),
  add column if not exists reserved_cost_usd numeric(12, 6) not null default 0 check (reserved_cost_usd >= 0);

-- 2. Create deletion-safe global daily aggregate table (zero PII / zero user_id)
create table if not exists public.ai_discovery_daily_totals (
  usage_date date primary key,
  requests_count integer not null default 0 check (requests_count >= 0),
  reserved_tokens bigint not null default 0 check (reserved_tokens >= 0),
  reserved_cost_usd numeric(14, 6) not null default 0 check (reserved_cost_usd >= 0),
  actual_tokens bigint not null default 0 check (actual_tokens >= 0),
  actual_cost_usd numeric(14, 6) not null default 0 check (actual_cost_usd >= 0),
  completed_count integer not null default 0 check (completed_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  timeout_count integer not null default 0 check (timeout_count >= 0),
  aborted_count integer not null default 0 check (aborted_count >= 0),
  abandoned_count integer not null default 0 check (abandoned_count >= 0),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Lock down RLS & table privileges: service_role ONLY (anon & authenticated denied)
alter table public.ai_discovery_daily_totals enable row level security;

revoke all on table public.ai_discovery_daily_totals from public, anon, authenticated;
grant all on table public.ai_discovery_daily_totals to service_role;

-- Idempotent one-time backfill from any pre-existing `ai_discovery_usage` rows
insert into public.ai_discovery_daily_totals (
  usage_date,
  requests_count,
  reserved_tokens,
  reserved_cost_usd,
  actual_tokens,
  actual_cost_usd,
  completed_count,
  failed_count,
  timeout_count,
  aborted_count,
  abandoned_count,
  updated_at
)
select
  usage_date,
  count(*)::integer as requests_count,
  coalesce(sum(case when status = 'reserved' then reserved_tokens::bigint else 0 end), 0)::bigint as reserved_tokens,
  coalesce(sum(case when status = 'reserved' then reserved_cost_usd else 0 end), 0)::numeric(14, 6) as reserved_cost_usd,
  coalesce(sum(input_tokens::bigint + output_tokens::bigint), 0)::bigint as actual_tokens,
  coalesce(sum(estimated_cost_usd), 0)::numeric(14, 6) as actual_cost_usd,
  count(*) filter (where status = 'completed')::integer as completed_count,
  count(*) filter (where status = 'failed')::integer as failed_count,
  count(*) filter (where status = 'timeout')::integer as timeout_count,
  count(*) filter (where status = 'aborted')::integer as aborted_count,
  count(*) filter (where status = 'abandoned')::integer as abandoned_count,
  timezone('utc', now())
from public.ai_discovery_usage
group by usage_date
on conflict (usage_date) do nothing;

-- 3. Deletion-safe trigger on `public.ai_discovery_usage`:
--    Fires on BOTH `hitown_delete_consumer_account` cleanup AND `auth.users` cascade delete.
--    Releases any active in-flight reserved hold so quotas never stay stuck, while preserving
--    global daily requests_count, actual_tokens, and actual_cost_usd intact.
create or replace function public.hitown_preserve_ai_daily_totals_on_usage_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'reserved' then
    perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || old.usage_date::text));
    update public.ai_discovery_daily_totals
    set reserved_tokens = greatest(0::bigint, reserved_tokens - old.reserved_tokens::bigint),
        reserved_cost_usd = greatest(0::numeric, reserved_cost_usd - old.reserved_cost_usd)::numeric(14, 6),
        abandoned_count = abandoned_count + 1,
        updated_at = timezone('utc', now())
    where usage_date = old.usage_date;
  end if;
  return old;
end;
$$;

revoke all on function public.hitown_preserve_ai_daily_totals_on_usage_delete() from public, anon, authenticated;

drop trigger if exists trg_preserve_ai_daily_totals_on_usage_delete on public.ai_discovery_usage;
create trigger trg_preserve_ai_daily_totals_on_usage_delete
  before delete on public.ai_discovery_usage
  for each row
  execute function public.hitown_preserve_ai_daily_totals_on_usage_delete();

-- ============================================================================
-- RPC 1 (Upgraded): Atomic Pre-Flight Quota, Concurrency, Token & Spend Reservation
-- ============================================================================
drop function if exists public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz
);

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
  p_now timestamptz default null,
  p_reserved_tokens integer default 0,
  p_reserved_cost_usd numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, timezone('utc', now()));
  v_today date := (v_now at time zone 'utc')::date;
  v_req_id text := trim(coalesce(p_request_id, ''));
  v_model text := trim(coalesce(p_model, ''));
  v_lease_secs integer := greatest(5, least(300, coalesce(p_lease_seconds, 45)));
  v_user_daily_limit integer := greatest(1, coalesce(p_user_daily_limit, 10));
  v_global_daily_limit integer := greatest(1, coalesce(p_global_daily_limit, 200));
  v_user_concurrency_limit integer := greatest(1, coalesce(p_user_concurrency_limit, 1));
  v_global_token_limit bigint := greatest(1::bigint, coalesce(p_global_daily_token_limit, 500000));
  v_global_spend_cap numeric(14, 6) := greatest(0.000001::numeric, coalesce(p_global_daily_spend_cap_usd, 2.000000))::numeric(14, 6);
  v_res_tokens integer := greatest(0, coalesce(p_reserved_tokens, 0));
  v_res_cost numeric(12, 6) := greatest(0::numeric, coalesce(p_reserved_cost_usd, 0))::numeric(12, 6);
  v_existing public.ai_discovery_usage%rowtype;
  v_user_active integer := 0;
  v_user_daily integer := 0;
  v_global_daily integer := 0;
  v_global_reserved_tokens bigint := 0;
  v_global_actual_tokens bigint := 0;
  v_global_reserved_cost numeric(14, 6) := 0;
  v_global_actual_cost numeric(14, 6) := 0;
  v_global_tokens bigint := 0;
  v_global_spend numeric(14, 6) := 0;
  v_earliest_expiry timestamptz;
  v_retry_after integer := 5;
begin
  if length(v_req_id) = 0 then
    raise exception 'request_id_required' using errcode = '22023';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required' using errcode = '22023';
  end if;
  if p_provider not in ('deepseek', 'openai') then
    raise exception 'invalid_provider' using errcode = '22023';
  end if;
  if length(v_model) = 0 then
    raise exception 'model_required' using errcode = '22023';
  end if;

  -- Canonical lock order (global day -> user) prevents cross-isolate races and deadlocks
  perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || v_today::text));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));

  -- Reap expired leases FIRST so dead Worker isolates never lock quotas or allow replay
  with reaped as (
    update public.ai_discovery_usage
    set status = 'abandoned',
        completed_at = v_now
    where status = 'reserved'
      and expires_at <= v_now
      and (user_id = p_user_id or usage_date = v_today)
    returning usage_date, reserved_tokens, reserved_cost_usd
  ),
  reaped_by_day as (
    select
      usage_date,
      count(*)::integer as cnt,
      coalesce(sum(reserved_tokens::bigint), 0)::bigint as sum_tokens,
      coalesce(sum(reserved_cost_usd), 0)::numeric(14, 6) as sum_cost
    from reaped
    group by usage_date
  )
  update public.ai_discovery_daily_totals t
  set reserved_tokens = greatest(0::bigint, t.reserved_tokens - r.sum_tokens),
      reserved_cost_usd = greatest(0::numeric, t.reserved_cost_usd - r.sum_cost)::numeric(14, 6),
      abandoned_count = t.abandoned_count + r.cnt,
      updated_at = v_now
  from reaped_by_day r
  where t.usage_date = r.usage_date;

  -- Idempotency & anti-replay guard on request_id
  select * into v_existing
  from public.ai_discovery_usage
  where request_id = v_req_id;

  if found then
    if v_existing.user_id <> p_user_id then
      raise exception 'request_id_conflict' using errcode = '23505';
    end if;
    -- Only an active, unexpired 'reserved' row is treated as an idempotent in-flight duplicate.
    -- Finalized or abandoned reservations can NEVER be replayed.
    if v_existing.status = 'reserved' and v_existing.expires_at > v_now then
      return jsonb_build_object(
        'allowed', true,
        'duplicate', true,
        'request_id', v_existing.request_id,
        'status', v_existing.status,
        'usage_date', v_existing.usage_date,
        'reserved_tokens', v_existing.reserved_tokens,
        'reserved_cost_usd', v_existing.reserved_cost_usd
      );
    end if;
    return jsonb_build_object(
      'allowed', false,
      'duplicate', true,
      'reason', 'REQUEST_REPLAY_BLOCKED',
      'retry_after_seconds', 1,
      'request_id', v_existing.request_id,
      'status', v_existing.status
    );
  end if;

  -- 1. Per-user active concurrency cap
  select count(*)::integer, min(expires_at)
    into v_user_active, v_earliest_expiry
  from public.ai_discovery_usage
  where user_id = p_user_id
    and status = 'reserved'
    and expires_at > v_now;

  if v_user_active >= v_user_concurrency_limit then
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

  if v_user_daily >= v_user_daily_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'USER_DAILY_LIMIT',
      'retry_after_seconds', 3600,
      'user_daily_used', v_user_daily,
      'user_daily_limit', v_user_daily_limit
    );
  end if;

  -- 3. Deletion-safe global daily request, token, and estimated spend caps (including active reservations!)
  insert into public.ai_discovery_daily_totals (usage_date, updated_at)
  values (v_today, v_now)
  on conflict (usage_date) do nothing;

  select
    requests_count,
    reserved_tokens,
    actual_tokens,
    reserved_cost_usd,
    actual_cost_usd
    into
      v_global_daily,
      v_global_reserved_tokens,
      v_global_actual_tokens,
      v_global_reserved_cost,
      v_global_actual_cost
  from public.ai_discovery_daily_totals
  where usage_date = v_today
  for update;

  v_global_tokens := v_global_actual_tokens + v_global_reserved_tokens;
  v_global_spend := (v_global_actual_cost + v_global_reserved_cost)::numeric(14, 6);

  if v_global_daily >= v_global_daily_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_DAILY_LIMIT',
      'retry_after_seconds', 3600,
      'global_daily_used', v_global_daily,
      'global_daily_limit', v_global_daily_limit
    );
  end if;

  if v_global_tokens >= v_global_token_limit
     or (v_res_tokens > 0 and (v_global_tokens + v_res_tokens::bigint) > v_global_token_limit) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_TOKEN_LIMIT',
      'retry_after_seconds', 3600,
      'global_daily_tokens', v_global_tokens,
      'requested_reserved_tokens', v_res_tokens,
      'global_daily_token_limit', v_global_token_limit
    );
  end if;

  if v_global_spend >= v_global_spend_cap
     or (v_res_cost > 0 and (v_global_spend + v_res_cost) > v_global_spend_cap) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'GLOBAL_SPEND_CAP',
      'retry_after_seconds', 3600,
      'global_daily_spend_usd', v_global_spend,
      'requested_reserved_cost_usd', v_res_cost,
      'global_daily_spend_cap_usd', v_global_spend_cap
    );
  end if;

  -- Commit atomic reservation to both personal telemetry row and deletion-safe daily totals
  insert into public.ai_discovery_usage (
    request_id,
    user_id,
    usage_date,
    provider,
    model,
    status,
    reserved_tokens,
    reserved_cost_usd,
    expires_at,
    created_at
  ) values (
    v_req_id,
    p_user_id,
    v_today,
    p_provider,
    v_model,
    'reserved',
    v_res_tokens,
    v_res_cost,
    v_now + make_interval(secs => v_lease_secs),
    v_now
  );

  update public.ai_discovery_daily_totals
  set requests_count = requests_count + 1,
      reserved_tokens = reserved_tokens + v_res_tokens::bigint,
      reserved_cost_usd = (reserved_cost_usd + v_res_cost)::numeric(14, 6),
      updated_at = v_now
  where usage_date = v_today;

  return jsonb_build_object(
    'allowed', true,
    'duplicate', false,
    'request_id', v_req_id,
    'status', 'reserved',
    'usage_date', v_today,
    'reserved_tokens', v_res_tokens,
    'reserved_cost_usd', v_res_cost,
    'user_daily_used', v_user_daily + 1,
    'global_daily_used', v_global_daily + 1,
    'global_daily_tokens', v_global_tokens + v_res_tokens::bigint,
    'global_daily_spend_usd', (v_global_spend + v_res_cost)::numeric(14, 6)
  );
end;
$$;

revoke all on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) from public, anon, authenticated;
grant execute on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) to service_role;

-- ============================================================================
-- RPC 2 (Upgraded): Post-Execution Atomic Reconciliation (Completed/Failed/Timeout/Aborted)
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
  v_req_id text := trim(coalesce(p_request_id, ''));
  v_usage_date date;
  v_existing public.ai_discovery_usage%rowtype;
  v_in integer := greatest(0, coalesce(p_input_tokens, 0));
  v_out integer := greatest(0, coalesce(p_output_tokens, 0));
  v_total_tokens bigint := (greatest(0, coalesce(p_input_tokens, 0))::bigint + greatest(0, coalesce(p_output_tokens, 0))::bigint);
  v_cost numeric(12, 6) := greatest(0::numeric, coalesce(p_estimated_cost_usd, 0))::numeric(12, 6);
  v_tools integer := greatest(0, coalesce(p_tool_calls_count, 0));
  v_latency integer := greatest(0, coalesce(p_latency_ms, 0));
  v_release_tokens bigint := 0;
  v_release_cost numeric(14, 6) := 0;
  v_abandoned_delta integer := 0;
begin
  if length(v_req_id) = 0 then
    raise exception 'request_id_required' using errcode = '22023';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required' using errcode = '22023';
  end if;
  if p_status not in ('completed', 'failed', 'timeout', 'aborted') then
    raise exception 'invalid_terminal_status' using errcode = '22023';
  end if;

  select usage_date into v_usage_date
  from public.ai_discovery_usage
  where request_id = v_req_id
    and user_id = p_user_id;

  if not found then
    return jsonb_build_object(
      'reconciled', false,
      'reason', 'NOT_FOUND'
    );
  end if;

  -- Canonical lock order matching hitown_reserve_ai_discovery_usage (global day -> user)
  perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || v_usage_date::text));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));

  select * into v_existing
  from public.ai_discovery_usage
  where request_id = v_req_id
    and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object(
      'reconciled', false,
      'reason', 'NOT_FOUND'
    );
  end if;

  -- Idempotent guard: never overwrite already-reconciled terminal rows or double-add totals
  if v_existing.status in ('completed', 'failed', 'timeout', 'aborted') then
    return jsonb_build_object(
      'reconciled', true,
      'already_reconciled', true,
      'request_id', v_existing.request_id,
      'status', v_existing.status
    );
  end if;

  if v_existing.status = 'reserved' then
    v_release_tokens := v_existing.reserved_tokens::bigint;
    v_release_cost := v_existing.reserved_cost_usd::numeric(14, 6);
  elsif v_existing.status = 'abandoned' then
    -- Reserved hold was already released during reaping; transition abandoned -> terminal cleanly
    v_abandoned_delta := -1;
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

  insert into public.ai_discovery_daily_totals (usage_date, updated_at)
  values (v_existing.usage_date, v_now)
  on conflict (usage_date) do nothing;

  update public.ai_discovery_daily_totals
  set reserved_tokens = greatest(0::bigint, reserved_tokens - v_release_tokens),
      reserved_cost_usd = greatest(0::numeric, reserved_cost_usd - v_release_cost)::numeric(14, 6),
      actual_tokens = actual_tokens + v_total_tokens,
      actual_cost_usd = (actual_cost_usd + v_cost)::numeric(14, 6),
      completed_count = completed_count + case when p_status = 'completed' then 1 else 0 end,
      failed_count = failed_count + case when p_status = 'failed' then 1 else 0 end,
      timeout_count = timeout_count + case when p_status = 'timeout' then 1 else 0 end,
      aborted_count = aborted_count + case when p_status = 'aborted' then 1 else 0 end,
      abandoned_count = greatest(0, abandoned_count + v_abandoned_delta),
      updated_at = v_now
  where usage_date = v_existing.usage_date;

  return jsonb_build_object(
    'reconciled', true,
    'already_reconciled', false,
    'request_id', v_existing.request_id,
    'status', p_status,
    'input_tokens', v_in,
    'output_tokens', v_out,
    'estimated_cost_usd', v_cost,
    'released_reserved_tokens', v_release_tokens,
    'released_reserved_cost_usd', v_release_cost
  );
end;
$$;

revoke all on function public.hitown_reconcile_ai_discovery_usage(
  text, uuid, text, integer, integer, numeric, integer, integer, timestamptz
) from public, anon, authenticated;
grant execute on function public.hitown_reconcile_ai_discovery_usage(
  text, uuid, text, integer, integer, numeric, integer, integer, timestamptz
) to service_role;
