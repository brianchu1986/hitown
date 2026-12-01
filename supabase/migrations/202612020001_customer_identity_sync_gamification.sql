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
