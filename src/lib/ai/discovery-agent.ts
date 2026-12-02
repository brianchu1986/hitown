// ============================================================================
// Hi!Town HT-AI01B Hardened Primary Local Discovery Agent (`HiTownDiscoveryAgent`)
// Enforces bounded turns (<=4), tool calls (<=6), output tokens (<=1000),
// per-request total token budget, 30s deadline, metered token accounting,
// and strict catalog/claim grounding.
// ============================================================================

import { Agent, Runner } from "@openai/agents";
import type { Model, ModelRequest, ModelResponse } from "@openai/agents";
import {
  groundDiscoveryResponse,
  parseAgentStructuredOutput,
} from "@/lib/ai/grounding";
import {
  createAiModel,
  resolveAiProviderConfig,
} from "@/lib/ai/provider";
import {
  createDiscoveryTools,
  createObservedCatalogContext,
  type AiCatalogRepository,
} from "@/lib/ai/tools";
import {
  estimateAiCostUsd,
  resolveAiUsageLimits,
  type AiTerminalUsageStatus,
  type AiUsageEnvLike,
  type AiUsageLimitsConfig,
} from "@/lib/ai/usage-controls";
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

export interface AiExecutionUsageMetrics {
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  toolCallsCount: number;
  latencyMs: number;
}

export class AiAgentExecutionError extends Error {
  readonly terminalStatus: AiTerminalUsageStatus;
  readonly usage: AiExecutionUsageMetrics;
  readonly causeError: unknown;

  constructor(
    message: string,
    terminalStatus: AiTerminalUsageStatus,
    usage: AiExecutionUsageMetrics,
    causeError: unknown
  ) {
    super(message);
    this.name = "AiAgentExecutionError";
    this.terminalStatus = terminalStatus;
    this.usage = usage;
    this.causeError = causeError;
  }
}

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
    "2. NEVER invent, guess, or recall merchants, outlets, dishes, prices, opening hours, halal/dietary certifications, free delivery, or stock availability. Only reference exact merchant_id, outlet_id, and product_id pairs returned by your tools in this run.",
    "3. If a town is 'coming_soon', 'suspended', has zero matching items, or live catalog sync is unavailable, state that clearly and honestly — never pretend listings exist.",
    "4. Clearly distinguish estimated meal budgets from confirmed merchant quotations (delivery fees and add-ons are confirmed by merchants via inquiry). Never claim 1–2 cheap items are a complete family meal unless quantities and totals truly cover the whole group.",
    "5. Match the user's language naturally: reply in English, Bahasa Melayu, Simplified Chinese, or friendly Malaysian phrasing matching the user's prompt. Default UI locale hint: " +
      LOCALE_LABELS[params.locale] +
      ".",
    `6. Current selected town ID: "${params.activeTownId}". If the user explicitly names another Malaysian town (e.g. Yong Peng / 永平, Muar, Batu Pahat), check that town via get_town_information / search_merchants / search_products.`,
    "7. Keep tool calls focused and efficient (typically 1-3 tool calls; never exceed your tool budget).",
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
    '  "merchants": [{ "merchant_id": "<verified id>", "outlet_id": "<verified outlet_id>", "reason": "<short factual reason>" }],',
    '  "products": [{ "product_id": "<verified id>", "merchant_id": "<verified merchant_id>", "outlet_id": "<verified outlet_id>", "reason": "<short factual reason>" }],',
    '  "budget_summary": { "budget_rm": 50, "party_size": 4, "note": "Short factual explanation" } | null,',
    '  "follow_up_suggestions": ["Short next question 1", "Short next question 2"],',
    '  "data_notes": ["Optional honest note when hours/items/town data is limited"]',
    "}",
    "Rules for JSON fields: ALWAYS include exact verified merchant_id + outlet_id + product_id from tool outputs; return empty arrays [] when there are no verified matches; keep follow_up_suggestions in the user's language (max 3)."
  );

  return lines.join("\n");
}

function buildConversationPrompt(request: AiDiscoveryRequest, maxChars: number): string {
  const history = (request.history ?? []).slice(-6);
  const parts: string[] = [];

  if (history.length > 0) {
    parts.push("Recent conversation context:");
    for (const turn of history) {
      const label = turn.role === "user" ? "Customer" : "Hi!Town AI";
      parts.push(`${label}: ${turn.content.trim().slice(0, 320)}`);
    }
    parts.push("");
  }

  const budgetNote =
    typeof request.budgetMaxRm === "number" && request.budgetMaxRm > 0
      ? ` [Budget filter: <= RM${request.budgetMaxRm.toFixed(2)}]`
      : "";

  parts.push(`Current customer request${budgetNote}: ${request.prompt.trim().slice(0, 500)}`);
  const joined = parts.join("\n");
  if (joined.length <= maxChars) return joined;
  // Preserve the current customer request at the end if history exceeded context budget
  return joined.slice(joined.length - maxChars);
}

