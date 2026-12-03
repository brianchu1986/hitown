import { formatMYR } from "@/lib/i18n";
import {
  EVENTS_MARKETPLACE_CATEGORY_ID,
  isEventsCategoryActive,
} from "@/lib/marketplace-categories";
import { buildMerchantRegisterUrl } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import type {
  Category,
  CommunityEvent,
  EventCategory,
  EventRankingTier,
  EventTimeframeFilter,
  EventVenue,
  Locale,
  LocalizedText,
  RankedCommunityEvent,
  Town,
} from "@/types/hitown";

export const EVENT_CATEGORIES: readonly EventCategory[] = [
  "market",
  "festival",
  "workshop",
  "community",
  "other",
] as const;

export const EVENT_ID_PATTERN = /^evt_[A-Za-z0-9_-]{1,76}$/;
export const EVENT_ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const E164_PHONE_PATTERN = /^\+[1-9][0-9]{7,14}$/;
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const BLOCKED_EVENT_STATUSES = new Set([
  "draft",
  "pending",
  "pending_review",
  "submitted",
  "changes_requested",
  "unapproved",
  "rejected",
  "cancelled",
  "canceled",
  "withdrawn",
  "unpublished",
  "inactive",
  "archived",
  "suspended",
]);

export const APPROVED_EVENT_POLICY_VERSION = "2026-12-03-v1";
export const DEFAULT_COMMUNITY_EVENT_POLICY_URL =
  "https://niagaai.my/hitown/policies/community-event-policy";
export const DEFAULT_EVENT_SUBMISSION_TERMS_URL =
  "https://niagaai.my/hitown/policies/event-submission-terms";

export function mapLocaleToPolicyLang(locale: Locale): "en" | "ms" | "zh" {
  if (locale === "bm") return "ms";
  if (locale === "zh") return "zh";
  return "en";
}

export function buildLocalizedEventPolicyUrl(
  baseUrl: string | null | undefined,
  locale: Locale = "en",
  version?: string | null
): string | null {
  const safeBase = parseVerifiedHttpsUrl(baseUrl);
  if (!safeBase) return null;
  const parsed = new URL(safeBase);
  parsed.searchParams.set("lang", mapLocaleToPolicyLang(locale));
  const resolvedVersion =
    (version || "").trim() ||
    (process.env.NEXT_PUBLIC_HITOWN_EVENT_POLICY_VERSION || "").trim() ||
    APPROVED_EVENT_POLICY_VERSION;
  parsed.searchParams.set("version", resolvedVersion);
  return parsed.toString();
}

export function isValidEventId(eventId: string | null | undefined): eventId is string {
  return typeof eventId === "string" && EVENT_ID_PATTERN.test(eventId.trim());
}

export function isValidEventCategory(value: string | null | undefined): value is EventCategory {
  if (!value) return false;
  return (EVENT_CATEGORIES as readonly string[]).includes(value.trim().toLowerCase());
}

export function isEventsEnabledInCategories(categories: Category[] | null | undefined): boolean {
  return isEventsCategoryActive(categories);
}

function parseRequiredEventText(raw: unknown): LocalizedText | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawEn = typeof obj.en === "string" ? obj.en.trim() : "";
  const rawMs =
    (typeof obj.ms === "string" && obj.ms.trim()) ||
    (typeof obj.bm === "string" && obj.bm.trim()) ||
    "";
  const rawZh = typeof obj.zh === "string" ? obj.zh.trim() : "";
  const fallback = rawEn || rawMs || rawZh;
  if (!fallback) return null;
  return {
    en: rawEn || fallback,
    bm: rawMs || fallback,
    zh: rawZh || fallback,
  };
}

function parseOptionalEventText(raw: unknown): LocalizedText | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawEn = typeof obj.en === "string" ? obj.en.trim() : "";
  const rawMs =
    (typeof obj.ms === "string" && obj.ms.trim()) ||
    (typeof obj.bm === "string" && obj.bm.trim()) ||
    "";
  const rawZh = typeof obj.zh === "string" ? obj.zh.trim() : "";
  const fallback = rawEn || rawMs || rawZh;
  if (!fallback) return null;
  return {
    en: rawEn || fallback,
    bm: rawMs || fallback,
    zh: rawZh || fallback,
  };
}

