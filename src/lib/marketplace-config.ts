import {
  BASELINE_MALAYSIA_TOWNS,
  findStateByCodeOrSlug,
  MALAYSIA_STATES,
} from "@/data/malaysia-locations";
import {
  DEFAULT_MARKETPLACE_CATEGORIES,
  isValidHexColor,
  normalizeCategorySlug,
} from "@/lib/marketplace-categories";
import {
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
  MarketplaceConfigSnapshot,
  MarketplaceFreePlanOffer,
  Town,
  TownStatus,
} from "@/types/hitown";

export const MARKETPLACE_CONFIG_REFRESH_MS = 5 * 60 * 1000; // 5 minutes
export const MARKETPLACE_CONFIG_MAX_STALE_MS = 15 * 60 * 1000; // 15 minutes
const SYNC_STATE_KEY = "marketplace_config";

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

function parseOptionalFreePlanOffer(
  rawPayload: NiagaMarketplaceConfigResponse
): MarketplaceFreePlanOffer | null {
  const candidate =
    (rawPayload.free_plan_offer && typeof rawPayload.free_plan_offer === "object"
      ? rawPayload.free_plan_offer
      : null) ||
    (rawPayload.merchant_onboarding &&
    typeof rawPayload.merchant_onboarding === "object" &&
    typeof (rawPayload.merchant_onboarding as Record<string, unknown>).free_plan === "object"
      ? ((rawPayload.merchant_onboarding as Record<string, unknown>).free_plan as Record<
          string,
          unknown
        >)
      : null);

  if (!candidate) return null;
  if (candidate.verified === false || candidate.enabled === false) return null;

  const monthlyFee =
    typeof candidate.monthly_fee_sen === "number" && Number.isFinite(candidate.monthly_fee_sen)
      ? candidate.monthly_fee_sen
      : undefined;
  const maxOutlets =
    typeof candidate.max_active_outlets === "number" &&
    Number.isFinite(candidate.max_active_outlets)
      ? candidate.max_active_outlets
      : undefined;
  const commissionPct =
    typeof candidate.commission_rate_pct === "number" &&
    Number.isFinite(candidate.commission_rate_pct)
      ? candidate.commission_rate_pct
      : undefined;

  return {
    verified: true,
    plan_name: typeof candidate.plan_name === "string" ? candidate.plan_name.trim() : undefined,
    monthly_fee_sen: monthlyFee,
    max_active_outlets: maxOutlets,
    includes_product_management:
      typeof candidate.includes_product_management === "boolean"
        ? candidate.includes_product_management
        : undefined,
    includes_cashier:
      typeof candidate.includes_cashier === "boolean" ? candidate.includes_cashier : undefined,
    commission_rate_pct: commissionPct,
    summary: candidate.summary ? parseLocalizedText(candidate.summary, "") : undefined,
  };
}

/**
 * Normalizes a Niaga AI `GET /v1/hitown/marketplace-config` payload into Hi!Town's
 * nationwide states, towns, and authoritative dynamic marketplace categories.
 *
 * - Always preserves all 13 Malaysian states + 3 Federal Territories.
 * - Live town status (`active`, `coming_soon`, `suspended`) ALWAYS overrides baseline status.
 * - Live categories dynamically add, rename, reorder, or hide (`is_active === false`) categories
 *   without requiring a frontend redeploy.
 */
