import { normalizeTownId } from "@/lib/pricing";
import type { Locale } from "@/types/hitown";

// ============================================================================
// Hi!Town HT-M11 Configurable Gamification Engine & Discovery Missions
// Strictly non-financial (XP has zero monetary value; no coins, cash, wallets,
// paid challenges, or Niaga AI loyalty duplication).
// ============================================================================

export interface LocalizedText {
  en: string;
  bm: string;
  zh: string;
}

export type GamificationMetric =
  | "unique_outlets"
  | "unique_items"
  | "explored_towns"
  | "total_favourites"
  | "verified_fav_products"
  | "verified_fav_merchants"
  | "unique_categories";

export type MissionCadence = "evergreen" | "daily" | "weekly" | "seasonal" | "event";

export interface GamificationXpRules {
  town_stamp_xp: number;
  town_stamp_xp_cap: number;
  verified_outlet_visit_xp: number;
  verified_item_view_xp: number;
  verified_favourite_xp: number;
}

export interface ExplorerLevelConfig {
  level: number;
  min_xp: number;
  badge_color: string;
  title: LocalizedText;
}

export interface AchievementConfig {
  id: string;
  is_active: boolean;
  metric: GamificationMetric;
  target: number;
  xp_reward: number;
  sort_order: number;
  icon_key: string;
  title: LocalizedText;
  description: LocalizedText;
}

export interface MissionEligibilityRules {
  min_outlets: number;
  min_products: number;
  min_categories: number;
  min_active_towns: number;
  min_savable_entities: number;
  allowed_town_ids: string[];
  excluded_town_ids: string[];
}

export interface MissionConfig {
  id: string;
  is_active: boolean;
  cadence: MissionCadence;
  track_type: "mission";
  metric: GamificationMetric;
  target: number;
  xp_reward: number;
  sort_order: number;
  action_route: string;
  icon_key: string;
  eligibility: MissionEligibilityRules;
  title: LocalizedText;
  description: LocalizedText;
}

// ============================================================================
// Future Extensibility Interfaces (Collectibles, Seasonal, Daily/Weekly,
// Mini-Games & Future Game Management Console — no separate engines!)
// ============================================================================

export interface CollectibleDefinition {
  id: string;
  rarity: "common" | "uncommon" | "rare" | "featured";
  town_id: string | null;
  icon_key: string;
  is_active: boolean;
  title: LocalizedText;
  description: LocalizedText;
}

export interface SeasonalChallengeDefinition {
  id: string;
  season_key: string;
  starts_at: string | null;
  ends_at: string | null;
  mission_ids: string[];
  is_active: boolean;
  title: LocalizedText;
  description: LocalizedText;
}

export interface MiniGameDefinition {
  id: string;
  cadence: Exclude<MissionCadence, "evergreen">;
  max_xp_per_period: number;
  is_active: boolean;
  title: LocalizedText;
  description: LocalizedText;
}

export interface GamificationConsoleMetadata {
  managed_by: string;
  monetary_value: false;
  notes?: string;
  updated_by?: string;
}

export interface GamificationExtensibilityConfig {
  collectibles: CollectibleDefinition[];
  seasonal_challenges: SeasonalChallengeDefinition[];
  daily_missions_enabled: boolean;
  weekly_missions_enabled: boolean;
  minigames: MiniGameDefinition[];
  console_metadata: GamificationConsoleMetadata;
}

export interface GamificationConfig {
  version: string;
  is_active: boolean;
  name: LocalizedText;
  description: LocalizedText;
  xp_rules: GamificationXpRules;
  levels: ExplorerLevelConfig[];
  achievements: AchievementConfig[];
  missions: MissionConfig[];
  extensibility: GamificationExtensibilityConfig;
}

// ============================================================================
// Authoritative Runtime Snapshots (returned strictly by server for logged-in users)
// ============================================================================

export interface MarketplaceInventorySummary {
  townId: string;
  townOutletCount: number;
  townProductCount: number;
  townCategoryCount: number;
  activeTownCount: number;
}

export interface ExplorerLevelProgress {
  current_level: number;
  current_title: LocalizedText;
  badge_color: string;
  current_xp: number;
  current_level_floor_xp: number;
  next_level: number | null;
  next_level_title: LocalizedText | null;
  next_level_min_xp: number | null;
  xp_to_next_level: number;
  progress_pct: number;
  is_max_level: boolean;
}

export interface GamificationAchievementState {
  id: string;
  title: LocalizedText;
  description: LocalizedText;
  icon_key: string;
  metric: GamificationMetric;
  target: number;
  progress_value: number;
  xp_reward: number;
  xp_awarded: number;
  unlocked: boolean;
  unlocked_at: string | null;
  config_version: string;
}

