// ============================================================================
// Hi!Town HT-AI01B Strict Output Parser, Relationship Validator & Claim Guard
// Guarantees zero fabricated merchants, mismatched outlets, unavailable items,
// unsupported factual claims, or misleading family-meal budget assertions.
// ============================================================================

import { z } from "zod";
import { conversationProductQuery, MAX_CONVERSATION_OUTLETS } from "@/lib/ai/conversation";
import { hasOutletRequirements, redactCoordinateText, type DiscoveryIntent } from "@/lib/ai/intent";
import type { AiEventsStatus } from "@/lib/ai/event-discovery";
import {
  describeFacilityFactually, filterMerchantCardsByAccessibilityAndFacilities, getOutletCoordinates,
  normalizeOutletAccessibility, summarizeOutletNearbyFacilities,
} from "@/lib/location";
import { DICTIONARIES, formatMYR, pickLocalized } from "@/lib/i18n";
import type { ObservedCatalogContext } from "@/lib/ai/tools";
import type {
  AiBudgetSummary,
  AiConversationContext,
  AiEventRecommendation,
  AiOutletEvidence,
  AiDiscoverySuccessResponse,
  AiFollowUpSuggestion,
  AiMerchantRecommendation,
  AiProductRecommendation,
  AiProviderName,
} from "@/lib/ai/types";
import type { Locale, MerchantOutletCard, TownStatus } from "@/types/hitown";

const RawMerchantPickSchema = z.object({
  merchant_id: z.string().min(1).max(120),
  outlet_id: z.string().max(120).optional(),
  reason: z.string().max(200).optional(),
});

const RawProductPickSchema = z.object({
  product_id: z.string().min(1).max(120),
  merchant_id: z.string().max(120).optional(),
  outlet_id: z.string().max(120).optional(),
  reason: z.string().max(200).optional(),
});

const RawBudgetSummarySchema = z.object({
  budget_rm: z.number().positive().max(10_000),
  party_size: z.number().int().min(1).max(50).nullable().optional(),
  note: z.string().max(240).optional(),
});

export const AgentRawOutputSchema = z.object({
  reply: z.string().min(1).max(1500),
  merchants: z.array(RawMerchantPickSchema).max(6).optional().default([]),
  products: z.array(RawProductPickSchema).max(8).optional().default([]),
  events: z.array(z.object({ event_id: z.string().min(1).max(80) })).max(6).optional(),
  budget_summary: RawBudgetSummarySchema.nullable().optional().default(null),
  follow_up_suggestions: z.array(z.string().min(1).max(100)).max(3).optional().default([]),
  data_notes: z.array(z.string().min(1).max(200)).max(4).optional().default([]),
});

export type AgentRawOutput = z.infer<typeof AgentRawOutputSchema>;

/**
 * Patterns representing claims that CANNOT be verified from Hi!Town's current
 * catalog schema (e.g. halal certification, confirmed delivery fees, guaranteed stock).
 */
const UNSUPPORTED_CLAIM_PATTERNS: readonly RegExp[] = [
  /\b(?:100%\s+)?(?:certified\s+)?halal(?:\s+certified)?\b/gi,
  /\bpork[- ]free\b/gi,
  /\bfree\s+delivery\b/gi,
  /\bdelivery\s+(?:fee\s+)?(?:is\s+)?rm\s*\d+(?:\.\d{1,2})?\b/gi,
  /\bconfirmed\s+(?:merchant\s+)?quot(?:e|ation)\b/gi,
  /\bguaranteed\s+(?:in\s+stock|available)\b/gi,
  /\bopen\s+24\s*hours?\b/gi,
  /\bpenghantaran\s+percuma\b/gi,
  /\bdijamin\s+halal\b/gi,
  /\b免外送费|免费外送|保证有货|清真认证\b/g,
];

const OVERCLAIM_GROUP_MEAL_PATTERNS: readonly RegExp[] = [
  /\bcomplete\s+(?:family\s+)?meal\s+for\s+(?:a\s+family\s+of\s+)?\d+\b/gi,
  /\bfeeds?\s+(?:a\s+family\s+of\s+|up\s+to\s+)?\d+\s*(?:people|persons|pax|adults)?\b/gi,
  /\b(?:hidangan\s+lengkap|cukup)\s+untuk\s+\d+\s*(?:orang|sekeluarga)\b/gi,
  /\b足够\s*\d+\s*人(?:吃|享用)|完整(?:一家)?\d+人餐\b/g,
];

function extractJsonCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return null;
}

