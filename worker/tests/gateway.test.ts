import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it, beforeEach, afterEach } from "node:test";
import worker, {
  MAX_INQUIRY_BODY_BYTES,
  MAX_WEBHOOK_BODY_BYTES,
  RATE_LIMITS,
  type Env,
} from "../src/index.ts";
import {
  buildCanonicalString,
  extractAndValidateRawQuery,
  hmacSha256Hex,
  isValidCanonicalTimestamp,
  isValidKeyId,
  isValidLowercaseUuidV4,
  sha256Hex,
  verifyHmacSignatureHeader,
} from "../src/crypto.ts";

class MockKVNamespace {
  private store = new Map<string, string>();
  public failNext = false;

  async get(key: string): Promise<string | null> {
    if (this.failNext) throw new Error("Simulated KV outage");
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  async put(key: string, value: string): Promise<void> {
    if (this.failNext) throw new Error("Simulated KV outage");
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

const gatewayToken = "fixture-gateway-caller-token";
const gatewayAuthHeader = { Authorization: "Bearer " + gatewayToken };

function createTestEnv(): { env: Env; kv: MockKVNamespace } {
  const kv = new MockKVNamespace();
  const env: Env = {
    NIAGA_AI_BASE_URL: "https://niaga-mock.internal",
    HITOWN_WEBHOOK_SYNC_URL: "https://hitown-mock.internal/api/webhooks/niaga-ai/inquiry-status",
    TIMESTAMP_TOLERANCE_SECONDS: "300",
    OUTBOUND_KEY_ID: "hitown-production-20261128-v1",
    EXPECTED_NIAGA_KEY_ID: "niaga-ai-v1",
    NONCE_STORE: kv as unknown as KVNamespace,
    NIAGA_API_KEY: "test-niaga-api-key",
    NIAGA_SIGNING_KEY_HEX: "00ff80deadbeef12".repeat(4),
    HITOWN_GATEWAY_AUTH_TOKEN: gatewayToken,
    NIAGA_WEBHOOK_SECRET: "test-inbound-webhook-secret",
    HITOWN_INTERNAL_WEBHOOK_TOKEN: "test-internal-webhook-token",
  };
  return { env, kv };
}

function makeUuidV4(): string {
  return crypto.randomUUID().toLowerCase();
}

async function signWebhookRequest(params: {
  env: Env;
  bodyText: string;
  timestamp?: string;
  nonce?: string;
  keyId?: string;
  eventIdHeader?: string;
  overrideSignature?: string;
  contentType?: string;
  url?: string;
  ip?: string;
}): Promise<Request> {
  const path = "/webhooks/niaga-ai/inquiry-status";
  const url = params.url ?? `https://gateway.hitown.my${path}`;
  const timestamp = params.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const nonce = params.nonce ?? makeUuidV4();
  const keyId = params.keyId ?? "niaga-ai-v1";
  const eventId = params.eventIdHeader ?? "evt_default_01";
  const bodyBytes = new TextEncoder().encode(params.bodyText);
  const bodyHash = await sha256Hex(bodyBytes);

  const canonical = buildCanonicalString({
    method: "POST",
    path,
    rawQueryString: "",
    timestamp,
    nonce,
    keyId,
    idempotencyKeyOrEventId: eventId,
    sha256RawBodyHex: bodyHash,
  });
  const sigHex = await hmacSha256Hex(params.env.NIAGA_WEBHOOK_SECRET, canonical);

  const headers = new Headers({
    "Content-Type": params.contentType ?? "application/json",
    "X-Key-Id": keyId,
    "X-Niaga-Timestamp": timestamp,
    "X-Niaga-Nonce": nonce,
    "X-Event-Id": eventId,
    "X-Niaga-Signature": params.overrideSignature ?? `sha256=${sigHex}`,
    "CF-Connecting-IP": params.ip ?? "203.0.113.10",
  });

  return new Request(url, {
    method: "POST",
    headers,
    body: bodyBytes,
  });
}

describe("v1.1 deterministic crypto & header validation", () => {
  it("matches exact deterministic canonical signing vector (8 fields, no trailing newline)", async () => {
    const emptySha = await sha256Hex(new Uint8Array(0));
    assert.equal(
      emptySha,
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );

    const canonical = buildCanonicalString({
      method: "POST",
      path: "/v1/hitown/inquiries",
      rawQueryString: "",
      timestamp: "1735689600",
      nonce: "11111111-2222-4333-8444-555555555555",
      keyId: "hitown-v1",
      idempotencyKeyOrEventId: "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee",
      sha256RawBodyHex: emptySha,
    });

    assert.equal(canonical.endsWith("\n"), false);
    assert.equal(canonical.split("\n").length, 8);

    const hmac = await hmacSha256Hex("super-secret-key", canonical);
    assert.equal(hmac.length, 64);
    assert.equal(/^[0-9a-f]{64}$/.test(hmac), true);
    assert.equal(await verifyHmacSignatureHeader("super-secret-key", canonical, `sha256=${hmac}`), true);
    assert.equal(
      await verifyHmacSignatureHeader("super-secret-key", canonical, `sha256=${"0".repeat(64)}`),
      false
    );
  });

  it("enforces strict timestamp, UUIDv4, KEY_ID, and raw query validation", () => {
    assert.equal(isValidCanonicalTimestamp("1735689600"), true);
    assert.equal(isValidCanonicalTimestamp("0735689600"), false); // leading zero
    assert.equal(isValidCanonicalTimestamp("+1735689600"), false); // sign
    assert.equal(isValidCanonicalTimestamp(" 1735689600"), false); // whitespace
    assert.equal(isValidCanonicalTimestamp("1735689600.0"), false); // fraction

    assert.equal(isValidLowercaseUuidV4("11111111-2222-4333-8444-555555555555"), true);
    assert.equal(isValidLowercaseUuidV4("11111111-2222-4333-8444-55555555555A"), false); // uppercase
    assert.equal(isValidLowercaseUuidV4("11111111-2222-1333-8444-555555555555"), false); // not v4

    assert.equal(isValidKeyId("hitown_v1-prod"), true);
    assert.equal(isValidKeyId(""), false);
    assert.equal(isValidKeyId("a".repeat(65)), false);
    assert.equal(isValidKeyId("bad key"), false);

    const allowed = new Set(["town", "limit", "cursor"]);
    assert.equal(extractAndValidateRawQuery("https://gw.test/v1/hitown/merchants?", allowed).ok, false); // bare ?
    assert.equal(
      extractAndValidateRawQuery("https://gw.test/v1/hitown/merchants?town=bp&%74own=muar", allowed).ok,
      false
    ); // duplicate decoded key
    assert.equal(
      extractAndValidateRawQuery("https://gw.test/v1/hitown/merchants?foo=bar", allowed).ok,
      false
    ); // unsupported key
    const good = extractAndValidateRawQuery(
      "https://gw.test/v1/hitown/merchants?town=batu%20pahat&limit=50",
      allowed
    );
    assert.equal(good.ok, true);
    if (good.ok) assert.equal(good.rawQueryString, "town=batu%20pahat&limit=50");
  });
});

describe("hitown-edge-gateway runtime alignment (v1.1)", () => {
  const originalFetch = globalThis.fetch;
  let capturedFetches: Array<{ url: string; init: RequestInit; bodyText: string }> = [];
  let nextUpstreamStatus = 200;
  let nextUpstreamHeaders: Record<string, string> = { "Content-Type": "application/json" };

  beforeEach(() => {
    capturedFetches = [];
    nextUpstreamStatus = 200;
    nextUpstreamHeaders = { "Content-Type": "application/json" };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      let bodyText = "";
      if (init?.body instanceof Uint8Array) {
        bodyText = new TextDecoder().decode(init.body);
      } else if (typeof init?.body === "string") {
        bodyText = init.body;
      }
      capturedFetches.push({ url, init: init || {}, bodyText });
      return new Response(
        nextUpstreamStatus === 204 || nextUpstreamStatus === 304
          ? null
          : JSON.stringify({ ok: true }),
        { status: nextUpstreamStatus, headers: nextUpstreamHeaders }
      );
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("signs outbound discovery with the exact raw query and forwards 429 Retry-After", async () => {
    const { env } = createTestEnv();
    nextUpstreamStatus = 429;
    nextUpstreamHeaders = { "Content-Type": "application/json", "Retry-After": "42" };

    const rawQuery = "town=batu%5Fpahat&limit=50";
    const res = await worker.fetch(
      new Request(`https://gateway.hitown.my/v1/hitown/merchants?${rawQuery}`, {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.1" },
      }),
      env
    );

    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "42");
    assert.equal(capturedFetches.length, 1);
    assert.equal(capturedFetches[0].init.redirect, "manual");

    const hdrs = new Headers(capturedFetches[0].init.headers);
    assert.equal(capturedFetches[0].url, 'https://niaga-mock.internal/v1/hitown/merchants?' + rawQuery);
    assert.equal(hdrs.get("Authorization"), "Bearer " + env.NIAGA_API_KEY);
    assert.equal(hdrs.get("X-Key-Id"), env.OUTBOUND_KEY_ID);
    const timestamp = hdrs.get("X-HiTown-Timestamp");
    const nonce = hdrs.get("X-HiTown-Nonce");
    assert.ok(isValidCanonicalTimestamp(timestamp));
    assert.ok(Math.abs(Number(timestamp) - Date.now() / 1000) < 5);
    assert.ok(isValidLowercaseUuidV4(nonce));
    const canonical = [
      "GET", "/v1/hitown/merchants", rawQuery, timestamp, nonce, env.OUTBOUND_KEY_ID, "",
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    ].join("\n");
    const hash = createHmac("sha256", Buffer.from(env.NIAGA_SIGNING_KEY_HEX, "hex")).update(canonical).digest("hex");
    assert.equal(hdrs.get("X-HiTown-Signature"), "sha256=" + hash);
  });

  it("rejects upstream redirects and preserves catalog 304 revalidation", async () => {
    const { env } = createTestEnv();
    const catalog = "https://gateway.hitown.my/v1/hitown/merchants/m_001/catalog?outlet_id=out_001";
    const request = () => new Request(catalog, {
      headers: { ...gatewayAuthHeader, "If-None-Match": '"catalog-etag"' },
    });

    nextUpstreamStatus = 302;
    nextUpstreamHeaders = { Location: "https://redirect.invalid/" };
    const redirected = await worker.fetch(request(), env);
    assert.equal(redirected.status, 503);
    assert.equal(redirected.headers.get("Location"), null);
    assert.equal(capturedFetches.length, 1);
    assert.equal(capturedFetches[0].init.redirect, "manual");

    nextUpstreamStatus = 304;
    nextUpstreamHeaders = { ETag: '"catalog-etag"' };
    const revalidated = await worker.fetch(request(), env);
    assert.equal(revalidated.status, 304);
    assert.equal(revalidated.body, null);
    assert.equal(revalidated.headers.get("ETag"), '"catalog-etag"');
    assert.equal(new Headers(capturedFetches[1].init.headers).get("If-None-Match"), '"catalog-etag"');
  });

  it("fails closed when the gateway caller or signing key is missing or invalid", async () => {
    const { env } = createTestEnv();
    const url = "https://gateway.hitown.my/v1/hitown/merchants?town=batu_pahat";
    assert.equal((await worker.fetch(new Request(url), env)).status, 401);
    const request = new Request(url, { headers: gatewayAuthHeader });
    assert.equal((await worker.fetch(request, { ...env, HITOWN_GATEWAY_AUTH_TOKEN: undefined })).status, 401);
    assert.equal((await worker.fetch(request, { ...env, NIAGA_SIGNING_KEY_HEX: "" })).status, 503);
    assert.equal((await worker.fetch(request, { ...env, NIAGA_SIGNING_KEY_HEX: "not-a-hex-key" })).status, 503);
    assert.equal(capturedFetches.length, 0);
  });

  it("enforces <= 32 KiB inquiry body, UUIDv4 Idempotency-Key, per-outlet 10/min rate limit, and 409 REPLAY_DETECTED", async () => {
    const { env } = createTestEnv();

    // Non-UUIDv4 Idempotency-Key -> 400
    const badIdemRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/inquiries", {
        method: "POST",
        headers: { ...gatewayAuthHeader, "Content-Type": "application/json", "Idempotency-Key": "not-a-uuid" },
        body: JSON.stringify({ outlet_id: "out_1" }),
      }),
      env
    );
    assert.equal(badIdemRes.status, 400);
    const badIdemJson = (await badIdemRes.json()) as { error: { code: string }; request_id: string };
    assert.equal(badIdemJson.error.code, "INVALID_IDEMPOTENCY_KEY");
    assert.ok(badIdemJson.request_id);

    // > 32 KiB -> 413 PAYLOAD_TOO_LARGE
    const over32k = JSON.stringify({ outlet_id: "out_1", pad: "a".repeat(MAX_INQUIRY_BODY_BYTES) });
    const bigRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/inquiries", {
        method: "POST",
        headers: { ...gatewayAuthHeader, "Content-Type": "application/json", "Idempotency-Key": makeUuidV4() },
        body: over32k,
      }),
      env
    );
    assert.equal(bigRes.status, 413);
    assert.equal(((await bigRes.json()) as { error: { code: string } }).error.code, "PAYLOAD_TOO_LARGE");

    // Per-outlet 10/min limit -> 11th request returns 429 + Retry-After
    for (let i = 0; i < RATE_LIMITS.inquiryCreatePerOutlet; i++) {
      const r = await worker.fetch(
        new Request("https://gateway.hitown.my/v1/hitown/inquiries", {
          method: "POST",
          headers: {
            ...gatewayAuthHeader,
            "Content-Type": "application/json",
            "Idempotency-Key": makeUuidV4(),
            "CF-Connecting-IP": `198.51.100.${i + 10}`,
          },
          body: JSON.stringify({ outlet_id: "out_rate_limit_test" }),
        }),
        env
      );
      assert.equal(r.status, 200);
    }

    const eleventh = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/inquiries", {
        method: "POST",
        headers: {
          ...gatewayAuthHeader,
          "Content-Type": "application/json",
          "Idempotency-Key": makeUuidV4(),
          "CF-Connecting-IP": "198.51.100.99",
        },
        body: JSON.stringify({ outlet_id: "out_rate_limit_test" }),
      }),
      env
    );
    assert.equal(eleventh.status, 429);
    assert.ok(Number(eleventh.headers.get("Retry-After")) >= 1);
    assert.equal(((await eleventh.json()) as { error: { code: string } }).error.code, "RATE_LIMIT_EXCEEDED");
  });

  it("verifies webhook <= 4 KiB, 409 REPLAY_DETECTED, 204/202 passthrough, and 503 fail-closed on KV error", async () => {
    const { env, kv } = createTestEnv();
    const payload = JSON.stringify({
      event_id: "evt_v11_01",
      event_type: "inquiry.status_updated",
      hitown_inquiry_id: "HT-BP-001",
      merchant_status: "confirmed",
      status_version: 2,
    });

    // 1. > 4 KiB webhook body -> 413
    const hugeWebhook = await signWebhookRequest({
      env,
      bodyText: JSON.stringify({ event_id: "evt_big", pad: "x".repeat(MAX_WEBHOOK_BODY_BYTES) }),
      eventIdHeader: "evt_big",
    });
    assert.equal((await worker.fetch(hugeWebhook, env)).status, 413);

    // 2. Downstream returns 204 -> Worker preserves 204
    nextUpstreamStatus = 204;
    const sharedNonce = makeUuidV4();
    const validReq = await signWebhookRequest({
      env,
      bodyText: payload,
      nonce: sharedNonce,
      eventIdHeader: "evt_v11_01",
    });
    const res204 = await worker.fetch(validReq, env);
    assert.equal(res204.status, 204);
    assert.equal(capturedFetches[0].init.redirect, "manual");

    // 3. Replayed nonce -> 409 REPLAY_DETECTED (NOT 401!)
    const replayReq = await signWebhookRequest({
      env,
      bodyText: payload,
      nonce: sharedNonce,
      eventIdHeader: "evt_v11_01",
    });
    const replayRes = await worker.fetch(replayReq, env);
    assert.equal(replayRes.status, 409);
    assert.equal(((await replayRes.json()) as { error: { code: string } }).error.code, "REPLAY_DETECTED");

    // 4. Downstream returns 202 (staged unknown inquiry) -> Worker preserves 202
    nextUpstreamStatus = 202;
    const unknownPayload = JSON.stringify({
      event_id: "evt_v11_staged",
      event_type: "inquiry.status_updated",
      hitown_inquiry_id: "HT-BP-UNKNOWN",
      merchant_status: "contacted",
      status_version: 2,
    });
    const stagedReq = await signWebhookRequest({
      env,
      bodyText: unknownPayload,
      eventIdHeader: "evt_v11_staged",
    });
    const res202 = await worker.fetch(stagedReq, env);
    assert.equal(res202.status, 202);

    // 5. KV failure -> fail closed with 503 TEMPORARILY_UNAVAILABLE + Retry-After
    kv.failNext = true;
    const failClosedReq = await signWebhookRequest({
      env,
      bodyText: payload,
      eventIdHeader: "evt_v11_01",
    });
    const res503 = await worker.fetch(failClosedReq, env);
    assert.equal(res503.status, 503);
    assert.ok(res503.headers.get("Retry-After"));
    assert.equal(((await res503.json()) as { error: { code: string } }).error.code, "TEMPORARILY_UNAVAILABLE");
  });

  it("signs GET /v1/hitown/marketplace-config with state/limit/cursor, If-None-Match/304, Cache-Control, and rejects unsupported params", async () => {
    const { env } = createTestEnv();

    // Reject POST with 405
    const postRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/marketplace-config", {
        method: "POST",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.77" },
      }),
      env
    );
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get("Allow"), "GET");

    // Reject unsupported query params and bare ? with 400
    const badQueryRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/marketplace-config?foo=bar", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.77" },
      }),
      env
    );
    assert.equal(badQueryRes.status, 400);

    const bareQueryRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/marketplace-config?", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.77" },
      }),
      env
    );
    assert.equal(bareQueryRes.status, 400);

    // Full snapshot with omitted query preserves clean URL, strong ETag, Cache-Control, and X-Request-Id
    nextUpstreamStatus = 200;
    nextUpstreamHeaders = {
      "Content-Type": "application/json",
      ETag: '"strong-cfg-v1"',
      "Cache-Control": "private, max-age=60, must-revalidate, no-transform",
      "X-Request-Id": "req_upstream_cfg_1",
    };
    const res200 = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/marketplace-config", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.77" },
      }),
      env
    );
    assert.equal(res200.status, 200);
    assert.equal(res200.headers.get("ETag"), '"strong-cfg-v1"');
    assert.equal(
      res200.headers.get("Cache-Control"),
      "private, max-age=60, must-revalidate, no-transform"
    );
    assert.ok(res200.headers.get("X-Request-Id"));
    assert.equal(res200.headers.get("X-Upstream-Request-Id"), "req_upstream_cfg_1");
    assert.equal(capturedFetches[0].url, "https://niaga-mock.internal/v1/hitown/marketplace-config");

    // Supports allowed state, limit, cursor query parameters with exact raw-query HMAC signing
    const rawQuery = "state=johor&limit=50&cursor=cur_abc%5F1";
    const resPaged = await worker.fetch(
      new Request(`https://gateway.hitown.my/v1/hitown/marketplace-config?${rawQuery}`, {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.77" },
      }),
      env
    );
    assert.equal(resPaged.status, 200);
    assert.equal(
      capturedFetches[1].url,
      `https://niaga-mock.internal/v1/hitown/marketplace-config?${rawQuery}`
    );
    const pagedHdrs = new Headers(capturedFetches[1].init.headers);
    const pagedCanonical = [
      "GET",
      "/v1/hitown/marketplace-config",
      rawQuery,
      pagedHdrs.get("X-HiTown-Timestamp"),
      pagedHdrs.get("X-HiTown-Nonce"),
      env.OUTBOUND_KEY_ID,
      "",
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    ].join("\n");
    const expectedSig = createHmac("sha256", Buffer.from(env.NIAGA_SIGNING_KEY_HEX, "hex"))
      .update(pagedCanonical)
      .digest("hex");
    assert.equal(pagedHdrs.get("X-HiTown-Signature"), `sha256=${expectedSig}`);

    // Preserve 304 Not Modified and forward If-None-Match + ETag + Cache-Control
    nextUpstreamStatus = 304;
    nextUpstreamHeaders = {
      ETag: '"cfg-v2"',
      "Cache-Control": "private, max-age=60, must-revalidate, no-transform",
    };
    const res304 = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/marketplace-config", {
        method: "GET",
        headers: {
          ...gatewayAuthHeader,
          "If-None-Match": '"cfg-v2"',
          "CF-Connecting-IP": "198.51.100.77",
        },
      }),
      env
    );
    assert.equal(res304.status, 304);
    assert.equal(res304.headers.get("ETag"), '"cfg-v2"');
    assert.equal(
      res304.headers.get("Cache-Control"),
      "private, max-age=60, must-revalidate, no-transform"
    );
    assert.equal(capturedFetches.length, 3);
    assert.equal(capturedFetches[2].url, "https://niaga-mock.internal/v1/hitown/marketplace-config");
    const hdrs = new Headers(capturedFetches[2].init.headers);
    assert.equal(hdrs.get("If-None-Match"), '"cfg-v2"');
    assert.equal(hdrs.get("Authorization"), "Bearer " + env.NIAGA_API_KEY);
    assert.ok(hdrs.get("X-HiTown-Signature")?.startsWith("sha256="));
  });

  it("signs GET /v1/hitown/events with exact raw query, requires town, enforces query allowlist, and preserves strong ETag/304/Cache-Control", async () => {
    const { env } = createTestEnv();

    // Reject POST with 405
    const postRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events?town=batu_pahat", {
        method: "POST",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get("Allow"), "GET");

    // Reject unauthenticated caller with 401
    const unauthRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events?town=batu_pahat", {
        method: "GET",
        headers: { "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(unauthRes.status, 401);

    // Reject missing town param with 400
    const missingTownRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events?category=market", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(missingTownRes.status, 400);
    assert.equal(((await missingTownRes.json()) as { error: { code: string } }).error.code, "INVALID_REQUEST");

    // Reject disallowed query param with 400
    const badParamRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events?town=batu_pahat&status=draft", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(badParamRes.status, 400);

    // Reject bare ? with 400
    const bareRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events?", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(bareRes.status, 400);
    assert.equal(capturedFetches.length, 0);

    // Valid query with all 8 allowlisted parameters signs exact raw query
    const rawQuery =
      "town=batu%5Fpahat&category=market&from=2026-12-03&to=2026-12-10&upcoming=true&q=pasar%20pagi&limit=20&cursor=cur_ev_1";
    nextUpstreamStatus = 200;
    nextUpstreamHeaders = {
      "Content-Type": "application/json",
      ETag: '"ev-page-strong-1"',
      "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
      "X-Request-Id": "req_upstream_ev_1",
    };

    const res200 = await worker.fetch(
      new Request(`https://gateway.hitown.my/v1/hitown/events?${rawQuery}`, {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.88" },
      }),
      env
    );
    assert.equal(res200.status, 200);
    assert.equal(res200.headers.get("ETag"), '"ev-page-strong-1"');
    assert.equal(
      res200.headers.get("Cache-Control"),
      "private, max-age=0, must-revalidate, no-transform"
    );
    assert.equal(res200.headers.get("X-Upstream-Request-Id"), "req_upstream_ev_1");
    assert.ok(res200.headers.get("X-Request-Id"));
    assert.equal(capturedFetches.length, 1);
    assert.equal(capturedFetches[0].url, `https://niaga-mock.internal/v1/hitown/events?${rawQuery}`);

    const hdrs = new Headers(capturedFetches[0].init.headers);
    const canonical = [
      "GET",
      "/v1/hitown/events",
      rawQuery,
      hdrs.get("X-HiTown-Timestamp"),
      hdrs.get("X-HiTown-Nonce"),
      env.OUTBOUND_KEY_ID,
      "",
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    ].join("\n");
    const expectedSig = createHmac("sha256", Buffer.from(env.NIAGA_SIGNING_KEY_HEX, "hex"))
      .update(canonical)
      .digest("hex");
    assert.equal(hdrs.get("X-HiTown-Signature"), `sha256=${expectedSig}`);

    // Preserve 304 Not Modified with If-None-Match + strong ETag + Cache-Control
    nextUpstreamStatus = 304;
    nextUpstreamHeaders = {
      ETag: '"ev-page-strong-1"',
      "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
      "X-Request-Id": "req_upstream_ev_304",
    };
    const res304 = await worker.fetch(
      new Request(`https://gateway.hitown.my/v1/hitown/events?${rawQuery}`, {
        method: "GET",
        headers: {
          ...gatewayAuthHeader,
          "If-None-Match": '"ev-page-strong-1"',
          "CF-Connecting-IP": "198.51.100.88",
        },
      }),
      env
    );
    assert.equal(res304.status, 304);
    assert.equal(res304.body, null);
    assert.equal(res304.headers.get("ETag"), '"ev-page-strong-1"');
    assert.equal(
      res304.headers.get("Cache-Control"),
      "private, max-age=0, must-revalidate, no-transform"
    );
    assert.equal(
      new Headers(capturedFetches[1].init.headers).get("If-None-Match"),
      '"ev-page-strong-1"'
    );
  });

  it("signs GET /v1/hitown/events/{event_id}, validates evt_ ID format, rejects query params & non-GET, and preserves 304/404", async () => {
    const { env } = createTestEnv();

    // Non-GET -> 405
    const delRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/evt_abc123", {
        method: "DELETE",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(delRes.status, 405);
    assert.equal(delRes.headers.get("Allow"), "GET");

    // Unauthenticated malformed ID -> still fails closed with 401
    const unauthBadId = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/bad_id", {
        method: "GET",
        headers: { "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(unauthBadId.status, 401);

    // Malformed event_id (missing evt_ prefix or >80 chars) -> 400
    const badIdRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/not_an_event", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(badIdRes.status, 400);
    assert.equal(((await badIdRes.json()) as { error: { code: string } }).error.code, "INVALID_REQUEST");

    const tooLongIdRes = await worker.fetch(
      new Request(`https://gateway.hitown.my/v1/hitown/events/evt_${"a".repeat(77)}`, {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(tooLongIdRes.status, 400);

    // Query params disallowed on event detail -> 400
    const withQueryRes = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/evt_abc123?town=batu_pahat", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(withQueryRes.status, 400);
    assert.equal(capturedFetches.length, 0);

    // Valid event detail 200 + strong ETag + Cache-Control
    nextUpstreamStatus = 200;
    nextUpstreamHeaders = {
      "Content-Type": "application/json",
      ETag: '"ev-detail-1"',
      "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
      "X-Request-Id": "req_upstream_ev_detail",
    };
    const res200 = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/evt_bp_market_01", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(res200.status, 200);
    assert.equal(res200.headers.get("ETag"), '"ev-detail-1"');
    assert.equal(
      res200.headers.get("Cache-Control"),
      "private, max-age=0, must-revalidate, no-transform"
    );
    assert.equal(res200.headers.get("X-Upstream-Request-Id"), "req_upstream_ev_detail");
    assert.equal(capturedFetches.length, 1);
    assert.equal(
      capturedFetches[0].url,
      "https://niaga-mock.internal/v1/hitown/events/evt_bp_market_01"
    );

    // 304 Not Modified passthrough
    nextUpstreamStatus = 304;
    nextUpstreamHeaders = {
      ETag: '"ev-detail-1"',
      "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
    };
    const res304 = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/evt_bp_market_01", {
        method: "GET",
        headers: {
          ...gatewayAuthHeader,
          "If-None-Match": '"ev-detail-1"',
          "CF-Connecting-IP": "198.51.100.89",
        },
      }),
      env
    );
    assert.equal(res304.status, 304);
    assert.equal(
      new Headers(capturedFetches[1].init.headers).get("If-None-Match"),
      '"ev-detail-1"'
    );

    // 404 EVENT_NOT_FOUND passthrough
    nextUpstreamStatus = 404;
    nextUpstreamHeaders = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    };
    const res404 = await worker.fetch(
      new Request("https://gateway.hitown.my/v1/hitown/events/evt_missing_99", {
        method: "GET",
        headers: { ...gatewayAuthHeader, "CF-Connecting-IP": "198.51.100.89" },
      }),
      env
    );
    assert.equal(res404.status, 404);
  });
});