export interface GamificationMissionState {
  id: string;
  cadence: MissionCadence;
  title: LocalizedText;
  description: LocalizedText;
  icon_key: string;
  action_route: string;
  metric: GamificationMetric;
  progress_value: number;
  target_value: number;
  progress_pct: number;
  xp_reward: number;
  xp_awarded: number;
  completed: boolean;
  completed_at: string | null;
  config_version: string;
}

export interface GamificationMetrics {
  unique_outlets: number;
  unique_items: number;
  explored_towns: number;
  total_favourites: number;
  verified_fav_products: number;
  verified_fav_merchants: number;
  unique_categories: number;
}

export interface RecentXpEvent {
  event_kind: string;
  xp_delta: number;
  created_at: string;
  config_version: string | null;
  metadata: Record<string, unknown>;
}

export interface AuthoritativeGamificationSnapshot {
  config_version: string;
  config_name: LocalizedText;
  progression: ExplorerLevelProgress;
  achievements: {
    earned: GamificationAchievementState[];
    upcoming: GamificationAchievementState[];
  };
  missions: GamificationMissionState[];
  recent_xp_events: RecentXpEvent[];
  metrics: GamificationMetrics;
  inventory_town_id: string;
}

// ============================================================================
// Default Built-In v1 Configuration (matches SQL migration 202612040001 seed)
// ============================================================================

