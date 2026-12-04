import crypto from "crypto";
import {
  addMalaysiaDays,
  classifyEventRanking,
  deduplicateCommunityEvents,
  EVENT_ISO_DATE_PATTERN,
  eventOverlapsMalaysiaDateWindow,
  filterRankedEventsByTimeframe,
  getMalaysiaDateRangeForTimeframe,
  getMalaysiaWeekendWindow,
  isEventsEnabledInCategories,
  isMultiDayMalaysiaEvent,
  isValidEventCategory,
  isValidEventId,
  normalizeCommunityEvent,
  rankUpcomingEvents,
  toMalaysiaCalendarDate,
} from "@/lib/events-shared";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import {
  fetchGatewayEventDetail,
  fetchGatewayEventsPage,
  type GatewayEventDetailResult,
  type GatewayEventsPageResult,
} from "@/lib/niaga-client";
import { normalizeTownId } from "@/lib/pricing";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  CommunityEvent,
  EventCategory,
  EventTimeframeFilter,
  MarketplaceConfigSnapshot,
  RankedCommunityEvent,
  Town,
  TownStatus,
} from "@/types/hitown";

export const EVENTS_DEFAULT_LIMIT = 20;
export const EVENTS_MAX_LIMIT = 50;
export const EVENTS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min soft freshness
export const EVENTS_CACHE_MAX_STALE_MS = 10 * 60 * 1000; // 10 min hard expiry
const MAX_EMPTY_CONTINUATION_PAGES = 10;
const MAX_FULL_SWEEP_PAGES = 15;

export type EventsErrorKind = "network" | "unavailable" | "invalid_cursor";

export interface EventsQueryResult {
  enabled: boolean;
  previewMode: boolean;
  townId: string;
  townStatus: TownStatus;
  events: RankedCommunityEvent[];
  nextCursor: string | null;
  version: string | null;
  etag: string | null;
  fetchedAtMs: number;
  errorKind: EventsErrorKind | null;
  errorMessage?: string;
}

export interface EventDetailQueryResult {
  enabled: boolean;
  previewMode: boolean;
  event: RankedCommunityEvent | null;
  town: Town | null;
  version: string | null;
  etag: string | null;
  fetchedAtMs: number;
  status: "ok" | "disabled" | "not_found" | "error";
  errorKind?: EventsErrorKind;
  errorMessage?: string;
}

/**
 * Isolated local development preview flag — strictly impossible to trigger in production builds
 * (`NODE_ENV === "production"` always returns false). Allows verifying the full community events
 * discovery UI locally without enabling `events_activities` or publishing fictional events in production.
 */
export function isEventsDevPreviewEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.HITOWN_EVENTS_DEV_PREVIEW === "true"
  );
}

/**
 * Isolated deterministic dev-preview fixtures anchored to `nowMs` in `Asia/Kuala_Lumpur`.
 * NEVER exposed when `NODE_ENV === "production"` or `HITOWN_EVENTS_DEV_PREVIEW !== "true"`.
 */
