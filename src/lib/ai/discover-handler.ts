import { redactCoordinateText } from "@/lib/ai/intent";
import { MAX_CONVERSATION_EVENTS, MAX_CONVERSATION_OUTLETS } from "@/lib/ai/conversation";
import { OUTLET_ACCESSIBILITY_KEYS, OUTLET_NEARBY_FACILITY_TYPES } from "@/lib/location";
import crypto from "crypto";
import { MaxTurnsExceededError } from "@openai/agents";
import { z } from "zod";
import {
  AiAgentExecutionError,
  runHiTownDiscoveryAgentWithUsage,
  type RunDiscoveryAgentOptions,
} from "@/lib/ai/discovery-agent";
import { AiProviderConfigError, resolveAiProviderConfig } from "@/lib/ai/provider";
import {
  AiQuotaStoreUnavailableError,
  AiUnknownModelPricingError,
  createSupabaseAiUsageStore,
  estimatePreFlightAiBudget,
  hasConfiguredAiTestAllowlist,
  isAiFeatureEnabled,
  isUserAllowedForControlledAiTest,
  redactAiLogString,
  resolveAiModelPricing,
  resolveAiUsageLimits,
  type AiQuotaDenialReason,
  type AiUsageEnvLike,
  type AiUsageStore,
} from "@/lib/ai/usage-controls";
import type { AiDiscoveryErrorResponse } from "@/lib/ai/types";
import { checkSlidingWindowRateLimit, extractClientIp } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";

const referenceId = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
const outletReference = z.object({
  merchant_id: referenceId,
  outlet_id: referenceId,
  product_id: referenceId.optional(),
});
const outletAction = { town_id: referenceId, outlet: outletReference };
const facilityType = z.enum(OUTLET_NEARBY_FACILITY_TYPES);

const DiscoverRequestSchema = z.object({
  prompt: z.string().trim().min(1, "Please enter a question.").max(500).transform(redactCoordinateText),
  townId: z.string().trim().min(1).max(80).default("batu_pahat"),
  locale: z.enum(["en", "bm", "zh"]).default("en"),
  budgetMaxRm: z.number().positive().max(1000).nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(600).transform(redactCoordinateText),
      })
    )
    .max(12)
    .optional(),
  conversationContext: z.object({
    town_id: referenceId,
    selected_town_id: referenceId.optional(),
    topic: z.enum(["catalog", "events"]),
    outlets: z.array(outletReference).max(MAX_CONVERSATION_OUTLETS),
    event_ids: z.array(referenceId).max(MAX_CONVERSATION_EVENTS),
    query: z.string().trim().max(120).transform(redactCoordinateText).optional(),
    product_query: z.string().trim().max(120).transform(redactCoordinateText).nullable().optional(),
    focused_outlet: z.boolean().optional(),
    budget_max_rm: z.number().positive().max(1000).optional(),
    accessibility: z.array(z.enum(OUTLET_ACCESSIBILITY_KEYS)).max(7).optional(),
    facilities: z.array(facilityType).max(5).optional(),
    facility_groups: z.array(z.array(facilityType).min(1).max(5)).max(4).optional(),
    accessible_parking: z.boolean().optional(),
  }).optional(),
  followUpAction: z.discriminatedUnion("type", [
    z.object({ type: z.literal("view_merchant_catalog"), ...outletAction }),
    z.object({ type: z.literal("check_outlet_facilities"), ...outletAction }),
    z.object({ type: z.literal("view_event_details"), town_id: referenceId, event_id: referenceId }),
    z.object({ type: z.literal("refine_event_date"), town_id: referenceId, timeframe: z.literal("tomorrow") }),
  ]).optional(),
  personalizationContext: z
    .object({
      favouriteMerchantIds: z.array(z.string().max(100)).max(20).optional(),
      favouriteProductIds: z.array(z.string().max(100)).max(25).optional(),
      recentOutletIds: z.array(z.string().max(100)).max(20).optional(),
    })
    .optional(),
});

function errorJson(
  status: number,
  payload: AiDiscoveryErrorResponse["error"],
  extraHeaders?: Record<string, string>
): Response {
  return Response.json(
    { ok: false, error: payload },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(extraHeaders ?? {}),
      },
    }
  );
}

