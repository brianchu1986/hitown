import {
  buildCanonicalString,
  constantTimeEqualString,
  extractAndValidateRawQuery,
  hexToBytes,
  hmacSha256Hex,
  isTimestampWithinTolerance,
  isValidCanonicalTimestamp,
  isValidKeyId,
  isValidLowercaseUuidV4,
  sha256Hex,
  verifyHmacSignatureHeader,
} from "./crypto.ts";

export interface Env {
  NIAGA_AI_BASE_URL: string;
  HITOWN_WEBHOOK_SYNC_URL: string;
  TIMESTAMP_TOLERANCE_SECONDS?: string;
  OUTBOUND_KEY_ID: string;
  EXPECTED_NIAGA_KEY_ID?: string;

  NONCE_STORE: KVNamespace;

  NIAGA_API_KEY: string;
  NIAGA_SIGNING_KEY_HEX: string;
  NIAGA_WEBHOOK_SECRET: string;
  HITOWN_INTERNAL_WEBHOOK_TOKEN: string;
  HITOWN_GATEWAY_AUTH_TOKEN?: string;
}

export const MAX_INQUIRY_BODY_BYTES = 32 * 1024; // 32 KiB
export const MAX_WEBHOOK_BODY_BYTES = 4 * 1024; // 4 KiB
const DEFAULT_TOLERANCE_SECONDS = 300;
const EVENT_DEDUP_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Rate limit thresholds (per minute)
export const RATE_LIMITS = {
  preAuthPerSource: 120,
  discoveryPerPrincipal: 60,
  catalogPerPrincipal: 120,
  inquiryCreatePerPrincipal: 30,
  inquiryCreatePerOutlet: 10,
  inquiryStatusPerPrincipal: 120,
} as const;

const MARKETPLACE_CONFIG_PATH = /^\/v1\/hitown\/marketplace-config$/;
const EVENTS_PATH = /^\/v1\/hitown\/events$/;
const EVENT_DETAIL_PATH = /^\/v1\/hitown\/events\/([^/]+)$/;
const MERCHANTS_PATH = /^\/v1\/hitown\/merchants$/;
const MERCHANT_CATALOG_PATH = /^\/v1\/hitown\/merchants\/([^/]+)\/catalog$/;
const INQUIRIES_PATH = /^\/v1\/hitown\/inquiries$/;
const INQUIRY_STATUS_PATH = /^\/v1\/hitown\/inquiries\/([^/]+)\/status$/;
const WEBHOOK_PATH = "/webhooks/niaga-ai/inquiry-status";

const EVENT_ID_PATTERN = /^evt_[A-Za-z0-9_-]{1,76}$/;
const TOWN_ID_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

const ALLOWED_QUERY_MARKETPLACE_CONFIG = new Set(["state", "limit", "cursor"]);
const ALLOWED_QUERY_EVENTS = new Set([
  "town",
  "category",
  "from",
  "to",
  "upcoming",
  "q",
  "limit",
  "cursor",
]);
const ALLOWED_QUERY_DISCOVERY = new Set(["town", "limit", "cursor"]);
const ALLOWED_QUERY_CATALOG = new Set(["outlet_id", "limit", "cursor"]);
const ALLOWED_QUERY_NONE = new Set<string>();

function v11ErrorResponse(
  status: number,
  code: string,
  message: string,
  options?: {
    retryable?: boolean;
    details?: Record<string, unknown>;
    requestId?: string;
    headers?: Record<string, string>;
  }
): Response {
  const requestId = options?.requestId || crypto.randomUUID();
  const errorBody: Record<string, unknown> = {
    code,
    message,
    retryable: options?.retryable ?? (status === 429 || status === 502 || status === 503 || status === 504),
  };
  if (options?.details) {
    errorBody.details = options.details;
  }

  return new Response(
    JSON.stringify({
      error: errorBody,
      request_id: requestId,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        ...(options?.headers || {}),
      },
    }
  );
}

