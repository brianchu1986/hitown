-- ============================================================================
-- Hi!Town Consumer PWA — HT-M10 / HT-M10B / HT-M10C / HT-M10D Transactional Rollout
-- Target Supabase Project: fgbjokhxdhbrcdlxeuhw
-- ============================================================================

BEGIN;

-- >>> BEGIN FILE: supabase/migrations/202612020001_customer_identity_sync_gamification.sql >>>
-- ============================================================================
-- Hi!Town Consumer PWA — HT-M10 Customer Identity, Backend Sync & Gamification
-- Non-destructive, idempotent SQL migration:
--   1. Aligns starter 74 Malaysian towns in public.towns (ON CONFLICT DO NOTHING)
--      so all consumer town_id foreign keys reference public.towns(id) cleanly
--      without altering existing town, catalog, or inquiry rows/FKs.
--   2. Extends public.consumer_profiles for guest/verified identity, sync metadata,
--      stored notification preferences (Web Push remains inactive), and explorer XP/level.
--   3. Adds consumer persistence tables:
--      - consumer_favourite_merchants
--      - consumer_favourite_products
--      - consumer_recent_outlets
--      - consumer_recent_products
--      - consumer_carts & consumer_cart_items
--      - consumer_town_explorer (Town Passport stamps)
--      - consumer_achievements (non-financial discovery milestones)
--      - consumer_sync_operations (idempotent offline sync operation log)
--   4. Enforces strict RLS (`auth.uid()` ownership for authenticated users,
--      zero `anon` access to consumer tables, private inquiries untouched).
--   5. Adds service_role-only `hitown_merge_consumer_account` RPC for atomic
--      guest-to-permanent account data merging.
-- ============================================================================

