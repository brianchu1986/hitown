import { normalizeTownId } from "@/lib/pricing";
import type {
  Locale,
  MerchantOutletCard,
  Outlet,
  OutletAccessibility,
  OutletAccessibilityAssertion,
  OutletAccessibilityKey,
  OutletAccessibilityStatus,
  OutletCoordinates,
  OutletLocation,
  OutletLocationSource,
  OutletLocationVerificationStatus,
  OutletNearbyFacility,
  OutletNearbyFacilityType,
  Town,
} from "@/types/hitown";

// ============================================================================
// HT-LOC01 / HT-LOC02 Pure Location, Accessibility, Haversine & GPS Utilities
// Reusable across PWA UI and future HT-AI03 / HT-LOC03 without side effects.
// ============================================================================

export const OUTLET_ACCESSIBILITY_KEYS: readonly OutletAccessibilityKey[] = [
  "wheelchair_accessible_entrance",
  "wheelchair_accessible_seating",
  "accessible_toilet",
  "step_free_access",
  "oku_parking",
  "family_friendly_facilities",
  "baby_changing_facilities",
] as const;

export const OUTLET_NEARBY_FACILITY_TYPES: readonly OutletNearbyFacilityType[] = [
  "onsite_surau",
  "nearby_surau",
  "public_parking",
  "accessible_parking",
  "nearby_public_toilets",
] as const;

export const NEARBY_RADIUS_OPTIONS_KM: readonly (number | null)[] = [1, 3, 5, 10, null] as const;

export const GPS_LOW_ACCURACY_THRESHOLD_METERS = 500;
export const GPS_STALE_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes
const EARTH_RADIUS_METERS = 6_371_000;

const VALID_SOURCES = new Set<Exclude<OutletLocationSource, null>>([
  "merchant_declared",
  "independently_verified",
]);

const VALID_VERIFICATION_STATUSES = new Set<OutletLocationVerificationStatus>([
  "unverified",
  "merchant_declared",
  "independently_verified",
]);

const VALID_ACCESSIBILITY_STATUSES = new Set<OutletAccessibilityStatus>(["yes", "no", "unknown"]);
const VALID_FACILITY_TYPES = new Set<OutletNearbyFacilityType>(OUTLET_NEARBY_FACILITY_TYPES);

/**
 * Strictly validates a complete latitude/longitude coordinate pair.
 * - Accepts finite numbers with -90 <= latitude <= 90 and -180 <= longitude <= 180.
 * - Explicitly treats `0` (including `{ latitude: 0, longitude: 0 }`) as valid.
 * - Rejects partial pairs, null/undefined, non-numbers, NaN, Infinity, or out-of-range values.
 * - NEVER substitutes town centers or combines partial coordinates across sources.
 */
export function validateCoordinates(raw: unknown): OutletCoordinates | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const lat = obj.latitude;
  const lng = obj.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function normalizeLocationSource(raw: unknown): OutletLocationSource {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim() as Exclude<OutletLocationSource, null>;
  return VALID_SOURCES.has(trimmed) ? trimmed : null;
}

function normalizeUtcTimestamp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function normalizePublicAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, 300);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalizes HT-LOC01 `location` while preserving legacy `address` compatibility.
 *
 * Rules:
 * - When `rawLocation` is provided (OpenAPI 1.3), it is authoritative (including explicit
 *   `coordinates: null` removal — NEVER re-fills coordinates from legacy `address` or town centers).
 * - When `rawLocation` is absent (older releases), falls back to legacy `address` as `unverified`.
 * - Verification evidence (`verification_status`, `source`, `last_verified_at`) is normalized
 *   strictly; unverified entries always have `source: null` and `last_verified_at: null`.
 * - A verified/declared address may legally have `coordinates: null`; UI must never imply
 *   verified coordinates when `coordinates === null`.
 */