function estimateModelRequestInputTokens(req: ModelRequest): number {
  try {
    const serialized = JSON.stringify({
      systemInstructions: req.systemInstructions ?? "",
      input: req.input ?? "",
    });
    return Math.max(128, Math.ceil(serialized.length / 4));
  } catch {
    return 512;
  }
}

/**
 * Wraps an `@openai/agents` Model to meter exact input/output tokens across all turns
 * (even when a run later errors, times out, or aborts), track conservative input token
 * estimates for in-flight turns interrupted by timeout/abort, and enforce a hard
 * per-request total token budget.
 */
function createMeteredModel(
  inner: Model,
  maxRequestTotalTokens: number
): {
  model: Model;
  getTokens: (options?: { includeUnmeteredInFlight?: boolean }) => {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
} {
  let inputTokens = 0;
  let outputTokens = 0;
  let inFlightEstimatedInputTokens = 0;

  const metered: Model = {
    async getResponse(req: ModelRequest): Promise<ModelResponse> {
      if (inputTokens + outputTokens >= maxRequestTotalTokens) {
        throw new Error("REQUEST_TOKEN_BUDGET_EXCEEDED");
      }
      const estimatedTurnInput = estimateModelRequestInputTokens(req);
      inFlightEstimatedInputTokens = estimatedTurnInput;
      try {
        const res = await inner.getResponse(req);
        const usage = res.usage as
          | { inputTokens?: number; outputTokens?: number; totalTokens?: number }
          | undefined;
        if (usage) {
          const turnIn = Math.max(0, Math.floor(usage.inputTokens ?? 0));
          const turnOut = Math.max(0, Math.floor(usage.outputTokens ?? 0));
          inputTokens += turnIn;
          outputTokens += turnOut;
        }
        inFlightEstimatedInputTokens = 0;
        return res;
      } catch (err) {
        // Capture provider usage if attached directly to an SDK error
        const errUsage =
          err && typeof err === "object" && "usage" in err
            ? ((err as { usage?: { inputTokens?: number; outputTokens?: number } }).usage ?? null)
            : null;
        if (errUsage) {
          inputTokens += Math.max(0, Math.floor(errUsage.inputTokens ?? 0));
          outputTokens += Math.max(0, Math.floor(errUsage.outputTokens ?? 0));
          inFlightEstimatedInputTokens = 0;
        }
        throw err;
      }
    },
    getStreamedResponse(req: ModelRequest) {
      return inner.getStreamedResponse(req);
    },
  };

  return {
    model: metered,
    getTokens: (options) => {
      const extraIn =
        options?.includeUnmeteredInFlight && inFlightEstimatedInputTokens > 0
          ? Math.min(
              Math.max(0, maxRequestTotalTokens - (inputTokens + outputTokens)),
              inFlightEstimatedInputTokens
            )
          : 0;
      const totalIn = inputTokens + extraIn;
      return {
        inputTokens: totalIn,
        outputTokens,
        totalTokens: totalIn + outputTokens,
      };
    },
  };
}

export interface RunDiscoveryAgentOptions {
  env?: AiUsageEnvLike;
  limits?: AiUsageLimitsConfig;
  repository?: AiCatalogRepository;
  signal?: AbortSignal;
  /** Optional injectable model override for deterministic unit/integration tests. */
  modelOverride?: {
    provider: AiProviderName;
    modelName: string;
    model: Model;
    maxTurns?: number;
    maxOutputTokens?: number;
  };
}

export interface RunDiscoveryAgentResult {
  response: AiDiscoverySuccessResponse;
  usage: AiExecutionUsageMetrics;
}

export async function runHiTownDiscoveryAgentWithUsage(
  request: AiDiscoveryRequest,
  options?: RunDiscoveryAgentOptions
): Promise<RunDiscoveryAgentResult> {
  const startedAtMs = Date.now();
  const activeTownId = normalizeTownId(request.townId || "batu_pahat");
  const limits = options?.limits ?? resolveAiUsageLimits(options?.env);

  const resolvedModel = options?.modelOverride
    ? {
        provider: options.modelOverride.provider,
        modelName: options.modelOverride.modelName,
        model: options.modelOverride.model,
        maxTurns: Math.min(options.modelOverride.maxTurns ?? limits.maxTurns, limits.maxTurns),
        maxOutputTokens: Math.min(
          options.modelOverride.maxOutputTokens ?? limits.maxOutputTokens,
          limits.maxOutputTokens
        ),
      }
    : createAiModel(resolveAiProviderConfig(options?.env));

  const metered = createMeteredModel(resolvedModel.model, limits.maxRequestTotalTokens);
  const observed = createObservedCatalogContext();
  const tools = createDiscoveryTools({
    defaultTownId: activeTownId,
    repository: options?.repository,
    observed,
    maxToolCalls: limits.maxToolCalls,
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
    model: metered.model,
    modelSettings: {
      maxTokens: resolvedModel.maxOutputTokens,
    },
    tools: [...tools],
  });

  const runner = new Runner({
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });

  // Enforce strict overall request deadline (<= 30s) combined with caller AbortSignal
  const deadlineController = new AbortController();
  let timedOut = false;
  const deadlineTimer = setTimeout(() => {
    timedOut = true;
    deadlineController.abort();
  }, limits.requestDeadlineMs);

  const onCallerAbort = () => {
    deadlineController.abort();
  };
  if (options?.signal) {
    if (options.signal.aborted) {
      deadlineController.abort();
    } else {
      options.signal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const snapshotUsage = (includeUnmeteredInFlight = false): AiExecutionUsageMetrics => {
    const tokens = metered.getTokens({ includeUnmeteredInFlight });
    return {
      provider: resolvedModel.provider,
      model: resolvedModel.modelName,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      totalTokens: tokens.totalTokens,
      estimatedCostUsd: estimateAiCostUsd({
        provider: resolvedModel.provider,
        model: resolvedModel.modelName,
        inputTokens: tokens.inputTokens,
        outputTokens: tokens.outputTokens,
      }),
      toolCallsCount: observed.toolCallCount,
      latencyMs: Math.max(0, Date.now() - startedAtMs),
    };
  };

  try {
    const runResult = await runner.run(
      agent,
      buildConversationPrompt(request, limits.maxInputContextChars),
      {
        maxTurns: resolvedModel.maxTurns,
        signal: deadlineController.signal,
      }
    );

    const rawOutputText =
      typeof runResult.finalOutput === "string"
        ? runResult.finalOutput
        : runResult.finalOutput !== undefined && runResult.finalOutput !== null
        ? JSON.stringify(runResult.finalOutput)
        : "";

    const parsed = parseAgentStructuredOutput(rawOutputText);
    const response = groundDiscoveryResponse({
      raw: parsed,
      observed,
      provider: resolvedModel.provider,
      model: resolvedModel.modelName,
      requestedTownId: activeTownId,
      locale: request.locale,
      budgetMaxRm: request.budgetMaxRm,
    });

    return {
      response,
      usage: snapshotUsage(),
    };
  } catch (err) {
    const isCallerAborted = Boolean(options?.signal?.aborted) && !timedOut;
    const isTimeout =
      timedOut ||
      (err instanceof Error &&
        (err.name === "ModelTimeoutError" || err.name === "APIConnectionTimeoutError"));

    const terminalStatus: AiTerminalUsageStatus = isTimeout
      ? "timeout"
      : isCallerAborted || (err instanceof Error && err.name === "AbortError")
      ? "aborted"
      : "failed";

    // On timeout or abort while a provider turn was already in flight, account for
    // conservative estimated input tokens so interrupted upstream calls are never $0.
    const usage = snapshotUsage(terminalStatus === "timeout" || terminalStatus === "aborted");

    throw new AiAgentExecutionError(
      err instanceof Error ? err.message : "AI discovery run failed",
      terminalStatus,
      usage,
      err
    );
  } finally {
    clearTimeout(deadlineTimer);
    if (options?.signal) {
      options.signal.removeEventListener("abort", onCallerAbort);
    }
  }
}

export async function runHiTownDiscoveryAgent(
  request: AiDiscoveryRequest,
  options?: RunDiscoveryAgentOptions
): Promise<AiDiscoverySuccessResponse> {
  const { response } = await runHiTownDiscoveryAgentWithUsage(request, options);
  return response;
}
