-- ============================================================================
-- Hi!Town Consumer PWA — HT-M10B Sync, Auth & Gamification Security Hardening
-- Forward-only, idempotent, non-destructive migration layered on 202612020001:
--   1. Adds tombstones (`deleted_at`, `last_op_at`), clear watermarks
--      (`history_cleared_at`, `personalization_cleared_at`), cart revision
--      concurrency (`cart_revision`, `revision`), and operation payload hashes.
--   2. Enforces strictly server-authoritative gamification (`explorer_xp`,
--      `explorer_level`, `consumer_town_explorer`, `consumer_achievements`,
--      `consumer_progression_events`, `consumer_engagement_progress`):
--      revokes direct client writes and blocks client column tampering via trigger.
--   3. Adds reusable non-financial progression hooks (`consumer_progression_events`,
--      `consumer_engagement_progress`) for future missions, collectibles,
--      seasonal challenges, and mini-games.
--   4. Adds `consumer_merged_accounts` replay protection and atomic,
--      service_role-only RPCs:
--        - `hitown_apply_consumer_sync_batch`
--        - `hitown_merge_consumer_account` (upgraded, idempotent, replay-safe)
--        - `hitown_delete_consumer_account` (atomic cascade preserving inquiries)
-- ============================================================================

-- 1. Tombstones, ordering watermarks, cart revisions & operation conflict hashes
alter table public.consumer_profiles
  add column if not exists history_cleared_at timestamptz,
  add column if not exists personalization_cleared_at timestamptz,
  add column if not exists cart_revision integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_profiles_cart_revision_check'
      and conrelid = 'public.consumer_profiles'::regclass
  ) then
    alter table public.consumer_profiles
      add constraint consumer_profiles_cart_revision_check check (cart_revision >= 0);
  end if;
end $$;

alter table public.consumer_favourite_merchants
  add column if not exists deleted_at timestamptz,
  add column if not exists last_op_at timestamptz not null default timezone('utc', now());

alter table public.consumer_favourite_products
  add column if not exists deleted_at timestamptz,
  add column if not exists last_op_at timestamptz not null default timezone('utc', now());

alter table public.consumer_carts
  add column if not exists revision integer not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_carts_revision_check'
      and conrelid = 'public.consumer_carts'::regclass
  ) then
    alter table public.consumer_carts
      add constraint consumer_carts_revision_check check (revision >= 1);
  end if;
end $$;

alter table public.consumer_sync_operations
  add column if not exists payload_hash text not null default '',
  add column if not exists status text not null default 'applied';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_sync_operations_status_check'
      and conrelid = 'public.consumer_sync_operations'::regclass
  ) then
    alter table public.consumer_sync_operations
      add constraint consumer_sync_operations_status_check
      check (status in ('applied', 'ignored_stale', 'rejected_conflict'));
  end if;
end $$;

create index if not exists idx_consumer_fav_merchants_active
  on public.consumer_favourite_merchants (consumer_id, saved_at desc)
  where deleted_at is null;

create index if not exists idx_consumer_fav_products_active
  on public.consumer_favourite_products (consumer_id, saved_at desc)
  where deleted_at is null;

-- 2. Reusable Non-Financial Gamification Engine Tables (server-authoritative only)
create table if not exists public.consumer_progression_events (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  event_key text not null,
  event_kind text not null check (
    event_kind in (
      'verified_outlet_visit',
      'verified_item_view',
      'verified_favourite',
      'milestone_unlock',
      'town_stamp',
      'mission_progress',
      'collectible_grant',
      'seasonal_challenge',
      'minigame_completion'
    )
  ),
  town_id text references public.towns(id),
  merchant_id text,
  outlet_id text,
  item_id text,
  xp_delta integer not null default 0 check (xp_delta >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, event_key)
);

create index if not exists idx_consumer_progression_events_consumer
  on public.consumer_progression_events (consumer_id, created_at desc);

create table if not exists public.consumer_engagement_progress (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  track_type text not null check (
    track_type in ('mission', 'collectible', 'seasonal_challenge', 'minigame')
  ),
  track_key text not null,
  town_id text references public.towns(id),
  progress_value integer not null default 0 check (progress_value >= 0),
  target_value integer not null default 1 check (target_value >= 1),
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, track_type, track_key)
);

create index if not exists idx_consumer_engagement_progress_consumer
  on public.consumer_engagement_progress (consumer_id, track_type);

drop trigger if exists trg_consumer_engagement_progress_updated_at on public.consumer_engagement_progress;
create trigger trg_consumer_engagement_progress_updated_at
  before update on public.consumer_engagement_progress
  for each row execute function public.set_updated_at();

-- 3. Merged anonymous account tombstone registry (service_role only — blocks replay & makes merge idempotent)
create table if not exists public.consumer_merged_accounts (
  source_consumer_id uuid primary key,
  target_consumer_id uuid not null,
  merged_at timestamptz not null default timezone('utc', now())
);

-- 4. Strict RLS & Least-Privilege Grants for Server-Authoritative Progression Tables
alter table public.consumer_progression_events enable row level security;
alter table public.consumer_engagement_progress enable row level security;
alter table public.consumer_merged_accounts enable row level security;

revoke all on
  public.consumer_progression_events,
  public.consumer_engagement_progress,
  public.consumer_merged_accounts
from anon, authenticated;

-- Authenticated consumers can READ their own authoritative progression, NEVER directly mutate it
grant select on
  public.consumer_progression_events,
  public.consumer_engagement_progress
to authenticated;

grant all on
  public.consumer_progression_events,
  public.consumer_engagement_progress,
  public.consumer_merged_accounts
to service_role;

-- Revoke direct authenticated writes on authoritative progression & sync-log tables from 202612020001
revoke insert, update, delete on
  public.consumer_town_explorer,
  public.consumer_achievements,
  public.consumer_sync_operations
