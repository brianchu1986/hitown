import {
  BASELINE_MALAYSIA_TOWNS,
  findStateByCodeOrSlug,
  MALAYSIA_STATES,
} from "@/data/malaysia-locations";
import {
  DEFAULT_MARKETPLACE_CATEGORIES,
  isValidHexColor,
  normalizeCategorySlug,
  sortMarketplaceCategoriesWithEventsLast,
} from "@/lib/marketplace-categories";
import {
  fetchCompleteMarketplaceConfig,
  fetchGatewayMarketplaceConfig,
  isLiveMode,
  type GatewayMarketplaceConfigResult,
  type NiagaMarketplaceConfigResponse,
} from "@/lib/niaga-client";
import { normalizeTownId } from "@/lib/pricing";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import type {
  Category,
  LocalizedText,
  MalaysiaState,
  MarketplaceCompatibility,
  MarketplaceConfigSnapshot,
  MarketplaceFreePlanOffer,
  Town,
  TownCompatibilityEntry,
  TownStatus,
} from "@/types/hitown";

export const MARKETPLACE_CONFIG_REFRESH_MS = 5 * 60 * 1000; // 5 minutes
export const MARKETPLACE_CONFIG_MAX_STALE_MS = 15 * 60 * 1000; // 15 minutes
export const MARKETPLACE_CONFIG_SYNC_KEY = "marketplace_config";
export const MARKETPLACE_CONFIG_SCHEMA_VERSION = 2;

/**
 * Explicit production switch enforcing authoritative Niaga AI marketplace configuration.
 *
 * - `"false"` (default pre-HT-M01): allows starter baseline fallback when authoritative
 *   config has never been observed yet (e.g. while HT-M01 returns 404).
 * - `"true"` (production post-HT-M01 activation): cold Worker starts MUST fail closed if
 *   both Supabase storage and Niaga AI are simultaneously unavailable, ensuring suspended
 *   towns or disabled categories can NEVER be reactivated through baseline fallback.
 */
export function isAuthoritativeConfigRequired(): boolean {
  return process.env.HITOWN_REQUIRE_AUTHORITATIVE_CONFIG === "true";
}

export class MarketplaceConfigPersistenceError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "MarketplaceConfigPersistenceError";
    this.code = code;
  }
}

export interface MarketplaceConfigPersistenceAdapter {
  load(): Promise<MarketplaceConfigSnapshot | null>;
  save(snapshot: MarketplaceConfigSnapshot): Promise<void>;
  touchValidatedAt(validatedAtIso: string, configVersion: string): Promise<void>;
}

function parseLocalizedText(raw: unknown, fallbackText: string): LocalizedText {
  if (typeof raw === "string" && raw.trim()) {
    const clean = raw.trim();
    return { en: clean, bm: clean, zh: clean };
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const en =
      (typeof obj.en === "string" && obj.en.trim()) ||
      (typeof obj.ms === "string" && obj.ms.trim()) ||
      (typeof obj.bm === "string" && obj.bm.trim()) ||
      fallbackText;
    const bm =
      (typeof obj.bm === "string" && obj.bm.trim()) ||
      (typeof obj.ms === "string" && obj.ms.trim()) ||
      en;
    const zh = (typeof obj.zh === "string" && obj.zh.trim()) || en;
    return { en, bm, zh };
  }
  return { en: fallbackText, bm: fallbackText, zh: fallbackText };
}

function normalizeTownStatus(raw: Record<string, unknown>, fallbackStatus: TownStatus): TownStatus {
  const statusStr = typeof raw.status === "string" ? raw.status.trim().toLowerCase() : "";
  if (statusStr === "active" || statusStr === "live") return "active";
  if (statusStr === "coming_soon" || statusStr === "coming-soon" || statusStr === "planned") {
    return "coming_soon";
  }
  if (
    statusStr === "suspended" ||
    statusStr === "paused" ||
    statusStr === "inactive" ||
    statusStr === "disabled"
  ) {
    return "suspended";
  }

  if (typeof raw.is_suspended === "boolean" && raw.is_suspended) {
    return "suspended";
  }
  if (typeof raw.is_coming_soon === "boolean") {
    if (raw.is_coming_soon) return "coming_soon";
    if (raw.is_active === false) return "suspended";
    return "active";
  }
  if (typeof raw.is_active === "boolean") {
    return raw.is_active ? "active" : "suspended";
  }
  return fallbackStatus;
}

/**
 * Strictly validates an optional Niaga AI Free Plan merchant offer.
 *
 * Requirements to display the Free Plan offer on `/become-a-merchant`:
 *  1. `candidate.verified === true` (strict boolean true — never omitted or truthy string)
 *  2. `candidate.enabled !== false`
 *  3. `plan_name` is a non-empty string
 *  4. `monthly_fee_sen === 0` (exact RM0 entry)
 *  5. `max_active_outlets` is a positive integer (>= 1)
 *  6. `commission_rate_pct === 0` (0% marketplace transaction commission)
 *  7. `includes_product_management` and `includes_cashier` are explicit booleans
 *
 * Returns `null` if ANY check fails so unverified or malformed offers are never shown.
 */
