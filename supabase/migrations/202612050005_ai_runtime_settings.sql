-- HT-AI06B. Install before activating the revision-aware PWA.
begin;

create function public.hitown_valid_ai_runtime_settings(p jsonb)
returns boolean language sql immutable set search_path = pg_catalog, public
as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(
    (select count(*) from jsonb_object_keys(p)) = 11
    and p ?& array['publicEnabled','controlledTesting','modelPaused','provider','model',
      'userDailyLimit','globalDailyLimit','directUserDailyLimit','directGlobalDailyLimit',
      'globalDailyTokenLimit','globalDailySpendCapUsd']
    and jsonb_typeof(p->'publicEnabled') = 'boolean'
    and jsonb_typeof(p->'controlledTesting') = 'boolean'
    and jsonb_typeof(p->'modelPaused') = 'boolean'
    and jsonb_typeof(p->'provider') = 'string' and jsonb_typeof(p->'model') = 'string'
    and (p->>'provider', p->>'model') in (('deepseek','deepseek-flash'), ('openai','gpt-4o-mini'))
    and (select bool_and(case when jsonb_typeof(p->f) = 'number' then
      (p->>f)::numeric > 0 and (p->>f)::numeric = trunc((p->>f)::numeric,
        case when f = 'globalDailySpendCapUsd' then 6 else 0 end)
      else false end)
      from unnest(array['userDailyLimit','globalDailyLimit','directUserDailyLimit',
        'directGlobalDailyLimit','globalDailyTokenLimit','globalDailySpendCapUsd']) f), false)
    else false end
$$;
revoke all on function public.hitown_valid_ai_runtime_settings(jsonb) from public, anon, authenticated, service_role;

create table public.ai_runtime_settings (
  singleton boolean primary key default true check (singleton),
  revision bigint not null check (revision > 0),
  settings jsonb not null check (public.hitown_valid_ai_runtime_settings(settings)),
  updated_at timestamptz not null default now()
);
create table public.ai_runtime_settings_history (
  revision bigint primary key check (revision > 0),
  operation text not null check (operation in ('seed','update','rollback')),
  actor_id uuid,
  reason text not null check (char_length(reason) between 1 and 160),
  previous_settings jsonb check (previous_settings is null or public.hitown_valid_ai_runtime_settings(previous_settings)),
  settings jsonb not null check (public.hitown_valid_ai_runtime_settings(settings)),
  restored_revision bigint references public.ai_runtime_settings_history(revision),
  updated_at timestamptz not null,
  check ((operation = 'seed') = (actor_id is null)),
  check ((operation = 'rollback') = (restored_revision is not null))
);
create index ai_runtime_history_actor_time on public.ai_runtime_settings_history (actor_id, updated_at desc);
alter table public.ai_runtime_settings enable row level security;
alter table public.ai_runtime_settings_history enable row level security;
revoke all on public.ai_runtime_settings, public.ai_runtime_settings_history from public, anon, authenticated, service_role;
grant select on public.ai_runtime_settings, public.ai_runtime_settings_history to service_role;

insert into public.ai_runtime_settings (revision, settings) values (1, '{
  "publicEnabled": false, "controlledTesting": true, "modelPaused": false,
  "provider": "deepseek", "model": "deepseek-flash",
  "userDailyLimit": 10, "globalDailyLimit": 25, "directUserDailyLimit": 60,
  "directGlobalDailyLimit": 500, "globalDailyTokenLimit": 500000, "globalDailySpendCapUsd": 0.50
}');
insert into public.ai_runtime_settings_history (revision, operation, reason, settings, updated_at)
  select revision, 'seed', 'Initialize from the HT-AI07 pilot configuration', settings, updated_at
  from public.ai_runtime_settings;