from authenticated;

-- Replace permissive FOR ALL policies with strict SELECT-only policies on authoritative tables
drop policy if exists "Consumer owns rows" on public.consumer_town_explorer;
drop policy if exists "Consumers read own town explorer" on public.consumer_town_explorer;
create policy "Consumers read own town explorer"
  on public.consumer_town_explorer for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_achievements;
drop policy if exists "Consumers read own achievements" on public.consumer_achievements;
create policy "Consumers read own achievements"
  on public.consumer_achievements for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_sync_operations;
drop policy if exists "Consumers read own sync operations" on public.consumer_sync_operations;
create policy "Consumers read own sync operations"
  on public.consumer_sync_operations for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumers read own progression events" on public.consumer_progression_events;
create policy "Consumers read own progression events"
  on public.consumer_progression_events for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumers read own engagement progress" on public.consumer_engagement_progress;
create policy "Consumers read own engagement progress"
  on public.consumer_engagement_progress for select
  to authenticated
  using (auth.uid() = consumer_id);

-- 5. Column-level tampering guard on public.consumer_profiles
--    Blocks authenticated/anon clients from directly modifying server-authoritative
--    progression columns (`explorer_xp`, `explorer_level`, `cart_revision`, `is_anonymous`,
--    `history_cleared_at`, `personalization_cleared_at`, `last_synced_at`) outside trusted server RPCs.
create or replace function public.guard_consumer_profile_authoritative_columns()
returns trigger
language plpgsql
as $$
declare
  v_trusted boolean := coalesce(current_setting('hitown.trusted_server_op', true), '') = 'on';
begin
  if v_trusted or current_user = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.explorer_xp, 0) <> 0
       or coalesce(new.explorer_level, 1) <> 1
       or coalesce(new.cart_revision, 0) <> 0 then
      raise exception 'Direct modification of server-authoritative progression columns is forbidden'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.explorer_xp is distinct from old.explorer_xp
       or new.explorer_level is distinct from old.explorer_level
       or new.cart_revision is distinct from old.cart_revision
       or new.is_anonymous is distinct from old.is_anonymous
       or new.history_cleared_at is distinct from old.history_cleared_at
       or new.personalization_cleared_at is distinct from old.personalization_cleared_at then
      raise exception 'Direct modification of server-authoritative progression columns is forbidden'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_consumer_profile_authoritative on public.consumer_profiles;
create trigger trg_guard_consumer_profile_authoritative
  before insert or update on public.consumer_profiles
  for each row execute function public.guard_consumer_profile_authoritative_columns();

-- 6. Internal helper to recompute authoritative non-financial XP, Level & Milestones
create or replace function public.hitown_recompute_consumer_progression(
  p_consumer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unique_outlets integer := 0;
  v_unique_items integer := 0;
  v_explored_towns integer := 0;
  v_total_favourites integer := 0;
  v_milestone_xp integer := 0;
  v_stamp_xp integer := 0;
  v_extra_event_xp integer := 0;
  v_total_xp integer := 0;
  v_level integer := 1;
  v_unlocked text[] := '{}'::text[];
  v_now timestamptz := timezone('utc', now());
begin
  perform set_config('hitown.trusted_server_op', 'on', true);

  select count(distinct oid) into v_unique_outlets
  from (
    select unnest(visited_outlet_ids) as oid
    from public.consumer_town_explorer
    where consumer_id = p_consumer_id
  ) t;

  select count(distinct iid) into v_unique_items
  from (
    select unnest(viewed_item_ids) as iid
    from public.consumer_town_explorer
    where consumer_id = p_consumer_id
  ) t;

  select count(*) into v_explored_towns
  from public.consumer_town_explorer
  where consumer_id = p_consumer_id
    and (coalesce(array_length(visited_outlet_ids, 1), 0) > 0
      or coalesce(array_length(viewed_item_ids, 1), 0) > 0);

  -- Count ONLY server-verified active favourites (prevents unlocking favourite_curator with fabricated IDs)
  select
    (
      select count(*)
      from public.consumer_favourite_merchants fm
      where fm.consumer_id = p_consumer_id
        and fm.deleted_at is null
        and exists (
          select 1 from public.consumer_progression_events pe
          where pe.consumer_id = p_consumer_id
            and pe.event_kind = 'verified_favourite'
            and pe.outlet_id = fm.outlet_id
            and pe.merchant_id = fm.merchant_id
            and pe.item_id is null
        )
    )
    + (
      select count(*)
      from public.consumer_favourite_products fp
      where fp.consumer_id = p_consumer_id
        and fp.deleted_at is null
        and exists (
          select 1 from public.consumer_progression_events pe
          where pe.consumer_id = p_consumer_id
            and pe.event_kind = 'verified_favourite'
            and pe.outlet_id = fp.outlet_id
            and pe.item_id = fp.item_id
        )
    )
  into v_total_favourites;

  -- Evaluate deterministic non-financial milestones strictly from verified DB rows
  if v_unique_outlets >= 1 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'first_spot', 25, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  if v_unique_items >= 3 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'curious_taster', 35, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  if v_unique_outlets >= 3 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'local_regular', 60, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  if v_unique_outlets >= 5 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'neighborhood_pro', 100, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  if v_explored_towns >= 2 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'town_hopper', 80, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  if v_total_favourites >= 3 then
    insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, unlocked_at)
    values (p_consumer_id, 'favourite_curator', 50, v_now)
    on conflict (consumer_id, milestone_id) do nothing;
  end if;

  -- Record milestone unlocks into append-only progression ledger
  insert into public.consumer_progression_events (
    consumer_id, event_key, event_kind, xp_delta, metadata, created_at
  )
  select
    p_consumer_id,
    'milestone:' || a.milestone_id,
    'milestone_unlock',
    a.xp_awarded,
    jsonb_build_object('milestone_id', a.milestone_id),
    a.unlocked_at
  from public.consumer_achievements a
  where a.consumer_id = p_consumer_id
  on conflict (consumer_id, event_key) do nothing;

  select
    coalesce(sum(xp_awarded), 0),
    coalesce(array_agg(milestone_id order by unlocked_at asc), '{}'::text[])
  into v_milestone_xp, v_unlocked
  from public.consumer_achievements
  where consumer_id = p_consumer_id;

  -- Future-ready bonus XP from missions/collectibles/challenges/minigames
  select coalesce(sum(xp_delta), 0) into v_extra_event_xp
  from public.consumer_progression_events
  where consumer_id = p_consumer_id
    and event_kind in ('mission_progress', 'collectible_grant', 'seasonal_challenge', 'minigame_completion');

  v_stamp_xp := least(200, v_explored_towns * 15);
  v_total_xp := v_milestone_xp + v_stamp_xp + v_extra_event_xp;

  v_level := case
    when v_total_xp >= 700 then 6
    when v_total_xp >= 450 then 5
    when v_total_xp >= 280 then 4
    when v_total_xp >= 150 then 3
    when v_total_xp >= 60 then 2
    else 1
  end;

  update public.consumer_profiles
  set
    explorer_xp = v_total_xp,
    explorer_level = v_level,
    last_synced_at = v_now
  where id = p_consumer_id;

  return jsonb_build_object(
    'explorer_xp', v_total_xp,
    'explorer_level', v_level,
    'unlocked_milestones', to_jsonb(v_unlocked)
  );
