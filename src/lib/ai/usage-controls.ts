// ============================================================================
// Hi!Town HT-AI01B Server-Side AI Feature Gating, Atomic Usage Quotas,
// Spend Estimation, and Privacy-Safe Log Redaction
// ============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AiProviderEnvLike } from "@/lib/ai/provider";
import type { AiProviderName } from "@/lib/ai/types";

export const DEFAULT_USER_DAILY_LIMIT = 10;
export const DEFAULT_GLOBAL_DAILY_LIMIT = 200;
export const DEFAULT_USER_CONCURRENCY_LIMIT = 1;
export const DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT = 500_000;
export const DEFAULT_GLOBAL_DAILY_SPEND_CAP_USD = 2.0;

export const HARD_MAX_AGENT_TURNS = 4;
export const HARD_MAX_TOOL_CALLS = 6;
export const HARD_MAX_OUTPUT_TOKENS = 1_000;
export const HARD_MAX_REQUEST_DEADLINE_MS = 30_000;
export const DEFAULT_MAX_REQUEST_TOTAL_TOKENS = 12_000;
export const DEFAULT_MAX_INPUT_CONTEXT_CHARS = 3_600;

export interface AiUsageLimitsConfig {
  userDailyLimit: number;
  globalDailyLimit: number;
  userConcurrencyLimit: number;
  globalDailyTokenLimit: number;
  globalDailySpendCapUsd: number;
  maxTurns: number;
  maxToolCalls: number;
  maxOutputTokens: number;
  maxRequestTotalTokens: number;
  maxInputContextChars: number;
  requestDeadlineMs: number;
  leaseSeconds: number;
}

export interface AiUsageEnvLike extends AiProviderEnvLike {
  HITOWN_AI_ENABLED?: string;
  AI_TEST_ACCOUNT_EMAILS?: string;
  AI_TEST_ACCOUNT_USER_IDS?: string;
  AI_USER_DAILY_LIMIT?: string;
  AI_GLOBAL_DAILY_LIMIT?: string;
  AI_USER_CONCURRENCY_LIMIT?: string;
  AI_GLOBAL_DAILY_TOKEN_LIMIT?: string;
  AI_GLOBAL_DAILY_SPEND_CAP_USD?: string;
  AI_MAX_TOOL_CALLS?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_MAX_REQUEST_TOTAL_TOKENS?: string;
}

/**
 * Strictly server-side activation switch.
 * Defaults to `false` when unset or any value other than `"true"`.
 * Provisioning an API key alone NEVER enables AI.
 */
export function isAiFeatureEnabled(env: AiUsageEnvLike = process.env): boolean {
  return (env.HITOWN_AI_ENABLED || "").trim().toLowerCase() === "true";
}

function parseCsvSet(raw: string | undefined): Set<string> {
  if (!raw || !raw.trim()) return new Set();
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0)
  );
}

/**
 * Parses strictly server-side controlled-testing allowlists (`AI_TEST_ACCOUNT_EMAILS`
 * and `AI_TEST_ACCOUNT_USER_IDS`). Empty by default; never exposed to clients.
 */
export function parseAiTestAllowlist(env: AiUsageEnvLike = process.env): {
  emails: Set<string>;
  userIds: Set<string>;
} {
  return {
    emails: parseCsvSet(env.AI_TEST_ACCOUNT_EMAILS),
    userIds: parseCsvSet(env.AI_TEST_ACCOUNT_USER_IDS),
  };
}

export function hasConfiguredAiTestAllowlist(env: AiUsageEnvLike = process.env): boolean {
  const { emails, userIds } = parseAiTestAllowlist(env);
  return emails.size > 0 || userIds.size > 0;
}

/**
 * Checks whether an authenticated, verified, non-anonymous Supabase user is explicitly
 * allowlisted for controlled AI verification while `HITOWN_AI_ENABLED="false"`.
 */
export function isUserAllowedForControlledAiTest(
  user: { id?: string | null; email?: string | null; is_anonymous?: boolean | null } | null | undefined,
  env: AiUsageEnvLike = process.env
): boolean {
  if (!user || user.is_anonymous === true || !user.email) return false;
  const { emails, userIds } = parseAiTestAllowlist(env);
  if (emails.size === 0 && userIds.size === 0) return false;

  const normalizedEmail = user.email.trim().toLowerCase();
  const normalizedId = (user.id || "").trim().toLowerCase();
  return (
    (normalizedEmail.length > 0 && emails.has(normalizedEmail)) ||
    (normalizedId.length > 0 && userIds.has(normalizedId))
  );
}

export interface PreFlightAiBudgetEstimate {
  reservedInputTokens: number;
  reservedOutputTokens: number;
  reservedTokens: number;
  reservedCostUsd: number;
}