export function buildDevPreviewEvents(nowMs: number = Date.now()): CommunityEvent[] {
  const today = toMalaysiaCalendarDate(nowMs);
  const tomorrow = addMalaysiaDays(today.dayStartUtcMs, 1);
  const { saturday, sunday } = getMalaysiaWeekendWindow(nowMs);
  const inFiveDays = addMalaysiaDays(today.dayStartUtcMs, 5);
  const inTenDays = addMalaysiaDays(today.dayStartUtcMs, 10);

  const mytIso = (cal: { dayStartUtcMs: number }, hour: number, minute = 0) =>
    new Date(cal.dayStartUtcMs + (hour * 60 + minute) * 60 * 1000).toISOString();

  // Ensure happening-now spans around nowMs
  const nowStart = new Date(nowMs - 45 * 60 * 1000).toISOString();
  const nowEnd = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString();

  // Today later (2 hours ahead, clamped within today if near midnight)
  const todayLaterStartMs = Math.min(today.dayEndUtcMs - 90 * 60 * 1000, nowMs + 2 * 60 * 60 * 1000);
  const todayLaterEndMs = Math.min(today.dayEndUtcMs - 15 * 60 * 1000, todayLaterStartMs + 2 * 60 * 60 * 1000);

  const rawFixtures = [
    {
      event_id: "evt_preview_bp_pasar_pagi",
      town_id: "batu_pahat",
      category: "market",
      marketplace_category_id: "events_activities",
      title: {
        en: "Batu Pahat Riverside Artisan & Growers Market",
        ms: "Pasar Komuniti & Pengusaha Tepi Sungai Batu Pahat",
        zh: "峇株巴辖河畔手作与农产市集",
      },
      description: {
        en: "Monthly community market featuring local craft makers, home bakers, potted herbs, and neighborhood food stalls along the Batu Pahat riverside promenade. Open to all families.",
        ms: "Pasar komuniti bulanan yang menghimpunkan penggiat kraf tempatan, pembuat kek rumah, herba segar dan gerai komuniti di tepi Sungai Batu Pahat. Terbuka kepada seisi keluarga.",
        zh: "每月一次的社区市集，汇聚峇株巴辖本地手作者、家庭烘焙师、香草盆栽与街坊美食摊位，欢迎一家大小前来漫步交流。",
      },
      venue: {
        name: "Dataran Penggaram Promenade",
        address: "Jalan Rahmat, 83000 Batu Pahat, Johor",
        coordinates: { latitude: 1.8548, longitude: 102.9325 },
      },
      starts_at: nowStart,
      ends_at: nowEnd,
      timezone: "Asia/Kuala_Lumpur",
      participation_fee_sen: 0,
      currency: "MYR",
      organizer_name: "Persatuan Komuniti Penggaram",
      cover_image_url: null,
      contact_channels: {
        phone: "+6074312200",
        whatsapp: "+60127890123",
      },
      accessibility: {
        en: "Step-free riverside walkway and shaded seating benches available.",
        ms: "Laluan tepi sungai tanpa tangga dan bangku berbumbung disediakan.",
        zh: "河畔步道无台阶设计，并设有遮阴休息长椅。",
      },
      nearby_facilities: {
        en: "Public restrooms, surau, and municipal parking at Dataran Penggaram.",
        ms: "Tandas awam, surau dan tempat letak kereta awam di Dataran Penggaram.",
        zh: "彭加兰广场附近设有公共厕所、祈祷室及市政停车场。",
      },
      publication_revision: 2,
      published_at: new Date(nowMs - 24 * 60 * 60 * 1000).toISOString(),
    },
    ...(todayLaterEndMs > todayLaterStartMs && todayLaterStartMs > nowMs
      ? [
          {
            event_id: "evt_preview_bp_kopi_sketch",
            town_id: "batu_pahat",
            category: "workshop",
            marketplace_category_id: "events_activities",
            title: {
              en: "Old Town Heritage Sketchwalk & Kopi Chat",
              ms: "Bengkel Lakaran Warisan Bandar Lama & Sembang Kopi",
              zh: "老街古迹写生与咖啡交流工作坊",
            },
            description: {
              en: "Guided afternoon sketchwalk exploring Batu Pahat's pre-war shophouses along Jalan Pengkai. Basic sketching paper and pencils are provided; bring your own water bottle.",
              ms: "Aktiviti lakaran berpandu menerokai deretan rumah kedai warisan di Jalan Pengkai. Kertas lakaran asas disediakan; peserta digalakkan membawa botol air sendiri.",
              zh: "由本地画友带队走读峇株巴辖战前老店屋，提供基础画纸与铅笔，请自备饮用水。",
            },
            venue: {
              name: "Jalan Pengkai Heritage Corner",
              address: "Jalan Pengkai, 83000 Batu Pahat, Johor",
              coordinates: { latitude: 1.8491, longitude: 102.9289 },
            },
            starts_at: new Date(todayLaterStartMs).toISOString(),
            ends_at: new Date(todayLaterEndMs).toISOString(),
            timezone: "Asia/Kuala_Lumpur",
            participation_fee_sen: 1500,
            currency: "MYR",
            organizer_name: "BP Urban Sketchers Collective",
            cover_image_url: null,
            contact_channels: {
              phone: null,
              whatsapp: "+60197765432",
            },
            accessibility: {
              en: "Mostly flat five-foot-way route; small curb steps at two crossings.",
              ms: "Laluan kaki lima yang rata; terdapat sedikit anak tangga kecil di dua lintasan.",
              zh: "五脚基路线大致平坦，两处路口设有低矮路缘。",
            },
            nearby_facilities: {
              en: "Street parking and neighborhood kopitiams along Jalan Pengkai.",
              ms: "Parkir tepi jalan dan kopitiam sekitar Jalan Pengkai.",
              zh: "周边设有路边停车位及多家传统咖啡店。",
            },
            publication_revision: 1,
            published_at: new Date(nowMs - 36 * 60 * 60 * 1000).toISOString(),
          },
        ]
      : []),
    {
      event_id: "evt_preview_bp_lantern_walk",
      town_id: "batu_pahat",
      category: "community",
      marketplace_category_id: "events_activities",
      title: {
        en: "Taman Tasik Y Morning Community Walk & Swap",
        ms: "Jalan Santai Pagi & Tukar Buku Taman Tasik Y",
        zh: "莲花湖公园晨间社区健走与好书交换",
      },
      description: {
        en: "Friendly neighborhood morning walk around Taman Tasik Y followed by a free community book and seedling swap near the main pavilion.",
        ms: "Aktiviti berjalan santai pagi di sekitar Taman Tasik Y diikuti sesi pertukaran buku dan anak pokok secara percuma di astaka utama.",
        zh: "在莲花湖公园轻松晨走后，于主凉亭旁举行免费的社区二手书与植物幼苗交换活动。",
      },
      venue: {
        name: "Taman Rekreasi Tasik Y",
        address: "Jalan Tasek, 83000 Batu Pahat, Johor",
        coordinates: null, // Intentionally null to test address-only directions fallback
      },
      starts_at: mytIso(tomorrow, 7, 30),
      ends_at: mytIso(tomorrow, 10, 30),
      timezone: "Asia/Kuala_Lumpur",
      participation_fee_sen: 0,
      currency: "MYR",
      organizer_name: "Friends of Tasik Y Batu Pahat",
      cover_image_url: null,
      contact_channels: {
        phone: null,
        whatsapp: null, // Intentionally empty to test missing public contacts state
      },
      accessibility: {},
      nearby_facilities: {
        en: "Free public park parking, shaded gazebos, and public washrooms.",
        ms: "Parkir taman awam percuma, wakaf berbumbung dan tandas awam.",
        zh: "公园提供免费停车位、遮阳凉亭及公共洗手间。",
      },
      publication_revision: 1,
      published_at: new Date(nowMs - 48 * 60 * 60 * 1000).toISOString(),
    },
    {
      event_id: "evt_preview_bp_weekend_fest",
      town_id: "batu_pahat",
      category: "festival",
      marketplace_category_id: "events_activities",
      title: {
        en: "Johor Folk Arts & Kuih Heritage Weekend",
        ms: "Hujung Minggu Seni Rakyat & Kuih Tradisional Johor",
        zh: "柔佛民俗艺术与传统糕点周末嘉年华",
      },
      description: {
        en: "Two-day community celebration showcasing zapin rehearsals, traditional kuih demonstrations, and local calligraphy stalls across Dataran Penggaram.",
        ms: "Sambutan komuniti dua hari yang menampilkan persembahan zapin, demonstrasi kuih tradisional dan gerai kaligrafi tempatan di Dataran Penggaram.",
        zh: "为期两天的社区文化盛会，呈献传统马来舞蹈排演、古早味糕点制作示范与本地书法摊位。",
      },
      venue: {
        name: "Dataran Penggaram Cultural Stage",
        address: "Jalan Rahmat, 83000 Batu Pahat, Johor",
        coordinates: { latitude: 1.8551, longitude: 102.9329 },
      },
      starts_at: mytIso(saturday, 10, 0),
      ends_at: mytIso(sunday, 21, 0), // Multi-day event!
      timezone: "Asia/Kuala_Lumpur",
      participation_fee_sen: null, // Intentionally null -> "Fee not specified"
      currency: "MYR",
      organizer_name: "Batu Pahat Cultural Guild",
      cover_image_url: null,
      contact_channels: {
        phone: "+6074338811",
        whatsapp: "+60167008811",
      },
      accessibility: {
        en: "Wheelchair-accessible stage viewing zone at the north lawn.",
        ms: "Zon tontonan mesra kerusi roda disediakan di bahagian utara padang.",
        zh: "北侧草坪设有轮椅友善观赏区。",
      },
      nearby_facilities: {
        en: "Food court, family restrooms, and public bus stop 200m away.",
        ms: "Medan selera, tandas keluarga dan hentian bas awam sejauh 200m.",
        zh: "距离熟食中心、家庭洗手间及巴士站约200米。",
      },
      publication_revision: 3,
      published_at: new Date(nowMs - 72 * 60 * 60 * 1000).toISOString(),
    },
    {
      event_id: "evt_preview_bp_repair_cafe",
      town_id: "batu_pahat",
      category: "other",
      marketplace_category_id: "events_activities",
      title: {
        en: "Batu Pahat Volunteer Repair Cafe",
        ms: "Kafe Baiki Sukarela Batu Pahat",
        zh: "峇株巴辖社区义工维修咖啡馆",
      },
      description: {
        en: "Bring small household fans, kettles, or torn clothing to repair alongside local volunteer technicians and tailors. Spare parts are arranged directly if needed.",
        ms: "Bawa kipas kecil, cerek elektrik atau pakaian koyak untuk dibaiki bersama sukarelawan teknikal dan tukang jahit tempatan.",
        zh: "欢迎携带小型风扇、电水壶或破损衣物，与本地义工技师及裁缝一起动手修复。",
      },
      venue: {
        name: "Dewan Komuniti Taman Soga",
        address: "Jalan Soga, 83000 Batu Pahat, Johor",
        coordinates: { latitude: 1.8442, longitude: 102.9467 },
      },
      starts_at: mytIso(inFiveDays, 14, 0),
      ends_at: mytIso(inFiveDays, 17, 30),
      timezone: "Asia/Kuala_Lumpur",
      participation_fee_sen: 0,
      currency: "MYR",
      organizer_name: "Rakan Lestari Batu Pahat",
      cover_image_url: null,
      contact_channels: {
        phone: "+6074341900",
        whatsapp: null,
      },
      accessibility: {},
      nearby_facilities: {},
      publication_revision: 1,
      published_at: new Date(nowMs - 12 * 60 * 60 * 1000).toISOString(),
    },
    {
      event_id: "evt_preview_bp_night_astronomy",
      town_id: "batu_pahat",
      category: "community",
      marketplace_category_id: "events_activities",
      title: {
        en: "Pantai Minyak Beku Stargazing Night",
        ms: "Malam Cerapan Bintang Pantai Minyak Beku",
        zh: "石文丁海边星空观测之夜",
      },
      description: {
        en: "Community telescope viewing along the Minyak Beku waterfront led by Johor amateur astronomers. Subject to clear evening skies.",
        ms: "Sesi cerapan teleskop komuniti di persisir Pantai Minyak Beku anjuran kelab astronomi amatur Johor. Tertakluk kepada keadaan cuaca.",
        zh: "由柔佛业余天文爱好者带领的石文丁海滨望远镜观星活动，视当晚天气情况进行。",
      },
      venue: {
        name: "Pantai Minyak Beku Jetty Esplanade",
        address: "Kampung Minyak Beku, 83030 Batu Pahat, Johor",
        coordinates: { latitude: 1.7975, longitude: 102.8901 },
      },
      starts_at: mytIso(inTenDays, 20, 0),
      ends_at: mytIso(inTenDays, 22, 30),
      timezone: "Asia/Kuala_Lumpur",
      participation_fee_sen: 1000,
      currency: "MYR",
      organizer_name: "Johor Amateur Skywatchers",
      cover_image_url: null,
      contact_channels: {
        phone: null,
        whatsapp: "+60127112233",
      },
      accessibility: {},
      nearby_facilities: {
        en: "Coastal parking bays and public washrooms near the jetty.",
        ms: "Ruang parkir pesisir pantai dan tandas awam berhampiran jeti.",
        zh: "码头附近设有海边停车位及公共洗手间。",
      },
      publication_revision: 1,
      published_at: new Date(nowMs - 6 * 60 * 60 * 1000).toISOString(),
    },
  ];

  const normalized: CommunityEvent[] = [];
  for (const item of rawFixtures) {
    const parsed = normalizeCommunityEvent(item, { allowRelativePreviewImage: true });
    if (parsed) normalized.push(parsed);
  }
  return normalized;
}

