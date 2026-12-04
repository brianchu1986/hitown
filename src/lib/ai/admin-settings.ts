import { z } from "zod";
import { ADMIN_AI_PRIVATE_HEADERS, isPlatformAiAdmin } from "@/lib/ai/admin-overview";
import { estimateBudget, type PaidDay } from "@/lib/ai/admin-metrics";
import { resolveAiModelPricing, type AiUsageEnvLike } from "@/lib/ai/usage-controls";
import {
  deploymentAiPolicy, resolveEffectiveAiSettings, validateRuntimeSelection,
} from "@/lib/ai/runtime-settings";
import {
  aiRuntimeSettingsSchema, aiQuotaFields, supportedRuntimeModels, type RuntimeQuotas, type AiRuntimeSettings,
} from "@/lib/ai/runtime-settings-schema";
import { checkSlidingWindowRateLimit } from "@/lib/rate-limit";
import { authenticateConsumerRequest, createSupabaseServiceClient } from "@/lib/supabase/server";

type AdminOperation = "read" | "history" | "update" | "rollback";
type Auth = NonNullable<Awaited<ReturnType<typeof authenticateConsumerRequest>>>;
type Service = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const reason = z.string().trim().min(5).max(160).refine(
  (value) => !/[\u0000-\u001f\u007f]|bearer\s|sk-|sb_secret_|eyJ[A-Za-z0-9_-]+\./i.test(value),
);
const updateSchema = z.strictObject({ expectedRevision: revision, reason, settings: aiRuntimeSettingsSchema });
const rollbackSchema = z.strictObject({ expectedRevision: revision, reason, restoreRevision: revision });
const PAGE_SIZE = 15;

const reply = (body: object, status = 200, headers?: Record<string, string>) =>
  Response.json(body, { status, headers: { ...ADMIN_AI_PRIVATE_HEADERS, ...headers } });

async function recentTotp(auth: Auth, env: AiUsageEnvLike, now: Date) {
  const { data, error } = await auth.userClient.auth.getClaims(auth.accessToken);
  const claims = data?.claims;
  const issuer = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") + "/auth/v1";
  if (error || !claims || claims.sub !== auth.user.id || claims.iss !== issuer ||
    claims.role !== "authenticated" || claims.aal !== "aal2") return false;
  const seconds = Math.floor(now.getTime() / 1000);
  return Array.isArray(claims.amr) && claims.amr.some((factor) =>
    typeof factor === "object" && factor !== null && (factor.method === "totp" || factor.method === "mfa/totp") &&
    Number.isInteger(factor.timestamp) && factor.timestamp <= seconds + 15 && factor.timestamp >= seconds - 600);
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > 4096) throw new RangeError();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) throw new RangeError();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function settingsView(service: Service, env: AiUsageEnvLike, canWrite: boolean, now: Date, signal: AbortSignal) {
  const day = now.toISOString().slice(0, 10);
  const [runtime, paid, direct] = await Promise.all([
    resolveEffectiveAiSettings(env, { service, signal }),
    service.from("ai_discovery_daily_totals")
      .select("requests_count,actual_tokens,actual_cost_usd,reserved_tokens,reserved_cost_usd,retained_tokens,retained_cost_usd")
      .eq("usage_date", day).abortSignal(signal).returns<PaidDay[]>().maybeSingle(),
    service.from("ai_discovery_direct_daily_totals").select("requests_count")
      .eq("usage_date", day).abortSignal(signal).maybeSingle(),
  ]);
  if (paid.error || direct.error) throw new Error("Accounting unavailable");
  const { row, policy, available, publicEnabled, controlledTesting, pauseReason, limits, provider, model, availability } = runtime;
  const effective = Object.fromEntries(Object.keys(aiQuotaFields).map((key) => [key, limits[key as keyof RuntimeQuotas]])) as RuntimeQuotas;
  return {
    canWrite: canWrite && available && policy.runtimeEnabled,
    policy,
    row,
    effective: { ...effective, publicEnabled, controlledTesting, pauseReason, provider, model, availability },
    models: supportedRuntimeModels.map((option) => ({
      ...option,
      configured: Boolean((option.provider === "deepseek" ? env.DEEPSEEK_API_KEY : env.OPENAI_API_KEY)?.trim()),
      pricing: resolveAiModelPricing(option.provider, option.model),
    })),
    quotaDay: day,
    counts: { model: paid.data?.requests_count ?? 0, direct: Number(direct.data?.requests_count ?? 0) },
    budget: estimateBudget(paid.data ? [paid.data] : [], limits.globalDailyTokenLimit, limits.globalDailySpendCapUsd),
  };
}

export type AiSettingsView = Awaited<ReturnType<typeof settingsView>>;
export interface AiSettingsHistoryEntry {
  revision: number;
  operation: "seed" | "update" | "rollback";
  reason: string;
  updated_at: string;
  restored_revision: number | null;
  previous_settings: AiRuntimeSettings | null;
  settings: AiRuntimeSettings;
}
export interface AiSettingsHistory {
  entries: AiSettingsHistoryEntry[];
  nextBefore: number | null;
}