function getToleranceSeconds(env: Env): number {
  const parsed = Number.parseInt(env.TIMESTAMP_TOLERANCE_SECONDS || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TOLERANCE_SECONDS;
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

function getSourceIdentifier(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "unknown";
}

type RateLimitOutcome =
  | { ok: true; remaining: number }
  | { ok: false; status: 429; retryAfterSeconds: number }
  | { ok: false; status: 503 };

/**
 * Fixed-minute window rate limiter backed by NONCE_STORE KV.
 * Fails closed with 503 if KV throws or is unavailable.
 */
async function checkRateLimit(
  kv: KVNamespace,
  bucket: string,
  limitPerMinute: number,
  nowMs: number = Date.now()
): Promise<RateLimitOutcome> {
  const minuteBucket = Math.floor(nowMs / 60_000);
  const secondsIntoMinute = Math.floor((nowMs % 60_000) / 1000);
  const retryAfterSeconds = Math.max(1, 60 - secondsIntoMinute);
  const key = `rl:${bucket}:${minuteBucket}`;

  try {
    const raw = await kv.get(key);
    const current = raw ? Number.parseInt(raw, 10) : 0;
    const safeCurrent = Number.isFinite(current) && current >= 0 ? current : 0;
    if (safeCurrent >= limitPerMinute) {
      return { ok: false, status: 429, retryAfterSeconds };
    }
    await kv.put(key, String(safeCurrent + 1), { expirationTtl: 120 });
    return { ok: true, remaining: Math.max(0, limitPerMinute - safeCurrent - 1) };
  } catch {
    return { ok: false, status: 503 };
  }
}

function rateLimitFailureResponse(
  outcome: Exclude<RateLimitOutcome, { ok: true }>,
  requestId: string
): Response {
  if (outcome.status === 503) {
    return v11ErrorResponse(
      503,
      "TEMPORARILY_UNAVAILABLE",
      "Rate-limit storage is temporarily unavailable.",
      {
        retryable: true,
        requestId,
        headers: { "Retry-After": "30" },
      }
    );
  }
  return v11ErrorResponse(429, "RATE_LIMIT_EXCEEDED", "Rate limit exceeded. Please retry later.", {
    retryable: true,
    requestId,
    headers: { "Retry-After": String(outcome.retryAfterSeconds) },
  });
}

/**
 * Streams and bounds raw request body bytes so chunked bodies cannot bypass maxBytes.
 */
async function readBoundedRawBody(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: "too_large" }> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore stream cancel error
        }
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

async function verifyInternalCaller(request: Request, env: Env): Promise<boolean> {
  const expectedToken = env.HITOWN_GATEWAY_AUTH_TOKEN;
  if (!expectedToken) return false;
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const providedToken = authHeader.slice("Bearer ".length).trim();
  return constantTimeEqualString(expectedToken, providedToken);
}

/**
 * Checks and records a nonce in NONCE_STORE.
 * Returns 409 REPLAY_DETECTED on replay, or 503 TEMPORARILY_UNAVAILABLE on KV failure (fail-closed).
 */
async function consumeNonce(
  kv: KVNamespace,
  scope: string,
  keyId: string,
  nonce: string,
  toleranceSec: number
): Promise<{ ok: true } | { ok: false; status: 409 | 503 }> {
  const nonceKey = `nonce:${scope}:${keyId}:${nonce}`;
  try {
    const existing = await kv.get(nonceKey);
    if (existing !== null) {
      return { ok: false, status: 409 };
    }
    await kv.put(nonceKey, "1", { expirationTtl: Math.max(600, toleranceSec * 2) });
    return { ok: true };
  } catch {
    return { ok: false, status: 503 };
  }
}

async function fetchWithoutRedirect(url: string, init: RequestInit): Promise<Response> {
  // Workers supports manual redirects. Reject them before handling any upstream response.
  const response = await fetch(url, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    await response.body?.cancel();
    throw new Error("Unexpected upstream redirect.");
  }
  return response;
}

interface ProxyRouteConfig {
  kind:
    | "marketplace_config"
    | "events_list"
    | "event_detail"
    | "discovery"
    | "catalog"
    | "inquiry_create"
    | "inquiry_status";
  allowedQueryKeys: ReadonlySet<string>;
  requireTownQuery?: boolean;
  validateEventId?: string;
  requireIdempotencyKey: boolean;
  hasBody: boolean;
  principalRateLimit: number;
}

async function proxyToNiagaAI(
  request: Request,
  env: Env,
  config: ProxyRouteConfig,
  requestId: string
): Promise<Response> {
  // 1. Pre-auth per-source rate limit (120/min)
  const sourceLimit = await checkRateLimit(
    env.NONCE_STORE,
    `src:${getSourceIdentifier(request)}`,
    RATE_LIMITS.preAuthPerSource
  );
  if (!sourceLimit.ok) {
    return rateLimitFailureResponse(sourceLimit, requestId);
  }

  // 2. Internal caller auth check
  if (!(await verifyInternalCaller(request, env))) {
    console.warn(JSON.stringify({ event: "gateway_auth_failed", route: config.kind, request_id: requestId }));
    return v11ErrorResponse(401, "UNAUTHORIZED", "Unauthorized gateway caller.", {
      retryable: false,
      requestId,
    });
  }

  const signingKey = hexToBytes(env.NIAGA_SIGNING_KEY_HEX || "");
  if (!env.NIAGA_AI_BASE_URL || !env.NIAGA_API_KEY || signingKey?.length !== 32) {
    console.error(JSON.stringify({ event: "gateway_misconfigured", request_id: requestId }));
    return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Bridge credentials are not configured.", {
      retryable: true,
      requestId,
      headers: { "Retry-After": "30" },
    });
  }

  const outboundKeyId = env.OUTBOUND_KEY_ID;
  if (!isValidKeyId(outboundKeyId)) {
    return v11ErrorResponse(500, "INTERNAL_ERROR", "Invalid configured OUTBOUND_KEY_ID.", {
      retryable: false,
      requestId,
    });
  }

  if (config.validateEventId !== undefined && !EVENT_ID_PATTERN.test(config.validateEventId)) {
    return v11ErrorResponse(
      400,
      "INVALID_REQUEST",
      "Event ID must match evt_[A-Za-z0-9_-]+ (max 80 chars).",
      {
        retryable: false,
        requestId,
      }
    );
  }

  // 3. Validate raw query string (no bare ?, no duplicate decoded keys, no unsupported keys)
  const queryCheck = extractAndValidateRawQuery(request.url, config.allowedQueryKeys);
  if (!queryCheck.ok) {
    return v11ErrorResponse(400, queryCheck.code, queryCheck.message, {
      retryable: false,
      requestId,
    });
  }

  if (config.requireTownQuery) {
    const parsedUrl = new URL(request.url);
    const townParam = parsedUrl.searchParams.get("town");
    if (!townParam || townParam.length > 60 || !TOWN_ID_PATTERN.test(townParam)) {
      return v11ErrorResponse(
        400,
        "INVALID_REQUEST",
        "Query parameter 'town' is required and must be a valid canonical town ID.",
        {
          retryable: false,
          requestId,
        }
      );
    }
  }

  // 4. Optional inbound nonce replay check if caller supplies X-HiTown-Nonce on signed caller requests
  const callerNonce = request.headers.get("X-HiTown-Nonce");
  if (callerNonce !== null) {
    if (!isValidLowercaseUuidV4(callerNonce)) {
      return v11ErrorResponse(400, "INVALID_NONCE", "X-HiTown-Nonce must be a lowercase UUIDv4.", {
        retryable: false,
        requestId,
      });
    }
    const nonceRes = await consumeNonce(
      env.NONCE_STORE,
      "outbound",
      outboundKeyId,
      callerNonce,
      getToleranceSeconds(env)
    );
    if (!nonceRes.ok) {
      if (nonceRes.status === 409) {
        return v11ErrorResponse(409, "REPLAY_DETECTED", "Request nonce has already been used.", {
          retryable: false,
          requestId,
        });
      }
      return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Nonce storage is unavailable.", {
        retryable: true,
        requestId,
        headers: { "Retry-After": "30" },
      });
    }
  }

  // 5. Per-principal rate limit
  const principalLimit = await checkRateLimit(
    env.NONCE_STORE,
    `principal:${outboundKeyId}:${config.kind}`,
    config.principalRateLimit
  );
  if (!principalLimit.ok) {
    return rateLimitFailureResponse(principalLimit, requestId);
  }

  // 6. Content-Type, Idempotency-Key & Body size enforcement on inquiry creation
  let idempotencyKey = "";
  let rawBodyBytes: Uint8Array = new Uint8Array(0);

  if (config.requireIdempotencyKey) {
    const rawIdem = request.headers.get("Idempotency-Key");
    if (!isValidLowercaseUuidV4(rawIdem)) {
      return v11ErrorResponse(
        400,
        "INVALID_IDEMPOTENCY_KEY",
        "Idempotency-Key header is required and must be a lowercase RFC UUIDv4.",
        { retryable: false, requestId }
      );
    }
    idempotencyKey = rawIdem;
  }

  if (config.hasBody) {
    if (!isJsonContentType(request.headers.get("Content-Type"))) {
      return v11ErrorResponse(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Content-Type must be application/json.",
        { retryable: false, requestId }
      );
    }

    const bodyRead = await readBoundedRawBody(request, MAX_INQUIRY_BODY_BYTES);
    if (!bodyRead.ok) {
      return v11ErrorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        `Inquiry payload exceeds maximum size of ${MAX_INQUIRY_BODY_BYTES} bytes.`,
        { retryable: false, requestId }
      );
    }
    rawBodyBytes = bodyRead.bytes;

    // Enforce per-outlet inquiry create rate limit (10/min) without logging payload
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(rawBodyBytes));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const outletId = (parsed as Record<string, unknown>).outlet_id;
        if (typeof outletId === "string" && outletId.trim().length > 0) {
          const outletLimit = await checkRateLimit(
            env.NONCE_STORE,
            `outlet:${outletId.trim()}`,
            RATE_LIMITS.inquiryCreatePerOutlet
          );
          if (!outletLimit.ok) {
            return rateLimitFailureResponse(outletLimit, requestId);
          }
        }
      }
    } catch {
      return v11ErrorResponse(400, "INVALID_JSON", "Malformed JSON inquiry payload.", {
        retryable: false,
        requestId,
      });
    }
  }

  // 7. Build canonical v1.1 signature over exact path, raw query, and raw body bytes
  const url = new URL(request.url);
  const requestPath = url.pathname;
  const method = request.method.toUpperCase();
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomUUID().toLowerCase();

  const bodyHashHex = await sha256Hex(rawBodyBytes);
  const canonical = buildCanonicalString({
    method,
    path: requestPath,
    rawQueryString: queryCheck.rawQueryString,
    timestamp,
    nonce,
    keyId: outboundKeyId,
    idempotencyKeyOrEventId: idempotencyKey,
    sha256RawBodyHex: bodyHashHex,
  });
  const signatureHex = await hmacSha256Hex(signingKey, canonical);

  const baseUrl = env.NIAGA_AI_BASE_URL.replace(/\/+$/, "");
  const upstreamUrl = queryCheck.rawQueryString
    ? `${baseUrl}${requestPath}?${queryCheck.rawQueryString}`
    : `${baseUrl}${requestPath}`;

  const upstreamHeaders = new Headers();
  upstreamHeaders.set("Authorization", `Bearer ${env.NIAGA_API_KEY}`);
  upstreamHeaders.set("X-Key-Id", outboundKeyId);
  upstreamHeaders.set("X-HiTown-Timestamp", timestamp);
  upstreamHeaders.set("X-HiTown-Nonce", nonce);
  upstreamHeaders.set("X-HiTown-Signature", `sha256=${signatureHex}`);
  upstreamHeaders.set("Content-Type", "application/json");
  if (idempotencyKey) {
    upstreamHeaders.set("Idempotency-Key", idempotencyKey);
  }
  const ifNoneMatch = request.headers.get("If-None-Match");
  if (
    ifNoneMatch &&
    (config.kind === "catalog" ||
      config.kind === "marketplace_config" ||
      config.kind === "events_list" ||
      config.kind === "event_detail")
  ) {
    upstreamHeaders.set("If-None-Match", ifNoneMatch);
  }

  try {
    const upstreamRes = await fetchWithoutRedirect(upstreamUrl, {
      method,
      headers: upstreamHeaders,
      body: config.hasBody ? rawBodyBytes : undefined,
    });

    console.info(
      JSON.stringify({
        event: "niaga_proxy_completed",
        route: config.kind,
        status: upstreamRes.status,
        request_id: requestId,
      })
    );

    const responseHeaders = new Headers();
    const preservesCacheControl =
      config.kind === "marketplace_config" ||
      config.kind === "events_list" ||
      config.kind === "event_detail";
    const upstreamCacheControl = preservesCacheControl
      ? upstreamRes.headers.get("Cache-Control")
      : null;
    responseHeaders.set("Cache-Control", upstreamCacheControl || "no-store");
    responseHeaders.set("X-Request-Id", requestId);

    const contentType = upstreamRes.headers.get("Content-Type");
    if (contentType) {
      responseHeaders.set("Content-Type", contentType);
    } else if (upstreamRes.status !== 204 && upstreamRes.status !== 304) {
      responseHeaders.set("Content-Type", "application/json; charset=utf-8");
    }

    const etag = upstreamRes.headers.get("ETag");
    if (etag) responseHeaders.set("ETag", etag);

    const retryAfter = upstreamRes.headers.get("Retry-After");
    if (retryAfter && (upstreamRes.status === 429 || upstreamRes.status === 503)) {
      responseHeaders.set("Retry-After", retryAfter);
    }

    const upstreamReqId = upstreamRes.headers.get("X-Request-Id");
    if (upstreamReqId) {
      responseHeaders.set("X-Upstream-Request-Id", upstreamReqId);
    }

    return new Response(
      upstreamRes.status === 204 || upstreamRes.status === 304 ? null : upstreamRes.body,
      {
        status: upstreamRes.status,
        headers: responseHeaders,
      }
    );
  } catch {
    console.error(
      JSON.stringify({
        event: "niaga_proxy_network_error",
        route: config.kind,
        request_id: requestId,
      })
    );
    return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Unable to reach Niaga AI upstream.", {
      retryable: true,
      requestId,
      headers: { "Retry-After": "15" },
    });
  }
}