-- 1. Seed starter 74 Malaysian towns non-destructively so consumer town_id FKs
--    resolve cleanly across all 13 states + 3 Federal Territories without changing
--    existing rows or activating coming-soon towns.
insert into public.towns (
  id, name_en, name_bm, name_zh, state, state_code, state_slug,
  status, is_active, is_coming_soon, center_lat, center_lng, sort_order, postcodes
)
values
  ('batu_pahat', 'Batu Pahat', 'Batu Pahat', '峇株巴辖', 'Johor', 'JHR', 'johor', 'active', true, false, 1.8548, 102.9325, 1, array['83000','83010','83020','83030','83040','83050','83100','83200','83300','83400']::text[]),
  ('yong_peng', 'Yong Peng', 'Yong Peng', '永平', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 2.0136, 103.0659, 2, array['83700','83710','83720','83730']::text[]),
  ('kluang', 'Kluang', 'Kluang', '居銮', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 2.0301, 103.3185, 3, array['86000','86100','86200']::text[]),
  ('muar', 'Muar', 'Muar', '麻坡', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 2.0442, 102.5689, 4, array['84000','84150','84200','84300']::text[]),
  ('johor_bahru', 'Johor Bahru', 'Johor Bahru', '新山', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.4927, 103.7414, 5, array['80000','80100','80200','80300','80400','81100','81200']::text[]),
  ('skudai', 'Skudai', 'Skudai', '士姑来', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.5374, 103.6578, 6, array['81300','81310']::text[]),
  ('kulai', 'Kulai', 'Kulai', '古来', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.6561, 103.6032, 7, array['81000','81020','81030']::text[]),
  ('pasir_gudang', 'Pasir Gudang', 'Pasir Gudang', '巴西古当', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.4703, 103.903, 8, array['81700','81750']::text[]),
  ('segamat', 'Segamat', 'Segamat', '昔加末', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 2.5148, 102.8158, 9, array['85000','85100','85200']::text[]),
  ('pontian', 'Pontian', 'Pontian', '笨珍', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.4866, 103.3896, 10, array['82000','82100','82200']::text[]),
  ('kota_tinggi', 'Kota Tinggi', 'Kota Tinggi', '哥打丁宜', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 1.7381, 103.8999, 11, array['81900','81920']::text[]),
  ('mersing', 'Mersing', 'Mersing', '丰盛港', 'Johor', 'JHR', 'johor', 'coming_soon', false, true, 2.4312, 103.8405, 12, array['86800','86810']::text[]),
  ('alor_setar', 'Alor Setar', 'Alor Setar', '亚罗士打', 'Kedah', 'KDH', 'kedah', 'coming_soon', false, true, 6.1248, 100.3678, 13, array['05000','05100','05150','05200','05300','05400']::text[]),
  ('sungai_petani', 'Sungai Petani', 'Sungai Petani', '双溪大年', 'Kedah', 'KDH', 'kedah', 'coming_soon', false, true, 5.647, 100.4877, 14, array['08000','08010']::text[]),
  ('kulim', 'Kulim', 'Kulim', '居林', 'Kedah', 'KDH', 'kedah', 'coming_soon', false, true, 5.365, 100.5618, 15, array['09000','09010','09090']::text[]),
  ('langkawi', 'Langkawi', 'Langkawi', '浮罗交怡', 'Kedah', 'KDH', 'kedah', 'coming_soon', false, true, 6.35, 99.8, 16, array['07000','07100']::text[]),
  ('jitra', 'Jitra', 'Jitra', '日得拉', 'Kedah', 'KDH', 'kedah', 'coming_soon', false, true, 6.2681, 100.4217, 17, array['06000','06010']::text[]),
  ('kota_bharu', 'Kota Bharu', 'Kota Bharu', '哥打峇鲁', 'Kelantan', 'KTN', 'kelantan', 'coming_soon', false, true, 6.1254, 102.2381, 18, array['15000','15050','15100','15150','15200','15300']::text[]),
  ('pasir_mas', 'Pasir Mas', 'Pasir Mas', '巴西马', 'Kelantan', 'KTN', 'kelantan', 'coming_soon', false, true, 6.0493, 102.1399, 19, array['17000','17010']::text[]),
  ('tanah_merah', 'Tanah Merah', 'Tanah Merah', '丹那美拉', 'Kelantan', 'KTN', 'kelantan', 'coming_soon', false, true, 5.8087, 102.1471, 20, array['17500','17510']::text[]),
  ('gua_musang', 'Gua Musang', 'Gua Musang', '话望生', 'Kelantan', 'KTN', 'kelantan', 'coming_soon', false, true, 4.8844, 101.9644, 21, array['18300']::text[]),
  ('melaka_city', 'Melaka City', 'Bandaraya Melaka', '马六甲市', 'Melaka', 'MLK', 'melaka', 'coming_soon', false, true, 2.1896, 102.2501, 22, array['75000','75100','75200','75300','75400','75450']::text[]),
  ('ayer_keroh', 'Ayer Keroh', 'Ayer Keroh', '爱极乐', 'Melaka', 'MLK', 'melaka', 'coming_soon', false, true, 2.2739, 102.2886, 23, array['75450','75460']::text[]),
  ('alor_gajah', 'Alor Gajah', 'Alor Gajah', '亚罗牙也', 'Melaka', 'MLK', 'melaka', 'coming_soon', false, true, 2.3804, 102.2089, 24, array['78000','78100']::text[]),
  ('jasin', 'Jasin', 'Jasin', '野新', 'Melaka', 'MLK', 'melaka', 'coming_soon', false, true, 2.3097, 102.4302, 25, array['77000','77200']::text[]),
  ('seremban', 'Seremban', 'Seremban', '芙蓉', 'Negeri Sembilan', 'NSN', 'negeri_sembilan', 'coming_soon', false, true, 2.7297, 101.9381, 26, array['70000','70100','70200','70300','70400','70450']::text[]),
  ('nilai', 'Nilai', 'Nilai', '汝来', 'Negeri Sembilan', 'NSN', 'negeri_sembilan', 'coming_soon', false, true, 2.8154, 101.7972, 27, array['71800']::text[]),
  ('port_dickson', 'Port Dickson', 'Port Dickson', '波德申', 'Negeri Sembilan', 'NSN', 'negeri_sembilan', 'coming_soon', false, true, 2.5225, 101.7963, 28, array['71000','71010','71050']::text[]),
  ('kuala_pilah', 'Kuala Pilah', 'Kuala Pilah', '瓜拉庇劳', 'Negeri Sembilan', 'NSN', 'negeri_sembilan', 'coming_soon', false, true, 2.7389, 102.2487, 29, array['72000']::text[]),
  ('kuantan', 'Kuantan', 'Kuantan', '关丹', 'Pahang', 'PHG', 'pahang', 'coming_soon', false, true, 3.8077, 103.326, 30, array['25000','25050','25100','25200','25300','26060']::text[]),
  ('temerloh', 'Temerloh', 'Temerloh', '淡马鲁', 'Pahang', 'PHG', 'pahang', 'coming_soon', false, true, 3.4506, 102.4176, 31, array['28000','28010']::text[]),
  ('bentong', 'Bentong', 'Bentong', '文冬', 'Pahang', 'PHG', 'pahang', 'coming_soon', false, true, 3.5223, 101.9087, 32, array['28700','28750']::text[]),
  ('raub', 'Raub', 'Raub', '劳勿', 'Pahang', 'PHG', 'pahang', 'coming_soon', false, true, 3.7899, 101.857, 33, array['27600']::text[]),
  ('kampung_raja_phg', 'Kampung Raja', 'Kampung Raja', '甘榜拉惹', 'Pahang', 'PHG', 'pahang', 'coming_soon', false, true, 4.5635, 101.4091, 34, array['39010']::text[]),
  ('ipoh', 'Ipoh', 'Ipoh', '怡保', 'Perak', 'PRK', 'perak', 'coming_soon', false, true, 4.5975, 101.0901, 35, array['30000','30100','30200','30300','31350','31400']::text[]),
  ('taiping', 'Taiping', 'Taiping', '太平', 'Perak', 'PRK', 'perak', 'coming_soon', false, true, 4.8519, 100.7416, 36, array['34000','34600','34700']::text[]),
  ('teluk_intan', 'Teluk Intan', 'Teluk Intan', '安顺', 'Perak', 'PRK', 'perak', 'coming_soon', false, true, 4.0224, 101.0213, 37, array['36000']::text[]),
  ('sitiawan', 'Sitiawan', 'Sitiawan', '实兆远', 'Perak', 'PRK', 'perak', 'coming_soon', false, true, 4.2163, 100.6996, 38, array['32000','32040']::text[]),
  ('kampar', 'Kampar', 'Kampar', '金宝', 'Perak', 'PRK', 'perak', 'coming_soon', false, true, 4.3085, 101.1537, 39, array['31900']::text[]),
  ('kangar', 'Kangar', 'Kangar', '加央', 'Perlis', 'PLS', 'perlis', 'coming_soon', false, true, 6.4414, 100.1986, 40, array['01000']::text[]),
  ('arau', 'Arau', 'Arau', '亚娄', 'Perlis', 'PLS', 'perlis', 'coming_soon', false, true, 6.4297, 100.2698, 41, array['02600']::text[]),
  ('padang_besar', 'Padang Besar', 'Padang Besar', '巴东勿刹', 'Perlis', 'PLS', 'perlis', 'coming_soon', false, true, 6.664, 100.3216, 42, array['02100']::text[]),
  ('george_town', 'George Town', 'George Town', '乔治市', 'Pulau Pinang', 'PNG', 'pulau_pinang', 'coming_soon', false, true, 5.4141, 100.3288, 43, array['10000','10100','10200','10300','10400','10450','10470']::text[]),
  ('bayan_lepas', 'Bayan Lepas', 'Bayan Lepas', '峇六拜', 'Pulau Pinang', 'PNG', 'pulau_pinang', 'coming_soon', false, true, 5.2946, 100.2659, 44, array['11900','11950']::text[]),
  ('butterworth', 'Butterworth', 'Butterworth', '北海', 'Pulau Pinang', 'PNG', 'pulau_pinang', 'coming_soon', false, true, 5.3991, 100.3638, 45, array['12000','12100','12200','12300','13000']::text[]),
  ('bukit_mertajam', 'Bukit Mertajam', 'Bukit Mertajam', '大山脚', 'Pulau Pinang', 'PNG', 'pulau_pinang', 'coming_soon', false, true, 5.363, 100.4667, 46, array['14000','14020']::text[]),
  ('kota_kinabalu', 'Kota Kinabalu', 'Kota Kinabalu', '亚庇', 'Sabah', 'SBH', 'sabah', 'coming_soon', false, true, 5.9804, 116.0735, 47, array['88000','88100','88200','88300','88400','88450']::text[]),
  ('sandakan', 'Sandakan', 'Sandakan', '山打根', 'Sabah', 'SBH', 'sabah', 'coming_soon', false, true, 5.8402, 118.1179, 48, array['90000','90700']::text[]),
  ('tawau', 'Tawau', 'Tawau', '斗湖', 'Sabah', 'SBH', 'sabah', 'coming_soon', false, true, 4.2447, 117.8912, 49, array['91000']::text[]),
  ('lahad_datu', 'Lahad Datu', 'Lahad Datu', '拿笃', 'Sabah', 'SBH', 'sabah', 'coming_soon', false, true, 5.0268, 118.327, 50, array['91100']::text[]),
  ('keningau', 'Keningau', 'Keningau', '根地咬', 'Sabah', 'SBH', 'sabah', 'coming_soon', false, true, 5.3378, 116.1602, 51, array['89000']::text[]),
  ('kuching', 'Kuching', 'Kuching', '古晋', 'Sarawak', 'SWK', 'sarawak', 'coming_soon', false, true, 1.5533, 110.3592, 52, array['93000','93100','93200','93300','93350','93400']::text[]),
  ('miri', 'Miri', 'Miri', '美里', 'Sarawak', 'SWK', 'sarawak', 'coming_soon', false, true, 4.3995, 113.9914, 53, array['98000','98100']::text[]),
  ('sibu', 'Sibu', 'Sibu', '诗巫', 'Sarawak', 'SWK', 'sarawak', 'coming_soon', false, true, 2.2873, 111.8305, 54, array['96000']::text[]),
  ('bintulu', 'Bintulu', 'Bintulu', '民都鲁', 'Sarawak', 'SWK', 'sarawak', 'coming_soon', false, true, 3.1667, 113.0333, 55, array['97000']::text[]),
  ('petaling_jaya', 'Petaling Jaya', 'Petaling Jaya', '八打灵再也', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.1073, 101.6067, 56, array['46000','46050','46100','46200','46300','47301','47400','47800','47810']::text[]),
  ('shah_alam', 'Shah Alam', 'Shah Alam', '莎阿南', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.0738, 101.5183, 57, array['40000','40100','40150','40170','40400','40460']::text[]),
  ('subang_jaya', 'Subang Jaya', 'Subang Jaya', '梳邦再也', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.0567, 101.5851, 58, array['47500','47600','47610','47620','47630']::text[]),
  ('klang', 'Klang', 'Klang', '巴生', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.0449, 101.4456, 59, array['41000','41100','41200','41300','41400','42000']::text[]),
  ('puchong', 'Puchong', 'Puchong', '蒲种', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.0327, 101.6188, 60, array['47100','47120','47160']::text[]),
  ('kajang', 'Kajang', 'Kajang', '加影', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 2.9935, 101.7874, 61, array['43000','43200','43300']::text[]),
  ('ampang', 'Ampang', 'Ampang', '安邦', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.1491, 101.7618, 62, array['68000']::text[]),
  ('rawang', 'Rawang', 'Rawang', '万挠', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 3.3213, 101.5767, 63, array['48000','48020']::text[]),
  ('cyberjaya', 'Cyberjaya', 'Cyberjaya', '赛城', 'Selangor', 'SGR', 'selangor', 'coming_soon', false, true, 2.9213, 101.6559, 64, array['63000']::text[]),
  ('kuala_terengganu', 'Kuala Terengganu', 'Kuala Terengganu', '瓜拉登嘉楼', 'Terengganu', 'TRG', 'terengganu', 'coming_soon', false, true, 5.3117, 103.1324, 65, array['20000','20100','20200','20300','20400','21000']::text[]),
  ('kemaman', 'Kemaman', 'Kemaman', '甘马挽', 'Terengganu', 'TRG', 'terengganu', 'coming_soon', false, true, 4.2332, 103.4228, 66, array['24000','24200','24300']::text[]),
  ('dungun', 'Dungun', 'Dungun', '龙运', 'Terengganu', 'TRG', 'terengganu', 'coming_soon', false, true, 4.7567, 103.4167, 67, array['23000','23100']::text[]),
  ('kampung_raja_trg', 'Kampung Raja', 'Kampung Raja', '甘榜拉惹', 'Terengganu', 'TRG', 'terengganu', 'coming_soon', false, true, 5.7966, 102.5679, 68, array['22200']::text[]),
  ('kuala_lumpur', 'Kuala Lumpur', 'Kuala Lumpur', '吉隆坡', 'W.P. Kuala Lumpur', 'KUL', 'kuala_lumpur', 'coming_soon', false, true, 3.139, 101.6869, 69, array['50000','50050','50100','50200','50450','50470','51200','53000','55100','58000','59100','60000']::text[]),
  ('cheras_kl', 'Cheras', 'Cheras', '蕉赖', 'W.P. Kuala Lumpur', 'KUL', 'kuala_lumpur', 'coming_soon', false, true, 3.0996, 101.7377, 70, array['56000','56100']::text[]),
  ('kepong', 'Kepong', 'Kepong', '甲洞', 'W.P. Kuala Lumpur', 'KUL', 'kuala_lumpur', 'coming_soon', false, true, 3.214, 101.6356, 71, array['52100','52200']::text[]),
  ('bangsar', 'Bangsar', 'Bangsar', '孟沙', 'W.P. Kuala Lumpur', 'KUL', 'kuala_lumpur', 'coming_soon', false, true, 3.1292, 101.6784, 72, array['59000','59100']::text[]),
  ('labuan', 'Labuan', 'Bandar Labuan', '纳闽', 'W.P. Labuan', 'LBN', 'labuan', 'coming_soon', false, true, 5.2831, 115.2308, 73, array['87000','87007','87008']::text[]),
  ('putrajaya', 'Putrajaya', 'Putrajaya', '布城', 'W.P. Putrajaya', 'PJY', 'putrajaya', 'coming_soon', false, true, 2.9264, 101.6964, 74, array['62000','62050','62100','62250','62300','62502']::text[])
