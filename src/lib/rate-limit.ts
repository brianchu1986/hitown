/**
 * Lightweight sliding-window in-memory rate limiter for consumer sync/auth API endpoints.
 * Safe in both Node.js and Cloudflare Workers isolates (no timers or native modules).
 */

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

export function checkSlidingWindowRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = params.nowMs ?? Date.now();
  const buckets = getBucketMap();

  // Bound map size to avoid memory growth in long-lived isolates
  if (buckets.size > 2000) {
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => now - t < params.windowMs);
      if (fresh.length === 0) buckets.delete(k);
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
