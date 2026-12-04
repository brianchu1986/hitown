-- HT-AI07. Additive contract after 202612050003. Leave all existing paid rows and totals intact.
begin;

create table public.ai_discovery_direct_usage (
  request_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null,
  status text not null check (status in ('reserved', 'completed', 'failed', 'timeout', 'aborted', 'abandoned', 'promoted')),
  expires_at timestamptz not null,
  created_at timestamptz not null,
  completed_at timestamptz,
  tool_calls_count integer not null default 0 check (tool_calls_count >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0)
);
create index ai_direct_date_user on public.ai_discovery_direct_usage (usage_date, user_id);
create index ai_direct_active_lease on public.ai_discovery_direct_usage (user_id, expires_at)
  where status = 'reserved';

create table public.ai_discovery_direct_daily_totals (
  usage_date date primary key,
  requests_count bigint not null default 0 check (requests_count >= 0)
);
alter table public.ai_discovery_direct_usage enable row level security;
alter table public.ai_discovery_direct_daily_totals enable row level security;
revoke all on public.ai_discovery_direct_usage, public.ai_discovery_direct_daily_totals
  from public, anon, authenticated, service_role;
grant select on public.ai_discovery_direct_usage, public.ai_discovery_direct_daily_totals to service_role;

-- Retain the existing paid engine, with the legacy API routed through the shared admission lock.
alter function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) rename to hitown_reserve_ai_discovery_paid_internal;
revoke all on function public.hitown_reserve_ai_discovery_paid_internal(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) from public, anon, authenticated, service_role;

