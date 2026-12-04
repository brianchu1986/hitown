import type { User } from "@supabase/supabase-js";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";
import { AiProviderConfigError, resolveAiProviderConfig } from "@/lib/ai/provider";
import {
  hasConfiguredAiTestAllowlist,
  isAiFeatureEnabled,
  resolveAiModelPricing,
  resolveAiUsageLimits,
  type AiUsageEnvLike,
} from "@/lib/ai/usage-controls";
import {
  ADMIN_AI_DETAIL_LIMIT,
  estimateBudget,
  parseAdminAiFilters,
  summarizeDetails,
  type DirectActivity,
  type DirectDay,
  type PaidActivity,
  type PaidDay,
} from "@/lib/ai/admin-metrics";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Vary": "Authorization",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
};

export function isPlatformAiAdmin(user: User, rawAllowlist: string | undefined): boolean {
  const ids = rawAllowlist?.split(",").map((id) => id.trim().toLowerCase()) ?? [];
  return Boolean(
    !user.is_anonymous && user.email && user.email_confirmed_at &&
    ids.length > 0 && ids.every((id) => UUID_PATTERN.test(id)) &&
    ids.includes(user.id.toLowerCase())
  );
}

function getRuntimeStatus(env: AiUsageEnvLike) {
  const publicEnabled = isAiFeatureEnabled(env);
  const controlledTesting = !publicEnabled && hasConfiguredAiTestAllowlist(env);
  const limits = resolveAiUsageLimits(env);
  const status = {
    publicEnabled,
    controlledTesting,
    limits: {
      userDailyLimit: limits.userDailyLimit,
      globalDailyLimit: limits.globalDailyLimit,
      directUserDailyLimit: limits.directUserDailyLimit,
      directGlobalDailyLimit: limits.directGlobalDailyLimit,
      globalDailyTokenLimit: limits.globalDailyTokenLimit,
      globalDailySpendCapUsd: limits.globalDailySpendCapUsd,
    },
  };
  try {
    const { provider, modelName } = resolveAiProviderConfig(env);
    try {
      resolveAiModelPricing(provider, modelName);
      return { ...status, provider, model: modelName, availability: "configured" as const };
    } catch {
      return { ...status, provider, model: modelName, availability: "pricing_unavailable" as const };
    }
  } catch (error) {
    const missingCredentials = error instanceof AiProviderConfigError && error.code === "AI_NOT_CONFIGURED";
    return {
      ...status,
      provider: missingCredentials ? error.provider : null,
      model: null,
      availability: missingCredentials ? "credentials_missing" as const : "invalid" as const,
    };
  }
}