export const DEFAULT_GAMIFICATION_CONFIG_V1: GamificationConfig = {
  version: "v1",
  is_active: true,
  name: {
    en: "Hi!Town Discovery Season 1",
    bm: "Musim Penemuan Hi!Town 1",
    zh: "Hi!Town 探索第一季",
  },
  description: {
    en: "Non-financial local discovery XP, achievements, Town Passport stamps, and real-catalog missions.",
    bm: "XP penemuan tempatan bukan kewangan, pencapaian, cop Pasport Bandar dan misi katalog sebenar.",
    zh: "非金融本地探索经验值、成就徽章、小镇护照印章与真实商家目录任务。",
  },
  xp_rules: {
    town_stamp_xp: 15,
    town_stamp_xp_cap: 200,
    verified_outlet_visit_xp: 0,
    verified_item_view_xp: 0,
    verified_favourite_xp: 0,
  },
  levels: [
    {
      level: 1,
      min_xp: 0,
      badge_color: "#003D2B",
      title: { en: "Local Newcomer", bm: "Pendatang Baru", zh: "镇上新手" },
    },
    {
      level: 2,
      min_xp: 60,
      badge_color: "#15803D",
      title: { en: "Town Curious", bm: "Penjelajah Ingin Tahu", zh: "好奇探索家" },
    },
    {
      level: 3,
      min_xp: 150,
      badge_color: "#FF6500",
      title: { en: "Street Explorer", bm: "Peneroka Lorong", zh: "街头寻味客" },
    },
    {
      level: 4,
      min_xp: 280,
      badge_color: "#EA580C",
      title: { en: "Town Regular", bm: "Pelanggan Setia Bandar", zh: "小镇熟客" },
    },
    {
      level: 5,
      min_xp: 450,
      badge_color: "#D97706",
      title: { en: "District Guide", bm: "Pemandu Daerah", zh: "社区向导" },
    },
    {
      level: 6,
      min_xp: 700,
      badge_color: "#FFC400",
      title: { en: "Malaysia Trailblazer", bm: "Perintis Malaysia", zh: "马来西亚达人" },
    },
  ],
  achievements: [
    {
      id: "first_spot",
      is_active: true,
      metric: "unique_outlets",
      target: 1,
      xp_reward: 25,
      sort_order: 1,
      icon_key: "store",
      title: { en: "First Local Spot", bm: "Kedai Tempatan Pertama", zh: "探索第一家好店" },
      description: {
        en: "Browse your first published local shop page online.",
        bm: "Lihat halaman kedai tempatan pertama anda dalam talian.",
        zh: "在线浏览你的第一家本地已发布商家。",
      },
    },
    {
      id: "curious_taster",
      is_active: true,
      metric: "unique_items",
      target: 3,
      xp_reward: 35,
      sort_order: 2,
      icon_key: "sparkles",
      title: { en: "Curious Browser", bm: "Peninjau Ingin Tahu", zh: "好奇逛街王" },
      description: {
        en: "Explore 3 different published products online.",
        bm: "Terokai 3 produk berbeza yang diterbitkan dalam talian.",
        zh: "在线查看 3 款不同的本地商品。",
      },
    },
    {
      id: "favourite_curator",
      is_active: true,
      metric: "total_favourites",
      target: 3,
      xp_reward: 50,
      sort_order: 3,
      icon_key: "heart",
      title: { en: "Favourite Curator", bm: "Pengumpul Kegemaran", zh: "收藏达人" },
      description: {
        en: "Save 3 published local shops or items to your favourites.",
        bm: "Simpan 3 kedai atau produk tempatan ke senarai kegemaran.",
        zh: "收藏 3 家本地商家或商品。",
      },
    },
    {
      id: "local_regular",
      is_active: true,
      metric: "unique_outlets",
      target: 3,
      xp_reward: 60,
      sort_order: 4,
      icon_key: "map_pin",
      title: { en: "Local Regular", bm: "Pelanggan Tetap", zh: "小镇熟客" },
      description: {
        en: "Browse 3 different published local shops online.",
        bm: "Lihat 3 kedai tempatan berbeza dalam talian.",
        zh: "在线浏览 3 家不同的本地商家。",
      },
    },
    {
      id: "town_hopper",
      is_active: true,
      metric: "explored_towns",
      target: 2,
      xp_reward: 80,
      sort_order: 5,
      icon_key: "compass",
      title: { en: "Town Hopper", bm: "Peneroka Bandar", zh: "跨镇探险家" },
      description: {
        en: "Collect Town Passport stamps across 2 active Malaysian towns.",
        bm: "Kumpul cop Pasport Bandar di 2 bandar aktif Malaysia.",
        zh: "在 2 个已开放的马来西亚城镇收集小镇护照印章。",
      },
    },
    {
      id: "neighborhood_pro",
      is_active: true,
      metric: "unique_outlets",
      target: 5,
      xp_reward: 100,
      sort_order: 6,
      icon_key: "award",
      title: { en: "Neighborhood Pro", bm: "Pakar Kejiranan", zh: "社区百事通" },
      description: {
        en: "Browse 5 different published local shops online.",
        bm: "Lihat 5 kedai tempatan berbeza dalam talian.",
        zh: "在线浏览 5 家不同的本地商家。",
      },
    },
  ],
  missions: [
    {
      id: "discover_first_shop",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "unique_outlets",
      target: 1,
      xp_reward: 20,
      sort_order: 1,
      action_route: "/explore?view=shops",
      icon_key: "store",
      eligibility: {
        min_outlets: 1,
        min_products: 0,
        min_categories: 0,
        min_active_towns: 1,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Discover Your First Local Shop",
        bm: "Temui Kedai Tempatan Pertama",
        zh: "发现你的第一家本地小店",
      },
      description: {
        en: "Open any published local shop page online to start your discovery trail.",
        bm: "Buka mana-mana halaman kedai tempatan dalam talian untuk mula meneroka.",
        zh: "在线打开任意一家已发布本地商家主页，开启探索之旅。",
      },
    },
    {
      id: "explore_three_products",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "unique_items",
      target: 3,
      xp_reward: 25,
      sort_order: 2,
      action_route: "/explore?view=products",
      icon_key: "sparkles",
      eligibility: {
        min_outlets: 1,
        min_products: 3,
        min_categories: 0,
        min_active_towns: 1,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Explore 3 Local Products",
        bm: "Terokai 3 Produk Tempatan",
        zh: "探索 3 款本地好物",
      },
      description: {
        en: "View details of 3 different published products while browsing online.",
        bm: "Lihat butiran 3 produk berbeza yang diterbitkan semasa melayari.",
        zh: "在线查看 3 款不同已发布商品的详情。",
      },
    },
    {
      id: "save_two_products",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "verified_fav_products",
      target: 2,
      xp_reward: 20,
      sort_order: 3,
      action_route: "/explore?view=products",
      icon_key: "heart",
      eligibility: {
        min_outlets: 1,
        min_products: 2,
        min_categories: 0,
        min_active_towns: 1,
        min_savable_entities: 2,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Save 2 Favourite Products",
        bm: "Simpan 2 Produk Kegemaran",
        zh: "收藏 2 款心仪商品",
      },
      description: {
        en: "Bookmark 2 published products to your favourites for quick access later.",
        bm: "Simpan 2 produk ke kegemaran anda untuk capaian pantas nanti.",
        zh: "将 2 款已发布商品加入收藏夹，方便日后查看。",
      },
    },
    {
      id: "collect_first_passport_stamp",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "explored_towns",
      target: 1,
      xp_reward: 15,
      sort_order: 4,
      action_route: "/explore",
      icon_key: "compass",
      eligibility: {
        min_outlets: 1,
        min_products: 0,
        min_categories: 0,
        min_active_towns: 1,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Collect a Town Passport Stamp",
        bm: "Kumpul Cop Pasport Bandar",
        zh: "收集首枚小镇护照印章",
      },
      description: {
        en: "Browse live listings in an active Malaysian town to earn your first stamp.",
        bm: "Layari senarai aktif di sebuah bandar Malaysia untuk cop pertama anda.",
        zh: "浏览已开放城镇的在线商家，点亮你的第一枚小镇印章。",
      },
    },
    {
      id: "discover_two_categories",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "unique_categories",
      target: 2,
      xp_reward: 30,
      sort_order: 5,
      action_route: "/explore",
      icon_key: "grid",
      eligibility: {
        min_outlets: 2,
        min_products: 0,
        min_categories: 2,
        min_active_towns: 1,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Discover a New Business Category",
        bm: "Terokai Kategori Perniagaan Baharu",
        zh: "探索新的商家分类",
      },
      description: {
        en: "Browse published shops or products across 2 distinct marketplace categories.",
        bm: "Layari kedai atau produk merentasi 2 kategori pasaran yang berbeza.",
        zh: "在线浏览来自 2 个不同分类的已发布商家或商品。",
      },
    },
    {
      id: "explore_three_shops",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "unique_outlets",
      target: 3,
      xp_reward: 35,
      sort_order: 6,
      action_route: "/explore?view=shops",
      icon_key: "map_pin",
      eligibility: {
        min_outlets: 3,
        min_products: 0,
        min_categories: 0,
        min_active_towns: 1,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Neighborhood Shop Tour",
        bm: "Jelajah Kedai Kejiranan",
        zh: "邻里好店巡礼",
      },
      description: {
        en: "Browse 3 different published local shop pages in your town.",
        bm: "Layari 3 halaman kedai tempatan berbeza di bandar anda.",
        zh: "在线浏览你所在城镇的 3 家不同已发布本地商家。",
      },
    },
    {
      id: "explore_second_town",
      is_active: true,
      cadence: "evergreen",
      track_type: "mission",
      metric: "explored_towns",
      target: 2,
      xp_reward: 45,
      sort_order: 7,
      action_route: "/explore",
      icon_key: "globe",
      eligibility: {
        min_outlets: 1,
        min_products: 0,
        min_categories: 0,
        min_active_towns: 2,
        min_savable_entities: 0,
        allowed_town_ids: [],
        excluded_town_ids: [],
      },
      title: {
        en: "Explore Another Active Town",
        bm: "Terokai Bandar Aktif Lain",
        zh: "探索另一座已开放城镇",
      },
      description: {
        en: "Switch towns and browse live listings in a second active Malaysian town.",
        bm: "Tukar bandar dan layari senarai aktif di bandar Malaysia kedua.",
        zh: "切换城镇并在线浏览第二座已开放城镇的商家。",
      },
    },
  ],
  extensibility: {
    collectibles: [],
    seasonal_challenges: [],
    daily_missions_enabled: false,
    weekly_missions_enabled: false,
    minigames: [],
    console_metadata: {
      managed_by: "backend_sql",
      monetary_value: false,
    },
  },
};