export function parseAgentStructuredOutput(rawText: string): AgentRawOutput {
  const jsonCandidate = extractJsonCandidate(rawText);
  if (jsonCandidate) {
    try {
      const parsedJson = JSON.parse(jsonCandidate);
      const result = AgentRawOutputSchema.safeParse(parsedJson);
      if (result.success) {
        return result.data;
      }
    } catch {
      // Fall back to sanitized prose below
    }
  }

  const sanitizedText = rawText
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim()
    .slice(0, 1200);

  return {
    reply:
      sanitizedText ||
      "I checked the current Hi!Town listings, but couldn't format specific matches right now. Please try rephrasing your question or browse Explore.",
    merchants: [],
    products: [],
    budget_summary: null,
    follow_up_suggestions: [],
    data_notes: [],
  };
}

export function stripUnsupportedClaims(
  text: string,
  options?: { stripOverclaimedGroupMeal?: boolean }
): { cleaned: string; strippedUnsupported: boolean } {
  let cleaned = text;
  let strippedUnsupported = false;

  for (const pattern of UNSUPPORTED_CLAIM_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(cleaned)) {
      strippedUnsupported = true;
      pattern.lastIndex = 0;
      cleaned = cleaned.replace(pattern, "").replace(/\s{2,}/g, " ");
    }
  }

  if (options?.stripOverclaimedGroupMeal) {
    for (const pattern of OVERCLAIM_GROUP_MEAL_PATTERNS) {
      pattern.lastIndex = 0;
      if (pattern.test(cleaned)) {
        strippedUnsupported = true;
        pattern.lastIndex = 0;
        cleaned = cleaned.replace(pattern, "").replace(/\s{2,}/g, " ");
      }
    }
  }

  // Clean up dangling punctuation left behind after stripping phrases
  cleaned = cleaned
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/([,.;])\s*([,.;])/g, "$1")
    .trim();

  return { cleaned, strippedUnsupported };
}

function getEstimateDisclaimer(locale: Locale): string {
  if (locale === "bm") {
    return "Anggaran berdasarkan harga katalog semasa — bukan sebut harga rasmi peniaga (caj penghantaran & pilihan tambahan disahkan oleh peniaga).";
  }
  if (locale === "zh") {
    return "以上为根据当前目录价格计算的预估预算，并非商家最终报价（外送费与加料选项由商家确认）。";
  }
  return "Estimated from current catalog prices — not a confirmed merchant quote (delivery fees & add-ons are confirmed by the merchant).";
}

function getCatalogUnavailableNote(locale: Locale): string {
  if (locale === "bm") {
    return "Sebahagian data katalog langsung tidak dapat dicapai buat sementara waktu.";
  }
  if (locale === "zh") {
    return "部分实时商家目录数据暂时无法获取，以下仅展示已验证的可用信息。";
  }
  return "Some live catalog data was temporarily unavailable; only verified available records are shown.";
}

function getVerificationNote(locale: Locale): string {
  if (locale === "bm") {
    return "Status halal, stok sebenar, dan caj penghantaran tidak disahkan secara automatik — sila sahkan terus dengan peniaga.";
  }
  if (locale === "zh") {
    return "清真认证、实时库存及外送费用未由系统自动核实，请直接向商家确认。";
  }
  return "Dietary certifications, live stock, and delivery fees are not verified automatically — please confirm directly with the merchant.";
}

function buildDeterministicSummaryReply(params: {
  locale: Locale;
  merchants: AiMerchantRecommendation[];
  products: AiProductRecommendation[];
  townStatus: TownStatus;
}): string {
  const { locale, merchants, products, townStatus } = params;
  if (townStatus !== "active") {
    if (locale === "bm") {
      return "Bandar ini belum mempunyai senarai peniaga aktif di Hi!Town buat masa ini.";
    }
    if (locale === "zh") {
      return "该小镇目前尚未在 Hi!Town 上线活跃商家列表。";
    }
    return "This town does not have active published Hi!Town listings yet.";
  }

  if (merchants.length === 0 && products.length === 0) {
    if (locale === "bm") {
      return "Tiada kedai atau menu yang sepadan ditemui dalam katalog aktif Hi!Town buat masa ini. Cuba tukar kata kunci atau bajet anda.";
    }
    if (locale === "zh") {
      return "当前活跃的 Hi!Town 目录中未找到完全匹配的商家或商品，请尝试调整关键词或预算。";
    }
    return "No matching published shops or menu items were found in the active Hi!Town catalog right now. Try adjusting your keywords or budget.";
  }

  const names = [...new Set([...merchants, ...products].map((pick) => pick.merchant_name))];
  const name = names[0];
  if (names.length === 1) {
    return products.length ? ({
      en: `Here are some items from ${name}'s current catalog.`,
      bm: `Ini beberapa pilihan daripada katalog semasa ${name}.`,
      zh: `这些是 ${name} 当前目录中的部分商品。`,
    })[locale] : ({
      en: `I found ${name}.`, bm: `Saya jumpa ${name}.`, zh: `我找到了 ${name}。`,
    })[locale];
  }
  return ({
    en: "Here are some options I found in the current Hi!Town catalog.",
    bm: "Ini beberapa pilihan yang saya jumpa dalam katalog semasa Hi!Town.",
    zh: "我在 Hi!Town 当前目录中找到了以下选择。",
  })[locale];
}