async function loadAiOverview(
  service: NonNullable<ReturnType<typeof createSupabaseServiceClient>>,
  filters: NonNullable<ReturnType<typeof parseAdminAiFilters>>,
  now: Date,
  env: AiUsageEnvLike,
  signal: AbortSignal,
) {
  const { from, through, page } = filters;
  // Daily aggregates are deletion-safe. Never reconstruct actuals from surviving detail.
  const [paid, direct, paidDetail, directDetail] = await Promise.all([
    service.from("ai_discovery_daily_totals")
      .select("usage_date,requests_count,actual_tokens,actual_cost_usd,reserved_tokens,reserved_cost_usd,retained_tokens,retained_cost_usd,completed_count,failed_count,timeout_count,aborted_count,abandoned_count")
      .gte("usage_date", from).lte("usage_date", through).order("usage_date", { ascending: false })
      .limit(30).abortSignal(signal).returns<PaidDay[]>(),
    service.from("ai_discovery_direct_daily_totals").select("usage_date,requests_count")
      .gte("usage_date", from).lte("usage_date", through).order("usage_date", { ascending: false })
      .limit(30).abortSignal(signal).returns<DirectDay[]>(),
    service.from("ai_discovery_usage")
      .select("usage_date,created_at,expires_at,status,provider,model,input_tokens,output_tokens,estimated_cost_usd,tool_calls_count,latency_ms")
      .gte("usage_date", from).lte("usage_date", through).order("usage_date", { ascending: false })
      .order("created_at", { ascending: false }).order("request_id", { ascending: false })
      .limit(ADMIN_AI_DETAIL_LIMIT + 1).abortSignal(signal).returns<PaidActivity[]>(),
    service.from("ai_discovery_direct_usage")
      .select("usage_date,created_at,expires_at,status,tool_calls_count,latency_ms")
      .gte("usage_date", from).lte("usage_date", through).order("usage_date", { ascending: false })
      .order("created_at", { ascending: false }).order("request_id", { ascending: false })
      .limit(ADMIN_AI_DETAIL_LIMIT + 1).abortSignal(signal).returns<DirectActivity[]>(),
  ]);
  if (paid.error || direct.error || paidDetail.error || directDetail.error) {
    throw new Error("AI overview query failed");
  }

  const configuration = getRuntimeStatus(env);
  const { globalDailyTokenLimit, globalDailySpendCapUsd, globalDailyLimit, directGlobalDailyLimit } = configuration.limits;
  const paidToday = paid.data.find((day) => day.usage_date === through);
  const directToday = direct.data.find((day) => day.usage_date === through);
  const todayPaid = paidToday?.requests_count ?? 0;
  const todayDirect = directToday?.requests_count ?? 0;
  const budget = estimateBudget(paidToday ? [paidToday] : [], globalDailyTokenLimit, globalDailySpendCapUsd);
  const summarizePaid = (column: keyof PaidDay & `${string}_count`) =>
    paid.data.reduce((total, day) => total + day[column], 0);
  const daily = Array.from(new Set([...paid.data, ...direct.data].map((day) => day.usage_date)))
    .sort().reverse().map((day) => {
      const model = paid.data.find((row) => row.usage_date === day);
      const catalog = direct.data.find((row) => row.usage_date === day);
      return {
        day,
        modelAdmissions: model?.requests_count ?? 0,
        directAdmissions: catalog?.requests_count ?? 0,
        reportedTokens: model?.actual_tokens ?? 0,
        estimatedCostUsd: model?.actual_cost_usd ?? 0,
      };
    });

  return {
    filters,
    refreshedAt: now.toISOString(),
    configuration,
    today: {
      model: { used: todayPaid, cap: globalDailyLimit, remaining: Math.max(0, globalDailyLimit - todayPaid) },
      direct: { used: todayDirect, cap: directGlobalDailyLimit, remaining: Math.max(0, directGlobalDailyLimit - todayDirect) },
      budget,
    },
    daily,
    totals: {
      modelAdmissions: summarizePaid("requests_count"),
      directAdmissions: direct.data.reduce((total, day) => total + day.requests_count, 0),
      modelStatus: {
        completed: summarizePaid("completed_count"),
        failed: summarizePaid("failed_count"),
        timeout: summarizePaid("timeout_count"),
        aborted: summarizePaid("aborted_count"),
        abandoned: summarizePaid("abandoned_count"),
      },
    },
    ...summarizeDetails(paidDetail.data, directDetail.data, now, page),
  };
}

export type AdminAiOverview = Awaited<ReturnType<typeof loadAiOverview>>;

export async function handleAdminAiOverview(request: Request, options: {
  env?: AiUsageEnvLike;
  now?: Date;
  authenticate?: typeof authenticateConsumerRequest;
  createService?: typeof createSupabaseServiceClient;
} = {}): Promise<Response> {
  const errorResponse = (status: number, error: string) =>
    Response.json({ error }, { status, headers: PRIVATE_HEADERS });
  const env = options.env ?? process.env;
  try {
    const auth = await (options.authenticate ?? authenticateConsumerRequest)(request);
    if (!auth) return errorResponse(401, "AUTHENTICATION_REQUIRED");
    if (!isPlatformAiAdmin(auth.user, env.HITOWN_PLATFORM_ADMIN_USER_IDS)) {
      return errorResponse(403, "ACCESS_DENIED");
    }
    const now = options.now ?? new Date();
    const filters = parseAdminAiFilters(request.url, now);
    if (!filters) return errorResponse(400, "INVALID_FILTERS");

    const service = (options.createService ?? createSupabaseServiceClient)();
    if (!service) return errorResponse(503, "TELEMETRY_UNAVAILABLE");
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
    const overview = await loadAiOverview(service, filters, now, env, signal);
    return Response.json(overview, { headers: PRIVATE_HEADERS });
  } catch {
    return errorResponse(503, "TELEMETRY_UNAVAILABLE");
  }
}