/**
 * Inbound Webhook Receiver: POST /webhooks/niaga-ai/inquiry-status
 */
async function handleNiagaWebhook(
  request: Request,
  env: Env,
  requestId: string
): Promise<Response> {
  // 1. Pre-auth per-source rate limit (120/min, fail-closed 503)
  const sourceLimit = await checkRateLimit(
    env.NONCE_STORE,
    `src:${getSourceIdentifier(request)}`,
    RATE_LIMITS.preAuthPerSource
  );
  if (!sourceLimit.ok) {
    return rateLimitFailureResponse(sourceLimit, requestId);
  }

  if (!env.NIAGA_WEBHOOK_SECRET || !env.HITOWN_WEBHOOK_SYNC_URL || !env.HITOWN_INTERNAL_WEBHOOK_TOKEN) {
    console.error(JSON.stringify({ event: "webhook_misconfigured", request_id: requestId }));
    return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Webhook receiver is not configured.", {
      retryable: true,
      requestId,
      headers: { "Retry-After": "30" },
    });
  }

  // 2. Reject unsupported query params / bare `?`
  const queryCheck = extractAndValidateRawQuery(request.url, ALLOWED_QUERY_NONE);
  if (!queryCheck.ok) {
    return v11ErrorResponse(400, queryCheck.code, queryCheck.message, {
      retryable: false,
      requestId,
    });
  }

  // 3. Enforce Content-Type & <= 4 KiB raw body limit
  if (!isJsonContentType(request.headers.get("Content-Type"))) {
    return v11ErrorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json.", {
      retryable: false,
      requestId,
    });
  }

  const bodyRead = await readBoundedRawBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (!bodyRead.ok) {
    return v11ErrorResponse(
      413,
      "PAYLOAD_TOO_LARGE",
      `Webhook body exceeds maximum size of ${MAX_WEBHOOK_BODY_BYTES} bytes.`,
      { retryable: false, requestId }
    );
  }
  const rawBodyBytes = bodyRead.bytes;

  // 4. Strict header format validation (no whitespace tolerance on canonical auth headers)
  const keyId = request.headers.get("X-Key-Id");
  const timestamp = request.headers.get("X-Niaga-Timestamp");
  const nonce = request.headers.get("X-Niaga-Nonce");
  const signatureHeader = request.headers.get("X-Niaga-Signature");
  const headerEventId = request.headers.get("X-Event-Id");

  if (!isValidKeyId(keyId)) {
    return v11ErrorResponse(401, "INVALID_KEY_ID", "X-Key-Id must be 1-64 [A-Za-z0-9_-] characters.", {
      retryable: false,
      requestId,
    });
  }
  if (env.EXPECTED_NIAGA_KEY_ID && !(await constantTimeEqualString(env.EXPECTED_NIAGA_KEY_ID, keyId))) {
    console.warn(JSON.stringify({ event: "webhook_invalid_key_id", request_id: requestId }));
    return v11ErrorResponse(401, "INVALID_KEY_ID", "Unrecognized key ID.", {
      retryable: false,
      requestId,
    });
  }

  if (!isValidCanonicalTimestamp(timestamp)) {
    return v11ErrorResponse(
      401,
      "INVALID_TIMESTAMP",
      "X-Niaga-Timestamp must be canonical 10-digit Unix seconds.",
      { retryable: false, requestId }
    );
  }

  const toleranceSec = getToleranceSeconds(env);
  if (!isTimestampWithinTolerance(timestamp, toleranceSec)) {
    console.warn(JSON.stringify({ event: "webhook_timestamp_expired", request_id: requestId }));
    return v11ErrorResponse(
      401,
      "TIMESTAMP_EXPIRED",
      "Webhook timestamp outside +/-300s drift window.",
      { retryable: false, requestId }
    );
  }

  if (!isValidLowercaseUuidV4(nonce)) {
    return v11ErrorResponse(
      401,
      "INVALID_NONCE",
      "X-Niaga-Nonce must be a lowercase RFC UUIDv4.",
      { retryable: false, requestId }
    );
  }

  if (!headerEventId || headerEventId.trim() !== headerEventId || headerEventId.length > 128) {
    return v11ErrorResponse(
      400,
      "MISSING_EVENT_ID",
      "X-Event-Id header is required on webhook requests.",
      { retryable: false, requestId }
    );
  }

  // 5. Constant-time HMAC-SHA256 verification (X-Event-Id in slot 7, exact raw body bytes in slot 8)
  const url = new URL(request.url);
  const bodyHashHex = await sha256Hex(rawBodyBytes);
  const canonical = buildCanonicalString({
    method: "POST",
    path: url.pathname,
    rawQueryString: queryCheck.rawQueryString,
    timestamp,
    nonce,
    keyId,
    idempotencyKeyOrEventId: headerEventId,
    sha256RawBodyHex: bodyHashHex,
  });

  const sigValid = await verifyHmacSignatureHeader(
    env.NIAGA_WEBHOOK_SECRET,
    canonical,
    signatureHeader
  );
  if (!sigValid) {
    console.warn(JSON.stringify({ event: "webhook_invalid_signature", request_id: requestId }));
    return v11ErrorResponse(401, "INVALID_SIGNATURE", "Invalid webhook signature.", {
      retryable: false,
      requestId,
    });
  }

  // 6. Nonce replay check in NONCE_STORE -> 409 REPLAY_DETECTED (503 fail-closed on KV error)
  const nonceOutcome = await consumeNonce(env.NONCE_STORE, "webhook", keyId, nonce, toleranceSec);
  if (!nonceOutcome.ok) {
    if (nonceOutcome.status === 409) {
      console.warn(JSON.stringify({ event: "webhook_replay_detected", request_id: requestId }));
      return v11ErrorResponse(409, "REPLAY_DETECTED", "Webhook nonce has already been used.", {
        retryable: false,
        requestId,
      });
    }
    return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Nonce storage is temporarily unavailable.", {
      retryable: true,
      requestId,
      headers: { "Retry-After": "30" },
    });
  }

  // 7. Parse payload & verify event_id === X-Event-Id
  let parsedPayload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(rawBodyBytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return v11ErrorResponse(400, "INVALID_PAYLOAD", "Webhook body must be a JSON object.", {
        retryable: false,
        requestId,
      });
    }
    parsedPayload = parsed as Record<string, unknown>;
  } catch {
    return v11ErrorResponse(400, "INVALID_JSON", "Malformed JSON webhook body.", {
      retryable: false,
      requestId,
    });
  }

  const payloadEventId = typeof parsedPayload.event_id === "string" ? parsedPayload.event_id : "";
  if (!payloadEventId) {
    return v11ErrorResponse(400, "MISSING_EVENT_ID", "Payload must contain event_id.", {
      retryable: false,
      requestId,
    });
  }
  if (!(await constantTimeEqualString(headerEventId, payloadEventId))) {
    return v11ErrorResponse(
      400,
      "EVENT_ID_MISMATCH",
      "X-Event-Id header does not match payload event_id.",
      { retryable: false, requestId }
    );
  }

  // 8. Deduplicate event_id in NONCE_STORE (fail-closed 503 on KV error)
  const eventDedupKey = `event:${payloadEventId}`;
  try {
    const alreadyProcessed = await env.NONCE_STORE.get(eventDedupKey);
    if (alreadyProcessed !== null) {
      console.info(JSON.stringify({ event: "webhook_deduplicated", event_id: payloadEventId, request_id: requestId }));
      return new Response(null, {
        status: 204,
        headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" },
      });
    }
  } catch {
    return v11ErrorResponse(503, "TEMPORARILY_UNAVAILABLE", "Deduplication storage is unavailable.", {
      retryable: true,
      requestId,
      headers: { "Retry-After": "30" },
    });
  }

  // 9. Forward verified raw bytes to the configured Hi!Town webhook sync endpoint.
  try {
    const forwardRes = await fetchWithoutRedirect(env.HITOWN_WEBHOOK_SYNC_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.HITOWN_INTERNAL_WEBHOOK_TOKEN}`,
        "X-Event-Id": payloadEventId,
        "Content-Type": "application/json",
      },
      body: rawBodyBytes,
    });

    if (!forwardRes.ok) {
      console.error(
        JSON.stringify({
          event: "webhook_forward_failed",
          event_id: payloadEventId,
          status: forwardRes.status,
          request_id: requestId,
        })
      );
      const retryAfter = forwardRes.headers.get("Retry-After") || "30";
      return v11ErrorResponse(
        503,
        "TEMPORARILY_UNAVAILABLE",
        "Failed to sync verified webhook to Hi!Town.",
        {
          retryable: true,
          requestId,
          headers: { "Retry-After": retryAfter },
        }
      );
    }

    // Mark event_id deduplicated on 200/202/204
    try {
      await env.NONCE_STORE.put(eventDedupKey, "1", { expirationTtl: EVENT_DEDUP_TTL_SECONDS });
    } catch {
      // Downstream already succeeded durably; do not fail webhook delivery
    }

    console.info(
      JSON.stringify({
        event: "webhook_forwarded",
        event_id: payloadEventId,
        downstream_status: forwardRes.status,
        request_id: requestId,
      })
    );

    if (forwardRes.status === 202) {
      return new Response(
        JSON.stringify({ accepted: true, staged: true, event_id: payloadEventId }),
        {
          status: 202,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Request-Id": requestId,
          },
        }
      );
    }

    // Preserve 204 No Content for applied/duplicate/stale webhooks
    return new Response(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
      },
    });
  } catch {
    console.error(
      JSON.stringify({
        event: "webhook_forward_network_error",
        event_id: payloadEventId,
        request_id: requestId,
      })
    );
    return v11ErrorResponse(
      503,
      "TEMPORARILY_UNAVAILABLE",
      "Unable to reach Hi!Town webhook sync endpoint.",
      {
        retryable: true,
        requestId,
        headers: { "Retry-After": "30" },
      }
    );
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (method === "GET" && pathname === "/health") {
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "hitown-edge-gateway",
          spec_version: "1.1",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Request-Id": requestId,
          },
        }
      );
    }

    if (pathname === WEBHOOK_PATH) {
      if (method !== "POST") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use POST.", {
          retryable: false,
          requestId,
          headers: { Allow: "POST" },
        });
      }
      return handleNiagaWebhook(request, env, requestId);
    }

    if (MARKETPLACE_CONFIG_PATH.test(pathname)) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "marketplace_config",
          allowedQueryKeys: ALLOWED_QUERY_MARKETPLACE_CONFIG,
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.discoveryPerPrincipal,
        },
        requestId
      );
    }

    if (EVENTS_PATH.test(pathname)) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "events_list",
          allowedQueryKeys: ALLOWED_QUERY_EVENTS,
          requireTownQuery: true,
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.discoveryPerPrincipal,
        },
        requestId
      );
    }

    const eventDetailMatch = pathname.match(EVENT_DETAIL_PATH);
    if (eventDetailMatch) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "event_detail",
          allowedQueryKeys: ALLOWED_QUERY_NONE,
          validateEventId: eventDetailMatch[1] || "",
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.discoveryPerPrincipal,
        },
        requestId
      );
    }

    if (MERCHANTS_PATH.test(pathname)) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "discovery",
          allowedQueryKeys: ALLOWED_QUERY_DISCOVERY,
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.discoveryPerPrincipal,
        },
        requestId
      );
    }

    if (MERCHANT_CATALOG_PATH.test(pathname)) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "catalog",
          allowedQueryKeys: ALLOWED_QUERY_CATALOG,
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.catalogPerPrincipal,
        },
        requestId
      );
    }

    if (INQUIRIES_PATH.test(pathname)) {
      if (method !== "POST") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use POST.", {
          retryable: false,
          requestId,
          headers: { Allow: "POST" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "inquiry_create",
          allowedQueryKeys: ALLOWED_QUERY_NONE,
          requireIdempotencyKey: true,
          hasBody: true,
          principalRateLimit: RATE_LIMITS.inquiryCreatePerPrincipal,
        },
        requestId
      );
    }

    if (INQUIRY_STATUS_PATH.test(pathname)) {
      if (method !== "GET") {
        return v11ErrorResponse(405, "METHOD_NOT_ALLOWED", "Use GET.", {
          retryable: false,
          requestId,
          headers: { Allow: "GET" },
        });
      }
      return proxyToNiagaAI(
        request,
        env,
        {
          kind: "inquiry_status",
          allowedQueryKeys: ALLOWED_QUERY_NONE,
          requireIdempotencyKey: false,
          hasBody: false,
          principalRateLimit: RATE_LIMITS.inquiryStatusPerPrincipal,
        },
        requestId
      );
    }

    return v11ErrorResponse(404, "NOT_FOUND", "Route not found.", {
      retryable: false,
      requestId,
    });
  },
};
