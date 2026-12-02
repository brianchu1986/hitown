import { NextRequest, NextResponse } from "next/server";
import { MaxTurnsExceededError, ModelTimeoutError } from "@openai/agents";
import { z } from "zod";
import { runHiTownDiscoveryAgent } from "@/lib/ai/discovery-agent";
import { AiProviderConfigError } from "@/lib/ai/provider";
import type { AiDiscoveryErrorResponse } from "@/lib/ai/types";
import { extractClientIp } from "@/lib/rate-limit";

const AI_RATE_LIMIT_WINDOW_MS = 60_000;
const AI_RATE_LIMIT_MAX_REQUESTS = 20;
const AI_RATE_LIMIT_MAX_BUCKETS = 2_000;

const aiRateLimitBuckets = new Map<string, { count: number; resetAtMs: number }>();

function checkAiRateLimit(ipKey: string, nowMs: number = Date.now()): boolean {
  // Evict expired entries when map grows large to keep memory strictly bounded
  if (aiRateLimitBuckets.size >= AI_RATE_LIMIT_MAX_BUCKETS) {
    for (const [k, bucket] of aiRateLimitBuckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        aiRateLimitBuckets.delete(k);
      }
    }
    if (aiRateLimitBuckets.size >= AI_RATE_LIMIT_MAX_BUCKETS) {
      const oldestKey = aiRateLimitBuckets.keys().next().value;
      if (oldestKey) aiRateLimitBuckets.delete(oldestKey);
    }
  }

  const existing = aiRateLimitBuckets.get(ipKey);
  if (!existing || existing.resetAtMs <= nowMs) {
    aiRateLimitBuckets.set(ipKey, { count: 1, resetAtMs: nowMs + AI_RATE_LIMIT_WINDOW_MS });
    return true;
  }

  if (existing.count >= AI_RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }

  existing.count += 1;
  return true;
}

const DiscoverRequestSchema = z.object({
  prompt: z.string().trim().min(1, "Please enter a question.").max(500),
  townId: z.string().trim().min(1).max(80).default("batu_pahat"),
  locale: z.enum(["en", "bm", "zh"]).default("en"),
  budgetMaxRm: z.number().positive().max(1000).nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(600),
      })
    )
    .max(12)
    .optional(),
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
  payload: AiDiscoveryErrorResponse["error"]
): NextResponse<AiDiscoveryErrorResponse> {
  return NextResponse.json(
    { ok: false, error: payload },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  const clientIp = extractClientIp(request);
  if (!checkAiRateLimit(`ai_discover:${clientIp}`)) {
    return errorJson(429, {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many AI discovery requests right now. Please wait a moment and try again.",
      retryable: true,
    });
  }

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

  try {
    const result = await runHiTownDiscoveryAgent(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (request.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return errorJson(499, {
        code: "REQUEST_ABORTED",
        message: "Discovery request was cancelled.",
        retryable: true,
      });
    }

    if (err instanceof AiProviderConfigError) {
      return errorJson(503, {
        code: "AI_NOT_CONFIGURED",
        message: "Hi!Town AI discovery is currently unavailable. You can still browse all local shops in Explore.",
        retryable: false,
        provider: err.provider,
      });
    }

    if (err instanceof ModelTimeoutError) {
      return errorJson(504, {
        code: "AI_TIMEOUT",
        message: "Hi!Town AI took too long to respond. Please try again.",
        retryable: true,
      });
    }

    if (err instanceof MaxTurnsExceededError) {
      return errorJson(502, {
        code: "AI_PROVIDER_ERROR",
        message: "Hi!Town AI could not complete that search in time. Try a shorter or more specific question.",
        retryable: true,
      });
    }

    // Never leak provider API keys or raw internal error payloads to the browser
    console.error(
      JSON.stringify({
        event: "hitown_ai_discover_failed",
        errorName: err instanceof Error ? err.name : "UnknownError",
        message: err instanceof Error ? err.message.slice(0, 200) : "Unknown AI error",
      })
    );

    return errorJson(502, {
      code: "AI_PROVIDER_ERROR",
      message: "Hi!Town AI is temporarily unavailable. Please try again or browse Explore.",
      retryable: true,
    });
  }
}
