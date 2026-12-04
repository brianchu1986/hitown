import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { AiProviderConfigError, resolveAiProviderConfig } from "@/lib/ai/provider";
import {
  DEFAULT_DIRECT_GLOBAL_DAILY_LIMIT, DEFAULT_DIRECT_USER_DAILY_LIMIT, DEFAULT_GLOBAL_DAILY_LIMIT,
  DEFAULT_GLOBAL_DAILY_SPEND_CAP_USD, DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT, DEFAULT_USER_DAILY_LIMIT,
  hasConfiguredAiTestAllowlist, isAiFeatureEnabled, resolveAiModelPricing, resolveAiUsageLimits,
  type AiUsageEnvLike,
} from "@/lib/ai/usage-controls";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  aiQuotaFields, aiRuntimeSettingsSchema, runtimeQuotaSchema, supportedRuntimeModels,
  type AiRuntimeSettings, type RuntimeQuotas,
} from "@/lib/ai/runtime-settings-schema";

const pilotCeilings: RuntimeQuotas = {
  userDailyLimit: DEFAULT_USER_DAILY_LIMIT,
  globalDailyLimit: DEFAULT_GLOBAL_DAILY_LIMIT,
  directUserDailyLimit: DEFAULT_DIRECT_USER_DAILY_LIMIT,
  directGlobalDailyLimit: DEFAULT_DIRECT_GLOBAL_DAILY_LIMIT,
  globalDailyTokenLimit: DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT,
  globalDailySpendCapUsd: DEFAULT_GLOBAL_DAILY_SPEND_CAP_USD,
};
const quotaKeys = Object.keys(aiQuotaFields) as (keyof RuntimeQuotas)[];
const isTrue = (value?: string) => value?.trim().toLowerCase() === "true";

export function deploymentAiPolicy(env: AiUsageEnvLike = process.env) {
  const values = quotaKeys.map((key) => {
    const raw = env[aiQuotaFields[key]];
    return [key, raw === undefined ? pilotCeilings[key] : /^\d+(?:\.\d{1,6})?$/.test(raw.trim()) ? Number(raw) : NaN];
  });
  const ceilings = runtimeQuotaSchema.safeParse(Object.fromEntries(values));
  const runtime = env.HITOWN_AI_RUNTIME_SETTINGS_ENABLED?.trim().toLowerCase();
  return {
    runtimeEnabled: runtime !== undefined && runtime !== "" && runtime !== "false",
    valid: ceilings.success && (runtime === undefined || runtime === "" || runtime === "true" || runtime === "false"),
    ceilings: ceilings.success ? ceilings.data : pilotCeilings,
    emergencyStop: isTrue(env.HITOWN_AI_MODEL_EMERGENCY_STOP),
    publicAllowed: isAiFeatureEnabled(env) && isTrue(env.HITOWN_AI_ALLOW_PUBLIC_ACTIVATION),
    publicDeploymentEnabled: isAiFeatureEnabled(env),
    pilotConfigured: hasConfiguredAiTestAllowlist(env),
  };
}

export function runtimeProviderEnv(settings: Pick<AiRuntimeSettings, "provider" | "model">, env: AiUsageEnvLike) {
  return {
    ...env, AI_PROVIDER: settings.provider,
    ...(settings.provider === "deepseek" ? { DEEPSEEK_MODEL: settings.model } : { OPENAI_MODEL: settings.model }),
  };
}

export function validateRuntimeSelection(settings: AiRuntimeSettings, policy: ReturnType<typeof deploymentAiPolicy>, env: AiUsageEnvLike) {
  if (!policy.valid) return "INVALID_DEPLOYMENT_POLICY";
  if (settings.publicEnabled && !policy.publicAllowed) return "PUBLIC_ACTIVATION_BLOCKED";
  if (quotaKeys.some((key) => settings[key] > policy.ceilings[key])) return "DEPLOYMENT_CEILING";
  if (!supportedRuntimeModels.some(({ provider, model }) => provider === settings.provider && model === settings.model)) {
    return "UNSUPPORTED_MODEL";
  }
  try {
    resolveAiModelPricing(settings.provider, settings.model);
    resolveAiProviderConfig(runtimeProviderEnv(settings, env));
  } catch (error) {
    return error instanceof AiProviderConfigError ? "PROVIDER_CREDENTIALS_MISSING" : "MODEL_PRICING_UNAVAILABLE";
  }
  return null;
}

export const runtimeRowSchema = z.object({
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  settings: aiRuntimeSettingsSchema,
  updated_at: z.iso.datetime({ offset: true }),
});

export async function readAiRuntimeRow(service: SupabaseClient, signal?: AbortSignal) {
  const query = service.from("ai_runtime_settings").select("revision,settings,updated_at").eq("singleton", true);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  const row = runtimeRowSchema.safeParse(data);
  if (error || !row.success) throw new Error("Runtime settings unavailable");
  return row.data;
}

export async function resolveEffectiveAiSettings(env: AiUsageEnvLike = process.env, options: {
  service?: SupabaseClient | null; signal?: AbortSignal;
} = {}) {
  const policy = deploymentAiPolicy(env);
  let row: Awaited<ReturnType<typeof readAiRuntimeRow>> | null = null;
  if (policy.runtimeEnabled && policy.valid) {
    const service = "service" in options ? options.service : createSupabaseServiceClient();
    const signal = AbortSignal.any([options.signal ?? new AbortController().signal, AbortSignal.timeout(4_000)]);
    if (service) row = await readAiRuntimeRow(service, signal).catch(() => null);
  }
  const approved = row && supportedRuntimeModels.some(({ provider, model }) =>
    provider === row.settings.provider && model === row.settings.model);
  const available = policy.valid && (!policy.runtimeEnabled || Boolean(approved));
  const selected = available ? row?.settings : undefined;
  const providerEnv = selected ? runtimeProviderEnv(selected, env) : env;
  const baseLimits = resolveAiUsageLimits(env);
  const limits = { ...baseLimits };
  for (const key of quotaKeys) {
    limits[key] = !available ? 0 : Math.min(selected?.[key] ?? baseLimits[key], policy.ceilings[key]);
  }
  let provider: "deepseek" | "openai" | null = selected?.provider ?? null;
  let model: string | null = selected?.model ?? null;
  let availability: "configured" | "credentials_missing" | "pricing_unavailable" | "invalid" = "invalid";
  if (available) {
    try {
      const config = resolveAiProviderConfig(providerEnv);
      provider = config.provider;
      model = config.modelName;
      resolveAiModelPricing(provider, model);
      availability = "configured";
    } catch (error) {
      if (error instanceof AiProviderConfigError && error.code === "AI_NOT_CONFIGURED") {
        provider = error.provider;
        availability = "credentials_missing";
      } else if (provider && model) {
        availability = "pricing_unavailable";
      }
    }
  }

  const publicEnabled = available && (policy.runtimeEnabled
    ? policy.publicAllowed && selected?.publicEnabled === true : policy.publicDeploymentEnabled);
  const controlledTesting = available && !publicEnabled && policy.pilotConfigured &&
    (!policy.runtimeEnabled || selected?.controlledTesting === true);
  const pauseReason = policy.emergencyStop ? "deployment" as const
    : !available ? "unavailable" as const
    : selected?.modelPaused ? "runtime" as const
    : policy.runtimeEnabled && availability !== "configured" ? "unavailable" as const
    : null;
  return {
    policy, row, available, providerEnv, limits, publicEnabled, controlledTesting,
    pauseReason, provider, model, availability,
  };
}
