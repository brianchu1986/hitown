import {
  computeUnlockedMilestones,
  createEmptyPersonalizationState,
  MAX_FAVOURITE_MERCHANTS,
  MAX_FAVOURITE_PRODUCTS,
  MAX_RECENT_OUTLETS,
  MAX_RECENT_PRODUCTS,
  type DiscoveryMilestoneId,
  type PersonalizationStateV1,
  type RecentOutletEntry,
  type RecentProductEntry,
  type SavedMerchantEntry,
  type SavedProductEntry,
  type StorageLike,
  type TownExplorerRecord,
} from "@/lib/personalization";
import { normalizeTownId } from "@/lib/pricing";
import type { Locale, RequestCart } from "@/types/hitown";

export const CONSUMER_PROFILE_STORAGE_KEY = "hitown_consumer_profile_v1";
export const PENDING_SYNC_QUEUE_STORAGE_KEY = "hitown_pending_sync_v1";
export const PENDING_SYNC_QUEUE_PREFIX = "hitown_pending_sync_v2:";
export const ANON_AUTH_GUARD_STORAGE_KEY = "hitown_anon_auth_guard_v1";
export const CONSUMER_OWNER_STORAGE_KEY = "hitown_consumer_owner_v1";

export function getPendingSyncStorageKey(ownerKey = "guest"): string {
  const clean = typeof ownerKey === "string" && ownerKey.trim() ? ownerKey.trim() : "guest";
  return `${PENDING_SYNC_QUEUE_PREFIX}${clean}`;
}

export const MAX_PENDING_SYNC_OPS = 120;
export const ANON_AUTH_MAX_ATTEMPTS_PER_WINDOW = 3;
export const ANON_AUTH_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
export const ANON_AUTH_DISABLED_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type ConsumerAuthMode = "guest_local" | "guest_anonymous" | "authenticated";

export type ConsumerSyncStatus =
  | "idle"
  | "syncing"
  | "synced"
  | "offline"
  | "pending"
  | "local_only"
  | "error";

export interface ConsumerNotificationPreferences {
  inquiry_updates: boolean;
  local_deals: boolean;
  town_launches: boolean;
  /** Phase 1 guardrail: Web Push remains disabled until Phase 2 activation */
  push_enabled: false;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: ConsumerNotificationPreferences = {
  inquiry_updates: true,
  local_deals: false,
  town_launches: false,
  push_enabled: false,
};

export interface ConsumerProfileState {
  display_name: string | null;
  email: string | null;
  preferred_town_id: string;
  preferred_locale: Locale;
  recent_town_ids: string[];
  notification_preferences: ConsumerNotificationPreferences;
  is_anonymous: boolean;
  explorer_xp: number;
  explorer_level: number;
  cart_revision: number;
  last_synced_at: string | null;
}

export function createDefaultConsumerProfile(
  townId = "batu_pahat",
  locale: Locale = "en"
): ConsumerProfileState {
  const normalized = normalizeTownId(townId);
  return {
    display_name: null,
    email: null,
    preferred_town_id: normalized,
    preferred_locale: locale,
    recent_town_ids: [normalized],
    notification_preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
    is_anonymous: false,
    explorer_xp: 0,
    explorer_level: 1,
    cart_revision: 0,
    last_synced_at: null,
  };
}

export function sanitizeNotificationPreferences(
  raw: unknown
): ConsumerNotificationPreferences {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    inquiry_updates:
      typeof obj.inquiry_updates === "boolean"
        ? obj.inquiry_updates
        : DEFAULT_NOTIFICATION_PREFERENCES.inquiry_updates,
    local_deals:
      typeof obj.local_deals === "boolean"
        ? obj.local_deals
        : DEFAULT_NOTIFICATION_PREFERENCES.local_deals,
    town_launches:
      typeof obj.town_launches === "boolean"
        ? obj.town_launches
        : DEFAULT_NOTIFICATION_PREFERENCES.town_launches,
    // Always enforce false in Phase 1 (never activate Web Push subscriptions yet)
    push_enabled: false,
  };
}

// ============================================================================
// Bot / Crawler Guard & Anonymous Auth Rate-Limiting
// ============================================================================

