import type { Category } from "@/types/hitown";

/**
 * Authoritative nationwide 10-category Hi!Town marketplace business taxonomy.
 *
 * Preserves existing v1.0/v1.1 category IDs (`coffee-tea`, `local-eats`, `bakery`,
 * `groceries`, `lifestyle`) for zero-downtime compatibility with existing merchants,
 * Supabase FKs, and bookmarked links, while adding the full nationwide categories.
 *
 * In live mode, Niaga AI's `GET /v1/hitown/marketplace-config` is authoritative and
 * can dynamically add, rename, reorder, or deactivate categories without a frontend redeploy.
 */
export const DEFAULT_MARKETPLACE_CATEGORIES: Category[] = [
  {
    id: "coffee-tea",
    name: { en: "Coffee & Tea", bm: "Kopi & Teh", zh: "咖啡茶饮" },
    icon_key: "coffee",
    accent_color: "#FF6500",
    sort_order: 1,
    is_active: true,
  },
  {
    id: "local-eats",
    name: {
      en: "Restaurants & Local Eats",
      bm: "Restoran & Makanan Lokal",
      zh: "餐厅与本地美食",
    },
    icon_key: "utensils",
    accent_color: "#003D2B",
    sort_order: 2,
    is_active: true,
  },
  {
    id: "bakery",
    name: {
      en: "Bakery & Desserts",
      bm: "Bakeri & Pencuci Mulut",
      zh: "烘焙与甜品",
    },
    icon_key: "croissant",
    accent_color: "#D97706",
    sort_order: 3,
    is_active: true,
  },
  {
    id: "groceries",
    name: {
      en: "Groceries & Fresh Produce",
      bm: "Barangan Runcit & Segar",
      zh: "生鲜杂货",
    },
    icon_key: "apple",
    accent_color: "#15803D",
    sort_order: 4,
    is_active: true,
  },
  {
    id: "fashion-accessories",
    name: {
      en: "Fashion & Accessories",
      bm: "Fesyen & Aksesori",
      zh: "服饰与配件",
    },
    icon_key: "shirt",
    accent_color: "#DB2777",
    sort_order: 5,
    is_active: true,
  },
  {
    id: "beauty-wellness",
    name: {
      en: "Beauty & Wellness",
      bm: "Kecantikan & Kesihatan",
      zh: "美容与养生",
    },
    icon_key: "heart",
    accent_color: "#9333EA",
    sort_order: 6,
    is_active: true,
  },
  {
    id: "lifestyle",
    name: {
      en: "Home & Lifestyle",
      bm: "Rumah & Gaya Hidup",
      zh: "家居生活",
    },
    icon_key: "home",
    accent_color: "#B45309",
    sort_order: 7,
    is_active: true,
  },
  {
    id: "electronics",
    name: {
      en: "Electronics",
      bm: "Elektronik",
      zh: "数码电子",
    },
    icon_key: "smartphone",
    accent_color: "#2563EB",
    sort_order: 8,
    is_active: true,
  },
  {
    id: "local-services",
    name: {
      en: "Local Services",
      bm: "Perkhidmatan Tempatan",
      zh: "本地服务",
    },
    icon_key: "wrench",
    accent_color: "#0F766E",
    sort_order: 9,
    is_active: true,
  },
  {
    id: "other-businesses",
    name: {
      en: "Other Businesses",
      bm: "Perniagaan Lain",
      zh: "其他商户",
    },
    icon_key: "store",
    accent_color: "#475569",
    sort_order: 10,
    is_active: true,
  },
];

/**
 * Exact canonical slug alias mapping for Niaga AI <-> Hi!Town category identifiers
 * (handles underscore/hyphen variants or formal taxonomy slugs WITHOUT keyword guessing).
 */
