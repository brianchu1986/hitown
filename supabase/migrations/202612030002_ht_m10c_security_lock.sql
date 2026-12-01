-- ============================================================================
-- Hi!Town Consumer PWA — HT-M10C Final Security Lock Migration
-- Forward-only, idempotent, non-destructive migration layered on 202612030001:
--   1. Revokes ALL direct `authenticated` and `anon` write/delete mutations on
--      `consumer_profiles` and all 6 sync-managed child tables
--      (`consumer_favourite_merchants`, `consumer_favourite_products`,
--       `consumer_recent_outlets`, `consumer_recent_products`,
--       `consumer_carts`, `consumer_cart_items`), replacing `FOR ALL` RLS
--      policies with strict `FOR SELECT` policies so every mutation MUST pass
--      through audited `service_role`-only atomic RPCs.
--   2. Extends `trg_guard_consumer_profile_authoritative` to block direct
--      `INSERT`, `UPDATE`, and `DELETE` on `consumer_profiles` outside trusted
--      server RPCs (defense-in-depth).
--   3. Adds `service_role`-only `hitown_ensure_consumer_profile` RPC for safe
--      profile bootstrap without granting direct client inserts.
--   4. Hardens `hitown_apply_consumer_sync_batch` so every verified progression
--      event MUST bind to an accepted `operation_id` in `v_applied_ids` AND
--      post-date `personalization_cleared_at`, preventing replay after resets
--      or stale/duplicate ops.
-- ============================================================================

-- 1. Track source operation ID on append-only progression ledger
alter table public.consumer_progression_events
  add column if not exists source_operation_id text;

-- 2. Lock down `consumer_profiles` and all 6 sync-managed tables to SELECT-only for `authenticated`
revoke insert, update, delete on
  public.consumer_profiles,
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items
from anon, authenticated;

grant select on
  public.consumer_profiles,
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items
to authenticated;

-- Ensure `service_role` retains full access on all consumer tables
grant all on
  public.consumer_profiles,
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items,
  public.consumer_town_explorer,
  public.consumer_achievements,
  public.consumer_sync_operations,
  public.consumer_progression_events,
  public.consumer_engagement_progress,
  public.consumer_merged_accounts
to service_role;

-- Replace permissive `FOR ALL` policies with strict `FOR SELECT` policies
drop policy if exists "Consumers manage own profile" on public.consumer_profiles;
drop policy if exists "Consumers read own profile" on public.consumer_profiles;
create policy "Consumers read own profile"
  on public.consumer_profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Consumer owns rows" on public.consumer_favourite_merchants;
drop policy if exists "Consumers read own favourite merchants" on public.consumer_favourite_merchants;
create policy "Consumers read own favourite merchants"
  on public.consumer_favourite_merchants for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_favourite_products;
drop policy if exists "Consumers read own favourite products" on public.consumer_favourite_products;
create policy "Consumers read own favourite products"
  on public.consumer_favourite_products for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_recent_outlets;
drop policy if exists "Consumers read own recent outlets" on public.consumer_recent_outlets;
create policy "Consumers read own recent outlets"
  on public.consumer_recent_outlets for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_recent_products;
drop policy if exists "Consumers read own recent products" on public.consumer_recent_products;
create policy "Consumers read own recent products"
  on public.consumer_recent_products for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_carts;
drop policy if exists "Consumers read own cart" on public.consumer_carts;
create policy "Consumers read own cart"
  on public.consumer_carts for select
  to authenticated
  using (auth.uid() = consumer_id);

drop policy if exists "Consumer owns rows" on public.consumer_cart_items;
drop policy if exists "Consumers read own cart items" on public.consumer_cart_items;
create policy "Consumers read own cart items"
  on public.consumer_cart_items for select
  to authenticated
  using (auth.uid() = consumer_id);

-- 3. Defense-in-depth trigger blocking direct INSERT/UPDATE/DELETE on `consumer_profiles`
--    outside trusted `service_role` RPCs (`hitown.trusted_server_op = 'on'`).
create or replace function public.guard_consumer_profile_authoritative_columns()
returns trigger
language plpgsql
as $$
declare
  v_trusted boolean := coalesce(current_setting('hitown.trusted_server_op', true), '') = 'on';
