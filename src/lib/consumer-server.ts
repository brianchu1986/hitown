import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCatalogData, getOutletCatalog } from "@/lib/catalog";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import { normalizeTownId } from "@/lib/pricing";
import { isPostalParentOnlyTownId } from "@/lib/town-compatibility";
import type { MarketplaceCompatibility, MerchantOutletCard, ProductWithOutlet, Town } from "@/types/hitown";

// ============================================================================
// 1. Strict Auth Redirect Guard (Same-Origin + Explicit Internal Allowlist)
// ============================================================================

export const ALLOWED_AUTH_REDIRECT_PATHS = new Set<string>([
  "/",
  "/me",
  "/explore",
  "/deals",
  "/requests",
  "/become-a-merchant",
]);

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * Resolves a caller-supplied `next` parameter into a guaranteed safe,
 * exact same-origin URL whose pathname is on the explicit internal allowlist.
 *
 * Rejects:
 * - external origins (`https://evil.com`, `http://...`, `javascript:...`)
 * - protocol-relative paths (`//evil.com`, `/%2f%2fevil.com`)
 * - raw or URL-encoded backslashes (`/\evil.com`, `/%5cevil.com`)
 * - userinfo tricks (`/@evil.com`, `/me@evil.com`)
 * - malformed percent-encoding, control characters, or non-allowlisted paths
 *
 * Always falls back safely to `${requestOrigin}/me`.
 */
export function resolveSafeAuthRedirect(
  rawNext: string | null | undefined,
  requestOrigin: string
): URL {
  const originUrl = new URL(requestOrigin);
  const fallback = new URL("/me", originUrl.origin);

  if (typeof rawNext !== "string") {
    return fallback;
  }

  const trimmed = rawNext.trim();
  if (!trimmed || trimmed.length > 512) {
    return fallback;
  }

  if (
    CONTROL_CHAR_REGEX.test(trimmed) ||
    trimmed.includes("\\") ||
    /%5c/i.test(trimmed) ||
    trimmed.includes("@") ||
    /%40/i.test(trimmed) ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("://")
  ) {
    return fallback;
  }

  // Decode up to 2 passes to catch double-encoded backslash / slash / scheme tricks
  let decoded = trimmed;
  for (let i = 0; i < 2; i++) {
    try {
      const nextDecoded = decodeURIComponent(decoded);
      if (nextDecoded === decoded) break;
      decoded = nextDecoded;
    } catch {
      return fallback;
    }
    if (
      CONTROL_CHAR_REGEX.test(decoded) ||
      decoded.includes("\\") ||
      decoded.includes("@") ||
      decoded.startsWith("//") ||
      decoded.includes("://")
    ) {
      return fallback;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, originUrl.origin);
  } catch {
    return fallback;
  }

  if (parsed.origin !== originUrl.origin) {
    return fallback;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return fallback;
  }

  // Normalize trailing slash (except root "/") before allowlist check
  const normalizedPathname =
    parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
      ? parsed.pathname.slice(0, -1)
      : parsed.pathname;

  if (!ALLOWED_AUTH_REDIRECT_PATHS.has(normalizedPathname)) {
    return fallback;
  }

  const safeTarget = new URL(normalizedPathname, originUrl.origin);
  parsed.searchParams.forEach((value, key) => {
    if (!CONTROL_CHAR_REGEX.test(key) && !CONTROL_CHAR_REGEX.test(value)) {
      safeTarget.searchParams.append(key, value);
    }
  });

  return safeTarget;
}

// ============================================================================
// 2. Canonical Deterministic Payload Hashing for Sync Operation Idempotency
// ============================================================================

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const val = record[key];
    if (val !== undefined) {
      sorted[key] = canonicalizeValue(val);
    }
  }
  return sorted;
}

/**
 * Produces a deterministic SHA-256 hex digest over `(opType, payload)` regardless
 * of JSON key ordering. Used by `hitown_apply_consumer_sync_batch` to treat exact
 * retries as idempotent no-ops while rejecting conflicting reuse of an `operation_id`.
 */
export function computeSyncOperationPayloadHash(
  opType: string,
  payload: unknown
): string {
  const canonical = JSON.stringify(canonicalizeValue(payload ?? {}));
  return crypto
    .createHash("sha256")
    .update(`${opType}:${canonical}`)
    .digest("hex");
}

// ============================================================================
// 3. Dynamic Authoritative Town Validation & `public.towns` Sync
// ============================================================================

const VALID_TOWN_SLUG_REGEX = /^[a-z0-9_]{2,60}$/;

export interface TownValidationDeps {
  getTownsFromConfig?: () => Promise<Town[]>;
  getCompatibility?: () => Promise<MarketplaceCompatibility | null | undefined>;
  serviceClient?: SupabaseClient | null;
}