const CANONICAL_CATEGORY_ALIASES: Record<string, string> = {
  "coffee-tea": "coffee-tea",
  coffee_tea: "coffee-tea",
  "restaurants-local-eats": "local-eats",
  restaurants_local_eats: "local-eats",
  "local-eats": "local-eats",
  local_eats: "local-eats",
  "bakery-desserts": "bakery",
  bakery_desserts: "bakery",
  bakery: "bakery",
  "groceries-fresh-produce": "groceries",
  groceries_fresh_produce: "groceries",
  groceries: "groceries",
  "fashion-accessories": "fashion-accessories",
  fashion_accessories: "fashion-accessories",
  "beauty-wellness": "beauty-wellness",
  beauty_wellness: "beauty-wellness",
  "home-lifestyle": "lifestyle",
  home_lifestyle: "lifestyle",
  lifestyle: "lifestyle",
  electronics: "electronics",
  "local-services": "local-services",
  local_services: "local-services",
  "other-businesses": "other-businesses",
  other_businesses: "other-businesses",
  other: "other-businesses",
};

export function normalizeCategorySlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface ResolveCategoryOptions {
  compatibilityCategoryIds?: Record<string, string> | null;
  allCategories?: Category[];
}

function findActiveCategoryMatch(
  candidate: string,
  activeById: Map<string, string>
): string | undefined {
  const cleaned = normalizeCategorySlug(candidate);
  if (!cleaned) return undefined;
  return (
    activeById.get(cleaned) ||
    activeById.get(cleaned.replace(/_/g, "-")) ||
    activeById.get(cleaned.replace(/-/g, "_"))
  );
}

function isExplicitlyDisabledCategory(
  candidate: string,
  allCategories?: Category[]
): boolean {
  if (!allCategories || allCategories.length === 0) return false;
  const cleaned = normalizeCategorySlug(candidate);
  if (!cleaned) return false;
  const hyphen = cleaned.replace(/_/g, "-");
  const underscore = cleaned.replace(/-/g, "_");
  return allCategories.some((cat) => {
    if (cat.is_active !== false) return false;
    const id = cat.id.toLowerCase();
    return id === cleaned || id === hyphen || id === underscore;
  });
}

/**
 * Authoritative marketplace business category resolver (NO keyword guessing).
 *
 * 1. Prefers explicit authoritative `compatibility.category_ids` mappings over legacy labels.
 * 2. Matches exact active category ID from Niaga AI's dynamic marketplace config (including
 *    any newly added dynamic categories like `pet_care`, `automotive`, etc.).
 * 3. Never reactivates a category explicitly marked inactive in `allCategories`.
 * 4. Matches exact hyphen/underscore canonical alias when a category uses either style.
 * 5. Falls back cleanly to `other_businesses` / `other-businesses` (never guesses based on
 *    business name or product menu sections).
 */
export const EVENTS_MARKETPLACE_CATEGORY_ID = "events_activities";

export function isEventsCategoryId(categoryId: string | null | undefined): boolean {
  if (!categoryId) return false;
  const cleaned = normalizeCategorySlug(categoryId);
  return cleaned === "events_activities" || cleaned === "events-activities";
}

/**
 * Preserves authoritative marketplace category ordering (`sort_order` ASC) while
 * ensuring `events_activities` always appears last when enabled.
 */
export function sortMarketplaceCategoriesWithEventsLast(categories: Category[]): Category[] {
  return [...categories].sort((a, b) => {
    const aIsEvents = isEventsCategoryId(a.id);
    const bIsEvents = isEventsCategoryId(b.id);
    if (aIsEvents && !bIsEvents) return 1;
    if (!aIsEvents && bIsEvents) return -1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.id.localeCompare(b.id);
  });
}

export function isEventsCategoryActive(categories: Category[] | null | undefined): boolean {
  if (!Array.isArray(categories)) return false;
  return categories.some((cat) => isEventsCategoryId(cat.id) && cat.is_active !== false);
}