export function normalizeOutletLocation(
  rawLocation: unknown,
  legacyAddress?: {
    display_address?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null
): OutletLocation {
  if (rawLocation && typeof rawLocation === "object" && !Array.isArray(rawLocation)) {
    const obj = rawLocation as Record<string, unknown>;
    const publicAddress = normalizePublicAddress(obj.public_address);
    const coordinates = validateCoordinates(obj.coordinates);

    const rawStatus =
      typeof obj.verification_status === "string"
        ? (obj.verification_status.trim() as OutletLocationVerificationStatus)
        : "unverified";
    const verificationStatus: OutletLocationVerificationStatus = VALID_VERIFICATION_STATUSES.has(
      rawStatus
    )
      ? rawStatus
      : "unverified";

    if (verificationStatus === "unverified") {
      return {
        public_address: publicAddress,
        coordinates,
        verification_status: "unverified",
        source: null,
        last_verified_at: null,
      };
    }

    const source = normalizeLocationSource(obj.source) ?? verificationStatus;
    const lastVerifiedAt = normalizeUtcTimestamp(obj.last_verified_at);

    return {
      public_address: publicAddress,
      coordinates,
      verification_status: verificationStatus,
      source,
      last_verified_at: lastVerifiedAt,
    };
  }

  // Legacy compatibility when `location` is omitted by older responses: strictly `unverified`.
  const legacyPublicAddress = normalizePublicAddress(legacyAddress?.display_address);
  const legacyCoords = validateCoordinates(legacyAddress);
  return {
    public_address: legacyPublicAddress,
    coordinates: legacyCoords,
    verification_status: "unverified",
    source: null,
    last_verified_at: null,
  };
}

export function createUnknownAccessibility(): OutletAccessibility {
  return {
    wheelchair_accessible_entrance: { status: "unknown", source: null, last_verified_at: null },
    wheelchair_accessible_seating: { status: "unknown", source: null, last_verified_at: null },
    accessible_toilet: { status: "unknown", source: null, last_verified_at: null },
    step_free_access: { status: "unknown", source: null, last_verified_at: null },
    oku_parking: { status: "unknown", source: null, last_verified_at: null },
    family_friendly_facilities: { status: "unknown", source: null, last_verified_at: null },
    baby_changing_facilities: { status: "unknown", source: null, last_verified_at: null },
  };
}

/**
 * Normalizes HT-LOC01 `accessibility` assertions.
 * - Never treats `unknown` as `yes` or `no`.
 * - Enforces `source: null` and `last_verified_at: null` whenever `status === "unknown"`.
 * - Never infers accessibility from photos, categories, or facility names.
 */
export function normalizeOutletAccessibility(rawAccessibility: unknown): OutletAccessibility {
  const result = createUnknownAccessibility();
  if (!rawAccessibility || typeof rawAccessibility !== "object" || Array.isArray(rawAccessibility)) {
    return result;
  }
  const obj = rawAccessibility as Record<string, unknown>;

  for (const key of OUTLET_ACCESSIBILITY_KEYS) {
    const entry = obj[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const attr = entry as Record<string, unknown>;
    const rawStatus =
      typeof attr.status === "string" ? (attr.status.trim() as OutletAccessibilityStatus) : "unknown";
    const status: OutletAccessibilityStatus = VALID_ACCESSIBILITY_STATUSES.has(rawStatus)
      ? rawStatus
      : "unknown";

    if (status === "unknown") {
      result[key] = { status: "unknown", source: null, last_verified_at: null };
    } else {
      result[key] = {
        status,
        source: normalizeLocationSource(attr.source),
        last_verified_at: normalizeUtcTimestamp(attr.last_verified_at),
      };
    }
  }

  return result;
}

/**
 * Normalizes HT-LOC01 `nearby_facilities` list (prepared for HT-LOC03).
 * - Deduplicates to at most one named facility per allowed type (max 5).
 * - Empty list `[]` means no facility data was disclosed (NOT proven absent).
 */
export function normalizeOutletNearbyFacilities(rawFacilities: unknown): OutletNearbyFacility[] {
  if (!Array.isArray(rawFacilities)) return [];
  const byType = new Map<OutletNearbyFacilityType, OutletNearbyFacility>();

  for (const item of rawFacilities) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawType = typeof obj.type === "string" ? (obj.type.trim() as OutletNearbyFacilityType) : null;
    if (!rawType || !VALID_FACILITY_TYPES.has(rawType)) continue;
    if (byType.has(rawType)) continue;

    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 150) : "";
    if (!name) continue;

    byType.set(rawType, {
      type: rawType,
      name,
      coordinates: validateCoordinates(obj.coordinates),
      source: normalizeLocationSource(obj.source),
      last_verified_at: normalizeUtcTimestamp(obj.last_verified_at),
    });

    if (byType.size >= 5) break;
  }

  return Array.from(byType.values());
}