export interface AuthoritativeTownResult {
  valid: boolean;
  townId: string | null;
  town?: Town;
  postalParentId?: string | null;
  error?: string;
}

/**
 * Dynamically validates a `town_id` against authoritative Niaga AI marketplace
 * configuration (`getMarketplaceConfig()`) AND `public.towns`.
 *
 * - Never relies solely on a static hardcoded list (supports towns added later in HT-M01).
 * - Rejects postal-parent-only starter references (`kampung_raja_phg`, `kampung_raja_trg`,
 *   `cheras_kl`, `kepong`, `bangsar`) as new active destinations instead of silently converting them.
 * - If a town is authoritative in marketplace config but missing from `public.towns`,
 *   upserts it dynamically via `service_role` so PostgreSQL FKs succeed cleanly.
 * - Never silently remaps unknown/fabricated town IDs to `batu_pahat`.
 */
export async function resolveAuthoritativeTown(
  rawTownId: unknown,
  deps?: TownValidationDeps
): Promise<AuthoritativeTownResult> {
  if (typeof rawTownId !== "string" || !rawTownId.trim()) {
    return { valid: false, townId: null, error: "Town ID is required" };
  }

  const normalized = normalizeTownId(rawTownId);
  if (!VALID_TOWN_SLUG_REGEX.test(normalized)) {
    return { valid: false, townId: null, error: `Invalid town ID format: ${normalized}` };
  }

  let townsFromConfig: Town[];
  let compatibility: MarketplaceCompatibility | null | undefined;
  if (deps?.getTownsFromConfig) {
    townsFromConfig = await deps.getTownsFromConfig();
    compatibility = deps.getCompatibility ? await deps.getCompatibility() : null;
  } else {
    const config = await getMarketplaceConfig();
    townsFromConfig = config.towns;
    compatibility = config.compatibility;
  }

  const configMatch = townsFromConfig.find(
    (t) => normalizeTownId(t.id) === normalized
  );

  if (configMatch) {
    // Ensure newly introduced authoritative towns exist in `public.towns` for FK integrity
    if (deps?.serviceClient) {
      const { error: upsertErr } = await deps.serviceClient.from("towns").upsert(
        {
          id: normalized,
          name_en: configMatch.name.en,
          name_bm: configMatch.name.bm || configMatch.name.en,
          name_zh: configMatch.name.zh || configMatch.name.en,
          state: configMatch.state || "Malaysia",
          is_active: configMatch.status === "active",
          is_coming_soon: configMatch.status === "coming_soon",
          sort_order: configMatch.sort_order ?? 999,
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
      if (upsertErr) {
        // Check if row already exists (e.g., race or limited columns)
        const { data: existingRow } = await deps.serviceClient
          .from("towns")
          .select("id")
          .eq("id", normalized)
          .maybeSingle();
        if (!existingRow) {
          return {
            valid: false,
            townId: null,
            error: `Unable to ensure authoritative town ${normalized} in database`,
          };
        }
      }
    }
    return { valid: true, townId: normalized, town: configMatch };
  }

  // Never silently convert postal-parent-only starter references into active marketplace destinations
  if (isPostalParentOnlyTownId(normalized, compatibility)) {
    const parentId = compatibility?.town_ids?.[normalized]?.postal_parent_id ?? null;
    return {
      valid: false,
      townId: null,
      postalParentId: parentId,
      error: `Postal-parent-only starter reference requires explicit town selection: ${normalized}`,
    };
  }

  // Fallback check: town may already exist directly in `public.towns`
  if (deps?.serviceClient) {
    const { data: dbTown } = await deps.serviceClient
      .from("towns")
      .select("id")
      .eq("id", normalized)
      .maybeSingle();
    if (dbTown?.id) {
      return { valid: true, townId: normalized };
    }
  }

  return {
    valid: false,
    townId: null,
    error: `Unsupported or unknown town_id: ${normalized}`,
  };
}

// ============================================================================
// 4. Server-Authoritative Marketplace Entity Verification for Gamification
// ============================================================================

export interface SyncOpInput {
  operation_id: string;
  op_type: string;
  client_timestamp?: string;
  payload?: Record<string, unknown>;
}

export interface VerifiedProgressionEvent {
  operation_id: string;
  event_kind: "verified_outlet_visit" | "verified_item_view" | "verified_favourite";
  town_id: string;
  merchant_id: string;
  outlet_id: string;
  item_id?: string;
  category_id?: string;
  observed_at: string;
}

export interface CatalogLookupDeps {
  getTownCatalog?: (townId: string) => Promise<{
    merchantCards: MerchantOutletCard[];
    products: ProductWithOutlet[];
  }>;
  getOutletProducts?: (
    merchantId: string,
    outletId: string
  ) => Promise<{
    merchantId: string;
    outletId: string;
    townId: string;
    categoryId?: string;
    productIds: string[];
  } | null>;
}

/**
 * Validates candidate exploration and favourite operations against real Hi!Town
 * marketplace catalog entities before allowing the server-authoritative SQL RPC
 * to award Town Passport stamps, milestones, or Explorer XP.
 *
 * Security guarantees:
 * - Fabricated merchant/outlet/product IDs produce ZERO verified events.
 * - Client-supplied `explorer_by_town`, `unlocked_milestones`, `explorer_xp`,
 *   and `legacy_visited_outlet_ids` are NEVER accepted as verified progression.
 * - Authoritative `town_id` and `merchant_id` are taken from the real catalog
 *   record rather than trusting client payload strings.
 */
export async function verifyMarketplaceExplorationEvents(
  operations: SyncOpInput[],
  deps?: CatalogLookupDeps
): Promise<VerifiedProgressionEvent[]> {
  const candidateOps = operations.filter(
    (op) =>
      op.op_type === "recent_outlet_add" ||
      op.op_type === "recent_product_add" ||
      op.op_type === "fav_merchant_add" ||
      op.op_type === "fav_product_add"
  );

  if (candidateOps.length === 0) {
    return [];
  }

  const townsToLoad = new Set<string>();
  for (const op of candidateOps) {
    const rawTown = op.payload?.town_id;
    if (typeof rawTown === "string" && rawTown.trim()) {
      townsToLoad.add(normalizeTownId(rawTown));
    }
  }

  const catalogByTown = new Map<
    string,
    {
      outletsById: Map<string, { merchantId: string; townId: string; categoryId?: string }>;
      productsByKey: Map<
        string,
        { merchantId: string; outletId: string; townId: string; categoryId?: string }
      >;
    }
  >();

  const loadTown = async (townId: string) => {
    if (catalogByTown.has(townId)) {
      return catalogByTown.get(townId)!;
    }
    const outletsById = new Map<
      string,
      { merchantId: string; townId: string; categoryId?: string }
    >();
    const productsByKey = new Map<
      string,
      { merchantId: string; outletId: string; townId: string; categoryId?: string }
    >();

    try {
      const cat = deps?.getTownCatalog
        ? await deps.getTownCatalog(townId)
        : await getCatalogData({ townId, limit: 100 });

      for (const card of cat.merchantCards || []) {
        outletsById.set(card.outlet.id, {
          merchantId: card.merchant.id,
          townId: normalizeTownId(card.outlet.town_id),
          categoryId: card.merchant.category_id?.trim() || undefined,
        });
      }
      for (const prod of cat.products || []) {
        const outletCat = outletsById.get(prod.outlet_id)?.categoryId;
        productsByKey.set(`${prod.outlet_id}::${prod.id}`, {
          merchantId: prod.merchant_id,
          outletId: prod.outlet_id,
          townId: normalizeTownId(prod.town_id),
          categoryId: prod.category_id?.trim() || outletCat || undefined,
        });
      }
    } catch {
      // Fail closed: if catalog verification cannot confirm an entity, emit no verified XP
    }

    const entry = { outletsById, productsByKey };
    catalogByTown.set(townId, entry);
    return entry;
  };

  await Promise.all(Array.from(townsToLoad).map((tid) => loadTown(tid)));

  const outletDetailCache = new Map<
    string,
    {
      merchantId: string;
      outletId: string;
      townId: string;
      categoryId?: string;
      productIds: Set<string>;
    } | null
  >();

  const loadOutletProducts = async (merchantId: string, outletId: string) => {
    const key = `${merchantId}::${outletId}`;
    if (outletDetailCache.has(key)) {
      return outletDetailCache.get(key) ?? null;
    }
    try {
      if (deps?.getOutletProducts) {
        const res = await deps.getOutletProducts(merchantId, outletId);
        const entry = res
          ? {
              merchantId: res.merchantId,
              outletId: res.outletId,
              townId: normalizeTownId(res.townId),
              categoryId: res.categoryId?.trim() || undefined,
              productIds: new Set(res.productIds),
            }
          : null;
        outletDetailCache.set(key, entry);
        return entry;
      }

      const detail = await getOutletCatalog(merchantId, outletId);
      const entry = detail
        ? {
            merchantId: detail.merchant.id,
            outletId: detail.outlet.id,
            townId: normalizeTownId(detail.outlet.town_id),
            categoryId: detail.merchant.category_id?.trim() || undefined,
            productIds: new Set(detail.products.map((p) => p.id)),
          }
        : null;
      outletDetailCache.set(key, entry);
      return entry;
    } catch {
      outletDetailCache.set(key, null);
      return null;
    }
  };

  const verified: VerifiedProgressionEvent[] = [];
  const seenKeys = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const op of candidateOps) {
    const payload = op.payload || {};
    // Untrusted historical guest localStorage imports never earn retroactive official game progression
    if (payload.from_guest_import === true) continue;
    const rawTown = typeof payload.town_id === "string" ? normalizeTownId(payload.town_id) : "";
    const outletId = typeof payload.outlet_id === "string" ? payload.outlet_id.trim() : "";
    const merchantId = typeof payload.merchant_id === "string" ? payload.merchant_id.trim() : "";
    const itemId = typeof payload.item_id === "string" ? payload.item_id.trim() : "";
    const observedAt =
      typeof op.client_timestamp === "string" && Number.isFinite(Date.parse(op.client_timestamp))
        ? op.client_timestamp
        : nowIso;

    if (!rawTown || !outletId) continue;
    const townCatalog = catalogByTown.get(rawTown);
    if (!townCatalog) continue;

    if (op.op_type === "recent_outlet_add") {
      const matchedOutlet = townCatalog.outletsById.get(outletId);
      if (!matchedOutlet) continue;
      if (merchantId && merchantId !== matchedOutlet.merchantId && merchantId !== outletId) {
        continue;
      }
      const dedupeKey = `outlet:${op.operation_id}:${matchedOutlet.townId}:${outletId}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        verified.push({
          operation_id: op.operation_id,
          event_kind: "verified_outlet_visit",
          town_id: matchedOutlet.townId,
          merchant_id: matchedOutlet.merchantId,
          outlet_id: outletId,
          ...(matchedOutlet.categoryId ? { category_id: matchedOutlet.categoryId } : {}),
          observed_at: observedAt,
        });
      }
    } else if (op.op_type === "recent_product_add" && itemId) {
      let matched = townCatalog.productsByKey.get(`${outletId}::${itemId}`);
      if (!matched) {
        const outletMatch = townCatalog.outletsById.get(outletId);
        if (outletMatch) {
          const detail = await loadOutletProducts(outletMatch.merchantId, outletId);
          if (detail && detail.productIds.has(itemId)) {
            matched = {
              merchantId: detail.merchantId,
              outletId: detail.outletId,
              townId: detail.townId,
              categoryId: detail.categoryId || outletMatch.categoryId,
            };
          }
        }
      }
      if (!matched) continue;
      if (merchantId && merchantId !== matched.merchantId) continue;

      const dedupeKey = `item:${op.operation_id}:${matched.townId}:${outletId}:${itemId}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        verified.push({
          operation_id: op.operation_id,
          event_kind: "verified_item_view",
          town_id: matched.townId,
          merchant_id: matched.merchantId,
          outlet_id: outletId,
          item_id: itemId,
          ...(matched.categoryId ? { category_id: matched.categoryId } : {}),
          observed_at: observedAt,
        });
      }
    } else if (op.op_type === "fav_merchant_add") {
      const matchedOutlet = townCatalog.outletsById.get(outletId);
      if (!matchedOutlet) continue;
      if (merchantId && merchantId !== matchedOutlet.merchantId) continue;

      const dedupeKey = `fav_m:${op.operation_id}:${matchedOutlet.merchantId}:${outletId}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        verified.push({
          operation_id: op.operation_id,
          event_kind: "verified_favourite",
          town_id: matchedOutlet.townId,
          merchant_id: matchedOutlet.merchantId,
          outlet_id: outletId,
          ...(matchedOutlet.categoryId ? { category_id: matchedOutlet.categoryId } : {}),
          observed_at: observedAt,
        });
      }
    } else if (op.op_type === "fav_product_add" && itemId) {
      let matched = townCatalog.productsByKey.get(`${outletId}::${itemId}`);
      if (!matched) {
        const outletMatch = townCatalog.outletsById.get(outletId);
        if (outletMatch) {
          const detail = await loadOutletProducts(outletMatch.merchantId, outletId);
          if (detail && detail.productIds.has(itemId)) {
            matched = {
              merchantId: detail.merchantId,
              outletId: detail.outletId,
              townId: detail.townId,
              categoryId: detail.categoryId || outletMatch.categoryId,
            };
          }
        }
      }
      if (!matched) continue;
      if (merchantId && merchantId !== matched.merchantId) continue;

      const dedupeKey = `fav_p:${op.operation_id}:${outletId}:${itemId}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        verified.push({
          operation_id: op.operation_id,
          event_kind: "verified_favourite",
          town_id: matched.townId,
          merchant_id: matched.merchantId,
          outlet_id: outletId,
          item_id: itemId,
          ...(matched.categoryId ? { category_id: matched.categoryId } : {}),
          observed_at: observedAt,
        });
      }
    }
  }

  return verified;
}

export function isMissingConsumerSchemaError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = error.code || "";
  const msg = (error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST202" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the function") ||
    msg.includes("schema cache")
  );
}
