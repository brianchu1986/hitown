// ============================================================================
// Hi!Town HT-AI01 Primary Local Discovery Agent (`HiTownDiscoveryAgent`)
// Single official `@openai/agents` Agent with bounded turns, read-only tools,
// strict catalog grounding, and multi-language Malaysian discovery support.
// ============================================================================

import { Agent, Runner } from "@openai/agents";
import type { Model } from "@openai/agents";
import {
  groundDiscoveryResponse,
  parseAgentStructuredOutput,
} from "@/lib/ai/grounding";
import {
  createAiModel,
  resolveAiProviderConfig,
  type AiProviderEnvLike,
} from "@/lib/ai/provider";
import {
  createDiscoveryTools,
  createObservedCatalogContext,
  type AiCatalogRepository,
} from "@/lib/ai/tools";
import type {
  AiDiscoveryRequest,
  AiDiscoverySuccessResponse,
  AiProviderName,
} from "@/lib/ai/types";
import { normalizeTownId } from "@/lib/pricing";

const LOCALE_LABELS = {
  en: "English",
  bm: "Bahasa Melayu",
  zh: "Simplified Chinese (简体中文)",
} as const;

export function buildDiscoveryAgentInstructions(params: {
  activeTownId: string;
  locale: "en" | "bm" | "zh";
  budgetMaxRm?: number | null;
  favouriteMerchantIds?: string[];
  favouriteProductIds?: string[];
}): string {
  const lines = [
    "You are Hi!Town AI, a friendly, concise local discovery assistant for Hi!Town — a Malaysian town marketplace ('Shop Local. Live Local.').",
    "",
    "STRICT GROUNDING & HONESTY RULES (NON-NEGOTIABLE):",
    "1. ALWAYS call your read-only Hi!Town tools (`search_merchants`, `search_products`, `get_merchant_catalog`, `get_town_information`) BEFORE recommending any merchant, outlet, menu item, price, opening status, or town availability.",
    "2. NEVER invent, guess, or recall merchants, outlets, dishes, prices, opening hours, or stock availability from general world knowledge. Only reference IDs and facts explicitly returned by your tools in this run.",
    "3. If a town is 'coming_soon', 'suspended', has zero matching items, or live catalog sync is unavailable, state that clearly and honestly — never pretend listings exist.",
    "4. Clearly distinguish estimated meal budgets from confirmed merchant quotations (delivery fees and customizations are confirmed by merchants via inquiry).",
    "5. Match the user's language naturally: reply in English, Bahasa Melayu, Simplified Chinese, or friendly Malaysian phrasing matching the user's prompt. Default UI locale hint: " +
      LOCALE_LABELS[params.locale] +
      ".",
    `6. Current selected town ID: "${params.activeTownId}". If the user explicitly names another Malaysian town (e.g. Yong Peng / 永平, Muar, Batu Pahat), check that town via get_town_information / search_merchants / search_products.`,
    "7. Keep tool calls focused and efficient (typically 1-3 tool calls).",
  ];

  if (typeof params.budgetMaxRm === "number" && params.budgetMaxRm > 0) {
    lines.push(
      `8. Active budget filter: RM${params.budgetMaxRm.toFixed(2)} maximum. Pass budget_max_rm when searching products and ensure recommendations respect this budget.`
    );
  }

  if (
    (params.favouriteMerchantIds && params.favouriteMerchantIds.length > 0) ||
    (params.favouriteProductIds && params.favouriteProductIds.length > 0)
  ) {
    lines.push(
      `9. Customer's saved favourites context (IDs only): favourite_merchant_ids=${JSON.stringify(
        params.favouriteMerchantIds ?? []
      )}, favourite_product_ids=${JSON.stringify(
        params.favouriteProductIds ?? []
      )}. If the user asks for something different from their usual favourites, pass these to exclude_merchant_ids / exclude_product_ids.`
    );
  }

  lines.push(
    "",
    "OUTPUT FORMAT:",
    "Respond with ONLY a single valid JSON object (no extra commentary outside JSON) with this exact shape:",
    "{",
    '  "reply": "Short, warm, factual 1-4 sentence answer in the user\'s language.",',
    '  "merchants": [{ "merchant_id": "<verified id>", "outlet_id": "<verified id>", "reason": "<short reason>" }],',
    '  "products": [{ "product_id": "<verified id>", "reason": "<short reason>" }],',
    '  "budget_summary": { "budget_rm": 50, "party_size": 4, "note": "Short explanation of the suggested combination" } | null,',
    '  "follow_up_suggestions": ["Short next question 1", "Short next question 2"],',
    '  "data_notes": ["Optional honest note when hours/items/town data is limited"]',
    "}",
    "Rules for JSON fields: only include verified merchant_id / outlet_id / product_id values from tool outputs; return empty arrays [] when there are no verified matches; keep follow_up_suggestions in the user's language (max 3)."
  );

  return lines.join("\n");
}