on conflict (id) do nothing;

-- 2. Extend public.consumer_profiles non-destructively
alter table public.consumer_profiles
  add column if not exists is_anonymous boolean not null default false,
  add column if not exists email text,
  add column if not exists recent_town_ids text[] not null default array['batu_pahat']::text[],
  add column if not exists notification_preferences jsonb not null default '{"inquiry_updates":true,"local_deals":false,"town_launches":false,"push_enabled":false}'::jsonb,
  add column if not exists explorer_xp integer not null default 0,
  add column if not exists explorer_level integer not null default 1,
  add column if not exists last_synced_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_profiles_explorer_xp_check'
      and conrelid = 'public.consumer_profiles'::regclass
  ) then
    alter table public.consumer_profiles
      add constraint consumer_profiles_explorer_xp_check check (explorer_xp >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_profiles_explorer_level_check'
      and conrelid = 'public.consumer_profiles'::regclass
  ) then
    alter table public.consumer_profiles
      add constraint consumer_profiles_explorer_level_check check (explorer_level >= 1);
  end if;
end $$;

-- Allow authenticated users to delete their own profile row cleanly (data removal)
drop policy if exists "Consumers delete own profile" on public.consumer_profiles;
create policy "Consumers delete own profile"
  on public.consumer_profiles for delete
  to authenticated
  using (auth.uid() = id);