function normalizePhoneChannel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return E164_PHONE_PATTERN.test(trimmed) ? trimmed : null;
}

function normalizeCoverUrl(raw: unknown, allowRelativePreviewImage: boolean): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (allowRelativePreviewImage && trimmed.startsWith("/images/")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed cover URLs
  }
  return null;
}

/**
 * Strictly normalizes an upstream public event payload into Hi!Town's typed `CommunityEvent`.
 *
 * Security & moderation guardrails:
 * - Excludes draft, pending, rejected, cancelled, withdrawn, or unpublished records.
 * - Omits any private moderation / draft / tenant / outlet / actor fields.
 * - Preserves nullable fee (`0` = Free, `> 0` = MYR sen, `null` = Fee not specified) without inventing values.
 * - Preserves nullable coordinates, cover image, accessibility/facilities, and approved public contacts.
 */
export function normalizeCommunityEvent(
  raw: unknown,
  options?: { allowRelativePreviewImage?: boolean }
): CommunityEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  // Defensive moderation gate: if any status/eligibility flag is present and ineligible, reject immediately
  if (typeof obj.status === "string" && BLOCKED_EVENT_STATUSES.has(obj.status.trim().toLowerCase())) {
    return null;
  }
  if (
    typeof obj.moderation_status === "string" &&
    BLOCKED_EVENT_STATUSES.has(obj.moderation_status.trim().toLowerCase())
  ) {
    return null;
  }
  if (obj.is_cancelled === true || obj.cancelled === true || obj.withdrawn === true || obj.is_published === false) {
    return null;
  }

  const eventId = typeof obj.event_id === "string" ? obj.event_id.trim() : "";
  if (!isValidEventId(eventId)) return null;

  const townId = typeof obj.town_id === "string" ? normalizeTownId(obj.town_id) : "";
  if (!townId) return null;

  const rawCategory = typeof obj.category === "string" ? obj.category.trim().toLowerCase() : "";
  if (!isValidEventCategory(rawCategory)) return null;

  const marketplaceCategoryId =
    typeof obj.marketplace_category_id === "string" ? obj.marketplace_category_id.trim() : "";
  if (marketplaceCategoryId && marketplaceCategoryId !== EVENTS_MARKETPLACE_CATEGORY_ID) {
    return null;
  }

  const title = parseRequiredEventText(obj.title);
  const description = parseRequiredEventText(obj.description);
  if (!title || !description) return null;

  const startsAt = typeof obj.starts_at === "string" ? obj.starts_at.trim() : "";
  const endsAt = typeof obj.ends_at === "string" ? obj.ends_at.trim() : "";
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return null;
  }

  const rawVenue =
    obj.venue && typeof obj.venue === "object" && !Array.isArray(obj.venue)
      ? (obj.venue as Record<string, unknown>)
      : null;
  if (!rawVenue) return null;
  const venueName = typeof rawVenue.name === "string" ? rawVenue.name.trim() : "";
  const venueAddress = typeof rawVenue.address === "string" ? rawVenue.address.trim() : "";
  if (!venueName) return null;

  let coordinates: EventVenue["coordinates"] = null;
  if (
    rawVenue.coordinates &&
    typeof rawVenue.coordinates === "object" &&
    !Array.isArray(rawVenue.coordinates)
  ) {
    const c = rawVenue.coordinates as Record<string, unknown>;
    if (
      typeof c.latitude === "number" &&
      typeof c.longitude === "number" &&
      Number.isFinite(c.latitude) &&
      Number.isFinite(c.longitude) &&
      c.latitude >= -90 &&
      c.latitude <= 90 &&
      c.longitude >= -180 &&
      c.longitude <= 180
    ) {
      coordinates = { latitude: c.latitude, longitude: c.longitude };
    }
  }

  let participationFeeSen: number | null = null;
  if (obj.participation_fee_sen === null || obj.participation_fee_sen === undefined) {
    participationFeeSen = null;
  } else if (
    typeof obj.participation_fee_sen === "number" &&
    Number.isInteger(obj.participation_fee_sen) &&
    obj.participation_fee_sen >= 0 &&
    obj.participation_fee_sen <= 999_999_999
  ) {
    participationFeeSen = obj.participation_fee_sen;
  }

  const organizerName = typeof obj.organizer_name === "string" ? obj.organizer_name.trim() : "";
  if (!organizerName) return null;

  const rawContacts =
    obj.contact_channels &&
    typeof obj.contact_channels === "object" &&
    !Array.isArray(obj.contact_channels)
      ? (obj.contact_channels as Record<string, unknown>)
      : {};

  const publicationRevision =
    typeof obj.publication_revision === "number" &&
    Number.isInteger(obj.publication_revision) &&
    obj.publication_revision >= 1
      ? obj.publication_revision
      : 1;

  const publishedAt =
    typeof obj.published_at === "string" && Number.isFinite(Date.parse(obj.published_at))
      ? obj.published_at
      : startsAt;

  return {
    event_id: eventId,
    town_id: townId,
    category: rawCategory,
    marketplace_category_id: "events_activities",
    title,
    description,
    venue: {
      name: venueName,
      address: venueAddress,
      coordinates,
    },
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(endMs).toISOString(),
    timezone: "Asia/Kuala_Lumpur",
    participation_fee_sen: participationFeeSen,
    currency: "MYR",
    organizer_name: organizerName,
    cover_image_url: normalizeCoverUrl(
      obj.cover_image_url,
      Boolean(options?.allowRelativePreviewImage)
    ),
    contact_channels: {
      phone: normalizePhoneChannel(rawContacts.phone),
      whatsapp: normalizePhoneChannel(rawContacts.whatsapp),
    },
    accessibility: parseOptionalEventText(obj.accessibility),
    nearby_facilities: parseOptionalEventText(obj.nearby_facilities),
    publication_revision: publicationRevision,
    published_at: publishedAt,
  };
}

