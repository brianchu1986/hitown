// ============================================================================
// Hi!Town HT-AI01 Strictly Read-Only Discovery Tools & Observation Registry
// Reuses existing catalog, marketplace-config, and Malaysia location helpers.
// Zero write permissions, zero SQL, zero unrestricted HTTP, bounded outputs.
// ============================================================================

import { tool } from "@openai/agents";
import { z } from "zod";
import { searchMalaysiaTowns } from "@/data/malaysia-locations";
import { getCatalogData, getOutletCatalog } from "@/lib/catalog";
import { resolveCategoryFilterId } from "@/lib/marketplace-categories";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import { normalizeTownId } from "@/lib/pricing";
import { matchPostalParentByQuery, resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  FulfillmentMode,
  MarketplaceConfigSnapshot,
  MerchantOutletCard,
  ProductWithOutlet,
  Town,
  TownStatus,
} from "@/types/hitown";

export const MAX_MERCHANT_TOOL_RESULTS = 12;
export const MAX_PRODUCT_TOOL_RESULTS = 15;
export const MAX_OUTLET_CATALOG_RESULTS = 25;

/**
 * Common multilingual Malaysian culinary & shopping synonym expansions so queries
 * in English, Bahasa Melayu, Simplified Chinese, or mixed Manglish match real
 * catalog items reliably without fabricating entries.
 */
const MULTILINGUAL_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["chicken rice", "nasi ayam", "鸡饭", "海南鸡饭", "烧鸡饭", "白斩鸡"],
  ["breakfast", "sarapan", "早餐", "早点", "toast", "roti bakar", "烤面包", "kaya", "half boiled egg", "telur separuh masak", "半生熟蛋"],
  ["coffee", "kopi", "咖啡", "kopitiam", "kedai kopi", "咖啡店", "cham", "teh", "奶茶", "茶"],
  ["bakery", "bread", "bun", "cake", "pastry", "roti", "kek", "面包", "烘焙", "蛋糕"],
  ["noodle", "noodles", "mee", "mi", "bihun", "kuey teow", "laksa", "面", "云吞面", "炒粿条", "叻沙"],
  ["rice", "nasi", "nasi lemak", "饭", "椰浆饭", "经济饭"],
  ["halal", "muslim", "清真"],
  ["dessert", "sweet", "cendol", "ais kacang", "甜品", "糖水"],
  ["drink", "drinks", "beverage", "minuman", "饮料", "冰"],
];

export interface AiCatalogRepository {
  getCatalogData: typeof getCatalogData;
  getOutletCatalog: typeof getOutletCatalog;
  getMarketplaceConfig: typeof getMarketplaceConfig;
}

export const defaultAiCatalogRepository: AiCatalogRepository = {
  getCatalogData,
  getOutletCatalog,
  getMarketplaceConfig,
};

export interface ObservedCatalogContext {
  merchantsByOutletKey: Map<string, MerchantOutletCard>;
  merchantsByMerchantId: Map<string, MerchantOutletCard[]>;
  productsById: Map<string, ProductWithOutlet>;
  townsById: Map<string, Town>;
  categoriesById: Map<string, Category>;
  toolsUsed: string[];
  toolCallCount: number;
  catalogErrors: string[];
  lastResolvedTownId: string | null;
  lastResolvedTownStatus: TownStatus | null;
}

export function createObservedCatalogContext(): ObservedCatalogContext {
  return {
    merchantsByOutletKey: new Map(),
    merchantsByMerchantId: new Map(),
    productsById: new Map(),
    townsById: new Map(),
    categoriesById: new Map(),
    toolsUsed: [],
    toolCallCount: 0,
    catalogErrors: [],
    lastResolvedTownId: null,
    lastResolvedTownStatus: null,
  };
}

function isEligibleMerchantCard(card: MerchantOutletCard): boolean {
  return card.merchant.is_active !== false && card.outlet.is_active !== false;
}