export function normalizeMarketplaceConfig(
  payload: NiagaMarketplaceConfigResponse,
  options: {
    etag?: string | null;
    source: MarketplaceConfigSnapshot["source"];
    nowIso?: string;
  }
): MarketplaceConfigSnapshot {
  const nowIso = options.nowIso || new Date().toISOString();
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
      const existing = findStateByCodeOrSlug(
        codeRaw || (typeof rawState.slug === "string" ? rawState.slug : undefined),
        MALAYSIA_STATES
      );
      if (existing) {
        const current = statesMap.get(existing.code) || { ...existing };
        statesMap.set(existing.code, {
          ...current,
          name: rawState.name
            ? parseLocalizedText(rawState.name, current.name.en)
            : current.name,
          sort_order:
            typeof rawState.sort_order === "number" ? rawState.sort_order : current.sort_order,
        });
      }
    }
  }
  const states = Array.from(statesMap.values()).sort((a, b) => a.sort_order - b.sort_order);

  // 2. Towns: merge baseline Malaysian towns with authoritative Niaga AI statuses & new towns
  const townsMap = new Map<string, Town>(
    BASELINE_MALAYSIA_TOWNS.map((t) => [normalizeTownId(t.id), { ...t }])
  );

  if (Array.isArray(payload.towns)) {
    let dynamicOrder = BASELINE_MALAYSIA_TOWNS.length + 1;
    for (const rawTown of payload.towns) {
      if (!rawTown || typeof rawTown !== "object") continue;
      const rawId =
        (typeof rawTown.id === "string" && rawTown.id) ||
        (typeof rawTown.town_id === "string" && rawTown.town_id) ||
        "";
      if (!rawId.trim()) continue;
      const townId = normalizeTownId(rawId);
      const baseline = townsMap.get(townId);

      const stateObj =
        findStateByCodeOrSlug(
          (typeof rawTown.state_code === "string" && rawTown.state_code) ||
            (typeof rawTown.state_slug === "string" && rawTown.state_slug) ||
            (typeof rawTown.state === "string" && rawTown.state) ||
            baseline?.state_code,
          states
        ) || states[0];

      const status = normalizeTownStatus(rawTown, baseline?.status ?? "coming_soon");
      const fallbackName =
        baseline?.name.en ||
        townId
          .split("_")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ");

      const postcodes = Array.isArray(rawTown.postcodes)
        ? rawTown.postcodes
            .filter((p): p is string => typeof p === "string" && /^\d{5}$/.test(p.trim()))
            .map((p) => p.trim())
        : baseline?.postcodes;

      const centerLat =
        typeof rawTown.center_lat === "number"
          ? rawTown.center_lat
          : typeof rawTown.latitude === "number"
          ? rawTown.latitude
          : baseline?.center_lat;

      const centerLng =
        typeof rawTown.center_lng === "number"
          ? rawTown.center_lng
          : typeof rawTown.longitude === "number"
          ? rawTown.longitude
          : baseline?.center_lng;

      townsMap.set(townId, {
        id: townId,
        name: rawTown.name
          ? parseLocalizedText(rawTown.name, fallbackName)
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
            : baseline?.sort_order ?? dynamicOrder++,
        postcodes,
        center_lat: centerLat,
        center_lng: centerLng,
      });
    }
  }

  const towns = Array.from(townsMap.values()).sort((a, b) => {
    if (a.status === "active" && b.status !== "active") return -1;
    if (b.status === "active" && a.status !== "active") return 1;
    return a.sort_order - b.sort_order;
  });

  // 3. Dynamic Marketplace Business Categories:
  // If Niaga AI provides `categories`, treat that registry as authoritative:
  // - Supports brand-new categories, renamed labels, reordered items, and deactivated categories (`is_active: false`)
  // - Strictly excludes `is_active === false` from public visibility!
  let categories: Category[];
  if (Array.isArray(payload.categories) && payload.categories.length > 0) {
    const baselineById = new Map<string, Category>(
      DEFAULT_MARKETPLACE_CATEGORIES.map((c) => [c.id, c])
    );
    const parsed: Category[] = [];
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
          : typeof rawCat.status === "string"
          ? rawCat.status.toLowerCase() === "active"
          : true;

      if (!isActive) {
        // Deactivated categories must never stay publicly visible
        return;
      }

      const baseline = baselineById.get(id);
      const fallbackLabel =
        baseline?.name.en ||
        id
          .split("-")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ");

      const rawLabel = rawCat.labels ?? rawCat.name;
      const iconRaw =
        (typeof rawCat.icon_key === "string" && rawCat.icon_key.trim()) ||
        (typeof rawCat.icon === "string" && rawCat.icon.trim()) ||
        baseline?.icon_key ||
        "store";

      const accentRaw =
        typeof rawCat.accent_color === "string" && isValidHexColor(rawCat.accent_color)
          ? rawCat.accent_color.trim()
          : baseline?.accent_color || "#003D2B";

      parsed.push({
        id,
        name: parseLocalizedText(rawLabel, fallbackLabel),
        icon_key: iconRaw.toLowerCase(),
        accent_color: accentRaw,
        sort_order:
          typeof rawCat.sort_order === "number" ? rawCat.sort_order : idx + 1,
        is_active: true,
      });
    });

    categories =
      parsed.length > 0
        ? parsed.sort((a, b) => a.sort_order - b.sort_order)
        : DEFAULT_MARKETPLACE_CATEGORIES;
  } else {
    categories = DEFAULT_MARKETPLACE_CATEGORIES;
  }

  return {
    config_version: configVersion,
    source: options.source,
    etag: options.etag ?? null,
    updated_at:
      (typeof payload.updated_at === "string" && payload.updated_at) || nowIso,
    states,
    towns,
    categories,
    free_plan_offer: parseOptionalFreePlanOffer(payload),
  };
}