end;
$$;

-- ============================================================================
-- 7. RPC 1 (service_role only): Atomic Operation-Based Consumer Sync Batch
--    - Single transaction: any constraint, FK, operation-id conflict, or cart
--      revision conflict rolls back the entire batch cleanly.
--    - Enforces tombstones & clear watermarks so stale offline ops NEVER
--      resurrect deleted favourites or cleared browsing history.
--    - Only server-validated `p_verified_events` can advance Town Passport
--      stamps and non-financial Explorer XP/Level.
-- ============================================================================
create or replace function public.hitown_apply_consumer_sync_batch(
  p_consumer_id uuid,
  p_is_anonymous boolean default false,
  p_email text default null,
  p_operations jsonb default '[]'::jsonb,
  p_verified_events jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_profile public.consumer_profiles%rowtype;
  v_op jsonb;
  v_op_id text;
  v_op_type text;
  v_op_hash text;
  v_op_ts timestamptz;
  v_payload jsonb;
  v_existing_op public.consumer_sync_operations%rowtype;
  v_applied_ids text[] := '{}'::text[];
  v_duplicate_ids text[] := '{}'::text[];
  v_stale_ids text[] := '{}'::text[];
  v_status text;
  v_existing_ts timestamptz;
  v_watermark timestamptz;
  v_expected_rev integer;
  v_cart_json jsonb;
  v_cart_item jsonb;
  v_ve jsonb;
  v_ve_kind text;
  v_ve_town text;
  v_ve_outlet text;
  v_ve_item text;
  v_ve_merchant text;
  v_ve_ts timestamptz;
  v_prog jsonb;
begin
  if p_consumer_id is null then
    raise exception 'consumer_id_required' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.consumer_merged_accounts
    where source_consumer_id = p_consumer_id
  ) then
    raise exception 'consumer_account_merged' using errcode = '42501';
  end if;

  perform set_config('hitown.trusted_server_op', 'on', true);

  -- Ensure profile row exists and lock it FOR UPDATE to serialize concurrent multi-device syncs
  insert into public.consumer_profiles (
    id, email, preferred_town_id, preferred_locale, is_anonymous, last_synced_at
  )
  values (
    p_consumer_id, p_email, 'batu_pahat', 'en', coalesce(p_is_anonymous, false), v_now
  )
  on conflict (id) do update
  set
    email = coalesce(excluded.email, public.consumer_profiles.email),
    is_anonymous = excluded.is_anonymous,
    last_synced_at = v_now;

  select * into v_profile
  from public.consumer_profiles
  where id = p_consumer_id
  for update;

  -- Process each client operation transactionally
  for v_op in select * from jsonb_array_elements(coalesce(p_operations, '[]'::jsonb))
  loop
    v_op_id := nullif(trim(coalesce(v_op->>'operation_id', '')), '');
    v_op_type := nullif(trim(coalesce(v_op->>'op_type', '')), '');
    v_op_hash := coalesce(v_op->>'payload_hash', '');
    v_op_ts := coalesce((v_op->>'client_timestamp')::timestamptz, v_now);
    v_payload := coalesce(v_op->'payload', '{}'::jsonb);

    if v_op_id is null or v_op_type is null then
      raise exception 'invalid_sync_operation' using errcode = '22023';
    end if;

    -- Idempotency & conflict check on operation_id
    select * into v_existing_op
    from public.consumer_sync_operations
    where consumer_id = p_consumer_id and operation_id = v_op_id;

    if found then
      if coalesce(v_existing_op.payload_hash, '') = v_op_hash then
        v_duplicate_ids := array_append(v_duplicate_ids, v_op_id);
        continue;
      else
        raise exception 'operation_id_conflict:%', v_op_id using errcode = '23505';
      end if;
    end if;

    v_status := 'applied';

    if v_op_type = 'profile_update' then
      update public.consumer_profiles
      set
        display_name = case
          when v_payload ? 'display_name' then nullif(trim(coalesce(v_payload->>'display_name', '')), '')
          else display_name
        end,
        preferred_town_id = case
          when v_payload ? 'preferred_town_id' and nullif(trim(v_payload->>'preferred_town_id'), '') is not null
            then trim(v_payload->>'preferred_town_id')
          else preferred_town_id
        end,
        preferred_locale = case
          when v_payload ? 'preferred_locale' and v_payload->>'preferred_locale' in ('en', 'bm', 'zh')
            then v_payload->>'preferred_locale'
          else preferred_locale
        end,
        recent_town_ids = case
          when v_payload ? 'recent_town_ids' and jsonb_typeof(v_payload->'recent_town_ids') = 'array'
            then array(
              select distinct trim(x)
              from jsonb_array_elements_text(v_payload->'recent_town_ids') as x
              where trim(x) <> ''
              limit 5
            )
          else recent_town_ids
        end,
        last_synced_at = v_now
      where id = p_consumer_id;

    elsif v_op_type = 'notification_prefs_update' then
      update public.consumer_profiles
      set
        notification_preferences = jsonb_build_object(
          'inquiry_updates', coalesce((v_payload->>'inquiry_updates')::boolean, (notification_preferences->>'inquiry_updates')::boolean, true),
          'local_deals', coalesce((v_payload->>'local_deals')::boolean, (notification_preferences->>'local_deals')::boolean, false),
          'town_launches', coalesce((v_payload->>'town_launches')::boolean, (notification_preferences->>'town_launches')::boolean, false),
          'push_enabled', false
        ),
        last_synced_at = v_now
      where id = p_consumer_id;

    elsif v_op_type = 'fav_merchant_add' then
      select last_op_at into v_existing_ts
      from public.consumer_favourite_merchants
      where consumer_id = p_consumer_id
        and merchant_id = (v_payload->>'merchant_id')
        and outlet_id = (v_payload->>'outlet_id');

      v_watermark := greatest(
        coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz),
        coalesce(v_existing_ts, '-infinity'::timestamptz)
      );

      if v_op_ts <= v_watermark then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_favourite_merchants (
          consumer_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
        )
        values (
          p_consumer_id,
          v_payload->>'merchant_id',
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'label_hint', ''),
          v_op_ts,
          null,
          v_op_ts
        )
        on conflict (consumer_id, merchant_id, outlet_id) do update
        set
          town_id = excluded.town_id,
          label_hint = coalesce(excluded.label_hint, public.consumer_favourite_merchants.label_hint),
          saved_at = excluded.saved_at,
          deleted_at = null,
          last_op_at = excluded.last_op_at;
      end if;

    elsif v_op_type = 'fav_merchant_remove' then
      select last_op_at into v_existing_ts
      from public.consumer_favourite_merchants
      where consumer_id = p_consumer_id
        and merchant_id = (v_payload->>'merchant_id')
        and outlet_id = (v_payload->>'outlet_id');

      if v_existing_ts is not null and v_op_ts < v_existing_ts then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_favourite_merchants (
          consumer_id, merchant_id, outlet_id, town_id, saved_at, deleted_at, last_op_at
        )
        values (
          p_consumer_id,
          v_payload->>'merchant_id',
          v_payload->>'outlet_id',
          coalesce(nullif(v_payload->>'town_id', ''), 'batu_pahat'),
          v_op_ts,
          v_op_ts,
          v_op_ts
        )
        on conflict (consumer_id, merchant_id, outlet_id) do update
        set
          deleted_at = excluded.deleted_at,
          last_op_at = excluded.last_op_at;
      end if;

    elsif v_op_type = 'fav_product_add' then
      select last_op_at into v_existing_ts
      from public.consumer_favourite_products
      where consumer_id = p_consumer_id
        and outlet_id = (v_payload->>'outlet_id')
        and item_id = (v_payload->>'item_id');

      v_watermark := greatest(
        coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz),
        coalesce(v_existing_ts, '-infinity'::timestamptz)
      );

      if v_op_ts <= v_watermark then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_favourite_products (
          consumer_id, item_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
        )
        values (
          p_consumer_id,
          v_payload->>'item_id',
          v_payload->>'merchant_id',
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'label_hint', ''),
          v_op_ts,
          null,
          v_op_ts
        )
        on conflict (consumer_id, outlet_id, item_id) do update
        set
          town_id = excluded.town_id,
          label_hint = coalesce(excluded.label_hint, public.consumer_favourite_products.label_hint),
          saved_at = excluded.saved_at,
          deleted_at = null,
          last_op_at = excluded.last_op_at;
      end if;

    elsif v_op_type = 'fav_product_remove' then
      select last_op_at into v_existing_ts
      from public.consumer_favourite_products
      where consumer_id = p_consumer_id
        and outlet_id = (v_payload->>'outlet_id')
        and item_id = (v_payload->>'item_id');

      if v_existing_ts is not null and v_op_ts < v_existing_ts then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_favourite_products (
          consumer_id, item_id, merchant_id, outlet_id, town_id, saved_at, deleted_at, last_op_at
        )
        values (
          p_consumer_id,
          v_payload->>'item_id',
          coalesce(nullif(v_payload->>'merchant_id', ''), v_payload->>'outlet_id'),
          v_payload->>'outlet_id',
          coalesce(nullif(v_payload->>'town_id', ''), 'batu_pahat'),
          v_op_ts,
          v_op_ts,
          v_op_ts
        )
        on conflict (consumer_id, outlet_id, item_id) do update
        set
          deleted_at = excluded.deleted_at,
          last_op_at = excluded.last_op_at;
      end if;

    elsif v_op_type = 'recent_outlet_add' then
      v_watermark := greatest(
        coalesce(v_profile.history_cleared_at, '-infinity'::timestamptz),
        coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz)
      );
      if v_op_ts <= v_watermark then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_recent_outlets (
          consumer_id, merchant_id, outlet_id, town_id, category_id, viewed_at
        )
        values (
          p_consumer_id,
          coalesce(nullif(v_payload->>'merchant_id', ''), v_payload->>'outlet_id'),
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'category_id', ''),
          v_op_ts
        )
        on conflict (consumer_id, outlet_id) do update
        set
          merchant_id = excluded.merchant_id,
          town_id = excluded.town_id,
          category_id = coalesce(excluded.category_id, public.consumer_recent_outlets.category_id),
          viewed_at = greatest(public.consumer_recent_outlets.viewed_at, excluded.viewed_at);
      end if;

    elsif v_op_type = 'recent_product_add' then
      v_watermark := greatest(
        coalesce(v_profile.history_cleared_at, '-infinity'::timestamptz),
        coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz)
      );
      if v_op_ts <= v_watermark then
        v_status := 'ignored_stale';
      else
        insert into public.consumer_recent_products (
          consumer_id, item_id, merchant_id, outlet_id, town_id, category_id, viewed_at
        )
        values (
          p_consumer_id,
          v_payload->>'item_id',
          v_payload->>'merchant_id',
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'category_id', ''),
          v_op_ts
        )
        on conflict (consumer_id, outlet_id, item_id) do update
        set
          town_id = excluded.town_id,
          category_id = coalesce(excluded.category_id, public.consumer_recent_products.category_id),
          viewed_at = greatest(public.consumer_recent_products.viewed_at, excluded.viewed_at);
      end if;

    elsif v_op_type = 'clear_history' then
      if v_profile.history_cleared_at is null or v_op_ts > v_profile.history_cleared_at then
        v_profile.history_cleared_at := v_op_ts;
        update public.consumer_profiles
        set history_cleared_at = v_op_ts, last_synced_at = v_now
        where id = p_consumer_id;
      end if;
      delete from public.consumer_recent_outlets
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;
      delete from public.consumer_recent_products
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;

    elsif v_op_type = 'clear_personalization' then
      if v_profile.personalization_cleared_at is null or v_op_ts > v_profile.personalization_cleared_at then
        v_profile.personalization_cleared_at := v_op_ts;
        v_profile.history_cleared_at := greatest(coalesce(v_profile.history_cleared_at, '-infinity'::timestamptz), v_op_ts);
        update public.consumer_profiles
        set
          personalization_cleared_at = v_profile.personalization_cleared_at,
          history_cleared_at = v_profile.history_cleared_at,
          last_synced_at = v_now
        where id = p_consumer_id;
      end if;

      -- Tombstone active favourites older than clear watermark so stale offline adds cannot revive them
      update public.consumer_favourite_merchants
      set deleted_at = v_op_ts, last_op_at = v_op_ts
      where consumer_id = p_consumer_id and last_op_at <= v_op_ts and deleted_at is null;

      update public.consumer_favourite_products
      set deleted_at = v_op_ts, last_op_at = v_op_ts
      where consumer_id = p_consumer_id and last_op_at <= v_op_ts and deleted_at is null;

      delete from public.consumer_recent_outlets
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;
      delete from public.consumer_recent_products
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;
      delete from public.consumer_town_explorer
      where consumer_id = p_consumer_id and last_explored_at <= v_op_ts;
      delete from public.consumer_achievements
      where consumer_id = p_consumer_id and unlocked_at <= v_op_ts;
      delete from public.consumer_progression_events
      where consumer_id = p_consumer_id and created_at <= v_op_ts;

    elsif v_op_type = 'cart_upsert' then
      v_expected_rev := case
        when v_payload ? 'expected_revision' and v_payload->>'expected_revision' is not null
          then (v_payload->>'expected_revision')::integer
        else null
      end;

      if v_expected_rev is not null and v_expected_rev <> v_profile.cart_revision then
        raise exception 'cart_revision_conflict:%:%', v_expected_rev, v_profile.cart_revision
          using errcode = '40001';
      end if;

      v_cart_json := v_payload->'cart';
      if v_cart_json is null or jsonb_typeof(v_cart_json) <> 'object' then
        raise exception 'invalid_cart_payload' using errcode = '22023';
      end if;

      v_profile.cart_revision := v_profile.cart_revision + 1;
      update public.consumer_profiles
      set cart_revision = v_profile.cart_revision, last_synced_at = v_now
      where id = p_consumer_id;

      insert into public.consumer_carts (
        consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id,
        catalog_version, fulfillment_modes, delivery_fee_type, delivery_note,
        contact_channels, revision
      )
      values (
        p_consumer_id,
        v_cart_json->>'merchant_id',
        v_cart_json->>'merchant_name',
        v_cart_json->>'outlet_id',
        v_cart_json->>'outlet_name',
        v_cart_json->>'town_id',
        coalesce(v_cart_json->>'catalog_version', ''),
        coalesce(
          array(select jsonb_array_elements_text(v_cart_json->'fulfillment_modes')),
          array['self_pickup']::text[]
        ),
        coalesce(nullif(v_cart_json->>'delivery_fee_type', ''), 'merchant_quote'),
        coalesce(v_cart_json->'delivery_note', '{}'::jsonb),
        coalesce(v_cart_json->'contact_channels', '{}'::jsonb),
        v_profile.cart_revision
      )
      on conflict (consumer_id) do update
      set
        merchant_id = excluded.merchant_id,
        merchant_name = excluded.merchant_name,
        outlet_id = excluded.outlet_id,
        outlet_name = excluded.outlet_name,
        town_id = excluded.town_id,
        catalog_version = excluded.catalog_version,
        fulfillment_modes = excluded.fulfillment_modes,
        delivery_fee_type = excluded.delivery_fee_type,
        delivery_note = excluded.delivery_note,
        contact_channels = excluded.contact_channels,
        revision = excluded.revision;

      delete from public.consumer_cart_items where consumer_id = p_consumer_id;

      for v_cart_item in select * from jsonb_array_elements(coalesce(v_cart_json->'items', '[]'::jsonb))
      loop
        insert into public.consumer_cart_items (
          consumer_id, cart_line_id, product_id, product_name, image_url,
          unit_price_sen, extra_choice_surcharge_sen, quantity, selected_options, item_note
        )
        values (
          p_consumer_id,
          v_cart_item->>'cart_line_id',
          v_cart_item->>'product_id',
          coalesce(v_cart_item->'product_name', '{}'::jsonb),
          coalesce(v_cart_item->>'image_url', ''),
          (v_cart_item->>'unit_price_sen')::integer,
          coalesce((v_cart_item->>'extra_choice_surcharge_sen')::integer, 0),
          (v_cart_item->>'quantity')::integer,
          coalesce(v_cart_item->'selected_options', '[]'::jsonb),
          nullif(v_cart_item->>'item_note', '')
        );
      end loop;

    elsif v_op_type = 'cart_clear' then
      v_expected_rev := case
        when v_payload ? 'expected_revision' and v_payload->>'expected_revision' is not null
          then (v_payload->>'expected_revision')::integer
        else null
      end;

      if v_expected_rev is not null and v_expected_rev <> v_profile.cart_revision then
        raise exception 'cart_revision_conflict:%:%', v_expected_rev, v_profile.cart_revision
          using errcode = '40001';
      end if;

      v_profile.cart_revision := v_profile.cart_revision + 1;
      update public.consumer_profiles
      set cart_revision = v_profile.cart_revision, last_synced_at = v_now
      where id = p_consumer_id;

      delete from public.consumer_carts where consumer_id = p_consumer_id;

    else
      raise exception 'unsupported_op_type:%', v_op_type using errcode = '22023';
    end if;

    insert into public.consumer_sync_operations (
      consumer_id, operation_id, op_type, payload_hash, status, client_timestamp, applied_at
    )
    values (
      p_consumer_id, v_op_id, v_op_type, v_op_hash, v_status, v_op_ts, v_now
    );

    if v_status = 'ignored_stale' then
      v_stale_ids := array_append(v_stale_ids, v_op_id);
    else
      v_applied_ids := array_append(v_applied_ids, v_op_id);
    end if;
  end loop;

  -- Apply ONLY server-verified exploration events (validated against real marketplace entities)
  for v_ve in select * from jsonb_array_elements(coalesce(p_verified_events, '[]'::jsonb))
  loop
    v_ve_kind := v_ve->>'event_kind';
    v_ve_town := nullif(trim(coalesce(v_ve->>'town_id', '')), '');
    v_ve_outlet := nullif(trim(coalesce(v_ve->>'outlet_id', '')), '');
    v_ve_item := nullif(trim(coalesce(v_ve->>'item_id', '')), '');
    v_ve_merchant := nullif(trim(coalesce(v_ve->>'merchant_id', '')), '');
    v_ve_ts := coalesce((v_ve->>'observed_at')::timestamptz, v_now);

    if v_ve_town is null or v_ve_ts <= coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz) then
      continue;
    end if;

    if v_ve_kind = 'verified_outlet_visit' and v_ve_outlet is not null then
      insert into public.consumer_town_explorer (
        consumer_id, town_id, visited_outlet_ids, viewed_item_ids, first_explored_at, last_explored_at
      )
      values (
        p_consumer_id, v_ve_town, array[v_ve_outlet]::text[], '{}'::text[], v_ve_ts, v_ve_ts
      )
      on conflict (consumer_id, town_id) do update
      set
        visited_outlet_ids = array(
          select distinct unnest(public.consumer_town_explorer.visited_outlet_ids || array[v_ve_outlet]::text[])
        ),
        first_explored_at = least(public.consumer_town_explorer.first_explored_at, v_ve_ts),
        last_explored_at = greatest(public.consumer_town_explorer.last_explored_at, v_ve_ts);

      insert into public.consumer_progression_events (
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, xp_delta, created_at
      )
      values (
        p_consumer_id,
        'outlet_visit:' || v_ve_town || ':' || v_ve_outlet,
        'verified_outlet_visit',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        0,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;

    elsif v_ve_kind = 'verified_item_view' and v_ve_outlet is not null and v_ve_item is not null then
      insert into public.consumer_town_explorer (
        consumer_id, town_id, visited_outlet_ids, viewed_item_ids, first_explored_at, last_explored_at
      )
      values (
        p_consumer_id, v_ve_town, '{}'::text[], array[v_ve_item]::text[], v_ve_ts, v_ve_ts
      )
      on conflict (consumer_id, town_id) do update
      set
        viewed_item_ids = array(
          select distinct unnest(public.consumer_town_explorer.viewed_item_ids || array[v_ve_item]::text[])
        ),
        first_explored_at = least(public.consumer_town_explorer.first_explored_at, v_ve_ts),
        last_explored_at = greatest(public.consumer_town_explorer.last_explored_at, v_ve_ts);

      insert into public.consumer_progression_events (
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id, xp_delta, created_at
      )
      values (
        p_consumer_id,
        'item_view:' || v_ve_town || ':' || v_ve_outlet || ':' || v_ve_item,
        'verified_item_view',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        v_ve_item,
        0,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;

    elsif v_ve_kind = 'verified_favourite' and v_ve_outlet is not null then
      insert into public.consumer_progression_events (
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id, xp_delta, created_at
      )
      values (
        p_consumer_id,
        case
          when v_ve_item is not null then 'fav_item:' || v_ve_outlet || ':' || v_ve_item
          else 'fav_merchant:' || coalesce(v_ve_merchant, v_ve_outlet) || ':' || v_ve_outlet
        end,
        'verified_favourite',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        v_ve_item,
        0,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;
    end if;
  end loop;

  -- Recompute authoritative XP, level & achievements inside the same transaction
  v_prog := public.hitown_recompute_consumer_progression(p_consumer_id);

  return jsonb_build_object(
    'outcome', 'applied',
    'applied_op_ids', to_jsonb(v_applied_ids),
    'duplicate_op_ids', to_jsonb(v_duplicate_ids),
    'stale_op_ids', to_jsonb(v_stale_ids),
    'cart_revision', v_profile.cart_revision,
    'explorer_xp', v_prog->'explorer_xp',
    'explorer_level', v_prog->'explorer_level',
    'unlocked_milestones', v_prog->'unlocked_milestones'
  );
end;
$$;

-- ============================================================================
-- 8. RPC 2 (service_role only): Hardened Idempotent Account Merge
--    - Checks `consumer_merged_accounts` so retries are idempotent and merged
--      anonymous accounts can NEVER replay old activity or merge elsewhere.
--    - Respects favourite tombstones (`last_op_at` / `deleted_at`) and merges
--      verified progression + recomputes authoritative XP/level.
-- ============================================================================
create or replace function public.hitown_merge_consumer_account(
  p_source_consumer_id uuid,
  p_target_consumer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev_merge public.consumer_merged_accounts%rowtype;
  v_src public.consumer_profiles%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_merged_fav_merchants integer := 0;
  v_merged_fav_products integer := 0;
  v_merged_towns integer := 0;
  v_merged_achievements integer := 0;
  v_merged_inquiries integer := 0;
  v_prog jsonb;
begin
  if p_source_consumer_id is null or p_target_consumer_id is null then
    raise exception 'source and target consumer ids are required' using errcode = '22023';
  end if;

  if p_source_consumer_id = p_target_consumer_id then
    return jsonb_build_object('outcome', 'noop_same_account');
  end if;

  perform set_config('hitown.trusted_server_op', 'on', true);

  -- Idempotent retry check / replay guard
  select * into v_prev_merge
  from public.consumer_merged_accounts
  where source_consumer_id = p_source_consumer_id
  for update;

  if found then
    if v_prev_merge.target_consumer_id = p_target_consumer_id then
      return jsonb_build_object('outcome', 'already_merged');
    else
      return jsonb_build_object('outcome', 'already_merged_elsewhere');
    end if;
  end if;

  select * into v_src
  from public.consumer_profiles
  where id = p_source_consumer_id
  for update;

  if not found then
    -- Record tombstone to ensure idempotency if source never created a profile row
    insert into public.consumer_merged_accounts (source_consumer_id, target_consumer_id, merged_at)
    values (p_source_consumer_id, p_target_consumer_id, v_now)
    on conflict (source_consumer_id) do nothing;
    return jsonb_build_object('outcome', 'source_not_found');
  end if;

  -- Ensure target profile exists & lock FOR UPDATE
  insert into public.consumer_profiles (
    id, display_name, preferred_town_id, preferred_locale, is_anonymous, last_synced_at
  )
  values (
    p_target_consumer_id,
    v_src.display_name,
    coalesce(v_src.preferred_town_id, 'batu_pahat'),
    coalesce(v_src.preferred_locale, 'en'),
    false,
    v_now
  )
  on conflict (id) do update
  set
    display_name = coalesce(public.consumer_profiles.display_name, excluded.display_name),
    is_anonymous = false,
    last_synced_at = v_now;

  perform 1 from public.consumer_profiles where id = p_target_consumer_id for update;

  -- Merge favourite merchants respecting tombstones & latest last_op_at
  insert into public.consumer_favourite_merchants (
    consumer_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
  )
  select
    p_target_consumer_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
  from public.consumer_favourite_merchants
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, merchant_id, outlet_id) do update
  set
    deleted_at = case
      when excluded.last_op_at > public.consumer_favourite_merchants.last_op_at then excluded.deleted_at
      else public.consumer_favourite_merchants.deleted_at
    end,
    saved_at = greatest(public.consumer_favourite_merchants.saved_at, excluded.saved_at),
    last_op_at = greatest(public.consumer_favourite_merchants.last_op_at, excluded.last_op_at);
  get diagnostics v_merged_fav_merchants = row_count;

  -- Merge favourite products respecting tombstones & latest last_op_at
  insert into public.consumer_favourite_products (
    consumer_id, item_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
  )
  select
    p_target_consumer_id, item_id, merchant_id, outlet_id, town_id, label_hint, saved_at, deleted_at, last_op_at
  from public.consumer_favourite_products
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id, item_id) do update
  set
    deleted_at = case
      when excluded.last_op_at > public.consumer_favourite_products.last_op_at then excluded.deleted_at
      else public.consumer_favourite_products.deleted_at
    end,
    saved_at = greatest(public.consumer_favourite_products.saved_at, excluded.saved_at),
    last_op_at = greatest(public.consumer_favourite_products.last_op_at, excluded.last_op_at);
  get diagnostics v_merged_fav_products = row_count;

  -- Merge recent outlets
  insert into public.consumer_recent_outlets (
    consumer_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  )
  select
    p_target_consumer_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  from public.consumer_recent_outlets
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id) do update
  set viewed_at = greatest(public.consumer_recent_outlets.viewed_at, excluded.viewed_at);

  -- Merge recent products
  insert into public.consumer_recent_products (
    consumer_id, item_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  )
  select
    p_target_consumer_id, item_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  from public.consumer_recent_products
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id, item_id) do update
  set viewed_at = greatest(public.consumer_recent_products.viewed_at, excluded.viewed_at);

  -- Merge verified Town Explorer passport stamps
  insert into public.consumer_town_explorer (
    consumer_id, town_id, visited_outlet_ids, viewed_item_ids, first_explored_at, last_explored_at
  )
  select
    p_target_consumer_id, town_id, visited_outlet_ids, viewed_item_ids, first_explored_at, last_explored_at
  from public.consumer_town_explorer
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, town_id) do update
  set
    visited_outlet_ids = array(
      select distinct unnest(public.consumer_town_explorer.visited_outlet_ids || excluded.visited_outlet_ids)
    ),
    viewed_item_ids = array(
      select distinct unnest(public.consumer_town_explorer.viewed_item_ids || excluded.viewed_item_ids)
    ),
    first_explored_at = least(public.consumer_town_explorer.first_explored_at, excluded.first_explored_at),
    last_explored_at = greatest(public.consumer_town_explorer.last_explored_at, excluded.last_explored_at);
  get diagnostics v_merged_towns = row_count;

  -- Merge verified achievements & progression ledger
  insert into public.consumer_achievements (
    consumer_id, milestone_id, xp_awarded, unlocked_at
  )
  select p_target_consumer_id, milestone_id, xp_awarded, unlocked_at
  from public.consumer_achievements
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, milestone_id) do nothing;
  get diagnostics v_merged_achievements = row_count;

  insert into public.consumer_progression_events (
    consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id, xp_delta, metadata, created_at
  )
  select
    p_target_consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id, xp_delta, metadata, created_at
  from public.consumer_progression_events
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, event_key) do nothing;

  insert into public.consumer_engagement_progress (
    consumer_id, track_type, track_key, town_id, progress_value, target_value, completed_at, metadata
  )
  select
    p_target_consumer_id, track_type, track_key, town_id, progress_value, target_value, completed_at, metadata
  from public.consumer_engagement_progress
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, track_type, track_key) do update
  set
    progress_value = greatest(public.consumer_engagement_progress.progress_value, excluded.progress_value),
    completed_at = coalesce(public.consumer_engagement_progress.completed_at, excluded.completed_at);

  -- Copy cart only if target does not already have one, incrementing target cart_revision
  if not exists (select 1 from public.consumer_carts where consumer_id = p_target_consumer_id)
     and exists (select 1 from public.consumer_carts where consumer_id = p_source_consumer_id) then
    update public.consumer_profiles
    set cart_revision = cart_revision + 1
    where id = p_target_consumer_id;

    insert into public.consumer_carts (
      consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id,
      catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels, revision
    )
    select
      p_target_consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id,
      catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels,
      (select cart_revision from public.consumer_profiles where id = p_target_consumer_id)
    from public.consumer_carts
    where consumer_id = p_source_consumer_id;

    insert into public.consumer_cart_items (
      consumer_id, cart_line_id, product_id, product_name, image_url,
      unit_price_sen, extra_choice_surcharge_sen, quantity, selected_options, item_note
    )
    select
      p_target_consumer_id, cart_line_id, product_id, product_name, image_url,
      unit_price_sen, extra_choice_surcharge_sen, quantity, selected_options, item_note
    from public.consumer_cart_items
    where consumer_id = p_source_consumer_id
    on conflict (consumer_id, cart_line_id) do nothing;
  end if;

  -- Transfer any inquiries linked to the anonymous consumer_id
  update public.inquiries
  set consumer_id = p_target_consumer_id
  where consumer_id = p_source_consumer_id;
  get diagnostics v_merged_inquiries = row_count;

  -- Record replay-protection tombstone BEFORE deleting source profile
  insert into public.consumer_merged_accounts (source_consumer_id, target_consumer_id, merged_at)
  values (p_source_consumer_id, p_target_consumer_id, v_now)
  on conflict (source_consumer_id) do nothing;

  delete from public.consumer_profiles where id = p_source_consumer_id;

  v_prog := public.hitown_recompute_consumer_progression(p_target_consumer_id);

  return jsonb_build_object(
    'outcome', 'merged',
    'merged_fav_merchants', v_merged_fav_merchants,
    'merged_fav_products', v_merged_fav_products,
    'merged_towns', v_merged_towns,
    'merged_achievements', v_merged_achievements,
    'merged_inquiries', v_merged_inquiries,
    'explorer_xp', v_prog->'explorer_xp',
    'explorer_level', v_prog->'explorer_level'
  );
