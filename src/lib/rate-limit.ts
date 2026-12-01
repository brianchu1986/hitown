/**
 * Lightweight bounded sliding-window in-memory rate limiter for consumer sync/auth API endpoints.
 * Safe in both Node.js and Cloudflare Workers isolates (no timers or native modules).
 * Enforces a hard upper bound on tracked bucket keys so high-cardinality floods cannot grow memory.
 */

export const MAX_RATE_LIMIT_BUCKETS = 2000;

interface WindowBucket {
  timestamps: number[];
}

const globalRateLimiter = globalThis as unknown as {
  __hitownRateLimits?: Map<string, WindowBucket>;
};

function getBucketMap(): Map<string, WindowBucket> {
  if (!globalRateLimiter.__hitownRateLimits) {
    globalRateLimiter.__hitownRateLimits = new Map();
  }
  return globalRateLimiter.__hitownRateLimits;
}

/**
 * Extracts a bounded client IP key from Cloudflare / proxy headers for IP rate limiting.
 */
export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp && cfIp.length <= 64) return cfIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length <= 64) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 64) return realIp;

  return "unknown";
}

export function checkSlidingWindowRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = params.nowMs ?? Date.now();
  const buckets = getBucketMap();

  // Bound map size strictly: first prune expired buckets, then evict oldest FIFO if still over cap
  if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => now - t < params.windowMs);
      if (fresh.length === 0) buckets.delete(k);
    }
    while (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  const existing = buckets.get(params.key)?.timestamps ?? [];
  const active = existing.filter((t) => now - t < params.windowMs);

  if (active.length >= params.limit) {
    const oldest = active[0] ?? now;
    const retryMs = Math.max(1000, params.windowMs - (now - oldest));
    buckets.set(params.key, { timestamps: active });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryMs / 1000),
    };
  }

  active.push(now);
  buckets.set(params.key, { timestamps: active });
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - active.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitsForTests(): void {
  globalRateLimiter.__hitownRateLimits?.clear();
}
