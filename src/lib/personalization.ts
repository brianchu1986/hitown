import { normalizeTownId } from "@/lib/pricing";
import type {
  MerchantOutletCard,
  ProductWithOutlet,
  Town,
  TownStatus,
} from "@/types/hitown";

export const PERSONALIZATION_STORAGE_KEY = "hitown_personalization_v1";
export const LEGACY_VISITED_OUTLETS_KEY = "hitown_visited_outlets_v1";
export const PERSONALIZATION_SCHEMA_VERSION = 1 as const;

export const MAX_FAVOURITE_MERCHANTS = 50;
export const MAX_FAVOURITE_PRODUCTS = 80;
export const MAX_RECENT_OUTLETS = 16;
export const MAX_RECENT_PRODUCTS = 20;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedMerchantEntry {
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  saved_at: string;
  /** Minimal display hint used ONLY to label removed/other-town entries cleanly — never for prices/availability */
  label_hint?: string;
}

export interface SavedProductEntry {
  item_id: string;
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  saved_at: string;
  /** Minimal display hint used ONLY to label removed/other-town entries cleanly — never for prices/availability */
  label_hint?: string;
}

export interface RecentOutletEntry {
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  category_id?: string;
  viewed_at: string;
}

export interface RecentProductEntry {
  item_id: string;
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  category_id?: string;
  viewed_at: string;
}

export interface TownExplorerRecord {
  town_id: string;
  visited_outlet_ids: string[];
  viewed_item_ids: string[];
  first_explored_at: string;
  last_explored_at: string;
}

export type DiscoveryMilestoneId =
  | "first_spot"
  | "curious_taster"
  | "local_regular"
  | "neighborhood_pro"
  | "town_hopper"
  | "favourite_curator";

export interface PersonalizationStateV1 {
  version: typeof PERSONALIZATION_SCHEMA_VERSION;
  favourite_merchants: SavedMerchantEntry[];
  favourite_products: SavedProductEntry[];
  recent_outlets: RecentOutletEntry[];
  recent_products: RecentProductEntry[];
  explorer_by_town: Record<string, TownExplorerRecord>;
  /**
   * Outlet IDs migrated from legacy `hitown_visited_outlets_v1` (which lacked `town_id`).
   * Counted in unique visited outlets for engagement tracking without awarding
   * unearned town-specific Town Passport stamps.
   */
  legacy_visited_outlet_ids: string[];
  unlocked_milestones: DiscoveryMilestoneId[];
}

