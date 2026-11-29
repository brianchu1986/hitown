-- ============================================================================
-- Hi!Town Live Integration Metadata Migration (OpenAPI v1.1 alignment)
-- Adds live catalog generation/ETag/observation tracking and OpenAPI inquiry fields.
-- ============================================================================

-- Normalize Batu Pahat town_id to underscore registry convention (batu_pahat)
insert into public.towns (id, name_en, name_bm, name_zh, state, is_active, is_coming_soon, center_lat, center_lng, sort_order)
values
  ('batu_pahat', 'Batu Pahat', 'Batu Pahat', '峇株巴辖', 'Johor', true, false, 1.854800, 102.932500, 1),
  ('yong_peng', 'Yong Peng', 'Yong Peng', '永平', 'Johor', true, true, 2.013600, 103.065900, 2),
  ('kluang', 'Kluang', 'Kluang', '居銮', 'Johor', true, true, 2.030100, 103.318500, 3),
  ('muar', 'Muar', 'Muar', '麻坡', 'Johor', true, true, 2.044200, 102.568900, 4)
on conflict (id) do nothing;

-- Baseline categories required for live merchant upserts (no fictional merchants/products)
insert into public.categories (id, name_en, name_bm, name_zh, icon_key, accent_color, sort_order)
values
  ('coffee-tea', 'Coffee & Tea', 'Kopi & Teh', '咖啡茶饮', 'coffee', '#FF6500', 1),
  ('bakery', 'Bakery', 'Bakeri', '手作烘焙', 'croissant', '#D97706', 2),
  ('local-eats', 'Local Eats', 'Makanan Lokal', '地道美食', 'utensils', '#003D2B', 3),
  ('groceries', 'Groceries', 'Barangan Segar', '生鲜杂货', 'apple', '#15803D', 4),
  ('lifestyle', 'Lifestyle', 'Gaya Hidup', '生活好物', 'sparkles', '#B45309', 5)
on conflict (id) do nothing;

-- Outlets: catalog generation, ETag, observation/validation timestamps, next_open_at & operating hours
alter table public.outlets
  add column if not exists catalog_version text,
  add column if not exists catalog_etag text,
  add column if not exists last_observed_at timestamptz,
  add column if not exists last_validated_at timestamptz,
  add column if not exists next_open_at timestamptz,
  add column if not exists operating_hours_json jsonb not null default '[]'::jsonb;

-- Option groups: OpenAPI v1.1 included_choices & extra_choice_price_sen
alter table public.product_option_groups
  add column if not exists included_choices integer not null default 0,
  add column if not exists extra_choice_price_sen integer not null default 0;

-- Inquiries: OpenAPI v1.1 fields for durable idempotent replay & status polling
alter table public.inquiries
  add column if not exists catalog_version text,
  add column if not exists issued_at timestamptz,
  add column if not exists language text not null default 'en' check (language in ('en', 'ms', 'zh')),
  add column if not exists request_body_hash text;