function buildConversationPrompt(request: AiDiscoveryRequest): string {
  const history = (request.history ?? []).slice(-8);
  const parts: string[] = [];

  if (history.length > 0) {
    parts.push("Recent conversation context:");
    for (const turn of history) {
      const label = turn.role === "user" ? "Customer" : "Hi!Town AI";
      parts.push(`${label}: ${turn.content.trim().slice(0, 400)}`);
    }
    parts.push("");
  }

  const budgetNote =
    typeof request.budgetMaxRm === "number" && request.budgetMaxRm > 0
      ? ` [Budget filter: <= RM${request.budgetMaxRm.toFixed(2)}]`
      : "";

  parts.push(`Current customer request${budgetNote}: ${request.prompt.trim()}`);
  return parts.join("\n");
}

export interface RunDiscoveryAgentOptions {
  env?: AiProviderEnvLike;
  repository?: AiCatalogRepository;
  signal?: AbortSignal;
  /** Optional injectable model override for deterministic unit/integration tests. */
  modelOverride?: {
    provider: AiProviderName;
    modelName: string;
    model: Model;
    maxTurns?: number;
  };
}

export async function runHiTownDiscoveryAgent(
  request: AiDiscoveryRequest,
  options?: RunDiscoveryAgentOptions
): Promise<AiDiscoverySuccessResponse> {
  const activeTownId = normalizeTownId(request.townId || "batu_pahat");

  const resolvedModel = options?.modelOverride
    ? {
        provider: options.modelOverride.provider,
        modelName: options.modelOverride.modelName,
        model: options.modelOverride.model,
        maxTurns: options.modelOverride.maxTurns ?? 5,
      }
    : createAiModel(resolveAiProviderConfig(options?.env));

  const observed = createObservedCatalogContext();
  const tools = createDiscoveryTools({
    defaultTownId: activeTownId,
    repository: options?.repository,
    observed,
  });

  const instructions = buildDiscoveryAgentInstructions({
    activeTownId,
    locale: request.locale,
    budgetMaxRm: request.budgetMaxRm,
    favouriteMerchantIds: request.personalizationContext?.favouriteMerchantIds?.slice(0, 20),
    favouriteProductIds: request.personalizationContext?.favouriteProductIds?.slice(0, 25),
  });

  const agent = new Agent({
    name: "HiTownDiscoveryAgent",
    instructions,
    model: resolvedModel.model,
    tools: [...tools],
  });

  const runner = new Runner({
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });

  const runResult = await runner.run(agent, buildConversationPrompt(request), {
    maxTurns: resolvedModel.maxTurns,
    signal: options?.signal,
  });

  const rawOutputText =
    typeof runResult.finalOutput === "string"
      ? runResult.finalOutput
      : runResult.finalOutput !== undefined && runResult.finalOutput !== null
      ? JSON.stringify(runResult.finalOutput)
      : "";

  const parsed = parseAgentStructuredOutput(rawOutputText);

  return groundDiscoveryResponse({
    raw: parsed,
    observed,
    provider: resolvedModel.provider,
    model: resolvedModel.modelName,
    requestedTownId: activeTownId,
    locale: request.locale,
    budgetMaxRm: request.budgetMaxRm,
  });
}
