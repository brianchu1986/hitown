import crypto from "crypto";
import {
  SEED_CATEGORIES,
  SEED_EDITORIAL_COLLECTIONS,
  SEED_MERCHANTS,
  SEED_OUTLETS,
  SEED_PRODUCTS,
  SEED_TOWNS,
} from "@/data/batu-pahat-seed";
import {
  fetchGatewayCatalogPage,
  fetchGatewayMerchantsPage,
  isLiveMode,
  type NiagaCatalogItem,
  type NiagaCategory,
  type NiagaMerchantOutlet,
  type NiagaOperatingHour,
} from "@/lib/niaga-client";
import { normalizeTownId } from "@/lib/pricing";
import {
  createSupabaseAnonServerClient,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";
import type {
  Category,
  ContactChannels,
  DeliveryFeeType,
  EditorialCollection,
  FulfillmentMode,
  LocalizedText,
  Merchant,
  MerchantOutletCard,
  Outlet,
  Product,
  ProductOption,
  ProductOptionGroup,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

// ============================================================================
// Hi!Town v1.1 Discovery & Catalog Cache Semantics
// - Discovery: town + limit (default 50, max 100); follow next_cursor until null
//   (including after empty pages); refresh every 5 min; stale/expired 10 min
//   after last observation; evict absent outlets after completed sweep.
// - Catalog: merchant_id + outlet_id + limit (default 25, max 50); complete
//   snapshot per outlet generation; ETag / If-None-Match (304); verify every
//   page shares catalog_version; restart pagination on CATALOG_CHANGED; retain
//   complete version up to 10 min since last validation; purge on scoped 404.
// ============================================================================

export const DISCOVERY_DEFAULT_LIMIT = 50;
export const DISCOVERY_MAX_LIMIT = 100;
export const DISCOVERY_REFRESH_MS = 5 * 60 * 1000; // 5 minutes
export const DISCOVERY_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

export const CATALOG_DEFAULT_LIMIT = 25;
export const CATALOG_MAX_LIMIT = 50;
export const CATALOG_RETENTION_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CATALOG_RESTART_ATTEMPTS = 3;

export interface DiscoveryPageItem {
  merchant: Merchant;
  outlet: Outlet;
  rawOperatingHours?: NiagaOperatingHour[];
}

export interface DiscoveryPageResponse {
  items: DiscoveryPageItem[];
  next_cursor: string | null;
}

export type DiscoveryPageFetcher = (params: {
  town: string;
  limit: number;
  cursor: string | null;
}) => Promise<DiscoveryPageResponse>;

export interface CachedDiscoveryOutlet {
  merchant: Merchant;
  outlet: Outlet;
  lastObservedAt: number;
}

export class DiscoveryCacheManager {
  private towns = new Map<
    string,
    {
      outlets: Map<string, CachedDiscoveryOutlet>;
      lastCompletedSweepAt: number | null;
    }
  >();

  clampLimit(limit?: number): number {
    if (!limit || !Number.isFinite(limit)) return DISCOVERY_DEFAULT_LIMIT;
    return Math.max(1, Math.min(DISCOVERY_MAX_LIMIT, Math.floor(limit)));
  }

  needsRefresh(town: string, nowMs: number = Date.now()): boolean {
    const normalized = normalizeTownId(town);
    const entry = this.towns.get(normalized);
    if (!entry || entry.lastCompletedSweepAt === null) return true;
    return nowMs - entry.lastCompletedSweepAt >= DISCOVERY_REFRESH_MS;
  }

  async syncTown(
    town: string,
    fetcher: DiscoveryPageFetcher,
    options?: { limit?: number; nowMs?: number }
  ): Promise<{
    observedCount: number;
    evictedOutletIds: string[];
    pagesFetched: number;
  }> {
    const normalized = normalizeTownId(town);
    const limit = this.clampLimit(options?.limit);
    const nowMs = options?.nowMs ?? Date.now();

    let entry = this.towns.get(normalized);
    if (!entry) {
      entry = { outlets: new Map(), lastCompletedSweepAt: null };
      this.towns.set(normalized, entry);
    }

    const seenOutletIds = new Set<string>();
    const observedInSweep: DiscoveryPageItem[] = [];
    let cursor: string | null = null;
    let pagesFetched = 0;

    while (true) {
      const page = await fetcher({ town: normalized, limit, cursor });
      pagesFetched += 1;
      for (const item of page.items) {
        seenOutletIds.add(item.outlet.id);
        observedInSweep.push(item);
      }
      if (page.next_cursor === null) {
        break;
      }
      cursor = page.next_cursor;
    }

    for (const item of observedInSweep) {
      entry.outlets.set(item.outlet.id, {
        merchant: item.merchant,
        outlet: item.outlet,
        lastObservedAt: nowMs,
      });
    }

    const evictedOutletIds: string[] = [];
    for (const existingOutletId of Array.from(entry.outlets.keys())) {
      if (!seenOutletIds.has(existingOutletId)) {
        entry.outlets.delete(existingOutletId);
        evictedOutletIds.push(existingOutletId);
      }
    }

    entry.lastCompletedSweepAt = nowMs;
    return {
      observedCount: seenOutletIds.size,
      evictedOutletIds,
      pagesFetched,
    };
  }

  getOutlets(
    town: string,
    nowMs: number = Date.now()
  ): {
    fresh: CachedDiscoveryOutlet[];
    expiredOutletIds: string[];
  } {
    const normalized = normalizeTownId(town);
    const entry = this.towns.get(normalized);
    if (!entry) return { fresh: [], expiredOutletIds: [] };

    const fresh: CachedDiscoveryOutlet[] = [];
    const expiredOutletIds: string[] = [];
    for (const [outletId, item] of entry.outlets.entries()) {
      if (nowMs - item.lastObservedAt > DISCOVERY_EXPIRY_MS) {
        expiredOutletIds.push(outletId);
      } else {
        fresh.push(item);
      }
    }
    return { fresh, expiredOutletIds };
  }

  findOutlet(
    merchantId: string,
    outletId?: string,
    nowMs: number = Date.now()
  ): CachedDiscoveryOutlet | null {
    for (const entry of this.towns.values()) {
      for (const item of entry.outlets.values()) {
        if (nowMs - item.lastObservedAt > DISCOVERY_EXPIRY_MS) continue;
        const merchantMatch =
          item.merchant.id === merchantId || item.merchant.slug === merchantId;
        if (!merchantMatch) continue;
        if (!outletId || item.outlet.id === outletId) {
          return item;
        }
      }
    }
    return null;
  }
}

export interface CatalogPageResult {
  status: 200 | 304 | 404 | 409;
  error_code?: "CATALOG_CHANGED" | string;
  catalog_version?: string;
  etag?: string | null;
  items?: Product[];
  next_cursor?: string | null;
}

export type CatalogPageFetcher = (params: {
  merchantId: string;
  outletId: string;
  limit: number;
  cursor: string | null;
  ifNoneMatch?: string;
}) => Promise<CatalogPageResult>;

export interface CachedCatalogSnapshot {
  merchantId: string;
  outletId: string;
  catalogVersion: string;
  etag: string | null;
  products: Product[];
  lastValidatedAt: number;
}

export class CatalogSnapshotCache {
  private snapshots = new Map<string, CachedCatalogSnapshot>();

  private key(merchantId: string, outletId: string): string {
    return `${merchantId}::${outletId}`;
  }

  clampLimit(limit?: number): number {
    if (!limit || !Number.isFinite(limit)) return CATALOG_DEFAULT_LIMIT;
    return Math.max(1, Math.min(CATALOG_MAX_LIMIT, Math.floor(limit)));
  }

  getValidSnapshot(
    merchantId: string,
    outletId: string,
    nowMs: number = Date.now()
  ): CachedCatalogSnapshot | null {
    const k = this.key(merchantId, outletId);
    const snap = this.snapshots.get(k);
    if (!snap) return null;
    if (nowMs - snap.lastValidatedAt > CATALOG_RETENTION_MS) {
      this.snapshots.delete(k);
      return null;
    }
    return snap;
  }

  purge(merchantId: string, outletId: string): void {
    this.snapshots.delete(this.key(merchantId, outletId));
  }

  async syncCatalog(
    merchantId: string,
    outletId: string,
    fetcher: CatalogPageFetcher,
    options?: { limit?: number; nowMs?: number }
  ): Promise<
    | { status: "not_modified"; snapshot: CachedCatalogSnapshot }
    | { status: "updated"; snapshot: CachedCatalogSnapshot; restarts: number }
    | { status: "purged_not_found" }
    | { status: "catalog_changed_exhausted" }
  > {
    const limit = this.clampLimit(options?.limit);
    const nowMs = options?.nowMs ?? Date.now();
    const k = this.key(merchantId, outletId);
    const existing = this.snapshots.get(k);

    let restarts = 0;

    for (let attempt = 0; attempt < MAX_CATALOG_RESTART_ATTEMPTS; attempt++) {
      let cursor: string | null = null;
      let expectedVersion: string | null = null;
      let generationEtag: string | null = null;
      const collected: Product[] = [];
      let needsRestart = false;

      while (true) {
        const isFirstPage = cursor === null;
        const page = await fetcher({
          merchantId,
          outletId,
          limit,
          cursor,
          ifNoneMatch: isFirstPage && attempt === 0 ? existing?.etag ?? undefined : undefined,
        });

        if (page.status === 404) {
          this.snapshots.delete(k);
          return { status: "purged_not_found" };
        }

        if (page.status === 304 && isFirstPage && existing) {
          const refreshed: CachedCatalogSnapshot = {
            ...existing,
            etag: page.etag ?? existing.etag,
            lastValidatedAt: nowMs,
          };
          this.snapshots.set(k, refreshed);
          return { status: "not_modified", snapshot: refreshed };
        }

        if (page.status === 409 && page.error_code === "CATALOG_CHANGED") {
          needsRestart = true;
          break;
        }

        if (page.status !== 200 || !page.catalog_version) {
          needsRestart = true;
          break;
        }

        if (expectedVersion === null) {
          expectedVersion = page.catalog_version;
          generationEtag = page.etag ?? null;
        } else if (page.catalog_version !== expectedVersion) {
          needsRestart = true;
          break;
        }

        if (page.items) {
          collected.push(...page.items);
        }

        if (page.next_cursor === null || page.next_cursor === undefined) {
          const snapshot: CachedCatalogSnapshot = {
            merchantId,
            outletId,
            catalogVersion: expectedVersion,
            etag: generationEtag,
            products: collected,
            lastValidatedAt: nowMs,
          };
          this.snapshots.set(k, snapshot);
          return { status: "updated", snapshot, restarts };
        }

        cursor = page.next_cursor;
      }

      if (needsRestart) {
        restarts += 1;
      }
    }

    return { status: "catalog_changed_exhausted" };
  }
}

export const discoveryCache = new DiscoveryCacheManager();
export const catalogCache = new CatalogSnapshotCache();

export function computeCatalogEtag(payload: unknown): string {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 24);
  return `"ht-cat-${hash}"`;
}

// ============================================================================
// OpenAPI 3.1.0 -> Hi!Town Model Mappers
// ============================================================================

function sameLocalized(text: string): LocalizedText {
  return { en: text, bm: text, zh: text };
}

function mapCategorySlug(rawCategory: string): string {
  const lc = rawCategory.toLowerCase();
  if (lc.includes("coffee") || lc.includes("cafe") || lc.includes("tea") || lc.includes("kopi")) {
    return "coffee-tea";
  }
  if (lc.includes("bak") || lc.includes("pastry") || lc.includes("bread") || lc.includes("cake")) {
    return "bakery";
  }
  if (lc.includes("fruit") || lc.includes("grocer") || lc.includes("fresh") || lc.includes("mart")) {
    return "groceries";
  }
  if (lc.includes("craft") || lc.includes("gift") || lc.includes("life") || lc.includes("home")) {
    return "lifestyle";
  }
  return "local-eats";
}

function formatOperatingHoursSummary(hours: NiagaOperatingHour[]): string {
  if (!hours || hours.length === 0) return "Check with merchant";
  const first = hours[0];
  const shortTime = (hhmmss: string) => hhmmss.slice(0, 5);
  if (hours.length === 7) {
    return `Daily · ${shortTime(first.opens_at)} – ${shortTime(first.closes_at)}`;
  }
  return `${hours.length} days/wk · ${shortTime(first.opens_at)} – ${shortTime(first.closes_at)}`;
}

export function mapNiagaMerchantOutlet(raw: NiagaMerchantOutlet): DiscoveryPageItem {
  const categoryId = mapCategorySlug(raw.category);
  const desc = raw.description || "";
  const coverUrl = raw.cover_image_url || raw.logo_url || "/images/demo/roti-bakar-shop.jpg";

  const merchant: Merchant = {
    id: raw.merchant_id,
    slug: raw.merchant_id,
    merchant_name: raw.merchant_name,
    tagline: sameLocalized(desc || raw.outlet_name),
    description: sameLocalized(desc || `${raw.merchant_name} — ${raw.outlet_name}`),
    category_id: categoryId,
    logo_url: raw.logo_url,
    cover_image_url: coverUrl,
    is_featured: true,
    is_active: true,
  };

  const feeNoteText =
    raw.delivery?.fee_note ||
    (raw.fulfillment_modes.includes("merchant_delivery")
      ? "Delivery arranged and quoted directly by the merchant."
      : "Self-pickup at outlet counter.");

  const contactChannels: ContactChannels = {
    whatsapp_e164: raw.contact_channels.whatsapp ? `+${raw.contact_channels.whatsapp}` : undefined,
    phone_e164: raw.contact_channels.phone || undefined,
    preferred: raw.contact_channels.whatsapp ? "whatsapp" : "phone",
  };

  const outlet: Outlet = {
    id: raw.outlet_id,
    merchant_id: raw.merchant_id,
    town_id: normalizeTownId(raw.town_id),
    outlet_name: raw.outlet_name,
    address_line: raw.address.display_address,
    area_label: raw.address.display_address,
    is_open: raw.is_open,
    accepting_inquiries: raw.accepting_inquiries,
    next_open_at: raw.next_open_at,
    catalog_version: raw.catalog_version,
    fulfillment_modes: raw.fulfillment_modes,
    delivery_fee_type: raw.delivery ? raw.delivery.fee_type : "not_applicable",
    delivery_note: sameLocalized(feeNoteText),
    operating_hours_text: formatOperatingHoursSummary(raw.operating_hours),
    prep_time_label: raw.is_open ? "Prepared fresh" : "Pre-order",
    contact_channels: contactChannels,
    is_active: true,
  };

  return { merchant, outlet, rawOperatingHours: raw.operating_hours };
}

export function mapNiagaCatalogItems(params: {
  merchantId: string;
  outletId: string;
  townId: string;
  merchantCategoryId: string;
  categories: NiagaCategory[];
  items: NiagaCatalogItem[];
}): Product[] {
  const categoryNameById = new Map(params.categories.map((c) => [c.category_id, c.name]));

  return params.items.map((item, idx) => {
    const sectionName = categoryNameById.get(item.category_id) || "Menu";
    const optionGroups: ProductOptionGroup[] = item.option_groups.map((grp, gIdx) => ({
      id: `${item.item_id}__${grp.group_id}`,
      group_id: grp.group_id,
      name: sameLocalized(grp.name),
      min_selections: grp.min_selections,
      max_selections: grp.max_selections,
      included_choices: grp.included_choices,
      extra_choice_price_sen: grp.extra_choice_price_sen,
      is_available: grp.options.some((o) => o.is_available),
      sort_order: gIdx + 1,
      options: grp.options.map((opt, oIdx) => ({
        id: `${item.item_id}__${grp.group_id}__${opt.option_id}`,
        option_id: opt.option_id,
        name: sameLocalized(opt.name),
        price_delta_sen: opt.price_delta_sen,
        is_available: opt.is_available,
        sort_order: oIdx + 1,
      })),
    }));

    return {
      id: item.item_id,
      merchant_id: params.merchantId,
      outlet_id: params.outletId,
      town_id: params.townId,
      category_id: params.merchantCategoryId,
      catalog_section: sectionName,
      name: sameLocalized(item.name),
      description: sameLocalized(item.description || ""),
      price_sen: item.price_sen,
      image_url: item.image_url || "/images/demo/morning-rituals.jpg",
      badge_label: null,
      is_popular: item.is_available,
      is_deal: false,
      deal_highlight: null,
      is_available: item.is_available,
      sort_order: idx + 1,
      option_groups: optionGroups,
    };
  });
}

// ============================================================================
// Supabase Live Sync Persistence (non-blocking if tables not yet migrated)
// ============================================================================

async function persistLiveDiscoveryToSupabase(
  townId: string,
  observed: CachedDiscoveryOutlet[],
  evictedOutletIds: string[],
  nowIso: string
): Promise<void> {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return;

  try {
    if (observed.length > 0) {
      await supabase.from("merchants").upsert(
        observed.map(({ merchant }) => ({
          id: merchant.id,
          slug: merchant.slug,
          merchant_name: merchant.merchant_name,
          tagline_en: merchant.tagline.en,
          tagline_bm: merchant.tagline.bm,
          tagline_zh: merchant.tagline.zh,
          description_en: merchant.description.en,
          description_bm: merchant.description.bm,
          description_zh: merchant.description.zh,
          category_id: merchant.category_id,
          logo_url: merchant.logo_url ?? null,
          cover_image_url: merchant.cover_image_url,
          is_featured: merchant.is_featured,
          is_active: true,
          niaga_synced_at: nowIso,
        })),
        { onConflict: "id" }
      );

      await supabase.from("outlets").upsert(
        observed.map(({ outlet }) => ({
          id: outlet.id,
          merchant_id: outlet.merchant_id,
          town_id: outlet.town_id,
          outlet_name: outlet.outlet_name,
          address_line: outlet.address_line,
          area_label: outlet.area_label,
          is_open: outlet.is_open,
          accepting_inquiries: outlet.accepting_inquiries,
          fulfillment_modes: outlet.fulfillment_modes,
          delivery_fee_type: outlet.delivery_fee_type,
          delivery_note_en: outlet.delivery_note.en,
          delivery_note_bm: outlet.delivery_note.bm,
          delivery_note_zh: outlet.delivery_note.zh,
          operating_hours_text: outlet.operating_hours_text,
          prep_time_label: outlet.prep_time_label,
          contact_channels: outlet.contact_channels,
          is_active: true,
          niaga_synced_at: nowIso,
        })),
        { onConflict: "id" }
      );
    }

    if (evictedOutletIds.length > 0) {
      await supabase
        .from("outlets")
        .update({ is_active: false, niaga_synced_at: nowIso })
        .in("id", evictedOutletIds);
    }

    await supabase.from("sync_state").upsert(
      {
        sync_key: `merchants:${townId}`,
        cursor: null,
        last_synced_at: nowIso,
        last_status: "succeeded",
        error_message: null,
      },
      { onConflict: "sync_key" }
    );
  } catch {
    // Do not break live storefront reads if Supabase schema migration is pending
  }
}

async function persistLiveCatalogToSupabase(
  snapshot: CachedCatalogSnapshot,
  nowIso: string
): Promise<void> {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return;

  try {
    if (snapshot.products.length > 0) {
      await supabase.from("products").upsert(
        snapshot.products.map((p) => ({
          id: p.id,
          merchant_id: p.merchant_id,
          outlet_id: p.outlet_id,
          category_id: p.category_id,
          catalog_section: p.catalog_section,
          name_en: p.name.en,
          name_bm: p.name.bm,
          name_zh: p.name.zh,
          description_en: p.description.en,
          description_bm: p.description.bm,
          description_zh: p.description.zh,
          price_sen: p.price_sen,
          image_url: p.image_url,
          is_popular: p.is_popular,
          is_deal: p.is_deal,
          is_available: p.is_available,
          sort_order: p.sort_order,
          niaga_synced_at: nowIso,
        })),
        { onConflict: "id" }
      );

      const groups = snapshot.products.flatMap((p) =>
        p.option_groups.map((g) => ({
          id: g.id,
          group_id: g.group_id,
          product_id: p.id,
          name_en: g.name.en,
          name_bm: g.name.bm,
          name_zh: g.name.zh,
          min_selections: g.min_selections,
          max_selections: g.max_selections,
          is_available: g.is_available,
          sort_order: g.sort_order,
        }))
      );
      if (groups.length > 0) {
        await supabase.from("product_option_groups").upsert(groups, { onConflict: "id" });
      }

      const options = snapshot.products.flatMap((p) =>
        p.option_groups.flatMap((g) =>
          g.options.map((o) => ({
            id: o.id,
            option_id: o.option_id,
            option_group_id: g.id,
            name_en: o.name.en,
            name_bm: o.name.bm,
            name_zh: o.name.zh,
            price_delta_sen: o.price_delta_sen,
            is_available: o.is_available,
            sort_order: o.sort_order,
          }))
        )
      );
      if (options.length > 0) {
        await supabase.from("product_options").upsert(options, { onConflict: "id" });
      }
    }

    await supabase.from("sync_state").upsert(
      {
        sync_key: `catalog:${snapshot.merchantId}:${snapshot.outletId}`,
        cursor: snapshot.catalogVersion,
        last_synced_at: nowIso,
        last_status: "succeeded",
        error_message: null,
      },
      { onConflict: "sync_key" }
    );
  } catch {
    // Non-fatal if Supabase tables are not migrated yet
  }
}

async function purgeOutletCatalogInSupabase(outletId: string, nowIso: string): Promise<void> {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return;
  try {
    await supabase.from("products").delete().eq("outlet_id", outletId);
    await supabase.from("outlets").update({ is_active: false, niaga_synced_at: nowIso }).eq("id", outletId);
  } catch {
    // Non-fatal
  }
}

// ============================================================================
// Live Gateway Sync Orchestration (NEVER falls back to fictional seed in live mode)
// ============================================================================

async function syncLiveOutletCatalog(
  merchant: Merchant,
  outlet: Outlet,
  nowMs: number = Date.now()
): Promise<CachedCatalogSnapshot | null> {
  const existing = catalogCache.getValidSnapshot(merchant.id, outlet.id, nowMs);
  // If we already have a fresh snapshot for the exact same catalog_version within 5m, reuse
  if (
    existing &&
    existing.catalogVersion === outlet.catalog_version &&
    nowMs - existing.lastValidatedAt < DISCOVERY_REFRESH_MS
  ) {
    return existing;
  }

  const syncResult = await catalogCache.syncCatalog(
    merchant.id,
    outlet.id,
    async ({ merchantId, outletId, limit, cursor, ifNoneMatch }) => {
      const res = await fetchGatewayCatalogPage({
        merchantId,
        outletId,
        limit,
        cursor,
        ifNoneMatch,
      });

      if (res.status === 304) {
        return { status: 304, etag: "etag" in res ? res.etag : null };
      }
      if (res.status === 404) {
        return { status: 404 };
      }
      if (res.status === 409) {
        return { status: 409, error_code: res.code };
      }
      if (res.status !== 200 || !("page" in res)) {
        return { status: 409, error_code: "TEMPORARILY_UNAVAILABLE" };
      }

      const mappedItems = mapNiagaCatalogItems({
        merchantId: res.page.merchant_id,
        outletId: res.page.outlet_id,
        townId: outlet.town_id,
        merchantCategoryId: merchant.category_id,
        categories: res.page.categories,
        items: res.page.items,
      });

      return {
        status: 200,
        catalog_version: res.page.catalog_version,
        etag: res.etag,
        items: mappedItems,
        next_cursor: res.page.next_cursor,
      };
    },
    { limit: CATALOG_DEFAULT_LIMIT, nowMs }
  );

  const nowIso = new Date(nowMs).toISOString();
  if (syncResult.status === "purged_not_found") {
    await purgeOutletCatalogInSupabase(outlet.id, nowIso);
    return null;
  }
  if (syncResult.status === "updated") {
    await persistLiveCatalogToSupabase(syncResult.snapshot, nowIso);
    return syncResult.snapshot;
  }
  if (syncResult.status === "not_modified") {
    return syncResult.snapshot;
  }

  return catalogCache.getValidSnapshot(merchant.id, outlet.id, nowMs);
}

async function loadLiveCatalogSnapshot(
  townId: string,
  forceRefresh = false
): Promise<{
  towns: Town[];
  categories: Category[];
  merchants: Merchant[];
  outlets: Outlet[];
  products: Product[];
  collections: EditorialCollection[];
  source: "live";
  liveSyncError?: string;
}> {
  const normalizedTown = normalizeTownId(townId);
  const nowMs = Date.now();
  let liveSyncError: string | undefined;

  if (forceRefresh || discoveryCache.needsRefresh(normalizedTown, nowMs)) {
    try {
      const sweep = await discoveryCache.syncTown(
        normalizedTown,
        async ({ town, limit, cursor }) => {
          const res = await fetchGatewayMerchantsPage({ town, limit, cursor });
          if (!res.ok) {
            throw new Error(res.code);
          }
          return {
            items: res.page.data.map(mapNiagaMerchantOutlet),
            next_cursor: res.page.next_cursor,
          };
        },
        { limit: DISCOVERY_DEFAULT_LIMIT, nowMs }
      );

      const { fresh } = discoveryCache.getOutlets(normalizedTown, nowMs);
      await persistLiveDiscoveryToSupabase(
        normalizedTown,
        fresh,
        sweep.evictedOutletIds,
        new Date(nowMs).toISOString()
      );
    } catch (err) {
      liveSyncError = err instanceof Error ? err.message : "TEMPORARILY_UNAVAILABLE";
    }
  }

  const { fresh } = discoveryCache.getOutlets(normalizedTown, nowMs);
  const merchants = fresh.map((f) => f.merchant);
  const outlets = fresh.map((f) => f.outlet);

  const catalogSnapshots = await Promise.all(
    fresh.map(({ merchant, outlet }) => syncLiveOutletCatalog(merchant, outlet, nowMs))
  );
  const products = catalogSnapshots.flatMap((snap) => (snap ? snap.products : []));

  return {
    towns: SEED_TOWNS,
    categories: SEED_CATEGORIES,
    merchants,
    outlets,
    products,
    // Do NOT show hardcoded fictional editorial links when no live shops exist
    collections: [],
    source: "live",
    liveSyncError,
  };
}

// ============================================================================
// Mock / Supabase Loader (ONLY used when NIAGA_AI_MODE !== "live")
// ============================================================================

interface CatalogSnapshot {
  towns: Town[];
  categories: Category[];
  merchants: Merchant[];
  outlets: Outlet[];
  products: Product[];
  collections: EditorialCollection[];
  source: "live" | "supabase" | "seed";
  liveSyncError?: string;
}

async function loadCatalogSnapshot(townId: string, forceRefresh = false): Promise<CatalogSnapshot> {
  if (isLiveMode()) {
    return loadLiveCatalogSnapshot(townId, forceRefresh);
  }

  const supabase = createSupabaseAnonServerClient();
  if (!supabase) {
    return {
      towns: SEED_TOWNS,
      categories: SEED_CATEGORIES,
      merchants: SEED_MERCHANTS,
      outlets: SEED_OUTLETS,
      products: SEED_PRODUCTS,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "seed",
    };
  }

  try {
    const [townsRes, catsRes, merchantsRes, outletsRes, productsRes, groupsRes, optionsRes] =
      await Promise.all([
        supabase.from("towns").select("*").eq("is_active", true).order("sort_order"),
        supabase.from("categories").select("*").eq("is_active", true).order("sort_order"),
        supabase.from("merchants").select("*").eq("is_active", true),
        supabase.from("outlets").select("*").eq("is_active", true),
        supabase.from("products").select("*").order("sort_order"),
        supabase.from("product_option_groups").select("*").order("sort_order"),
        supabase.from("product_options").select("*").order("sort_order"),
      ]);

    if (
      townsRes.error ||
      !townsRes.data?.length ||
      merchantsRes.error ||
      !merchantsRes.data?.length
    ) {
      throw new Error("Supabase catalog cache empty; using Batu Pahat seed in mock mode.");
    }

    const towns: Town[] = townsRes.data.map((r) => ({
      id: normalizeTownId(r.id),
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      state: r.state,
      is_active: r.is_active,
      is_coming_soon: r.is_coming_soon,
      sort_order: r.sort_order,
    }));

    const categories: Category[] = (catsRes.data || []).map((r) => ({
      id: r.id,
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      icon_key: r.icon_key,
      accent_color: r.accent_color,
      sort_order: r.sort_order,
    }));

    const merchants: Merchant[] = merchantsRes.data.map((r) => ({
      id: r.id,
      slug: r.slug,
      merchant_name: r.merchant_name,
      tagline: { en: r.tagline_en || "", bm: r.tagline_bm || "", zh: r.tagline_zh || "" },
      description: {
        en: r.description_en || "",
        bm: r.description_bm || "",
        zh: r.description_zh || "",
      },
      category_id: r.category_id,
      logo_url: r.logo_url,
      cover_image_url: r.cover_image_url || "/images/demo/roti-bakar-shop.jpg",
      is_featured: r.is_featured,
      is_active: r.is_active,
    }));

    const outlets: Outlet[] = (outletsRes.data || []).map((r) => ({
      id: r.id,
      merchant_id: r.merchant_id,
      town_id: normalizeTownId(r.town_id),
      outlet_name: r.outlet_name,
      address_line: r.address_line,
      area_label: r.area_label,
      is_open: r.is_open,
      accepting_inquiries: r.accepting_inquiries,
      next_open_at: r.next_open_at ?? null,
      catalog_version: r.catalog_version || "cat_seed_v1",
      fulfillment_modes: (r.fulfillment_modes || ["self_pickup"]) as FulfillmentMode[],
      delivery_fee_type: (r.delivery_fee_type || "merchant_quote") as DeliveryFeeType,
      delivery_note: {
        en: r.delivery_note_en || "",
        bm: r.delivery_note_bm || "",
        zh: r.delivery_note_zh || "",
      },
      operating_hours_text: r.operating_hours_text || "",
      prep_time_label: r.prep_time_label || "15 mins",
      contact_channels: (r.contact_channels || {}) as ContactChannels,
      is_active: r.is_active,
    }));

    const outletTownMap = new Map(outlets.map((o) => [o.id, o.town_id]));

    const optionsByGroup = new Map<string, ProductOption[]>();
    for (const r of optionsRes.data || []) {
      const list = optionsByGroup.get(r.option_group_id) || [];
      list.push({
        id: r.id,
        option_id: r.option_id,
        name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
        price_delta_sen: r.price_delta_sen,
        is_available: r.is_available,
        sort_order: r.sort_order,
      });
      optionsByGroup.set(r.option_group_id, list);
    }

    const groupsByProduct = new Map<string, ProductOptionGroup[]>();
    for (const r of groupsRes.data || []) {
      const list = groupsByProduct.get(r.product_id) || [];
      list.push({
        id: r.id,
        group_id: r.group_id,
        name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
        min_selections: r.min_selections,
        max_selections: r.max_selections,
        included_choices: r.included_choices ?? 0,
        extra_choice_price_sen: r.extra_choice_price_sen ?? 0,
        is_available: r.is_available,
        sort_order: r.sort_order,
        options: optionsByGroup.get(r.id) || [],
      });
      groupsByProduct.set(r.product_id, list);
    }

    const products: Product[] = (productsRes.data || []).map((r) => ({
      id: r.id,
      merchant_id: r.merchant_id,
      outlet_id: r.outlet_id,
      town_id: outletTownMap.get(r.outlet_id) || "batu_pahat",
      category_id: r.category_id,
      catalog_section: r.catalog_section || "Menu",
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      description: {
        en: r.description_en || "",
        bm: r.description_bm || "",
        zh: r.description_zh || "",
      },
      price_sen: r.price_sen,
      image_url: r.image_url || "/images/demo/morning-rituals.jpg",
      badge_label: r.badge_label_en
        ? {
            en: r.badge_label_en,
            bm: r.badge_label_bm || r.badge_label_en,
            zh: r.badge_label_zh || r.badge_label_en,
          }
        : null,
      is_popular: r.is_popular,
      is_deal: r.is_deal,
      deal_highlight: r.deal_highlight_en
        ? {
            en: r.deal_highlight_en,
            bm: r.deal_highlight_bm || r.deal_highlight_en,
            zh: r.deal_highlight_zh || r.deal_highlight_en,
          }
        : null,
      is_available: r.is_available,
      sort_order: r.sort_order,
      option_groups: groupsByProduct.get(r.id) || [],
    }));

    return {
      towns,
      categories,
      merchants,
      outlets,
      products,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "supabase",
    };
  } catch {
    return {
      towns: SEED_TOWNS,
      categories: SEED_CATEGORIES,
      merchants: SEED_MERCHANTS,
      outlets: SEED_OUTLETS,
      products: SEED_PRODUCTS,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "seed",
    };
  }
}

export async function getCatalogData(filters?: {
  townId?: string;
  categoryId?: string;
  fulfillmentMode?: FulfillmentMode;
  query?: string;
  onlyDeals?: boolean;
  limit?: number;
  forceRefresh?: boolean;
}) {
  const townId = normalizeTownId(filters?.townId || "batu_pahat");
  const snapshot = await loadCatalogSnapshot(townId, Boolean(filters?.forceRefresh));
  const categoryId =
    filters?.categoryId && filters.categoryId !== "all" ? filters.categoryId : undefined;
  const fulfillmentMode = filters?.fulfillmentMode;
  const q = filters?.query?.trim().toLowerCase();
  const discoveryLimit = discoveryCache.clampLimit(filters?.limit);

  const merchantMap = new Map(snapshot.merchants.map((m) => [m.id, m]));
  const outletMap = new Map(snapshot.outlets.map((o) => [o.id, o]));

  const filteredOutlets = snapshot.outlets
    .filter((o) => {
      if (normalizeTownId(o.town_id) !== townId) return false;
      const merchant = merchantMap.get(o.merchant_id);
      if (!merchant) return false;
      if (categoryId && merchant.category_id !== categoryId) return false;
      if (fulfillmentMode && !o.fulfillment_modes.includes(fulfillmentMode)) return false;
      if (q) {
        const hay = [
          merchant.merchant_name,
          merchant.tagline.en,
          merchant.tagline.bm,
          merchant.tagline.zh,
          o.outlet_name,
          o.area_label,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, discoveryLimit);

  const merchantCards: MerchantOutletCard[] = filteredOutlets.map((outlet) => {
    const merchant = merchantMap.get(outlet.merchant_id)!;
    const outletProducts = snapshot.products.filter(
      (p) => p.outlet_id === outlet.id && p.is_available
    );
    const minPrice = outletProducts.length
      ? Math.min(...outletProducts.map((p) => p.price_sen))
      : 0;
    return {
      merchant,
      outlet,
      product_count: outletProducts.length,
      highlight_price_sen: minPrice,
    };
  });

  const products: ProductWithOutlet[] = snapshot.products
    .filter((p) => {
      const outlet = outletMap.get(p.outlet_id);
      const merchant = merchantMap.get(p.merchant_id);
      if (!outlet || !merchant) return false;
      if (normalizeTownId(outlet.town_id) !== townId) return false;
      if (categoryId && p.category_id !== categoryId) return false;
      if (fulfillmentMode && !outlet.fulfillment_modes.includes(fulfillmentMode)) return false;
      if (filters?.onlyDeals && !p.is_deal) return false;
      if (q) {
        const hay = [
          p.name.en,
          p.name.bm,
          p.name.zh,
          p.description.en,
          p.description.bm,
          p.description.zh,
          merchant.merchant_name,
          outlet.outlet_name,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => {
      const outlet = outletMap.get(p.outlet_id)!;
      const merchant = merchantMap.get(p.merchant_id)!;
      return {
        ...p,
        merchant_name: merchant.merchant_name,
        outlet_name: outlet.outlet_name,
        area_label: outlet.area_label,
        fulfillment_modes: outlet.fulfillment_modes,
        is_open: outlet.is_open,
        accepting_inquiries: outlet.accepting_inquiries,
        catalog_version: outlet.catalog_version,
      };
    });

  return {
    towns: snapshot.towns,
    categories: snapshot.categories,
    collections: snapshot.collections.filter((c) => normalizeTownId(c.town_id) === townId),
    merchantCards,
    products,
    source: snapshot.source,
    liveSyncError: snapshot.liveSyncError,
  };
}

export async function getOutletCatalog(merchantId: string, outletId?: string) {
  if (isLiveMode()) {
    // Ensure Batu Pahat live discovery has been swept at least once
    let found = discoveryCache.findOutlet(merchantId, outletId);
    if (!found) {
      await loadLiveCatalogSnapshot("batu_pahat", false);
      found = discoveryCache.findOutlet(merchantId, outletId);
    }
    if (!found) {
      return null;
    }

    const catSnapshot = await syncLiveOutletCatalog(found.merchant, found.outlet);
    if (!catSnapshot) {
      return null;
    }

    const outletWithVersion: Outlet = {
      ...found.outlet,
      catalog_version: catSnapshot.catalogVersion,
    };

    return {
      merchant: found.merchant,
      outlet: outletWithVersion,
      outlets: [outletWithVersion],
      products: catSnapshot.products,
      towns: SEED_TOWNS,
      source: "live" as const,
    };
  }

  const snapshot = await loadCatalogSnapshot("batu_pahat");
  const merchant = snapshot.merchants.find((m) => m.id === merchantId || m.slug === merchantId);
  if (!merchant) return null;

  const merchantOutlets = snapshot.outlets.filter((o) => o.merchant_id === merchant.id);
  const outlet =
    (outletId ? merchantOutlets.find((o) => o.id === outletId) : undefined) || merchantOutlets[0];
  if (!outlet) return null;

  const products = snapshot.products
    .filter((p) => p.outlet_id === outlet.id)
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    merchant,
    outlet,
    outlets: merchantOutlets,
    products,
    towns: snapshot.towns,
    source: snapshot.source,
  };
}