// ============================================================================
// Malaysia-Local (Asia/Kuala_Lumpur, UTC+8) Calendar & Deterministic Ranking
// ============================================================================

export interface MalaysiaCalendarDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  dayOfWeek: number; // 0=Sun..6=Sat
  dateKey: string; // YYYY-MM-DD
  dayStartUtcMs: number;
  dayEndUtcMs: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toMalaysiaCalendarDate(timestampMs: number): MalaysiaCalendarDate {
  const shifted = new Date(timestampMs + MYT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const dayStartUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - MYT_OFFSET_MS;
  return {
    year,
    month,
    day,
    dayOfWeek,
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
    dayStartUtcMs,
    dayEndUtcMs: dayStartUtcMs + DAY_MS,
  };
}

export function addMalaysiaDays(baseDayStartUtcMs: number, days: number): MalaysiaCalendarDate {
  return toMalaysiaCalendarDate(baseDayStartUtcMs + days * DAY_MS);
}

/**
 * Returns the upcoming (or current) weekend window [Saturday, Sunday] in Asia/Kuala_Lumpur.
 * - Mon..Fri: upcoming Saturday..Sunday
 * - Saturday: today (Saturday)..tomorrow (Sunday)
 * - Sunday: today (Sunday)..today (Sunday)
 */
export function getMalaysiaWeekendWindow(nowMs: number = Date.now()): {
  saturday: MalaysiaCalendarDate;
  sunday: MalaysiaCalendarDate;
} {
  const today = toMalaysiaCalendarDate(nowMs);
  if (today.dayOfWeek === 0) {
    return { saturday: today, sunday: today };
  }
  const daysToSaturday = 6 - today.dayOfWeek;
  const saturday = addMalaysiaDays(today.dayStartUtcMs, daysToSaturday);
  const sunday = addMalaysiaDays(today.dayStartUtcMs, daysToSaturday + 1);
  return { saturday, sunday };
}

export function getMalaysiaDateRangeForTimeframe(
  timeframe: EventTimeframeFilter,
  nowMs: number = Date.now()
): { from?: string; to?: string } {
  const today = toMalaysiaCalendarDate(nowMs);
  if (timeframe === "now" || timeframe === "today") {
    return { from: today.dateKey, to: today.dateKey };
  }
  if (timeframe === "tomorrow") {
    const tomorrow = addMalaysiaDays(today.dayStartUtcMs, 1);
    return { from: tomorrow.dateKey, to: tomorrow.dateKey };
  }
  if (timeframe === "weekend") {
    const { saturday, sunday } = getMalaysiaWeekendWindow(nowMs);
    return { from: saturday.dateKey, to: sunday.dateKey };
  }
  if (timeframe === "week") {
    const weekEnd = addMalaysiaDays(today.dayStartUtcMs, 7);
    return { from: today.dateKey, to: weekEnd.dateKey };
  }
  return {};
}

export function isMultiDayMalaysiaEvent(startsAt: string, endsAt: string): boolean {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false;
  const startCal = toMalaysiaCalendarDate(startMs);
  // Treat an event ending exactly at 00:00 MYT the next day as ending on the previous calendar day
  const endCal = toMalaysiaCalendarDate(Math.max(startMs, endMs - 1));
  return startCal.dateKey !== endCal.dateKey;
}

/**
 * Deterministic Malaysia-local (`Asia/Kuala_Lumpur`) event priority classification.
 * Always assigns the highest applicable priority first:
 *   1. Happening Now
 *   2. Today
 *   3. Tomorrow
 *   4. This Weekend
 *   5. Coming Up (within 7 days)
 *   6. Other upcoming events
 * Ended events (`ends_at <= now`) are marked `"ended"` (priority 99) and excluded from upcoming lists.
 */
export function classifyEventRanking(
  event: Pick<CommunityEvent, "starts_at" | "ends_at">,
  nowMs: number = Date.now()
): { tier: EventRankingTier; priority: number; isOngoing: boolean } {
  const startMs = Date.parse(event.starts_at);
  const endMs = Date.parse(event.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= nowMs) {
    return { tier: "ended", priority: 99, isOngoing: false };
  }

  // 1. Happening Now
  if (startMs <= nowMs && nowMs < endMs) {
    return { tier: "happening_now", priority: 1, isOngoing: true };
  }

  const today = toMalaysiaCalendarDate(nowMs);
  const tomorrow = addMalaysiaDays(today.dayStartUtcMs, 1);
  const weekLimit = addMalaysiaDays(today.dayStartUtcMs, 7);
  const { saturday, sunday } = getMalaysiaWeekendWindow(nowMs);
  const startCal = toMalaysiaCalendarDate(startMs);

  // 2. Today
  if (startCal.dateKey === today.dateKey) {
    return { tier: "today", priority: 2, isOngoing: false };
  }

  // 3. Tomorrow
  if (startCal.dateKey === tomorrow.dateKey) {
    return { tier: "tomorrow", priority: 3, isOngoing: false };
  }

  // 4. This Weekend (Saturday or Sunday in current/upcoming Malaysia weekend)
  if (startCal.dateKey >= saturday.dateKey && startCal.dateKey <= sunday.dateKey) {
    return { tier: "this_weekend", priority: 4, isOngoing: false };
  }

  // 5. Coming Up (within 7 calendar days)
  if (startCal.dateKey <= weekLimit.dateKey) {
    return { tier: "coming_up_7d", priority: 5, isOngoing: false };
  }

  // 6. Other upcoming events
  return { tier: "upcoming", priority: 6, isOngoing: false };
}

export function deduplicateCommunityEvents(events: CommunityEvent[]): CommunityEvent[] {
  const byId = new Map<string, CommunityEvent>();
  for (const ev of events) {
    const existing = byId.get(ev.event_id);
    if (!existing || ev.publication_revision >= existing.publication_revision) {
      byId.set(ev.event_id, ev);
    }
  }
  return Array.from(byId.values());
}

/**
 * Deduplicates, excludes ended events, classifies in `Asia/Kuala_Lumpur`, and sorts deterministically:
 *   ranking_priority ASC -> starts_at ASC -> ends_at ASC -> event_id ASC
 */
export function rankUpcomingEvents(
  events: CommunityEvent[],
  nowMs: number = Date.now()
): RankedCommunityEvent[] {
  const deduped = deduplicateCommunityEvents(events);
  const ranked: RankedCommunityEvent[] = [];

  for (const ev of deduped) {
    const cls = classifyEventRanking(ev, nowMs);
    if (cls.tier === "ended") continue;
    ranked.push({
      ...ev,
      ranking_tier: cls.tier,
      ranking_priority: cls.priority,
      is_ongoing: cls.isOngoing,
      is_multi_day: isMultiDayMalaysiaEvent(ev.starts_at, ev.ends_at),
    });
  }

  ranked.sort((a, b) => {
    if (a.ranking_priority !== b.ranking_priority) {
      return a.ranking_priority - b.ranking_priority;
    }
    const startDiff = Date.parse(a.starts_at) - Date.parse(b.starts_at);
    if (startDiff !== 0) return startDiff;
    const endDiff = Date.parse(a.ends_at) - Date.parse(b.ends_at);
    if (endDiff !== 0) return endDiff;
    return a.event_id.localeCompare(b.event_id);
  });

  return ranked;
}

export function filterRankedEventsByTimeframe(
  events: RankedCommunityEvent[],
  timeframe: EventTimeframeFilter,
  nowMs: number = Date.now()
): RankedCommunityEvent[] {
  if (timeframe === "all") return events;
  if (timeframe === "now") {
    return events.filter((e) => e.ranking_tier === "happening_now");
  }
  const range = getMalaysiaDateRangeForTimeframe(timeframe, nowMs);
  if (!range.from || !range.to) return events;
  return events.filter((ev) => eventOverlapsMalaysiaDateWindow(ev, range.from!, range.to!));
}

export function eventOverlapsMalaysiaDateWindow(
  event: Pick<CommunityEvent, "starts_at" | "ends_at">,
  fromDateKey?: string | null,
  toDateKey?: string | null
): boolean {
  const startMs = Date.parse(event.starts_at);
  const endMs = Date.parse(event.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false;

  if (fromDateKey && EVENT_ISO_DATE_PATTERN.test(fromDateKey)) {
    const [y, m, d] = fromDateKey.split("-").map(Number);
    const windowStartUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - MYT_OFFSET_MS;
    if (endMs <= windowStartUtcMs) return false;
  }

  if (toDateKey && EVENT_ISO_DATE_PATTERN.test(toDateKey)) {
    const [y, m, d] = toDateKey.split("-").map(Number);
    const windowEndUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - MYT_OFFSET_MS + DAY_MS;
    if (startMs >= windowEndUtcMs) return false;
  }

  return true;
}

/**
 * Computes the next UTC millisecond when any event's Malaysia-local ranking tier can change
 * (earliest of: next Malaysia midnight, any future `starts_at`, any future `ends_at`).
 */
export function getNextRankingBoundaryMs(
  events: Array<Pick<CommunityEvent, "starts_at" | "ends_at">>,
  nowMs: number = Date.now()
): number {
  const today = toMalaysiaCalendarDate(nowMs);
  let nextBoundary = today.dayEndUtcMs; // Next Asia/Kuala_Lumpur midnight

  for (const ev of events) {
    const s = Date.parse(ev.starts_at);
    const e = Date.parse(ev.ends_at);
    if (Number.isFinite(s) && s > nowMs && s < nextBoundary) {
      nextBoundary = s;
    }
    if (Number.isFinite(e) && e > nowMs && e < nextBoundary) {
      nextBoundary = e;
    }
  }

  return nextBoundary;
}

// ============================================================================
// Formatting, Fee Rules, Directions, Public Contacts, Policy & SEO Helpers
// ============================================================================

function getIntlLocale(locale: Locale): string {
  if (locale === "bm") return "ms-MY";
  if (locale === "zh") return "zh-CN";
  return "en-MY";
}

export function formatEventDateTimeMYT(
  startsAt: string,
  endsAt: string,
  locale: Locale
): { dateLabel: string; timeLabel: string; compactLabel: string; isMultiDay: boolean } {
  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);
  const intlLocale = getIntlLocale(locale);
  const isMultiDay = isMultiDayMalaysiaEvent(startsAt, endsAt);

  const dateFmt = new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const dateWithYearFmt = new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const timeFmt = new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const startTimeStr = timeFmt.format(startDate);
  const endTimeStr = timeFmt.format(endDate);

  if (isMultiDay) {
    const startShort = dateFmt.format(startDate);
    const endShort = dateFmt.format(endDate);
    const dateLabel = `${dateWithYearFmt.format(startDate)} – ${dateWithYearFmt.format(endDate)}`;
    const timeLabel = `${startTimeStr} – ${endTimeStr} MYT`;
    return {
      dateLabel,
      timeLabel,
      compactLabel: `${startShort} – ${endShort} · ${startTimeStr}`,
      isMultiDay: true,
    };
  }

  const dateLabel = dateWithYearFmt.format(startDate);
  const timeLabel = `${startTimeStr} – ${endTimeStr} MYT`;
  return {
    dateLabel,
    timeLabel,
    compactLabel: `${dateFmt.format(startDate)} · ${startTimeStr} – ${endTimeStr}`,
    isMultiDay: false,
  };
}

/**
 * Exact Hi!Town Event Fee Rules:
 * - `0` -> Free
 * - `> 0` -> MYR formatted amount (`RM X.XX`)
 * - `null` -> Fee not specified
 */
export function formatEventFeeDisplay(
  feeSen: number | null | undefined,
  labels: { free: string; unspecified: string }
): { label: string; kind: "free" | "paid" | "unspecified" } {
  if (feeSen === 0) {
    return { label: labels.free, kind: "free" };
  }
  if (typeof feeSen === "number" && Number.isInteger(feeSen) && feeSen > 0) {
    return { label: formatMYR(feeSen), kind: "paid" };
  }
  return { label: labels.unspecified, kind: "unspecified" };
}

export function buildEventDirectionsUrl(venue: EventVenue | null | undefined): string | null {
  if (!venue) return null;
  if (
    venue.coordinates &&
    Number.isFinite(venue.coordinates.latitude) &&
    Number.isFinite(venue.coordinates.longitude)
  ) {
    const q = `${venue.coordinates.latitude},${venue.coordinates.longitude}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }
  const addressQuery = [venue.name, venue.address]
    .map((s) => (s || "").trim())
    .filter(Boolean)
    .join(", ");
  if (!addressQuery) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressQuery)}`;
}

export function buildEventWhatsAppUrl(
  whatsappE164: string | null | undefined,
  eventTitle?: string
): string | null {
  if (!whatsappE164 || !E164_PHONE_PATTERN.test(whatsappE164.trim())) return null;
  const digits = whatsappE164.trim().replace(/^\+/, "");
  if (eventTitle && eventTitle.trim()) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(eventTitle.trim())}`;
  }
  return `https://wa.me/${digits}`;
}

export function buildEventTelUrl(phoneE164: string | null | undefined): string | null {
  if (!phoneE164 || !E164_PHONE_PATTERN.test(phoneE164.trim())) return null;
  return `tel:${phoneE164.trim()}`;
}

function parseVerifiedHttpsUrl(raw?: string | null): string | null {
  const candidate = (raw || "").trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs
  }
  return null;
}