const BOT_UA_PATTERN =
  /bot|crawl|spider|slurp|mediapartners|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|headlesschrome|lighthouse|pagespeed|gtmetrix|curl\/|wget\/|python-requests|go-http-client|postmanruntime/i;

export function isLikelyBotUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || typeof userAgent !== "string") return false;
  return BOT_UA_PATTERN.test(userAgent);
}

interface AnonAuthGuardRecord {
  attempts: number[];
  disabled_until_ms?: number;
}

export function canAttemptAnonymousAuth(
  storage: StorageLike | null | undefined,
  options?: { userAgent?: string | null; nowMs?: number }
): { allowed: boolean; reason: "ok" | "bot" | "provider_disabled" | "rate_limited" } {
  if (isLikelyBotUserAgent(options?.userAgent)) {
    return { allowed: false, reason: "bot" };
  }
  const now = options?.nowMs ?? Date.now();
  if (!storage) return { allowed: true, reason: "ok" };

  try {
    const raw = storage.getItem(ANON_AUTH_GUARD_STORAGE_KEY);
    if (!raw) return { allowed: true, reason: "ok" };
    const parsed = JSON.parse(raw) as AnonAuthGuardRecord;
    if (
      typeof parsed.disabled_until_ms === "number" &&
      parsed.disabled_until_ms > now
    ) {
      return { allowed: false, reason: "provider_disabled" };
    }
    const recentAttempts = Array.isArray(parsed.attempts)
      ? parsed.attempts.filter(
          (ts) => typeof ts === "number" && now - ts < ANON_AUTH_WINDOW_MS
        )
      : [];
    if (recentAttempts.length >= ANON_AUTH_MAX_ATTEMPTS_PER_WINDOW) {
      return { allowed: false, reason: "rate_limited" };
    }
    return { allowed: true, reason: "ok" };
  } catch {
    return { allowed: true, reason: "ok" };
  }
}

export function recordAnonymousAuthAttempt(
  storage: StorageLike | null | undefined,
  options?: { providerDisabled?: boolean; nowMs?: number }
): void {
  if (!storage) return;
  const now = options?.nowMs ?? Date.now();
  try {
    let attempts: number[] = [];
    let disabledUntilMs: number | undefined;
    const raw = storage.getItem(ANON_AUTH_GUARD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AnonAuthGuardRecord;
      if (Array.isArray(parsed.attempts)) {
        attempts = parsed.attempts.filter(
          (ts) => typeof ts === "number" && now - ts < ANON_AUTH_WINDOW_MS
        );
      }
      if (typeof parsed.disabled_until_ms === "number" && parsed.disabled_until_ms > now) {
        disabledUntilMs = parsed.disabled_until_ms;
      }
    }
    attempts.push(now);
    if (options?.providerDisabled) {
      disabledUntilMs = now + ANON_AUTH_DISABLED_TTL_MS;
    }
    const next: AnonAuthGuardRecord = {
      attempts: attempts.slice(-10),
      ...(disabledUntilMs ? { disabled_until_ms: disabledUntilMs } : {}),
    };
    storage.setItem(ANON_AUTH_GUARD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors cleanly
  }
}

// ============================================================================
// Non-Financial Gamification Progression (Explorer XP & Level)
// ============================================================================

export type EngagementTrackType =
  | "mission"
  | "collectible"
  | "seasonal_challenge"
  | "minigame";

export type ProgressionEventKind =
  | "verified_outlet_visit"
  | "verified_item_view"
  | "verified_favourite"
  | "milestone_unlock"
  | "town_stamp"
  | "mission_progress"
  | "collectible_grant"
  | "seasonal_challenge"
  | "minigame_completion";

export interface ConsumerEngagementProgress {
  track_type: EngagementTrackType;
  track_key: string;
  town_id: string | null;
  progress_value: number;
  target_value: number;
  completed_at: string | null;
  metadata: Record<string, unknown>;
}

export const MILESTONE_XP_AWARDS: Record<DiscoveryMilestoneId, number> = {
  first_spot: 25,
  curious_taster: 35,
  local_regular: 60,
  neighborhood_pro: 100,
  town_hopper: 80,
  favourite_curator: 50,
};

export interface ExplorerProgression {
  xp: number;
  level: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  levelProgressPct: number;
  unlockedMilestones: DiscoveryMilestoneId[];
}

const LEVEL_THRESHOLDS = [0, 60, 150, 280, 450, 700];

export function computeExplorerProgression(
  state: PersonalizationStateV1
): ExplorerProgression {
  const unlocked = Array.from(
    new Set<DiscoveryMilestoneId>([
      ...state.unlocked_milestones,
      ...computeUnlockedMilestones(state),
    ])
  );

  const milestoneXp = unlocked.reduce(
    (sum, id) => sum + (MILESTONE_XP_AWARDS[id] ?? 0),
    0
  );

  // Small deterministic exploration bonus per verified town stamp & saved item (non-financial)
  const verifiedTownStamps = Object.values(state.explorer_by_town).filter(
    (rec) => rec.visited_outlet_ids.length > 0 || rec.viewed_item_ids.length > 0
  );
  const stampXp = Math.min(200, verifiedTownStamps.length * 15);
  const totalXp = milestoneXp + stampXp;

  let level = 1;
  for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
    if (totalXp >= LEVEL_THRESHOLDS[i]) {
      level = i + 1;
    }
  }

  const floorXp = LEVEL_THRESHOLDS[Math.min(level - 1, LEVEL_THRESHOLDS.length - 1)] ?? 0;
  const nextXp =
    level < LEVEL_THRESHOLDS.length
      ? LEVEL_THRESHOLDS[level]
      : floorXp + 250;
  const span = Math.max(1, nextXp - floorXp);
  const pct =
    level >= LEVEL_THRESHOLDS.length
      ? 100
      : Math.min(100, Math.round(((totalXp - floorXp) / span) * 100));

  return {
    xp: totalXp,
    level,
    currentLevelFloorXp: floorXp,
    nextLevelXp: nextXp,
    levelProgressPct: pct,
    unlockedMilestones: unlocked,
  };
}