// ============================================================================
// Pure Haversine Straight-Line Distance & Deterministic Ranking
// ============================================================================

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes straight-line great-circle (Haversine) distance in meters between two valid coordinates.
 * Returns `null` if either coordinate pair is invalid.
 */
export function computeHaversineDistanceMeters(
  from: OutletCoordinates | null | undefined,
  to: OutletCoordinates | null | undefined
): number | null {
  const a = validateCoordinates(from);
  const b = validateCoordinates(to);
  if (!a || !b) return null;

  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Formats an approximate straight-line distance in `EN`, `BM`, or `中文`.
 * Always communicates approximation clearly; NEVER presents driving routes or travel times.
 */
export function formatApproximateDistance(distanceMeters: number, locale: Locale): string {
  const safeMeters = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  if (safeMeters < 1000) {
    const roundedMeters = Math.max(10, Math.round(safeMeters / 10) * 10);
    if (locale === "bm") return `Kira-kira ${roundedMeters} m dari sini`;
    if (locale === "zh") return `距离约 ${roundedMeters} 米`;
    return `About ${roundedMeters} m away`;
  }

  const km = safeMeters / 1000;
  const formattedKm = km < 10 ? km.toFixed(1) : (Math.round(km * 2) / 2).toFixed(1).replace(/\.0$/, "");
  if (locale === "bm") return `Kira-kira ${formattedKm} km dari sini`;
  if (locale === "zh") return `距离约 ${formattedKm} 公里`;
  return `About ${formattedKm} km away`;
}

/**
 * Compact badge version for tight mobile cards (still clearly approximate).
 */
export function formatCompactApproximateDistance(distanceMeters: number, locale: Locale): string {
  const safeMeters = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  if (safeMeters < 1000) {
    const roundedMeters = Math.max(10, Math.round(safeMeters / 10) * 10);
    if (locale === "bm") return `~${roundedMeters} m`;
    if (locale === "zh") return `约 ${roundedMeters} 米`;
    return `~${roundedMeters} m`;
  }
  const km = safeMeters / 1000;
  const formattedKm = km < 10 ? km.toFixed(1) : (Math.round(km * 2) / 2).toFixed(1).replace(/\.0$/, "");
  if (locale === "bm") return `~${formattedKm} km`;
  if (locale === "zh") return `约 ${formattedKm} 公里`;
  return `~${formattedKm} km`;
}

/**
 * Returns the paired coordinates for an outlet strictly from `outlet.location.coordinates`.
 * Never substitutes town centers or fabricates coordinates.
 */
export function getOutletCoordinates(outlet: Pick<Outlet, "location">): OutletCoordinates | null {
  return validateCoordinates(outlet.location?.coordinates);
}

export interface RankedMerchantCard {
  card: MerchantOutletCard;
  distanceMeters: number;
}

export interface NearbyMerchantRankingResult {
  withDistance: RankedMerchantCard[];
  withoutCoordinates: MerchantOutletCard[];
  excludedByRadiusCount: number;
}

/**
 * Deterministically ranks town-scoped merchant outlets by Haversine straight-line distance
 * with stable `outlet.id` tie-breaking.
 *
 * Guardrails:
 * - Never crosses town boundaries silently when `townId` is supplied.
 * - Never hides unknown-coordinate outlets silently; returns them cleanly in `withoutCoordinates`.
 * - Applies optional `maxDistanceKm` filter only to coordinate-known outlets while tracking count.
 */
export function rankMerchantCardsByDistance(
  cards: MerchantOutletCard[],
  userCoords: OutletCoordinates | null | undefined,
  options?: {
    townId?: string;
    maxDistanceKm?: number | null;
  }
): NearbyMerchantRankingResult {
  const validUserCoords = validateCoordinates(userCoords);
  const targetTown = options?.townId ? normalizeTownId(options.townId) : null;
  const scopedCards = targetTown
    ? cards.filter((c) => normalizeTownId(c.outlet.town_id) === targetTown)
    : cards;

  if (!validUserCoords) {
    return {
      withDistance: [],
      withoutCoordinates: [...scopedCards],
      excludedByRadiusCount: 0,
    };
  }

  const maxMeters =
    typeof options?.maxDistanceKm === "number" &&
    Number.isFinite(options.maxDistanceKm) &&
    options.maxDistanceKm > 0
      ? options.maxDistanceKm * 1000
      : null;

  const withDistance: RankedMerchantCard[] = [];
  const withoutCoordinates: MerchantOutletCard[] = [];
  let excludedByRadiusCount = 0;

  for (const card of scopedCards) {
    const outletCoords = getOutletCoordinates(card.outlet);
    if (!outletCoords) {
      withoutCoordinates.push(card);
      continue;
    }
    const distanceMeters = computeHaversineDistanceMeters(validUserCoords, outletCoords);
    if (distanceMeters === null) {
      withoutCoordinates.push(card);
      continue;
    }
    if (maxMeters !== null && distanceMeters > maxMeters) {
      excludedByRadiusCount += 1;
      continue;
    }
    withDistance.push({ card, distanceMeters });
  }

  withDistance.sort((a, b) => {
    const diff = a.distanceMeters - b.distanceMeters;
    if (Math.abs(diff) > 1e-6) return diff;
    return a.card.outlet.id.localeCompare(b.card.outlet.id);
  });

  withoutCoordinates.sort((a, b) => a.outlet.id.localeCompare(b.outlet.id));

  return {
    withDistance,
    withoutCoordinates,
    excludedByRadiusCount,
  };
}

// ============================================================================
// Confirmation-Only Nearest Authoritative Town Suggestion
// ============================================================================

export interface TownSuggestionResult {
  town: Town;
  distanceKm: number;
  isDifferentFromCurrent: boolean;
  isActive: boolean;
}

/**
 * Finds the nearest authoritative town using ONLY towns that already carry valid coordinates.
 * NEVER invents missing town coordinates, NEVER silently switches towns, and NEVER activates
 * `coming_soon` or `suspended` towns.
 */
export function suggestNearestAuthoritativeTown(
  towns: Town[],
  userCoords: OutletCoordinates | null | undefined,
  currentTownId: string,
  maxDistanceKm = 150
): TownSuggestionResult | null {
  const validCoords = validateCoordinates(userCoords);
  if (!validCoords) return null;

  let best: { town: Town; distanceKm: number } | null = null;
  for (const town of towns) {
    const townCoords = validateCoordinates({
      latitude: town.center_lat,
      longitude: town.center_lng,
    });
    if (!townCoords) continue;

    const meters = computeHaversineDistanceMeters(validCoords, townCoords);
    if (meters === null) continue;
    const distanceKm = meters / 1000;
    if (distanceKm > maxDistanceKm) continue;

    if (
      !best ||
      distanceKm < best.distanceKm - 1e-6 ||
      (Math.abs(distanceKm - best.distanceKm) <= 1e-6 && town.id.localeCompare(best.town.id) < 0)
    ) {
      best = { town, distanceKm };
    }
  }

  if (!best) return null;
  const normalizedCurrent = normalizeTownId(currentTownId);
  return {
    town: best.town,
    distanceKm: best.distanceKm,
    isDifferentFromCurrent: normalizeTownId(best.town.id) !== normalizedCurrent,
    isActive: best.town.status === "active",
  };
}

// ============================================================================
// Privacy-Safe Directions URL & Accessibility Provenance Helpers
// ============================================================================

/**
 * Builds a URL-encoded Google Maps directions/place URL using ONLY the outlet's public
 * coordinates or public address.
 *
 * PRIVACY INVARIANT: NEVER includes customer coordinates as `origin` or in any query param.
 * Returns `null` when neither verified/available coordinates nor public address exist.
 */
export function buildOutletDirectionsUrl(
  outlet: Pick<Outlet, "outlet_name" | "address_line" | "location">
): string | null {
  const coords = getOutletCoordinates(outlet);
  if (coords) {
    const dest = `${coords.latitude},${coords.longitude}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  }

  const publicAddress = (outlet.location?.public_address || outlet.address_line || "").trim();
  if (!publicAddress) return null;

  const destinationQuery =
    outlet.outlet_name &&
    !publicAddress.toLowerCase().includes(outlet.outlet_name.trim().toLowerCase())
      ? `${outlet.outlet_name.trim()}, ${publicAddress}`
      : publicAddress;

  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destinationQuery)}`;
}

export interface AccessibilityDisplayEntry {
  key: OutletAccessibilityKey;
  assertion: OutletAccessibilityAssertion;
}

export function summarizeOutletAccessibility(accessibility?: OutletAccessibility | null): {
  disclosed: AccessibilityDisplayEntry[];
  undisclosed: OutletAccessibilityKey[];
  hasAnyDisclosed: boolean;
} {
  const normalized = accessibility ?? createUnknownAccessibility();
  const disclosed: AccessibilityDisplayEntry[] = [];
  const undisclosed: OutletAccessibilityKey[] = [];

  for (const key of OUTLET_ACCESSIBILITY_KEYS) {
    const assertion = normalized[key];
    if (assertion && (assertion.status === "yes" || assertion.status === "no")) {
      disclosed.push({ key, assertion });
    } else {
      undisclosed.push(key);
    }
  }

  return {
    disclosed,
    undisclosed,
    hasAnyDisclosed: disclosed.length > 0,
  };
}

export function formatVerificationDateMYT(
  iso: string | null | undefined,
  locale: Locale
): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const intlLocale = locale === "bm" ? "ms-MY" : locale === "zh" ? "zh-CN" : "en-MY";
  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(ms));
}