export function createEmptyPersonalizationState(): PersonalizationStateV1 {
  return {
    version: PERSONALIZATION_SCHEMA_VERSION,
    favourite_merchants: [],
    favourite_products: [],
    recent_outlets: [],
    recent_products: [],
    explorer_by_town: {},
    legacy_visited_outlet_ids: [],
    unlocked_milestones: [],
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sanitizeIso(value: unknown, fallbackIso: string): string {
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
    return value;
  }
  return fallbackIso;
}

function dedupeStrings(values: unknown[], limit = 100): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    if (!isNonEmptyString(item)) continue;
    const clean = item.trim();
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * Loads and validates versioned personalization state from `localStorage`.
 * Safely migrates legacy `hitown_visited_outlets_v1` entries into `explorer_by_town`
 * without creating duplicate state stores or failing on corrupt JSON.
 */
export function loadPersonalizationState(
  storage: StorageLike | null | undefined,
  options?: { defaultTownId?: string; nowIso?: string }
): PersonalizationStateV1 {
  const fallbackIso = options?.nowIso || new Date().toISOString();
  const defaultTown = normalizeTownId(options?.defaultTownId || "batu_pahat");
  const base = createEmptyPersonalizationState();
  if (!storage) return base;

  try {
    const raw = storage.getItem(PERSONALIZATION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && parsed.version === PERSONALIZATION_SCHEMA_VERSION) {
        if (Array.isArray(parsed.favourite_merchants)) {
          const seen = new Set<string>();
          for (const item of parsed.favourite_merchants) {
            if (!item || typeof item !== "object") continue;
            const obj = item as Record<string, unknown>;
            if (!isNonEmptyString(obj.merchant_id) || !isNonEmptyString(obj.outlet_id)) continue;
            const key = `${obj.merchant_id.trim()}::${obj.outlet_id.trim()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            base.favourite_merchants.push({
              merchant_id: obj.merchant_id.trim(),
              outlet_id: obj.outlet_id.trim(),
              town_id: normalizeTownId(isNonEmptyString(obj.town_id) ? obj.town_id : defaultTown),
              saved_at: sanitizeIso(obj.saved_at, fallbackIso),
              label_hint: isNonEmptyString(obj.label_hint) ? obj.label_hint.trim() : undefined,
            });
            if (base.favourite_merchants.length >= MAX_FAVOURITE_MERCHANTS) break;
          }
        }

        if (Array.isArray(parsed.favourite_products)) {
          const seen = new Set<string>();
          for (const item of parsed.favourite_products) {
            if (!item || typeof item !== "object") continue;
            const obj = item as Record<string, unknown>;
            if (
              !isNonEmptyString(obj.item_id) ||
              !isNonEmptyString(obj.merchant_id) ||
              !isNonEmptyString(obj.outlet_id)
            ) {
              continue;
            }
            const key = `${obj.outlet_id.trim()}::${obj.item_id.trim()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            base.favourite_products.push({
              item_id: obj.item_id.trim(),
              merchant_id: obj.merchant_id.trim(),
              outlet_id: obj.outlet_id.trim(),
              town_id: normalizeTownId(isNonEmptyString(obj.town_id) ? obj.town_id : defaultTown),
              saved_at: sanitizeIso(obj.saved_at, fallbackIso),
              label_hint: isNonEmptyString(obj.label_hint) ? obj.label_hint.trim() : undefined,
            });
            if (base.favourite_products.length >= MAX_FAVOURITE_PRODUCTS) break;
          }
        }

        if (Array.isArray(parsed.recent_outlets)) {
          const seen = new Set<string>();
          for (const item of parsed.recent_outlets) {
            if (!item || typeof item !== "object") continue;
            const obj = item as Record<string, unknown>;
            if (!isNonEmptyString(obj.merchant_id) || !isNonEmptyString(obj.outlet_id)) continue;
            const outletId = obj.outlet_id.trim();
            if (seen.has(outletId)) continue;
            seen.add(outletId);
            base.recent_outlets.push({
              merchant_id: obj.merchant_id.trim(),
              outlet_id: outletId,
              town_id: normalizeTownId(isNonEmptyString(obj.town_id) ? obj.town_id : defaultTown),
              category_id: isNonEmptyString(obj.category_id) ? obj.category_id.trim() : undefined,
              viewed_at: sanitizeIso(obj.viewed_at, fallbackIso),
            });
            if (base.recent_outlets.length >= MAX_RECENT_OUTLETS) break;
          }
        }

        if (Array.isArray(parsed.recent_products)) {
          const seen = new Set<string>();
          for (const item of parsed.recent_products) {
            if (!item || typeof item !== "object") continue;
            const obj = item as Record<string, unknown>;
            if (
              !isNonEmptyString(obj.item_id) ||
              !isNonEmptyString(obj.merchant_id) ||
              !isNonEmptyString(obj.outlet_id)
            ) {
              continue;
            }
            const key = `${obj.outlet_id.trim()}::${obj.item_id.trim()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            base.recent_products.push({
              item_id: obj.item_id.trim(),
              merchant_id: obj.merchant_id.trim(),
              outlet_id: obj.outlet_id.trim(),
              town_id: normalizeTownId(isNonEmptyString(obj.town_id) ? obj.town_id : defaultTown),
              category_id: isNonEmptyString(obj.category_id) ? obj.category_id.trim() : undefined,
              viewed_at: sanitizeIso(obj.viewed_at, fallbackIso),
            });
            if (base.recent_products.length >= MAX_RECENT_PRODUCTS) break;
          }
        }

        if (
          parsed.explorer_by_town &&
          typeof parsed.explorer_by_town === "object" &&
          !Array.isArray(parsed.explorer_by_town)
        ) {
          for (const [rawTownKey, rawRec] of Object.entries(
            parsed.explorer_by_town as Record<string, unknown>
          )) {
            if (!rawRec || typeof rawRec !== "object") continue;
            const obj = rawRec as Record<string, unknown>;
            const townKey = normalizeTownId(isNonEmptyString(obj.town_id) ? obj.town_id : rawTownKey);
            const visited = Array.isArray(obj.visited_outlet_ids)
              ? dedupeStrings(obj.visited_outlet_ids, 200)
              : [];
            const viewed = Array.isArray(obj.viewed_item_ids)
              ? dedupeStrings(obj.viewed_item_ids, 200)
              : [];
            if (visited.length === 0 && viewed.length === 0) continue;
            base.explorer_by_town[townKey] = {
              town_id: townKey,
              visited_outlet_ids: visited,
              viewed_item_ids: viewed,
              first_explored_at: sanitizeIso(obj.first_explored_at, fallbackIso),
              last_explored_at: sanitizeIso(obj.last_explored_at, fallbackIso),
            };
          }
        }

        if (Array.isArray(parsed.legacy_visited_outlet_ids)) {
          base.legacy_visited_outlet_ids = dedupeStrings(parsed.legacy_visited_outlet_ids, 100);
        }

        if (Array.isArray(parsed.unlocked_milestones)) {
          const validMilestones = new Set<DiscoveryMilestoneId>([
            "first_spot",
            "curious_taster",
            "local_regular",
            "neighborhood_pro",
            "town_hopper",
            "favourite_curator",
          ]);
          base.unlocked_milestones = dedupeStrings(parsed.unlocked_milestones, 20).filter((id) =>
            validMilestones.has(id as DiscoveryMilestoneId)
          ) as DiscoveryMilestoneId[];
        }

        return base;
      }
    }

    // Legacy migration: hydrate previously visited outlets without inventing town-specific passport stamps
    // because legacy `hitown_visited_outlets_v1` did not record which town each outlet belonged to.
    const legacyRaw = storage.getItem(LEGACY_VISITED_OUTLETS_KEY);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw);
      if (Array.isArray(parsedLegacy)) {
        const legacyIds = dedupeStrings(parsedLegacy, 100);
        if (legacyIds.length > 0) {
          base.legacy_visited_outlet_ids = legacyIds;
          // Keep imported legacy localStorage visits strictly separate from unlocked achievements
        }
      }
    }
  } catch {
    // Ignore corrupt localStorage entries cleanly
  }

  return base;
}

export function savePersonalizationState(
  storage: StorageLike | null | undefined,
  state: PersonalizationStateV1
): void {
  if (!storage) return;
  try {
    storage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/**
 * Clears ONLY guest personalization & explorer storage keys.
 * NEVER touches guest inquiry credentials (`hitown_guest_inquiries_v1`), cart, town, or locale.
 */
export function clearPersonalizationStorage(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(PERSONALIZATION_STORAGE_KEY);
    storage.removeItem(LEGACY_VISITED_OUTLETS_KEY);
  } catch {
    // Ignore storage access errors
  }
}

// ============================================================================
// Pure State Mutations (Deduplicated, Most-Recent-First, Bounded)
// ============================================================================

export function toggleFavouriteMerchantInState(
  state: PersonalizationStateV1,
  entry: {
    merchant_id: string;
    outlet_id: string;
    town_id: string;
    label_hint?: string;
    nowIso?: string;
  }
): { next: PersonalizationStateV1; saved: boolean; newlyUnlocked: DiscoveryMilestoneId | null } {
  const merchantId = entry.merchant_id.trim();
  const outletId = entry.outlet_id.trim();
  const exists = state.favourite_merchants.some(
    (m) => m.merchant_id === merchantId && m.outlet_id === outletId
  );

  let nextList: SavedMerchantEntry[];
  let saved: boolean;

  if (exists) {
    nextList = state.favourite_merchants.filter(
      (m) => !(m.merchant_id === merchantId && m.outlet_id === outletId)
    );
    saved = false;
  } else {
    const newEntry: SavedMerchantEntry = {
      merchant_id: merchantId,
      outlet_id: outletId,
      town_id: normalizeTownId(entry.town_id),
      saved_at: entry.nowIso || new Date().toISOString(),
      label_hint: entry.label_hint?.trim() || undefined,
    };
    nextList = [newEntry, ...state.favourite_merchants].slice(0, MAX_FAVOURITE_MERCHANTS);
    saved = true;
  }

  const draft: PersonalizationStateV1 = {
    ...state,
    favourite_merchants: nextList,
  };
  return finalizeMilestones(state, draft, saved);
}

export function toggleFavouriteProductInState(
  state: PersonalizationStateV1,
  entry: {
    item_id: string;
    merchant_id: string;
    outlet_id: string;
    town_id: string;
    label_hint?: string;
    nowIso?: string;
  }
): { next: PersonalizationStateV1; saved: boolean; newlyUnlocked: DiscoveryMilestoneId | null } {
  const itemId = entry.item_id.trim();
  const outletId = entry.outlet_id.trim();
  const exists = state.favourite_products.some(
    (p) => p.item_id === itemId && p.outlet_id === outletId
  );

  let nextList: SavedProductEntry[];
  let saved: boolean;

  if (exists) {
    nextList = state.favourite_products.filter(
      (p) => !(p.item_id === itemId && p.outlet_id === outletId)
    );
    saved = false;
  } else {
    const newEntry: SavedProductEntry = {
      item_id: itemId,
      merchant_id: entry.merchant_id.trim(),
      outlet_id: outletId,
      town_id: normalizeTownId(entry.town_id),
      saved_at: entry.nowIso || new Date().toISOString(),
      label_hint: entry.label_hint?.trim() || undefined,
    };
    nextList = [newEntry, ...state.favourite_products].slice(0, MAX_FAVOURITE_PRODUCTS);
    saved = true;
  }

  const draft: PersonalizationStateV1 = {
    ...state,
    favourite_products: nextList,
  };
  return finalizeMilestones(state, draft, saved);
}

export function recordVisitedOutletInState(
  state: PersonalizationStateV1,
  entry: {
    merchant_id: string;
    outlet_id: string;
    town_id: string;
    category_id?: string;
    nowIso?: string;
  }
): { next: PersonalizationStateV1; newlyUnlocked: DiscoveryMilestoneId | null } {
  const nowIso = entry.nowIso || new Date().toISOString();
  const outletId = entry.outlet_id.trim();
  const merchantId = entry.merchant_id.trim();
  const townId = normalizeTownId(entry.town_id);

  const nextRecentOutlets: RecentOutletEntry[] = [
    {
      merchant_id: merchantId,
      outlet_id: outletId,
      town_id: townId,
      category_id: entry.category_id?.trim() || undefined,
      viewed_at: nowIso,
    },
    ...state.recent_outlets.filter((r) => r.outlet_id !== outletId),
  ].slice(0, MAX_RECENT_OUTLETS);

  const existingTown = state.explorer_by_town[townId];
  const nextVisited = existingTown
    ? existingTown.visited_outlet_ids.includes(outletId)
      ? existingTown.visited_outlet_ids
      : [...existingTown.visited_outlet_ids, outletId]
    : [outletId];

  const draft: PersonalizationStateV1 = {
    ...state,
    recent_outlets: nextRecentOutlets,
    legacy_visited_outlet_ids: (state.legacy_visited_outlet_ids || []).filter(
      (id) => id !== outletId
    ),
    explorer_by_town: {
      ...state.explorer_by_town,
      [townId]: {
        town_id: townId,
        visited_outlet_ids: nextVisited,
        viewed_item_ids: existingTown?.viewed_item_ids ?? [],
        first_explored_at: existingTown?.first_explored_at ?? nowIso,
        last_explored_at: nowIso,
      },
    },
  };

  const { next, newlyUnlocked } = finalizeMilestones(state, draft, true);
  return { next, newlyUnlocked };
}

export function recordViewedProductInState(
  state: PersonalizationStateV1,
  entry: {
    item_id: string;
    merchant_id: string;
    outlet_id: string;
    town_id: string;
    category_id?: string;
    nowIso?: string;
  }
): { next: PersonalizationStateV1; newlyUnlocked: DiscoveryMilestoneId | null } {
  const nowIso = entry.nowIso || new Date().toISOString();
  const itemId = entry.item_id.trim();
  const outletId = entry.outlet_id.trim();
  const merchantId = entry.merchant_id.trim();
  const townId = normalizeTownId(entry.town_id);

  const nextRecentProducts: RecentProductEntry[] = [
    {
      item_id: itemId,
      merchant_id: merchantId,
      outlet_id: outletId,
      town_id: townId,
      category_id: entry.category_id?.trim() || undefined,
      viewed_at: nowIso,
    },
    ...state.recent_products.filter(
      (r) => !(r.item_id === itemId && r.outlet_id === outletId)
    ),
  ].slice(0, MAX_RECENT_PRODUCTS);

  const existingTown = state.explorer_by_town[townId];
  const nextItems = existingTown
    ? existingTown.viewed_item_ids.includes(itemId)
      ? existingTown.viewed_item_ids
      : [...existingTown.viewed_item_ids, itemId]
    : [itemId];

  const draft: PersonalizationStateV1 = {
    ...state,
    recent_products: nextRecentProducts,
    explorer_by_town: {
      ...state.explorer_by_town,
      [townId]: {
        town_id: townId,
        visited_outlet_ids: existingTown?.visited_outlet_ids ?? [],
        viewed_item_ids: nextItems,
        first_explored_at: existingTown?.first_explored_at ?? nowIso,
        last_explored_at: nowIso,
      },
    },
  };

  const { next, newlyUnlocked } = finalizeMilestones(state, draft, true);
  return { next, newlyUnlocked };
}

/**
 * Clears browsing history (`recent_outlets`, `recent_products`) while keeping
 * saved favourites, explorer passport, and guest inquiries intact.
 */
export function clearBrowsingHistoryInState(
  state: PersonalizationStateV1
): PersonalizationStateV1 {
  return {
    ...state,
    recent_outlets: [],
    recent_products: [],
  };
}

// ============================================================================
// Non-Financial Local Explorer & Town Passport Achievements
// ============================================================================

export function getVerifiedVisitedOutletIds(state: PersonalizationStateV1): string[] {
  const set = new Set<string>();
  for (const record of Object.values(state.explorer_by_town)) {
    for (const id of record.visited_outlet_ids) set.add(id);
  }
  return Array.from(set);
}

export function getAllUniqueVisitedOutletIds(state: PersonalizationStateV1): string[] {
  const set = new Set<string>(getVerifiedVisitedOutletIds(state));
  for (const id of state.legacy_visited_outlet_ids || []) {
    if (isNonEmptyString(id)) set.add(id.trim());
  }
  return Array.from(set);
}

export function getAllUniqueViewedItemIds(state: PersonalizationStateV1): string[] {
  const set = new Set<string>();
  for (const record of Object.values(state.explorer_by_town)) {
    for (const id of record.viewed_item_ids) set.add(id);
  }
  return Array.from(set);
}

export function computeUnlockedMilestones(
  state: PersonalizationStateV1
): DiscoveryMilestoneId[] {
  // Never count unverified imported legacy_visited_outlet_ids toward achievements
  const uniqueOutlets = getVerifiedVisitedOutletIds(state).length;
  const uniqueItems = getAllUniqueViewedItemIds(state).length;
  const exploredTownsCount = Object.values(state.explorer_by_town).filter(
    (rec) => rec.visited_outlet_ids.length > 0 || rec.viewed_item_ids.length > 0
  ).length;
  const totalFavourites = state.favourite_merchants.length + state.favourite_products.length;

  const unlocked: DiscoveryMilestoneId[] = [];
  if (uniqueOutlets >= 1) unlocked.push("first_spot");
  if (uniqueItems >= 3) unlocked.push("curious_taster");
  if (uniqueOutlets >= 3) unlocked.push("local_regular");
  if (uniqueOutlets >= 5) unlocked.push("neighborhood_pro");
  if (exploredTownsCount >= 2) unlocked.push("town_hopper");
  if (totalFavourites >= 3) unlocked.push("favourite_curator");
  return unlocked;
}

function finalizeMilestones(
  prev: PersonalizationStateV1,
  draft: PersonalizationStateV1,
  savedFlag: boolean
): { next: PersonalizationStateV1; saved: boolean; newlyUnlocked: DiscoveryMilestoneId | null } {
  const computed = computeUnlockedMilestones(draft);
  const merged = new Set<DiscoveryMilestoneId>([...prev.unlocked_milestones, ...computed]);
  let newlyUnlocked: DiscoveryMilestoneId | null = null;
  for (const id of computed) {
    if (!prev.unlocked_milestones.includes(id)) {
      newlyUnlocked = id;
      break;
    }
  }
  return {
    next: {
      ...draft,
      unlocked_milestones: Array.from(merged),
    },
    saved: savedFlag,
    newlyUnlocked,
  };
}

export interface ExplorerTownStamp {
  town_id: string;
  town?: Town;
  visited_outlets_count: number;
  viewed_items_count: number;
  last_explored_at: string;
}

export interface ExplorerSummary {
  townId: string;
  townVisitedOutlets: number;
  townViewedItems: number;
  townGoalOutlets: number;
  townProgressPct: number;
  totalUniqueOutlets: number;
  totalUniqueItems: number;
  totalFavourites: number;
  passportStamps: ExplorerTownStamp[];
  unlockedMilestones: DiscoveryMilestoneId[];
}

export function computeExplorerSummary(
  state: PersonalizationStateV1,
  activeTownId: string,
  towns: Town[],
  townGoalOutlets = 5,
  options?: { authoritativeOnly?: boolean }
): ExplorerSummary {
  const normalizedTown = normalizeTownId(activeTownId);
  const townRec = state.explorer_by_town[normalizedTown];
  const townVisitedOutlets = townRec?.visited_outlet_ids.length ?? 0;
  const townViewedItems = townRec?.viewed_item_ids.length ?? 0;
  const townMap = new Map(towns.map((t) => [normalizeTownId(t.id), t]));

  const passportStamps: ExplorerTownStamp[] = Object.values(state.explorer_by_town)
    .filter((rec) => rec.visited_outlet_ids.length > 0 || rec.viewed_item_ids.length > 0)
    .map((rec) => ({
      town_id: rec.town_id,
      town: townMap.get(normalizeTownId(rec.town_id)),
      visited_outlets_count: rec.visited_outlet_ids.length,
      viewed_items_count: rec.viewed_item_ids.length,
      last_explored_at: rec.last_explored_at,
    }))
    .sort((a, b) => Date.parse(b.last_explored_at) - Date.parse(a.last_explored_at));

  const unlockedMilestones = options?.authoritativeOnly
    ? Array.from(new Set<DiscoveryMilestoneId>(state.unlocked_milestones))
    : Array.from(
        new Set<DiscoveryMilestoneId>([
          ...state.unlocked_milestones,
          ...computeUnlockedMilestones(state),
        ])
      );

  return {
    townId: normalizedTown,
    townVisitedOutlets,
    townViewedItems,
    townGoalOutlets,
    townProgressPct: Math.min(100, Math.round((townVisitedOutlets / Math.max(1, townGoalOutlets)) * 100)),
    totalUniqueOutlets: options?.authoritativeOnly
      ? getVerifiedVisitedOutletIds(state).length
      : getAllUniqueVisitedOutletIds(state).length,
    totalUniqueItems: getAllUniqueViewedItemIds(state).length,
    totalFavourites: state.favourite_merchants.length + state.favourite_products.length,
    passportStamps,
    unlockedMilestones,
  };
}

// ============================================================================
// Catalog-Validated Resolution (Never Fabricates Expired or Removed Data)
// ============================================================================

export interface CatalogValidationContext {
  townId: string;
  townStatus: TownStatus;
  catalogExpired?: boolean;
  activeCategoryIds?: ReadonlySet<string>;
  merchantCards: MerchantOutletCard[];
  products: ProductWithOutlet[];
}

export type ResolvedSavedMerchant =
  | { status: "available"; entry: SavedMerchantEntry; card: MerchantOutletCard }
  | { status: "other_town"; entry: SavedMerchantEntry; card: null }
  | {
      status: "unavailable";
      reason: "catalog_unavailable" | "removed_or_inactive" | "category_disabled";
      entry: SavedMerchantEntry;
      card: null;
    };

export type ResolvedSavedProduct =
  | { status: "available"; entry: SavedProductEntry; product: ProductWithOutlet }
  | { status: "other_town"; entry: SavedProductEntry; product: null }
  | {
      status: "unavailable";
      reason: "catalog_unavailable" | "removed" | "sold_out" | "category_disabled";
      entry: SavedProductEntry;
      product: ProductWithOutlet | null;
    };

function isCategoryAllowed(
  categoryId: string,
  activeCategoryIds?: ReadonlySet<string>
): boolean {
  if (!activeCategoryIds) return true;
  if (activeCategoryIds.size === 0) return true;
  return activeCategoryIds.has(categoryId);
}

export function resolveSavedMerchants(
  saved: SavedMerchantEntry[],
  ctx: CatalogValidationContext
): ResolvedSavedMerchant[] {
  const activeTown = normalizeTownId(ctx.townId);
  const cardByOutlet = new Map(
    ctx.merchantCards
      .filter((c) => normalizeTownId(c.outlet.town_id) === activeTown)
      .map((c) => [c.outlet.id, c])
  );

  return saved.map((entry) => {
    const entryTown = normalizeTownId(entry.town_id);
    if (entryTown !== activeTown) {
      return { status: "other_town", entry, card: null };
    }
    if (ctx.catalogExpired || ctx.townStatus !== "active") {
      return {
        status: "unavailable",
        reason: "catalog_unavailable",
        entry,
        card: null,
      };
    }
    const card = cardByOutlet.get(entry.outlet_id);
    if (!card || card.merchant.id !== entry.merchant_id || !card.outlet.is_active) {
      return {
        status: "unavailable",
        reason: "removed_or_inactive",
        entry,
        card: null,
      };
    }
    if (!isCategoryAllowed(card.merchant.category_id, ctx.activeCategoryIds)) {
      return {
        status: "unavailable",
        reason: "category_disabled",
        entry,
        card: null,
      };
    }
    return { status: "available", entry, card };
  });
}

export function resolveSavedProducts(
  saved: SavedProductEntry[],
  ctx: CatalogValidationContext
): ResolvedSavedProduct[] {
  const activeTown = normalizeTownId(ctx.townId);
  const productByKey = new Map(
    ctx.products
      .filter((p) => normalizeTownId(p.town_id) === activeTown)
      .map((p) => [`${p.outlet_id}::${p.id}`, p])
  );

  return saved.map((entry) => {
    const entryTown = normalizeTownId(entry.town_id);
    if (entryTown !== activeTown) {
      return { status: "other_town", entry, product: null };
    }
    if (ctx.catalogExpired || ctx.townStatus !== "active") {
      return {
        status: "unavailable",
        reason: "catalog_unavailable",
        entry,
        product: null,
      };
    }
    const product = productByKey.get(`${entry.outlet_id}::${entry.item_id}`);
    if (!product || product.merchant_id !== entry.merchant_id) {
      return {
        status: "unavailable",
        reason: "removed",
        entry,
        product: null,
      };
    }
    if (!isCategoryAllowed(product.category_id, ctx.activeCategoryIds)) {
      return {
        status: "unavailable",
        reason: "category_disabled",
        entry,
        product: null,
      };
    }
    if (!product.is_available) {
      return {
        status: "unavailable",
        reason: "sold_out",
        entry,
        product,
      };
    }
    return { status: "available", entry, product };
  });
}

// ============================================================================
// Deterministic, Non-Repetitive Personalized Homepage Sections (Live-Only)
// ============================================================================

export interface PersonalizedHomeSections {
  yourFavourites: {
    merchants: MerchantOutletCard[];
    products: ProductWithOutlet[];
  };
  continueExploring: {
    merchants: MerchantOutletCard[];
    products: ProductWithOutlet[];
  };
  recentlyViewed: {
    merchants: MerchantOutletCard[];
    products: ProductWithOutlet[];
  };
  recommendedForYou: {
    products: ProductWithOutlet[];
  };
  discoverSomethingNew: {
    merchants: MerchantOutletCard[];
    products: ProductWithOutlet[];
  };
}

export function buildPersonalizedHomeSections(
  state: PersonalizationStateV1,
  ctx: CatalogValidationContext
): PersonalizedHomeSections {
  const empty: PersonalizedHomeSections = {
    yourFavourites: { merchants: [], products: [] },
    continueExploring: { merchants: [], products: [] },
    recentlyViewed: { merchants: [], products: [] },
    recommendedForYou: { products: [] },
    discoverSomethingNew: { merchants: [], products: [] },
  };

  // Strict guardrails: never build sections for coming_soon, suspended, or expired catalogs
  if (ctx.townStatus !== "active" || ctx.catalogExpired) {
    return empty;
  }

  const activeTown = normalizeTownId(ctx.townId);
  const liveCards = ctx.merchantCards.filter(
    (c) =>
      normalizeTownId(c.outlet.town_id) === activeTown &&
      c.outlet.is_active &&
      isCategoryAllowed(c.merchant.category_id, ctx.activeCategoryIds)
  );
  const liveProducts = ctx.products.filter(
    (p) =>
      normalizeTownId(p.town_id) === activeTown &&
      p.is_available &&
      isCategoryAllowed(p.category_id, ctx.activeCategoryIds)
  );

  if (liveCards.length === 0 && liveProducts.length === 0) {
    return empty;
  }

  const singleMerchantTown = liveCards.length <= 1;
  const cardByOutlet = new Map(liveCards.map((c) => [c.outlet.id, c]));
  const productByKey = new Map(liveProducts.map((p) => [`${p.outlet_id}::${p.id}`, p]));

  const usedOutletIds = new Set<string>();
  const usedProductIds = new Set<string>();

  // 1. Your Favourites (live validated saved items in active town)
  const resolvedFavMerchants = resolveSavedMerchants(state.favourite_merchants, ctx);
  const favMerchants = resolvedFavMerchants
    .filter((r): r is Extract<ResolvedSavedMerchant, { status: "available" }> => r.status === "available")
    .map((r) => r.card)
    .slice(0, 4);

  const resolvedFavProducts = resolveSavedProducts(state.favourite_products, ctx);
  const favProducts = resolvedFavProducts
    .filter((r): r is Extract<ResolvedSavedProduct, { status: "available" }> => r.status === "available")
    .map((r) => r.product)
    .slice(0, 6);

  for (const c of favMerchants) usedOutletIds.add(c.outlet.id);
  for (const p of favProducts) usedProductIds.add(p.id);

  // 2. Continue Exploring: pick up where guest left off (prefer un-surfaced items/outlets;
  //    in single-merchant towns, avoid repeating the same merchant card already shown in Favourites or Shops)
  const townRecentOutlets = state.recent_outlets
    .filter((r) => normalizeTownId(r.town_id) === activeTown)
    .map((r) => cardByOutlet.get(r.outlet_id))
    .filter((c): c is MerchantOutletCard => Boolean(c));

  const townRecentProducts = state.recent_products
    .filter((r) => normalizeTownId(r.town_id) === activeTown)
    .map((r) => productByKey.get(`${r.outlet_id}::${r.item_id}`))
    .filter((p): p is ProductWithOutlet => Boolean(p));

  const continueMerchants: MerchantOutletCard[] = [];
  const continueProducts: ProductWithOutlet[] = [];

  if (!singleMerchantTown) {
    for (const card of townRecentOutlets) {
      if (!usedOutletIds.has(card.outlet.id) && continueMerchants.length < 2) {
        continueMerchants.push(card);
        usedOutletIds.add(card.outlet.id);
      }
    }
  }

  // If user visited a shop recently, offer fresh items from that shop or their most recent item
  if (townRecentOutlets.length > 0 || townRecentProducts.length > 0) {
    const latestOutletId = townRecentOutlets[0]?.outlet.id ?? townRecentProducts[0]?.outlet_id;
    const siblingProducts = liveProducts.filter(
      (p) => p.outlet_id === latestOutletId && !usedProductIds.has(p.id)
    );
    // Prioritize items not yet viewed so Continue Exploring feels fresh
    const recentItemIdSet = new Set(townRecentProducts.map((p) => p.id));
    const orderedContinue = [
      ...siblingProducts.filter((p) => !recentItemIdSet.has(p.id)),
      ...siblingProducts.filter((p) => recentItemIdSet.has(p.id)),
    ].slice(0, 4);

    for (const p of orderedContinue) {
      continueProducts.push(p);
      usedProductIds.add(p.id);
    }
  }

  // 3. Recently Viewed: remaining recently viewed products & (in multi-merchant towns) outlets
  const recentProducts: ProductWithOutlet[] = [];
  for (const p of townRecentProducts) {
    if (!usedProductIds.has(p.id) && recentProducts.length < 6) {
      recentProducts.push(p);
      usedProductIds.add(p.id);
    }
  }
  const recentMerchants: MerchantOutletCard[] = [];
  if (!singleMerchantTown) {
    for (const c of townRecentOutlets) {
      if (!usedOutletIds.has(c.outlet.id) && recentMerchants.length < 4) {
        recentMerchants.push(c);
        usedOutletIds.add(c.outlet.id);
      }
    }
  }

  // 4. Recommended for You (rule-based: match preferred categories/sections from saved & viewed activity)
  const affinityCategories = new Set<string>();
  const affinitySections = new Set<string>();
  for (const c of [...favMerchants, ...townRecentOutlets]) {
    affinityCategories.add(c.merchant.category_id);
  }
  for (const p of [...favProducts, ...townRecentProducts]) {
    affinityCategories.add(p.category_id);
    if (p.catalog_section) affinitySections.add(p.catalog_section.toLowerCase());
  }

  const recommendedProducts: ProductWithOutlet[] = [];
  // In a single-merchant town, skip stacking a redundant Recommended rail when Continue Exploring
  // already surfaces fresh sibling items from that same shop.
  if (
    (affinityCategories.size > 0 || affinitySections.size > 0) &&
    !(singleMerchantTown && continueProducts.length > 0)
  ) {
    const scored = liveProducts
      .filter((p) => !usedProductIds.has(p.id))
      .map((p) => {
        let score = 0;
        if (affinitySections.has((p.catalog_section || "").toLowerCase())) score += 4;
        if (affinityCategories.has(p.category_id)) score += 2;
        if (p.is_popular) score += 2;
        if (p.is_deal) score += 1;
        return { p, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.p.sort_order - b.p.sort_order);

    for (const { p } of scored.slice(0, singleMerchantTown ? 4 : 6)) {
      recommendedProducts.push(p);
      usedProductIds.add(p.id);
    }
  }

  // 5. Discover Something New: strictly unvisited & unsaved outlets (multi-merchant) and unviewed/unsaved items
  const visitedOutletSet = new Set(
    state.explorer_by_town[activeTown]?.visited_outlet_ids ?? []
  );
  const viewedItemSet = new Set(
    state.explorer_by_town[activeTown]?.viewed_item_ids ?? []
  );
  const favOutletSet = new Set(state.favourite_merchants.map((m) => m.outlet_id));
  const favItemSet = new Set(state.favourite_products.map((p) => p.item_id));

  const discoverMerchants: MerchantOutletCard[] = singleMerchantTown
    ? []
    : liveCards
        .filter(
          (c) =>
            !visitedOutletSet.has(c.outlet.id) &&
            !favOutletSet.has(c.outlet.id) &&
            !usedOutletIds.has(c.outlet.id)
        )
        .slice(0, 3);

  const discoverProducts: ProductWithOutlet[] = liveProducts
    .filter(
      (p) =>
        !viewedItemSet.has(p.id) &&
        !favItemSet.has(p.id) &&
        !usedProductIds.has(p.id)
    )
    .slice(0, 6);

  return {
    yourFavourites: {
      merchants: favMerchants,
      products: favProducts,
    },
    continueExploring: {
      merchants: continueMerchants,
      products: continueProducts,
    },
    recentlyViewed: {
      merchants: recentMerchants,
      products: recentProducts,
    },
    recommendedForYou: {
      products: recommendedProducts,
    },
    discoverSomethingNew: {
      merchants: discoverMerchants,
      products: discoverProducts,
    },
  };
}