function mapQuotaDenialMessage(reason: AiQuotaDenialReason): {
  status: number;
  code: "CONCURRENCY_LIMIT" | "QUOTA_EXCEEDED" | "REQUEST_REPLAY_BLOCKED";
  message: string;
} {
  if (reason === "REQUEST_REPLAY_BLOCKED") {
    return {
      status: 409,
      code: "REQUEST_REPLAY_BLOCKED",
      message: "This AI discovery request ID has already been processed. Please send a new question.",
    };
  }
  if (reason === "USER_CONCURRENCY_LIMIT") {
    return {
      status: 429,
      code: "CONCURRENCY_LIMIT",
      message: "You already have an active Hi!Town AI search in progress. Please wait a moment.",
    };
  }
  if (reason === "USER_DAILY_LIMIT") {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message:
        "You have reached today's Hi!Town AI discovery limit. You can continue browsing all shops in Explore.",
    };
  }
  return {
    status: 429,
    code: "QUOTA_EXCEEDED",
    message:
      "Hi!Town AI has reached today's usage limit. Please check back tomorrow or browse all shops in Explore.",
  };
}

const VALID_CLIENT_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

function resolveDiscoveryRequestId(request: Request): string {
  const raw =
    request.headers.get("Idempotency-Key")?.trim() ||
    request.headers.get("X-Request-Id")?.trim() ||
    "";
  if (raw && VALID_CLIENT_REQUEST_ID_RE.test(raw)) {
    return `ai_${raw}`;
  }
  return `ai_${crypto.randomUUID()}`;
}

export interface HandleAiStatusDeps {
  env?: AiUsageEnvLike;
  authenticate?: typeof authenticateConsumerRequest;
}

/**
 * Server-side status probe for `GET /api/ai/discover`.
 * - Returns `{ enabled: true, mode: "public" }` when `HITOWN_AI_ENABLED="true"`.
 * - When `HITOWN_AI_ENABLED="false"` and a server-side controlled test allowlist is configured,
 *   returns `{ enabled: true, mode: "controlled_test" }` ONLY for verified allowlisted registered
 *   users; returns `{ enabled: false }` for everyone else without disclosing the allowlist.
 */