// ============================================================================
// Privacy-Safe Session-Only Geolocation State Helpers
// ============================================================================

export type SessionGpsStatus =
  | "idle"
  | "locating"
  | "granted"
  | "denied"
  | "unavailable"
  | "timeout"
  | "unsupported"
  | "offline";

export interface SessionGpsState {
  status: SessionGpsStatus;
  coordinates: OutletCoordinates | null;
  accuracyMeters: number | null;
  observedAtMs: number | null;
}

export function createIdleSessionGpsState(): SessionGpsState {
  return {
    status: "idle",
    coordinates: null,
    accuracyMeters: null,
    observedAtMs: null,
  };
}

/**
 * Classifies standard GeolocationPositionError codes (`1`=PERMISSION_DENIED,
 * `2`=POSITION_UNAVAILABLE, `3`=TIMEOUT) and offline state cleanly.
 */
export function classifyGeolocationError(
  errorCode: number | null | undefined,
  isOnline = true
): SessionGpsStatus {
  if (errorCode === 1) return "denied";
  if (!isOnline) return "offline";
  if (errorCode === 3) return "timeout";
  return "unavailable";
}

export function evaluateSessionGpsQuality(
  state: SessionGpsState,
  nowMs: number = Date.now()
): { isLowAccuracy: boolean; isStale: boolean } {
  if (state.status !== "granted" || !state.coordinates) {
    return { isLowAccuracy: false, isStale: false };
  }
  const isLowAccuracy =
    typeof state.accuracyMeters === "number" &&
    Number.isFinite(state.accuracyMeters) &&
    state.accuracyMeters > GPS_LOW_ACCURACY_THRESHOLD_METERS;
  const isStale =
    typeof state.observedAtMs === "number" &&
    Number.isFinite(state.observedAtMs) &&
    nowMs - state.observedAtMs > GPS_STALE_THRESHOLD_MS;
  return { isLowAccuracy, isStale };
}