// ============================================================================
// Offline Pending-Sync Queue (Deduplicated, Bounded, Conflict-Safe)
// ============================================================================

export type PendingSyncOpType =
  | "profile_update"
  | "notification_prefs_update"
  | "fav_merchant_add"
  | "fav_merchant_remove"
  | "fav_product_add"
  | "fav_product_remove"
  | "recent_outlet_add"
  | "recent_product_add"
  | "clear_history"
  | "clear_personalization"
  | "cart_upsert"
  | "cart_clear";

export interface PendingSyncOperation {
  operation_id: string;
  op_type: PendingSyncOpType;
  client_timestamp: string;
  payload?: Record<string, unknown>;
}

export function createSyncOperationId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `op_${Date.now().toString(36)}_${rand}`;
}

/**
 * Compacts redundant pending operations before persisting or flushing:
 * - Multiple `profile_update` / `notification_prefs_update` / `cart_*` collapse to latest.
 * - Opposite favourite toggles for the same merchant/product cancel or keep latest state.
 * - `clear_personalization` supersedes earlier personalization ops (preserving profile/cart).
 */
export function compactSyncQueue(
  queue: PendingSyncOperation[]
): PendingSyncOperation[] {
  const out: PendingSyncOperation[] = [];

  for (const op of queue) {
    if (!op || typeof op !== "object" || !op.operation_id || !op.op_type) continue;

    if (op.op_type === "profile_update") {
      const idx = out.findIndex((item) => item.op_type === "profile_update");
      if (idx >= 0) {
        out[idx] = {
          ...op,
          payload: { ...(out[idx].payload || {}), ...(op.payload || {}) },
        };
      } else {
        out.push(op);
      }
      continue;
    }

    if (op.op_type === "notification_prefs_update") {
      const idx = out.findIndex((item) => item.op_type === "notification_prefs_update");
      if (idx >= 0) out[idx] = op;
      else out.push(op);
      continue;
    }

    if (op.op_type === "cart_upsert" || op.op_type === "cart_clear") {
      for (let i = out.length - 1; i >= 0; i--) {
        if (out[i].op_type === "cart_upsert" || out[i].op_type === "cart_clear") {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "clear_personalization") {
      for (let i = out.length - 1; i >= 0; i--) {
        const t = out[i].op_type;
        if (
          t === "fav_merchant_add" ||
          t === "fav_merchant_remove" ||
          t === "fav_product_add" ||
          t === "fav_product_remove" ||
          t === "recent_outlet_add" ||
          t === "recent_product_add" ||
          t === "clear_history" ||
          t === "clear_personalization"
        ) {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "clear_history") {
      for (let i = out.length - 1; i >= 0; i--) {
        const t = out[i].op_type;
        if (t === "recent_outlet_add" || t === "recent_product_add" || t === "clear_history") {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "fav_merchant_add" || op.op_type === "fav_merchant_remove") {
      const key = `${String(op.payload?.merchant_id || "")}::${String(op.payload?.outlet_id || "")}`;
      for (let i = out.length - 1; i >= 0; i--) {
        if (
          (out[i].op_type === "fav_merchant_add" || out[i].op_type === "fav_merchant_remove") &&
          `${String(out[i].payload?.merchant_id || "")}::${String(out[i].payload?.outlet_id || "")}` ===
            key
        ) {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "fav_product_add" || op.op_type === "fav_product_remove") {
      const key = `${String(op.payload?.outlet_id || "")}::${String(op.payload?.item_id || "")}`;
      for (let i = out.length - 1; i >= 0; i--) {
        if (
          (out[i].op_type === "fav_product_add" || out[i].op_type === "fav_product_remove") &&
          `${String(out[i].payload?.outlet_id || "")}::${String(out[i].payload?.item_id || "")}` ===
            key
        ) {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "recent_outlet_add") {
      const outletId = String(op.payload?.outlet_id || "");
      for (let i = out.length - 1; i >= 0; i--) {
        if (out[i].op_type === "recent_outlet_add" && String(out[i].payload?.outlet_id || "") === outletId) {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    if (op.op_type === "recent_product_add") {
      const key = `${String(op.payload?.outlet_id || "")}::${String(op.payload?.item_id || "")}`;
      for (let i = out.length - 1; i >= 0; i--) {
        if (
          out[i].op_type === "recent_product_add" &&
          `${String(out[i].payload?.outlet_id || "")}::${String(out[i].payload?.item_id || "")}` ===
            key
        ) {
          out.splice(i, 1);
        }
      }
      out.push(op);
      continue;
    }

    out.push(op);
  }

  return out.slice(-MAX_PENDING_SYNC_OPS);
}

export function enqueueSyncOperation(
  queue: PendingSyncOperation[],
  op: Omit<PendingSyncOperation, "operation_id" | "client_timestamp"> & {
    operation_id?: string;
    client_timestamp?: string;
  }
): PendingSyncOperation[] {
  const nextOp: PendingSyncOperation = {
    operation_id: op.operation_id || createSyncOperationId(),
    op_type: op.op_type,
    client_timestamp: op.client_timestamp || new Date().toISOString(),
    ...(op.payload ? { payload: op.payload } : {}),
  };
  return compactSyncQueue([...queue, nextOp]);
}

export function loadPendingSyncQueue(
  storage: StorageLike | null | undefined,
  ownerKey = "guest"
): PendingSyncOperation[] {
  if (!storage) return [];
  try {
    const scopedKey = getPendingSyncStorageKey(ownerKey);
    const raw = storage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return compactSyncQueue(parsed as PendingSyncOperation[]);
    }
    // One-time migration fallback from legacy v1 global key for guest sessions only
    if (ownerKey === "guest") {
      const legacyRaw = storage.getItem(PENDING_SYNC_QUEUE_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) {
          const compacted = compactSyncQueue(parsed as PendingSyncOperation[]);
          if (compacted.length > 0) {
            storage.setItem(scopedKey, JSON.stringify(compacted));
          }
          storage.removeItem(PENDING_SYNC_QUEUE_STORAGE_KEY);
          return compacted;
        }
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function savePendingSyncQueue(
  storage: StorageLike | null | undefined,
  queue: PendingSyncOperation[],
  ownerKey = "guest"
): void {
  if (!storage) return;
  try {
    const scopedKey = getPendingSyncStorageKey(ownerKey);
    const compacted = compactSyncQueue(queue);
    if (compacted.length === 0) {
      storage.removeItem(scopedKey);
    } else {
      storage.setItem(scopedKey, JSON.stringify(compacted));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPendingSyncQueue(
  storage: StorageLike | null | undefined,
  ownerKey = "guest"
): void {
  if (!storage) return;
  try {
    storage.removeItem(getPendingSyncStorageKey(ownerKey));
    if (ownerKey === "guest") {
      storage.removeItem(PENDING_SYNC_QUEUE_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Converts local-only guest data into explicit operation-based sync items
 * when a purely local guest signs into or creates a cloud account for the
 * first time. Deliberately NEVER emits operations for `legacy_visited_outlet_ids`,
 * `explorer_by_town`, or `unlocked_milestones` — all gamification progression is
 * strictly server-authoritative after verifying real marketplace entities.
 */
export function buildGuestUpgradeSyncOperations(params: {
  personalization: PersonalizationStateV1;
  profile: ConsumerProfileState;
  cart: RequestCart | null;
}): PendingSyncOperation[] {
  const ops: PendingSyncOperation[] = [];
  const now = new Date().toISOString();

  ops.push({
    operation_id: createSyncOperationId(),
    op_type: "profile_update",
    client_timestamp: now,
    payload: {
      ...(params.profile.display_name ? { display_name: params.profile.display_name } : {}),
      preferred_town_id: params.profile.preferred_town_id,
      preferred_locale: params.profile.preferred_locale,
      recent_town_ids: params.profile.recent_town_ids,
    },
  });

  for (const m of params.personalization.favourite_merchants) {
    ops.push({
      operation_id: createSyncOperationId(),
      op_type: "fav_merchant_add",
      client_timestamp: m.saved_at || now,
      payload: {
        merchant_id: m.merchant_id,
        outlet_id: m.outlet_id,
        town_id: m.town_id,
        ...(m.label_hint ? { label_hint: m.label_hint } : {}),
      },
    });
  }

  for (const p of params.personalization.favourite_products) {
    ops.push({
      operation_id: createSyncOperationId(),
      op_type: "fav_product_add",
      client_timestamp: p.saved_at || now,
      payload: {
        item_id: p.item_id,
        merchant_id: p.merchant_id,
        outlet_id: p.outlet_id,
        town_id: p.town_id,
        ...(p.label_hint ? { label_hint: p.label_hint } : {}),
      },
    });
  }

  for (const o of params.personalization.recent_outlets) {
    ops.push({
      operation_id: createSyncOperationId(),
      op_type: "recent_outlet_add",
      client_timestamp: o.viewed_at || now,
      payload: {
        merchant_id: o.merchant_id,
        outlet_id: o.outlet_id,
        town_id: o.town_id,
        ...(o.category_id ? { category_id: o.category_id } : {}),
      },
    });
  }

  for (const p of params.personalization.recent_products) {
    ops.push({
      operation_id: createSyncOperationId(),
      op_type: "recent_product_add",
      client_timestamp: p.viewed_at || now,
      payload: {
        item_id: p.item_id,
        merchant_id: p.merchant_id,
        outlet_id: p.outlet_id,
        town_id: p.town_id,
        ...(p.category_id ? { category_id: p.category_id } : {}),
      },
    });
  }

  if (params.cart && params.cart.items.length > 0) {
    ops.push({
      operation_id: createSyncOperationId(),
      op_type: "cart_upsert",
      client_timestamp: now,
      payload: {
        cart: params.cart,
      },
    });
  }

  return compactSyncQueue(ops);
}

// ============================================================================
// Local Consumer Profile Cache Helpers
// ============================================================================

export function loadLocalConsumerProfile(
  storage: StorageLike | null | undefined,
  fallbackTown = "batu_pahat",
  fallbackLocale: Locale = "en"
): ConsumerProfileState {
  const base = createDefaultConsumerProfile(fallbackTown, fallbackLocale);
  if (!storage) return base;
  try {
    const raw = storage.getItem(CONSUMER_PROFILE_STORAGE_KEY);
    if (!raw) return base;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return base;
    return {
      display_name:
        typeof obj.display_name === "string" && obj.display_name.trim()
          ? obj.display_name.trim().slice(0, 80)
          : null,
      email:
        typeof obj.email === "string" && obj.email.trim()
          ? obj.email.trim().toLowerCase()
          : null,
      preferred_town_id:
        typeof obj.preferred_town_id === "string" && obj.preferred_town_id.trim()
          ? normalizeTownId(obj.preferred_town_id)
          : base.preferred_town_id,
      preferred_locale:
        obj.preferred_locale === "en" ||
        obj.preferred_locale === "bm" ||
        obj.preferred_locale === "zh"
          ? obj.preferred_locale
          : base.preferred_locale,
      recent_town_ids: Array.isArray(obj.recent_town_ids)
        ? obj.recent_town_ids
            .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
            .map((v) => normalizeTownId(v))
            .slice(0, 5)
        : base.recent_town_ids,
      notification_preferences: sanitizeNotificationPreferences(
        obj.notification_preferences
      ),
      is_anonymous: Boolean(obj.is_anonymous),
      explorer_xp:
        typeof obj.explorer_xp === "number" && Number.isFinite(obj.explorer_xp)
          ? Math.max(0, Math.round(obj.explorer_xp))
          : 0,
      explorer_level:
        typeof obj.explorer_level === "number" && Number.isFinite(obj.explorer_level)
          ? Math.max(1, Math.round(obj.explorer_level))
          : 1,
      cart_revision:
        typeof obj.cart_revision === "number" && Number.isFinite(obj.cart_revision)
          ? Math.max(0, Math.round(obj.cart_revision))
          : 0,
      last_synced_at:
        typeof obj.last_synced_at === "string" && Number.isFinite(Date.parse(obj.last_synced_at))
          ? obj.last_synced_at
          : null,
    };
  } catch {
    return base;
  }
}

export function saveLocalConsumerProfile(
  storage: StorageLike | null | undefined,
  profile: ConsumerProfileState
): void {
  if (!storage) return;
  try {
    storage.setItem(CONSUMER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {}
}

export function clearLocalConsumerProfile(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(CONSUMER_PROFILE_STORAGE_KEY);
  } catch {}
}

// ============================================================================
// Conflict-Safe Merge (Guest Local + Cloud Account on Sign-In / Upgrade)
// ============================================================================

function safeTimeMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergePersonalizationStates(
  local: PersonalizationStateV1,
  remote: PersonalizationStateV1
): PersonalizationStateV1 {
  const favMerchantsMap = new Map<string, SavedMerchantEntry>();
  for (const item of [...remote.favourite_merchants, ...local.favourite_merchants]) {
    const key = `${item.merchant_id}::${item.outlet_id}`;
    const existing = favMerchantsMap.get(key);
    if (!existing || safeTimeMs(item.saved_at) > safeTimeMs(existing.saved_at)) {
      favMerchantsMap.set(key, item);
    }
  }
  const favourite_merchants = Array.from(favMerchantsMap.values())
    .sort((a, b) => safeTimeMs(b.saved_at) - safeTimeMs(a.saved_at))
    .slice(0, MAX_FAVOURITE_MERCHANTS);

  const favProductsMap = new Map<string, SavedProductEntry>();
  for (const item of [...remote.favourite_products, ...local.favourite_products]) {
    const key = `${item.outlet_id}::${item.item_id}`;
    const existing = favProductsMap.get(key);
    if (!existing || safeTimeMs(item.saved_at) > safeTimeMs(existing.saved_at)) {
      favProductsMap.set(key, item);
    }
  }
  const favourite_products = Array.from(favProductsMap.values())
    .sort((a, b) => safeTimeMs(b.saved_at) - safeTimeMs(a.saved_at))
    .slice(0, MAX_FAVOURITE_PRODUCTS);

  const recentOutletsMap = new Map<string, RecentOutletEntry>();
  for (const item of [...remote.recent_outlets, ...local.recent_outlets]) {
    const existing = recentOutletsMap.get(item.outlet_id);
    if (!existing || safeTimeMs(item.viewed_at) > safeTimeMs(existing.viewed_at)) {
      recentOutletsMap.set(item.outlet_id, item);
    }
  }
  const recent_outlets = Array.from(recentOutletsMap.values())
    .sort((a, b) => safeTimeMs(b.viewed_at) - safeTimeMs(a.viewed_at))
    .slice(0, MAX_RECENT_OUTLETS);

  const recentProductsMap = new Map<string, RecentProductEntry>();
  for (const item of [...remote.recent_products, ...local.recent_products]) {
    const key = `${item.outlet_id}::${item.item_id}`;
    const existing = recentProductsMap.get(key);
    if (!existing || safeTimeMs(item.viewed_at) > safeTimeMs(existing.viewed_at)) {
      recentProductsMap.set(key, item);
    }
  }
  const recent_products = Array.from(recentProductsMap.values())
    .sort((a, b) => safeTimeMs(b.viewed_at) - safeTimeMs(a.viewed_at))
    .slice(0, MAX_RECENT_PRODUCTS);

  const explorer_by_town: Record<string, TownExplorerRecord> = {};
  const allTownKeys = new Set([
    ...Object.keys(remote.explorer_by_town),
    ...Object.keys(local.explorer_by_town),
  ]);

  for (const rawKey of allTownKeys) {
    const key = normalizeTownId(rawKey);
    const r = remote.explorer_by_town[key];
    const l = local.explorer_by_town[key];
    if (r && l) {
      explorer_by_town[key] = {
        town_id: key,
        visited_outlet_ids: Array.from(
          new Set([...r.visited_outlet_ids, ...l.visited_outlet_ids])
        ).slice(0, 200),
        viewed_item_ids: Array.from(
          new Set([...r.viewed_item_ids, ...l.viewed_item_ids])
        ).slice(0, 200),
        first_explored_at:
          safeTimeMs(r.first_explored_at) <= safeTimeMs(l.first_explored_at)
            ? r.first_explored_at
            : l.first_explored_at,
        last_explored_at:
          safeTimeMs(r.last_explored_at) >= safeTimeMs(l.last_explored_at)
            ? r.last_explored_at
            : l.last_explored_at,
      };
    } else if (r || l) {
      const only = (r || l)!;
      explorer_by_town[key] = { ...only, town_id: key };
    }
  }

  const verifiedOutlets = new Set<string>();
  for (const rec of Object.values(explorer_by_town)) {
    for (const id of rec.visited_outlet_ids) verifiedOutlets.add(id);
  }
  const legacy_visited_outlet_ids = Array.from(
    new Set([
      ...(remote.legacy_visited_outlet_ids || []),
      ...(local.legacy_visited_outlet_ids || []),
    ])
  ).filter((id) => !verifiedOutlets.has(id));

  const mergedDraft: PersonalizationStateV1 = {
    ...createEmptyPersonalizationState(),
    favourite_merchants,
    favourite_products,
    recent_outlets,
    recent_products,
    explorer_by_town,
    legacy_visited_outlet_ids,
    unlocked_milestones: Array.from(
      new Set<DiscoveryMilestoneId>([
        ...remote.unlocked_milestones,
        ...local.unlocked_milestones,
      ])
    ),
  };

  return {
    ...mergedDraft,
    unlocked_milestones: Array.from(
      new Set<DiscoveryMilestoneId>([
        ...mergedDraft.unlocked_milestones,
        ...computeUnlockedMilestones(mergedDraft),
      ])
    ),
  };
}

export interface ConsumerCloudSnapshot {
  schema_ready: boolean;
  user_id: string;
  is_anonymous: boolean;
  email: string | null;
  profile: ConsumerProfileState;
  personalization: PersonalizationStateV1;
  cart: RequestCart | null;
  engagement_progress?: ConsumerEngagementProgress[];
  synced_at: string;
}

export interface ConsumerSyncBatchResponse extends ConsumerCloudSnapshot {
  applied_op_ids: string[];
  duplicate_op_ids: string[];
  stale_op_ids: string[];
}