export function parseVerifiedFreePlanOffer(
  rawPayload: NiagaMarketplaceConfigResponse
): MarketplaceFreePlanOffer | null {
  const candidate =
    (rawPayload.free_plan_offer &&
    typeof rawPayload.free_plan_offer === "object" &&
    !Array.isArray(rawPayload.free_plan_offer)
      ? rawPayload.free_plan_offer
      : null) ||
    (rawPayload.merchant_onboarding &&
    typeof rawPayload.merchant_onboarding === "object" &&
    !Array.isArray(rawPayload.merchant_onboarding) &&
    typeof (rawPayload.merchant_onboarding as Record<string, unknown>).free_plan === "object" &&
    (rawPayload.merchant_onboarding as Record<string, unknown>).free_plan !== null &&
    !Array.isArray((rawPayload.merchant_onboarding as Record<string, unknown>).free_plan)
      ? ((rawPayload.merchant_onboarding as Record<string, unknown>).free_plan as Record<
          string,
          unknown
        >)
      : null);

  if (!candidate) return null;
  if (candidate.verified !== true) return null;
  if (candidate.enabled === false) return null;

  const planName = typeof candidate.plan_name === "string" ? candidate.plan_name.trim() : "";
  if (!planName) return null;

  if (
    typeof candidate.monthly_fee_sen !== "number" ||
    !Number.isFinite(candidate.monthly_fee_sen) ||
    candidate.monthly_fee_sen !== 0
  ) {
    return null;
  }

  if (
    typeof candidate.max_active_outlets !== "number" ||
    !Number.isInteger(candidate.max_active_outlets) ||
    candidate.max_active_outlets < 1
  ) {
    return null;
  }

  if (
    typeof candidate.commission_rate_pct !== "number" ||
    !Number.isFinite(candidate.commission_rate_pct) ||
    candidate.commission_rate_pct !== 0
  ) {
    return null;
  }

  if (
    typeof candidate.includes_product_management !== "boolean" ||
    typeof candidate.includes_cashier !== "boolean"
  ) {
    return null;
  }

  if (
    candidate.includes_direct_ordering !== undefined &&
    typeof candidate.includes_direct_ordering !== "boolean"
  ) {
    return null;
  }

  return {
    verified: true,
    plan_name: planName,
    monthly_fee_sen: 0,
    max_active_outlets: candidate.max_active_outlets,
    includes_product_management: candidate.includes_product_management,
    includes_cashier: candidate.includes_cashier,
    ...(typeof candidate.includes_direct_ordering === "boolean"
      ? { includes_direct_ordering: candidate.includes_direct_ordering }
      : {}),
    commission_rate_pct: 0,
    summary: candidate.summary ? parseLocalizedText(candidate.summary, "") : undefined,
  };
}

function parseCompatibility(
  raw: unknown
): MarketplaceCompatibility | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const townIds: Record<string, TownCompatibilityEntry> = {};
  const categoryIds: Record<string, string> = {};

  if (obj.town_ids && typeof obj.town_ids === "object" && !Array.isArray(obj.town_ids)) {
    for (const [rawKey, rawVal] of Object.entries(obj.town_ids as Record<string, unknown>)) {
      const key = normalizeTownId(rawKey);
      if (!key || !rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
      const entry = rawVal as Record<string, unknown>;
      const mappedTownId =
        typeof entry.town_id === "string" && entry.town_id.trim()
          ? normalizeTownId(entry.town_id)
          : null;
      const mappedParentId =
        typeof entry.postal_parent_id === "string" && entry.postal_parent_id.trim()
          ? normalizeTownId(entry.postal_parent_id)
          : null;
      townIds[key] = {
        town_id: mappedTownId,
        postal_parent_id: mappedParentId,
      };
    }
  }

  if (
    obj.category_ids &&
    typeof obj.category_ids === "object" &&
    !Array.isArray(obj.category_ids)
  ) {
    for (const [rawKey, rawVal] of Object.entries(obj.category_ids as Record<string, unknown>)) {
      const key = normalizeCategorySlug(rawKey);
      const val = typeof rawVal === "string" ? normalizeCategorySlug(rawVal) : "";
      if (key && val) {
        categoryIds[key] = val;
      }
    }
  }

  if (Object.keys(townIds).length === 0 && Object.keys(categoryIds).length === 0) {
    return null;
  }
  return { town_ids: townIds, category_ids: categoryIds };
}

/**
 * Validates that an upstream Niaga AI marketplace configuration payload is complete
 * and structurally valid before activating or persisting it over an existing snapshot.
 */
export function validateAuthoritativeMarketplacePayload(
  payload: NiagaMarketplaceConfigResponse
): { valid: true } | { valid: false; reason: string } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, reason: "Payload must be a JSON object." };
  }

  if (payload.next_cursor !== null && payload.next_cursor !== undefined) {
    return {
      valid: false,
      reason: "Partial marketplace configuration page cannot be activated before full scan.",
    };
  }

  if (!Array.isArray(payload.towns) || payload.towns.length === 0) {
    return { valid: false, reason: "Authoritative marketplace configuration has no towns." };
  }

  const validTownCount = payload.towns.filter((rawTown) => {
    if (!rawTown || typeof rawTown !== "object" || Array.isArray(rawTown)) return false;
    const rawId =
      (typeof rawTown.id === "string" && rawTown.id.trim()) ||
      (typeof rawTown.town_id === "string" && rawTown.town_id.trim()) ||
      "";
    return rawId.length > 0;
  }).length;

  if (validTownCount === 0) {
    return { valid: false, reason: "Authoritative marketplace configuration towns are malformed." };
  }

  if (payload.states !== undefined && (!Array.isArray(payload.states) || payload.states.length === 0)) {
    return { valid: false, reason: "Authoritative marketplace configuration states are empty." };
  }

  return { valid: true };
}

/**
 * Normalizes a Niaga AI `GET /v1/hitown/marketplace-config` payload into Hi!Town's
 * nationwide states, towns, authoritative dynamic marketplace categories, and compatibility maps.
 *
 * - Always preserves all 13 Malaysian states + 3 Federal Territories.
 * - When authoritative `payload.towns` is present, builds the town list EXCLUSIVELY from
 *   Niaga AI's payload (NEVER merging obsolete starter/baseline towns or inventing coordinates).
 * - Live town status (`active`, `coming_soon`, `suspended`) ALWAYS overrides starter baseline status.
 * - Authoritative `categories` (including empty `[]` or fully deactivated registries) NEVER
 *   silently restore default categories. Both active and deactivated records are tracked in
 *   `all_categories` so DB sync preserves stable IDs and foreign keys cleanly.
 */