// ============================================================================
// Pure Deterministic Normalizer & Calculators
// ============================================================================

const VALID_METRICS = new Set<GamificationMetric>([
  "unique_outlets",
  "unique_items",
  "explored_towns",
  "total_favourites",
  "verified_fav_products",
  "verified_fav_merchants",
  "unique_categories",
]);

const VALID_CADENCES = new Set<MissionCadence>([
  "evergreen",
  "daily",
  "weekly",
  "seasonal",
  "event",
]);

function normalizeLocalizedText(raw: unknown, fallback: LocalizedText): LocalizedText {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const en = typeof obj.en === "string" && obj.en.trim() ? obj.en.trim() : fallback.en;
  const bm = typeof obj.bm === "string" && obj.bm.trim() ? obj.bm.trim() : en;
  const zh = typeof obj.zh === "string" && obj.zh.trim() ? obj.zh.trim() : en;
  return { en, bm, zh };
}

export function pickGamificationText(text: LocalizedText, locale: Locale): string {
  return text[locale] || text.en;
}

export function normalizeGamificationConfig(raw: unknown): GamificationConfig {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_GAMIFICATION_CONFIG_V1;
  }
  const row = raw as Record<string, unknown>;
  const version =
    typeof row.version === "string" && row.version.trim()
      ? row.version.trim().slice(0, 40)
      : DEFAULT_GAMIFICATION_CONFIG_V1.version;

  const xpRaw = (row.xp_rules && typeof row.xp_rules === "object"
    ? row.xp_rules
    : {}) as Record<string, unknown>;
  const xp_rules: GamificationXpRules = {
    town_stamp_xp: Math.max(
      0,
      Number.isFinite(Number(xpRaw.town_stamp_xp))
        ? Math.round(Number(xpRaw.town_stamp_xp))
        : DEFAULT_GAMIFICATION_CONFIG_V1.xp_rules.town_stamp_xp
    ),
    town_stamp_xp_cap: Math.max(
      0,
      Number.isFinite(Number(xpRaw.town_stamp_xp_cap))
        ? Math.round(Number(xpRaw.town_stamp_xp_cap))
        : DEFAULT_GAMIFICATION_CONFIG_V1.xp_rules.town_stamp_xp_cap
    ),
    verified_outlet_visit_xp: Math.max(0, Math.round(Number(xpRaw.verified_outlet_visit_xp || 0))),
    verified_item_view_xp: Math.max(0, Math.round(Number(xpRaw.verified_item_view_xp || 0))),
    verified_favourite_xp: Math.max(0, Math.round(Number(xpRaw.verified_favourite_xp || 0))),
  };

  const parsedLevels: ExplorerLevelConfig[] = Array.isArray(row.levels)
    ? row.levels
        .map((item, idx): ExplorerLevelConfig | null => {
          if (!item || typeof item !== "object") return null;
          const o = item as Record<string, unknown>;
          const level = Math.max(1, Math.round(Number(o.level ?? idx + 1)));
          const min_xp = Math.max(0, Math.round(Number(o.min_xp ?? 0)));
          const fallback =
            DEFAULT_GAMIFICATION_CONFIG_V1.levels[idx] ||
            DEFAULT_GAMIFICATION_CONFIG_V1.levels[0];
          return {
            level,
            min_xp,
            badge_color:
              typeof o.badge_color === "string" && o.badge_color.trim()
                ? o.badge_color.trim()
                : fallback.badge_color,
            title: normalizeLocalizedText(o.title, fallback.title),
          };
        })
        .filter((x): x is ExplorerLevelConfig => Boolean(x))
        .sort((a, b) => a.min_xp - b.min_xp || a.level - b.level)
    : [];

  const levels =
    parsedLevels.length > 0 ? parsedLevels : DEFAULT_GAMIFICATION_CONFIG_V1.levels;

  const parsedAchievements: AchievementConfig[] = Array.isArray(row.achievements)
    ? row.achievements
        .map((item, idx): AchievementConfig | null => {
          if (!item || typeof item !== "object") return null;
          const o = item as Record<string, unknown>;
          const id = typeof o.id === "string" ? o.id.trim() : "";
          const metric = String(o.metric || "") as GamificationMetric;
          if (!id || !VALID_METRICS.has(metric)) return null;
          const fallbackTitle: LocalizedText = { en: id, bm: id, zh: id };
          return {
            id,
            is_active: o.is_active !== false,
            metric,
            target: Math.max(1, Math.round(Number(o.target ?? 1))),
            xp_reward: Math.max(0, Math.round(Number(o.xp_reward ?? 0))),
            sort_order: Number.isFinite(Number(o.sort_order)) ? Number(o.sort_order) : idx + 1,
            icon_key: typeof o.icon_key === "string" && o.icon_key.trim() ? o.icon_key.trim() : "sparkles",
            title: normalizeLocalizedText(o.title, fallbackTitle),
            description: normalizeLocalizedText(o.description, fallbackTitle),
          };
        })
        .filter((x): x is AchievementConfig => Boolean(x))
        .sort((a, b) => a.sort_order - b.sort_order)
    : [];

  const parsedMissions: MissionConfig[] = Array.isArray(row.missions)
    ? row.missions
        .map((item, idx): MissionConfig | null => {
          if (!item || typeof item !== "object") return null;
          const o = item as Record<string, unknown>;
          const id = typeof o.id === "string" ? o.id.trim() : "";
          const metric = String(o.metric || "") as GamificationMetric;
          if (!id || !VALID_METRICS.has(metric)) return null;
          const rawCadence = String(o.cadence || "evergreen") as MissionCadence;
          const cadence: MissionCadence = VALID_CADENCES.has(rawCadence)
            ? rawCadence
            : "evergreen";
          const eligRaw = (o.eligibility && typeof o.eligibility === "object"
            ? o.eligibility
            : {}) as Record<string, unknown>;
          const fallbackTitle: LocalizedText = { en: id, bm: id, zh: id };
          return {
            id,
            is_active: o.is_active !== false,
            cadence,
            track_type: "mission",
            metric,
            target: Math.max(1, Math.round(Number(o.target ?? 1))),
            xp_reward: Math.max(0, Math.round(Number(o.xp_reward ?? 0))),
            sort_order: Number.isFinite(Number(o.sort_order)) ? Number(o.sort_order) : idx + 1,
            action_route:
              typeof o.action_route === "string" && o.action_route.startsWith("/")
                ? o.action_route
                : "/explore",
            icon_key: typeof o.icon_key === "string" && o.icon_key.trim() ? o.icon_key.trim() : "compass",
            eligibility: {
              min_outlets: Math.max(0, Math.round(Number(eligRaw.min_outlets || 0))),
              min_products: Math.max(0, Math.round(Number(eligRaw.min_products || 0))),
              min_categories: Math.max(0, Math.round(Number(eligRaw.min_categories || 0))),
              min_active_towns: Math.max(0, Math.round(Number(eligRaw.min_active_towns || 0))),
              min_savable_entities: Math.max(
                0,
                Math.round(Number(eligRaw.min_savable_entities || 0))
              ),
              allowed_town_ids: Array.isArray(eligRaw.allowed_town_ids)
                ? eligRaw.allowed_town_ids
                    .map((t) => normalizeTownId(String(t || "")))
                    .filter(Boolean)
                : [],
              excluded_town_ids: Array.isArray(eligRaw.excluded_town_ids)
                ? eligRaw.excluded_town_ids
                    .map((t) => normalizeTownId(String(t || "")))
                    .filter(Boolean)
                : [],
            },
            title: normalizeLocalizedText(o.title, fallbackTitle),
            description: normalizeLocalizedText(o.description, fallbackTitle),
          };
        })
        .filter((x): x is MissionConfig => Boolean(x))
        .sort((a, b) => a.sort_order - b.sort_order)
    : [];

  const extRaw = (row.extensibility && typeof row.extensibility === "object"
    ? row.extensibility
    : {}) as Record<string, unknown>;

  return {
    version,
    is_active: row.is_active !== false,
    name: normalizeLocalizedText(row.name, DEFAULT_GAMIFICATION_CONFIG_V1.name),
    description: normalizeLocalizedText(row.description, DEFAULT_GAMIFICATION_CONFIG_V1.description),
    xp_rules,
    levels,
    achievements:
      parsedAchievements.length > 0
        ? parsedAchievements
        : DEFAULT_GAMIFICATION_CONFIG_V1.achievements,
    missions:
      parsedMissions.length > 0 ? parsedMissions : DEFAULT_GAMIFICATION_CONFIG_V1.missions,
    extensibility: {
      collectibles: Array.isArray(extRaw.collectibles)
        ? (extRaw.collectibles as CollectibleDefinition[])
        : [],
      seasonal_challenges: Array.isArray(extRaw.seasonal_challenges)
        ? (extRaw.seasonal_challenges as SeasonalChallengeDefinition[])
        : [],
      daily_missions_enabled: Boolean(extRaw.daily_missions_enabled),
      weekly_missions_enabled: Boolean(extRaw.weekly_missions_enabled),
      minigames: Array.isArray(extRaw.minigames)
        ? (extRaw.minigames as MiniGameDefinition[])
        : [],
      console_metadata: {
        managed_by:
          typeof (extRaw.console_metadata as Record<string, unknown> | undefined)?.managed_by ===
          "string"
            ? String((extRaw.console_metadata as Record<string, unknown>).managed_by)
            : "backend_sql",
        monetary_value: false,
      },
    },
  };
}

