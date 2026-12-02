-- ============================================================================
-- Hi!Town Consumer PWA — HT-M11 Configurable Gamification & Discovery Missions
-- Forward-only, idempotent, non-destructive migration layered on 202612030003:
--   1. Creates `public.gamification_configs` for versioned backend-managed
--      XP rules, Explorer levels & titles, achievements, discovery missions,
--      and future extensibility hooks (collectibles, seasonal challenges,
--      daily/weekly cadences, mini-games, console metadata).
--   2. Non-destructively extends `consumer_progression_events`,
--      `consumer_achievements`, and `consumer_engagement_progress` with
--      `config_version`, `category_id`, `xp_awarded`, `cadence`, and
--      `mission_completion` support while preserving all existing history.
--   3. Upgrades `hitown_recompute_consumer_progression` and
--      `hitown_apply_consumer_sync_batch` (backward-compatible default arg)
--      for server-authoritative, config-driven, atomic & idempotent mission
--      progression, achievement evaluation, and clock-skew-safe resets.
--   4. Enforces strict RLS & service_role-only writes (no direct client
--      mutation of official game data or configuration).
-- ============================================================================

-- 1. Versioned Backend-Managed Gamification Configuration Table
create table if not exists public.gamification_configs (
  version text primary key check (version ~ '^[a-zA-Z0-9._-]{1,40}$'),
  is_active boolean not null default false,
  name jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  xp_rules jsonb not null default '{}'::jsonb,
  levels jsonb not null default '[]'::jsonb,
  achievements jsonb not null default '[]'::jsonb,
  missions jsonb not null default '[]'::jsonb,
  extensibility jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Enforce at most ONE active gamification configuration version at any time
create unique index if not exists idx_gamification_configs_single_active
  on public.gamification_configs (is_active)
  where is_active = true;

drop trigger if exists trg_gamification_configs_updated_at on public.gamification_configs;
create trigger trg_gamification_configs_updated_at
  before update on public.gamification_configs
  for each row execute function public.set_updated_at();

alter table public.gamification_configs enable row level security;

revoke all on public.gamification_configs from anon, authenticated;
grant select on public.gamification_configs to authenticated;
grant all on public.gamification_configs to service_role;

drop policy if exists "Authenticated read active gamification config" on public.gamification_configs;
create policy "Authenticated read active gamification config"
  on public.gamification_configs for select
  to authenticated
  using (is_active = true);

-- Seed default v1 configuration non-destructively (matches HT-M10B/C/E progression exactly
-- so no existing customer loses XP, levels, or unlocked achievements)
insert into public.gamification_configs (
  version,
  is_active,
  name,
  description,
  xp_rules,
  levels,
  achievements,
  missions,
  extensibility
)
values (
  'v1',
  not exists (select 1 from public.gamification_configs where is_active = true),
  jsonb_build_object(
    'en', 'Hi!Town Discovery Season 1',
    'bm', 'Musim Penemuan Hi!Town 1',
    'zh', 'Hi!Town 探索第一季'
  ),
  jsonb_build_object(
    'en', 'Non-financial local discovery XP, achievements, Town Passport stamps, and real-catalog missions.',
    'bm', 'XP penemuan tempatan bukan kewangan, pencapaian, cop Pasport Bandar dan misi katalog sebenar.',
    'zh', '非金融本地探索经验值、成就徽章、小镇护照印章与真实商家目录任务。'
  ),
  jsonb_build_object(
    'town_stamp_xp', 15,
    'town_stamp_xp_cap', 200,
    'verified_outlet_visit_xp', 0,
    'verified_item_view_xp', 0,
    'verified_favourite_xp', 0
  ),
  '[
    {"level":1,"min_xp":0,"badge_color":"#003D2B","title":{"en":"Local Newcomer","bm":"Pendatang Baru","zh":"镇上新手"}},
    {"level":2,"min_xp":60,"badge_color":"#15803D","title":{"en":"Town Curious","bm":"Penjelajah Ingin Tahu","zh":"好奇探索家"}},
    {"level":3,"min_xp":150,"badge_color":"#FF6500","title":{"en":"Street Explorer","bm":"Peneroka Lorong","zh":"街头寻味客"}},
    {"level":4,"min_xp":280,"badge_color":"#EA580C","title":{"en":"Town Regular","bm":"Pelanggan Setia Bandar","zh":"小镇熟客"}},
    {"level":5,"min_xp":450,"badge_color":"#D97706","title":{"en":"District Guide","bm":"Pemandu Daerah","zh":"社区向导"}},
    {"level":6,"min_xp":700,"badge_color":"#FFC400","title":{"en":"Malaysia Trailblazer","bm":"Perintis Malaysia","zh":"马来西亚达人"}}
  ]'::jsonb,
  '[
    {
      "id":"first_spot","is_active":true,"metric":"unique_outlets","target":1,"xp_reward":25,"sort_order":1,"icon_key":"store",
      "title":{"en":"First Local Spot","bm":"Kedai Tempatan Pertama","zh":"探索第一家好店"},
      "description":{"en":"Browse your first published local shop page online.","bm":"Lihat halaman kedai tempatan pertama anda dalam talian.","zh":"在线浏览你的第一家本地已发布商家。"}
    },
    {
      "id":"curious_taster","is_active":true,"metric":"unique_items","target":3,"xp_reward":35,"sort_order":2,"icon_key":"sparkles",
      "title":{"en":"Curious Browser","bm":"Peninjau Ingin Tahu","zh":"好奇逛街王"},
      "description":{"en":"Explore 3 different published products online.","bm":"Terokai 3 produk berbeza yang diterbitkan dalam talian.","zh":"在线查看 3 款不同的本地商品。"}
    },
    {
      "id":"favourite_curator","is_active":true,"metric":"total_favourites","target":3,"xp_reward":50,"sort_order":3,"icon_key":"heart",
      "title":{"en":"Favourite Curator","bm":"Pengumpul Kegemaran","zh":"收藏达人"},
      "description":{"en":"Save 3 published local shops or items to your favourites.","bm":"Simpan 3 kedai atau produk tempatan ke senarai kegemaran.","zh":"收藏 3 家本地商家或商品。"}
    },
    {
      "id":"local_regular","is_active":true,"metric":"unique_outlets","target":3,"xp_reward":60,"sort_order":4,"icon_key":"map_pin",
      "title":{"en":"Local Regular","bm":"Pelanggan Tetap","zh":"小镇熟客"},
      "description":{"en":"Browse 3 different published local shops online.","bm":"Lihat 3 kedai tempatan berbeza dalam talian.","zh":"在线浏览 3 家不同的本地商家。"}
    },
    {
      "id":"town_hopper","is_active":true,"metric":"explored_towns","target":2,"xp_reward":80,"sort_order":5,"icon_key":"compass",
      "title":{"en":"Town Hopper","bm":"Peneroka Bandar","zh":"跨镇探险家"},
      "description":{"en":"Collect Town Passport stamps across 2 active Malaysian towns.","bm":"Kumpul cop Pasport Bandar di 2 bandar aktif Malaysia.","zh":"在 2 个已开放的马来西亚城镇收集小镇护照印章。"}
    },
    {
      "id":"neighborhood_pro","is_active":true,"metric":"unique_outlets","target":5,"xp_reward":100,"sort_order":6,"icon_key":"award",
      "title":{"en":"Neighborhood Pro","bm":"Pakar Kejiranan","zh":"社区百事通"},
      "description":{"en":"Browse 5 different published local shops online.","bm":"Lihat 5 kedai tempatan berbeza dalam talian.","zh":"在线浏览 5 家不同的本地商家。"}
    }
  ]'::jsonb,
  '[
    {
      "id":"discover_first_shop","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"unique_outlets","target":1,"xp_reward":20,"sort_order":1,"action_route":"/explore?view=shops","icon_key":"store",
      "eligibility":{"min_outlets":1,"min_products":0,"min_categories":0,"min_active_towns":1,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Discover Your First Local Shop","bm":"Temui Kedai Tempatan Pertama","zh":"发现你的第一家本地小店"},
      "description":{"en":"Open any published local shop page online to start your discovery trail.","bm":"Buka mana-mana halaman kedai tempatan dalam talian untuk mula meneroka.","zh":"在线打开任意一家已发布本地商家主页，开启探索之旅。"}
    },
    {
      "id":"explore_three_products","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"unique_items","target":3,"xp_reward":25,"sort_order":2,"action_route":"/explore?view=products","icon_key":"sparkles",
      "eligibility":{"min_outlets":1,"min_products":3,"min_categories":0,"min_active_towns":1,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Explore 3 Local Products","bm":"Terokai 3 Produk Tempatan","zh":"探索 3 款本地好物"},
      "description":{"en":"View details of 3 different published products while browsing online.","bm":"Lihat butiran 3 produk berbeza yang diterbitkan semasa melayari.","zh":"在线查看 3 款不同已发布商品的详情。"}
    },
    {
      "id":"save_two_products","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"verified_fav_products","target":2,"xp_reward":20,"sort_order":3,"action_route":"/explore?view=products","icon_key":"heart",
      "eligibility":{"min_outlets":1,"min_products":2,"min_categories":0,"min_active_towns":1,"min_savable_entities":2,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Save 2 Favourite Products","bm":"Simpan 2 Produk Kegemaran","zh":"收藏 2 款心仪商品"},
      "description":{"en":"Bookmark 2 published products to your favourites for quick access later.","bm":"Simpan 2 produk ke kegemaran anda untuk capaian pantas nanti.","zh":"将 2 款已发布商品加入收藏夹，方便日后查看。"}
    },
    {
      "id":"collect_first_passport_stamp","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"explored_towns","target":1,"xp_reward":15,"sort_order":4,"action_route":"/explore","icon_key":"compass",
      "eligibility":{"min_outlets":1,"min_products":0,"min_categories":0,"min_active_towns":1,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Collect a Town Passport Stamp","bm":"Kumpul Cop Pasport Bandar","zh":"收集首枚小镇护照印章"},
      "description":{"en":"Browse live listings in an active Malaysian town to earn your first stamp.","bm":"Layari senarai aktif di sebuah bandar Malaysia untuk cop pertama anda.","zh":"浏览已开放城镇的在线商家，点亮你的第一枚小镇印章。"}
    },
    {
      "id":"discover_two_categories","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"unique_categories","target":2,"xp_reward":30,"sort_order":5,"action_route":"/explore","icon_key":"grid",
      "eligibility":{"min_outlets":2,"min_products":0,"min_categories":2,"min_active_towns":1,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Discover a New Business Category","bm":"Terokai Kategori Perniagaan Baharu","zh":"探索新的商家分类"},
      "description":{"en":"Browse published shops or products across 2 distinct marketplace categories.","bm":"Layari kedai atau produk merentasi 2 kategori pasaran yang berbeza.","zh":"在线浏览来自 2 个不同分类的已发布商家或商品。"}
    },
    {
      "id":"explore_three_shops","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"unique_outlets","target":3,"xp_reward":35,"sort_order":6,"action_route":"/explore?view=shops","icon_key":"map_pin",
      "eligibility":{"min_outlets":3,"min_products":0,"min_categories":0,"min_active_towns":1,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Neighborhood Shop Tour","bm":"Jelajah Kedai Kejiranan","zh":"邻里好店巡礼"},
      "description":{"en":"Browse 3 different published local shop pages in your town.","bm":"Layari 3 halaman kedai tempatan berbeza di bandar anda.","zh":"在线浏览你所在城镇的 3 家不同已发布本地商家。"}
    },
    {
      "id":"explore_second_town","is_active":true,"cadence":"evergreen","track_type":"mission",
      "metric":"explored_towns","target":2,"xp_reward":45,"sort_order":7,"action_route":"/explore","icon_key":"globe",
      "eligibility":{"min_outlets":1,"min_products":0,"min_categories":0,"min_active_towns":2,"min_savable_entities":0,"allowed_town_ids":[],"excluded_town_ids":[]},
      "title":{"en":"Explore Another Active Town","bm":"Terokai Bandar Aktif Lain","zh":"探索另一座已开放城镇"},
      "description":{"en":"Switch towns and browse live listings in a second active Malaysian town.","bm":"Tukar bandar dan layari senarai aktif di bandar Malaysia kedua.","zh":"切换城镇并在线浏览第二座已开放城镇的商家。"}
    }
  ]'::jsonb,
  jsonb_build_object(
    'collectibles', '[]'::jsonb,
    'seasonal_challenges', '[]'::jsonb,
    'daily_missions_enabled', false,
    'weekly_missions_enabled', false,
    'minigames', '[]'::jsonb,
    'console_metadata', jsonb_build_object('managed_by', 'backend_sql', 'monetary_value', false)
  )
)
on conflict (version) do nothing;

-- 2. Non-destructively extend existing progression tables for configurable versions & categories
alter table public.consumer_progression_events
  add column if not exists category_id text,
  add column if not exists config_version text;

-- Allow `mission_completion` alongside all existing event_kind values
do $$
declare
  v_conname text;
begin
  select c.conname into v_conname
  from pg_constraint c
  where c.conrelid = 'public.consumer_progression_events'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%event_kind%'
  limit 1;

  if v_conname is not null then
    execute format('alter table public.consumer_progression_events drop constraint %I', v_conname);
  end if;

  alter table public.consumer_progression_events
    add constraint consumer_progression_events_event_kind_check check (
      event_kind in (
        'verified_outlet_visit',
        'verified_item_view',
        'verified_favourite',
        'milestone_unlock',
        'town_stamp',
        'mission_progress',
        'mission_completion',
        'collectible_grant',
        'seasonal_challenge',
        'minigame_completion'
      )
    );
end $$;

create index if not exists idx_consumer_progression_events_category
  on public.consumer_progression_events (consumer_id, category_id)
  where category_id is not null;

-- Extend consumer_achievements with config_version and allow future configurable achievement slugs
alter table public.consumer_achievements
  add column if not exists config_version text not null default 'v1';

do $$
declare
  v_conname text;
begin
  select c.conname into v_conname
  from pg_constraint c
  where c.conrelid = 'public.consumer_achievements'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%milestone_id%'
  limit 1;

  if v_conname is not null then
    execute format('alter table public.consumer_achievements drop constraint %I', v_conname);
  end if;

  alter table public.consumer_achievements
    add constraint consumer_achievements_milestone_id_check check (
      milestone_id ~ '^[a-z0-9_]{2,64}$'
    );
end $$;

-- Extend consumer_engagement_progress for mission config versions, XP awards, cadences & assignments
alter table public.consumer_engagement_progress
  add column if not exists config_version text not null default 'v1',
  add column if not exists xp_awarded integer not null default 0,
  add column if not exists cadence text not null default 'evergreen',
  add column if not exists assigned_at timestamptz not null default timezone('utc', now()),
  add column if not exists last_evaluated_at timestamptz not null default timezone('utc', now());

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_engagement_progress_xp_awarded_check'
      and conrelid = 'public.consumer_engagement_progress'::regclass
  ) then
    alter table public.consumer_engagement_progress
      add constraint consumer_engagement_progress_xp_awarded_check check (xp_awarded >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'consumer_engagement_progress_cadence_check'
      and conrelid = 'public.consumer_engagement_progress'::regclass
  ) then
    alter table public.consumer_engagement_progress
      add constraint consumer_engagement_progress_cadence_check
      check (cadence in ('evergreen', 'daily', 'weekly', 'seasonal', 'event'));
  end if;
end $$;

-- 3. Upgraded Server-Authoritative Configurable Progression & Mission Evaluator RPC
--    - Backward-compatible: 1-arg calls (`p_eligible_mission_keys` omitted / NULL)
--      preserve existing HT-M10B/C/D regression semantics.
--    - When `p_eligible_mission_keys` is supplied for a registered user, atomically
--      assigns eligible missions, tracks progress, completes qualifying missions,
--      and awards mission XP idempotently inside the consumer's locked transaction.
--    - Config changes NEVER erase previously earned achievements/completions or
--      duplicate previously awarded XP.
drop function if exists public.hitown_recompute_consumer_progression(uuid);

create or replace function public.hitown_recompute_consumer_progression(
  p_consumer_id uuid,
  p_eligible_mission_keys text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_profile public.consumer_profiles%rowtype;
  v_cfg public.gamification_configs%rowtype;
  v_has_cfg boolean := false;
  v_cfg_version text := 'v1';
  v_unique_outlets integer := 0;
  v_unique_items integer := 0;
  v_explored_towns integer := 0;
  v_verified_fav_merchants integer := 0;
  v_verified_fav_products integer := 0;
  v_total_favourites integer := 0;
  v_unique_categories integer := 0;
  v_ach jsonb;
  v_ach_id text;
  v_ach_metric text;
  v_ach_target integer;
  v_ach_xp integer;
  v_metric_val integer;
  v_mission jsonb;
  v_mission_id text;
  v_mission_cadence text;
  v_mission_metric text;
  v_mission_target integer;
  v_mission_xp integer;
  v_existing_ep public.consumer_engagement_progress%rowtype;
  v_milestone_xp integer := 0;
  v_stamp_xp_unit integer := 15;
  v_stamp_xp_cap integer := 200;
  v_stamp_xp integer := 0;
  v_extra_event_xp integer := 0;
  v_total_xp integer := 0;
  v_level integer := 1;
  v_lvl jsonb;
  v_unlocked text[] := '{}'::text[];
  v_completed_missions text[] := '{}'::text[];
begin
  perform set_config('hitown.trusted_server_op', 'on', true);

  select * into v_profile
  from public.consumer_profiles
  where id = p_consumer_id
  for update;

  if not found then
    return jsonb_build_object(
      'config_version', 'v1',
      'explorer_xp', 0,
      'explorer_level', 1,
      'unlocked_milestones', '[]'::jsonb,
      'completed_missions', '[]'::jsonb
    );
  end if;

  select * into v_cfg
  from public.gamification_configs
  where is_active = true
  order by updated_at desc
  limit 1;
  v_has_cfg := found;

  if v_has_cfg then
    v_cfg_version := v_cfg.version;
    v_stamp_xp_unit := greatest(0, coalesce((v_cfg.xp_rules->>'town_stamp_xp')::integer, 15));
    v_stamp_xp_cap := greatest(0, coalesce((v_cfg.xp_rules->>'town_stamp_xp_cap')::integer, 200));
  end if;

  -- Authoritative verified exploration metrics from DB rows ONLY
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

  select count(*) into v_verified_fav_merchants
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
    );

  select count(*) into v_verified_fav_products
  from public.consumer_favourite_products fp
  where fp.consumer_id = p_consumer_id
    and fp.deleted_at is null
    and exists (
      select 1 from public.consumer_progression_events pe
      where pe.consumer_id = p_consumer_id
        and pe.event_kind = 'verified_favourite'
        and pe.outlet_id = fp.outlet_id
        and pe.item_id = fp.item_id
    );

  v_total_favourites := v_verified_fav_merchants + v_verified_fav_products;

  select count(distinct category_id) into v_unique_categories
  from public.consumer_progression_events
  where consumer_id = p_consumer_id
    and event_kind in ('verified_outlet_visit', 'verified_item_view', 'verified_favourite')
    and nullif(trim(coalesce(category_id, '')), '') is not null;

  -- Evaluate active achievements from versioned backend config (preserving existing earned rows!)
  if v_has_cfg and jsonb_typeof(v_cfg.achievements) = 'array' then
    for v_ach in select * from jsonb_array_elements(v_cfg.achievements)
    loop
      if coalesce((v_ach->>'is_active')::boolean, true) = false then
        continue;
      end if;
      v_ach_id := nullif(trim(coalesce(v_ach->>'id', '')), '');
      v_ach_metric := coalesce(v_ach->>'metric', '');
      v_ach_target := greatest(1, coalesce((v_ach->>'target')::integer, 1));
      v_ach_xp := greatest(0, coalesce((v_ach->>'xp_reward')::integer, 0));

      if v_ach_id is null or v_ach_id !~ '^[a-z0-9_]{2,64}$' then
        continue;
      end if;

      v_metric_val := case v_ach_metric
        when 'unique_outlets' then v_unique_outlets
        when 'unique_items' then v_unique_items
        when 'explored_towns' then v_explored_towns
        when 'total_favourites' then v_total_favourites
        when 'verified_fav_products' then v_verified_fav_products
        when 'verified_fav_merchants' then v_verified_fav_merchants
        when 'unique_categories' then v_unique_categories
        else 0
      end;

      if v_metric_val >= v_ach_target then
        insert into public.consumer_achievements (
          consumer_id, milestone_id, xp_awarded, config_version, unlocked_at
        )
        values (p_consumer_id, v_ach_id, v_ach_xp, v_cfg_version, v_now)
        on conflict (consumer_id, milestone_id) do nothing;
      end if;
    end loop;
  else
    -- Fallback defaults if gamification_configs has no active row
    if v_unique_outlets >= 1 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'first_spot', 25, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
    if v_unique_items >= 3 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'curious_taster', 35, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
    if v_unique_outlets >= 3 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'local_regular', 60, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
    if v_unique_outlets >= 5 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'neighborhood_pro', 100, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
    if v_explored_towns >= 2 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'town_hopper', 80, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
    if v_total_favourites >= 3 then
      insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded, config_version, unlocked_at)
      values (p_consumer_id, 'favourite_curator', 50, 'v1', v_now)
      on conflict (consumer_id, milestone_id) do nothing;
    end if;
  end if;

  -- Record achievement unlocks idempotently into append-only progression ledger
  insert into public.consumer_progression_events (
    consumer_id, event_key, event_kind, xp_delta, config_version, metadata, created_at
  )
  select
    p_consumer_id,
    'milestone:' || a.milestone_id,
    'milestone_unlock',
    a.xp_awarded,
    a.config_version,
    jsonb_build_object('milestone_id', a.milestone_id, 'config_version', a.config_version),
    a.unlocked_at
  from public.consumer_achievements a
  where a.consumer_id = p_consumer_id
  on conflict (consumer_id, event_key) do nothing;

  -- Evaluate configurable discovery missions ONLY for registered accounts when server
  -- supplies real-catalog `p_eligible_mission_keys` (never assigns impossible missions!)
  if not coalesce(v_profile.is_anonymous, false)
     and p_eligible_mission_keys is not null
     and v_has_cfg
     and jsonb_typeof(v_cfg.missions) = 'array' then
    for v_mission in select * from jsonb_array_elements(v_cfg.missions)
    loop
      if coalesce((v_mission->>'is_active')::boolean, true) = false then
        continue;
      end if;

      v_mission_id := nullif(trim(coalesce(v_mission->>'id', '')), '');
      if v_mission_id is null or not (v_mission_id = any(p_eligible_mission_keys)) then
        continue;
      end if;

      v_mission_cadence := coalesce(nullif(trim(v_mission->>'cadence'), ''), 'evergreen');
      if v_mission_cadence not in ('evergreen', 'daily', 'weekly', 'seasonal', 'event') then
        v_mission_cadence := 'evergreen';
      end if;

      v_mission_metric := coalesce(v_mission->>'metric', '');
      v_mission_target := greatest(1, coalesce((v_mission->>'target')::integer, 1));
      v_mission_xp := greatest(0, coalesce((v_mission->>'xp_reward')::integer, 0));

      v_metric_val := case v_mission_metric
        when 'unique_outlets' then v_unique_outlets
        when 'unique_items' then v_unique_items
        when 'explored_towns' then v_explored_towns
        when 'total_favourites' then v_total_favourites
        when 'verified_fav_products' then v_verified_fav_products
        when 'verified_fav_merchants' then v_verified_fav_merchants
        when 'unique_categories' then v_unique_categories
        else 0
      end;

      select * into v_existing_ep
      from public.consumer_engagement_progress
      where consumer_id = p_consumer_id
        and track_type = 'mission'
        and track_key = v_mission_id;

      if found then
        -- Already completed: NEVER erase completion, alter awarded XP, or duplicate reward!
        if v_existing_ep.completed_at is not null then
          update public.consumer_engagement_progress
          set last_evaluated_at = v_now
          where id = v_existing_ep.id;
        else
          if v_metric_val >= v_mission_target then
            update public.consumer_engagement_progress
            set
              progress_value = least(v_metric_val, v_mission_target),
              target_value = v_mission_target,
              config_version = v_cfg_version,
              cadence = v_mission_cadence,
              completed_at = v_now,
              xp_awarded = v_mission_xp,
              last_evaluated_at = v_now,
              metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
                'completed_config_version', v_cfg_version,
                'metric', v_mission_metric
              )
            where id = v_existing_ep.id;

            insert into public.consumer_progression_events (
              consumer_id, event_key, event_kind, town_id, xp_delta, config_version, metadata, created_at
            )
            values (
              p_consumer_id,
              'mission:' || v_mission_id,
              'mission_completion',
              v_profile.preferred_town_id,
              v_mission_xp,
              v_cfg_version,
              jsonb_build_object(
                'mission_id', v_mission_id,
                'config_version', v_cfg_version,
                'target', v_mission_target
              ),
              v_now
            )
            on conflict (consumer_id, event_key) do nothing;
          else
            update public.consumer_engagement_progress
            set
              progress_value = greatest(0, least(v_metric_val, v_mission_target)),
              target_value = v_mission_target,
              config_version = v_cfg_version,
              cadence = v_mission_cadence,
              last_evaluated_at = v_now
            where id = v_existing_ep.id;
          end if;
        end if;
      else
        -- Freshly assign eligible mission (and complete immediately if verified activity already qualifies)
        if v_metric_val >= v_mission_target then
          insert into public.consumer_engagement_progress (
            consumer_id, track_type, track_key, town_id,
            progress_value, target_value, completed_at,
            config_version, xp_awarded, cadence, assigned_at, last_evaluated_at, metadata
          )
          values (
            p_consumer_id, 'mission', v_mission_id, v_profile.preferred_town_id,
            v_mission_target, v_mission_target, v_now,
            v_cfg_version, v_mission_xp, v_mission_cadence, v_now, v_now,
            jsonb_build_object(
              'completed_config_version', v_cfg_version,
              'metric', v_mission_metric
            )
          )
          on conflict (consumer_id, track_type, track_key) do nothing;

          insert into public.consumer_progression_events (
            consumer_id, event_key, event_kind, town_id, xp_delta, config_version, metadata, created_at
          )
          values (
            p_consumer_id,
            'mission:' || v_mission_id,
            'mission_completion',
            v_profile.preferred_town_id,
            v_mission_xp,
            v_cfg_version,
            jsonb_build_object(
              'mission_id', v_mission_id,
              'config_version', v_cfg_version,
              'target', v_mission_target
            ),
            v_now
          )
          on conflict (consumer_id, event_key) do nothing;
        else
          insert into public.consumer_engagement_progress (
            consumer_id, track_type, track_key, town_id,
            progress_value, target_value, completed_at,
            config_version, xp_awarded, cadence, assigned_at, last_evaluated_at, metadata
          )
          values (
            p_consumer_id, 'mission', v_mission_id, v_profile.preferred_town_id,
            greatest(0, least(v_metric_val, v_mission_target)), v_mission_target, null,
            v_cfg_version, 0, v_mission_cadence, v_now, v_now,
            jsonb_build_object('metric', v_mission_metric)
          )
          on conflict (consumer_id, track_type, track_key) do nothing;
        end if;
      end if;
    end loop;
  end if;

  -- Reconcile totals strictly from persisted achievements, town stamps, and append-only event ledger
  select
    coalesce(sum(xp_awarded), 0),
    coalesce(array_agg(milestone_id order by unlocked_at asc), '{}'::text[])
  into v_milestone_xp, v_unlocked
  from public.consumer_achievements
  where consumer_id = p_consumer_id;

  select coalesce(array_agg(track_key order by completed_at asc), '{}'::text[])
  into v_completed_missions
  from public.consumer_engagement_progress
  where consumer_id = p_consumer_id
    and track_type = 'mission'
    and completed_at is not null;

  select coalesce(sum(xp_delta), 0) into v_extra_event_xp
  from public.consumer_progression_events
  where consumer_id = p_consumer_id
    and event_kind in (
      'verified_outlet_visit',
      'verified_item_view',
      'verified_favourite',
      'mission_progress',
      'mission_completion',
      'collectible_grant',
      'seasonal_challenge',
      'minigame_completion'
    );

  v_stamp_xp := least(v_stamp_xp_cap, v_explored_towns * v_stamp_xp_unit);
  v_total_xp := greatest(0, v_milestone_xp + v_stamp_xp + v_extra_event_xp);

  -- Compute Explorer level deterministically from active backend config
  v_level := 1;
  if v_has_cfg and jsonb_typeof(v_cfg.levels) = 'array' and jsonb_array_length(v_cfg.levels) > 0 then
    for v_lvl in
      select value
      from jsonb_array_elements(v_cfg.levels) as value
      order by coalesce((value->>'min_xp')::integer, 0) asc
    loop
      if v_total_xp >= coalesce((v_lvl->>'min_xp')::integer, 0) then
        v_level := greatest(v_level, coalesce((v_lvl->>'level')::integer, 1));
      end if;
    end loop;
  else
    v_level := case
      when v_total_xp >= 700 then 6
      when v_total_xp >= 450 then 5
      when v_total_xp >= 280 then 4
      when v_total_xp >= 150 then 3
      when v_total_xp >= 60 then 2
      else 1
    end;
  end if;

  update public.consumer_profiles
  set
    explorer_xp = v_total_xp,
    explorer_level = v_level,
    last_synced_at = v_now
  where id = p_consumer_id;

  return jsonb_build_object(
    'config_version', v_cfg_version,
    'explorer_xp', v_total_xp,
    'explorer_level', v_level,
    'unlocked_milestones', to_jsonb(v_unlocked),
    'completed_missions', to_jsonb(v_completed_missions),
    'metrics', jsonb_build_object(
      'unique_outlets', v_unique_outlets,
      'unique_items', v_unique_items,
      'explored_towns', v_explored_towns,
      'total_favourites', v_total_favourites,
      'verified_fav_products', v_verified_fav_products,
      'unique_categories', v_unique_categories
    )
  );
end;
$$;

revoke all on function public.hitown_recompute_consumer_progression(uuid, text[]) from public, anon, authenticated;
grant execute on function public.hitown_recompute_consumer_progression(uuid, text[]) to service_role;

-- 4. Upgrade `hitown_apply_consumer_sync_batch` (backward-compatible 6th optional parameter)
--    - Preserves authoritative `category_id` on verified exploration & favourite events.
--    - Clears derived mission completions/progress cleanly on `clear_personalization`
--      regardless of client clock skew.
--    - Evaluates eligible discovery missions atomically inside the same transaction.
drop function if exists public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb);

