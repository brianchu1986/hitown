import { redactCoordinateText } from "@/lib/ai/intent";
import { MAX_CONVERSATION_EVENTS, MAX_CONVERSATION_OUTLETS } from "@/lib/ai/conversation";
import { OUTLET_ACCESSIBILITY_KEYS, OUTLET_NEARBY_FACILITY_TYPES } from "@/lib/location";
import crypto from "crypto";
import { MaxTurnsExceededError } from "@openai/agents";
import { z } from "zod";
import {
  AiAgentExecutionError,
  runHiTownDiscoveryAgentWithUsage,
  type AiExecutionUsageMetrics,
  type RunDiscoveryAgentOptions,
} from "@/lib/ai/discovery-agent";
import { AiProviderConfigError } from "@/lib/ai/provider";
import { AI_DISCOVERY_QUOTA_COPY } from "@/lib/i18n";
import {
  AiUnknownModelPricingError,
  createSupabaseAiUsageStore,
  estimatePreFlightAiBudget,
  isUserAllowedForControlledAiTest,
  redactAiLogString,
  type AiQuotaDenialReason,
  type AiUsageEnvLike,
  type AiUsageStore,
  type AiTerminalUsageStatus,
} from "@/lib/ai/usage-controls";
import type { AiDiscoveryErrorResponse } from "@/lib/ai/types";
import { checkSlidingWindowRateLimit, extractClientIp } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";
import { resolveEffectiveAiSettings } from "@/lib/ai/runtime-settings";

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

function mapQuotaDenialMessage(reason: AiQuotaDenialReason, locale: z.infer<typeof DiscoverRequestSchema>["locale"]): {
  status: number;
  code: "CONCURRENCY_LIMIT" | "QUOTA_EXCEEDED" | "DIRECT_QUOTA_EXCEEDED" | "REQUEST_REPLAY_BLOCKED";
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
  if (reason === "DIRECT_USER_DAILY_LIMIT" || reason === "DIRECT_GLOBAL_DAILY_LIMIT") {
    return {
      status: 429,
      code: "DIRECT_QUOTA_EXCEEDED",
      message: AI_DISCOVERY_QUOTA_COPY[locale].directMessage,
    };
  }
  return {
    status: 429,
    code: "QUOTA_EXCEEDED",
    message: AI_DISCOVERY_QUOTA_COPY[locale].modelMessage,
  };
}