/**
 * Evaluates which active discovery missions are genuinely achievable given
 * actual published merchants, outlets, products, categories, and active towns.
 * Never assigns impossible missions when a town has insufficient inventory!
 */
export function computeEligibleMissions(
  config: GamificationConfig,
  inventory: MarketplaceInventorySummary
): MissionConfig[] {
  const normalizedTown = normalizeTownId(inventory.townId);
  const savableEntities = inventory.townOutletCount + inventory.townProductCount;

  return config.missions.filter((m) => {
    if (!m.is_active) return false;
    const e = m.eligibility;

    if (e.allowed_town_ids.length > 0 && !e.allowed_town_ids.includes(normalizedTown)) {
      return false;
    }
    if (e.excluded_town_ids.includes(normalizedTown)) {
      return false;
    }
    if (inventory.townOutletCount < e.min_outlets) return false;
    if (inventory.townProductCount < e.min_products) return false;
    if (inventory.townCategoryCount < e.min_categories) return false;
    if (inventory.activeTownCount < e.min_active_towns) return false;
    if (savableEntities < e.min_savable_entities) return false;

    // Additional sanity guard: never assign a target exceeding available town inventory
    // for town-scoped metrics (unless it is a multi-town metric checked against activeTownCount)
    if (m.metric === "unique_outlets" && inventory.townOutletCount < m.target && inventory.activeTownCount <= 1) {
      return false;
    }
    if (m.metric === "unique_items" && inventory.townProductCount < m.target && inventory.activeTownCount <= 1) {
      return false;
    }
    if (m.metric === "verified_fav_products" && inventory.townProductCount < m.target && inventory.activeTownCount <= 1) {
      return false;
    }
    if (m.metric === "unique_categories" && inventory.townCategoryCount < m.target && inventory.activeTownCount <= 1) {
      return false;
    }
    if (m.metric === "explored_towns" && inventory.activeTownCount < m.target) {
      return false;
    }

    return true;
  });
}

