-- ============================================================================
-- Hi!Town Consumer PWA — Row Level Security (RLS) Policies
-- Strictly B2C: public read-only catalog cache; private server-verified inquiries
-- ============================================================================

-- Enable RLS on all tables
alter table public.towns enable row level security;
alter table public.categories enable row level security;
alter table public.merchants enable row level security;
alter table public.outlets enable row level security;
alter table public.products enable row level security;
alter table public.product_option_groups enable row level security;
alter table public.product_options enable row level security;
alter table public.consumer_profiles enable row level security;
alter table public.inquiries enable row level security;
alter table public.inquiry_items enable row level security;
alter table public.inquiry_status_history enable row level security;
alter table public.inquiry_delivery_jobs enable row level security;
alter table public.webhook_events enable row level security;
alter table public.sync_state enable row level security;

-- ----------------------------------------------------------------------------
-- Public Read-Only Catalog Cache (writes restricted to service_role only)
-- ----------------------------------------------------------------------------
create policy "Public read active towns"
  on public.towns for select
  to anon, authenticated
  using (is_active = true);

create policy "Public read active categories"
  on public.categories for select
  to anon, authenticated
  using (is_active = true);

create policy "Public read active merchants"
  on public.merchants for select
  to anon, authenticated
  using (is_active = true);

create policy "Public read active outlets"
  on public.outlets for select
  to anon, authenticated
  using (is_active = true);

create policy "Public read catalog products"
  on public.products for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.outlets o
      where o.id = products.outlet_id and o.is_active = true
    )
  );

create policy "Public read product option groups"
  on public.product_option_groups for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_option_groups.product_id
    )
  );

create policy "Public read product options"
  on public.product_options for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.product_option_groups g
      where g.id = product_options.option_group_id
    )
  );

-- ----------------------------------------------------------------------------
-- Consumer Profiles (authenticated self-access only)
-- ----------------------------------------------------------------------------
create policy "Consumers read own profile"
  on public.consumer_profiles for select
  to authenticated
  using (auth.uid() = id);

create policy "Consumers insert own profile"
  on public.consumer_profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "Consumers update own profile"
  on public.consumer_profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- Inquiries, Inquiry Items & Status History
-- Guest inquiries are NEVER directly readable via anon key; server API routes
-- verify the SHA-256 hash of the unguessable guest access token using service_role.
-- Authenticated consumers may read only their own inquiries.
-- ----------------------------------------------------------------------------
create policy "Authenticated consumers read own inquiries"
  on public.inquiries for select
  to authenticated
  using (consumer_id = auth.uid());

create policy "Authenticated consumers read own inquiry items"
  on public.inquiry_items for select
  to authenticated
  using (
    exists (
      select 1 from public.inquiries i
      where i.id = inquiry_items.inquiry_id and i.consumer_id = auth.uid()
    )
  );

create policy "Authenticated consumers read own inquiry status history"
  on public.inquiry_status_history for select
  to authenticated
  using (
    exists (
      select 1 from public.inquiries i
      where i.id = inquiry_status_history.inquiry_id and i.consumer_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- Operational Tables (service_role only — zero anon/authenticated policies)
-- Tables: inquiry_delivery_jobs, webhook_events, sync_state
-- ----------------------------------------------------------------------------
revoke all on public.inquiry_delivery_jobs from anon, authenticated;
revoke all on public.webhook_events from anon, authenticated;
revoke all on public.sync_state from anon, authenticated;