// ============================================================================
// Server-Side Events Cache Manager (ETag / 304 + Empty-Page Cursor Continuity)
// ============================================================================

interface CachedEventsPageEntry {
  events: CommunityEvent[];
  nextCursor: string | null;
  version: string | null;
  etag: string | null;
  lastValidatedAtMs: number;
}

interface CachedEventDetailEntry {
  event: CommunityEvent;
  version: string | null;
  etag: string | null;
  lastValidatedAtMs: number;
}

export type EventsPageFetcher = (params: {
  town: string;
  category?: string | null;
  from?: string | null;
  to?: string | null;
  upcoming?: boolean;
  q?: string | null;
  limit?: number;
  cursor?: string | null;
  ifNoneMatch?: string;
}) => Promise<GatewayEventsPageResult>;

export type EventDetailFetcher = (params: {
  eventId: string;
  ifNoneMatch?: string;
}) => Promise<GatewayEventDetailResult>;

function buildPageCacheKey(params: {
  town: string;
  category?: string | null;
  from?: string | null;
  to?: string | null;
  upcoming: boolean;
  q?: string | null;
  limit: number;
  cursor?: string | null;
}): string {
  return JSON.stringify([
    normalizeTownId(params.town),
    params.category || "",
    params.from || "",
    params.to || "",
    params.upcoming ? "1" : "0",
    (params.q || "").trim().toLowerCase(),
    params.limit,
    params.cursor || "",
  ]);
}

