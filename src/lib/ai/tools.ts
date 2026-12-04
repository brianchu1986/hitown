// ============================================================================
// Hi!Town HT-AI01 Strictly Read-Only Discovery Tools & Observation Registry
// Reuses existing catalog, marketplace-config, and Malaysia location helpers.
// Zero write permissions, zero SQL, zero unrestricted HTTP, bounded outputs.
// ============================================================================

import { eventAvailability, isEligibleAiEvent, type AiEventsStatus } from "@/lib/ai/event-discovery";
import { resolveEventDateWindow, type DiscoveryIntent } from "@/lib/ai/intent";
import { findEventsByDate, getEventDetails, searchEvents } from "@/lib/events";
import { EVENT_CATEGORIES, isValidEventId } from "@/lib/events-shared";
import { filterMerchantCardsByAccessibilityAndFacilities, OUTLET_ACCESSIBILITY_KEYS, OUTLET_NEARBY_FACILITY_TYPES, type OutletFacilityAccessibilityFilter } from "@/lib/location";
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
  CommunityEvent,
  Locale,
  FulfillmentMode,
  MarketplaceConfigSnapshot,
  MerchantOutletCard,
  Product,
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
  searchEvents?: typeof searchEvents;
  getEventDetails?: typeof getEventDetails;
  findEventsByDate?: typeof findEventsByDate;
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
  productsByOutletKey: Map<string, ProductWithOutlet>;
  eventsById: Map<string, CommunityEvent>;
  eventsStatus: AiEventsStatus | null;
  eventsTownId: string | null;
  catalogTownId: string | null;
  outletRequirements: OutletFacilityAccessibilityFilter;
  townsById: Map<string, Town>;
  categoriesById: Map<string, Category>;
  toolsUsed: string[];
  toolCallCount: number;
  catalogErrors: string[];
  searchQuery?: string;
  productQuery?: string;
  cheaperComparison?: {
    productKeys: ReadonlySet<string>;
    budgetSen?: number;
    priceSen?: number;
  };
  conversationAnswer?: {
    kind: "menu" | "products" | "cheaper" | "opening" | "facilities" | "ambiguous" | "stale";
    facilityConfirmed?: boolean;
    futureOpening?: boolean;
  };
  lastResolvedTownId: string | null;
  lastResolvedTownStatus: TownStatus | null;
}