export function normalizeMarketplaceConfig(
  payload: NiagaMarketplaceConfigResponse,
  options: {
    etag?: string | null;
    source: MarketplaceConfigSnapshot["source"];
    authoritative?: boolean;
    nowIso?: string;
    lastValidatedAtIso?: string;
  }
): MarketplaceConfigSnapshot {
  const nowIso = options.nowIso || new Date().toISOString();
  const lastValidatedAt = options.lastValidatedAtIso || nowIso;
  const authoritative = options.authoritative ?? options.source !== "baseline_fallback";
  const configVersion =
    (typeof payload.config_version === "string" && payload.config_version.trim()) ||
    (typeof payload.version === "string" && payload.version.trim()) ||
    `cfg_${nowIso.slice(0, 10).replace(/-/g, "")}`;

  // 1. States: start with authoritative 13 states + 3 FTs, apply any label/order updates
  const statesMap = new Map<string, MalaysiaState>(
    MALAYSIA_STATES.map((s) => [s.code.toUpperCase(), { ...s }])
  );

  if (Array.isArray(payload.states)) {
    for (const rawState of payload.states) {
      if (!rawState || typeof rawState !== "object") continue;
      const codeRaw =
        (typeof rawState.code === "string" && rawState.code) ||
        (typeof rawState.state_code === "string" && rawState.state_code) ||
        "";
      const slugRaw =
        (typeof rawState.slug === "string" && rawState.slug) ||
        (typeof rawState.id === "string" && rawState.id) ||
        undefined;
      const existing = findStateByCodeOrSlug(codeRaw || slugRaw, MALAYSIA_STATES);
      if (existing) {
        const current = statesMap.get(existing.code) || { ...existing };
        const rawStateName = rawState.name ?? rawState.names;
        statesMap.set(existing.code, {
          ...current,
          name: rawStateName
            ? parseLocalizedText(rawStateName, current.name.en)
            : current.name,
          is_federal_territory:
            typeof rawState.federal_territory === "boolean"
              ? rawState.federal_territory
              : current.is_federal_territory,
          sort_order:
            typeof rawState.sort_order === "number" ? rawState.sort_order : current.sort_order,
        });
      }
    }
  }
  const states = Array.from(statesMap.values()).sort((a, b) => a.sort_order - b.sort_order);

  // 2. Towns:
  // When authoritative `payload.towns` is supplied, construct exclusively from upstream towns
  // (NEVER pre-seeding obsolete baseline towns and NEVER restoring unverified baseline coordinates).
  const baselineById = new Map<string, Town>(
    BASELINE_MALAYSIA_TOWNS.map((t) => [normalizeTownId(t.id), t])
  );
  const townsMap = new Map<string, Town>(
    Array.isArray(payload.towns) && authoritative
      ? []
      : BASELINE_MALAYSIA_TOWNS.map((t) => [normalizeTownId(t.id), { ...t }])
  );

  if (Array.isArray(payload.towns)) {
    let dynamicOrder = authoritative ? 1 : BASELINE_MALAYSIA_TOWNS.length + 1;
    for (const rawTown of payload.towns) {
      if (!rawTown || typeof rawTown !== "object") continue;
      const rawId =
        (typeof rawTown.id === "string" && rawTown.id) ||
        (typeof rawTown.town_id === "string" && rawTown.town_id) ||
        "";
      if (!rawId.trim()) continue;
      const townId = normalizeTownId(rawId);
      const baseline = baselineById.get(townId);

      const stateObj =
        findStateByCodeOrSlug(
          (typeof rawTown.state_code === "string" && rawTown.state_code) ||
            (typeof rawTown.state_id === "string" && rawTown.state_id) ||
            (typeof rawTown.state_slug === "string" && rawTown.state_slug) ||
            (typeof rawTown.state === "string" && rawTown.state) ||
            baseline?.state_code,
          states
        ) || states[0];

      const status = normalizeTownStatus(rawTown, authoritative ? "coming_soon" : baseline?.status ?? "coming_soon");
      const fallbackName =
        baseline?.name.en ||
        townId
          .split("_")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ");

      const postcodes = Array.isArray(rawTown.postcodes)
        ? Array.from(
            new Set(
              rawTown.postcodes
                .filter((p): p is string => typeof p === "string" && /^\d{5}$/.test(p.trim()))
                .map((p) => p.trim())
            )
          )
        : authoritative
        ? []
        : baseline?.postcodes;

      const rawCoords =
        rawTown.coordinates && typeof rawTown.coordinates === "object" && !Array.isArray(rawTown.coordinates)
          ? (rawTown.coordinates as Record<string, unknown>)
          : null;

      let centerLat: number | null | undefined;
      let centerLng: number | null | undefined;
      if (typeof rawTown.center_lat === "number" && Number.isFinite(rawTown.center_lat)) {
        centerLat = rawTown.center_lat;
      } else if (typeof rawTown.latitude === "number" && Number.isFinite(rawTown.latitude)) {
        centerLat = rawTown.latitude;
      } else if (rawCoords && typeof rawCoords.latitude === "number" && Number.isFinite(rawCoords.latitude)) {
        centerLat = rawCoords.latitude;
      } else if (authoritative || rawTown.center_lat === null || rawTown.coordinates === null) {
        centerLat = null;
      } else {
        centerLat = baseline?.center_lat;
      }

      if (typeof rawTown.center_lng === "number" && Number.isFinite(rawTown.center_lng)) {
        centerLng = rawTown.center_lng;
      } else if (typeof rawTown.longitude === "number" && Number.isFinite(rawTown.longitude)) {
        centerLng = rawTown.longitude;
      } else if (rawCoords && typeof rawCoords.longitude === "number" && Number.isFinite(rawCoords.longitude)) {
        centerLng = rawCoords.longitude;
      } else if (authoritative || rawTown.center_lng === null || rawTown.coordinates === null) {
        centerLng = null;
      } else {
        centerLng = baseline?.center_lng;
      }

      const rawTownName = rawTown.name ?? rawTown.names;
      const district =
        typeof rawTown.district === "string" && rawTown.district.trim()
          ? rawTown.district.trim()
          : null;
      const aliases = Array.isArray(rawTown.aliases)
        ? Array.from(
            new Set(
              rawTown.aliases
                .filter((a): a is string => typeof a === "string" && a.trim().length > 0)
                .map((a) => a.trim())
            )
          )
        : [];

      townsMap.set(townId, {
        id: townId,
        name: rawTownName
          ? parseLocalizedText(rawTownName, fallbackName)
          : baseline?.name || parseLocalizedText(fallbackName, fallbackName),
        state:
          (typeof rawTown.state === "string" && rawTown.state.trim()) ||
          stateObj.name.en,
        state_code: stateObj.code,
        state_slug: stateObj.slug,
        status,
        is_active: status === "active",
        is_coming_soon: status === "coming_soon",
        sort_order:
          typeof rawTown.sort_order === "number"
            ? rawTown.sort_order
            : authoritative
            ? dynamicOrder++
            : baseline?.sort_order ?? dynamicOrder++,
        district,
        aliases,
        postcodes,
        center_lat: centerLat,
        center_lng: centerLng,
      });
    }
  }

  const towns = Array.from(townsMap.values()).sort((a, b) => {
    if (a.status === "active" && b.status !== "active") return -1;
    if (b.status === "active" && a.status !== "active") return 1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.name.en.localeCompare(b.name.en);
  });

  // 3. Authoritative Dynamic Marketplace Business Categories:
  // If `payload.categories` is an array (including `[]` or all deactivated), treat it strictly
  // as authoritative — NEVER silently restore DEFAULT_MARKETPLACE_CATEGORIES!
  let allCategories: Category[];
  let activeCategories: Category[];

  if (Array.isArray(payload.categories)) {
    const baselineCatById = new Map<string, Category>(
      DEFAULT_MARKETPLACE_CATEGORIES.map((c) => [c.id, c])
    );
    const deduped = new Map<string, Category>();

    payload.categories.forEach((rawCat, idx) => {
      if (!rawCat || typeof rawCat !== "object") return;
      const rawId =
        (typeof rawCat.id === "string" && rawCat.id) ||
        (typeof rawCat.category_id === "string" && rawCat.category_id) ||
        "";
      const id = normalizeCategorySlug(rawId);
      if (!id) return;

      const isActive =
        typeof rawCat.is_active === "boolean"
          ? rawCat.is_active
          : typeof rawCat.active === "boolean"
          ? rawCat.active
          : typeof rawCat.status === "string"
          ? rawCat.status.toLowerCase() === "active"
          : true;

      const baseline = baselineCatById.get(id) || baselineCatById.get(id.replace(/_/g, "-"));
      const fallbackLabel =
        baseline?.name.en ||
        id
          .split(/[_-]+/)
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ");

      const rawLabel = rawCat.labels ?? rawCat.name ?? rawCat.names;
      const iconRaw =
        (typeof rawCat.icon_key === "string" && rawCat.icon_key.trim()) ||
        (typeof rawCat.icon === "string" && rawCat.icon.trim()) ||
        baseline?.icon_key ||
        "store";

      const accentRaw =
        typeof rawCat.accent_color === "string" && isValidHexColor(rawCat.accent_color)
          ? rawCat.accent_color.trim()
          : baseline?.accent_color || "#003D2B";

      deduped.set(id, {
        id,
        name: parseLocalizedText(rawLabel, fallbackLabel),
        icon_key: iconRaw.toLowerCase(),
        accent_color: accentRaw,
        sort_order:
          typeof rawCat.sort_order === "number" ? rawCat.sort_order : idx + 1,
        is_active: isActive,
      });
    });

    allCategories = sortMarketplaceCategoriesWithEventsLast(Array.from(deduped.values()));
    activeCategories = allCategories.filter((c) => c.is_active !== false);
  } else {
    allCategories = DEFAULT_MARKETPLACE_CATEGORIES.map((c) => ({ ...c, is_active: true }));
    activeCategories = allCategories;
  }

  return {
    schema_version: MARKETPLACE_CONFIG_SCHEMA_VERSION,
    config_version: configVersion,
    source: options.source,
    authoritative,
    is_expired: false,
    etag: options.etag ?? null,
    updated_at:
      (typeof payload.updated_at === "string" && payload.updated_at) || nowIso,
    last_validated_at: lastValidatedAt,
    states,
    towns,
    categories: activeCategories,
    all_categories: allCategories,
    free_plan_offer: parseVerifiedFreePlanOffer(payload),
    compatibility: parseCompatibility(payload.compatibility),
  };
}

