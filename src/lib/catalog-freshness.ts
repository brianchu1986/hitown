/**
 * Pure client-side catalog freshness helpers for Hi!Town.
 *
 * Guardrails:
 * - Background refresh triggers once cached catalog data is >= 5 minutes old.
 * - Strict expiry occurs at >= 10 minutes: if a page remains open offline or
 *   upstream cannot refresh in time, stale catalog data MUST be cleared and
 *   never displayed as current live pricing/availability.
 */

export const CLIENT_CATALOG_REFRESH_MS = 5 * 60 * 1000;
export const CLIENT_CATALOG_EXPIRY_MS = 10 * 60 * 1000;
export const CLIENT_CATALOG_CHECK_INTERVAL_MS = 30 * 1000;

export type ClientCatalogFreshnessState = "fresh" | "stale_needs_refresh" | "expired";

export function evaluateClientCatalogFreshness(
  fetchedAtMs: number | null | undefined,
  nowMs: number = Date.now()
): ClientCatalogFreshnessState {
  if (typeof fetchedAtMs !== "number" || !Number.isFinite(fetchedAtMs) || fetchedAtMs <= 0) {
    return "expired";
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const ageMs = Math.max(0, safeNow - fetchedAtMs);
  if (ageMs >= CLIENT_CATALOG_EXPIRY_MS) {
    return "expired";
  }
  if (ageMs >= CLIENT_CATALOG_REFRESH_MS) {
    return "stale_needs_refresh";
  }
  return "fresh";
}

/**
 * Helper to avoid displaying duplicate merchant/outlet subtitles when a single-outlet
 * merchant shares the exact same name as its outlet (e.g. "Muu Tea Cafe" / "Muu Tea Cafe").
 */
export function hasDistinctOutletName(
  merchantName: string | null | undefined,
  outletName: string | null | undefined
): boolean {
  const m = (merchantName || "").trim().toLowerCase();
  const o = (outletName || "").trim().toLowerCase();
  if (!o) return false;
  return m !== o;
}