begin
  if v_trusted
     or current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin') then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  raise exception 'Direct modification or deletion of consumer_profiles is forbidden outside server RPCs'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_guard_consumer_profile_authoritative on public.consumer_profiles;
create trigger trg_guard_consumer_profile_authoritative
  before insert or update or delete on public.consumer_profiles
  for each row execute function public.guard_consumer_profile_authoritative_columns();

-- 4. RPC (service_role only): Safe idempotent profile bootstrap for GET /api/consumer/sync
create or replace function public.hitown_ensure_consumer_profile(
  p_consumer_id uuid,
  p_is_anonymous boolean default false,
  p_email text default null,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_row public.consumer_profiles%rowtype;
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

  insert into public.consumer_profiles (
    id, display_name, email, preferred_town_id, preferred_locale,
    recent_town_ids, is_anonymous, last_synced_at
  )
  values (
    p_consumer_id,
    nullif(trim(coalesce(p_display_name, '')), ''),
    nullif(lower(trim(coalesce(p_email, ''))), ''),
    'batu_pahat',
    'en',
    array['batu_pahat']::text[],
    coalesce(p_is_anonymous, false),
    v_now
  )
  on conflict (id) do update
  set
    email = coalesce(excluded.email, public.consumer_profiles.email),
    is_anonymous = excluded.is_anonymous;

  select * into v_row
  from public.consumer_profiles
  where id = p_consumer_id;

  return to_jsonb(v_row);
end;
$$;

-- 5. Upgraded RPC (service_role only): Atomic Operation-Based Consumer Sync Batch
--    Hardened so EVERY verified progression event MUST bind strictly to an accepted
--    `operation_id` in `v_applied_ids` AND strictly post-date `personalization_cleared_at`.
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
  v_ve_op_id text;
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
      delete from public.consumer_engagement_progress
      where consumer_id = p_consumer_id and updated_at <= v_op_ts;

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

  -- Apply ONLY server-verified exploration events that:
  --   (a) bind strictly to an accepted `operation_id` in `v_applied_ids` (never stale/duplicate/unlinked), AND
  --   (b) strictly post-date `personalization_cleared_at` (cannot replay after personalization reset).
  for v_ve in select * from jsonb_array_elements(coalesce(p_verified_events, '[]'::jsonb))
  loop
    v_ve_op_id := nullif(trim(coalesce(v_ve->>'operation_id', '')), '');
    v_ve_kind := v_ve->>'event_kind';
    v_ve_town := nullif(trim(coalesce(v_ve->>'town_id', '')), '');
    v_ve_outlet := nullif(trim(coalesce(v_ve->>'outlet_id', '')), '');
    v_ve_item := nullif(trim(coalesce(v_ve->>'item_id', '')), '');
    v_ve_merchant := nullif(trim(coalesce(v_ve->>'merchant_id', '')), '');
    v_ve_ts := coalesce((v_ve->>'observed_at')::timestamptz, v_now);

    if v_ve_op_id is null
       or not (v_ve_op_id = any(v_applied_ids))
       or v_ve_town is null
       or v_ve_ts <= coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz) then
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
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id,
        xp_delta, source_operation_id, created_at
      )
      values (
        p_consumer_id,
        'outlet_visit:' || v_ve_town || ':' || v_ve_outlet,
        'verified_outlet_visit',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        0,
        v_ve_op_id,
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
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id,
        xp_delta, source_operation_id, created_at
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
        v_ve_op_id,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;

    elsif v_ve_kind = 'verified_favourite' and v_ve_outlet is not null then
      insert into public.consumer_progression_events (
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id,
        xp_delta, source_operation_id, created_at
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
        v_ve_op_id,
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

-- Restrict ALL HT-M10C SECURITY DEFINER RPCs strictly to service_role
revoke all on function public.hitown_ensure_consumer_profile(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.hitown_ensure_consumer_profile(uuid, boolean, text, text) to service_role;

revoke all on function public.hitown_recompute_consumer_progression(uuid) from public, anon, authenticated;
grant execute on function public.hitown_recompute_consumer_progression(uuid) to service_role;

revoke all on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) to service_role;

revoke all on function public.hitown_merge_consumer_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hitown_merge_consumer_account(uuid, uuid) to service_role;

revoke all on function public.hitown_delete_consumer_account(uuid) from public, anon, authenticated;
grant execute on function public.hitown_delete_consumer_account(uuid) to service_role;
