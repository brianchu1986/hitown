import type { SupabaseClient } from "@supabase/supabase-js";
import { getCatalogData } from "@/lib/catalog";
import {
  DEFAULT_GAMIFICATION_CONFIG_V1,
  normalizeGamificationConfig,
  type GamificationConfig,
  type MarketplaceInventorySummary,
} from "@/lib/gamification";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import { normalizeTownId } from "@/lib/pricing";

const CONFIG_CACHE_TTL_MS = 30_000;
let cachedConfig: { value: GamificationConfig; loadedAtMs: number } | null = null;

export function resetGamificationConfigCacheForTests(): void {
  cachedConfig = null;
}

/**
 * Loads the active versioned gamification configuration from `public.gamification_configs`.
 * Gracefully falls back to `DEFAULT_GAMIFICATION_CONFIG_V1` if the migration has not yet
 * been applied or if no active row exists.
 */
export async function loadActiveGamificationConfig(
  supabaseClient: SupabaseClient | null,
  options?: { bypassCache?: boolean }
): Promise<GamificationConfig> {
  const now = Date.now();
  if (
    !options?.bypassCache &&
    cachedConfig &&
    now - cachedConfig.loadedAtMs < CONFIG_CACHE_TTL_MS
  ) {
    return cachedConfig.value;
  }

  if (!supabaseClient) {
    return DEFAULT_GAMIFICATION_CONFIG_V1;
  }

  try {
    const { data, error } = await supabaseClient
      .from("gamification_configs")
      .select(
        "version, is_active, name, description, xp_rules, levels, achievements, missions, extensibility"
      )
      .eq("is_active", true)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return DEFAULT_GAMIFICATION_CONFIG_V1;
    }

    const normalized = normalizeGamificationConfig(data);
    cachedConfig = { value: normalized, loadedAtMs: now };
    return normalized;
  } catch {
    return DEFAULT_GAMIFICATION_CONFIG_V1;
  }
}

/**
 * Inspects actual published merchants, outlets, products, categories, and active towns
 * for mission eligibility so impossible missions are never assigned.
 */
export async function loadMarketplaceInventorySummary(
  townId: string
): Promise<MarketplaceInventorySummary> {
  const normalizedTown = normalizeTownId(townId || "batu_pahat");

  try {
    const [config, catalog] = await Promise.all([
      getMarketplaceConfig(),
      getCatalogData({ townId: normalizedTown, limit: 100 }),
    ]);

    const activeTownCount = (config.towns || []).filter((t) => t.status === "active").length;
    const outletIds = new Set<string>();
    const categoryIds = new Set<string>();
    const productKeys = new Set<string>();

    for (const card of catalog.merchantCards || []) {
      if (normalizeTownId(card.outlet.town_id) !== normalizedTown) continue;
      outletIds.add(card.outlet.id);
      if (card.merchant.category_id && card.merchant.category_id.trim()) {
        categoryIds.add(card.merchant.category_id.trim());
      }
    }

    for (const prod of catalog.products || []) {
      if (normalizeTownId(prod.town_id) !== normalizedTown) continue;
      productKeys.add(`${prod.outlet_id}::${prod.id}`);
      if (prod.category_id && prod.category_id.trim()) {
        categoryIds.add(prod.category_id.trim());
      }
    }

    return {
      townId: normalizedTown,
      townOutletCount: outletIds.size,
      townProductCount: productKeys.size,
      townCategoryCount: categoryIds.size,
      activeTownCount: Math.max(activeTownCount, outletIds.size > 0 ? 1 : 0),
    };
  } catch {
    // Fail closed with 0 inventory so impossible missions are never assigned during an outage
    return {
      townId: normalizedTown,
      townOutletCount: 0,
      townProductCount: 0,
      townCategoryCount: 0,
      activeTownCount: 0,
    };
  }
}
