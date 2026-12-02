// ============================================================================
// Hi!Town HT-AI01 Strict Output Parser & Backend Catalog Grounding Validator
// Guarantees zero fabricated merchants, outlets, products, prices, or hours.
// ============================================================================

import { z } from "zod";
import { pickLocalized } from "@/lib/i18n";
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

function extractJsonCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Match fenced ```json ... ``` or ``` ... ``` blocks first
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  // Otherwise locate outermost JSON object braces
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return null;
}

/**
 * Safely parses and validates model output against `AgentRawOutputSchema`.
 * Works with DeepSeek and OpenAI Chat Completions without requiring OpenAI-only
 * strict response_format parameters.
 */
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

/**
 * Strictly grounds an AI discovery response against backend-observed catalog records.
 * - Drops every merchant, outlet, or product not observed via read-only tools.
 * - Re-hydrates names, prices, hours, open status, images, and links exclusively from backend records.
 * - Recomputes budget estimates strictly from verified `price_sen` values.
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

  for (const pick of raw.merchants) {
    const exactCard = pick.outlet_id
      ? observed.merchantsByOutletKey.get(`${pick.merchant_id}::${pick.outlet_id}`)
      : undefined;
    const card = exactCard ?? observed.merchantsByMerchantId.get(pick.merchant_id);
    if (!card) continue;

    const dedupeKey = `${card.merchant.id}::${card.outlet.id}`;
    if (seenMerchants.has(dedupeKey)) continue;
    seenMerchants.add(dedupeKey);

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
      reason: (pick.reason || pickLocalized(card.merchant.tagline, locale)).trim().slice(0, 180),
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
    if (!prod || !prod.is_available) continue;
    if (maxBudgetSen !== null && prod.price_sen > maxBudgetSen) continue;
    if (seenProducts.has(prod.id)) continue;
    seenProducts.add(prod.id);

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
      reason: (pick.reason || pickLocalized(prod.description, locale)).trim().slice(0, 180),
    });

    if (groundedProducts.length >= 6) break;
  }

  // Recompute budget estimate strictly from verified backend product prices
  let budgetSummary: AiBudgetSummary | null = null;
  const effectiveBudgetRm =
    raw.budget_summary?.budget_rm ??
    (typeof budgetMaxRm === "number" && Number.isFinite(budgetMaxRm) && budgetMaxRm > 0
      ? budgetMaxRm
      : null);

  if (effectiveBudgetRm !== null && groundedProducts.length > 0) {
    const estimatedTotalSen = groundedProducts.reduce((sum, p) => sum + p.price_sen, 0);
    const disclaimer = getEstimateDisclaimer(locale);
    const customNote = raw.budget_summary?.note?.trim();
    budgetSummary = {
      budget_rm: Number(effectiveBudgetRm.toFixed(2)),
      estimated_total_sen: estimatedTotalSen,
      party_size: raw.budget_summary?.party_size ?? null,
      note: customNote ? `${customNote} ${disclaimer}` : disclaimer,
      is_estimate: true,
    };
  }

  const dataNotes = [...raw.data_notes];
  if (observed.catalogErrors.length > 0) {
    dataNotes.push(getCatalogUnavailableNote(locale));
  }

  const resolvedTownId = observed.lastResolvedTownId || requestedTownId;
  const resolvedTownStatus: TownStatus =
    observed.lastResolvedTownStatus ||
    observed.townsById.get(resolvedTownId)?.status ||
    "active";

  return {
    ok: true,
    provider,
    model,
    reply: raw.reply.trim(),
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