create function public.hitown_admit_ai_discovery_v2(
  p_request_id text,
  p_user_id uuid,
  p_mode text,
  p_user_daily_limit integer default 10,
  p_global_daily_limit integer default 25,
  p_user_concurrency_limit integer default 1,
  p_global_daily_token_limit bigint default 500000,
  p_global_daily_spend_cap_usd numeric default 0.50,
  p_lease_seconds integer default 45,
  p_reserved_tokens integer default 0,
  p_reserved_cost_usd numeric default 0,
  p_direct_user_daily_limit integer default 60,
  p_direct_global_daily_limit integer default 500,
  p_provider text default null,
  p_model text default null,
  p_now timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_day date := (v_now at time zone 'UTC')::date;
  v_retry integer := greatest(1, ceil(extract(epoch from (((v_day + 1)::timestamp at time zone 'UTC') - v_now)))::integer);
  v_id text := btrim(coalesce(p_request_id, ''));
  v_direct public.ai_discovery_direct_usage%rowtype;
  v_paid_owner uuid;
  v_active integer;
  v_expiry timestamptz;
  v_result jsonb;
begin
  if length(v_id) not between 1 and 128 or p_user_id is null or
     p_mode is null or p_mode not in ('direct', 'model', 'promote') then
    raise exception 'invalid_discovery_admission' using errcode = '22023';
  end if;

  -- Prevent auth deletion from taking a parent-row lock after admission has locked usage.
  perform 1 from auth.users where id = p_user_id for key share;
  if not found then
    raise exception 'discovery_account_missing' using errcode = '23503';
  end if;
  -- Request identity (separate advisory namespace), then the legacy global-day and user locks.
  perform pg_advisory_xact_lock(70807, hashtext(v_id));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || v_day::text));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));

  update public.ai_discovery_direct_usage set status = 'abandoned', completed_at = v_now
  where user_id = p_user_id and status = 'reserved' and expires_at <= v_now;

  select user_id into v_paid_owner from public.ai_discovery_usage where request_id = v_id;
  select * into v_direct from public.ai_discovery_direct_usage where request_id = v_id;
  if (v_paid_owner is not null and v_paid_owner <> p_user_id) or
     (v_direct.user_id is not null and v_direct.user_id <> p_user_id) then
    raise exception 'request_id_conflict' using errcode = '23505';
  end if;

  if p_mode = 'promote' then
    if v_paid_owner is not null or v_direct.status is distinct from 'reserved' then
      return jsonb_build_object('allowed', false, 'reason', 'REQUEST_REPLAY_BLOCKED');
    end if;
  elsif v_direct.user_id is not null then
    if v_direct.status = 'reserved' then
      return jsonb_build_object('allowed', true, 'duplicate', true, 'request_id', v_id);
    end if;
    return jsonb_build_object('allowed', false, 'reason', 'REQUEST_REPLAY_BLOCKED');
  elsif p_mode = 'direct' and v_paid_owner is not null then
    return jsonb_build_object('allowed', false, 'reason', 'REQUEST_REPLAY_BLOCKED');
  end if;

  -- The legacy engine must still decide replay on its own rows before any other cap.
  if v_paid_owner is null then
    select count(*)::integer, min(expires_at) into v_active, v_expiry
    from (
      select expires_at from public.ai_discovery_usage
      where user_id = p_user_id and status = 'reserved' and expires_at > v_now
      union all
      select expires_at from public.ai_discovery_direct_usage
      where user_id = p_user_id and status = 'reserved' and expires_at > v_now
        and (p_mode <> 'promote' or request_id <> v_id)
    ) as active_leases;
    if v_active >= greatest(1, coalesce(p_user_concurrency_limit, 1)) then
      return jsonb_build_object('allowed', false, 'reason', 'USER_CONCURRENCY_LIMIT',
        'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_expiry - v_now)))::integer));
    end if;
  end if;

  if p_mode = 'direct' then
    if (select count(*) from public.ai_discovery_direct_usage where usage_date = v_day and user_id = p_user_id)
        >= greatest(1, coalesce(p_direct_user_daily_limit, 60)) then
      return jsonb_build_object('allowed', false, 'reason', 'DIRECT_USER_DAILY_LIMIT', 'retry_after_seconds', v_retry);
    end if;
    if coalesce((select requests_count from public.ai_discovery_direct_daily_totals where usage_date = v_day), 0)
        >= greatest(1, coalesce(p_direct_global_daily_limit, 500)) then
      return jsonb_build_object('allowed', false, 'reason', 'DIRECT_GLOBAL_DAILY_LIMIT', 'retry_after_seconds', v_retry);
    end if;

    insert into public.ai_discovery_direct_usage (request_id, user_id, usage_date, status, expires_at, created_at)
    values (v_id, p_user_id, v_day, 'reserved',
      v_now + make_interval(secs => greatest(5, least(300, coalesce(p_lease_seconds, 45)))), v_now);
    insert into public.ai_discovery_direct_daily_totals (usage_date, requests_count) values (v_day, 1)
    on conflict (usage_date) do update set requests_count = ai_discovery_direct_daily_totals.requests_count + 1;
    return jsonb_build_object('allowed', true, 'duplicate', false, 'request_id', v_id);
  end if;

  if p_provider is null or p_provider not in ('deepseek', 'openai') or nullif(btrim(p_model), '') is null then
    raise exception 'invalid_model_admission' using errcode = '22023';
  end if;
  if coalesce(p_reserved_tokens, 0) <= 0 or coalesce(p_reserved_cost_usd, 0) <= 0 then
    raise exception 'paid_hold_required' using errcode = '22023';
  end if;
  v_result := public.hitown_reserve_ai_discovery_paid_internal(
    v_id, p_user_id, p_provider, p_model, p_user_daily_limit, p_global_daily_limit,
    p_user_concurrency_limit, p_global_daily_token_limit, p_global_daily_spend_cap_usd, p_lease_seconds,
    v_now, p_reserved_tokens, p_reserved_cost_usd
  );

  if p_mode = 'promote' and v_result @> '{"allowed":true,"duplicate":false}' then
    update public.ai_discovery_direct_usage set status = 'promoted', completed_at = v_now
    where request_id = v_id and user_id = p_user_id and status = 'reserved';
    if not found then
      -- Roll back the paid reservation if a route cannot atomically surrender its direct lease.
      raise exception 'direct_promotion_lease_lost' using errcode = '40001';
    end if;
  end if;

  if v_result->>'reason' in ('USER_DAILY_LIMIT', 'GLOBAL_DAILY_LIMIT', 'GLOBAL_TOKEN_LIMIT', 'GLOBAL_SPEND_CAP') then
    return v_result || jsonb_build_object('retry_after_seconds', v_retry);
  end if;
  return v_result;
end;
$$;

revoke all on function public.hitown_admit_ai_discovery_v2(
  text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.hitown_admit_ai_discovery_v2(
  text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz
) to service_role;

-- The previous Worker continues to use one paid admission per request during deploy/rollback.
create function public.hitown_reserve_ai_discovery_usage(
  p_request_id text,
  p_user_id uuid,
  p_provider text,
  p_model text,
  p_user_daily_limit integer default 10,
  p_global_daily_limit integer default 25,
  p_user_concurrency_limit integer default 1,
  p_global_daily_token_limit bigint default 500000,
  p_global_daily_spend_cap_usd numeric default 0.50,
  p_lease_seconds integer default 45,
  p_now timestamptz default null,
  p_reserved_tokens integer default 0,
  p_reserved_cost_usd numeric default 0
)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  -- V1 Workers calculate spendable capacity as cap - these legacy fields + their hold.
  -- Advertise zero *unreserved* headroom to V1 and report real aggregates separately.
  select case when result @> '{"allowed":true,"duplicate":false}' then
    result || jsonb_build_object(
      'accounted_global_daily_tokens', result->'global_daily_tokens',
      'accounted_global_daily_spend_usd', result->'global_daily_spend_usd',
      'global_daily_tokens', greatest(1::bigint, coalesce(p_global_daily_token_limit, 500000)),
      'global_daily_spend_usd', greatest(0.000001, coalesce(p_global_daily_spend_cap_usd, 0.50))
    )
    else result end
  from public.hitown_admit_ai_discovery_v2(
    p_request_id, p_user_id, 'model', p_user_daily_limit, p_global_daily_limit, p_user_concurrency_limit,
    p_global_daily_token_limit, p_global_daily_spend_cap_usd, p_lease_seconds, p_reserved_tokens,
    p_reserved_cost_usd, 60, 500, p_provider, p_model, p_now
  ) as result;
$$;

revoke all on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) from public, anon, authenticated;
grant execute on function public.hitown_reserve_ai_discovery_usage(
  text, uuid, text, text, integer, integer, integer, bigint, numeric, integer, timestamptz, integer, numeric
) to service_role;

create function public.hitown_reconcile_direct_discovery_v2(
  p_request_id text,
  p_user_id uuid,
  p_status text,
  p_tool_calls_count integer default 0,
  p_latency_ms integer default 0
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_status is null or p_status not in ('completed', 'failed', 'timeout', 'aborted') then
    raise exception 'invalid_terminal_status' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));
  update public.ai_discovery_direct_usage
  set status = p_status, completed_at = now(), tool_calls_count = greatest(0, p_tool_calls_count),
      latency_ms = greatest(0, p_latency_ms)
  where request_id = p_request_id and user_id = p_user_id and status in ('reserved', 'abandoned');