export class EventsCacheManager {
  private pages = new Map<string, CachedEventsPageEntry>();
  private details = new Map<string, CachedEventDetailEntry>();

  clear(): void {
    this.pages.clear();
    this.details.clear();
  }

  /**
   * Purges a removed/withdrawn/cancelled event from both detail cache and any cached list pages
   * (clearing affected page ETags so subsequent revalidations fetch fresh upstream state).
   */
  private purgeEventId(eventId: string): void {
    this.details.delete(eventId);
    for (const [key, entry] of this.pages.entries()) {
      if (entry.events.some((ev) => ev.event_id === eventId)) {
        this.pages.set(key, {
          ...entry,
          events: entry.events.filter((ev) => ev.event_id !== eventId),
          etag: null,
          lastValidatedAtMs: 0,
        });
      }
    }
  }

  /**
   * Reconciles cached detail entries against a fresh list observation so stale revisions are
   * purged/updated immediately and listings removed from a complete town list are evicted.
   */
  private reconcileDetailsFromList(
    town: string,
    freshEvents: CommunityEvent[],
    isCompleteUnfilteredTownList: boolean,
    nowMs: number
  ): void {
    const freshById = new Map(freshEvents.map((ev) => [ev.event_id, ev]));

    for (const [eventId, detailEntry] of this.details.entries()) {
      if (normalizeTownId(detailEntry.event.town_id) !== town) continue;
      const latest = freshById.get(eventId);
      if (!latest) {
        if (isCompleteUnfilteredTownList) {
          this.details.delete(eventId);
        }
        continue;
      }
      if (
        latest.publication_revision > detailEntry.event.publication_revision ||
        latest.published_at !== detailEntry.event.published_at
      ) {
        this.details.set(eventId, {
          event: latest,
          version: null,
          etag: null,
          lastValidatedAtMs: nowMs,
        });
      }
    }
  }

  /**
   * Fetches one logical page of events, transparently continuing past upstream empty pages
   * whenever `next_cursor` is non-null (e.g. after organizer eligibility filtering), deduplicating
   * by stable `event_id`, and preserving cached payloads on `304 Not Modified`.
   *
   * NEVER treats `304` as empty and NEVER confuses network/upstream errors with empty results.
   */
  async fetchPage(
    params: {
      town: string;
      category?: EventCategory | null;
      from?: string | null;
      to?: string | null;
      upcoming?: boolean;
      q?: string | null;
      limit?: number;
      cursor?: string | null;
      forceRefresh?: boolean;
    },
    options?: {
      nowMs?: number;
      fetchPage?: EventsPageFetcher;
    }
  ): Promise<{
    ok: boolean;
    events: CommunityEvent[];
    nextCursor: string | null;
    version: string | null;
    etag: string | null;
    fetchedAtMs: number;
    fromNotModified?: boolean;
    errorKind: EventsErrorKind | null;
    errorMessage?: string;
  }> {
    const nowMs = options?.nowMs ?? Date.now();
    const fetcher = options?.fetchPage ?? fetchGatewayEventsPage;
    const town = normalizeTownId(params.town);
    const limit = Math.max(1, Math.min(EVENTS_MAX_LIMIT, Math.floor(params.limit ?? EVENTS_DEFAULT_LIMIT)));
    const upcoming = params.upcoming ?? true;
    const initialCursor = params.cursor?.trim() || null;

    const cacheKey = buildPageCacheKey({
      town,
      category: params.category,
      from: params.from,
      to: params.to,
      upcoming,
      q: params.q,
      limit,
      cursor: initialCursor,
    });

    const cached = this.pages.get(cacheKey);
    const cacheUsable = Boolean(cached && nowMs - cached.lastValidatedAtMs < EVENTS_CACHE_MAX_STALE_MS);

    // Fast-path fresh cache hit
    if (!params.forceRefresh && cached && nowMs - cached.lastValidatedAtMs < EVENTS_CACHE_TTL_MS) {
      return {
        ok: true,
        events: cached.events,
        nextCursor: cached.nextCursor,
        version: cached.version,
        etag: cached.etag,
        fetchedAtMs: cached.lastValidatedAtMs,
        errorKind: null,
      };
    }

    const ifNoneMatch = cacheUsable && cached?.etag ? cached.etag : undefined;

    let currentCursor: string | null = initialCursor;
    const seenCursors = new Set<string>(initialCursor ? [initialCursor] : []);
    let collected: CommunityEvent[] = [];
    let finalNextCursor: string | null = null;
    let finalVersion: string | null = null;
    let finalEtag: string | null = null;
    let steps = 0;

    while (steps < MAX_EMPTY_CONTINUATION_PAGES) {
      steps += 1;
      const res = await fetcher({
        town,
        category: params.category,
        from: params.from,
        to: params.to,
        upcoming,
        q: params.q,
        limit,
        cursor: currentCursor,
        ifNoneMatch: steps === 1 ? ifNoneMatch : undefined,
      });

      if (res.status === 304) {
        if (cached && cacheUsable) {
          const refreshed: CachedEventsPageEntry = {
            ...cached,
            etag: ("etag" in res ? res.etag : null) ?? cached.etag,
            lastValidatedAtMs: nowMs,
          };
          this.pages.set(cacheKey, refreshed);
          return {
            ok: true,
            events: refreshed.events,
            nextCursor: refreshed.nextCursor,
            version: refreshed.version,
            etag: refreshed.etag,
            fetchedAtMs: nowMs,
            fromNotModified: true,
            errorKind: null,
          };
        }
        // Defensive: unexpected 304 without usable cache -> retry cleanly without If-None-Match
        const retry = await fetcher({
          town,
          category: params.category,
          from: params.from,
          to: params.to,
          upcoming,
          q: params.q,
          limit,
          cursor: currentCursor,
        });
        if (retry.status !== 200 || !("page" in retry)) {
          return {
            ok: false,
            events: [],
            nextCursor: null,
            version: null,
            etag: null,
            fetchedAtMs: nowMs,
            errorKind: "unavailable",
            errorMessage: "Unable to revalidate community events.",
          };
        }
        const normalizedRetry = retry.page.data
          .map((item) => normalizeCommunityEvent(item))
          .filter((item): item is CommunityEvent => item !== null);
        collected = deduplicateCommunityEvents([...collected, ...normalizedRetry]);
        finalNextCursor = retry.page.next_cursor;
        finalVersion = retry.page.version || null;
        finalEtag = retry.etag;
      } else if (res.status === 200 && "page" in res) {
        const normalized = res.page.data
          .map((item) => normalizeCommunityEvent(item))
          .filter((item): item is CommunityEvent => item !== null);
        collected = deduplicateCommunityEvents([...collected, ...normalized]);
        finalNextCursor = res.page.next_cursor;
        finalVersion = res.page.version || null;
        finalEtag = steps === 1 ? res.etag : null;
      } else {
        const isInvalidCursor = res.status === 400 && Boolean(currentCursor);
        const errorKind: EventsErrorKind = isInvalidCursor
          ? "invalid_cursor"
          : res.status === 503
          ? "network"
          : "unavailable";
        return {
          ok: false,
          events: [],
          nextCursor: null,
          version: null,
          etag: null,
          fetchedAtMs: nowMs,
          errorKind,
          errorMessage: "message" in res ? res.message : "Unable to load community events.",
        };
      }

      // If we got at least 1 eligible event OR there is no next_cursor, stop!
      if (collected.length > 0 || !finalNextCursor) {
        break;
      }

      // Continue across empty pages when `next_cursor` is present (guarding against repeated cursors)
      if (seenCursors.has(finalNextCursor)) {
        finalNextCursor = null;
        break;
      }
      seenCursors.add(finalNextCursor);
      currentCursor = finalNextCursor;
    }

    const entry: CachedEventsPageEntry = {
      events: collected,
      nextCursor: finalNextCursor,
      version: finalVersion,
      etag: finalEtag,
      lastValidatedAtMs: nowMs,
    };
    this.pages.set(cacheKey, entry);

    const isCompleteUnfilteredTownList =
      !initialCursor &&
      !params.category &&
      !params.from &&
      !params.to &&
      !params.q &&
      finalNextCursor === null;
    this.reconcileDetailsFromList(town, collected, isCompleteUnfilteredTownList, nowMs);

    return {
      ok: true,
      events: entry.events,
      nextCursor: entry.nextCursor,
      version: entry.version,
      etag: entry.etag,
      fetchedAtMs: nowMs,
      errorKind: null,
    };
  }