-- Ensure anon has zero access to consumer_profiles
revoke all on public.consumer_profiles from anon;
grant select, insert, update, delete on public.consumer_profiles to authenticated;

-- 3. Consumer Favourite Merchants
create table if not exists public.consumer_favourite_merchants (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  merchant_id text not null,
  outlet_id text not null,
  town_id text not null references public.towns(id),
  label_hint text,
  saved_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, merchant_id, outlet_id)
);

create index if not exists idx_consumer_fav_merchants_consumer_saved
  on public.consumer_favourite_merchants (consumer_id, saved_at desc);
create index if not exists idx_consumer_fav_merchants_town
  on public.consumer_favourite_merchants (town_id);

drop trigger if exists trg_consumer_fav_merchants_updated_at on public.consumer_favourite_merchants;
create trigger trg_consumer_fav_merchants_updated_at
  before update on public.consumer_favourite_merchants
  for each row execute function public.set_updated_at();

-- 4. Consumer Favourite Products
create table if not exists public.consumer_favourite_products (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  item_id text not null,
  merchant_id text not null,
  outlet_id text not null,
  town_id text not null references public.towns(id),
  label_hint text,
  saved_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, outlet_id, item_id)
);

create index if not exists idx_consumer_fav_products_consumer_saved
  on public.consumer_favourite_products (consumer_id, saved_at desc);