export function buildBaselineMarketplaceConfig(nowIso?: string): MarketplaceConfigSnapshot {
  const ts = nowIso || new Date().toISOString();
  return {
    config_version: "baseline_my_v1",
    source: "baseline_fallback",
    authoritative: false,
    is_expired: false,
    etag: null,
    updated_at: ts,
    last_validated_at: ts,
    states: MALAYSIA_STATES,
    towns: BASELINE_MALAYSIA_TOWNS,
    categories: DEFAULT_MARKETPLACE_CATEGORIES,
    all_categories: DEFAULT_MARKETPLACE_CATEGORIES,
    free_plan_offer: null,
  };
}

/**
 * Builds a fail-closed snapshot when authoritative Niaga AI configuration has expired
 * and upstream revalidation is unavailable.
 *
 * Guarantees:
 * - Never falls back to baseline defaults once authoritative config existed.
 * - Suspended towns stay suspended; previously active towns fail closed (`suspended`)
 *   so stale live shopping cannot proceed against expired config.
 * - Disabled or empty authoritative categories stay disabled/empty (never restored).
 * - Preserves the original `last_validated_at` timestamp (never resets freshness).
 * - Clears `free_plan_offer` (`null`) while expired.
 */
export function buildExpiredAuthoritativeSnapshot(
  authSnapshot: MarketplaceConfigSnapshot
): MarketplaceConfigSnapshot {
  return {
    ...authSnapshot,
    source: "authoritative_expired",
    authoritative: true,
    is_expired: true,
    towns: authSnapshot.towns.map((town) =>
      town.status === "active"
        ? {
            ...town,
            status: "suspended",
            is_active: false,
            is_coming_soon: false,
          }
        : { ...town }
    ),
    categories: authSnapshot.categories.filter((c) => c.is_active !== false),
    all_categories: authSnapshot.all_categories,
    free_plan_offer: null,
  };
}