  /**
   * Sweeps all upcoming event pages for a town (for homepage ranking and AI/date helpers),
   * continuing across empty pages when `next_cursor != null` and deduplicating by `event_id`.
   */
  async fetchAllMatchingEvents(
    params: {
      town: string;
      category?: EventCategory | null;
      from?: string | null;
      to?: string | null;
      upcoming?: boolean;
      q?: string | null;
      limit?: number;
      forceRefresh?: boolean;
    },
    options?: {
      nowMs?: number;
      fetchPage?: EventsPageFetcher;
    }
  ): Promise<{
    ok: boolean;
    events: CommunityEvent[];
    version: string | null;
    etag: string | null;
    fetchedAtMs: number;
    errorKind: EventsErrorKind | null;
    errorMessage?: string;
  }> {
    const nowMs = options?.nowMs ?? Date.now();
    const first = await this.fetchPage(
      { ...params, cursor: null, limit: params.limit ?? EVENTS_MAX_LIMIT },
      options
    );
    if (!first.ok) {
      return {
        ok: false,
        events: [],
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
        errorKind: first.errorKind,
        errorMessage: first.errorMessage,
      };
    }

    let combined = [...first.events];
    let cursor = first.nextCursor;
    const seenCursors = new Set<string>(cursor ? [cursor] : []);
    let pageCount = 1;

    while (cursor && pageCount < MAX_FULL_SWEEP_PAGES) {
      pageCount += 1;
      const next = await this.fetchPage(
        { ...params, cursor, limit: params.limit ?? EVENTS_MAX_LIMIT },
        options
      );
      if (!next.ok) {
        return {
          ok: false,
          events: [],
          version: null,
          etag: null,
          fetchedAtMs: nowMs,
          errorKind: next.errorKind,
          errorMessage: next.errorMessage,
        };
      }
      combined = deduplicateCommunityEvents([...combined, ...next.events]);
      if (!next.nextCursor || seenCursors.has(next.nextCursor)) {
        break;
      }
      seenCursors.add(next.nextCursor);
      cursor = next.nextCursor;
    }

    return {
      ok: true,
      events: combined,
      version: first.version,
      etag: pageCount === 1 ? first.etag : null,
      fetchedAtMs: first.fetchedAtMs,
      errorKind: null,
    };
  }