export async function handleAdminAiSettings(request: Request, operation: AdminOperation, options: {
  env?: AiUsageEnvLike;
  now?: Date;
  authenticate?: typeof authenticateConsumerRequest;
  createService?: typeof createSupabaseServiceClient;
} = {}): Promise<Response> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const expectedMethod = operation === "update" ? "PATCH" : operation === "rollback" ? "POST" : "GET";
  if (request.method !== expectedMethod) return reply({ error: "METHOD_NOT_ALLOWED" }, 405);
  if ((origin && origin !== url.origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return reply({ error: "ORIGIN_DENIED" }, 403);
  }
  try {
    const auth = await (options.authenticate ?? authenticateConsumerRequest)(request);
    if (!auth) return reply({ error: "AUTHENTICATION_REQUIRED" }, 401);
    if (!isPlatformAiAdmin(auth.user, env.HITOWN_PLATFORM_ADMIN_USER_IDS)) return reply({ error: "ACCESS_DENIED" }, 403);
    const write = operation === "update" || operation === "rollback";
    const rate = checkSlidingWindowRateLimit({
      key: `ai-settings:${auth.user.id}:${write ? "write" : "read"}`,
      limit: write ? 12 : 40, windowMs: 60_000, nowMs: now.getTime(),
    });
    if (!rate.allowed) return reply({ error: "RATE_LIMITED" }, 429, { "Retry-After": String(rate.retryAfterSeconds) });
    const canWrite = operation !== "history" && await recentTotp(auth, env, now).catch(() => false);
    if (write && !canWrite) return reply({ error: "MFA_REQUIRED" }, 403);

    let change: z.infer<typeof updateSchema> | z.infer<typeof rollbackSchema> | undefined;
    if (write) {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return reply({ error: "JSON_REQUIRED" }, 415);
      }
      let raw;
      try { raw = await readBody(request); } catch (error) {
        return error instanceof RangeError ? reply({ error: "BODY_LIMIT" }, 413) : reply({ error: "INVALID_BODY" }, 400);
      }
      const checked = (operation === "update" ? updateSchema : rollbackSchema).safeParse(raw);
      if (!checked.success) return reply({ error: "INVALID_SETTINGS" }, 400);
      change = checked.data;
    }

    const params = url.searchParams;
    const before = params.get("before");
    if ([...params.keys()].some((key) => operation !== "history" || key !== "before") ||
      params.getAll("before").length > 1 ||
      (before !== null && (!/^\d{1,16}$/.test(before) || !revision.safeParse(Number(before)).success))) {
      return reply({ error: "INVALID_FILTERS" }, 400);
    }
    const policy = deploymentAiPolicy(env);
    if (write && (!policy.runtimeEnabled || !policy.valid)) return reply({ error: "RUNTIME_DISABLED" }, 503);
    const service = (options.createService ?? createSupabaseServiceClient)();
    if (!service) return reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
    if (operation === "read") return reply(await settingsView(service, env, canWrite, now, signal));
    if (operation === "history") {
      const base = service.from("ai_runtime_settings_history")
        .select("revision,operation,reason,updated_at,restored_revision,previous_settings,settings");
      const { data, error } = await (before ? base.lt("revision", Number(before)) : base)
        .order("revision", { ascending: false }).limit(PAGE_SIZE + 1).abortSignal(signal).returns<AiSettingsHistoryEntry[]>();
      if (error || !data) return reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
      return reply({ entries: data.slice(0, PAGE_SIZE), nextBefore: data.length > PAGE_SIZE ? data[PAGE_SIZE - 1].revision : null });
    }
    if (!change) return reply({ error: "INVALID_SETTINGS" }, 400);
    let selection;
    if ("restoreRevision" in change) {
      const { data, error } = await service.from("ai_runtime_settings_history").select("settings")
        .eq("revision", change.restoreRevision).abortSignal(signal).maybeSingle();
      if (error) return reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
      if (!data) return reply({ error: "UNKNOWN_REVISION" }, 404);
      const target = aiRuntimeSettingsSchema.safeParse(data.settings);
      if (!target.success) return reply({ error: "INVALID_SETTINGS" }, 400);
      selection = target.data;
    } else {
      selection = change.settings;
    }
    const problem = validateRuntimeSelection(selection, policy, env);
    if (problem) return reply({ error: problem }, 400);
    const { data, error } = await service.rpc("hitown_update_ai_runtime_settings", {
      p_expected_revision: change.expectedRevision,
      p_actor: auth.user.id,
      p_reason: change.reason,
      p_settings: "settings" in change ? change.settings : null,
      p_restore_revision: "restoreRevision" in change ? change.restoreRevision : null,
      p_ceilings: policy.ceilings,
      p_allow_public: policy.publicAllowed,
    }).abortSignal(signal);
    if (error || !data) return reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
    if (data.error === "STALE_REVISION") return reply({ error: data.error }, 409);
    if (data.error === "RATE_LIMITED") return reply({ error: data.error }, 429, { "Retry-After": "60" });
    if (data.error === "UNKNOWN_REVISION") return reply({ error: data.error }, 404);
    if (["INVALID_SETTINGS", "PUBLIC_ACTIVATION_BLOCKED", "DEPLOYMENT_CEILING", "NO_CHANGES"].includes(data.error)) {
      return reply({ error: data.error }, 400);
    }
    const verifiedRevision = revision.safeParse(data.revision);
    return verifiedRevision.success ? reply({ revision: verifiedRevision.data }) : reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
  } catch {
    return reply({ error: "SETTINGS_UNAVAILABLE" }, 503);
  }
}