/**
 * Computes a bounded, conservative pre-flight token & USD cost reservation before
 * invoking DeepSeek/OpenAI so concurrent cross-isolate requests can NEVER exceed
 * daily global token or daily spend caps.
 */
export function estimatePreFlightAiBudget(params: {
  provider: AiProviderName;
  model: string;
  limits: AiUsageLimitsConfig;
  promptChars: number;
  historyChars?: number;
}): PreFlightAiBudgetEstimate {
  const safePromptChars = Math.max(0, Math.min(2_000, Math.floor(params.promptChars || 0)));
  const safeHistoryChars = Math.max(
    0,
    Math.min(params.limits.maxInputContextChars, Math.floor(params.historyChars || 0))
  );
  // Conservative char-to-token conversion (~3 chars/token for mixed EN/BM/ZH) plus
  // system instructions, tool schemas, and tool-result overhead across up to 2 turns.
  const userContextTokens = Math.ceil((safePromptChars + safeHistoryChars) / 3);
  const reservedOutputTokens = Math.max(
    128,
    Math.min(params.limits.maxOutputTokens, params.limits.maxRequestTotalTokens)
  );
  // Two fixture turns consume roughly 5,000 input tokens with the expanded schemas and
  // observed evidence. The per-turn meter checks the full context before each provider call.
  const rawInputTokens = 5_400 + userContextTokens * 2;
  const maxAllowedInput = Math.max(0, params.limits.maxRequestTotalTokens - reservedOutputTokens);
  const reservedInputTokens = Math.max(256, Math.min(maxAllowedInput, rawInputTokens));
  const reservedTokens = Math.min(
    params.limits.maxRequestTotalTokens,
    reservedInputTokens + reservedOutputTokens
  );
  const reservedCostUsd = estimateAiCostUsd({
    provider: params.provider,
    model: params.model,
    inputTokens: reservedInputTokens,
    outputTokens: reservedOutputTokens,
  });

  return {
    reservedInputTokens,
    reservedOutputTokens,
    reservedTokens,
    reservedCostUsd,
  };
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function clampFloat(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw.trim());
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function resolveAiUsageLimits(env: AiUsageEnvLike = process.env): AiUsageLimitsConfig {
  const requestDeadlineMs = clampInt(
    env.AI_REQUEST_TIMEOUT_MS,
    HARD_MAX_REQUEST_DEADLINE_MS,
    5_000,
    HARD_MAX_REQUEST_DEADLINE_MS
  );
  return {
    userDailyLimit: clampInt(env.AI_USER_DAILY_LIMIT, DEFAULT_USER_DAILY_LIMIT, 1, 500),
    globalDailyLimit: clampInt(env.AI_GLOBAL_DAILY_LIMIT, DEFAULT_GLOBAL_DAILY_LIMIT, 1, 50_000),
    userConcurrencyLimit: clampInt(
      env.AI_USER_CONCURRENCY_LIMIT,
      DEFAULT_USER_CONCURRENCY_LIMIT,
      1,
      5
    ),
    globalDailyTokenLimit: clampInt(
      env.AI_GLOBAL_DAILY_TOKEN_LIMIT,
      DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT,
      1_000,
      50_000_000
    ),
    globalDailySpendCapUsd: clampFloat(
      env.AI_GLOBAL_DAILY_SPEND_CAP_USD,
      DEFAULT_GLOBAL_DAILY_SPEND_CAP_USD,
      0.01,
      500
    ),
    maxTurns: clampInt(env.AI_MAX_TURNS, HARD_MAX_AGENT_TURNS, 1, HARD_MAX_AGENT_TURNS),
    maxToolCalls: clampInt(env.AI_MAX_TOOL_CALLS, HARD_MAX_TOOL_CALLS, 1, HARD_MAX_TOOL_CALLS),
    maxOutputTokens: clampInt(
      env.AI_MAX_OUTPUT_TOKENS,
      HARD_MAX_OUTPUT_TOKENS,
      128,
      HARD_MAX_OUTPUT_TOKENS
    ),
    maxRequestTotalTokens: clampInt(
      env.AI_MAX_REQUEST_TOTAL_TOKENS,
      DEFAULT_MAX_REQUEST_TOTAL_TOKENS,
      2_000,
      30_000
    ),
    maxInputContextChars: DEFAULT_MAX_INPUT_CONTEXT_CHARS,
    requestDeadlineMs,
    leaseSeconds: Math.ceil(requestDeadlineMs / 1000) + 15,
  };
}

/**
 * Explicit, verified per-1M-token USD pricing table used for conservative application
 * spending estimates (NOT guaranteed upstream provider billing caps).
 *
 * - DeepSeek rates use official Peak Cache-Miss upper bounds from
 *   https://api-docs.deepseek.com/quick_start/pricing (off-peak is 50% lower).
 * - Unknown provider/model combinations FAIL CLOSED (`AiUnknownModelPricingError`)
 *   rather than falling back to guessed or potentially inaccurate default rates.
 */
export const MODEL_PRICING_PER_MILLION_USD: Record<string, { input: number; output: number }> = {
  // DeepSeek official API models (Peak Cache-Miss upper-bound rates per 1M tokens)
  "deepseek:deepseek-flash": { input: 0.3, output: 1.2 },
  "deepseek:deepseek-v4-flash": { input: 0.3, output: 1.2 },
  "deepseek:deepseek-v4-flash-vision-exp": { input: 0.3, output: 1.2 },
  "deepseek:deepseek-v4-pro": { input: 1.32, output: 3.96 },
  // Legacy DeepSeek alias explicitly bounded at DeepSeek Flash peak rates
  "deepseek:deepseek-chat": { input: 0.3, output: 1.2 },
  // OpenAI documented standard rates (per 1M tokens)
  "openai:gpt-4o-mini": { input: 0.15, output: 0.6 },
  "openai:gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "openai:gpt-4.1-nano": { input: 0.1, output: 0.4 },
  "openai:gpt-4o": { input: 2.5, output: 10.0 },
};

export class AiUnknownModelPricingError extends Error {
  readonly provider: AiProviderName;
  readonly model: string;

  constructor(provider: AiProviderName, model: string) {
    super(
      `No verified pricing entry configured for AI model "${provider}:${model}". Failing closed to prevent unbudgeted spend.`
    );
    this.name = "AiUnknownModelPricingError";
    this.provider = provider;
    this.model = model;
  }
}

export function resolveAiModelPricing(
  provider: AiProviderName,
  model: string
): { input: number; output: number } {
  const normalizedModel = model.trim().toLowerCase();
  const key = `${provider}:${normalizedModel}`;
  const pricing = MODEL_PRICING_PER_MILLION_USD[key];
  if (!pricing) {
    throw new AiUnknownModelPricingError(provider, normalizedModel || "(empty)");
  }
  return pricing;
}

export function estimateAiCostUsd(params: {
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
}): number {
  const pricing = resolveAiModelPricing(params.provider, params.model);
  const safeIn = Math.max(0, Math.floor(params.inputTokens || 0));
  const safeOut = Math.max(0, Math.floor(params.outputTokens || 0));
  const cost = (safeIn / 1_000_000) * pricing.input + (safeOut / 1_000_000) * pricing.output;
  return Number(cost.toFixed(6));
}

export type AiQuotaDenialReason =
  | "USER_CONCURRENCY_LIMIT"
  | "USER_DAILY_LIMIT"
  | "GLOBAL_DAILY_LIMIT"
  | "GLOBAL_TOKEN_LIMIT"
  | "GLOBAL_SPEND_CAP"
  | "REQUEST_REPLAY_BLOCKED";

export type AiTerminalUsageStatus = "completed" | "failed" | "timeout" | "aborted";

export type AiReservationOutcome =
  | {
      allowed: true;
      duplicate: boolean;
      requestId: string;
      reservedTokens?: number;
      reservedCostUsd?: number;
      remainingDailyTokens?: number;
      remainingDailySpendUsd?: number;
    }
  | {
      allowed: false;
      reason: AiQuotaDenialReason;
      retryAfterSeconds: number;
      duplicate?: boolean;
    };

export interface AiUsageStore {
  reserve: (params: {
    requestId: string;
    userId: string;
    provider: AiProviderName;
    model: string;
    limits: AiUsageLimitsConfig;
    reservedTokens?: number;
    reservedCostUsd?: number;
  }) => Promise<AiReservationOutcome>;
  reconcile: (params: {
    requestId: string;
    userId: string;
    status: AiTerminalUsageStatus;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    toolCallsCount: number;
    latencyMs: number;
    chargeUnknown?: boolean;
  }) => Promise<void>;
}

export class AiQuotaStoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiQuotaStoreUnavailableError";
  }
}