  /**
   * Fetches a single event detail with strong ETag / `304 Not Modified` revalidation
   * and cache eviction on `404 EVENT_NOT_FOUND` (cancelled/withdrawn/unpublished).
   */
  async fetchDetail(
    eventId: string,
    options?: {
      nowMs?: number;
      forceRefresh?: boolean;
      fetchDetail?: EventDetailFetcher;
    }
  ): Promise<{
    status: "ok" | "not_found" | "error";
    event: CommunityEvent | null;
    version: string | null;
    etag: string | null;
    fetchedAtMs: number;
    fromNotModified?: boolean;
    errorKind?: EventsErrorKind;
    errorMessage?: string;
  }> {
    const nowMs = options?.nowMs ?? Date.now();
    const cleanedId = (eventId || "").trim();
    if (!isValidEventId(cleanedId)) {
      return {
        status: "not_found",
        event: null,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
      };
    }

    const cached = this.details.get(cleanedId);
    const cacheUsable = Boolean(cached && nowMs - cached.lastValidatedAtMs < EVENTS_CACHE_MAX_STALE_MS);

    if (!options?.forceRefresh && cached && nowMs - cached.lastValidatedAtMs < EVENTS_CACHE_TTL_MS) {
      return {
        status: "ok",
        event: cached.event,
        version: cached.version,
        etag: cached.etag,
        fetchedAtMs: cached.lastValidatedAtMs,
      };
    }

    const fetcher = options?.fetchDetail ?? fetchGatewayEventDetail;
    const ifNoneMatch = cacheUsable && cached?.etag ? cached.etag : undefined;
    const res = await fetcher({ eventId: cleanedId, ifNoneMatch });

    if (res.status === 304) {
      if (cached && cacheUsable) {
        const refreshed: CachedEventDetailEntry = {
          ...cached,
          etag: ("etag" in res ? res.etag : null) ?? cached.etag,
          lastValidatedAtMs: nowMs,
        };
        this.details.set(cleanedId, refreshed);
        return {
          status: "ok",
          event: refreshed.event,
          version: refreshed.version,
          etag: refreshed.etag,
          fetchedAtMs: nowMs,
          fromNotModified: true,
        };
      }
      // Retry without If-None-Match if local cache was missing
      const retry = await fetcher({ eventId: cleanedId });
      if (retry.status === 200 && "detail" in retry) {
        const normalized = normalizeCommunityEvent(retry.detail.data);
        if (!normalized) {
          this.purgeEventId(cleanedId);
          return { status: "not_found", event: null, version: null, etag: null, fetchedAtMs: nowMs };
        }
        const entry: CachedEventDetailEntry = {
          event: normalized,
          version: retry.detail.version || null,
          etag: retry.etag,
          lastValidatedAtMs: nowMs,
        };
        this.details.set(cleanedId, entry);
        return {
          status: "ok",
          event: normalized,
          version: entry.version,
          etag: entry.etag,
          fetchedAtMs: nowMs,
        };
      }
      if (retry.status === 404) {
        this.purgeEventId(cleanedId);
      }
      return {
        status: retry.status === 404 ? "not_found" : "error",
        event: null,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
        errorKind: retry.status === 404 ? undefined : "unavailable",
      };
    }

    if (res.status === 404) {
      this.purgeEventId(cleanedId);
      return {
        status: "not_found",
        event: null,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
      };
    }

    if (res.status === 200 && "detail" in res) {
      const normalized = normalizeCommunityEvent(res.detail.data);
      if (!normalized) {
        this.purgeEventId(cleanedId);
        return {
          status: "not_found",
          event: null,
          version: null,
          etag: null,
          fetchedAtMs: nowMs,
        };
      }
      const entry: CachedEventDetailEntry = {
        event: normalized,
        version: res.detail.version || null,
        etag: res.etag,
        lastValidatedAtMs: nowMs,
      };
      this.details.set(cleanedId, entry);
      return {
        status: "ok",
        event: normalized,
        version: entry.version,
        etag: entry.etag,
        fetchedAtMs: nowMs,
      };
    }

    return {
      status: "error",
      event: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      errorKind: res.status === 503 ? "network" : "unavailable",
      errorMessage: "message" in res ? res.message : "Unable to load event details.",
    };
  }
}

export const globalEventsCache = new EventsCacheManager();

// ============================================================================
// Authoritative Event Services (Reusable for UI + Future HT-AI03 & HT-EV03)
// ============================================================================

export interface SearchEventsParams {
  townId: string;
  category?: EventCategory | null;
  timeframe?: EventTimeframeFilter;
  from?: string | null;
  to?: string | null;
  upcoming?: boolean;
  q?: string | null;
  limit?: number;
  cursor?: string | null;
  forceRefresh?: boolean;
  /** Sweep all pages (e.g. for homepage ranking or AI tools) instead of single paginated slice */
  sweepAll?: boolean;
  /** Dependency injection overrides for deterministic unit tests */
  configOverride?: MarketplaceConfigSnapshot;
  fetchPageOverride?: EventsPageFetcher;
  cacheOverride?: EventsCacheManager;
  nowMs?: number;
  devPreviewOverride?: boolean;
}

function resolveAuthoritativeTownState(
  townId: string,
  config: MarketplaceConfigSnapshot
): { canonicalTownId: string; townStatus: TownStatus; town: Town | null } {
  const normalized = normalizeTownId(townId || "batu_pahat");
  const selection = resolveTownSelection(normalized, config.towns, config.compatibility ?? null);
  if (selection.kind === "canonical") {
    return {
      canonicalTownId: selection.town.id,
      townStatus: selection.town.status,
      town: selection.town,
    };
  }
  // Postal-parent or unknown town is not an active event town
  return {
    canonicalTownId: normalized,
    townStatus: selection.kind === "postal_parent" ? "coming_soon" : "suspended",
    town: null,
  };
}