// ============================================================================
// HT-LOC03 Reusable Nearby Facilities & Accessibility Discovery Helpers
// Designed for direct UI use AND future HT-AI03 location/facility-aware discovery
// (pure, side-effect-free, zero AI/GPS schema changes).
// ============================================================================

export type ExploreFacilityFilterChipId =
  | "surau"
  | "parking"
  | "nearby_public_toilets"
  | "wheelchair_accessible_entrance"
  | "step_free_access"
  | "accessible_toilet"
  | "oku_parking"
  | "family_friendly_facilities"
  | "baby_changing_facilities"
  | "wheelchair_accessible_seating";

export const EXPLORE_FACILITY_FILTER_CHIP_IDS: readonly ExploreFacilityFilterChipId[] = [
  "surau",
  "parking",
  "nearby_public_toilets",
  "wheelchair_accessible_entrance",
  "step_free_access",
  "accessible_toilet",
  "oku_parking",
  "family_friendly_facilities",
  "baby_changing_facilities",
  "wheelchair_accessible_seating",
] as const;

export function isOnsiteFacilityType(type: OutletNearbyFacilityType): boolean {
  return type === "onsite_surau";
}

/**
 * Computes straight-line Haversine distance in meters from outlet coordinates
 * to facility coordinates ONLY when both coordinate pairs are valid.
 * Never substitutes outlet coordinates as facility coordinates or invents walking times.
 */