function recordMerchants(ctx: ObservedCatalogContext, cards: MerchantOutletCard[]): void {
  for (const card of cards) {
    if (!isEligibleMerchantCard(card)) continue;
    const key = `${card.merchant.id}::${card.outlet.id}`;
    ctx.merchantsByOutletKey.set(key, card);
    const list = ctx.merchantsByMerchantId.get(card.merchant.id) ?? [];
    if (!list.some((existing) => existing.outlet.id === card.outlet.id)) {
      list.push(card);
      ctx.merchantsByMerchantId.set(card.merchant.id, list);
    }
  }
}

function recordProducts(ctx: ObservedCatalogContext, products: ProductWithOutlet[]): void {
  for (const product of products) {
    if (!product.is_available) continue;
    ctx.productsById.set(product.id, product);
  }
}

function recordConfigMeta(
  ctx: ObservedCatalogContext,
  towns: Town[],
  categories: Category[]
): void {
  for (const town of towns) {
    ctx.townsById.set(normalizeTownId(town.id), town);
  }
  for (const cat of categories) {
    ctx.categoriesById.set(cat.id, cat);
  }
}

/**
 * Resolves a free-form town ID or localized town name (e.g. "Yong Peng", "永平",
 * "Batu Pahat", "峇株巴辖", "batu-pahat") against authoritative marketplace towns.
 */
export function resolveTownQuery(
  rawTown: string | null | undefined,
  towns: Town[],
  fallbackTownId: string
): Town | null {
  const clean = rawTown?.trim();
  if (!clean) {
    const normalizedFallback = normalizeTownId(fallbackTownId);
    return towns.find((t) => normalizeTownId(t.id) === normalizedFallback) ?? null;
  }

  const lower = clean.toLowerCase();
  const exactLocalized = towns.find(
    (t) =>
      t.name.en.toLowerCase() === lower ||
      t.name.bm.toLowerCase() === lower ||
      t.name.zh.toLowerCase() === lower
  );
  if (exactLocalized) return exactLocalized;

  const asciiSlug = lower.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (asciiSlug) {
    const direct = towns.find((t) => normalizeTownId(t.id) === asciiSlug);
    if (direct) return direct;
  }

  const partialMatches = searchMalaysiaTowns(towns, clean);
  if (partialMatches.length > 0) return partialMatches[0].town;

  return null;
}

export function expandMultilingualSearchTerms(rawQuery: string | null | undefined): string[] {
  const trimmed = rawQuery?.trim().toLowerCase();
  if (!trimmed) return [];

  const terms = new Set<string>([trimmed]);
  const tokens = trimmed
    .split(/[\s,，。！？!?/]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);

  for (const tok of tokens) {
    terms.add(tok);
  }

  for (const group of MULTILINGUAL_SYNONYM_GROUPS) {
    const matched = group.some((syn) => trimmed.includes(syn) || tokens.includes(syn));
    if (matched) {
      for (const syn of group) {
        terms.add(syn);
      }
    }
  }

  return Array.from(terms).slice(0, 24);
}

function scoreTextMatch(haystack: string, terms: string[]): number {
  if (terms.length === 0) return 1;
  const lower = haystack.toLowerCase();
  let score = 0;
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i];
    if (lower.includes(term)) {
      // Weight original prompt terms higher than expanded synonyms
      score += i === 0 ? 5 : 2;
    }
  }
  return score;
}

function clampToolLimit(raw: number | undefined, fallback: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.min(max, Math.floor(raw)));
}