create index if not exists idx_consumer_fav_products_town
  on public.consumer_favourite_products (town_id);

drop trigger if exists trg_consumer_fav_products_updated_at on public.consumer_favourite_products;
create trigger trg_consumer_fav_products_updated_at
  before update on public.consumer_favourite_products
  for each row execute function public.set_updated_at();

-- 5. Consumer Recently Viewed Merchants / Outlets
create table if not exists public.consumer_recent_outlets (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  merchant_id text not null,
  outlet_id text not null,
  town_id text not null references public.towns(id),
  category_id text,
  viewed_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, outlet_id)
);

create index if not exists idx_consumer_recent_outlets_consumer_viewed
  on public.consumer_recent_outlets (consumer_id, viewed_at desc);

drop trigger if exists trg_consumer_recent_outlets_updated_at on public.consumer_recent_outlets;
create trigger trg_consumer_recent_outlets_updated_at
  before update on public.consumer_recent_outlets
  for each row execute function public.set_updated_at();

-- 6. Consumer Recently Viewed Products
create table if not exists public.consumer_recent_products (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  item_id text not null,
  merchant_id text not null,
  outlet_id text not null,
  town_id text not null references public.towns(id),
  category_id text,
  viewed_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, outlet_id, item_id)
);

create index if not exists idx_consumer_recent_products_consumer_viewed
  on public.consumer_recent_products (consumer_id, viewed_at desc);