export function buildBaselineMarketplaceConfig(nowIso?: string): MarketplaceConfigSnapshot {
  return {
    config_version: "baseline_my_v1",
    source: "baseline_fallback",
    etag: null,
    updated_at: nowIso || new Date().toISOString(),
    states: MALAYSIA_STATES,
    towns: BASELINE_MALAYSIA_TOWNS,
    categories: DEFAULT_MARKETPLACE_CATEGORIES,
    free_plan_offer: null,
  };
}

export class MarketplaceConfigManager {
  private snapshot: MarketplaceConfigSnapshot | null = null;
  private lastValidatedAt = 0;

  clear(): void {
    this.snapshot = null;
    this.lastValidatedAt = 0;
  }

  getCachedSnapshot(nowMs: number = Date.now()): MarketplaceConfigSnapshot | null {
    if (!this.snapshot) return null;
    if (nowMs - this.lastValidatedAt > MARKETPLACE_CONFIG_MAX_STALE_MS) {
      return null;
    }
    return this.snapshot;
  }

  needsRefresh(nowMs: number = Date.now()): boolean {
    if (!this.snapshot) return true;
    return nowMs - this.lastValidatedAt >= MARKETPLACE_CONFIG_REFRESH_MS;
  }

  async resolveConfig(options?: {
    forceRefresh?: boolean;
    nowMs?: number;
    fetchConfig?: (params?: { ifNoneMatch?: string }) => Promise<GatewayMarketplaceConfigResult>;
    loadPersisted?: () => Promise<MarketplaceConfigSnapshot | null>;
    savePersisted?: (snapshot: MarketplaceConfigSnapshot) => Promise<void>;
  }): Promise<MarketplaceConfigSnapshot> {
    const nowMs = options?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const forceRefresh = Boolean(options?.forceRefresh);

    if (!forceRefresh && this.snapshot && !this.needsRefresh(nowMs)) {
      return this.snapshot;
    }

    const fetcher = options?.fetchConfig ?? fetchGatewayMarketplaceConfig;

    try {
      const res = await fetcher({
        ifNoneMatch: this.snapshot?.etag ?? undefined,
      });

      if (res.status === 304 && this.snapshot) {
        this.lastValidatedAt = nowMs;
        return this.snapshot;
      }

      if (res.status === 200 && "config" in res) {
        const normalized = normalizeMarketplaceConfig(res.config, {
          etag: res.etag,
          source: "niaga_live",
          nowIso,
        });
        this.snapshot = normalized;
        this.lastValidatedAt = nowMs;
        if (options?.savePersisted) {
          await options.savePersisted(normalized).catch(() => {});
        }
        return normalized;
      }

      // 404 / 501 (endpoint not deployed yet) or transient 5xx/429 -> graceful fallback
    } catch {
      // Network error -> graceful fallback below
    }

    // 1. Reuse in-memory cache if within safe stale retention window
    const validCached = this.getCachedSnapshot(nowMs);
    if (validCached) {
      return validCached;
    }

    // 2. Cold-start recovery from Supabase sync_state cache (if available)
    if (options?.loadPersisted) {
      try {
        const persisted = await options.loadPersisted();
        if (persisted) {
          this.snapshot = { ...persisted, source: "supabase_cache" };
          this.lastValidatedAt = nowMs;
          return this.snapshot;
        }
      } catch {
        // Fall through to baseline
      }
    }

    // 3. Authoritative Malaysia baseline fallback (batu_pahat active, other towns coming_soon)
    const baseline = buildBaselineMarketplaceConfig(nowIso);
    this.snapshot = baseline;
    this.lastValidatedAt = nowMs;
    return baseline;
  }
}