const conversationCopy = {
  en: {
    menu: "Show menu & prices", fullMenu: "View full menu", parking: "Check parking",
    eventDetails: "View event details", tomorrow: "Show tomorrow's events",
    stale: "That outlet is no longer available in the current Hi!Town catalog.",
    choose: (names: string) => `Which outlet did you mean? I found ${names}.`,
    emptyMenu: (name: string) => `I found ${name}, but its current menu has no available items matching your request.`,
    menuReply: (name: string) => `Here are some items from ${name}'s current menu.`,
    cheaperFound: (price: string) => `I found these available items below ${price}.`,
    cheaperEmpty: (price: string, name?: string) => `I couldn't find any available items below ${price}${name ? " at " + name : ""} that match your request.`,
    cheaperClarify: "What price should I compare against?",
    opening: (name: string, open: boolean) => `${name} is listed as ${open ? "open" : "closed"} right now.`,
    futureOpening: (name: string) => `Please check with ${name} to confirm opening hours for that day.`,
    facility: (name: string, confirmed: boolean) => confirmed
      ? `The published listing for ${name} confirms the facility you asked about.`
      : `I couldn't confirm the facility you asked about from ${name}'s published listing.`,
  },
  bm: {
    menu: "Lihat menu & harga", fullMenu: "Lihat menu penuh", parking: "Semak tempat letak kereta",
    eventDetails: "Lihat butiran acara", tomorrow: "Lihat acara esok",
    stale: "Premis itu tidak lagi tersedia dalam katalog semasa Hi!Town.",
    choose: (names: string) => `Premis yang mana satu? Saya jumpa ${names}.`,
    emptyMenu: (name: string) => `Saya jumpa ${name}, tetapi tiada item menu semasa yang sepadan dengan permintaan anda.`,
    menuReply: (name: string) => `Ini beberapa item daripada menu semasa ${name}.`,
    cheaperFound: (price: string) => `Saya jumpa item yang tersedia ini di bawah ${price}.`,
    cheaperEmpty: (price: string, name?: string) => `Saya tidak jumpa item tersedia di bawah ${price}${name ? " di " + name : ""} yang sepadan.`,
    cheaperClarify: "Berapa harga yang patut saya gunakan sebagai perbandingan?",
    opening: (name: string, open: boolean) => `${name} disenaraikan sebagai ${open ? "buka" : "tutup"} sekarang.`,
    futureOpening: (name: string) => `Sila semak dengan ${name} untuk mengesahkan waktu operasi pada hari tersebut.`,
    facility: (name: string, confirmed: boolean) => confirmed
      ? `Maklumat terbitan ${name} mengesahkan kemudahan yang anda tanya.`
      : `Saya tidak dapat mengesahkan kemudahan tersebut daripada maklumat terbitan ${name}.`,
  },
  zh: {
    menu: "查看菜单和价格", fullMenu: "查看完整菜单", parking: "查看停车信息",
    eventDetails: "查看活动详情", tomorrow: "查看明天的活动",
    stale: "Hi!Town 当前目录中已找不到这家门店。",
    choose: (names: string) => `你指的是哪家门店？我找到了 ${names}。`,
    emptyMenu: (name: string) => `我找到了 ${name}，但当前菜单里没有符合要求的可选商品。`,
    menuReply: (name: string) => `这些是 ${name} 当前菜单上的部分商品。`,
    cheaperFound: (price: string) => `我找到了这些低于 ${price} 的可选商品。`,
    cheaperEmpty: (price: string, name?: string) => `${name ? "我在 " + name + " " : "我"}没有找到低于 ${price} 且符合要求的可选商品。`,
    cheaperClarify: "你想和什么价位比较？",
    opening: (name: string, open: boolean) => `${name} 目前的公示状态为${open ? "营业中" : "休息中"}。`,
    futureOpening: (name: string) => `请向 ${name} 确认当天的营业时间。`,
    facility: (name: string, confirmed: boolean) => confirmed
      ? `${name} 的公示信息确认了你询问的设施。`
      : `我无法从 ${name} 的公示信息核实你询问的设施。`,
  },
};

function outletEvidence(
  card: MerchantOutletCard,
  locale: Locale,
  requirements: ObservedCatalogContext["outletRequirements"],
  nearby: boolean,
): AiOutletEvidence {
  const labels = DICTIONARIES[locale].location;
  const matches = filterMerchantCardsByAccessibilityAndFacilities([card], requirements)[0]?.matchedEvidence ?? [];
  const { items } = summarizeOutletNearbyFacilities(card.outlet);
  const evidence = items.filter(({ facility }) => matches.some(
    (match) => match.kind === "facility" && match.key === facility.type
  )).slice(0, 5).map((item) => describeFacilityFactually(item, locale));

  const assertions = normalizeOutletAccessibility(card.outlet.accessibility);
  for (const key of Object.keys(assertions) as (keyof typeof assertions)[]) {
    if (!matches.some((match) => match.kind === "accessibility" && match.key === key)) continue;
    const source = assertions[key].source;
    const provenance = source === "independently_verified" ? labels.verificationIndependentlyVerified
      : source === "merchant_declared" ? labels.verificationMerchantDeclared : labels.accessibilityUnknown;
    evidence.push(labels.accessibilityLabels[key] + " · " + provenance);
  }
  return {
    ...(nearby ? { outlet_coordinates: getOutletCoordinates(card.outlet) } : {}),
    ...(evidence.length ? { evidence } : {}),
  };
}

