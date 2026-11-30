import { normalizeTownId } from "@/lib/pricing";
import type { RequestCart } from "@/types/hitown";

export const RECENT_TOWNS_STORAGE_KEY = "hitown_recent_towns_v1";
export const MAX_RECENT_TOWNS = 5;

/**
 * Adds a town to the front of the recently viewed towns list (deduplicated, bounded).
 */
export function recordRecentTown(
  prevIds: string[],
  townId: string,
  maxItems: number = MAX_RECENT_TOWNS
): string[] {
  const normalized = normalizeTownId(townId);
  const filtered = prevIds
    .map((id) => normalizeTownId(id))
    .filter((id) => id && id !== normalized);
  return [normalized, ...filtered].slice(0, Math.max(1, maxItems));
}

/**
 * Returns true when switching towns would conflict with existing request-cart items
 * belonging to a different town (active guest inquiries are NEVER lost on town switch).
 */
export function requiresCartClearOnTownSwitch(
  cart: Pick<RequestCart, "town_id" | "items"> | null | undefined,
  nextTownId: string
): boolean {
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    return false;
  }
  return normalizeTownId(cart.town_id) !== normalizeTownId(nextTownId);
}
