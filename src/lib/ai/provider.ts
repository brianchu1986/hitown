// ============================================================================
// Hi!Town HT-AI01 Centralized Server-Side Model Provider Factory
// Supports DeepSeek (preferred default via OpenAI-compatible Chat Completions)
// and OpenAI (explicitly configurable alternative) with ZERO silent failover.
// ============================================================================

import OpenAI from "openai";
import { OpenAIChatCompletionsModel, setTracingDisabled } from "@openai/agents";
import type { Model } from "@openai/agents";
import type { AiProviderName } from "@/lib/ai/types";

export const DEFAULT_AI_PROVIDER: AiProviderName = "deepseek";
export const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
/**
 * Current official economical DeepSeek model (served by DeepSeek-V4.1-Flash-1017
 * per https://api-docs.deepseek.com/quick_start/pricing). Invoked with
 * `thinking: { type: "disabled" }` for low-latency, low-cost tool calling.
 */
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_AI_TIMEOUT_MS = 30_000;
export const DEFAULT_AI_MAX_TURNS = 4;
export const DEFAULT_AI_MAX_OUTPUT_TOKENS = 1_000;

export interface AiProviderConfig {
  provider: AiProviderName;
  modelName: string;
  apiKey: string;
  baseURL?: string;
  timeoutMs: number;
  maxTurns: number;
  maxOutputTokens: number;
}

export class AiProviderConfigError extends Error {
  readonly code: "AI_NOT_CONFIGURED" | "INVALID_PROVIDER";
  readonly provider: AiProviderName;

  constructor(
    code: "AI_NOT_CONFIGURED" | "INVALID_PROVIDER",
    provider: AiProviderName,
    message: string
  ) {
    super(message);
    this.name = "AiProviderConfigError";
    this.code = code;
    this.provider = provider;
  }
}

export interface AiProviderEnvLike {
  [key: string]: string | undefined;
  AI_PROVIDER?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL?: string;
  OPENAI_MODEL?: string;
  AI_REQUEST_TIMEOUT_MS?: string;
  AI_MAX_TURNS?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
}

function clampInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function normalizeBaseUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, "");
}

/**
 * Resolves the active AI model provider strictly from server-side configuration.
 * NEVER silently falls back from DeepSeek to OpenAI (or vice versa) when a key
 * is missing or invalid.
 */
export function resolveAiProviderConfig(
  env: AiProviderEnvLike = process.env
): AiProviderConfig {
  const rawProvider = (env.AI_PROVIDER || DEFAULT_AI_PROVIDER).trim().toLowerCase();
  if (rawProvider !== "deepseek" && rawProvider !== "openai") {
    throw new AiProviderConfigError(
      "INVALID_PROVIDER",
      DEFAULT_AI_PROVIDER,
      `Unsupported AI_PROVIDER "${rawProvider}". Supported providers are "deepseek" and "openai".`
    );
  }

  const provider: AiProviderName = rawProvider;
  const timeoutMs = clampInteger(env.AI_REQUEST_TIMEOUT_MS, DEFAULT_AI_TIMEOUT_MS, 5_000, 30_000);
  const maxTurns = clampInteger(env.AI_MAX_TURNS, DEFAULT_AI_MAX_TURNS, 1, 4);
  const maxOutputTokens = clampInteger(
    env.AI_MAX_OUTPUT_TOKENS,
    DEFAULT_AI_MAX_OUTPUT_TOKENS,
    128,
    1_000
  );

  if (provider === "deepseek") {
    const apiKey = env.DEEPSEEK_API_KEY?.trim() || "";
    if (!apiKey) {
      throw new AiProviderConfigError(
        "AI_NOT_CONFIGURED",
        "deepseek",
        "DeepSeek AI provider is selected, but DEEPSEEK_API_KEY is not configured on the server."
      );
    }
    const baseURL = normalizeBaseUrl(env.DEEPSEEK_BASE_URL) || DEFAULT_DEEPSEEK_BASE_URL;
    const modelName = env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
    return {
      provider: "deepseek",
      modelName,
      apiKey,
      baseURL,
      timeoutMs,
      maxTurns,
      maxOutputTokens,
    };
  }

  const apiKey = env.OPENAI_API_KEY?.trim() || "";
  if (!apiKey) {
    throw new AiProviderConfigError(
      "AI_NOT_CONFIGURED",
      "openai",
      "OpenAI provider is selected, but OPENAI_API_KEY is not configured on the server."
    );
  }
  const baseURL = normalizeBaseUrl(env.OPENAI_BASE_URL);
  const modelName = env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  return {
    provider: "openai",
    modelName,
    apiKey,
    baseURL,
    timeoutMs,
    maxTurns,
    maxOutputTokens,
  };
}

export interface CreatedAiModel {
  provider: AiProviderName;
  modelName: string;
  model: Model;
  timeoutMs: number;
  maxTurns: number;
  maxOutputTokens: number;
}

/**
 * Instantiates an official `@openai/agents` Chat Completions model adapter for
 * either DeepSeek (`https://api.deepseek.com`) or OpenAI.
 * Disables OpenAI trace exporting so DeepSeek and Cloudflare Workers (`workerd`)
 * runs never attempt background exports to api.openai.com.
 */
export function createAiModel(config: AiProviderConfig): CreatedAiModel {
  setTracingDisabled(true);

  const client = new OpenAI({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    timeout: config.timeoutMs,
    // Disable automatic SDK retries so transient errors or timeouts NEVER multiply
    // upstream provider charges or bypass per-request budget controls.
    maxRetries: 0,
  });

  // Official Agents SDK adapter for OpenAI-compatible Chat Completions endpoints
  // (works identically with DeepSeek and OpenAI without requiring Responses-only params).
  const model = new OpenAIChatCompletionsModel(client, config.modelName);

  return {
    provider: config.provider,
    modelName: config.modelName,
    model,
    timeoutMs: config.timeoutMs,
    maxTurns: config.maxTurns,
    maxOutputTokens: config.maxOutputTokens,
  };
}