class DiscoveryAdmissionError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super("Discovery admission did not succeed.");
    this.name = "DiscoveryAdmissionError";
    this.response = response;
  }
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
  resolveSettings?: typeof resolveEffectiveAiSettings;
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
  const settings = await (deps?.resolveSettings ?? resolveEffectiveAiSettings)(env, { signal: request.signal });
  if (settings.publicEnabled) {
    return Response.json(
      { enabled: true, mode: "public" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (settings.controlledTesting) {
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

export interface HandleAiDiscoverDeps extends HandleAiStatusDeps {
  usageStore?: AiUsageStore | null;
  agentOptions?: Omit<RunDiscoveryAgentOptions, "admission" | "signal" | "env" | "limits" | "beforeProviderCall">;
}

/**
 * Server-side handler for `POST /api/ai/discover`.
 * Enforces in strict order:
 *   1. `HITOWN_AI_ENABLED === "true"` feature gate (defaults OFF)
 *   2. Verified registered Supabase Auth user (`401` unauth, `403` anonymous)
 *   3. Secondary per-IP sliding-window rate limit (`429`)
 *   4. Request payload validation (`400`)
 *   5. Server-side plan and durable admission before direct tools or provider dispatch
 *   6. Shared deadline and terminal reconciliation
 */
export async function handleAiDiscoverRequest(
  request: Request,
  deps?: HandleAiDiscoverDeps
): Promise<Response> {
  const env = deps?.env ?? process.env;
  const resolveSettings = deps?.resolveSettings ?? resolveEffectiveAiSettings;
  const settings = await resolveSettings(env, { signal: request.signal });
  const { publicEnabled, controlledTesting: controlledTestConfigured, limits } = settings;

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

  const usageStore = deps && "usageStore" in deps
    ? deps.usageStore
    : (() => {
        const serviceClient = createSupabaseServiceClient();
        return serviceClient && createSupabaseAiUsageStore(serviceClient);
      })();
  const unavailable = () => errorJson(503, {
    code: "AI_QUOTA_UNAVAILABLE",
    message: "Hi!Town AI usage controls are temporarily unavailable. Please browse Explore.",
    retryable: true,
  });
  if (!usageStore) return unavailable();
  const paused = () => new DiscoveryAdmissionError(errorJson(503, {
    code: "AI_MODEL_PAUSED",
    message: "Model-assisted discovery is paused. You can still use eligible catalog actions and browse Explore.",
    retryable: false,
  }));
  const changed = () => new DiscoveryAdmissionError(errorJson(409, {
    code: "AI_SETTINGS_CHANGED",
    message: "Hi!Town AI settings changed. Please send your request again.",
    retryable: true,
  }));

  const requestId = resolveDiscoveryRequestId(request);
  const startedAtMs = Date.now();
  let execution: "direct" | "model" | null = null;

  const reconcile = async (status: AiTerminalUsageStatus, usage?: AiExecutionUsageMetrics) => {
    const admitted = execution;
    if (!admitted) return;
    execution = null;
    try {
      await usageStore.reconcile({
        requestId, userId, status, execution: admitted,
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        estimatedCostUsd: usage?.estimatedCostUsd ?? 0,
        toolCallsCount: usage?.toolCallsCount ?? 0,
        latencyMs: usage?.latencyMs ?? Math.max(0, Date.now() - startedAtMs),
        chargeUnknown: admitted === "model" && (!usage || usage.chargeUnknown === true),
      });
    } catch (err) {
      console.error(JSON.stringify({ event: "hitown_ai_reconcile_failed", requestId, status,
        errorName: err instanceof Error ? err.name : "UnknownError" }));
    }
  };

  const admit = async (
    params: Omit<Parameters<AiUsageStore["reserve"]>[0], "requestId" | "userId" | "limits">,
    signal: AbortSignal
  ) => {
    signal.throwIfAborted();
    let admission;
    try {
      admission = await usageStore.reserve({ requestId, userId, limits, settingsRevision: settings.row?.revision, ...params });
    } catch (err) {
      console.error(JSON.stringify({ event: "hitown_ai_quota_reserve_failed",
        errorName: err instanceof Error ? err.name : "UnknownError" }));
      throw new DiscoveryAdmissionError(unavailable());
    }
    if (!admission.allowed) {
      if (admission.reason === "SETTINGS_CHANGED") throw changed();
      if (admission.reason === "MODEL_PAUSED") throw paused();
      const mapped = mapQuotaDenialMessage(admission.reason, parsed.data.locale);
      const retryAfter = mapped.status === 429 ? admission.retryAfterSeconds : undefined;
      throw new DiscoveryAdmissionError(errorJson(mapped.status, {
        code: mapped.code, message: mapped.message,
        retryable: mapped.code === "CONCURRENCY_LIMIT",
        retryAfterSeconds: retryAfter, limitReason: admission.reason,
      }, retryAfter === undefined ? undefined : { "Retry-After": String(retryAfter) }));
    }
    if (admission.duplicate) {
      throw new DiscoveryAdmissionError(errorJson(409, {
        code: "CONCURRENCY_LIMIT",
        message: "This AI discovery request is already in progress. Please wait a moment.",
        retryable: true,
        limitReason: "DUPLICATE_IN_FLIGHT_REQUEST",
      }, { "Retry-After": "3" }));
    }
    execution = params.mode === "direct" ? "direct" : "model";
    // If admission committed after the shared deadline, close the lease without dispatch.
    if (signal.aborted) {
      await reconcile("aborted");
      signal.throwIfAborted();
    }
    return admission;
  };

  try {
    const { response, usage } = await runHiTownDiscoveryAgentWithUsage(parsed.data, {
      ...deps?.agentOptions, env: settings.providerEnv, limits, signal: request.signal,
      beforeProviderCall: async (signal) => {
        if (!settings.policy.runtimeEnabled) return;
        const latest = await resolveSettings(env, { signal });
        if (latest.pauseReason) throw paused();
        if (!latest.publicEnabled && (!latest.controlledTesting ||
          !isUserAllowedForControlledAiTest(auth.user, env))) throw changed();
      },
      admission: {
        async direct(signal) { await admit({ mode: "direct" }, signal); },
        async model(provider, model, signal) {
          if (settings.pauseReason) throw paused();
          const budget = estimatePreFlightAiBudget({ provider, model, limits });
          const reservation = await admit({ mode: execution === "direct" ? "promote" : "model", provider, model,
            ...budget }, signal);
          const { reservedTokens, reservedCostUsd } = reservation;
          if (typeof reservedTokens !== "number" || !Number.isInteger(reservedTokens) || reservedTokens <= 0 ||
              typeof reservedCostUsd !== "number" || !Number.isFinite(reservedCostUsd) || reservedCostUsd <= 0) {
            throw new DiscoveryAdmissionError(unavailable());
          }
          return { reservedTokens, reservedCostUsd };
        },
      },
    });
    await reconcile("completed", usage);
    return Response.json(response, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const failure = err instanceof AiAgentExecutionError ? err : undefined;
    const cause = failure?.causeError ?? err;
    await reconcile(failure?.terminalStatus ?? "failed", failure?.usage);
    if (failure?.terminalStatus === "aborted") {
      return errorJson(499, { code: "REQUEST_ABORTED", message: "Discovery request was cancelled.", retryable: true });
    }
    if (failure?.terminalStatus === "timeout") {
      return errorJson(504, { code: "AI_TIMEOUT", message: "Hi!Town AI took too long to respond. Please try again.", retryable: true });
    }
    if (cause instanceof DiscoveryAdmissionError) return cause.response;
    if (cause instanceof AiProviderConfigError || cause instanceof AiUnknownModelPricingError) {
      return errorJson(503, {
        code: "AI_NOT_CONFIGURED",
        message: "Hi!Town AI-assisted discovery is unavailable. You can still browse all local shops in Explore.",
        retryable: false,
        provider: cause.provider,
      });
    }

    console.error(JSON.stringify({
      event: "hitown_ai_discover_failed", requestId, provider: failure?.usage.provider,
      status: failure?.terminalStatus, latencyMs: failure?.usage.latencyMs, toolCalls: failure?.usage.toolCallsCount,
      errorName: cause instanceof Error ? cause.name : "UnknownError",
      ...(failure ? { summary: redactAiLogString(failure.message, 120) } : {}),
    }));
    return errorJson(502, {
      code: "AI_PROVIDER_ERROR",
      message: cause instanceof MaxTurnsExceededError
        ? "Hi!Town AI could not complete that search in time. Try a shorter or more specific question."
        : "Hi!Town AI is temporarily unavailable. Please try again or browse Explore.",
      retryable: true,
      provider: failure?.usage.provider,
    });
  }
}