drop trigger if exists trg_consumer_recent_products_updated_at on public.consumer_recent_products;
create trigger trg_consumer_recent_products_updated_at
  before update on public.consumer_recent_products
  for each row execute function public.set_updated_at();

-- 7. Consumer Shopping Cart (Single-Outlet Cart Invariant) & Cart Items
create table if not exists public.consumer_carts (
  consumer_id uuid primary key references public.consumer_profiles(id) on delete cascade,
  merchant_id text not null,
  merchant_name text not null,
  outlet_id text not null,
  outlet_name text not null,
  town_id text not null references public.towns(id),
  catalog_version text not null default '',
  fulfillment_modes text[] not null default array['self_pickup']::text[],
  delivery_fee_type text not null default 'merchant_quote'
    check (delivery_fee_type in ('merchant_quote', 'not_applicable')),
  delivery_note jsonb not null default '{}'::jsonb,
  contact_channels jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_consumer_carts_updated_at on public.consumer_carts;
create trigger trg_consumer_carts_updated_at
  before update on public.consumer_carts
  for each row execute function public.set_updated_at();

create table if not exists public.consumer_cart_items (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_carts(consumer_id) on delete cascade,
  cart_line_id text not null,
  product_id text not null,
  product_name jsonb not null default '{}'::jsonb,
  image_url text not null default '',
  unit_price_sen integer not null check (unit_price_sen >= 0),
  extra_choice_surcharge_sen integer not null default 0 check (extra_choice_surcharge_sen >= 0),
  quantity integer not null check (quantity > 0 and quantity <= 99),
  selected_options jsonb not null default '[]'::jsonb,
  item_note text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, cart_line_id)
);

create index if not exists idx_consumer_cart_items_consumer
  on public.consumer_cart_items (consumer_id);

drop trigger if exists trg_consumer_cart_items_updated_at on public.consumer_cart_items;
create trigger trg_consumer_cart_items_updated_at
  before update on public.consumer_cart_items
  for each row execute function public.set_updated_at();

-- 8. Consumer Town Exploration & Town Passport Stamps
create table if not exists public.consumer_town_explorer (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  town_id text not null references public.towns(id),
  visited_outlet_ids text[] not null default '{}'::text[],
  viewed_item_ids text[] not null default '{}'::text[],
  first_explored_at timestamptz not null default timezone('utc', now()),
  last_explored_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, town_id)
);

create index if not exists idx_consumer_town_explorer_consumer
  on public.consumer_town_explorer (consumer_id, last_explored_at desc);

drop trigger if exists trg_consumer_town_explorer_updated_at on public.consumer_town_explorer;
create trigger trg_consumer_town_explorer_updated_at
  before update on public.consumer_town_explorer
  for each row execute function public.set_updated_at();

-- 9. Consumer Discovery Achievements (Non-Financial Gamification Progression)
create table if not exists public.consumer_achievements (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  milestone_id text not null check (
    milestone_id in (
      'first_spot',
      'curious_taster',
      'local_regular',
      'neighborhood_pro',
      'town_hopper',
      'favourite_curator'
    )
  ),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  unlocked_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, milestone_id)
);

create index if not exists idx_consumer_achievements_consumer
  on public.consumer_achievements (consumer_id, unlocked_at desc);