export function createSupabaseAiUsageStore(serviceClient: SupabaseClient): AiUsageStore {
  return {
    async reserve(params): Promise<AiReservationOutcome> {
      const { data, error } = await serviceClient.rpc("hitown_reserve_ai_discovery_usage", {
        p_request_id: params.requestId,
        p_user_id: params.userId,
        p_provider: params.provider,
        p_model: params.model,
        p_user_daily_limit: params.limits.userDailyLimit,
        p_global_daily_limit: params.limits.globalDailyLimit,
        p_user_concurrency_limit: params.limits.userConcurrencyLimit,
        p_global_daily_token_limit: params.limits.globalDailyTokenLimit,
        p_global_daily_spend_cap_usd: params.limits.globalDailySpendCapUsd,
        p_lease_seconds: params.limits.leaseSeconds,
        p_reserved_tokens: Math.max(0, Math.floor(params.reservedTokens ?? 0)),
        p_reserved_cost_usd: Math.max(0, Number((params.reservedCostUsd ?? 0).toFixed(6))),
      });

      if (error || !data || typeof data !== "object") {
        throw new AiQuotaStoreUnavailableError(
          "Durable AI quota reservation RPC is unavailable."
        );
      }

      const row = data as Record<string, unknown>;
      if (row.allowed === true) {
        const reservedTokens =
          typeof row.reserved_tokens === "number" ? row.reserved_tokens : params.reservedTokens;
        const reservedCostUsd =
          typeof row.reserved_cost_usd === "number"
            ? row.reserved_cost_usd
            : params.reservedCostUsd;
        const globalTokensAfter =
          typeof row.global_daily_tokens === "number" ? row.global_daily_tokens : Number(row.global_daily_tokens);
        const globalSpendAfter =
          typeof row.global_daily_spend_usd === "number"
            ? row.global_daily_spend_usd
            : Number(row.global_daily_spend_usd);
        // Allowance available for THIS request = remaining global headroom + this request's own reservation
        const remainingDailyTokens = Number.isFinite(globalTokensAfter)
          ? Math.max(
              reservedTokens ?? 0,
              params.limits.globalDailyTokenLimit - globalTokensAfter + (reservedTokens ?? 0)
            )
          : undefined;
        const remainingDailySpendUsd = Number.isFinite(globalSpendAfter)
          ? Number(
              Math.max(
                reservedCostUsd ?? 0,
                params.limits.globalDailySpendCapUsd - globalSpendAfter + (reservedCostUsd ?? 0)
              ).toFixed(6)
            )
          : undefined;
        return {
          allowed: true,
          duplicate: row.duplicate === true,
          requestId: typeof row.request_id === "string" ? row.request_id : params.requestId,
          reservedTokens,
          reservedCostUsd,
          remainingDailyTokens,
          remainingDailySpendUsd,
        };
      }

      const reasonRaw = typeof row.reason === "string" ? row.reason : "GLOBAL_DAILY_LIMIT";
      const validReasons = new Set<AiQuotaDenialReason>([
        "USER_CONCURRENCY_LIMIT",
        "USER_DAILY_LIMIT",
        "GLOBAL_DAILY_LIMIT",
        "GLOBAL_TOKEN_LIMIT",
        "GLOBAL_SPEND_CAP",
        "REQUEST_REPLAY_BLOCKED",
      ]);
      const reason: AiQuotaDenialReason = validReasons.has(reasonRaw as AiQuotaDenialReason)
        ? (reasonRaw as AiQuotaDenialReason)
        : "GLOBAL_DAILY_LIMIT";
      const retryAfterSeconds =
        typeof row.retry_after_seconds === "number" && Number.isFinite(row.retry_after_seconds)
          ? Math.max(1, Math.floor(row.retry_after_seconds))
          : 60;

      return {
        allowed: false,
        reason,
        retryAfterSeconds,
        duplicate: row.duplicate === true,
      };
    },

    async reconcile(params): Promise<void> {
      const { error } = await serviceClient.rpc("hitown_reconcile_ai_discovery_usage", {
        p_request_id: params.requestId,
        p_user_id: params.userId,
        p_status: params.status,
        p_input_tokens: Math.max(0, Math.floor(params.inputTokens)),
        p_output_tokens: Math.max(0, Math.floor(params.outputTokens)),
        p_estimated_cost_usd: Math.max(0, Number(params.estimatedCostUsd.toFixed(6))),
        p_tool_calls_count: Math.max(0, Math.floor(params.toolCallsCount)),
        p_latency_ms: Math.max(0, Math.floor(params.latencyMs)),
        p_charge_unknown: params.chargeUnknown === true,
      });

      if (error) {
        // Log redacted diagnostic only; never rethrow over the user response path
        console.error(
          JSON.stringify({
            event: "hitown_ai_reconcile_failed",
            requestId: params.requestId,
            status: params.status,
            code: error.code ?? "UNKNOWN",
          })
        );
      }
    },
  };
}

/**
 * Redacts API keys, bearer tokens, email addresses, and long payloads before logging.
 */
export function redactAiLogString(raw: string, maxLen: number = 140): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, "Bearer [REDACTED]")
    .replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, "sk-[REDACTED]")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, maxLen);
}