function parseVerifiedReportUrl(raw?: string | null): string | null {
  const candidate = (raw || "").trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs
  }
  return null;
}

export interface VerifiedEventExternalLinks {
  /** Verified HT-EV01B Community Event Policy URL, or null when not yet published/configured. */
  communityEventPolicyUrl: string | null;
  /** Verified HT-EV01B Event Submission Terms URL, or null when not yet published/configured. */
  eventSubmissionTermsUrl: string | null;
  /** Verified Niaga AI organizer entry link (explicit HT-EV01B URL or verified Niaga AI registration). */
  organizerSubmissionUrl: string;
  /** True when a dedicated HT-EV01B organizer submission URL is configured vs general Niaga AI registration. */
  hasDedicatedOrganizerSubmissionUrl: boolean;
  /** Approved Report-this-event channel URL, or null when no approved channel is configured. */
  reportEventUrl: string | null;
}

/**
 * Resolves ONLY verified external URLs for community event policy, terms, organizer submission,
 * and reporting — NEVER invents unverified URLs.
 */
export function resolveVerifiedEventLinks(options?: {
  locale?: Locale;
  policyVersion?: string | null;
  townId?: string | null;
  stateSlug?: string | null;
  towns?: Town[];
  envOverrides?: {
    communityEventPolicyUrl?: string | null;
    eventSubmissionTermsUrl?: string | null;
    policyVersion?: string | null;
    organizerSubmissionUrl?: string | null;
    reportEventUrl?: string | null;
  };
}): VerifiedEventExternalLinks {
  const locale = options?.locale ?? "en";
  const resolvedVersion =
    options?.envOverrides?.policyVersion ??
    options?.policyVersion ??
    process.env.NEXT_PUBLIC_HITOWN_EVENT_POLICY_VERSION ??
    APPROVED_EVENT_POLICY_VERSION;

  const rawPolicyBase =
    options?.envOverrides?.communityEventPolicyUrl !== undefined
      ? options.envOverrides.communityEventPolicyUrl
      : process.env.NEXT_PUBLIC_HITOWN_COMMUNITY_EVENT_POLICY_URL ??
        DEFAULT_COMMUNITY_EVENT_POLICY_URL;
  const rawTermsBase =
    options?.envOverrides?.eventSubmissionTermsUrl !== undefined
      ? options.envOverrides.eventSubmissionTermsUrl
      : process.env.NEXT_PUBLIC_HITOWN_EVENT_SUBMISSION_TERMS_URL ??
        DEFAULT_EVENT_SUBMISSION_TERMS_URL;

  const policyUrl = buildLocalizedEventPolicyUrl(rawPolicyBase, locale, resolvedVersion);
  const termsUrl = buildLocalizedEventPolicyUrl(rawTermsBase, locale, resolvedVersion);
  const dedicatedOrganizerUrl = parseVerifiedHttpsUrl(
    options?.envOverrides?.organizerSubmissionUrl !== undefined
      ? options.envOverrides.organizerSubmissionUrl
      : process.env.NEXT_PUBLIC_HITOWN_ORGANIZER_SUBMIT_URL
  );
  const reportEventUrl = parseVerifiedReportUrl(
    options?.envOverrides?.reportEventUrl !== undefined
      ? options.envOverrides.reportEventUrl
      : process.env.NEXT_PUBLIC_HITOWN_EVENT_REPORT_URL
  );

  let organizerSubmissionUrl = dedicatedOrganizerUrl;
  if (!organizerSubmissionUrl) {
    const baseRegister = buildMerchantRegisterUrl(options?.townId || "batu_pahat", {
      state: options?.stateSlug,
      towns: options?.towns,
    });
    const u = new URL(baseRegister);
    u.searchParams.set("utm_campaign", "community_event_organizer");
    organizerSubmissionUrl = u.toString();
  }

  return {
    communityEventPolicyUrl: policyUrl,
    eventSubmissionTermsUrl: termsUrl,
    organizerSubmissionUrl,
    hasDedicatedOrganizerSubmissionUrl: Boolean(dedicatedOrganizerUrl),
    reportEventUrl,
  };
}