const eventCopy: Record<Locale, Record<AiEventsStatus, string>> = {
  en: {
    available: "Published community event",
    no_matches: "No approved community events matched your request.",
    disabled: "Community event discovery is not available yet.",
    unavailable: "Community event information is temporarily unavailable.",
    town_inactive: "Community events are unavailable for this town.",
    invalid_dates: "Choose a valid date or range within the next 60 days, spanning at most 31 days.",
  },
  bm: {
    available: "Acara komuniti yang diterbitkan",
    no_matches: "Tiada acara komuniti yang diluluskan sepadan dengan permintaan anda.",
    disabled: "Carian acara komuniti belum tersedia.",
    unavailable: "Maklumat acara komuniti tidak dapat dicapai buat sementara waktu.",
    town_inactive: "Acara komuniti tidak tersedia untuk bandar ini.",
    invalid_dates: "Pilih tarikh sah dalam 60 hari akan datang, dengan julat maksimum 31 hari.",
  },
  zh: {
    available: "已发布的社区活动",
    no_matches: "未找到符合您要求的已批准社区活动。",
    disabled: "社区活动搜索尚未开放。",
    unavailable: "暂时无法获取社区活动信息。",
    town_inactive: "该城镇暂未开放社区活动。",
    invalid_dates: "请选择未来 60 天内的有效日期，日期范围最多 31 天。",
  },
};

function eventRecommendations(raw: AgentRawOutput, observed: ObservedCatalogContext, locale: Locale) {
  const events: AiEventRecommendation[] = [];
  const seen = new Set<string>();
  if (observed.eventsStatus !== "available") return events;
  for (const pick of raw.events ?? []) {
    const event = observed.eventsById.get(pick.event_id);
    if (!event || seen.has(event.event_id) || event.town_id !== observed.eventsTownId) continue;
    seen.add(event.event_id);
    events.push({
      event_id: event.event_id,
      title: pickLocalized(event.title, locale),
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      venue: event.venue.name,
      organizer_name: event.organizer_name,
      participation_fee_sen: event.participation_fee_sen,
      cover_image_url: event.cover_image_url,
      href: "/events/" + encodeURIComponent(event.event_id),
      reason: eventCopy[locale].available,
    });
    if (events.length >= 4) break;
  }
  return events;
}

/**
 * Strictly grounds an AI discovery response against backend-observed catalog records:
 * - Enforces exact `merchant_id` + `outlet_id` matching (rejects mismatched outlet IDs;
 *   never silently substitutes another outlet).
 * - Rejects inactive, unavailable, suspended, or fabricated entries.
 * - Strips unsupported factual claims (halal cert, free delivery, confirmed quotes, etc.).
 * - Prevents claiming a few cheap items are a complete family meal when item counts or
 *   totals do not support the requested party size.
 */
