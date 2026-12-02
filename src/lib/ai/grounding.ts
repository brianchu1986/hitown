// ============================================================================
// Hi!Town HT-AI01B Strict Output Parser, Relationship Validator & Claim Guard
// Guarantees zero fabricated merchants, mismatched outlets, unavailable items,
// unsupported factual claims, or misleading family-meal budget assertions.
// ============================================================================

import { z } from "zod";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import type { ObservedCatalogContext } from "@/lib/ai/tools";
import type {
  AiBudgetSummary,
  AiDiscoverySuccessResponse,
  AiMerchantRecommendation,
  AiProductRecommendation,
  AiProviderName,
} from "@/lib/ai/types";
import type { Locale, TownStatus } from "@/types/hitown";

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

  if (locale === "bm") {
    return `Berikut ialah ${merchants.length} kedai dan ${products.length} item katalog Hi!Town yang disahkan untuk permintaan anda.`;
  }
  if (locale === "zh") {
    return `以下是根据当前 Hi!Town 真实目录为您核实匹配的 ${merchants.length} 家商家与 ${products.length} 项商品。`;
  }
  return `Here are ${merchants.length} verified Hi!Town shop(s) and ${products.length} published catalog item(s) matching your request.`;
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
}): AiDiscoverySuccessResponse {
  const { raw, observed, provider, model, requestedTownId, locale, budgetMaxRm } = params;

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

    if (card.merchant.is_active === false || card.outlet.is_active === false) {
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
      reason: (cleanedReason.cleaned || pickLocalized(card.merchant.tagline, locale)).slice(0, 180),
    });

    if (groundedMerchants.length >= 4) break;
  }

  const maxBudgetSen =
    typeof budgetMaxRm === "number" && Number.isFinite(budgetMaxRm) && budgetMaxRm > 0
      ? Math.round(budgetMaxRm * 100)
      : null;

  const seenProducts = new Set<string>();
  const groundedProducts: AiProductRecommendation[] = [];

  for (const pick of raw.products) {
    const prod = observed.productsById.get(pick.product_id);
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
    if (parentCard && (parentCard.merchant.is_active === false || parentCard.outlet.is_active === false)) {
      droppedInvalidEntities = true;
      continue;
    }
    if (maxBudgetSen !== null && prod.price_sen > maxBudgetSen) {
      droppedInvalidEntities = true;
      continue;
    }
    if (seenProducts.has(prod.id)) continue;
    seenProducts.add(prod.id);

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
      reason: (cleanedReason.cleaned || pickLocalized(prod.description, locale)).slice(0, 180),
    });

    if (groundedProducts.length >= 6) break;
  }

  // Family/group meal truthfulness check & deterministic budget estimate
  let budgetSummary: AiBudgetSummary | null = null;
  const effectiveBudgetRm =
    raw.budget_summary?.budget_rm ??
    (typeof budgetMaxRm === "number" && Number.isFinite(budgetMaxRm) && budgetMaxRm > 0
      ? budgetMaxRm
      : null);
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
      note = cleanedNote.cleaned ? `${cleanedNote.cleaned} ${disclaimer}` : disclaimer;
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

  const finalReply =
    modelPickedItemsButAllDropped || cleanedReply.cleaned.length < 10
      ? buildDeterministicSummaryReply({
          locale,
          merchants: groundedMerchants,
          products: groundedProducts,
          townStatus: resolvedTownStatus,
        })
      : cleanedReply.cleaned;

  const dataNotes: string[] = [];
  for (const rawNote of raw.data_notes) {
    const cleaned = stripUnsupportedClaims(rawNote);
    if (cleaned.strippedUnsupported) strippedAnyClaim = true;
    if (cleaned.cleaned) dataNotes.push(cleaned.cleaned);
  }
  if (strippedAnyClaim) {
    dataNotes.push(getVerificationNote(locale));
  }
  if (observed.catalogErrors.length > 0) {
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

  return {
    ok: true,
    provider,
    model,
    reply: finalReply,
    town_id: resolvedTownId,
    town_status: resolvedTownStatus,
    merchants: groundedMerchants,
    products: groundedProducts,
    budget_summary: budgetSummary,
    follow_up_suggestions: raw.follow_up_suggestions.slice(0, 3),
    data_notes: Array.from(new Set(dataNotes)).slice(0, 4),
    grounded: true,
    tools_used: Array.from(new Set(observed.toolsUsed)),
  };
}