/**
 * Builds factual `schema.org/Event` JSON-LD ONLY when required verified fields exist.
 * Strictly avoids fabricating attendance, offers/ticketing, or unverified coordinates.
 */
export function buildFactualEventJsonLd(
  event: CommunityEvent | null | undefined,
  canonicalUrl: string
): Record<string, unknown> | null {
  if (!event) return null;
  const title = event.title.en || event.title.bm || event.title.zh;
  const description = event.description.en || event.description.bm || event.description.zh;
  if (!title || !description || !event.starts_at || !event.ends_at || !event.venue.name || !event.organizer_name) {
    return null;
  }

  const location: Record<string, unknown> = {
    "@type": "Place",
    name: event.venue.name,
  };
  if (event.venue.address) {
    location.address = {
      "@type": "PostalAddress",
      streetAddress: event.venue.address,
      addressCountry: "MY",
    };
  }
  if (event.venue.coordinates) {
    location.geo = {
      "@type": "GeoCoordinates",
      latitude: event.venue.coordinates.latitude,
      longitude: event.venue.coordinates.longitude,
    };
  }

  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: title,
    description,
    startDate: event.starts_at,
    endDate: event.ends_at,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    url: canonicalUrl,
    location,
    organizer: {
      "@type": "Organization",
      name: event.organizer_name,
    },
  };

  if (event.cover_image_url && event.cover_image_url.startsWith("https://")) {
    ld.image = [event.cover_image_url];
  }
  if (event.participation_fee_sen === 0) {
    ld.isAccessibleForFree = true;
  }

  return ld;
}
