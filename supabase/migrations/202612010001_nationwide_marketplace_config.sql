-- ============================================================================
-- Hi!Town Consumer PWA — Nationwide Malaysia Marketplace Config Migration
-- Non-destructive upgrade for HT-M02:
--   1. Extends public.towns (state_code, state_slug, status, postcodes, config_version)
--   2. Extends public.categories (config_version + starter 10-category taxonomy)
--   3. Extends public.sync_state (metadata jsonb, last_validated_at timestamptz)
--      while preserving existing last_status ('idle'|'running'|'succeeded'|'failed')
--      and service-role-only RLS.
-- ============================================================================

-- 1. Extend public.towns non-destructively without touching existing town IDs or FKs
alter table public.towns
  add column if not exists state_code text,
  add column if not exists state_slug text,
  add column if not exists status text not null default 'coming_soon',
  add column if not exists postcodes text[] not null default '{}'::text[],
  add column if not exists config_version text;

-- Enforce valid town lifecycle status values cleanly
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'towns_status_check'
      and conrelid = 'public.towns'::regclass
  ) then
    alter table public.towns
      add constraint towns_status_check
      check (status in ('active', 'coming_soon', 'suspended'));
  end if;
end $$;

-- Backfill existing Johor town rows cleanly
update public.towns
set
  status = case
    when is_coming_soon = true then 'coming_soon'
    when is_active = true then 'active'
    else 'suspended'
  end,
  state_code = coalesce(
    state_code,
    case lower(state)
      when 'johor' then 'JHR'
      when 'kedah' then 'KDH'
      when 'kelantan' then 'KTN'
      when 'melaka' then 'MLK'
      when 'negeri sembilan' then 'NSN'
      when 'pahang' then 'PHG'
      when 'perak' then 'PRK'
      when 'perlis' then 'PLS'
      when 'pulau pinang' then 'PNG'
      when 'sabah' then 'SBH'
      when 'sarawak' then 'SWK'
      when 'selangor' then 'SGR'
      when 'terengganu' then 'TRG'
      when 'kuala lumpur' then 'KUL'
      when 'w.p. kuala lumpur' then 'KUL'
      when 'labuan' then 'LBN'
      when 'w.p. labuan' then 'LBN'
      when 'putrajaya' then 'PJY'
      when 'w.p. putrajaya' then 'PJY'
      else 'JHR'
    end
  ),
  state_slug = coalesce(
    state_slug,
    regexp_replace(lower(regexp_replace(state, '^w\.p\.\s*', '', 'i')), '[^a-z0-9]+', '_', 'g')
  );

create index if not exists idx_towns_state_status
  on public.towns (state_code, status, sort_order);

-- 2. Extend public.categories non-destructively and seed the starter 10-category taxonomy
alter table public.categories
  add column if not exists config_version text;

insert into public.categories (id, name_en, name_bm, name_zh, icon_key, accent_color, sort_order, is_active)
values
  ('coffee-tea', 'Coffee & Tea', 'Kopi & Teh', '咖啡茶饮', 'coffee', '#FF6500', 1, true),
  ('local-eats', 'Restaurants & Local Eats', 'Restoran & Makanan Lokal', '餐厅与本地美食', 'utensils', '#003D2B', 2, true),
  ('bakery', 'Bakery & Desserts', 'Bakeri & Pencuci Mulut', '烘焙与甜品', 'croissant', '#D97706', 3, true),
  ('groceries', 'Groceries & Fresh Produce', 'Barangan Runcit & Segar', '生鲜杂货', 'apple', '#15803D', 4, true),
  ('fashion-accessories', 'Fashion & Accessories', 'Fesyen & Aksesori', '服饰与配件', 'shirt', '#DB2777', 5, true),
  ('beauty-wellness', 'Beauty & Wellness', 'Kecantikan & Kesihatan', '美容与养生', 'heart', '#9333EA', 6, true),
  ('lifestyle', 'Home & Lifestyle', 'Rumah & Gaya Hidup', '家居生活', 'home', '#B45309', 7, true),
  ('electronics', 'Electronics', 'Elektronik', '数码电子', 'smartphone', '#2563EB', 8, true),
  ('local-services', 'Local Services', 'Perkhidmatan Tempatan', '本地服务', 'wrench', '#0F766E', 9, true),
  ('other-businesses', 'Other Businesses', 'Perniagaan Lain', '其他商户', 'store', '#475569', 10, true)
on conflict (id) do nothing;

create index if not exists idx_categories_active_sort
  on public.categories (is_active, sort_order);

-- 3. Extend public.sync_state non-destructively for structured marketplace config snapshots
--    and explicit validation timestamps (including HTTP 304 revalidation).
--    Preserves existing columns (sync_key, cursor, last_synced_at, last_status, error_message, updated_at)
--    and service-role-only RLS policy.
alter table public.sync_state
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists last_validated_at timestamptz;

update public.sync_state
set last_validated_at = coalesce(last_validated_at, last_synced_at, updated_at)
where last_validated_at is null;