create or replace function public.hitown_apply_consumer_sync_batch(
  p_consumer_id uuid,
  p_is_anonymous boolean default false,
  p_email text default null,
  p_operations jsonb default '[]'::jsonb,
  p_verified_events jsonb default '[]'::jsonb,
  p_eligible_mission_keys text[] default null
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
  v_ve_category text;
  v_ve_ts timestamptz;
  v_active_cfg public.gamification_configs%rowtype;
  v_cfg_version text := 'v1';
  v_xp_outlet_visit integer := 0;
  v_xp_item_view integer := 0;
  v_xp_favourite integer := 0;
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
          v_payload->>'town_id',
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
          coalesce(nullif(v_payload->>'merchant_id', ''), v_payload->>'outlet_id'),
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'label_hint', ''),
          v_op_ts,
          null,
          v_op_ts
        )
        on conflict (consumer_id, outlet_id, item_id) do update
        set
          merchant_id = excluded.merchant_id,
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
          v_payload->>'town_id',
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
          coalesce(nullif(v_payload->>'merchant_id', ''), v_payload->>'outlet_id'),
          v_payload->>'outlet_id',
          v_payload->>'town_id',
          nullif(v_payload->>'category_id', ''),
          v_op_ts
        )
        on conflict (consumer_id, outlet_id, item_id) do update
        set
          merchant_id = excluded.merchant_id,
          town_id = excluded.town_id,
          category_id = coalesce(excluded.category_id, public.consumer_recent_products.category_id),
          viewed_at = greatest(public.consumer_recent_products.viewed_at, excluded.viewed_at);
      end if;

    elsif v_op_type = 'clear_history' then
      v_profile.history_cleared_at := greatest(
        coalesce(v_profile.history_cleared_at, '-infinity'::timestamptz),
        v_op_ts
      );
      update public.consumer_profiles
      set history_cleared_at = v_profile.history_cleared_at, last_synced_at = v_now
      where id = p_consumer_id;

      delete from public.consumer_recent_outlets
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;
      delete from public.consumer_recent_products
      where consumer_id = p_consumer_id and viewed_at <= v_op_ts;

    elsif v_op_type = 'clear_personalization' then
      v_profile.personalization_cleared_at := greatest(
        coalesce(v_profile.personalization_cleared_at, '-infinity'::timestamptz),
        v_op_ts
      );
      v_profile.history_cleared_at := greatest(
        coalesce(v_profile.history_cleared_at, '-infinity'::timestamptz),
        v_op_ts
      );
      update public.consumer_profiles
      set
        personalization_cleared_at = v_profile.personalization_cleared_at,
        history_cleared_at = v_profile.history_cleared_at,
        last_synced_at = v_now
      where id = p_consumer_id;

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

      -- Derived server-timestamped achievements, missions, and reward ledger rows are
      -- cleared unconditionally (immune to client clock skew) and recomputed strictly
      -- from any surviving post-reset activity (> v_op_ts).
      delete from public.consumer_achievements
      where consumer_id = p_consumer_id;
      delete from public.consumer_engagement_progress
      where consumer_id = p_consumer_id;
      delete from public.consumer_progression_events
      where consumer_id = p_consumer_id
        and (
          created_at <= v_op_ts
          or event_kind in ('milestone_unlock', 'mission_completion', 'mission_progress')
        );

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

  -- Load active gamification XP rules once per batch (defaults to 0 per raw event in v1)
  select * into v_active_cfg
  from public.gamification_configs
  where is_active = true
  order by updated_at desc
  limit 1;
  if found then
    v_cfg_version := v_active_cfg.version;
    v_xp_outlet_visit := greatest(0, coalesce((v_active_cfg.xp_rules->>'verified_outlet_visit_xp')::integer, 0));
    v_xp_item_view := greatest(0, coalesce((v_active_cfg.xp_rules->>'verified_item_view_xp')::integer, 0));
    v_xp_favourite := greatest(0, coalesce((v_active_cfg.xp_rules->>'verified_favourite_xp')::integer, 0));
  end if;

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
    v_ve_category := nullif(trim(coalesce(v_ve->>'category_id', '')), '');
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
        category_id, config_version, xp_delta, source_operation_id, created_at
      )
      values (
        p_consumer_id,
        'outlet_visit:' || v_ve_town || ':' || v_ve_outlet,
        'verified_outlet_visit',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        v_ve_category,
        v_cfg_version,
        v_xp_outlet_visit,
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
        category_id, config_version, xp_delta, source_operation_id, created_at
      )
      values (
        p_consumer_id,
        'item_view:' || v_ve_town || ':' || v_ve_outlet || ':' || v_ve_item,
        'verified_item_view',
        v_ve_town,
        v_ve_merchant,
        v_ve_outlet,
        v_ve_item,
        v_ve_category,
        v_cfg_version,
        v_xp_item_view,
        v_ve_op_id,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;

    elsif v_ve_kind = 'verified_favourite' and v_ve_outlet is not null then
      insert into public.consumer_progression_events (
        consumer_id, event_key, event_kind, town_id, merchant_id, outlet_id, item_id,
        category_id, config_version, xp_delta, source_operation_id, created_at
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
        v_ve_category,
        v_cfg_version,
        v_xp_favourite,
        v_ve_op_id,
        v_ve_ts
      )
      on conflict (consumer_id, event_key) do nothing;
    end if;
  end loop;

  -- Recompute authoritative XP, level, achievements & eligible missions inside the same transaction
  v_prog := public.hitown_recompute_consumer_progression(p_consumer_id, p_eligible_mission_keys);

  return jsonb_build_object(
    'outcome', 'applied',
    'config_version', v_prog->'config_version',
    'applied_op_ids', to_jsonb(v_applied_ids),
    'duplicate_op_ids', to_jsonb(v_duplicate_ids),
    'stale_op_ids', to_jsonb(v_stale_ids),
    'cart_revision', v_profile.cart_revision,
    'explorer_xp', v_prog->'explorer_xp',
    'explorer_level', v_prog->'explorer_level',
    'unlocked_milestones', v_prog->'unlocked_milestones',
    'completed_missions', v_prog->'completed_missions'
  );
end;
$$;

revoke all on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.hitown_apply_consumer_sync_batch(uuid, boolean, text, jsonb, jsonb, text[]) to service_role;