end;
$$;

revoke all on function public.hitown_reconcile_direct_discovery_v2(text, uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.hitown_reconcile_direct_discovery_v2(text, uuid, text, integer, integer)
  to service_role;

-- The old reconciliation is still callable. V2 keeps the unreported portion of a
-- paid hold when earlier turns in the same request already reported usage.
alter function public.hitown_reconcile_ai_discovery_usage(text, uuid, text, integer, integer, numeric, integer, integer, timestamptz, boolean)
  rename to hitown_reconcile_ai_discovery_paid_internal;
revoke all on function public.hitown_reconcile_ai_discovery_paid_internal(text, uuid, text, integer, integer, numeric, integer, integer, timestamptz, boolean)
  from public, anon, authenticated, service_role;

create function public.hitown_reconcile_model_discovery_v2(
  p_request_id text,
  p_user_id uuid,
  p_status text,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_estimated_cost_usd numeric default 0,
  p_tool_calls_count integer default 0,
  p_latency_ms integer default 0,
  p_charge_unknown boolean default false,
  p_now timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_paid public.ai_discovery_usage%rowtype;
  v_result jsonb;
  v_tokens integer;
  v_cost numeric(12, 6);
begin
  select usage_date into v_paid.usage_date from public.ai_discovery_usage
  where request_id = p_request_id and user_id = p_user_id;
  if not found then
    return jsonb_build_object('reconciled', false, 'reason', 'NOT_FOUND');
  end if;
  perform pg_advisory_xact_lock(hashtext('hitown_ai_global_day:' || v_paid.usage_date::text));
  perform pg_advisory_xact_lock(hashtext('hitown_ai_user:' || p_user_id::text));
  select * into v_paid from public.ai_discovery_usage
  where request_id = p_request_id and user_id = p_user_id for update;

  v_result := public.hitown_reconcile_ai_discovery_paid_internal(p_request_id, p_user_id, p_status,
    p_input_tokens, p_output_tokens, p_estimated_cost_usd, p_tool_calls_count, p_latency_ms, coalesce(p_now, now()), p_charge_unknown);

  if p_charge_unknown and v_result @> '{"reconciled":true,"already_reconciled":false}' and
     (greatest(0, p_input_tokens) > 0 or greatest(0, p_output_tokens) > 0 or greatest(0, p_estimated_cost_usd) > 0) then
    v_tokens := greatest(0, v_paid.reserved_tokens::bigint - greatest(0, p_input_tokens)::bigint - greatest(0, p_output_tokens)::bigint);
    v_cost := greatest(0, v_paid.reserved_cost_usd - greatest(0, p_estimated_cost_usd));
    update public.ai_discovery_usage set retained_tokens = v_tokens, retained_cost_usd = v_cost
      where request_id = p_request_id and user_id = p_user_id;
    update public.ai_discovery_daily_totals
      set retained_tokens = retained_tokens + v_tokens, retained_cost_usd = retained_cost_usd + v_cost
      where usage_date = v_paid.usage_date;
    return v_result || jsonb_build_object('retained_tokens', v_tokens, 'retained_cost_usd', v_cost);
  end if;
  return v_result;
end;
$$;

revoke all on function public.hitown_reconcile_model_discovery_v2(text, uuid, text, integer, integer, numeric, integer, integer, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.hitown_reconcile_model_discovery_v2(text, uuid, text, integer, integer, numeric, integer, integer, boolean, timestamptz)
  to service_role;

create function public.hitown_reconcile_ai_discovery_usage(
  p_request_id text, p_user_id uuid, p_status text, p_input_tokens integer default 0,
  p_output_tokens integer default 0, p_estimated_cost_usd numeric default 0,
  p_tool_calls_count integer default 0, p_latency_ms integer default 0,
  p_now timestamptz default null, p_charge_unknown boolean default false
)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  -- Legacy Workers may omit the unknown flag after one successful turn.
  select public.hitown_reconcile_model_discovery_v2(p_request_id, p_user_id, p_status, p_input_tokens,
    p_output_tokens, p_estimated_cost_usd, p_tool_calls_count, p_latency_ms,
    coalesce(p_charge_unknown, false) or p_status in ('failed', 'timeout', 'aborted'), p_now);
$$;
revoke all on function public.hitown_reconcile_ai_discovery_usage(text, uuid, text, integer, integer, numeric, integer, integer, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.hitown_reconcile_ai_discovery_usage(text, uuid, text, integer, integer, numeric, integer, integer, timestamptz, boolean)
  to service_role;

-- DELETE already owns the usage row. Serialize the aggregate transfer on the totals
-- row without taking a day advisory lock in reverse order.
create or replace function public.hitown_preserve_ai_daily_totals_on_usage_delete()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status = 'reserved' then
    update public.ai_discovery_daily_totals
      set reserved_tokens = greatest(0, reserved_tokens - old.reserved_tokens),
          reserved_cost_usd = greatest(0, reserved_cost_usd - old.reserved_cost_usd),
          retained_tokens = retained_tokens + old.reserved_tokens,
          retained_cost_usd = retained_cost_usd + old.reserved_cost_usd,
          abandoned_count = abandoned_count + 1,
          updated_at = now()
      where usage_date = old.usage_date;
  end if;
  return old;
end;
$$;

create or replace function public.hitown_cleanup_ai_usage_on_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  delete from public.ai_discovery_usage where user_id = old.id;
  delete from public.ai_discovery_direct_usage where user_id = old.id;
  return old;
end;
$$;

notify pgrst, 'reload schema';
commit;