/**
 * Builds a strict fail-closed snapshot when `HITOWN_REQUIRE_AUTHORITATIVE_CONFIG=true`
 * and a cold Worker start encounters simultaneous Supabase + Niaga AI unavailability.
 *
 * Every town is marked `suspended` (`is_active: false`), categories are `[]`, and
 * `free_plan_offer` is `null` so suspended towns or disabled categories can never be
 * silently reactivated via starter baseline fallback.
 */
export function buildFailClosedUnavailableConfig(nowIso?: string): MarketplaceConfigSnapshot {
  const ts = nowIso || new Date().toISOString();
  return {
    config_version: "authoritative_unavailable",
    source: "authoritative_expired",
    authoritative: true,
    is_expired: true,
    etag: null,
    updated_at: ts,
    last_validated_at: new Date(0).toISOString(),
    states: MALAYSIA_STATES,
    towns: BASELINE_MALAYSIA_TOWNS.map((town) => ({
      ...town,
      status: "suspended",
      is_active: false,
      is_coming_soon: false,
    })),
    categories: [],
    all_categories: [],
    free_plan_offer: null,
  };
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return Number.NaN;
  return Date.parse(iso);
}

export class MarketplaceConfigManager {
  private snapshot: MarketplaceConfigSnapshot | null = null;
  private lastValidatedAtMs = 0;
  private lastAuthoritativeSnapshot: MarketplaceConfigSnapshot | null = null;
  private lastAuthoritativeValidatedAtMs = 0;

  clear(): void {
    this.snapshot = null;
    this.lastValidatedAtMs = 0;
    this.lastAuthoritativeSnapshot = null;
    this.lastAuthoritativeValidatedAtMs = 0;
  }

  getCachedSnapshot(nowMs: number = Date.now()): MarketplaceConfigSnapshot | null {
    if (!this.snapshot || this.snapshot.is_expired) return null;
    if (nowMs - this.lastValidatedAtMs > MARKETPLACE_CONFIG_MAX_STALE_MS) {
      return null;
    }
    return this.snapshot;
  }

  needsRefresh(nowMs: number = Date.now()): boolean {
    if (!this.snapshot || this.snapshot.is_expired) return true;
    return nowMs - this.lastValidatedAtMs >= MARKETPLACE_CONFIG_REFRESH_MS;
  }