-- 10. Consumer Pending Sync / Idempotent Operation Tracking
create table if not exists public.consumer_sync_operations (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumer_profiles(id) on delete cascade,
  operation_id text not null,
  op_type text not null,
  client_timestamp timestamptz not null,
  applied_at timestamptz not null default timezone('utc', now()),
  unique (consumer_id, operation_id)
);

create index if not exists idx_consumer_sync_ops_consumer_applied
  on public.consumer_sync_operations (consumer_id, applied_at desc);

-- ============================================================================
-- 11. Strict Row Level Security (RLS) & Least-Privilege Grants
--     Authenticated/anonymous signed-in users may ONLY access their own rows
--     (`auth.uid() = consumer_id`). Unauthenticated `anon` gets ZERO access.
-- ============================================================================
alter table public.consumer_favourite_merchants enable row level security;
alter table public.consumer_favourite_products enable row level security;
alter table public.consumer_recent_outlets enable row level security;
alter table public.consumer_recent_products enable row level security;
alter table public.consumer_carts enable row level security;
alter table public.consumer_cart_items enable row level security;
alter table public.consumer_town_explorer enable row level security;
alter table public.consumer_achievements enable row level security;
alter table public.consumer_sync_operations enable row level security;

revoke all on
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items,
  public.consumer_town_explorer,
  public.consumer_achievements,
  public.consumer_sync_operations
from anon;

grant select, insert, update, delete on
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items,
  public.consumer_town_explorer,
  public.consumer_achievements,
  public.consumer_sync_operations
to authenticated;

grant all on
  public.consumer_favourite_merchants,
  public.consumer_favourite_products,
  public.consumer_recent_outlets,
  public.consumer_recent_products,
  public.consumer_carts,
  public.consumer_cart_items,
  public.consumer_town_explorer,
  public.consumer_achievements,
  public.consumer_sync_operations
to service_role;

-- Self-ownership policies for each consumer table
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'consumer_favourite_merchants',
    'consumer_favourite_products',
    'consumer_recent_outlets',
    'consumer_recent_products',
    'consumer_carts',
    'consumer_cart_items',
    'consumer_town_explorer',
    'consumer_achievements',
    'consumer_sync_operations'
  ]
  loop
    execute format('drop policy if exists "Consumer owns rows" on public.%I', tbl);
    execute format(
      'create policy "Consumer owns rows" on public.%I for all to authenticated using (auth.uid() = consumer_id) with check (auth.uid() = consumer_id)',
      tbl
    );
  end loop;
end $$;

-- ============================================================================
-- 12. Atomic Guest-to-Permanent Account Merge RPC (strictly service_role only)
--     Merges an anonymous consumer's favourites, recents, town explorer stamps,
--     achievements, cart (if target has none), and inquiry ownership into the
--     verified permanent account inside a single transaction.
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
  v_src public.consumer_profiles%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_merged_fav_merchants integer := 0;
  v_merged_fav_products integer := 0;
  v_merged_towns integer := 0;
  v_merged_achievements integer := 0;
  v_merged_inquiries integer := 0;