export async function handleAiStatusRequest(
  request: Request,
  deps?: HandleAiStatusDeps
): Promise<Response> {
  const env = deps?.env ?? process.env;
  if (isAiFeatureEnabled(env)) {
    return Response.json(
      { enabled: true, mode: "public" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (hasConfiguredAiTestAllowlist(env)) {
    const authFn = deps?.authenticate ?? authenticateConsumerRequest;
    const auth = await authFn(request).catch(() => null);
    if (auth && isUserAllowedForControlledAiTest(auth.user, env)) {
      return Response.json(
        { enabled: true, mode: "controlled_test" },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  return Response.json(
    { enabled: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export interface HandleAiDiscoverDeps {
  env?: AiUsageEnvLike;
  authenticate?: typeof authenticateConsumerRequest;
  usageStore?: AiUsageStore | null;
  agentOptions?: Omit<RunDiscoveryAgentOptions, "signal" | "env" | "limits">;
}

/**
 * Server-side handler for `POST /api/ai/discover`.
 * Enforces in strict order:
 *   1. `HITOWN_AI_ENABLED === "true"` feature gate (defaults OFF)
 *   2. Verified registered Supabase Auth user (`401` unauth, `403` anonymous)
 *   3. Secondary per-IP sliding-window rate limit (`429`)
 *   4. Request payload validation (`400`)
 *   5. Configured AI provider check (`503`, zero silent failover)
 *   6. Durable cross-isolate Supabase atomic reservation (`429` or fail-closed `503`)
 *   7. Bounded `HiTownDiscoveryAgent` execution + guaranteed reconciliation on all outcomes
 */
export async function handleAiDiscoverRequest(
  request: Request,
  deps?: HandleAiDiscoverDeps
): Promise<Response> {
  const env = deps?.env ?? process.env;

  const publicEnabled = isAiFeatureEnabled(env);
  const controlledTestConfigured = !publicEnabled && hasConfiguredAiTestAllowlist(env);

  // 1. Server-side feature flag gate (defaults false even if API key is provisioned)
  if (!publicEnabled && !controlledTestConfigured) {
    return errorJson(503, {
      code: "AI_DISABLED",
      message:
        "Hi!Town AI discovery is currently turned off. You can browse all local shops and menus in Explore.",
      retryable: false,
    });
  }

  // 2. Registered customer authentication (never trust client-supplied user IDs)
  const authFn = deps?.authenticate ?? authenticateConsumerRequest;
  const auth = await authFn(request);

  // When HITOWN_AI_ENABLED is false and controlled test allowlist is active,
  // non-allowlisted callers receive 503 AI_DISABLED so general public traffic stays off.
  if (!publicEnabled) {
    if (!auth || !isUserAllowedForControlledAiTest(auth.user, env)) {
      return errorJson(503, {
        code: "AI_DISABLED",
        message:
          "Hi!Town AI discovery is currently turned off. You can browse all local shops and menus in Explore.",
        retryable: false,
      });
    }
  } else {
    if (!auth) {
      return errorJson(401, {
        code: "AUTH_REQUIRED",
        message: "Please sign in with a registered Hi!Town account to use Hi!Town AI discovery.",
        retryable: false,
      });
    }
    if (auth.user.is_anonymous === true || !auth.user.email) {
      return errorJson(403, {
        code: "ANONYMOUS_NOT_ALLOWED",
        message: "A registered email account is required to use Hi!Town AI discovery.",
        retryable: false,
      });
    }
  }
  const userId = auth.user.id;

  // 3. Secondary per-IP sliding-window rate limit (defense in depth)
  const clientIp = extractClientIp(request);
  const ipRate = checkSlidingWindowRateLimit({
    key: `ai_discover_ip:${clientIp}`,
    limit: 20,
    windowMs: 60_000,
  });
  if (!ipRate.allowed) {
    return errorJson(
      429,
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many AI discovery requests right now. Please wait a moment and try again.",
        retryable: true,
        retryAfterSeconds: ipRate.retryAfterSeconds,
      },
      { "Retry-After": String(ipRate.retryAfterSeconds) }
    );
  }

  // 4. Parse & validate request body
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorJson(400, {
      code: "VALIDATION_ERROR",
      message: "Invalid JSON request body.",
      retryable: false,
    });
  }

  const parsed = DiscoverRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorJson(400, {
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message || "Invalid discovery request.",
      retryable: false,
    });
  }

  // 5. Resolve provider & usage limits (fail closed if misconfigured, zero silent failover)
  const limits = resolveAiUsageLimits(env);
  let providerName: "deepseek" | "openai";
  let modelName: string;
  if (deps?.agentOptions?.modelOverride) {
    providerName = deps.agentOptions.modelOverride.provider;
    modelName = deps.agentOptions.modelOverride.modelName;
  } else {
    try {
      const cfg = resolveAiProviderConfig(env);
      providerName = cfg.provider;
      modelName = cfg.modelName;
    } catch (err) {
      if (err instanceof AiProviderConfigError) {
        return errorJson(503, {
          code: "AI_NOT_CONFIGURED",
          message:
            "Hi!Town AI discovery is currently unavailable. You can still browse all local shops in Explore.",
          retryable: false,
          provider: err.provider,
        });
      }
      throw err;
    }
  }

  // Fail closed if the selected provider/model lacks an explicit verified pricing entry
  try {
    resolveAiModelPricing(providerName, modelName);
  } catch (err) {
    if (err instanceof AiUnknownModelPricingError) {
      return errorJson(503, {
        code: "AI_NOT_CONFIGURED",
        message:
          "Hi!Town AI discovery is unavailable because the selected model lacks verified pricing configuration.",
        retryable: false,
        provider: providerName,
      });
    }
    throw err;
  }

  // 6. Durable cross-isolate atomic reservation (fail closed if quota store unavailable)
  let usageStore: AiUsageStore | null;
  if (deps && "usageStore" in deps) {
    usageStore = deps.usageStore ?? null;
  } else {
    const serviceClient = createSupabaseServiceClient();
    usageStore = serviceClient ? createSupabaseAiUsageStore(serviceClient) : null;
  }

  if (!usageStore) {
    return errorJson(503, {
      code: "AI_QUOTA_UNAVAILABLE",
      message:
        "Hi!Town AI usage controls are temporarily unavailable. Please browse all local shops in Explore.",
      retryable: true,
    });
  }

  const requestId = resolveDiscoveryRequestId(request);
  const historyChars = (parsed.data.history ?? []).reduce(
    (sum, turn) => sum + turn.content.length,
    0
  );
  const preFlightBudget = estimatePreFlightAiBudget({
    provider: providerName,
    model: modelName,
    limits,
    promptChars: parsed.data.prompt.length,
    historyChars: historyChars + (parsed.data.conversationContext ? JSON.stringify(parsed.data.conversationContext).length : 0)
      + (parsed.data.followUpAction ? JSON.stringify(parsed.data.followUpAction).length : 0),
  });

  let reserved = false;
  let remainingDailyTokens: number | undefined;
  let remainingDailySpendUsd: number | undefined;
  try {
    const reservation = await usageStore.reserve({
      requestId,
      userId,
      provider: providerName,
      model: modelName,
      limits,
      reservedTokens: preFlightBudget.reservedTokens,
      reservedCostUsd: preFlightBudget.reservedCostUsd,
    });

    if (!reservation.allowed) {
      const mapped = mapQuotaDenialMessage(reservation.reason);
      return errorJson(
        mapped.status,
        {
          code: mapped.code,
          message: mapped.message,
          retryable: reservation.reason === "USER_CONCURRENCY_LIMIT",
          retryAfterSeconds:
            mapped.status === 429 ? reservation.retryAfterSeconds : undefined,
          limitReason: reservation.reason,
        },
        mapped.status === 429
          ? { "Retry-After": String(reservation.retryAfterSeconds) }
          : undefined
      );
    }
    if (reservation.duplicate) {
      return errorJson(
        409,
        {
          code: "CONCURRENCY_LIMIT",
          message: "This AI discovery request is already in progress. Please wait a moment.",
          retryable: true,
          limitReason: "DUPLICATE_IN_FLIGHT_REQUEST",
        },
        { "Retry-After": "3" }
      );
    }
    reserved = true;
    remainingDailyTokens = reservation.remainingDailyTokens;
    remainingDailySpendUsd = reservation.remainingDailySpendUsd;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "hitown_ai_quota_reserve_failed",
        errorName: err instanceof Error ? err.name : "UnknownError",
      })
    );
    return errorJson(503, {
      code: "AI_QUOTA_UNAVAILABLE",
      message:
        err instanceof AiQuotaStoreUnavailableError
          ? "Hi!Town AI usage controls are temporarily unavailable. Please browse Explore."
          : "Hi!Town AI is temporarily unavailable. Please browse Explore.",
      retryable: true,
    });
  }

  // 7. Execute bounded agent run & ALWAYS reconcile durable usage metadata
  const startedAtMs = Date.now();
  try {
    const { response, usage } = await runHiTownDiscoveryAgentWithUsage(parsed.data, {
      ...deps?.agentOptions,
      env,
      limits,
      remainingDailyTokens,
      remainingDailySpendUsd,
      signal: request.signal,
    });

    await usageStore.reconcile({
      requestId,
      userId,
      status: "completed",
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
      toolCallsCount: usage.toolCallsCount,
      latencyMs: usage.latencyMs,
      chargeUnknown: false,
    });

    return Response.json(response, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof AiAgentExecutionError) {
      if (reserved) {
        await usageStore.reconcile({
          requestId,
          userId,
          status: err.terminalStatus,
          inputTokens: err.usage.inputTokens,
          outputTokens: err.usage.outputTokens,
          estimatedCostUsd: err.usage.estimatedCostUsd,
          toolCallsCount: err.usage.toolCallsCount,
          latencyMs: err.usage.latencyMs,
          chargeUnknown:
            err.usage.chargeUnknown === true &&
            err.usage.inputTokens === 0 &&
            err.usage.outputTokens === 0,
        });
      }

      if (err.terminalStatus === "aborted") {
        return errorJson(499, {
          code: "REQUEST_ABORTED",
          message: "Discovery request was cancelled.",
          retryable: true,
        });
      }

      if (err.terminalStatus === "timeout") {
        return errorJson(504, {
          code: "AI_TIMEOUT",
          message: "Hi!Town AI took too long to respond. Please try again.",
          retryable: true,
        });
      }

      if (err.causeError instanceof MaxTurnsExceededError) {
        return errorJson(502, {
          code: "AI_PROVIDER_ERROR",
          message:
            "Hi!Town AI could not complete that search in time. Try a shorter or more specific question.",
          retryable: true,
          provider: providerName,
        });
      }

      // Redacted operational log only — zero prompts, tokens, or raw API secrets
      console.error(
        JSON.stringify({
          event: "hitown_ai_discover_failed",
          requestId,
          provider: providerName,
          status: err.terminalStatus,
          latencyMs: err.usage.latencyMs,
          toolCalls: err.usage.toolCallsCount,
          errorName: err.causeError instanceof Error ? err.causeError.name : err.name,
          summary: redactAiLogString(err.message, 120),
        })
      );

      return errorJson(502, {
        code: "AI_PROVIDER_ERROR",
        message: "Hi!Town AI is temporarily unavailable. Please try again or browse Explore.",
        retryable: true,
        provider: providerName,
      });
    }

    if (reserved) {
      await usageStore.reconcile({
        requestId,
        userId,
        status: "failed",
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        toolCallsCount: 0,
        latencyMs: Math.max(0, Date.now() - startedAtMs),
        chargeUnknown: true,
      });
    }

    console.error(
      JSON.stringify({
        event: "hitown_ai_discover_unexpected_error",
        requestId,
        provider: providerName,
        errorName: err instanceof Error ? err.name : "UnknownError",
      })
    );

    return errorJson(502, {
      code: "AI_PROVIDER_ERROR",
      message: "Hi!Town AI is temporarily unavailable. Please try again or browse Explore.",
      retryable: true,
      provider: providerName,
    });
  }
}