  async resolveConfig(options?: {
    forceRefresh?: boolean;
    requireAuthoritative?: boolean;
    nowMs?: number;
    fetchConfig?: (params?: { ifNoneMatch?: string }) => Promise<GatewayMarketplaceConfigResult>;
    persistence?: MarketplaceConfigPersistenceAdapter;
    /** Legacy shorthand hooks kept for clean unit-test ergonomics */
    loadPersisted?: () => Promise<MarketplaceConfigSnapshot | null>;
    savePersisted?: (snapshot: MarketplaceConfigSnapshot) => Promise<void>;
    touchValidatedAt?: (validatedAtIso: string, configVersion: string) => Promise<void>;
  }): Promise<MarketplaceConfigSnapshot> {
    const nowMs = options?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const forceRefresh = Boolean(options?.forceRefresh);

    const loadPersisted = options?.persistence
      ? () => options.persistence!.load()
      : options?.loadPersisted;
    const savePersisted = options?.persistence
      ? (snap: MarketplaceConfigSnapshot) => options.persistence!.save(snap)
      : options?.savePersisted;
    const touchValidatedAt = options?.persistence
      ? (iso: string, ver: string) => options.persistence!.touchValidatedAt(iso, ver)
      : options?.touchValidatedAt;

    // 1. Cold-start hydration from persisted storage (WITHOUT resetting freshness timestamp!)
    if (!this.lastAuthoritativeSnapshot && loadPersisted) {
      try {
        const persisted = await loadPersisted();
        if (persisted && persisted.authoritative) {
          const validatedMs = parseTimestampMs(persisted.last_validated_at);
          if (Number.isFinite(validatedMs) && validatedMs > 0) {
            this.lastAuthoritativeSnapshot = {
              ...persisted,
              authoritative: true,
              source: "supabase_cache",
              is_expired: false,
            };
            this.lastAuthoritativeValidatedAtMs = validatedMs;

            // If still within fresh refresh window AND persisted schema matches current version,
            // reuse persisted snapshot immediately while keeping its ORIGINAL last_validated_at.
            // If persisted schema_version is older, fall through to force a fresh 200 normalization.
            const schemaCurrent =
              persisted.schema_version === MARKETPLACE_CONFIG_SCHEMA_VERSION;
            if (
              schemaCurrent &&
              !forceRefresh &&
              nowMs >= validatedMs &&
              nowMs - validatedMs < MARKETPLACE_CONFIG_REFRESH_MS
            ) {
              this.snapshot = this.lastAuthoritativeSnapshot;
              this.lastValidatedAtMs = validatedMs;
              return this.snapshot;
            }
          }
        }
      } catch (err) {
        console.warn(
          JSON.stringify({
            event: "marketplace_config_load_persisted_failed",
            message: err instanceof Error ? err.message : "unknown",
          })
        );
      }
    }

    // 2. Fast-path fresh in-memory cache
    if (!forceRefresh && this.snapshot && !this.snapshot.is_expired && !this.needsRefresh(nowMs)) {
      return this.snapshot;
    }

    const fetcher = options?.fetchConfig ?? fetchGatewayMarketplaceConfig;
    const cachedRef = this.lastAuthoritativeSnapshot ?? this.snapshot;
    // Omit If-None-Match when upgrading from an older persisted schema version so upstream
    // returns a fresh 200 payload for full re-normalization instead of 304 on stale schema.
    const etagCandidate =
      cachedRef?.schema_version === MARKETPLACE_CONFIG_SCHEMA_VERSION
        ? cachedRef.etag ?? undefined
        : undefined;

    // 3. Revalidate against Niaga AI via hitown-edge-gateway (full snapshot with safe cursor scan)
    try {
      const res = await fetchCompleteMarketplaceConfig(fetcher, {
        ifNoneMatch: etagCandidate,
      });

      if (res.status === 304) {
        const base = this.lastAuthoritativeSnapshot ?? this.snapshot;
        if (base) {
          const refreshed: MarketplaceConfigSnapshot = {
            ...base,
            source: base.authoritative ? "niaga_live" : base.source,
            etag: ("etag" in res ? res.etag : null) ?? base.etag,
            last_validated_at: nowIso,
            is_expired: false,
          };
          this.snapshot = refreshed;
          this.lastValidatedAtMs = nowMs;
          if (refreshed.authoritative) {
            this.lastAuthoritativeSnapshot = refreshed;
            this.lastAuthoritativeValidatedAtMs = nowMs;
            if (touchValidatedAt) {
              try {
                await touchValidatedAt(nowIso, refreshed.config_version);
              } catch (err) {
                console.error(
                  JSON.stringify({
                    event: "marketplace_config_304_touch_failed",
                    message: err instanceof Error ? err.message : "unknown",
                  })
                );
              }
            }
          }
          return refreshed;
        }
      }

      if (res.status === 200 && "config" in res) {
        const validation = validateAuthoritativeMarketplacePayload(res.config);
        if (!validation.valid) {
          console.error(
            JSON.stringify({
              event: "marketplace_config_invalid_payload",
              reason: validation.reason,
            })
          );
        } else {
          const normalized = normalizeMarketplaceConfig(res.config, {
            etag: res.etag,
            source: "niaga_live",
            authoritative: true,
            nowIso,
            lastValidatedAtIso: nowIso,
          });
          this.snapshot = normalized;
          this.lastValidatedAtMs = nowMs;
          this.lastAuthoritativeSnapshot = normalized;
          this.lastAuthoritativeValidatedAtMs = nowMs;

          if (savePersisted) {
            try {
              await savePersisted(normalized);
            } catch (err) {
              console.error(
                JSON.stringify({
                  event: "marketplace_config_persist_failed",
                  message: err instanceof Error ? err.message : "unknown",
                })
              );
            }
          }
          return normalized;
        }
      }

      // 404 / 501 / transient 5xx / 429 / invalid payload fall through to cache/expiry handling below
    } catch {
      // Network error falls through to cache/expiry handling below
    }

    // 4. Authoritative config has been observed previously -> NEVER fall back to baseline!
    if (this.lastAuthoritativeSnapshot) {
      const ageMs = nowMs - this.lastAuthoritativeValidatedAtMs;
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= MARKETPLACE_CONFIG_MAX_STALE_MS) {
        const cached: MarketplaceConfigSnapshot = {
          ...this.lastAuthoritativeSnapshot,
          is_expired: false,
        };
        this.snapshot = cached;
        this.lastValidatedAtMs = this.lastAuthoritativeValidatedAtMs;
        return cached;
      }

      // Expired authoritative config: fail closed without reactivating suspended towns or disabled categories
      const expired = buildExpiredAuthoritativeSnapshot(this.lastAuthoritativeSnapshot);
      this.snapshot = expired;
      this.lastValidatedAtMs = this.lastAuthoritativeValidatedAtMs;
      return expired;
    }

    // 5. No authoritative snapshot available in memory or Supabase:
    //    - If HITOWN_REQUIRE_AUTHORITATIVE_CONFIG=true (post-HT-M01 production mode),
    //      fail closed immediately so simultaneous DB + Niaga AI outages on cold start
    //      can NEVER fall back to starter baseline and reactivate suspended towns.
    //    - Otherwise (pre-HT-M01 mode), serve starter Malaysia baseline fallback cleanly.
    if (options?.requireAuthoritative) {
      const failClosed = buildFailClosedUnavailableConfig(nowIso);
      this.snapshot = failClosed;
      this.lastValidatedAtMs = 0;
      return failClosed;
    }

    const baseline = buildBaselineMarketplaceConfig(nowIso);
    this.snapshot = baseline;
    this.lastValidatedAtMs = nowMs;
    return baseline;
  }
}

export const marketplaceConfigManager = new MarketplaceConfigManager();

/**
 * Parses a persisted `public.sync_state` row into a `MarketplaceConfigSnapshot`.
 * Preserves the original `last_validated_at` timestamp (NEVER substitutes `Date.now()`).
 */