export function createObservedCatalogContext(): ObservedCatalogContext {
  return {
    merchantsByOutletKey: new Map(),
    merchantsByMerchantId: new Map(),
    productsById: new Map(),
    productsByOutletKey: new Map(),
    eventsById: new Map(),
    eventsStatus: null,
    eventsTownId: null,
    catalogTownId: null,
    outletRequirements: {},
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
    ctx.productsByOutletKey.set(product.merchant_id + "::" + product.outlet_id + "::" + product.id, product);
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

function exclusiveComparisonPrice(comparison: ObservedCatalogContext["cheaperComparison"], products: Product[]): number {
  if (!comparison) return Infinity;
  const lowest = products.reduce((price, product) => {
    const key = product.merchant_id + "::" + product.outlet_id + "::" + product.id;
    return comparison.productKeys.has(key) ? Math.min(price, product.price_sen) : price;
  }, comparison.budgetSen ?? Infinity);
  comparison.priceSen = Number.isFinite(lowest) ? lowest : undefined;
  return comparison.priceSen ?? -Infinity;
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
  intent?: DiscoveryIntent;
  locale?: Locale;
  nowMs?: number;
  prompt?: string;
  signal?: AbortSignal;
  conversationTownId?: string;
}) {
  const repo = params.repository ?? defaultAiCatalogRepository;
  const defaultTownId = normalizeTownId(params.defaultTownId || "batu_pahat");
  const observed = params.observed;
  const maxToolCalls = Math.max(1, Math.min(6, Math.floor(params.maxToolCalls ?? 6)));

  const intent = params.intent;
  const locale = params.locale ?? "en";
  const nowMs = params.nowMs ?? Date.now();
  observed.outletRequirements = intent?.filter ?? {};
  let configPromise: ReturnType<AiCatalogRepository["getMarketplaceConfig"]> | undefined;
  let explicitlyNamedTown = false;
  const getConfig = () => configPromise ??= repo.getMarketplaceConfig().then((config) => {
    if (params.prompt !== undefined) {
      const prompt = params.prompt.normalize("NFKC").toLowerCase();
      const latinWords = " " + prompt.replace(/[^a-z0-9]+/g, " ").trim() + " ";
      const namedTown = config.towns
        .map((town) => ({
          town,
          matchedLength: Math.max(0, ...[town.name.en, town.name.bm, town.name.zh, town.id]
            .filter((name) => {
              const key = name.normalize("NFKC").toLowerCase().trim();
              return key.length >= 2 && (/^[a-z0-9_\s-]+$/.test(key)
                ? latinWords.includes(" " + key.replace(/[_-]/g, " ") + " ")
                : prompt.includes(key));
            })
            .map((name) => name.length)),
        }))
        .filter(({ matchedLength }) => matchedLength > 0)
        .sort((a, b) => b.matchedLength - a.matchedLength)[0]?.town;
      const inferredTown = namedTown?.id ?? (prompt.includes("峇株") && config.towns.some((t) => t.id === "batu_pahat")
        ? "batu_pahat" : null);
      explicitlyNamedTown = Boolean(inferredTown);
      observed.catalogTownId = inferredTown ?? params.conversationTownId ?? defaultTownId;
    }
    return config;
  });
  function townInput(modelTown?: string) {
    if (!params.prompt || explicitlyNamedTown || !modelTown) return observed.catalogTownId ?? modelTown;
    const words = (value: string) => " " + value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
    const explicitlyMentioned = modelTown.length > 1 && words(params.prompt).includes(words(modelTown));
    if (explicitlyMentioned) observed.catalogTownId = normalizeTownId(modelTown);
    return explicitlyMentioned ? modelTown : observed.catalogTownId ?? modelTown;
  }
  const townCatalogs = new Map<string, ReturnType<AiCatalogRepository["getCatalogData"]>>();
  const getTownCatalog = (townId: string) => {
    const previous = townCatalogs.get(townId);
    if (previous) return previous;
    const result = repo.getCatalogData({ townId, limit: 50 });
    townCatalogs.set(townId, result);
    return result;
  };
  async function readConversationTown() {
    if (consumeToolBudget("resolve_catalog_outlet")) return null;
    const config = await getConfig();
    params.signal?.throwIfAborted();
    const town = resolveTownQuery(townInput(), config.towns, defaultTownId);
    recordConfigMeta(observed, config.towns, config.categories);
    observed.lastResolvedTownId = town?.id ?? defaultTownId;
    observed.lastResolvedTownStatus = town?.status ?? "coming_soon";
    if (!config.authoritative || config.is_expired) {
      observed.catalogErrors.push("marketplace_config_unavailable");
      return null;
    }
    if (!town || town.status !== "active") return null;
    const catalog = await getTownCatalog(town.id);
    params.signal?.throwIfAborted();
    if (catalog.liveSyncError) {
      observed.catalogErrors.push(catalog.liveSyncError);
      return null;
    }
    return {
      townId: town.id,
      cards: catalog.merchantCards.filter((card) => isEligibleMerchantCard(card) && card.outlet.town_id === town.id),
    };
  }
  const filterSchema = {
    accessibility: z.array(z.enum(OUTLET_ACCESSIBILITY_KEYS)).max(7).optional(),
    facilities: z.array(z.enum(OUTLET_NEARBY_FACILITY_TYPES)).max(5).optional(),
  };
  const filterProperties = {
    accessibility: { type: "array", items: { type: "string", enum: [...OUTLET_ACCESSIBILITY_KEYS] }, maxItems: 7 },
    facilities: { type: "array", items: { type: "string", enum: [...OUTLET_NEARBY_FACILITY_TYPES] }, maxItems: 5 },
  };
  function requireOutletFilters(input: z.infer<z.ZodObject<typeof filterSchema>>) {
    const current = observed.outletRequirements;
    observed.outletRequirements = {
      ...current,
      requiredAccessibilityKeys: [...new Set([...(current.requiredAccessibilityKeys ?? []), ...(input.accessibility ?? [])])],
      requiredFacilityTypes: [...new Set([...(current.requiredFacilityTypes ?? []), ...(input.facilities ?? [])])],
    };
  }
  function eligibleCards(cards: MerchantOutletCard[], townId: string, category?: string, fulfillment?: FulfillmentMode) {
    return filterMerchantCardsByAccessibilityAndFacilities(cards, {
      ...observed.outletRequirements, townId,
    }).map(({ card }) => card).filter((card) =>
      (!category || card.category?.id === category || card.merchant.category_id === category) &&
      (!fulfillment || card.outlet.fulfillment_modes.includes(fulfillment))
    );
  }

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
    ...filterSchema,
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
        ...filterProperties,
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
      if (!parsed.success) return JSON.stringify({ error: "invalid_search_parameters" });
      const input = parsed.data;
      requireOutletFilters(input);
      const limit = clampToolLimit(input.limit, 8, MAX_MERCHANT_TOOL_RESULTS);
      const config = await getConfig();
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
        matchPostalParentByQuery(townInput(input.town_id) || defaultTownId, config.towns, config.compatibility) ??
        (() => {
          const sel = resolveTownSelection(
            townInput(input.town_id) || defaultTownId,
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

      const resolvedTown = resolveTownQuery(townInput(input.town_id), config.towns, defaultTownId);
      const effectiveTownId = resolvedTown
        ? normalizeTownId(resolvedTown.id)
        : normalizeTownId(townInput(input.town_id) || defaultTownId);
      if (params.prompt !== undefined) observed.catalogTownId = effectiveTownId;

      const resolvedCategoryFilter =
        input.category_id && input.category_id !== "all"
          ? resolveCategoryFilterId(
              input.category_id,
              config.categories,
              config.compatibility?.category_ids
            ) ?? input.category_id
          : undefined;

      const catalog = await getTownCatalog(effectiveTownId);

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
      observed.searchQuery = input.query?.trim().slice(0, 120) || undefined;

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

      const scored = eligibleCards(catalog.merchantCards, effectiveTownId, resolvedCategoryFilter, input.fulfillment_mode)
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
          category_name: c.category?.name[locale]?.slice(0, 80) ?? null,
          is_open: c.outlet.is_open,
          accepting_inquiries: c.outlet.accepting_inquiries,
          operating_hours_text: c.outlet.operating_hours_text || "Not specified",
          fulfillment_modes: c.outlet.fulfillment_modes,
          product_count: c.product_count,
          starting_price_rm:
            c.highlight_price_sen > 0 ? Number((c.highlight_price_sen / 100).toFixed(2)) : null,
        })),
      });
    },
  });

  const SearchProductsSchema = z.object({
    ...filterSchema,
    town_id: z.string().max(80).optional(),
    query: z.string().max(120).optional(),
    category_id: z.string().max(60).optional(),
    budget_max_rm: z.number().positive().max(1000).optional(),
    outlet_id: z.string().max(100).optional(),
    fulfillment_mode: z.enum(["self_pickup", "merchant_delivery"]).optional(),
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
        ...filterProperties,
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
        fulfillment_mode: { type: "string", enum: ["self_pickup", "merchant_delivery"] },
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
      if (!parsed.success) return JSON.stringify({ error: "invalid_search_parameters" });
      const input = parsed.data;
      requireOutletFilters(input);
      const limit = clampToolLimit(input.limit, 10, MAX_PRODUCT_TOOL_RESULTS);
      const config = await getConfig();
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
        matchPostalParentByQuery(townInput(input.town_id) || defaultTownId, config.towns, config.compatibility) ??
        (() => {
          const sel = resolveTownSelection(
            townInput(input.town_id) || defaultTownId,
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

      const resolvedTown = resolveTownQuery(townInput(input.town_id), config.towns, defaultTownId);
      const effectiveTownId = resolvedTown
        ? normalizeTownId(resolvedTown.id)
        : normalizeTownId(townInput(input.town_id) || defaultTownId);
      if (params.prompt !== undefined) observed.catalogTownId = effectiveTownId;

      const resolvedCategoryFilter =
        input.category_id && input.category_id !== "all"
          ? resolveCategoryFilterId(
              input.category_id,
              config.categories,
              config.compatibility?.category_ids
            ) ?? input.category_id
          : undefined;

      const catalog = await getTownCatalog(effectiveTownId);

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

      const maxSen = Math.round(Math.min(intent?.budgetMaxRm ?? Infinity, input.budget_max_rm ?? Infinity) * 100);
      const excludedIds = new Set(input.exclude_product_ids ?? []);
      const terms = expandMultilingualSearchTerms(input.query);
      observed.productQuery = observed.searchQuery = input.query?.trim().slice(0, 120) || undefined;

      const cards = eligibleCards(catalog.merchantCards, effectiveTownId, resolvedCategoryFilter, input.fulfillment_mode);
      const eligibleOutlets = new Set(cards.map((c) => c.merchant.id + "::" + c.outlet.id));

      const eligibleProducts = catalog.products.filter((p) => p.is_available &&
        eligibleOutlets.has(p.merchant_id + "::" + p.outlet_id) && p.town_id === effectiveTownId &&
        !excludedIds.has(p.id) && (!input.outlet_id || p.outlet_id === input.outlet_id) &&
        (!input.open_only || p.is_open));
      const comparisonPrice = exclusiveComparisonPrice(observed.cheaperComparison, eligibleProducts);
      const scored = eligibleProducts
        .filter((p) => p.price_sen <= maxSen && p.price_sen < comparisonPrice)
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
          if (observed.cheaperComparison && a.product.price_sen !== b.product.price_sen) {
            return a.product.price_sen - b.product.price_sen;
          }
          if (b.score !== a.score) return b.score - a.score;
          if (a.product.is_popular !== b.product.is_popular) {
            return a.product.is_popular ? -1 : 1;
          }
          return a.product.price_sen - b.product.price_sen;
        });

      const selectedProducts = scored.slice(0, limit).map((s) => s.product);
      recordProducts(observed, selectedProducts);

      // Also record matching merchant cards for selected products so grounding can hydrate merchant cards if recommended
      const matches = new Set(selectedProducts.map((p) => p.merchant_id + "::" + p.outlet_id));
      recordMerchants(observed, cards.filter((c) => matches.has(c.merchant.id + "::" + c.outlet.id)));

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
          name: p.name[locale]?.slice(0, 100),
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
    query: z.string().max(120).optional(),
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
        query: { type: "string", description: "Optional product name or category terms within this outlet." },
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
      const config = await getConfig();
      const exactConversation = Boolean(observed.conversationAnswer);
      if (config.is_expired || (exactConversation && !config.authoritative)) {
        observed.catalogErrors.push("marketplace_config_expired");
        return JSON.stringify({ found: false, catalog_unavailable: true });
      }
      let outletId = input.outlet_id;
      if (!outletId) {
        const scoped = await readConversationTown();
        const candidates = scoped?.cards.filter((card) => card.merchant.id === input.merchant_id) ?? [];
        if (candidates.length !== 1) {
          if (candidates.length > 1) {
            observed.conversationAnswer = { kind: "ambiguous" };
            recordMerchants(observed, candidates.slice(0, 4));
          }
          return JSON.stringify({ found: false, outlets: candidates.slice(0, 4).map(({ outlet }) => ({
            outlet_id: outlet.id, outlet_name: outlet.outlet_name,
          })) });
        }
        outletId = candidates[0].outlet.id;
      }
      const limit = clampToolLimit(input.limit, 15, MAX_OUTLET_CATALOG_RESULTS);
      params.signal?.throwIfAborted();
      const detail = await repo.getOutletCatalog(input.merchant_id, outletId, { requireCurrent: exactConversation }).catch(() => {
        observed.catalogErrors.push("outlet_catalog_unavailable");
        return null;
      });
      params.signal?.throwIfAborted();
      if (
        !detail ||
        detail.merchant.id !== input.merchant_id ||
        detail.outlet.merchant_id !== input.merchant_id ||
        !detail.merchant.is_active ||
        !detail.outlet.is_active ||
        (observed.catalogTownId && detail.outlet.town_id !== observed.catalogTownId) ||
        detail.outlet.id !== outletId ||
        !config.towns.some((town) => town.id === detail.outlet.town_id && town.status === "active")
      ) {
        return JSON.stringify({
          found: false,
          merchant_id: input.merchant_id,
          outlet_id: input.outlet_id ?? null,
          note: "Merchant or outlet not found in currently active published catalog.",
        });
      }

      recordConfigMeta(observed, detail.towns, detail.categories);
      observed.lastResolvedTownId = detail.outlet.town_id;
      observed.lastResolvedTownStatus = detail.towns.find((town) => town.id === detail.outlet.town_id)?.status ?? null;

      const maxSen = Math.round(Math.min(intent?.budgetMaxRm ?? Infinity, input.budget_max_rm ?? Infinity) * 100);

      const availableProducts = detail.products.filter((p) => p.is_available &&
        p.merchant_id === detail.merchant.id && p.outlet_id === detail.outlet.id && p.town_id === detail.outlet.town_id);
      const highlightPriceSen = availableProducts.length
        ? availableProducts.reduce((lowest, p) => Math.min(lowest, p.price_sen), Infinity)
        : 0;

      const card: MerchantOutletCard = {
        merchant: detail.merchant,
        outlet: detail.outlet,
        category: detail.category,
        product_count: availableProducts.length,
        highlight_price_sen: highlightPriceSen,
      };
      if (!eligibleCards([card], detail.outlet.town_id).length || observed.lastResolvedTownStatus === "suspended" ||
          observed.lastResolvedTownStatus === "coming_soon") {
        return JSON.stringify({ found: false, outlet_ineligible: true, note: "No eligible outlet matching the requirements." });
      }
      recordMerchants(observed, [card]);

      const terms = expandMultilingualSearchTerms(input.query);
      observed.productQuery = observed.searchQuery = input.query?.trim().slice(0, 120) || undefined;
      const comparisonPrice = exclusiveComparisonPrice(observed.cheaperComparison, availableProducts);
      const phrases = terms[0]?.includes(" ") ? terms.filter((term) => term.includes(" ") || /\p{Script=Han}/u.test(term)) : [];
      const matches = availableProducts.map((product) => {
        const names = Object.values(product.name).join(" ").toLowerCase();
        return { product, score: scoreTextMatch(names + " " + product.catalog_section, terms),
          matchesPhrase: phrases.some((phrase) => names.includes(phrase)) };
      });
      const hasPhraseMatch = matches.some(({ matchesPhrase }) => matchesPhrase);
      const productsWithOutlet: ProductWithOutlet[] = matches
        .filter(({ product, score, matchesPhrase }) => product.price_sen <= maxSen && product.price_sen < comparisonPrice &&
          score > 0 && (!hasPhraseMatch || matchesPhrase))
        .sort((a, b) => (observed.cheaperComparison ? a.product.price_sen - b.product.price_sen : 0) || b.score - a.score)
        .slice(0, limit).map(({ product: p }) => ({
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
          merchant_id: p.merchant_id,
          outlet_id: p.outlet_id,
          town_id: p.town_id,
          name: p.name[locale]?.slice(0, 100),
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
      const config: MarketplaceConfigSnapshot = await getConfig();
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
        townInput(input.town_query) || defaultTownId,
        config.towns,
        config.compatibility
      );
      const resolved = postalParentMatch
        ? null
        : resolveTownQuery(townInput(input.town_query), config.towns, defaultTownId);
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

  const eventSchema = z.object({
    town_id: z.string().max(80).optional(),
    category: z.enum(EVENT_CATEGORIES).optional(),
    keyword: z.string().trim().min(1).max(80).optional(),
    timeframe: z.enum(["today", "tomorrow", "weekend", "week", "saturday", "sunday"]).optional(),
    from: z.string().length(10).optional(),
    to: z.string().length(10).optional(),
  });
  function eventResult(status: AiEventsStatus, events: CommunityEvent[] = [], more = false) {
    if (events.length > 0 || observed.eventsById.size === 0) observed.eventsStatus = status;
    return JSON.stringify({
      status,
      events: events.map((ev) => ({
        event_id: ev.event_id,
        title: ev.title[locale].slice(0, 120),
        starts_at: ev.starts_at,
        ends_at: ev.ends_at,
        fee_sen: ev.participation_fee_sen,
        venue: ev.venue.name.slice(0, 100),
      })),
      more,
    });
  }

  const searchEventsTool = tool({
    name: "search_events",
    description: "Find approved Hi!Town community events by town, date, category or keyword. Timeframes use Malaysia time.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: {
        town_id: { type: "string" },
        category: { type: "string", enum: [...EVENT_CATEGORIES] },
        keyword: { type: "string" },
        timeframe: { type: "string", enum: ["today", "tomorrow", "weekend", "week", "saturday", "sunday"] },
        from: { type: "string", description: "Inclusive Malaysia YYYY-MM-DD" },
        to: { type: "string", description: "Inclusive Malaysia YYYY-MM-DD" },
      },
      required: [],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitError = consumeToolBudget("search_events");
      if (limitError) return limitError;
      const parsed = eventSchema.safeParse(rawInput);
      if (!parsed.success) return eventResult("invalid_dates");
      const input = parsed.data;
      const config = await getConfig();
      const status = eventAvailability(config);
      if (status !== "available") return eventResult(status);
      const town = resolveTownQuery(townInput(input.town_id), config.towns, defaultTownId);
      if (!town || town.status !== "active") return eventResult("town_inactive");
      const window = intent?.eventWindow === undefined ? resolveEventDateWindow(input, nowMs) : intent.eventWindow;
      if (!window) return eventResult("invalid_dates");

      observed.searchQuery = input.keyword;
      const query = {
        townId: town.id,
        ...window,
        category: input.category,
        upcoming: true,
        limit: 6,
        devPreviewOverride: false,
        configOverride: config,
        nowMs,
      };
      const search = repo.searchEvents ?? searchEvents;
      const byDate = repo.findEventsByDate ?? findEventsByDate;
      const result = input.keyword
        ? await search({ ...query, q: input.keyword })
        : await byDate({ ...query, limit: 6 });
      if (!result.enabled) return eventResult("disabled");
      if (result.previewMode || result.errorKind) return eventResult("unavailable");
      const events = result.events.filter((ev) =>
        ev.town_id === town.id && isEligibleAiEvent(ev, config, nowMs, window)
      ).slice(0, 6);
      if (result.nextCursor && events.length === 0) return eventResult("unavailable");
      observed.eventsTownId = town.id;
      for (const ev of events) observed.eventsById.set(ev.event_id, ev);
      return eventResult(events.length ? "available" : "no_matches", events, Boolean(result.nextCursor));
    },
  });

  const getEventDetailsTool = tool({
    name: "get_event_details",
    description: "Fetch an approved Hi!Town event by exact event ID. Returns public details only.",
    strict: false,
    parameters: {
      type: "object" as const,
      properties: { event_id: { type: "string" } },
      required: ["event_id"] as ("event_id")[],
      additionalProperties: true as const,
    },
    execute: async (rawInput) => {
      const limitError = consumeToolBudget("get_event_details");
      if (limitError) return limitError;
      const input = z.object({ event_id: z.string().max(80) }).safeParse(rawInput);
      const config = await getConfig();
      const status = eventAvailability(config);
      if (status !== "available") return eventResult(status);
      if (!input.success || !isValidEventId(input.data.event_id) || input.data.event_id.startsWith("evt_preview_")) {
        return eventResult("no_matches");
      }
      const eventId = input.data.event_id;
      const read = repo.getEventDetails ?? getEventDetails;
      const result = await read({
        eventId, configOverride: config, nowMs, devPreviewOverride: false,
      });
      if (!result.enabled) return eventResult("disabled");
      if (result.previewMode || result.errorKind) return eventResult("unavailable");
      if (intent?.eventWindow === null) return eventResult("invalid_dates");
      const ev = result.event;
      if (!ev || ev.event_id !== eventId ||
          (observed.catalogTownId && ev.town_id !== observed.catalogTownId && !params.prompt?.includes(eventId)) ||
          !isEligibleAiEvent(ev, config, nowMs, intent?.eventWindow)) {
        return eventResult("no_matches");
      }
      observed.eventsTownId = ev.town_id;
      observed.eventsById.set(ev.event_id, ev);
      return eventResult("available", [ev]);
    },
  });

  return Object.assign([
    searchMerchantsTool,
    searchProductsTool,
    getMerchantCatalogTool,
    getTownInformationTool,
    searchEventsTool,
    getEventDetailsTool,
  ] as const, {
    readConversationTown,
    observeConversationChoices(cards: MerchantOutletCard[]) {
      recordMerchants(observed, cards.slice(0, 4));
    },
  });
}