begin
  if p_source_consumer_id is null or p_target_consumer_id is null then
    raise exception 'source and target consumer ids are required' using errcode = '22023';
  end if;

  if p_source_consumer_id = p_target_consumer_id then
    return jsonb_build_object('outcome', 'noop_same_account');
  end if;

  select * into v_src
  from public.consumer_profiles
  where id = p_source_consumer_id
  for update;

  if not found then
    return jsonb_build_object('outcome', 'source_not_found');
  end if;

  -- Ensure target profile exists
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

  -- Merge favourite merchants
  insert into public.consumer_favourite_merchants (
    consumer_id, merchant_id, outlet_id, town_id, label_hint, saved_at
  )
  select
    p_target_consumer_id, merchant_id, outlet_id, town_id, label_hint, saved_at
  from public.consumer_favourite_merchants
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, merchant_id, outlet_id) do nothing;
  get diagnostics v_merged_fav_merchants = row_count;

  -- Merge favourite products
  insert into public.consumer_favourite_products (
    consumer_id, item_id, merchant_id, outlet_id, town_id, label_hint, saved_at
  )
  select
    p_target_consumer_id, item_id, merchant_id, outlet_id, town_id, label_hint, saved_at
  from public.consumer_favourite_products
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id, item_id) do nothing;
  get diagnostics v_merged_fav_products = row_count;

  -- Merge recent outlets (keep latest viewed_at)
  insert into public.consumer_recent_outlets (
    consumer_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  )
  select
    p_target_consumer_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  from public.consumer_recent_outlets
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id) do update
  set viewed_at = greatest(public.consumer_recent_outlets.viewed_at, excluded.viewed_at);

  -- Merge recent products (keep latest viewed_at)
  insert into public.consumer_recent_products (
    consumer_id, item_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  )
  select
    p_target_consumer_id, item_id, merchant_id, outlet_id, town_id, category_id, viewed_at
  from public.consumer_recent_products
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, outlet_id, item_id) do update
  set viewed_at = greatest(public.consumer_recent_products.viewed_at, excluded.viewed_at);

  -- Merge Town Explorer passport stamps (union of visited_outlet_ids & viewed_item_ids)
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

  -- Merge unlocked discovery achievements
  insert into public.consumer_achievements (
    consumer_id, milestone_id, xp_awarded, unlocked_at
  )
  select
    p_target_consumer_id, milestone_id, xp_awarded, unlocked_at
  from public.consumer_achievements
  where consumer_id = p_source_consumer_id
  on conflict (consumer_id, milestone_id) do nothing;
  get diagnostics v_merged_achievements = row_count;

  -- Copy cart only if target does not already have one
  if not exists (select 1 from public.consumer_carts where consumer_id = p_target_consumer_id) then
    insert into public.consumer_carts (
      consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id,
      catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels
    )
    select
      p_target_consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id,
      catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels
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

  -- Remove merged anonymous profile (cascades its child consumer rows)
  delete from public.consumer_profiles where id = p_source_consumer_id;

  return jsonb_build_object(
    'outcome', 'merged',
    'merged_fav_merchants', v_merged_fav_merchants,
    'merged_fav_products', v_merged_fav_products,
    'merged_towns', v_merged_towns,
    'merged_achievements', v_merged_achievements,
    'merged_inquiries', v_merged_inquiries
  );
end;
$$;

revoke all on function public.hitown_merge_consumer_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hitown_merge_consumer_account(uuid, uuid) to service_role;
-- <<< END FILE: supabase/migrations/202612020001_customer_identity_sync_gamification.sql <<<

-- >>> BEGIN FILE: supabase/migrations/202612030001_customer_sync_security_hardening.sql >>>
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
-- <<< END FILE: supabase/migrations/202612030001_customer_sync_security_hardening.sql <<<

-- >>> BEGIN FILE: supabase/migrations/202612030002_ht_m10c_security_lock.sql >>>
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
-- <<< END FILE: supabase/migrations/202612030002_ht_m10c_security_lock.sql <<<

-- >>> BEGIN FILE: supabase/migrations/202612030003_clear_personalization_clock_skew_fix.sql >>>
-- ============================================================================
-- Hi!Town Consumer PWA — HT-M10D Clock-Skew Fix for `clear_personalization`
-- Forward-only, idempotent patch layered on 202612030002:
--   When a user clears personalization offline or on a device whose clock is
--   behind server UTC, `consumer_achievements.unlocked_at` (stamped with server
--   `now()`) could exceed `v_op_ts` (`client_timestamp`). Because achievements
--   and `milestone_unlock` events are derived server-side and immediately
--   recomputed by `hitown_recompute_consumer_progression(p_consumer_id)` at the
--   end of the batch, `clear_personalization` now clears derived achievement
--   rows unconditionally while preserving `v_op_ts` watermark filtering on
--   post-reset client activity.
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

      -- Derived server-timestamped achievements & milestone_unlock ledger rows are cleared
      -- unconditionally (immune to client clock skew) and recomputed at end of batch strictly
      -- from any surviving post-reset activity (> v_op_ts).
      delete from public.consumer_achievements
      where consumer_id = p_consumer_id;
      delete from public.consumer_progression_events
      where consumer_id = p_consumer_id
        and (created_at <= v_op_ts or event_kind = 'milestone_unlock');
      delete from public.consumer_engagement_progress
      where consumer_id = p_consumer_id and updated_at <= greatest(v_op_ts, v_now);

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

  -- Apply ONLY server-verified exploration events that bind strictly to an accepted
  -- `operation_id` in `v_applied_ids` AND strictly post-date `personalization_cleared_at`.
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

revoke all on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb) to service_role;
-- <<< END FILE: supabase/migrations/202612030003_clear_personalization_clock_skew_fix.sql <<<

COMMIT;