export function resolveMarketplaceCategoryId(
  rawCategoryId: string | null | undefined,
  activeCategories: Category[] = DEFAULT_MARKETPLACE_CATEGORIES,
  options?: ResolveCategoryOptions
): string {
  // Merchant/product listings never belong to the separate `events_activities` category.
  const usable = activeCategories.filter(
    (c) => c.is_active !== false && !isEventsCategoryId(c.id)
  );
  const byId = new Map<string, string>();
  for (const cat of usable) {
    byId.set(cat.id.toLowerCase(), cat.id);
    byId.set(cat.id.toLowerCase().replace(/_/g, "-"), cat.id);
    byId.set(cat.id.toLowerCase().replace(/-/g, "_"), cat.id);
  }

  const fallbackId =
    byId.get("other_businesses") ||
    byId.get("other-businesses") ||
    usable[usable.length - 1]?.id ||
    "other-businesses";

  if (usable.length === 0) {
    return fallbackId;
  }

  if (rawCategoryId && rawCategoryId.trim()) {
    const cleaned = normalizeCategorySlug(rawCategoryId);

    // 1. Prefer explicit authoritative compatibility.category_ids mapping
    const compatMap = options?.compatibilityCategoryIds;
    if (compatMap && typeof compatMap === "object") {
      const mapped =
        compatMap[cleaned] ||
        compatMap[cleaned.replace(/_/g, "-")] ||
        compatMap[cleaned.replace(/-/g, "_")];
      if (mapped && typeof mapped === "string") {
        if (isExplicitlyDisabledCategory(mapped, options?.allCategories)) {
          return fallbackId;
        }
        const matchedMapped = findActiveCategoryMatch(mapped, byId);
        if (matchedMapped) return matchedMapped;
      }
    }

    // 2. Never reactivate explicitly disabled authoritative categories
    if (isExplicitlyDisabledCategory(cleaned, options?.allCategories)) {
      return fallbackId;
    }

    // 3. Direct active category match
    const direct = findActiveCategoryMatch(cleaned, byId);
    if (direct) return direct;

    // 4. Canonical legacy alias match (only if target is active)
    const aliased =
      CANONICAL_CATEGORY_ALIASES[cleaned] ||
      CANONICAL_CATEGORY_ALIASES[cleaned.replace(/-/g, "_")];
    if (aliased) {
      if (isExplicitlyDisabledCategory(aliased, options?.allCategories)) {
        return fallbackId;
      }
      const resolvedAlias = findActiveCategoryMatch(aliased, byId);
      if (resolvedAlias) return resolvedAlias;
    }
  }

  return fallbackId;
}

/**
 * Resolves a consumer category filter query (e.g. legacy `/explore?category=coffee-tea`
 * or authoritative `/explore?category=coffee_tea`) to the canonical active category ID.
 * Returns `null` if the category does not exist or is disabled (never coerces to "other").
 */
export function resolveCategoryFilterId(
  rawCategoryId: string | null | undefined,
  activeCategories: Category[],
  compatibilityCategoryIds?: Record<string, string> | null
): string | null {
  if (!rawCategoryId || !rawCategoryId.trim()) return null;
  const cleaned = normalizeCategorySlug(rawCategoryId);
  if (!cleaned || cleaned === "all") return null;

  const usable = activeCategories.filter((c) => c.is_active !== false);
  const byId = new Map<string, string>();
  for (const cat of usable) {
    byId.set(cat.id.toLowerCase(), cat.id);
    byId.set(cat.id.toLowerCase().replace(/_/g, "-"), cat.id);
    byId.set(cat.id.toLowerCase().replace(/-/g, "_"), cat.id);
  }

  if (compatibilityCategoryIds && typeof compatibilityCategoryIds === "object") {
    const mapped =
      compatibilityCategoryIds[cleaned] ||
      compatibilityCategoryIds[cleaned.replace(/_/g, "-")] ||
      compatibilityCategoryIds[cleaned.replace(/-/g, "_")];
    if (mapped) {
      const matched = findActiveCategoryMatch(mapped, byId);
      if (matched) return matched;
    }
  }

  const direct = findActiveCategoryMatch(cleaned, byId);
  if (direct) return direct;

  const aliased =
    CANONICAL_CATEGORY_ALIASES[cleaned] ||
    CANONICAL_CATEGORY_ALIASES[cleaned.replace(/-/g, "_")];
  if (aliased) {
    return findActiveCategoryMatch(aliased, byId) ?? null;
  }

  return null;
}

export function isValidHexColor(color: string | null | undefined): color is string {
  return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color.trim());
}

/**
 * Computes safe subtle tile colors from any dynamic hex accent color returned by Niaga AI.
 */
export function getDynamicCategoryTileStyle(accentColor?: string | null): {
  backgroundColor: string;
  color: string;
  borderColor: string;
} {
  const hex = isValidHexColor(accentColor) ? accentColor.trim() : "#003D2B";
  return {
    backgroundColor: `${hex}18`,
    color: hex,
    borderColor: `${hex}33`,
  };
}