end;
$$;

-- ============================================================================
-- 9. RPC 3 (service_role only): Atomic Consumer Account & Data Deletion
--    Deletes consumer profile (cascading favourites, recents, cart, town
--    explorer, achievements, progression events, engagement progress, sync ops)
--    while preserving merchant inquiries (`consumer_id = NULL` via FK).
-- ============================================================================
create or replace function public.hitown_delete_consumer_account(
  p_consumer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_profiles integer := 0;
  v_detached_inquiries integer := 0;
begin
  if p_consumer_id is null then
    raise exception 'consumer_id_required' using errcode = '22023';
  end if;

  perform set_config('hitown.trusted_server_op', 'on', true);

  update public.inquiries
  set consumer_id = null
  where consumer_id = p_consumer_id;
  get diagnostics v_detached_inquiries = row_count;

  delete from public.consumer_merged_accounts
  where source_consumer_id = p_consumer_id or target_consumer_id = p_consumer_id;

  delete from public.consumer_profiles
  where id = p_consumer_id;
  get diagnostics v_deleted_profiles = row_count;

  return jsonb_build_object(
    'outcome', 'deleted',
    'deleted_profiles', v_deleted_profiles,
    'detached_inquiries', v_detached_inquiries
  );
end;
$$;

-- Restrict ALL HT-M10B SECURITY DEFINER RPCs strictly to service_role
revoke all on function public.hitown_recompute_consumer_progression(uuid) from public, anon, authenticated;
grant execute on function public.hitown_recompute_consumer_progression(uuid) to service_role;

revoke all on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) to service_role;

revoke all on function public.hitown_merge_consumer_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hitown_merge_consumer_account(uuid, uuid) to service_role;

revoke all on function public.hitown_delete_consumer_account(uuid) from public, anon, authenticated;
grant execute on function public.hitown_delete_consumer_account(uuid) to service_role;
