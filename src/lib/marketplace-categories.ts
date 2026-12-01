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

/**
 * Authoritative marketplace business category resolver (NO keyword guessing).
 *
 * 1. Matches exact active category ID from Niaga AI's dynamic marketplace config (including
 *    any newly added dynamic categories like `pet-care`, `automotive`, etc.).
 * 2. Matches exact hyphen/underscore canonical alias when a category uses either style.
 * 3. Falls back cleanly to `other-businesses` (never guesses based on business name or keywords).
 */
export function resolveMarketplaceCategoryId(
  rawCategoryId: string | null | undefined,
  activeCategories: Category[] = DEFAULT_MARKETPLACE_CATEGORIES
): string {
  const usable = activeCategories.filter((c) => c.is_active !== false);
  const byId = new Map<string, string>();
  for (const cat of usable) {
    byId.set(cat.id.toLowerCase(), cat.id);
    byId.set(cat.id.toLowerCase().replace(/_/g, "-"), cat.id);
    byId.set(cat.id.toLowerCase().replace(/-/g, "_"), cat.id);
  }

  if (usable.length === 0) {
    return rawCategoryId && rawCategoryId.trim()
      ? normalizeCategorySlug(rawCategoryId) || "other-businesses"
      : "other-businesses";
  }

  if (rawCategoryId && rawCategoryId.trim()) {
    const cleaned = normalizeCategorySlug(rawCategoryId);
    const direct = byId.get(cleaned) || byId.get(cleaned.replace(/_/g, "-"));
    if (direct) return direct;

    const aliased = CANONICAL_CATEGORY_ALIASES[cleaned] || CANONICAL_CATEGORY_ALIASES[cleaned.replace(/-/g, "_")];
    if (aliased) {
      const resolvedAlias = byId.get(aliased) || byId.get(aliased.replace(/-/g, "_"));
      if (resolvedAlias) return resolvedAlias;
    }
  }

  return byId.get("other-businesses") || byId.get("other_businesses") || usable[usable.length - 1]?.id || "other-businesses";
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
