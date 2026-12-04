import { z } from "zod";

export const aiQuotaFields = {
  userDailyLimit: "AI_USER_DAILY_LIMIT",
  globalDailyLimit: "AI_GLOBAL_DAILY_LIMIT",
  directUserDailyLimit: "AI_DIRECT_USER_DAILY_LIMIT",
  directGlobalDailyLimit: "AI_DIRECT_GLOBAL_DAILY_LIMIT",
  globalDailyTokenLimit: "AI_GLOBAL_DAILY_TOKEN_LIMIT",
  globalDailySpendCapUsd: "AI_GLOBAL_DAILY_SPEND_CAP_USD",
} as const;

export const runtimeQuotaSchema = z.strictObject({
  userDailyLimit: z.number().int().min(1).max(500),
  globalDailyLimit: z.number().int().min(1).max(50_000),
  directUserDailyLimit: z.number().int().min(1).max(1_000),
  directGlobalDailyLimit: z.number().int().min(1).max(50_000),
  globalDailyTokenLimit: z.number().int().min(1).max(50_000_000),
  globalDailySpendCapUsd: z.number().min(0.000001).max(500).multipleOf(0.000001),
});

export const aiRuntimeSettingsSchema = runtimeQuotaSchema.extend({
  publicEnabled: z.boolean(),
  controlledTesting: z.boolean(),
  modelPaused: z.boolean(),
  provider: z.enum(["deepseek", "openai"]),
  model: z.string().max(60),
}).refine(
  (s) => s.userDailyLimit <= s.globalDailyLimit && s.directUserDailyLimit <= s.directGlobalDailyLimit,
  "A per-account limit cannot exceed its global limit.",
);

export const supportedRuntimeModels = [
  { provider: "deepseek", model: "deepseek-flash" },
  { provider: "openai", model: "gpt-4o-mini" },
] as const;

export type RuntimeQuotas = z.infer<typeof runtimeQuotaSchema>;
export type AiRuntimeSettings = z.infer<typeof aiRuntimeSettingsSchema>;
export type AiSetting = keyof AiRuntimeSettings;