export function computeExplorerLevelProgress(
  xp: number,
  levels: ExplorerLevelConfig[]
): ExplorerLevelProgress {
  const safeXp = Math.max(0, Math.round(xp));
  const sorted =
    levels.length > 0
      ? [...levels].sort((a, b) => a.min_xp - b.min_xp || a.level - b.level)
      : DEFAULT_GAMIFICATION_CONFIG_V1.levels;

  let currentIdx = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (safeXp >= sorted[i].min_xp) {
      currentIdx = i;
    }
  }

  const current = sorted[currentIdx] || sorted[0];
  const next = currentIdx + 1 < sorted.length ? sorted[currentIdx + 1] : null;
  const floorXp = current.min_xp;
  const xpToNext = next ? Math.max(0, next.min_xp - safeXp) : 0;
  const progressPct = next
    ? Math.min(100, Math.max(0, Math.round(((safeXp - floorXp) / Math.max(1, next.min_xp - floorXp)) * 100)))
    : 100;

  return {
    current_level: current.level,
    current_title: current.title,
    badge_color: current.badge_color,
    current_xp: safeXp,
    current_level_floor_xp: floorXp,
    next_level: next ? next.level : null,
    next_level_title: next ? next.title : null,
    next_level_min_xp: next ? next.min_xp : null,
    xp_to_next_level: xpToNext,
    progress_pct: progressPct,
    is_max_level: next === null,
  };
}

