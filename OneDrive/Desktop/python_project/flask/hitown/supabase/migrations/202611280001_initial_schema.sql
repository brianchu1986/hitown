-- ============================================================================
-- Hi!Town Consumer PWA — Initial Schema Migration
-- Compatible with Niaga AI Integration API v1.1 (B2C consumer cache + inquiries)
-- ============================================================================

create extension if not exists "pgcrypto";

-- Helper trigger for updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 1. Towns
create table if not exists public.towns (
  id text primary key,
  name_en text not null,
  name_bm text not null,
  name_zh text not null,
  state text not null default 'Johor',
  is_active boolean not null default true,
  is_coming_soon boolean not null default false,
  center_lat numeric(9, 6),
  center_lng numeric(9, 6),
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_towns_updated_at
  before update on public.towns
  for each row execute function public.set_updated_at();

-- 2. Categories
create table if not exists public.categories (
  id text primary key,
  name_en text not null,
  name_bm text not null,
  name_zh text not null,
  icon_key text not null,
  accent_color text not null default '#FF6500',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_categories_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- 3. Merchants (read-only cache synced from Niaga AI App)
create table if not exists public.merchants (
  id text primary key, -- stable Niaga AI merchant_id
  slug text not null unique,
  merchant_name text not null,
  tagline_en text,
  tagline_bm text,
  tagline_zh text,
  description_en text,
  description_bm text,
  description_zh text,
  category_id text not null references public.categories(id),
  logo_url text,
  cover_image_url text,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  niaga_synced_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_merchants_category on public.merchants(category_id);

create trigger trg_merchants_updated_at
  before update on public.merchants
  for each row execute function public.set_updated_at();

-- 4. Outlets (physical neighborhood shops per merchant)
create table if not exists public.outlets (
  id text primary key, -- stable Niaga AI outlet_id
  merchant_id text not null references public.merchants(id) on delete cascade,
  town_id text not null references public.towns(id),
  outlet_name text not null,
  address_line text not null,
  area_label text not null,
  is_open boolean not null default true,
  accepting_inquiries boolean not null default true,
  fulfillment_modes text[] not null default array['self_pickup']::text[],
  delivery_fee_type text not null default 'merchant_quote'
    check (delivery_fee_type in ('merchant_quote', 'not_applicable')),
  delivery_note_en text,
  delivery_note_bm text,
  delivery_note_zh text,
  operating_hours_text text,
  prep_time_label text,
  contact_channels jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  niaga_synced_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_outlets_town on public.outlets(town_id);
create index if not exists idx_outlets_merchant on public.outlets(merchant_id);

create trigger trg_outlets_updated_at
  before update on public.outlets
  for each row execute function public.set_updated_at();

-- 5. Products (synced catalog items with integer price_sen)
create table if not exists public.products (
  id text primary key, -- stable Niaga AI product_id
  merchant_id text not null references public.merchants(id) on delete cascade,
  outlet_id text not null references public.outlets(id) on delete cascade,
  category_id text not null references public.categories(id),
  catalog_section text not null default 'Menu',
  name_en text not null,
  name_bm text not null,
  name_zh text not null,
  description_en text,
  description_bm text,
  description_zh text,
  price_sen integer not null check (price_sen >= 0),
  image_url text,
  badge_label_en text,
  badge_label_bm text,
  badge_label_zh text,
  is_popular boolean not null default false,
  is_deal boolean not null default false,
  deal_highlight_en text,
  deal_highlight_bm text,
  deal_highlight_zh text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  niaga_synced_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_products_outlet on public.products(outlet_id);
create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_products_popular on public.products(is_popular) where is_popular = true;
create index if not exists idx_products_deal on public.products(is_deal) where is_deal = true;

create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- 6. Product Option Groups (keyed by stable Niaga AI group_id)
create table if not exists public.product_option_groups (
  id text primary key,
  group_id text not null,
  product_id text not null references public.products(id) on delete cascade,
  name_en text not null,
  name_bm text not null,
  name_zh text not null,
  min_selections integer not null default 0 check (min_selections >= 0),
  max_selections integer not null default 1 check (max_selections >= 1),
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (product_id, group_id)
);

create index if not exists idx_option_groups_product on public.product_option_groups(product_id);

create trigger trg_option_groups_updated_at
  before update on public.product_option_groups
  for each row execute function public.set_updated_at();

-- 7. Product Options (keyed by stable Niaga AI option_id)
create table if not exists public.product_options (
  id text primary key,
  option_id text not null,
  option_group_id text not null references public.product_option_groups(id) on delete cascade,
  name_en text not null,
  name_bm text not null,
  name_zh text not null,
  price_delta_sen integer not null default 0,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (option_group_id, option_id)
);

create index if not exists idx_options_group on public.product_options(option_group_id);

create trigger trg_options_updated_at
  before update on public.product_options
  for each row execute function public.set_updated_at();

-- 8. Consumer Profiles (optional authenticated consumers)
create table if not exists public.consumer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone_e164 text,
  preferred_town_id text references public.towns(id) default 'batu-pahat',
  preferred_locale text not null default 'en' check (preferred_locale in ('en', 'bm', 'zh')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_consumer_profiles_updated_at
  before update on public.consumer_profiles
  for each row execute function public.set_updated_at();

-- 9. Inquiries (consumer request records — single outlet per inquiry)
create table if not exists public.inquiries (
  id uuid primary key default gen_random_uuid(),
  hitown_inquiry_id text not null unique,
  niaga_inquiry_id text unique,
  idempotency_key uuid not null unique,
  consumer_id uuid references public.consumer_profiles(id) on delete set null,
  merchant_id text not null references public.merchants(id),
  outlet_id text not null references public.outlets(id),
  town_id text not null references public.towns(id),
  customer_name text not null,
  customer_phone_e164 text not null,
  fulfillment_mode text not null check (fulfillment_mode in ('self_pickup', 'merchant_delivery')),
  preferred_pickup_time text,
  delivery_area_note text,
  customer_note text,
  estimated_subtotal_sen integer not null check (estimated_subtotal_sen >= 0),
  currency text not null default 'MYR',
  privacy_notice_version text not null default '2026-11-v1',
  privacy_consented_at timestamptz not null default timezone('utc', now()),
  marketing_opt_in boolean not null default false,
  guest_access_token_hash text not null, -- SHA-256 hex digest of unguessable random token
  delivery_state text not null default 'pending_delivery'
    check (delivery_state in (
      'pending_delivery',
      'delivery_uncertain',
      'delivered',
      'delivery_failed',
      'requires_review'
    )),
  merchant_status text not null default 'submitted'
    check (merchant_status in (
      'submitted',
      'contacted',
      'confirmed',
      'completed',
      'cancelled',
      'expired'
    )),
  status_version integer not null default 1 check (status_version >= 1),
  customer_visible_note text,
  last_error_code text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_inquiries_outlet on public.inquiries(outlet_id);
create index if not exists idx_inquiries_consumer on public.inquiries(consumer_id) where consumer_id is not null;
create index if not exists idx_inquiries_delivery_state on public.inquiries(delivery_state);

create trigger trg_inquiries_updated_at
  before update on public.inquiries
  for each row execute function public.set_updated_at();

-- 10. Inquiry Items (immutable snapshot of requested items & options)
create table if not exists public.inquiry_items (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  product_id text not null,
  product_name_snapshot text not null,
  unit_price_sen integer not null check (unit_price_sen >= 0),
  quantity integer not null check (quantity > 0),
  selected_options jsonb not null default '[]'::jsonb,
  line_subtotal_sen integer not null check (line_subtotal_sen >= 0),
  item_note text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_inquiry_items_inquiry on public.inquiry_items(inquiry_id);

-- 11. Inquiry Status History (monotonic status_version audit log)
create table if not exists public.inquiry_status_history (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  status text not null check (status in (
    'submitted',
    'contacted',
    'confirmed',
    'completed',
    'cancelled',
    'expired'
  )),
  status_version integer not null check (status_version >= 1),
  source text not null check (source in (
    'consumer_submit',
    'niaga_sync',
    'niaga_webhook',
    'system_recovery'
  )),
  customer_visible_note text,
  recorded_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_inquiry_history_inquiry on public.inquiry_status_history(inquiry_id, status_version desc);

-- 12. Inquiry Delivery Jobs (outbox / retry state for Niaga AI delivery)
create table if not exists public.inquiry_delivery_jobs (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  idempotency_key uuid not null,
  attempt_count integer not null default 0,
  state text not null default 'queued'
    check (state in ('queued', 'in_flight', 'delivered', 'uncertain', 'failed', 'requires_review')),
  last_http_status integer,
  last_error_code text,
  next_retry_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_delivery_jobs_state on public.inquiry_delivery_jobs(state, next_retry_at);

create trigger trg_delivery_jobs_updated_at
  before update on public.inquiry_delivery_jobs
  for each row execute function public.set_updated_at();

-- 13. Webhook Events (idempotent receipt log for Niaga AI v1.1 webhooks)
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  event_type text not null,
  signature_valid boolean not null default false,
  payload jsonb not null,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored_stale', 'failed')),
  processed_at timestamptz,
  received_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_webhook_events_type on public.webhook_events(event_type, received_at desc);

-- 14. Sync State (catalog & merchant sync cursors from Niaga AI)
create table if not exists public.sync_state (
  sync_key text primary key,
  cursor text,
  last_synced_at timestamptz,
  last_status text not null default 'idle' check (last_status in ('idle', 'running', 'succeeded', 'failed')),
  error_message text,
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_sync_state_updated_at
  before update on public.sync_state
  for each row execute function public.set_updated_at();