export const marketplaceConfigManager = new MarketplaceConfigManager();

async function loadPersistedMarketplaceConfigFromSupabase(): Promise<MarketplaceConfigSnapshot | null> {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("sync_state")
      .select("metadata, updated_at")
      .eq("sync_key", SYNC_STATE_KEY)
      .maybeSingle();

    if (error || !data || !data.metadata || typeof data.metadata !== "object") {
      return null;
    }

    const meta = data.metadata as Record<string, unknown>;
    if (
      !Array.isArray(meta.towns) ||
      !Array.isArray(meta.categories) ||
      !Array.isArray(meta.states)
    ) {
      return null;
    }

    return {
      config_version:
        typeof meta.config_version === "string" ? meta.config_version : "supabase_cached",
      source: "supabase_cache",
      etag: typeof meta.etag === "string" ? meta.etag : null,
      updated_at:
        typeof meta.updated_at === "string"
          ? meta.updated_at
          : typeof data.updated_at === "string"
          ? data.updated_at
          : new Date().toISOString(),
      states: meta.states as MalaysiaState[],
      towns: meta.towns as Town[],
      categories: (meta.categories as Category[]).filter((c) => c.is_active !== false),
      free_plan_offer: (meta.free_plan_offer as MarketplaceFreePlanOffer | null) ?? null,
    };
  } catch {
    return null;
  }
}

async function persistMarketplaceConfigToSupabase(
  snapshot: MarketplaceConfigSnapshot
): Promise<void> {
  const supabase = createSupabaseServiceClient();
  if (!supabase) return;

  try {
    // 1. Save full config snapshot to service-role-only `sync_state` for cold-start recovery
    await supabase.from("sync_state").upsert(
      {
        sync_key: SYNC_STATE_KEY,
        last_synced_at: snapshot.updated_at,
        status: "ok",
        metadata: {
          config_version: snapshot.config_version,
          etag: snapshot.etag,
          updated_at: snapshot.updated_at,
          states: snapshot.states,
          towns: snapshot.towns,
          categories: snapshot.categories,
          free_plan_offer: snapshot.free_plan_offer ?? null,
        },
      },
      { onConflict: "sync_key" }
    );

    // 2. Non-destructively upsert dynamic active categories so `merchants.category_id` FKs stay satisfied
    const categoryRows = snapshot.categories.map((cat) => ({
      id: cat.id,
      name_en: cat.name.en,
      name_bm: cat.name.bm,
      name_zh: cat.name.zh,
      icon_key: cat.icon_key,
      accent_color: cat.accent_color,
      sort_order: cat.sort_order,
    }));
    if (categoryRows.length > 0) {
      await supabase.from("categories").upsert(categoryRows, { onConflict: "id" });
    }

    // 3. Non-destructively upsert active/referenced towns into `public.towns` (compatible with both pre- and post-migration schema)
    const activeTownRows = snapshot.towns
      .filter((t) => t.status === "active" || t.id === "batu_pahat")
      .map((t) => ({
        id: t.id,
        name_en: t.name.en,
        name_bm: t.name.bm,
        name_zh: t.name.zh,
        state: t.state,
        is_active: t.status === "active",
        is_coming_soon: t.status === "coming_soon",
        sort_order: t.sort_order,
      }));
    if (activeTownRows.length > 0) {
      await supabase.from("towns").upsert(activeTownRows, { onConflict: "id" });
    }
  } catch {
    // Non-blocking persistence error; in-memory config stays authoritative
  }
}

export async function getMarketplaceConfig(options?: {
  forceRefresh?: boolean;
}): Promise<MarketplaceConfigSnapshot> {
  if (!isLiveMode()) {
    return buildBaselineMarketplaceConfig();
  }
  return marketplaceConfigManager.resolveConfig({
    forceRefresh: options?.forceRefresh,
    loadPersisted: loadPersistedMarketplaceConfigFromSupabase,
    savePersisted: persistMarketplaceConfigToSupabase,
  });
}