export function createDiscoveryTools(params: {
  defaultTownId: string;
  repository?: AiCatalogRepository;
  observed: ObservedCatalogContext;
  maxToolCalls?: number;
}) {
  const repo = params.repository ?? defaultAiCatalogRepository;
  const defaultTownId = normalizeTownId(params.defaultTownId || "batu_pahat");
  const observed = params.observed;
  const maxToolCalls = Math.max(1, Math.min(6, Math.floor(params.maxToolCalls ?? 6)));

  const consumeToolBudget = (toolName: string): string | null => {
    if (observed.toolCallCount >= maxToolCalls) {
      return JSON.stringify({
        tool_call_limit_reached: true,
        max_tool_calls: maxToolCalls,
        note: "Tool call budget reached for this request. Provide your final grounded response using only already-observed results.",
      });
    }
    observed.toolCallCount += 1;
    observed.toolsUsed.push(toolName);
    return null;
  };

  const SearchMerchantsSchema = z.object({
    town_id: z.string().max(80).optional(),
    category_id: z.string().max(60).optional(),
    query: z.string().max(120).optional(),
    open_only: z.boolean().optional(),
    fulfillment_mode: z.enum(["self_pickup", "merchant_delivery"]).optional(),
    exclude_merchant_ids: z.array(z.string().max(100)).max(20).optional(),
    limit: z.number().int().min(1).max(MAX_MERCHANT_TOOL_RESULTS).optional(),
  });

  const searchMerchantsTool = tool({
    name: "search_merchants",
    description:
      "Search published Hi!Town merchants in a town by category, keywords (EN/BM/ZH), open status, or fulfillment mode. Strictly read-only and bounded.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: {
        town_id: {
          type: "string",
          description: "Town ID or town name (e.g. 'batu_pahat', 'yong_peng', '永平'). Defaults to active town.",
        },
        category_id: {
          type: "string",
          description: "Optional marketplace category ID (e.g. 'coffee_tea', 'restaurants_eats', 'bakery_desserts').",
        },
        query: {
          type: "string",
          description: "Optional search keywords in EN, BM, or Chinese (e.g. 'kopi', 'chicken rice', '早餐').",
        },
        open_only: {
          type: "boolean",
          description: "Set true to return only outlets currently marked open.",
        },
        fulfillment_mode: {
          type: "string",
          enum: ["self_pickup", "merchant_delivery"],
          description: "Optional fulfillment filter.",
        },
        exclude_merchant_ids: {
          type: "array",
          items: { type: "string" },
          description: "Optional merchant IDs to exclude when asking for something new.",
        },
        limit: {
          type: "integer",
          description: `Maximum results to return (1-${MAX_MERCHANT_TOOL_RESULTS}).`,
        },
      },
      required: [],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitErr = consumeToolBudget("search_merchants");
      if (limitErr) return limitErr;
      const parsed = SearchMerchantsSchema.safeParse(rawInput ?? {});
      const input = parsed.success ? parsed.data : {};
      const limit = clampToolLimit(input.limit, 8, MAX_MERCHANT_TOOL_RESULTS);
      const config = await repo.getMarketplaceConfig();
      if (config.is_expired) {
        observed.catalogErrors.push("marketplace_config_expired");
        return JSON.stringify({
          town_id: defaultTownId,
          town_status: "suspended",
          catalog_unavailable: true,
          total_matching: 0,
          merchants: [],
          note: "Marketplace configuration is currently expired or unavailable.",
        });
      }
      recordConfigMeta(observed, config.towns, config.categories);

      const postalParentMatch =
        matchPostalParentByQuery(input.town_id || defaultTownId, config.towns, config.compatibility) ??
        (() => {
          const sel = resolveTownSelection(
            input.town_id || defaultTownId,
            config.towns,
            config.compatibility
          );
          return sel.kind === "postal_parent" ? sel : null;
        })();

      if (postalParentMatch) {
        observed.lastResolvedTownId = postalParentMatch.starterId;
        observed.lastResolvedTownStatus = "coming_soon";
        return JSON.stringify({
          town_id: postalParentMatch.starterId,
          town_name: postalParentMatch.starterName,
          town_status: "postal_parent_only",
          postal_parent_id: postalParentMatch.postalParentId,
          postal_parent_name: postalParentMatch.postalParentTown?.name ?? null,
          catalog_unavailable: false,
          total_matching: 0,
          merchants: [],
          note: "This locality is a postal-parent reference only and is not an active Hi!Town marketplace destination. Ask the user to choose a valid town.",
        });
      }

      const resolvedTown = resolveTownQuery(input.town_id, config.towns, defaultTownId);
      const effectiveTownId = resolvedTown
        ? normalizeTownId(resolvedTown.id)
        : normalizeTownId(input.town_id || defaultTownId);

      const resolvedCategoryFilter =
        input.category_id && input.category_id !== "all"
          ? resolveCategoryFilterId(
              input.category_id,
              config.categories,
              config.compatibility?.category_ids
            ) ?? input.category_id
          : undefined;

      const catalog = await repo.getCatalogData({
        townId: effectiveTownId,
        categoryId: resolvedCategoryFilter,
        fulfillmentMode: input.fulfillment_mode as FulfillmentMode | undefined,
        limit: 50,
      });

      recordConfigMeta(observed, catalog.towns, catalog.categories);
      observed.lastResolvedTownId = effectiveTownId;
      observed.lastResolvedTownStatus = catalog.townStatus;

      if (catalog.liveSyncError) {
        observed.catalogErrors.push(catalog.liveSyncError);
      }

      if (catalog.townStatus !== "active") {
        return JSON.stringify({
          town_id: effectiveTownId,
          town_name: resolvedTown?.name ?? null,
          town_status: catalog.townStatus,
          catalog_unavailable: Boolean(catalog.liveSyncError),
          total_matching: 0,
          merchants: [],
          note:
            catalog.townStatus === "coming_soon"
              ? "This town is currently Coming Soon on Hi!Town and has no published merchants yet."
              : "This town is currently not active on Hi!Town.",
        });
      }

      const excludedSet = new Set(input.exclude_merchant_ids ?? []);
      const terms = expandMultilingualSearchTerms(input.query);

      // Build searchable product-text map per outlet so merchant keyword search matches menu specialties too
      const outletMenuText = new Map<string, string>();
      for (const p of catalog.products) {
        if (!p.is_available) continue;
        const prev = outletMenuText.get(p.outlet_id) || "";
        outletMenuText.set(
          p.outlet_id,
          `${prev} ${p.name.en} ${p.name.bm} ${p.name.zh} ${p.catalog_section}`
        );
      }

      const scored = catalog.merchantCards
        .filter((card) => {
          if (!isEligibleMerchantCard(card)) return false;
          if (excludedSet.has(card.merchant.id)) return false;
          if (input.open_only && !card.outlet.is_open) return false;
          return true;
        })
        .map((card) => {
          const hay = [
            card.merchant.merchant_name,
            card.merchant.tagline.en,
            card.merchant.tagline.bm,
            card.merchant.tagline.zh,
            card.merchant.description.en,
            card.outlet.outlet_name,
            card.outlet.area_label,
            card.category?.name.en ?? "",
            card.category?.name.bm ?? "",
            card.category?.name.zh ?? "",
            outletMenuText.get(card.outlet.id) ?? "",
          ].join(" ");
          return { card, score: scoreTextMatch(hay, terms) };
        })
        .filter((item) => terms.length === 0 || item.score > 0)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (a.card.outlet.is_open !== b.card.outlet.is_open) {
            return a.card.outlet.is_open ? -1 : 1;
          }
          return b.card.product_count - a.card.product_count;
        });

      const selectedCards = scored.slice(0, limit).map((s) => s.card);
      recordMerchants(observed, selectedCards);

      return JSON.stringify({
        town_id: effectiveTownId,
        town_name: resolvedTown?.name ?? null,
        town_status: catalog.townStatus,
        catalog_unavailable: Boolean(catalog.liveSyncError),
        total_matching: scored.length,
        merchants: selectedCards.map((c) => ({
          merchant_id: c.merchant.id,
          outlet_id: c.outlet.id,
          merchant_name: c.merchant.merchant_name,
          outlet_name: c.outlet.outlet_name,
          area_label: c.outlet.area_label,
          category_id: c.merchant.category_id,
          category_name: c.category?.name ?? null,
          is_open: c.outlet.is_open,
          accepting_inquiries: c.outlet.accepting_inquiries,
          operating_hours_text: c.outlet.operating_hours_text || "Not specified",
          fulfillment_modes: c.outlet.fulfillment_modes,
          product_count: c.product_count,
          starting_price_rm:
            c.highlight_price_sen > 0 ? Number((c.highlight_price_sen / 100).toFixed(2)) : null,
          tagline: c.merchant.tagline.en,
        })),
      });
    },
  });

  const SearchProductsSchema = z.object({
    town_id: z.string().max(80).optional(),
    query: z.string().max(120).optional(),
    category_id: z.string().max(60).optional(),
    budget_max_rm: z.number().positive().max(1000).optional(),
    outlet_id: z.string().max(100).optional(),
    open_only: z.boolean().optional(),
    exclude_product_ids: z.array(z.string().max(100)).max(25).optional(),
    limit: z.number().int().min(1).max(MAX_PRODUCT_TOOL_RESULTS).optional(),
  });

  const searchProductsTool = tool({
    name: "search_products",
    description:
      "Search published available Hi!Town products by keywords (EN/BM/ZH), category, maximum RM budget, outlet, or open status. Strictly read-only and bounded.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: {
        town_id: {
          type: "string",
          description: "Town ID or name (e.g. 'batu_pahat', 'yong_peng'). Defaults to active town.",
        },
        query: {
          type: "string",
          description: "Keywords in EN, BM, or Chinese (e.g. 'chicken rice', 'nasi lemak', '早餐', 'kopi').",
        },
        category_id: {
          type: "string",
          description: "Optional marketplace category ID.",
        },
        budget_max_rm: {
          type: "number",
          description: "Optional maximum item price in Malaysian Ringgit (RM), e.g. 15 for RM15.",
        },
        outlet_id: {
          type: "string",
          description: "Optional specific outlet ID filter.",
        },
        open_only: {
          type: "boolean",
          description: "Set true to include only currently open outlets.",
        },
        exclude_product_ids: {
          type: "array",
          items: { type: "string" },
          description: "Optional product IDs to exclude when recommending something new.",
        },
        limit: {
          type: "integer",
          description: `Maximum products to return (1-${MAX_PRODUCT_TOOL_RESULTS}).`,
        },
      },
      required: [],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitErr = consumeToolBudget("search_products");
      if (limitErr) return limitErr;
      const parsed = SearchProductsSchema.safeParse(rawInput ?? {});
      const input = parsed.success ? parsed.data : {};
      const limit = clampToolLimit(input.limit, 10, MAX_PRODUCT_TOOL_RESULTS);
      const config = await repo.getMarketplaceConfig();
      if (config.is_expired) {
        observed.catalogErrors.push("marketplace_config_expired");
        return JSON.stringify({
          town_id: defaultTownId,
          town_status: "suspended",
          catalog_unavailable: true,
          total_matching: 0,
          products: [],
          note: "Marketplace configuration is currently expired or unavailable.",
        });
      }
      recordConfigMeta(observed, config.towns, config.categories);

      const postalParentMatch =
        matchPostalParentByQuery(input.town_id || defaultTownId, config.towns, config.compatibility) ??
        (() => {
          const sel = resolveTownSelection(
            input.town_id || defaultTownId,
            config.towns,
            config.compatibility
          );
          return sel.kind === "postal_parent" ? sel : null;
        })();

      if (postalParentMatch) {
        observed.lastResolvedTownId = postalParentMatch.starterId;
        observed.lastResolvedTownStatus = "coming_soon";
        return JSON.stringify({
          town_id: postalParentMatch.starterId,
          town_name: postalParentMatch.starterName,
          town_status: "postal_parent_only",
          postal_parent_id: postalParentMatch.postalParentId,
          postal_parent_name: postalParentMatch.postalParentTown?.name ?? null,
          catalog_unavailable: false,
          total_matching: 0,
          products: [],
          note: "This locality is a postal-parent reference only and is not an active Hi!Town marketplace destination. Ask the user to choose a valid town.",
        });
      }

      const resolvedTown = resolveTownQuery(input.town_id, config.towns, defaultTownId);
      const effectiveTownId = resolvedTown
        ? normalizeTownId(resolvedTown.id)
        : normalizeTownId(input.town_id || defaultTownId);

      const resolvedCategoryFilter =
        input.category_id && input.category_id !== "all"
          ? resolveCategoryFilterId(
              input.category_id,
              config.categories,
              config.compatibility?.category_ids
            ) ?? input.category_id
          : undefined;

      const catalog = await repo.getCatalogData({
        townId: effectiveTownId,
        categoryId: resolvedCategoryFilter,
        limit: 50,
      });

      recordConfigMeta(observed, catalog.towns, catalog.categories);
      observed.lastResolvedTownId = effectiveTownId;
      observed.lastResolvedTownStatus = catalog.townStatus;

      if (catalog.liveSyncError) {
        observed.catalogErrors.push(catalog.liveSyncError);
      }

      if (catalog.townStatus !== "active") {
        return JSON.stringify({
          town_id: effectiveTownId,
          town_name: resolvedTown?.name ?? null,
          town_status: catalog.townStatus,
          catalog_unavailable: Boolean(catalog.liveSyncError),
          total_matching: 0,
          products: [],
          note:
            catalog.townStatus === "coming_soon"
              ? "This town is currently Coming Soon on Hi!Town and has no published items yet."
              : "This town is currently not active on Hi!Town.",
        });
      }

      const maxSen =
        typeof input.budget_max_rm === "number" && Number.isFinite(input.budget_max_rm)
          ? Math.round(input.budget_max_rm * 100)
          : null;
      const excludedIds = new Set(input.exclude_product_ids ?? []);
      const terms = expandMultilingualSearchTerms(input.query);

      const eligibleOutletIds = new Set(
        catalog.merchantCards.filter(isEligibleMerchantCard).map((c) => c.outlet.id)
      );

      const scored = catalog.products
        .filter((p) => {
          if (!p.is_available) return false;
          if (!eligibleOutletIds.has(p.outlet_id)) return false;
          if (excludedIds.has(p.id)) return false;
          if (input.outlet_id && p.outlet_id !== input.outlet_id) return false;
          if (input.open_only && !p.is_open) return false;
          if (maxSen !== null && p.price_sen > maxSen) return false;
          return true;
        })
        .map((p) => {
          const hay = [
            p.name.en,
            p.name.bm,
            p.name.zh,
            p.description.en,
            p.description.bm,
            p.description.zh,
            p.catalog_section,
            p.merchant_name,
            p.outlet_name,
            p.area_label,
          ].join(" ");
          return { product: p, score: scoreTextMatch(hay, terms) };
        })
        .filter((item) => terms.length === 0 || item.score > 0)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (a.product.is_popular !== b.product.is_popular) {
            return a.product.is_popular ? -1 : 1;
          }
          return a.product.price_sen - b.product.price_sen;
        });

      const selectedProducts = scored.slice(0, limit).map((s) => s.product);
      recordProducts(observed, selectedProducts);

      // Also record matching merchant cards for selected products so grounding can hydrate merchant cards if recommended
      const matchedOutletIds = new Set(selectedProducts.map((p) => p.outlet_id));
      recordMerchants(
        observed,
        catalog.merchantCards.filter((c) => matchedOutletIds.has(c.outlet.id))
      );

      return JSON.stringify({
        town_id: effectiveTownId,
        town_name: resolvedTown?.name ?? null,
        town_status: catalog.townStatus,
        catalog_unavailable: Boolean(catalog.liveSyncError),
        budget_max_rm: input.budget_max_rm ?? null,
        total_matching: scored.length,
        products: selectedProducts.map((p) => ({
          product_id: p.id,
          merchant_id: p.merchant_id,
          outlet_id: p.outlet_id,
          name: p.name,
          description: p.description.en.slice(0, 140),
          catalog_section: p.catalog_section,
          price_rm: Number((p.price_sen / 100).toFixed(2)),
          price_sen: p.price_sen,
          merchant_name: p.merchant_name,
          outlet_name: p.outlet_name,
          is_open: p.is_open,
          accepting_inquiries: p.accepting_inquiries,
          is_popular: p.is_popular,
          is_deal: p.is_deal,
          fulfillment_modes: p.fulfillment_modes,
        })),
      });
    },
  });

  const GetMerchantCatalogSchema = z.object({
    merchant_id: z.string().min(1).max(100),
    outlet_id: z.string().max(100).optional(),
    budget_max_rm: z.number().positive().max(1000).optional(),
    limit: z.number().int().min(1).max(MAX_OUTLET_CATALOG_RESULTS).optional(),
  });

  const getMerchantCatalogTool = tool({
    name: "get_merchant_catalog",
    description:
      "Fetch an eligible published Hi!Town merchant outlet's menu items, prices, opening status, and availability. Strictly read-only and bounded.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: {
        merchant_id: {
          type: "string",
          description: "Verified Hi!Town merchant_id.",
        },
        outlet_id: {
          type: "string",
          description: "Optional outlet_id for multi-outlet merchants.",
        },
        budget_max_rm: {
          type: "number",
          description: "Optional maximum item price in RM.",
        },
        limit: {
          type: "integer",
          description: `Maximum items to return (1-${MAX_OUTLET_CATALOG_RESULTS}).`,
        },
      },
      required: ["merchant_id"] as ("merchant_id")[],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitErr = consumeToolBudget("get_merchant_catalog");
      if (limitErr) return limitErr;
      const parsed = GetMerchantCatalogSchema.safeParse(rawInput ?? {});
      if (!parsed.success) {
        return JSON.stringify({ found: false, note: "Invalid merchant_id parameter." });
      }
      const input = parsed.data;
      const limit = clampToolLimit(input.limit, 15, MAX_OUTLET_CATALOG_RESULTS);
      const detail = await repo.getOutletCatalog(input.merchant_id, input.outlet_id);
      if (
        !detail ||
        !detail.merchant.is_active ||
        !detail.outlet.is_active ||
        (input.outlet_id && detail.outlet.id !== input.outlet_id)
      ) {
        return JSON.stringify({
          found: false,
          merchant_id: input.merchant_id,
          outlet_id: input.outlet_id ?? null,
          note: "Merchant or outlet not found in currently active published catalog.",
        });
      }

      recordConfigMeta(observed, detail.towns, detail.categories);

      const maxSen =
        typeof input.budget_max_rm === "number" && Number.isFinite(input.budget_max_rm)
          ? Math.round(input.budget_max_rm * 100)
          : null;

      const availableProducts = detail.products.filter(
        (p) => p.is_available && (maxSen === null || p.price_sen <= maxSen)
      );
      const highlightPriceSen = availableProducts.length
        ? Math.min(...availableProducts.map((p) => p.price_sen))
        : 0;

      const card: MerchantOutletCard = {
        merchant: detail.merchant,
        outlet: detail.outlet,
        category: detail.category,
        product_count: availableProducts.length,
        highlight_price_sen: highlightPriceSen,
      };
      recordMerchants(observed, [card]);

      const productsWithOutlet: ProductWithOutlet[] = availableProducts.slice(0, limit).map((p) => ({
        ...p,
        merchant_name: detail.merchant.merchant_name,
        outlet_name: detail.outlet.outlet_name,
        area_label: detail.outlet.area_label,
        fulfillment_modes: detail.outlet.fulfillment_modes,
        is_open: detail.outlet.is_open,
        accepting_inquiries: detail.outlet.accepting_inquiries,
        catalog_version: detail.outlet.catalog_version,
      }));
      recordProducts(observed, productsWithOutlet);

      return JSON.stringify({
        found: true,
        merchant_id: detail.merchant.id,
        outlet_id: detail.outlet.id,
        town_id: detail.outlet.town_id,
        merchant_name: detail.merchant.merchant_name,
        outlet_name: detail.outlet.outlet_name,
        area_label: detail.outlet.area_label,
        is_open: detail.outlet.is_open,
        accepting_inquiries: detail.outlet.accepting_inquiries,
        operating_hours_text: detail.outlet.operating_hours_text || "Not specified",
        fulfillment_modes: detail.outlet.fulfillment_modes,
        total_available_items: availableProducts.length,
        items: productsWithOutlet.map((p) => ({
          product_id: p.id,
          name: p.name,
          catalog_section: p.catalog_section,
          price_rm: Number((p.price_sen / 100).toFixed(2)),
          price_sen: p.price_sen,
          is_popular: p.is_popular,
          is_deal: p.is_deal,
        })),
      });
    },
  });

  const GetTownInfoSchema = z.object({
    town_query: z.string().max(80).optional(),
  });

  const getTownInformationTool = tool({
    name: "get_town_information",
    description:
      "Fetch Hi!Town marketplace configuration, town activation status (active, coming_soon, suspended), active towns list, and active categories. Never dumps nationwide catalog items.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: {
        town_query: {
          type: "string",
          description: "Optional town ID or localized town name (e.g. 'Yong Peng', '永平', 'Batu Pahat').",
        },
      },
      required: [],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitErr = consumeToolBudget("get_town_information");
      if (limitErr) return limitErr;
      const parsed = GetTownInfoSchema.safeParse(rawInput ?? {});
      const input = parsed.success ? parsed.data : {};
      const config: MarketplaceConfigSnapshot = await repo.getMarketplaceConfig();
      if (config.is_expired) {
        observed.catalogErrors.push("marketplace_config_expired");
        return JSON.stringify({
          config_source: config.source,
          catalog_unavailable: true,
          requested_town: null,
          active_towns: [],
          categories: [],
          note: "Marketplace configuration is currently expired or unavailable.",
        });
      }
      recordConfigMeta(observed, config.towns, config.categories);

      const postalParentMatch = matchPostalParentByQuery(
        input.town_query || defaultTownId,
        config.towns,
        config.compatibility
      );
      const resolved = postalParentMatch
        ? null
        : resolveTownQuery(input.town_query, config.towns, defaultTownId);
      const activeTowns = config.towns
        .filter((t) => t.status === "active")
        .slice(0, 12)
        .map((t) => ({ id: t.id, name: t.name, state: t.state, status: t.status }));

      if (resolved) {
        observed.lastResolvedTownId = normalizeTownId(resolved.id);
        observed.lastResolvedTownStatus = resolved.status;
      }

      return JSON.stringify({
        config_source: config.source,
        requested_town: resolved
          ? {
              id: resolved.id,
              name: resolved.name,
              state: resolved.state,
              status: resolved.status,
              is_active: resolved.status === "active",
            }
          : postalParentMatch
          ? {
              id: postalParentMatch.starterId,
              name: postalParentMatch.starterName,
              status: "postal_parent_only",
              is_active: false,
              postal_parent_id: postalParentMatch.postalParentId,
              postal_parent_name: postalParentMatch.postalParentTown?.name ?? null,
              note: "Postal-parent locality only; please select an official Hi!Town destination.",
            }
          : null,
        active_towns: activeTowns,
        categories: config.categories
          .filter((c) => c.is_active !== false)
          .slice(0, 20)
          .map((c) => ({
            id: c.id,
            name: c.name,
          })),
      });
    },
  });

  return [
    searchMerchantsTool,
    searchProductsTool,
    getMerchantCatalogTool,
    getTownInformationTool,
  ] as const;
}