export function parsePersistedSyncStateRow(row: {
  last_synced_at?: string | null;
  last_validated_at?: string | null;
  updated_at?: string | null;
  metadata?: unknown;
}): MarketplaceConfigSnapshot | null {
  if (!row.metadata || typeof row.metadata !== "object" || Array.isArray(row.metadata)) {
    return null;
  }
  const meta = row.metadata as Record<string, unknown>;
  if (
    !Array.isArray(meta.towns) ||
    !Array.isArray(meta.categories) ||
    !Array.isArray(meta.states)
  ) {
    return null;
  }

  const lastValidatedAt =
    (typeof row.last_validated_at === "string" && row.last_validated_at) ||
    (typeof meta.last_validated_at === "string" && meta.last_validated_at) ||
    (typeof row.last_synced_at === "string" && row.last_synced_at) ||
    (typeof meta.updated_at === "string" && meta.updated_at) ||
    (typeof row.updated_at === "string" && row.updated_at) ||
    "";

  if (!lastValidatedAt || !Number.isFinite(Date.parse(lastValidatedAt))) {
    return null;
  }

  const allCategories = Array.isArray(meta.all_categories)
    ? (meta.all_categories as Category[])
    : (meta.categories as Category[]);
  const activeCategories = (meta.categories as Category[]).filter((c) => c.is_active !== false);

  // Re-validate persisted free_plan_offer strictly on load as defense-in-depth
  const verifiedOffer = parseVerifiedFreePlanOffer({
    free_plan_offer:
      meta.free_plan_offer && typeof meta.free_plan_offer === "object"
        ? (meta.free_plan_offer as Record<string, unknown>)
        : null,
  });

  return {
    schema_version:
      typeof meta.schema_version === "number" && Number.isInteger(meta.schema_version)
        ? meta.schema_version
        : 1,
    config_version:
      typeof meta.config_version === "string" ? meta.config_version : "supabase_cached",
    source: "supabase_cache",
    authoritative: meta.authoritative !== false,
    is_expired: false,
    etag: typeof meta.etag === "string" ? meta.etag : null,
    updated_at:
      typeof meta.updated_at === "string"
        ? meta.updated_at
        : typeof row.last_synced_at === "string"
        ? row.last_synced_at
        : lastValidatedAt,
    last_validated_at: lastValidatedAt,
    states: meta.states as MalaysiaState[],
    towns: meta.towns as Town[],
    categories: activeCategories,
    all_categories: allCategories,
    free_plan_offer: verifiedOffer,
    compatibility: parseCompatibility(meta.compatibility),
  };
}

/**
 * Production Supabase persistence adapter backed by `public.sync_state`,
 * `public.categories`, and `public.towns` (requires migration
 * `202612010001_nationwide_marketplace_config.sql` for `sync_state.metadata`
 * and `sync_state.last_validated_at`).
 *
 * Explicitly inspects EVERY Supabase `{ error }` response and throws
 * `MarketplaceConfigPersistenceError` on failure instead of silently ignoring errors.
 */