export function computeOutletToFacilityDistanceMeters(
  outlet: Pick<Outlet, "location">,
  facility: Pick<OutletNearbyFacility, "coordinates">
): number | null {
  const outletCoords = getOutletCoordinates(outlet);
  const facilityCoords = validateCoordinates(facility.coordinates);
  if (!outletCoords || !facilityCoords) return null;
  return computeHaversineDistanceMeters(outletCoords, facilityCoords);
}

/**
 * Builds a destination-only Google Maps directions URL for a facility ONLY when
 * valid facility coordinates exist.
 * PRIVACY & ACCURACY INVARIANTS:
 * - NEVER substitutes outlet coordinates when facility coordinates are missing.
 * - NEVER invents a facility street address.
 * - NEVER attaches customer GPS coordinates as `origin`.
 */
export function buildFacilityDirectionsUrl(
  facility: Pick<OutletNearbyFacility, "coordinates">
): string | null {
  const coords = validateCoordinates(facility.coordinates);
  if (!coords) return null;
  const dest = `${coords.latitude},${coords.longitude}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

export interface FacilityDisplayItem {
  facility: OutletNearbyFacility;
  isOnsite: boolean;
  distanceFromOutletMeters: number | null;
  directionsUrl: string | null;
  provenance: OutletLocationSource;
  lastVerifiedAt: string | null;
}

/**
 * Summarizes an outlet's normalized `nearby_facilities` without over-merging distinct
 * facilities by name alone. Empty `[]` means undisclosed (NOT proven absent).
 */
export function summarizeOutletNearbyFacilities(
  outlet: Pick<Outlet, "location" | "nearby_facilities">
): {
  items: FacilityDisplayItem[];
  hasAnyDisclosed: boolean;
} {
  const normalized = normalizeOutletNearbyFacilities(outlet.nearby_facilities);
  const items: FacilityDisplayItem[] = normalized.map((facility) => ({
    facility,
    isOnsite: isOnsiteFacilityType(facility.type),
    distanceFromOutletMeters: computeOutletToFacilityDistanceMeters(outlet, facility),
    directionsUrl: buildFacilityDirectionsUrl(facility),
    provenance: facility.source,
    lastVerifiedAt: facility.last_verified_at,
  }));

  return {
    items,
    hasAnyDisclosed: items.length > 0,
  };
}

const FACILITY_TYPE_FACTUAL_LABELS: Record<Locale, Record<OutletNearbyFacilityType, string>> = {
  en: {
    onsite_surau: "Onsite surau",
    nearby_surau: "Nearby surau",
    public_parking: "Public parking",
    accessible_parking: "Accessible parking",
    nearby_public_toilets: "Nearby public toilets",
  },
  bm: {
    onsite_surau: "Surau di premis",
    nearby_surau: "Surau berdekatan",
    public_parking: "Parkir awam",
    accessible_parking: "Parkir OKU",
    nearby_public_toilets: "Tandas awam berdekatan",
  },
  zh: {
    onsite_surau: "店内祈祷室",
    nearby_surau: "附近祈祷室",
    public_parking: "公共停车位",
    accessible_parking: "无障碍停车位",
    nearby_public_toilets: "附近公共洗手间",
  },
};

function formatProvenanceShortLabel(source: OutletLocationSource, locale: Locale): string | null {
  if (source === "independently_verified") {
    return locale === "bm"
      ? "Disahkan secara bebas"
      : locale === "zh"
      ? "独立核实"
      : "Independently verified";
  }
  if (source === "merchant_declared") {
    return locale === "bm"
      ? "Diisytihar peniaga"
      : locale === "zh"
      ? "商家申报"
      : "Merchant declared";
  }
  return null;
}

/**
 * Produces a concise, strictly factual description for a facility item in EN / BM / ZH.
 * Never fabricates dates, addresses, walking times, halal status, or ownership claims.
 */
export function describeFacilityFactually(item: FacilityDisplayItem, locale: Locale): string {
  const typeLabel = FACILITY_TYPE_FACTUAL_LABELS[locale][item.facility.type];
  const metaParts: string[] = [];

  if (item.distanceFromOutletMeters !== null) {
    metaParts.push(formatCompactApproximateDistance(item.distanceFromOutletMeters, locale));
  }
  const prov = formatProvenanceShortLabel(item.provenance, locale);
  if (prov) {
    metaParts.push(prov);
  }
  const verifiedDate = formatVerificationDateMYT(item.lastVerifiedAt, locale);
  if (verifiedDate) {
    metaParts.push(verifiedDate);
  }

  const base = `${typeLabel}: ${item.facility.name}`;
  return metaParts.length > 0 ? `${base} (${metaParts.join(" · ")})` : base;
}

export interface OutletFacilityAccessibilityFilter {
  /** All listed accessibility keys MUST have explicit `status === "yes"` (never matches `unknown`/`no`). */
  requiredAccessibilityKeys?: readonly OutletAccessibilityKey[];
  /** All listed facility types MUST be explicitly present in `outlet.nearby_facilities`. */
  requiredFacilityTypes?: readonly OutletNearbyFacilityType[];
  /** Each group requires at least one matching disclosed facility type (e.g. onsite_surau OR nearby_surau). */
  anyFacilityGroups?: ReadonlyArray<readonly OutletNearbyFacilityType[]>;
  /** Accept a positive outlet assertion or a separately disclosed accessible parking facility. */
  requireAccessibleParking?: boolean;
  /** Optional strict town boundary isolation. */
  townId?: string;
  /** Defaults to `true`: excludes inactive/unpublished outlets and merchants. */
  publishedOnly?: boolean;
}

export interface MatchedOutletEvidence {
  kind: "accessibility" | "facility";
  key: OutletAccessibilityKey | OutletNearbyFacilityType;
  facilityName?: string;
  source: OutletLocationSource;
  lastVerifiedAt: string | null;
}

export interface FilteredMerchantCardResult {
  card: MerchantOutletCard;
  matchedEvidence: MatchedOutletEvidence[];
}

export function buildFilterFromExploreChipIds(
  chipIds: readonly ExploreFacilityFilterChipId[]
): OutletFacilityAccessibilityFilter {
  const requiredAccessibilityKeys: OutletAccessibilityKey[] = [];
  const requiredFacilityTypes: OutletNearbyFacilityType[] = [];
  const anyFacilityGroups: Array<readonly OutletNearbyFacilityType[]> = [];

  for (const chip of chipIds) {
    if (chip === "surau") {
      anyFacilityGroups.push(["onsite_surau", "nearby_surau"]);
    } else if (chip === "parking") {
      anyFacilityGroups.push(["public_parking", "accessible_parking"]);
    } else if (chip === "nearby_public_toilets") {
      requiredFacilityTypes.push("nearby_public_toilets");
    } else {
      requiredAccessibilityKeys.push(chip);
    }
  }

  return {
    requiredAccessibilityKeys,
    requiredFacilityTypes,
    anyFacilityGroups,
  };
}

/**
 * Pure, deterministic filter for published outlets by explicit accessibility assertions
 * (`status === "yes"`) and disclosed `nearby_facilities`, returning evidence provenance.
 *
 * Guardrails:
 * - Never matches `unknown` or `no` on positive accessibility filters.
 * - Never invents facilities when `nearby_facilities` is empty or omitted.
 * - Respects published outlet eligibility (`is_active`) and optional `townId` scoping.
 */
export function filterMerchantCardsByAccessibilityAndFacilities(
  cards: readonly MerchantOutletCard[],
  filter: OutletFacilityAccessibilityFilter
): FilteredMerchantCardResult[] {
  const requiredAcc = filter.requiredAccessibilityKeys ?? [];
  const requiredFacs = filter.requiredFacilityTypes ?? [];
  const anyGroups = filter.anyFacilityGroups ?? [];
  const targetTown = filter.townId ? normalizeTownId(filter.townId) : null;
  const publishedOnly = filter.publishedOnly !== false;

  const results: FilteredMerchantCardResult[] = [];

  for (const card of cards) {
    if (publishedOnly && (!card.outlet.is_active || !card.merchant.is_active)) {
      continue;
    }
    if (targetTown && normalizeTownId(card.outlet.town_id) !== targetTown) {
      continue;
    }

    const matchedEvidence: MatchedOutletEvidence[] = [];
    let allMatched = true;

    // 1. Explicit accessibility assertions (strictly status === "yes")
    for (const accKey of requiredAcc) {
      const assertion = card.outlet.accessibility?.[accKey];
      if (!assertion || assertion.status !== "yes") {
        allMatched = false;
        break;
      }
      matchedEvidence.push({
        kind: "accessibility",
        key: accKey,
        source: assertion.source,
        lastVerifiedAt: assertion.last_verified_at,
      });
    }
    if (!allMatched) continue;

    const facilities = normalizeOutletNearbyFacilities(card.outlet.nearby_facilities);
    const facilityByType = new Map(facilities.map((f) => [f.type, f]));

    if (filter.requireAccessibleParking) {
      const assertion = card.outlet.accessibility?.oku_parking;
      const facility = facilityByType.get("accessible_parking");
      if (assertion?.status === "yes") {
        matchedEvidence.push({
          kind: "accessibility", key: "oku_parking",
          source: assertion.source, lastVerifiedAt: assertion.last_verified_at,
        });
      } else if (facility) {
        matchedEvidence.push({
          kind: "facility", key: facility.type, facilityName: facility.name,
          source: facility.source, lastVerifiedAt: facility.last_verified_at,
        });
      } else {
        continue;
      }
    }

    // 2. Exact required facility types
    for (const facType of requiredFacs) {
      const found = facilityByType.get(facType);
      if (!found) {
        allMatched = false;
        break;
      }
      matchedEvidence.push({
        kind: "facility",
        key: found.type,
        facilityName: found.name,
        source: found.source,
        lastVerifiedAt: found.last_verified_at,
      });
    }
    if (!allMatched) continue;

    // 3. Disjunctive facility groups (e.g. onsite_surau OR nearby_surau)
    for (const group of anyGroups) {
      let groupMatch: OutletNearbyFacility | null = null;
      for (const candidateType of group) {
        const found = facilityByType.get(candidateType);
        if (found) {
          groupMatch = found;
          break;
        }
      }
      if (!groupMatch) {
        allMatched = false;
        break;
      }
      matchedEvidence.push({
        kind: "facility",
        key: groupMatch.type,
        facilityName: groupMatch.name,
        source: groupMatch.source,
        lastVerifiedAt: groupMatch.last_verified_at,
      });
    }
    if (!allMatched) continue;

    results.push({ card, matchedEvidence });
  }

  return results;
}