function filterPreviewEvents(
  events: CommunityEvent[],
  params: {
    townId: string;
    category?: EventCategory | null;
    from?: string | null;
    to?: string | null;
    q?: string | null;
    timeframe?: EventTimeframeFilter;
    nowMs: number;
  }
): RankedCommunityEvent[] {
  const normalizedTown = normalizeTownId(params.townId);
  const query = (params.q || "").trim().toLowerCase();

  const matching = events.filter((ev) => {
    if (normalizeTownId(ev.town_id) !== normalizedTown) return false;
    if (params.category && ev.category !== params.category) return false;
    if (params.from || params.to) {
      if (!eventOverlapsMalaysiaDateWindow(ev, params.from, params.to)) return false;
    }
    if (query) {
      const hay = [
        ev.title.en,
        ev.title.bm,
        ev.title.zh,
        ev.description.en,
        ev.description.bm,
        ev.description.zh,
        ev.venue.name,
        ev.venue.address,
        ev.organizer_name,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const ranked = rankUpcomingEvents(matching, params.nowMs);
  return filterRankedEventsByTimeframe(ranked, params.timeframe ?? "all", params.nowMs);
}

/**
 * Reusable community-event search service (powers `/events`, homepage `Happening in Town`,
 * `/api/events`, and future `HT-AI03` `search_events` tool).
 */
export async function searchEvents(params: SearchEventsParams): Promise<EventsQueryResult> {
  const nowMs = params.nowMs ?? Date.now();
  const config = params.configOverride ?? (await getMarketplaceConfig());
  const previewMode = params.devPreviewOverride ?? isEventsDevPreviewEnabled();
  const eventsEnabled = isEventsEnabledInCategories(config.categories) || previewMode;
  const { canonicalTownId, townStatus } = resolveAuthoritativeTownState(params.townId, config);

  if (!eventsEnabled) {
    return {
      enabled: false,
      previewMode: false,
      townId: canonicalTownId,
      townStatus,
      events: [],
      nextCursor: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      errorKind: null,
    };
  }

  // Respect authoritative town lifecycle: coming_soon / suspended towns never expose live events
  if (townStatus !== "active") {
    return {
      enabled: true,
      previewMode,
      townId: canonicalTownId,
      townStatus,
      events: [],
      nextCursor: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      errorKind: null,
    };
  }

  const category = isValidEventCategory(params.category) ? params.category : null;
  const timeframe: EventTimeframeFilter = params.timeframe ?? "all";
  const timeframeDates =
    !params.from && !params.to && timeframe !== "all"
      ? getMalaysiaDateRangeForTimeframe(timeframe, nowMs)
      : {};
  const effectiveFrom =
    params.from && EVENT_ISO_DATE_PATTERN.test(params.from) ? params.from : timeframeDates.from ?? null;
  const effectiveTo =
    params.to && EVENT_ISO_DATE_PATTERN.test(params.to) ? params.to : timeframeDates.to ?? null;
  const query = params.q?.trim().slice(0, 80) || null;

  if (previewMode && !isEventsEnabledInCategories(config.categories) && !params.fetchPageOverride) {
    const previewEvents = filterPreviewEvents(buildDevPreviewEvents(nowMs), {
      townId: canonicalTownId,
      category,
      from: effectiveFrom,
      to: effectiveTo,
      q: query,
      timeframe,
      nowMs,
    });
    const limit = Math.max(1, Math.min(EVENTS_MAX_LIMIT, Math.floor(params.limit ?? EVENTS_DEFAULT_LIMIT)));
    const sliced = previewEvents.slice(0, limit);
    return {
      enabled: true,
      previewMode: true,
      townId: canonicalTownId,
      townStatus,
      events: sliced,
      nextCursor: null,
      version: "ev_dev_preview",
      etag: computeEventsResponseEtag({
        townId: canonicalTownId,
        events: sliced,
        nextCursor: null,
        version: "ev_dev_preview",
      }),
      fetchedAtMs: nowMs,
      errorKind: null,
    };
  }

  const cache = params.cacheOverride ?? globalEventsCache;
  if (params.sweepAll) {
    const swept = await cache.fetchAllMatchingEvents(
      {
        town: canonicalTownId,
        category,
        from: effectiveFrom,
        to: effectiveTo,
        upcoming: params.upcoming ?? true,
        q: query,
        limit: params.limit ?? EVENTS_MAX_LIMIT,
        forceRefresh: params.forceRefresh,
      },
      { nowMs, fetchPage: params.fetchPageOverride }
    );
    if (!swept.ok) {
      return {
        enabled: true,
        previewMode: false,
        townId: canonicalTownId,
        townStatus,
        events: [],
        nextCursor: null,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
        errorKind: swept.errorKind,
        errorMessage: swept.errorMessage,
      };
    }

    const ranked = filterRankedEventsByTimeframe(
      rankUpcomingEvents(swept.events, nowMs),
      timeframe,
      nowMs
    );
    return {
      enabled: true,
      previewMode: false,
      townId: canonicalTownId,
      townStatus,
      events: ranked,
      nextCursor: null,
      version: swept.version,
      etag: swept.etag,
      fetchedAtMs: swept.fetchedAtMs,
      errorKind: null,
    };
  }

  const page = await cache.fetchPage(
    {
      town: canonicalTownId,
      category,
      from: effectiveFrom,
      to: effectiveTo,
      upcoming: params.upcoming ?? true,
      q: query,
      limit: params.limit ?? EVENTS_DEFAULT_LIMIT,
      cursor: params.cursor,
      forceRefresh: params.forceRefresh,
    },
    { nowMs, fetchPage: params.fetchPageOverride }
  );

  if (!page.ok) {
    return {
      enabled: true,
      previewMode: false,
      townId: canonicalTownId,
      townStatus,
      events: [],
      nextCursor: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      errorKind: page.errorKind,
      errorMessage: page.errorMessage,
    };
  }

  const ranked = filterRankedEventsByTimeframe(
    rankUpcomingEvents(page.events, nowMs),
    timeframe,
    nowMs
  );

  return {
    enabled: true,
    previewMode: false,
    townId: canonicalTownId,
    townStatus,
    events: ranked,
    nextCursor: page.nextCursor,
    version: page.version,
    etag: page.etag,
    fetchedAtMs: page.fetchedAtMs,
    errorKind: null,
  };
}

/**
 * Reusable single-event detail service (powers `/events/[eventId]`, `/api/events/[eventId]`,
 * and future `HT-AI03` `get_event_details` + `HT-EV03` event inquiries).
 */
export async function getEventDetails(params: {
  eventId: string;
  forceRefresh?: boolean;
  configOverride?: MarketplaceConfigSnapshot;
  fetchDetailOverride?: EventDetailFetcher;
  cacheOverride?: EventsCacheManager;
  nowMs?: number;
  devPreviewOverride?: boolean;
}): Promise<EventDetailQueryResult> {
  const nowMs = params.nowMs ?? Date.now();
  const config = params.configOverride ?? (await getMarketplaceConfig());
  const previewMode = params.devPreviewOverride ?? isEventsDevPreviewEnabled();
  const eventsEnabled = isEventsEnabledInCategories(config.categories) || previewMode;

  if (!eventsEnabled) {
    return {
      enabled: false,
      previewMode: false,
      event: null,
      town: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      status: "disabled",
    };
  }

  const cleanedId = (params.eventId || "").trim();
  if (!isValidEventId(cleanedId)) {
    return {
      enabled: true,
      previewMode,
      event: null,
      town: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      status: "not_found",
    };
  }

  if (previewMode && !isEventsEnabledInCategories(config.categories) && !params.fetchDetailOverride) {
    const match = buildDevPreviewEvents(nowMs).find((e) => e.event_id === cleanedId);
    if (!match) {
      return {
        enabled: true,
        previewMode: true,
        event: null,
        town: null,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
        status: "not_found",
      };
    }
    const { townStatus, town } = resolveAuthoritativeTownState(match.town_id, config);
    if (townStatus !== "active") {
      return {
        enabled: true,
        previewMode: true,
        event: null,
        town,
        version: null,
        etag: null,
        fetchedAtMs: nowMs,
        status: "not_found",
      };
    }
    const cls = classifyEventRanking(match, nowMs);
    const ranked: RankedCommunityEvent = {
      ...match,
      ranking_tier: cls.tier,
      ranking_priority: cls.priority,
      is_ongoing: cls.isOngoing,
      is_multi_day: isMultiDayMalaysiaEvent(match.starts_at, match.ends_at),
    };
    return {
      enabled: true,
      previewMode: true,
      event: ranked,
      town,
      version: "ev_dev_preview",
      etag: `"ev_preview_${cleanedId}"`,
      fetchedAtMs: nowMs,
      status: "ok",
    };
  }

  const cache = params.cacheOverride ?? globalEventsCache;
  const detail = await cache.fetchDetail(cleanedId, {
    nowMs,
    forceRefresh: params.forceRefresh,
    fetchDetail: params.fetchDetailOverride,
  });

  if (detail.status === "not_found" || !detail.event) {
    return {
      enabled: true,
      previewMode: false,
      event: null,
      town: null,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      status: detail.status === "error" ? "error" : "not_found",
      errorKind: detail.errorKind,
      errorMessage: detail.errorMessage,
    };
  }

  // Enforce authoritative town lifecycle: hide events belonging to suspended/coming_soon towns
  const { townStatus, town } = resolveAuthoritativeTownState(detail.event.town_id, config);
  if (townStatus !== "active") {
    return {
      enabled: true,
      previewMode: false,
      event: null,
      town,
      version: null,
      etag: null,
      fetchedAtMs: nowMs,
      status: "not_found",
    };
  }

  const cls = classifyEventRanking(detail.event, nowMs);
  const ranked: RankedCommunityEvent = {
    ...detail.event,
    ranking_tier: cls.tier,
    ranking_priority: cls.priority,
    is_ongoing: cls.isOngoing,
    is_multi_day: isMultiDayMalaysiaEvent(detail.event.starts_at, detail.event.ends_at),
  };

  return {
    enabled: true,
    previewMode: false,
    event: ranked,
    town,
    version: detail.version,
    etag: detail.etag,
    fetchedAtMs: detail.fetchedAtMs,
    status: "ok",
  };
}

/**
 * Reusable date-window event finder (structured for future `HT-AI03` `find_events_by_date`).
 */
export async function findEventsByDate(params: {
  townId: string;
  from: string;
  to: string;
  limit?: number;
  category?: EventCategory | null;
  configOverride?: MarketplaceConfigSnapshot;
  fetchPageOverride?: EventsPageFetcher;
  cacheOverride?: EventsCacheManager;
  nowMs?: number;
  devPreviewOverride?: boolean;
}): Promise<EventsQueryResult> {
  return searchEvents({
    townId: params.townId,
    from: params.from,
    to: params.to,
    category: params.category,
    upcoming: true,
    limit: params.limit,
    sweepAll: params.limit === undefined,
    configOverride: params.configOverride,
    fetchPageOverride: params.fetchPageOverride,
    cacheOverride: params.cacheOverride,
    nowMs: params.nowMs,
    devPreviewOverride: params.devPreviewOverride,
  });
}

/**
 * Helper for injecting the synthetic `events_activities` category ONLY during isolated local
 * dev preview (`HITOWN_EVENTS_DEV_PREVIEW=true` & `NODE_ENV !== "production"`).
 * NEVER runs in production!
 */
export function maybeAppendDevPreviewEventsCategory(categories: Category[]): Category[] {
  if (!isEventsDevPreviewEnabled()) return categories;
  if (isEventsEnabledInCategories(categories)) return categories;
  return [
    ...categories,
    {
      id: "events_activities",
      name: {
        en: "Events & Activities",
        bm: "Acara & Aktiviti",
        zh: "活动与体验",
      },
      icon_key: "calendar",
      accent_color: "#286E70",
      sort_order: 110,
      is_active: true,
    },
  ];
}

export function computeEventsResponseEtag(payload: {
  townId: string;
  events: RankedCommunityEvent[];
  nextCursor: string | null;
  version: string | null;
}): string {
  const hash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        townId: payload.townId,
        version: payload.version,
        nextCursor: payload.nextCursor,
        ids: payload.events.map((e) => `${e.event_id}:${e.publication_revision}:${e.ranking_tier}`),
      })
    )
    .digest("hex")
    .slice(0, 32);
  return `"ev_${hash}"`;
}
