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
 * Documented conservative per-1M-token USD pricing used to enforce global daily spend caps.
 * Uses standard cache-miss upper-bound input pricing so spend caps never undercount.
 */
const MODEL_PRICING_PER_MILLION_USD: Record<string, { input: number; output: number }> = {
  // DeepSeek API documented cache-miss rates (DeepSeek-V3 / deepseek-chat)
  "deepseek:deepseek-chat": { input: 0.28, output: 0.42 },
  "deepseek:default": { input: 0.28, output: 0.42 },
  // OpenAI documented standard rates
  "openai:gpt-4o-mini": { input: 0.15, output: 0.6 },
  "openai:gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "openai:gpt-4.1-nano": { input: 0.1, output: 0.4 },
  "openai:gpt-4o": { input: 2.5, output: 10.0 },
  "openai:default": { input: 0.5, output: 1.5 },
};

export function estimateAiCostUsd(params: {
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
}): number {
  const normalizedModel = params.model.trim().toLowerCase();
  const key = `${params.provider}:${normalizedModel}`;
  const pricing =
    MODEL_PRICING_PER_MILLION_USD[key] ||
    MODEL_PRICING_PER_MILLION_USD[`${params.provider}:default`] ||
    { input: 0.5, output: 1.5 };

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
  | "GLOBAL_SPEND_CAP";

export type AiTerminalUsageStatus = "completed" | "failed" | "timeout" | "aborted";

export type AiReservationOutcome =
  | {
      allowed: true;
      duplicate: boolean;
      requestId: string;
    }
  | {
      allowed: false;
      reason: AiQuotaDenialReason;
      retryAfterSeconds: number;
    };

export interface AiUsageStore {
  reserve: (params: {
    requestId: string;
    userId: string;
    provider: AiProviderName;
    model: string;
    limits: AiUsageLimitsConfig;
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
      });

      if (error || !data || typeof data !== "object") {
        throw new AiQuotaStoreUnavailableError(
          "Durable AI quota reservation RPC is unavailable."
        );
      }

      const row = data as Record<string, unknown>;
      if (row.allowed === true) {
        return {
          allowed: true,
          duplicate: row.duplicate === true,
          requestId: typeof row.request_id === "string" ? row.request_id : params.requestId,
        };
      }

      const reasonRaw = typeof row.reason === "string" ? row.reason : "GLOBAL_DAILY_LIMIT";
      const validReasons = new Set<AiQuotaDenialReason>([
        "USER_CONCURRENCY_LIMIT",
        "USER_DAILY_LIMIT",
        "GLOBAL_DAILY_LIMIT",
        "GLOBAL_TOKEN_LIMIT",
        "GLOBAL_SPEND_CAP",
      ]);
      const reason: AiQuotaDenialReason = validReasons.has(reasonRaw as AiQuotaDenialReason)
        ? (reasonRaw as AiQuotaDenialReason)
        : "GLOBAL_DAILY_LIMIT";
      const retryAfterSeconds =
        typeof row.retry_after_seconds === "number" && Number.isFinite(row.retry_after_seconds)
          ? Math.max(1, Math.floor(row.retry_after_seconds))
          : 60;

      return { allowed: false, reason, retryAfterSeconds };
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