create function public.hitown_update_ai_runtime_settings(
  p_expected_revision bigint, p_actor uuid, p_reason text, p_settings jsonb,
  p_restore_revision bigint, p_ceilings jsonb, p_allow_public boolean
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_row public.ai_runtime_settings%rowtype;
  v_next jsonb;
  v_now timestamptz;
begin
  select * into strict v_row from public.ai_runtime_settings where singleton for update;
  if v_row.revision is distinct from p_expected_revision then
    return jsonb_build_object('error', 'STALE_REVISION');
  end if;
  if p_actor is null or p_reason is null or char_length(btrim(p_reason)) not between 5 and 160
    or p_reason ~ '[[:cntrl:]]' or p_reason ~* '(bearer[[:space:]]|sk-|sb_secret_|eyJ[A-Za-z0-9_-]+\.)'
    or (p_settings is null) = (p_restore_revision is null) then
    return jsonb_build_object('error', 'INVALID_SETTINGS');
  end if;
  if p_restore_revision is null then
    v_next := p_settings;
  else
    select settings into v_next from public.ai_runtime_settings_history where revision = p_restore_revision;
    if not found or p_restore_revision >= v_row.revision then
      return jsonb_build_object('error', 'UNKNOWN_REVISION');
    end if;
  end if;
  if not public.hitown_valid_ai_runtime_settings(v_next) then
    return jsonb_build_object('error', 'INVALID_SETTINGS');
  end if;
  if (v_next->>'publicEnabled')::boolean and p_allow_public is distinct from true then
    return jsonb_build_object('error', 'PUBLIC_ACTIVATION_BLOCKED');
  end if;
  if not coalesce(
    (v_next->>'userDailyLimit')::numeric <= (p_ceilings->>'userDailyLimit')::numeric
    and (v_next->>'globalDailyLimit')::numeric <= (p_ceilings->>'globalDailyLimit')::numeric
    and (v_next->>'directUserDailyLimit')::numeric <= (p_ceilings->>'directUserDailyLimit')::numeric
    and (v_next->>'directGlobalDailyLimit')::numeric <= (p_ceilings->>'directGlobalDailyLimit')::numeric
    and (v_next->>'globalDailyTokenLimit')::numeric <= (p_ceilings->>'globalDailyTokenLimit')::numeric
    and (v_next->>'globalDailySpendCapUsd')::numeric <= (p_ceilings->>'globalDailySpendCapUsd')::numeric, false) then
    return jsonb_build_object('error', 'DEPLOYMENT_CEILING');
  end if;
  if (v_next->>'userDailyLimit')::integer > (v_next->>'globalDailyLimit')::integer or
     (v_next->>'directUserDailyLimit')::integer > (v_next->>'directGlobalDailyLimit')::integer then
    return jsonb_build_object('error', 'INVALID_SETTINGS');
  end if;
  if v_next = v_row.settings and p_restore_revision is null then
    return jsonb_build_object('error', 'NO_CHANGES');
  end if;

  v_now := clock_timestamp();
  if (select count(*) from public.ai_runtime_settings_history
      where actor_id = p_actor and updated_at > v_now - interval '1 minute') >= 5 then
    return jsonb_build_object('error', 'RATE_LIMITED');
  end if;
  update public.ai_runtime_settings
    set revision = v_row.revision + 1, settings = v_next, updated_at = v_now where singleton;
  insert into public.ai_runtime_settings_history
    (revision, operation, actor_id, reason, previous_settings, settings, restored_revision, updated_at)
  values (v_row.revision + 1, case when p_restore_revision is null then 'update' else 'rollback' end,
    p_actor, btrim(p_reason), v_row.settings, v_next, p_restore_revision, v_now);
  return jsonb_build_object('revision', v_row.revision + 1);
end $$;

-- Preserve the HT-AI07 engine and its reconciliation functions. Revoke direct access
-- to the engine so every newly admitted request crosses the settings boundary.
alter function public.hitown_admit_ai_discovery_v2(text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz)
  rename to hitown_admit_ai_discovery_quota_engine;
revoke all on function public.hitown_admit_ai_discovery_quota_engine(text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz)
  from public, anon, authenticated, service_role;

create function public.hitown_admit_ai_discovery_v3(p_expected_revision bigint, p_request_id text, p_user_id uuid, p_mode text,
  p_user_daily_limit integer default 10, p_global_daily_limit integer default 25,
  p_user_concurrency_limit integer default 1, p_global_daily_token_limit bigint default 500000,
  p_global_daily_spend_cap_usd numeric default 0.50, p_lease_seconds integer default 45,
  p_reserved_tokens integer default 0, p_reserved_cost_usd numeric default 0,
  p_direct_user_daily_limit integer default 60, p_direct_global_daily_limit integer default 500,
  p_provider text default null, p_model text default null, p_now timestamptz default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_row public.ai_runtime_settings%rowtype;
begin
  -- Take the settings lock before HT-AI07 takes any account or daily budget locks.
  select * into strict v_row from public.ai_runtime_settings where singleton for share;
  if v_row.revision is distinct from p_expected_revision then
    return jsonb_build_object('allowed',false,'reason','SETTINGS_CHANGED');
  end if;
  if p_mode in ('model','promote') and (v_row.settings->>'modelPaused')::boolean then
    return jsonb_build_object('allowed',false,'reason','MODEL_PAUSED');
  end if;
  if (not (v_row.settings->>'controlledTesting')::boolean and not (v_row.settings->>'publicEnabled')::boolean)
    or (p_mode in ('model','promote') and (
      p_provider is distinct from v_row.settings->>'provider' or p_model is distinct from v_row.settings->>'model')) then
    return jsonb_build_object('allowed',false,'reason','SETTINGS_CHANGED');
  end if;
  return public.hitown_admit_ai_discovery_quota_engine(p_request_id, p_user_id, p_mode,
    least(p_user_daily_limit, (v_row.settings->>'userDailyLimit')::integer), least(p_global_daily_limit, (v_row.settings->>'globalDailyLimit')::integer), p_user_concurrency_limit,
    least(p_global_daily_token_limit, (v_row.settings->>'globalDailyTokenLimit')::bigint), least(p_global_daily_spend_cap_usd, (v_row.settings->>'globalDailySpendCapUsd')::numeric), p_lease_seconds, p_reserved_tokens, p_reserved_cost_usd,
    least(p_direct_user_daily_limit, (v_row.settings->>'directUserDailyLimit')::integer), least(p_direct_global_daily_limit, (v_row.settings->>'directGlobalDailyLimit')::integer), p_provider, p_model, p_now);
end $$;

create function public.hitown_admit_ai_discovery_v2(p_request_id text, p_user_id uuid, p_mode text,
  p_user_daily_limit integer default 10, p_global_daily_limit integer default 25,
  p_user_concurrency_limit integer default 1, p_global_daily_token_limit bigint default 500000,
  p_global_daily_spend_cap_usd numeric default 0.50, p_lease_seconds integer default 45,
  p_reserved_tokens integer default 0, p_reserved_cost_usd numeric default 0,
  p_direct_user_daily_limit integer default 60, p_direct_global_daily_limit integer default 500,
  p_provider text default null, p_model text default null, p_now timestamptz default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_row public.ai_runtime_settings%rowtype;
begin
  select * into strict v_row from public.ai_runtime_settings where singleton for share;
  -- The seed matches production. After the first edit a pre-HT-AI06B Worker
  -- must fail safely because it cannot enforce runtime access, pause or revisions.
  if v_row.revision <> 1 then
    return jsonb_build_object('allowed',false,'reason','SETTINGS_CHANGED');
  end if;
  return public.hitown_admit_ai_discovery_quota_engine(p_request_id, p_user_id, p_mode,
    least(p_user_daily_limit, (v_row.settings->>'userDailyLimit')::integer), least(p_global_daily_limit, (v_row.settings->>'globalDailyLimit')::integer), p_user_concurrency_limit,
    least(p_global_daily_token_limit, (v_row.settings->>'globalDailyTokenLimit')::bigint), least(p_global_daily_spend_cap_usd, (v_row.settings->>'globalDailySpendCapUsd')::numeric), p_lease_seconds, p_reserved_tokens, p_reserved_cost_usd,
    least(p_direct_user_daily_limit, (v_row.settings->>'directUserDailyLimit')::integer), least(p_direct_global_daily_limit, (v_row.settings->>'directGlobalDailyLimit')::integer), p_provider, p_model, p_now);
end $$;

revoke all on function public.hitown_update_ai_runtime_settings(bigint, uuid, text, jsonb, bigint, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.hitown_update_ai_runtime_settings(bigint, uuid, text, jsonb, bigint, jsonb, boolean) to service_role;
revoke all on function public.hitown_admit_ai_discovery_v3(bigint, text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.hitown_admit_ai_discovery_v3(bigint, text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz) to service_role;
revoke all on function public.hitown_admit_ai_discovery_v2(text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.hitown_admit_ai_discovery_v2(text, uuid, text, integer, integer, integer, bigint, numeric, integer, integer, numeric, integer, integer, text, text, timestamptz) to service_role;
notify pgrst, 'reload schema';
commit;