export function groundDiscoveryResponse(params: {
  raw: AgentRawOutput;
  observed: ObservedCatalogContext;
  provider: AiProviderName;
  model: string;
  requestedTownId: string;
  locale: Locale;
  budgetMaxRm?: number | null;
  intent?: DiscoveryIntent;
  previousContext?: AiConversationContext;
}): AiDiscoverySuccessResponse {
  const { raw, observed, provider, model, requestedTownId, locale, intent } = params;
  const budgetMaxRm = intent?.budgetMaxRm ?? params.budgetMaxRm;
  const requiresOutletEvidence = hasOutletRequirements(observed.outletRequirements);
  const answer = observed.conversationAnswer;
  const copy = conversationCopy[locale];
  const contextual = Boolean(intent?.nearby || intent?.events || requiresOutletEvidence || observed.eventsStatus);
  const townScope = observed.catalogTownId;
  const eligibleOutlet = (card: MerchantOutletCard) =>
    (!townScope || card.outlet.town_id === townScope) &&
    (observed.townsById.get(card.outlet.town_id)?.status ?? "active") === "active" &&
    filterMerchantCardsByAccessibilityAndFacilities([card], observed.outletRequirements).length === 1;
  const maxBudgetSen = budgetMaxRm == null ? null : Math.round(budgetMaxRm * 100);

  const seenMerchants = new Set<string>();
  const groundedMerchants: AiMerchantRecommendation[] = [];
  let droppedInvalidEntities = false;
  let strippedAnyClaim = false;

  for (const pick of raw.merchants) {
    let card = undefined;

    if (pick.outlet_id && pick.outlet_id.trim()) {
      // Exact merchant_id + outlet_id match required; NEVER silently substitute another outlet!
      card = observed.merchantsByOutletKey.get(`${pick.merchant_id}::${pick.outlet_id.trim()}`);
      if (!card) {
        droppedInvalidEntities = true;
        continue;
      }
    } else {
      // When outlet_id is omitted, only resolve when merchant has a single unambiguous active outlet
      const candidates = observed.merchantsByMerchantId.get(pick.merchant_id) ?? [];
      if (candidates.length === 1) {
        card = candidates[0];
      } else {
        droppedInvalidEntities = true;
        continue;
      }
    }

    if (!eligibleOutlet(card) ||
        (!answer && intent && maxBudgetSen !== null && (card.product_count === 0 || card.highlight_price_sen > maxBudgetSen))) {
      droppedInvalidEntities = true;
      continue;
    }

    const dedupeKey = `${card.merchant.id}::${card.outlet.id}`;
    if (seenMerchants.has(dedupeKey)) continue;
    seenMerchants.add(dedupeKey);

    const rawReason = (pick.reason || pickLocalized(card.merchant.tagline, locale)).trim();
    const cleanedReason = stripUnsupportedClaims(rawReason);
    if (cleanedReason.strippedUnsupported) strippedAnyClaim = true;

    groundedMerchants.push({
      merchant_id: card.merchant.id,
      outlet_id: card.outlet.id,
      town_id: card.outlet.town_id,
      merchant_name: card.merchant.merchant_name,
      outlet_name: card.outlet.outlet_name,
      area_label: card.outlet.area_label,
      category_name: card.category ? pickLocalized(card.category.name, locale) : card.merchant.category_id,
      is_open: card.outlet.is_open,
      accepting_inquiries: card.outlet.accepting_inquiries,
      operating_hours_text: card.outlet.operating_hours_text || "",
      fulfillment_modes: card.outlet.fulfillment_modes,
      highlight_price_sen: card.highlight_price_sen,
      product_count: card.product_count,
      cover_image_url: card.merchant.cover_image_url,
      href: `/m/${encodeURIComponent(card.merchant.id)}?outlet=${encodeURIComponent(card.outlet.id)}`,
      reason: intent || contextual ? "" : (cleanedReason.cleaned || pickLocalized(card.merchant.tagline, locale)).slice(0, 180),
      ...outletEvidence(card, locale, observed.outletRequirements, intent?.nearby === true),
    });

    if (groundedMerchants.length >= 4) break;
  }

  const seenProducts = new Set<string>();
  const groundedProducts: AiProductRecommendation[] = [];

  for (const pick of raw.products) {
    const exact = pick.merchant_id && pick.outlet_id
      ? observed.productsByOutletKey.get(pick.merchant_id + "::" + pick.outlet_id + "::" + pick.product_id)
      : undefined;
    const candidates = [...observed.productsByOutletKey.values()].filter((p) =>
      p.id === pick.product_id && (!pick.merchant_id || p.merchant_id === pick.merchant_id) &&
      (!pick.outlet_id || p.outlet_id === pick.outlet_id));
    const prod = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!prod || !prod.is_available) {
      droppedInvalidEntities = true;
      continue;
    }
    // Reject mismatched merchant_id or outlet_id relationships
    if (pick.merchant_id && pick.merchant_id !== prod.merchant_id) {
      droppedInvalidEntities = true;
      continue;
    }
    if (pick.outlet_id && pick.outlet_id !== prod.outlet_id) {
      droppedInvalidEntities = true;
      continue;
    }
    // Verify parent outlet card if present is active
    const parentCard = observed.merchantsByOutletKey.get(`${prod.merchant_id}::${prod.outlet_id}`);
    if (!parentCard || parentCard.outlet.town_id !== prod.town_id || !eligibleOutlet(parentCard)) {
      droppedInvalidEntities = true;
      continue;
    }
    if (maxBudgetSen !== null && prod.price_sen > maxBudgetSen) {
      droppedInvalidEntities = true;
      continue;
    }
    const productKey = prod.merchant_id + "::" + prod.outlet_id + "::" + prod.id;
    if (seenProducts.has(productKey)) continue;
    seenProducts.add(productKey);

    const rawReason = (pick.reason || pickLocalized(prod.description, locale)).trim();
    const cleanedReason = stripUnsupportedClaims(rawReason);
    if (cleanedReason.strippedUnsupported) strippedAnyClaim = true;

    groundedProducts.push({
      product_id: prod.id,
      merchant_id: prod.merchant_id,
      outlet_id: prod.outlet_id,
      town_id: prod.town_id,
      name: pickLocalized(prod.name, locale),
      merchant_name: prod.merchant_name,
      outlet_name: prod.outlet_name,
      price_sen: prod.price_sen,
      image_url: prod.image_url,
      is_open: prod.is_open,
      accepting_inquiries: prod.accepting_inquiries,
      is_available: prod.is_available,
      fulfillment_modes: prod.fulfillment_modes,
      href: `/m/${encodeURIComponent(prod.merchant_id)}?outlet=${encodeURIComponent(prod.outlet_id)}`,
      reason: intent || contextual ? "" : (cleanedReason.cleaned || pickLocalized(prod.description, locale)).slice(0, 180),
      ...outletEvidence(parentCard, locale, observed.outletRequirements, intent?.nearby === true),
    });

    if (groundedProducts.length >= 6) break;
  }

  // Family/group meal truthfulness check & deterministic budget estimate
  let budgetSummary: AiBudgetSummary | null = null;
  const effectiveBudgetRm =
    (typeof budgetMaxRm === "number" && Number.isFinite(budgetMaxRm) && budgetMaxRm > 0
      ? budgetMaxRm
      : raw.budget_summary?.budget_rm ?? null);
  const partySize = raw.budget_summary?.party_size ?? null;
  const estimatedTotalSen = groundedProducts.reduce((sum, p) => sum + p.price_sen, 0);
  const insufficientGroupMeal =
    typeof partySize === "number" &&
    partySize >= 2 &&
    (groundedProducts.length < partySize ||
      (effectiveBudgetRm !== null && estimatedTotalSen > Math.round(effectiveBudgetRm * 100)));

  if (effectiveBudgetRm !== null && groundedProducts.length > 0) {
    const disclaimer = getEstimateDisclaimer(locale);
    let note: string;
    if (insufficientGroupMeal) {
      if (locale === "bm") {
        note = `${groundedProducts.length} item disahkan berjumlah ${formatMYR(estimatedTotalSen)} — bukan hidangan lengkap untuk ${partySize} orang tanpa melaraskan kuantiti. ${disclaimer}`;
      } else if (locale === "zh") {
        note = `以上 ${groundedProducts.length} 项已核实商品合计约 ${formatMYR(estimatedTotalSen)}，尚未构成适合 ${partySize} 人的完整正餐（需按实际人数调整份量）。${disclaimer}`;
      } else {
        note = `These ${groundedProducts.length} verified item(s) total ${formatMYR(estimatedTotalSen)} and do not by themselves cover a complete meal for ${partySize} people without adjusting quantities. ${disclaimer}`;
      }
    } else {
      const cleanedNote = stripUnsupportedClaims(raw.budget_summary?.note?.trim() || "");
      if (cleanedNote.strippedUnsupported) strippedAnyClaim = true;
      note = !intent && !contextual && cleanedNote.cleaned ? `${cleanedNote.cleaned} ${disclaimer}` : disclaimer;
    }

    budgetSummary = {
      budget_rm: Number(effectiveBudgetRm.toFixed(2)),
      estimated_total_sen: estimatedTotalSen,
      party_size: partySize,
      note,
      is_estimate: true,
    };
  }

  const resolvedTownId = observed.lastResolvedTownId || requestedTownId;
  const resolvedTownStatus: TownStatus =
    observed.lastResolvedTownStatus ||
    observed.townsById.get(resolvedTownId)?.status ||
    "active";

  // Sanitize reply & fall back to deterministic factual summary if model hallucinated everything
  const cleanedReply = stripUnsupportedClaims(raw.reply, {
    stripOverclaimedGroupMeal: insufficientGroupMeal,
  });
  if (cleanedReply.strippedUnsupported) strippedAnyClaim = true;

  const modelPickedItemsButAllDropped =
    (raw.merchants.length > 0 || raw.products.length > 0) &&
    groundedMerchants.length === 0 &&
    groundedProducts.length === 0;

  let finalReply =
    modelPickedItemsButAllDropped || cleanedReply.cleaned.length < 10
      ? buildDeterministicSummaryReply({
          locale,
          merchants: groundedMerchants,
          products: groundedProducts,
          townStatus: resolvedTownStatus,
        })
      : cleanedReply.cleaned;

  const events = eventRecommendations(raw, observed, locale);
  if (events.length) {
    finalReply = ({
      en: "Here are the approved community events I found.",
      bm: "Berikut ialah acara komuniti yang diluluskan dan sepadan.",
      zh: "以下是符合条件的已批准社区活动。",
    })[locale];
  } else if (intent?.events || observed.eventsStatus) {
    const status = observed.eventsStatus ?? "unavailable";
    finalReply = eventCopy[locale][status === "available" ? "no_matches" : status];
  } else if (intent || contextual) {
    finalReply = buildDeterministicSummaryReply({
      locale, merchants: groundedMerchants, products: groundedProducts, townStatus: resolvedTownStatus,
    });
    if (!groundedMerchants.length && !groundedProducts.length) {
      if (observed.catalogErrors.length) {
        finalReply = getCatalogUnavailableNote(locale);
      } else if (requiresOutletEvidence && resolvedTownStatus === "active") {
        finalReply = ({
          en: "I could not confirm a listed outlet that meets your accessibility or facility requirements.",
          bm: "Saya tidak dapat mengesahkan premis yang memenuhi keperluan kebolehcapaian atau kemudahan anda.",
          zh: "未能核实符合您无障碍或设施要求的商家。",
        })[locale];
      } else if (resolvedTownStatus !== "active") {
        const name = pickLocalized(observed.townsById.get(resolvedTownId)?.name, locale);
        if (name) finalReply = name + " · " + finalReply;
      }
    } else if (groundedMerchants.length === 1 && !groundedProducts.length && !answer) {
      const town = pickLocalized(observed.townsById.get(resolvedTownId)?.name, locale);
      const name = groundedMerchants[0].merchant_name;
      if (town) finalReply = ({
        en: `I found ${name} in ${town}.`,
        bm: `Saya jumpa ${name} di ${town}.`,
        zh: `我在 ${town} 找到了 ${name}。`,
      })[locale];
    }
  }
  if (!events.length && !observed.eventsStatus && !observed.catalogErrors.length && answer) {
    const outlet = groundedMerchants[0];
    if (answer.kind === "stale") finalReply = copy.stale;
    if (answer.kind === "ambiguous" && outlet) {
      const names = groundedMerchants.map((merchant) =>
        merchant.merchant_name === merchant.outlet_name
          ? merchant.merchant_name : merchant.merchant_name + " · " + merchant.outlet_name);
      finalReply = copy.choose(names.join(locale === "zh" ? "、" : ", "));
    }
    if (outlet && (answer.kind === "menu" || answer.kind === "products")) {
      finalReply = !groundedProducts.length ? copy.emptyMenu(outlet.merchant_name)
        : answer.kind === "menu" ? copy.menuReply(outlet.merchant_name) : finalReply;
    }
    if (outlet && answer.kind === "opening") {
      finalReply = answer.futureOpening ? copy.futureOpening(outlet.merchant_name)
        : copy.opening(outlet.merchant_name, outlet.is_open);
    }
    if (outlet && answer.kind === "facilities") {
      finalReply = copy.facility(outlet.merchant_name, answer.facilityConfirmed === true);
    }
    if (answer.kind === "cheaper" && resolvedTownStatus === "active" &&
        (outlet || observed.toolsUsed.includes("search_products"))) {
      const price = observed.cheaperComparison?.priceSen;
      finalReply = price === undefined ? copy.cheaperClarify : groundedProducts.length
        ? copy.cheaperFound(formatMYR(price)) : copy.cheaperEmpty(formatMYR(price), outlet?.merchant_name);
    }
  }

  const dataNotes: string[] = [];
  for (const rawNote of intent || contextual ? [] : raw.data_notes) {
    const cleaned = stripUnsupportedClaims(rawNote);
    if (cleaned.strippedUnsupported) strippedAnyClaim = true;
    if (cleaned.cleaned) dataNotes.push(cleaned.cleaned);
  }
  if (strippedAnyClaim && !intent && !contextual) {
    dataNotes.push(getVerificationNote(locale));
  }
  if (observed.catalogErrors.length && finalReply !== getCatalogUnavailableNote(locale)) {
    dataNotes.push(getCatalogUnavailableNote(locale));
  }
  if (droppedInvalidEntities && modelPickedItemsButAllDropped) {
    dataNotes.push(
      locale === "bm"
        ? "Hanya penyenaraian katalog aktif yang disahkan dipaparkan."
        : locale === "zh"
        ? "系统已过滤未在当前活跃目录中核实的项目。"
        : "Unverified or unavailable catalog references were omitted."
    );
  }

  const outletPicks = [...new Map([...groundedMerchants, ...groundedProducts].map((pick) =>
    [pick.merchant_id + "::" + pick.outlet_id, pick])).values()];
  const actions: AiFollowUpSuggestion[] = [];
  for (const pick of outletPicks.slice(0, 3)) {
    const outlet = { merchant_id: pick.merchant_id, outlet_id: pick.outlet_id };
    const card = observed.merchantsByOutletKey.get(outlet.merchant_id + "::" + outlet.outlet_id);
    const name = outletPicks.length > 1 ? " · " + pick.merchant_name +
      (outletPicks.some((other) => other !== pick && other.merchant_id === pick.merchant_id) ? " · " + pick.outlet_name : "") : "";
    if (answer?.kind !== "menu" && (card?.product_count ?? 0) > 0) {
      actions.push({ label: copy.menu + name, action: { type: "view_merchant_catalog", town_id: pick.town_id, outlet } });
    }
    if (answer?.kind !== "facilities" && outletPicks.length === 1) {
      actions.push({ label: copy.parking, action: { type: "check_outlet_facilities", town_id: pick.town_id, outlet } });
    }
  }
  for (const event of events.slice(0, 3)) {
    if (observed.eventsTownId) actions.push({
      label: copy.eventDetails + (events.length > 1 ? " · " + event.title : ""),
      action: { type: "view_event_details", town_id: observed.eventsTownId, event_id: event.event_id },
    });
  }
  if (events.length && observed.eventsTownId) actions.push({
    label: copy.tomorrow, action: { type: "refine_event_date", town_id: observed.eventsTownId, timeframe: "tomorrow" },
  });
  const scope = observed.eventsTownId || resolvedTownId;
  const topic = intent?.events || observed.eventsStatus ? "events" : "catalog";
  const previous = params.previousContext;
  const prior = previous?.town_id === scope && previous.topic === topic &&
    answer?.kind !== "stale" && answer?.kind !== "ambiguous" ? previous : undefined;
  const outletRefs = outletPicks.map(({ merchant_id, outlet_id }) => ({ merchant_id, outlet_id }));
  // Informational and empty turns can carry prior IDs as hints. Only this request's observations become cards.
  const retained = (prior?.outlets ?? []).filter((ref) => !outletRefs.length ||
    outletRefs.some((outlet) => outlet.merchant_id === ref.merchant_id && outlet.outlet_id === ref.outlet_id));
  const productRefs = groundedProducts.length
    ? groundedProducts.map(({ merchant_id, outlet_id, product_id }) => ({ merchant_id, outlet_id, product_id }))
    : retained.filter((ref) => ref.product_id);
  const contextOutlets = outletRefs.length ? [...productRefs, ...outletRefs.filter((outlet) =>
    !productRefs.some((ref) => ref.merchant_id === outlet.merchant_id && ref.outlet_id === outlet.outlet_id))]
    : retained;
  const focused = Boolean(groundedMerchants.length === 1 && answer &&
    ["menu", "products", "opening", "facilities", "cheaper"].includes(answer.kind));
  const preserveFocus = !outletRefs.length && Boolean(prior?.focused_outlet && retained.length);
  const lastProductQuery = groundedProducts.length || !prior
    ? observed.productQuery : conversationProductQuery(prior);
  const searchQuery = observed.searchQuery ?? prior?.query;
  const contextEvents = events.length ? events.map((event) => event.event_id)
    : observed.eventsStatus !== "disabled" && observed.eventsStatus !== "town_inactive" ? prior?.event_ids ?? [] : [];
  const conversationContext: AiConversationContext | undefined =
    !intent || (observed.catalogErrors.length && !prior) || (topic === "events" && !contextEvents.length) ? undefined : {
      town_id: scope,
      selected_town_id: requestedTownId,
      topic,
      outlets: contextOutlets.slice(0, MAX_CONVERSATION_OUTLETS),
      event_ids: contextEvents,
      query: searchQuery ? redactCoordinateText(searchQuery).slice(0, 120) : undefined,
      ...(topic === "catalog" ? { product_query: lastProductQuery ? redactCoordinateText(lastProductQuery).slice(0, 120) : null } : {}),
      focused_outlet: focused || preserveFocus || undefined,
      budget_max_rm: budgetMaxRm ?? undefined,
      accessibility: observed.outletRequirements.requiredAccessibilityKeys,
      facilities: observed.outletRequirements.requiredFacilityTypes,
      facility_groups: observed.outletRequirements.anyFacilityGroups,
      accessible_parking: observed.outletRequirements.requireAccessibleParking,
    };
  const fullMenu = answer?.kind === "menu" && groundedProducts.length && groundedMerchants[0]
    ? { href: groundedMerchants[0].href, label: copy.fullMenu } : undefined;
  const legacySuggestions = contextual ? [] : raw.follow_up_suggestions.filter((question) =>
    !/^(?:would you like|do you want|shall I|can I|adakah anda mahu|mahu saya)|你想(?:要|看)|要我/u.test(question.toLowerCase()) &&
    (!intent || /^[^.!?]+[?？]$/u.test(question))).slice(0, 3);

  return {
    ok: true,
    provider,
    model,
    reply: finalReply,
    town_id: scope,
    town_status: resolvedTownStatus,
    merchants: groundedMerchants,
    products: groundedProducts,
    ...(events.length ? { events } : {}),
    ...(intent?.nearby ? { nearby: true } : {}),
    budget_summary: budgetSummary,
    follow_up_suggestions: legacySuggestions.length ? legacySuggestions : actions.map((suggestion) => suggestion.label).slice(0, 3),
    follow_up_actions: actions.slice(0, 4),
    ...(conversationContext ? { conversation_context: conversationContext } : {}),
    ...(fullMenu ? { full_menu: fullMenu } : {}),
    data_notes: Array.from(new Set(dataNotes)).slice(0, 4),
    grounded: true,
    tools_used: Array.from(new Set(observed.toolsUsed)),
  };
}