export function createSupabaseMarketplaceConfigAdapter(): MarketplaceConfigPersistenceAdapter | null {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return null;

  return {
    async load(): Promise<MarketplaceConfigSnapshot | null> {
      const { data, error } = await supabase
        .from("sync_state")
        .select("last_synced_at, last_validated_at, last_status, metadata, updated_at")
        .eq("sync_key", MARKETPLACE_CONFIG_SYNC_KEY)
        .maybeSingle();

      if (error) {
        throw new MarketplaceConfigPersistenceError(
          `Failed to load marketplace_config from sync_state: ${error.message}`,
          error.code
        );
      }
      if (!data) return null;
      return parsePersistedSyncStateRow(data);
    },

    async save(snapshot: MarketplaceConfigSnapshot): Promise<void> {
      const validatedAt = snapshot.last_validated_at || snapshot.updated_at;

      // 1. Upsert authoritative config snapshot into service-role-only `public.sync_state`
      //    using actual schema columns (`last_status: "succeeded"`, `cursor`, `last_synced_at`,
      //    `last_validated_at`, `metadata`, `error_message: null`).
      const syncRes = await supabase.from("sync_state").upsert(
        {
          sync_key: MARKETPLACE_CONFIG_SYNC_KEY,
          cursor: snapshot.config_version,
          last_synced_at: snapshot.updated_at,
          last_validated_at: validatedAt,
          last_status: "succeeded",
          error_message: null,
          metadata: {
            schema_version: MARKETPLACE_CONFIG_SCHEMA_VERSION,
            config_version: snapshot.config_version,
            etag: snapshot.etag,
            updated_at: snapshot.updated_at,
            last_validated_at: validatedAt,
            authoritative: snapshot.authoritative,
            states: snapshot.states,
            towns: snapshot.towns,
            categories: snapshot.categories,
            all_categories: snapshot.all_categories ?? snapshot.categories,
            free_plan_offer: snapshot.free_plan_offer ?? null,
            compatibility: snapshot.compatibility ?? null,
          },
        },
        { onConflict: "sync_key" }
      );
      if (syncRes.error) {
        throw new MarketplaceConfigPersistenceError(
          `Failed to upsert marketplace_config in sync_state: ${syncRes.error.message}`,
          syncRes.error.code
        );
      }

      // 2. Synchronize `public.categories` activation status WITHOUT deleting rows (preserves FKs)
      const allCategories = snapshot.all_categories ?? snapshot.categories;
      const activeIds = new Set(snapshot.categories.map((c) => c.id));

      if (allCategories.length > 0) {
        const categoryRows = allCategories.map((cat) => ({
          id: cat.id,
          name_en: cat.name.en,
          name_bm: cat.name.bm,
          name_zh: cat.name.zh,
          icon_key: cat.icon_key,
          accent_color: cat.accent_color,
          sort_order: cat.sort_order,
          is_active: cat.is_active !== false && activeIds.has(cat.id),
          config_version: snapshot.config_version,
        }));
        const upsertCatRes = await supabase
          .from("categories")
          .upsert(categoryRows, { onConflict: "id" });
        if (upsertCatRes.error) {
          throw new MarketplaceConfigPersistenceError(
            `Failed to upsert categories: ${upsertCatRes.error.message}`,
            upsertCatRes.error.code
          );
        }
      }

      // Deactivate any existing categories not present in the authoritative active set
      const existingCatsRes = await supabase.from("categories").select("id, is_active");
      if (existingCatsRes.error) {
        throw new MarketplaceConfigPersistenceError(
          `Failed to read existing categories for activation sync: ${existingCatsRes.error.message}`,
          existingCatsRes.error.code
        );
      }
      const idsToDeactivate = (existingCatsRes.data || [])
        .filter((row) => row.is_active !== false && !activeIds.has(String(row.id)))
        .map((row) => String(row.id));

      if (idsToDeactivate.length > 0) {
        const deactivateRes = await supabase
          .from("categories")
          .update({ is_active: false, config_version: snapshot.config_version })
          .in("id", idsToDeactivate);
        if (deactivateRes.error) {
          throw new MarketplaceConfigPersistenceError(
            `Failed to deactivate removed categories: ${deactivateRes.error.message}`,
            deactivateRes.error.code
          );
        }
      }

      // 3. Non-destructively upsert towns into `public.towns` in bounded chunks (preserving FKs & lifecycle status)
      const townRows = snapshot.towns.map((t) => ({
        id: t.id,
        name_en: t.name.en,
        name_bm: t.name.bm,
        name_zh: t.name.zh,
        state: t.state,
        state_code: t.state_code,
        state_slug: t.state_slug,
        status: t.status,
        is_active: t.status === "active",
        is_coming_soon: t.status === "coming_soon",
        postcodes: t.postcodes ?? [],
        center_lat: t.center_lat ?? null,
        center_lng: t.center_lng ?? null,
        sort_order: t.sort_order,
        config_version: snapshot.config_version,
      }));
      const CHUNK_SIZE = 100;
      for (let i = 0; i < townRows.length; i += CHUNK_SIZE) {
        const chunk = townRows.slice(i, i + CHUNK_SIZE);
        const townRes = await supabase.from("towns").upsert(chunk, { onConflict: "id" });
        if (townRes.error) {
          throw new MarketplaceConfigPersistenceError(
            `Failed to upsert towns: ${townRes.error.message}`,
            townRes.error.code
          );
        }
      }

      // Mark any historical non-authoritative starter rows (e.g. postal-parent-only IDs)
      // as suspended/inactive WITHOUT deleting them so all historical foreign keys remain intact.
      if (snapshot.authoritative && snapshot.towns.length > 0) {
        const authoritativeTownIds = new Set(snapshot.towns.map((t) => normalizeTownId(t.id)));
        const existingTownsRes = await supabase
          .from("towns")
          .select("id, status, is_active, is_coming_soon");
        if (existingTownsRes.error) {
          throw new MarketplaceConfigPersistenceError(
            `Failed to read existing towns for non-destructive sync: ${existingTownsRes.error.message}`,
            existingTownsRes.error.code
          );
        }
        const legacyIdsToRetire = (existingTownsRes.data || [])
          .filter(
            (row) =>
              !authoritativeTownIds.has(normalizeTownId(String(row.id))) &&
              (row.status !== "suspended" || row.is_active !== false || row.is_coming_soon !== false)
          )
          .map((row) => String(row.id));

        if (legacyIdsToRetire.length > 0) {
          const retireRes = await supabase
            .from("towns")
            .update({
              status: "suspended",
              is_active: false,
              is_coming_soon: false,
              config_version: snapshot.config_version,
            })
            .in("id", legacyIdsToRetire);
          if (retireRes.error) {
            throw new MarketplaceConfigPersistenceError(
              `Failed to retire non-authoritative starter towns: ${retireRes.error.message}`,
              retireRes.error.code
            );
          }
        }
      }
    },

    async touchValidatedAt(validatedAtIso: string, configVersion: string): Promise<void> {
      const existingRes = await supabase
        .from("sync_state")
        .select("metadata")
        .eq("sync_key", MARKETPLACE_CONFIG_SYNC_KEY)
        .maybeSingle();

      if (existingRes.error) {
        throw new MarketplaceConfigPersistenceError(
          `Failed to read sync_state for 304 touch: ${existingRes.error.message}`,
          existingRes.error.code
        );
      }
      if (!existingRes.data) return;

      const currentMeta =
        existingRes.data.metadata &&
        typeof existingRes.data.metadata === "object" &&
        !Array.isArray(existingRes.data.metadata)
          ? (existingRes.data.metadata as Record<string, unknown>)
          : {};

      const updateRes = await supabase
        .from("sync_state")
        .update({
          cursor: configVersion,
          last_validated_at: validatedAtIso,
          last_status: "succeeded",
          error_message: null,
          metadata: {
            ...currentMeta,
            last_validated_at: validatedAtIso,
          },
        })
        .eq("sync_key", MARKETPLACE_CONFIG_SYNC_KEY);

      if (updateRes.error) {
        throw new MarketplaceConfigPersistenceError(
          `Failed to update sync_state last_validated_at on 304: ${updateRes.error.message}`,
          updateRes.error.code
        );
      }
    },
  };
}

export async function getMarketplaceConfig(options?: {
  forceRefresh?: boolean;
}): Promise<MarketplaceConfigSnapshot> {
  if (!isLiveMode()) {
    return buildBaselineMarketplaceConfig();
  }
  const persistence = createSupabaseMarketplaceConfigAdapter() ?? undefined;
  return marketplaceConfigManager.resolveConfig({
    forceRefresh: options?.forceRefresh,
    requireAuthoritative: isAuthoritativeConfigRequired(),
    persistence,
  });
}