export function readMetricValue(
  metrics: GamificationMetrics,
  metric: GamificationMetric
): number {
  switch (metric) {
    case "unique_outlets":
      return metrics.unique_outlets;
    case "unique_items":
      return metrics.unique_items;
    case "explored_towns":
      return metrics.explored_towns;
    case "total_favourites":
      return metrics.total_favourites;
    case "verified_fav_products":
      return metrics.verified_fav_products;
    case "verified_fav_merchants":
      return metrics.verified_fav_merchants;
    case "unique_categories":
      return metrics.unique_categories;
    default:
      return 0;
  }
}

export function buildAuthoritativeGamificationSnapshot(params: {
  config: GamificationConfig;
  inventory: MarketplaceInventorySummary;
  explorerXp: number;
  metrics: GamificationMetrics;
  earnedAchievements: Array<{
    milestone_id: string;
    xp_awarded: number;
    unlocked_at: string;
    config_version?: string | null;
  }>;
  persistedMissions: Array<{
    track_key: string;
    progress_value: number;
    target_value: number;
    completed_at: string | null;
    xp_awarded?: number | null;
    config_version?: string | null;
    cadence?: string | null;
  }>;
  recentXpEvents?: RecentXpEvent[];
}): AuthoritativeGamificationSnapshot {
  const { config, inventory, explorerXp, metrics, earnedAchievements, persistedMissions } = params;
  const progression = computeExplorerLevelProgress(explorerXp, config.levels);

  const earnedById = new Map(earnedAchievements.map((a) => [a.milestone_id, a]));
  const configAchievementIds = new Set(config.achievements.map((a) => a.id));

  const earnedList: GamificationAchievementState[] = [];
  const upcomingList: GamificationAchievementState[] = [];

  for (const cfgAch of config.achievements) {
    const row = earnedById.get(cfgAch.id);
    if (row) {
      earnedList.push({
        id: cfgAch.id,
        title: cfgAch.title,
        description: cfgAch.description,
        icon_key: cfgAch.icon_key,
        metric: cfgAch.metric,
        target: cfgAch.target,
        progress_value: cfgAch.target,
        xp_reward: cfgAch.xp_reward,
        xp_awarded: Math.max(0, Number(row.xp_awarded || cfgAch.xp_reward)),
        unlocked: true,
        unlocked_at: row.unlocked_at,
        config_version: row.config_version || config.version,
      });
    } else if (cfgAch.is_active) {
      const val = readMetricValue(metrics, cfgAch.metric);
      upcomingList.push({
        id: cfgAch.id,
        title: cfgAch.title,
        description: cfgAch.description,
        icon_key: cfgAch.icon_key,
        metric: cfgAch.metric,
        target: cfgAch.target,
        progress_value: Math.min(cfgAch.target, Math.max(0, val)),
        xp_reward: cfgAch.xp_reward,
        xp_awarded: 0,
        unlocked: false,
        unlocked_at: null,
        config_version: config.version,
      });
    }
  }

  // Preserve any historically earned achievement from an older config version even if removed from newer config
  for (const row of earnedAchievements) {
    if (!configAchievementIds.has(row.milestone_id)) {
      const fallback = DEFAULT_GAMIFICATION_CONFIG_V1.achievements.find(
        (a) => a.id === row.milestone_id
      );
      earnedList.push({
        id: row.milestone_id,
        title: fallback?.title || { en: row.milestone_id, bm: row.milestone_id, zh: row.milestone_id },
        description: fallback?.description || { en: "", bm: "", zh: "" },
        icon_key: fallback?.icon_key || "award",
        metric: fallback?.metric || "unique_outlets",
        target: fallback?.target || 1,
        progress_value: fallback?.target || 1,
        xp_reward: Number(row.xp_awarded || 0),
        xp_awarded: Number(row.xp_awarded || 0),
        unlocked: true,
        unlocked_at: row.unlocked_at,
        config_version: row.config_version || "v1",
      });
    }
  }

  const eligibleMissions = computeEligibleMissions(config, inventory);
  const eligibleIds = new Set(eligibleMissions.map((m) => m.id));
  const persistedByKey = new Map(persistedMissions.map((m) => [m.track_key, m]));
  const missionConfigById = new Map(config.missions.map((m) => [m.id, m]));

  const missions: GamificationMissionState[] = [];

  for (const cfgMission of eligibleMissions) {
    const persisted = persistedByKey.get(cfgMission.id);
    const completed = Boolean(persisted?.completed_at);
    const targetVal = completed
      ? Math.max(1, Number(persisted?.target_value || cfgMission.target))
      : cfgMission.target;
    const rawProgress = persisted
      ? Math.max(0, Number(persisted.progress_value || 0))
      : readMetricValue(metrics, cfgMission.metric);
    const progressVal = completed ? targetVal : Math.min(targetVal, rawProgress);
    const pct = Math.min(100, Math.round((progressVal / Math.max(1, targetVal)) * 100));

    missions.push({
      id: cfgMission.id,
      cadence: cfgMission.cadence,
      title: cfgMission.title,
      description: cfgMission.description,
      icon_key: cfgMission.icon_key,
      action_route: cfgMission.action_route,
      metric: cfgMission.metric,
      progress_value: progressVal,
      target_value: targetVal,
      progress_pct: pct,
      xp_reward: cfgMission.xp_reward,
      xp_awarded: completed ? Math.max(0, Number(persisted?.xp_awarded ?? cfgMission.xp_reward)) : 0,
      completed,
      completed_at: persisted?.completed_at || null,
      config_version: persisted?.config_version || config.version,
    });
  }

  // Preserve previously completed missions even if currently ineligible in a switched town or retired in a newer config
  for (const row of persistedMissions) {
    if (!row.completed_at || eligibleIds.has(row.track_key)) continue;
    const cfgMission =
      missionConfigById.get(row.track_key) ||
      DEFAULT_GAMIFICATION_CONFIG_V1.missions.find((m) => m.id === row.track_key);
    const targetVal = Math.max(1, Number(row.target_value || cfgMission?.target || 1));
    missions.push({
      id: row.track_key,
      cadence: cfgMission?.cadence || "evergreen",
      title: cfgMission?.title || { en: row.track_key, bm: row.track_key, zh: row.track_key },
      description: cfgMission?.description || { en: "", bm: "", zh: "" },
      icon_key: cfgMission?.icon_key || "compass",
      action_route: cfgMission?.action_route || "/explore",
      metric: cfgMission?.metric || "unique_outlets",
      progress_value: targetVal,
      target_value: targetVal,
      progress_pct: 100,
      xp_reward: Number(row.xp_awarded ?? cfgMission?.xp_reward ?? 0),
      xp_awarded: Number(row.xp_awarded ?? cfgMission?.xp_reward ?? 0),
      completed: true,
      completed_at: row.completed_at,
      config_version: row.config_version || "v1",
    });
  }

  return {
    config_version: config.version,
    config_name: config.name,
    progression,
    achievements: {
      earned: earnedList,
      upcoming: upcomingList,
    },
    missions,
    recent_xp_events: (params.recentXpEvents || []).slice(0, 8),
    metrics,
    inventory_town_id: normalizeTownId(inventory.townId),
  };
}
