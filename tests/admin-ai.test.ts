import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { handleAdminAiOverview } from "../src/lib/ai/admin-overview.ts";
import { parseAdminAiFilters, summarizeDetails, type PaidDay } from "../src/lib/ai/admin-metrics.ts";

const projectUrl = "https://test.supabase.invalid";
const administrator = "63e8dece-ed46-4ddf-97e7-1c6c35070b2b";
const customer = "c60b2e41-c10a-4f29-98cc-a331d6abd1d1";
const pilot = "9616e128-5f71-47ad-8950-86db4ae6534f";
const clientKey = "test-publishable-key";
const serviceKey = "test-secret-must-never-be-serialized";
const secretProviderKey = "test-provider-secret-must-never-be-serialized";
const now = new Date("2026-12-04T23:59:59.999Z");
const overview = "https://example.test/api/admin/ai/overview";
const adminEnv = {
  HITOWN_PLATFORM_ADMIN_USER_IDS: administrator,
  AI_TEST_ACCOUNT_USER_IDS: pilot,
  AI_PROVIDER: "deepseek",
  DEEPSEEK_API_KEY: secretProviderKey,
  DEEPSEEK_BASE_URL: "https://private.provider.invalid",
  AI_USER_DAILY_LIMIT: "11",
  AI_GLOBAL_DAILY_LIMIT: "101",
  AI_DIRECT_USER_DAILY_LIMIT: "61",
  AI_DIRECT_GLOBAL_DAILY_LIMIT: "510",
  AI_GLOBAL_DAILY_TOKEN_LIMIT: "4000",
  AI_GLOBAL_DAILY_SPEND_CAP_USD: "0.05",
};

const today: PaidDay = {
  usage_date: "2026-12-04", requests_count: 78, completed_count: 70, failed_count: 2,
  timeout_count: 1, aborted_count: 1, abandoned_count: 1, actual_tokens: 2000,
  reserved_tokens: 500, retained_tokens: 750, actual_cost_usd: 0.020001,
  reserved_cost_usd: 0.013535, retained_cost_usd: 0.012241,
};
const baseActivity = {
  usage_date: "2026-12-04", created_at: "2026-12-04T12:00:00Z", expires_at: "2026-12-05T00:00:20Z",
  latency_ms: 600, tool_calls_count: 2,
};

test("overview uses verified Auth, reads bounded telemetry and projects a private response", async (t) => {
  const fields = {
    NEXT_PUBLIC_SUPABASE_URL: projectUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: clientKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
  };
  const previousEnv = Object.fromEntries(Object.keys(fields).map((key) => [key, process.env[key]]));
  Object.assign(process.env, fields);
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const readMethods: string[] = [];
  const selectors: URLSearchParams[] = [];
  let outage = false;
  let empty = false;
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    assert.equal(url.origin, projectUrl);
    if (url.pathname === "/auth/v1/user") {
      assert.equal(headers.get("apikey"), clientKey);
      const kind = headers.get("Authorization")?.replace("Bearer browser-test-credential-", "");
      if (kind === "expired" || kind === "invalid") {
        return Response.json({ msg: "Invalid JWT", code: "bad_jwt" }, { status: 403 });
      }
      const id = kind === "pilot" ? pilot : kind === "customer" ? customer : administrator;
      return Response.json({
        id, email: "user@example.test", is_anonymous: kind === "anonymous",
        email_confirmed_at: kind === "unverified" ? null : "2026-12-01T00:00:00Z",
        user_metadata: { role: "platform_admin", is_admin: true },
      });
    }

    assert.equal(headers.get("apikey"), serviceKey);
    readMethods.push(init?.method ?? "GET");
    selectors.push(url.searchParams);
    if (outage) return Response.json({ message: "Private error detail" }, { status: 503 });
    if (empty) return Response.json([]);
    switch (url.pathname) {
      case "/rest/v1/ai_discovery_daily_totals": return Response.json([today]);
      case "/rest/v1/ai_discovery_direct_daily_totals": return Response.json([{ usage_date: today.usage_date, requests_count: 24 }]);
      case "/rest/v1/ai_discovery_usage": return Response.json([
        { ...baseActivity, status: "completed", provider: "deepseek", model: "deepseek-flash", input_tokens: 100, output_tokens: 20, estimated_cost_usd: 0.00005 },
        { ...baseActivity, status: "completed", provider: "deepseek", model: "legacy", input_tokens: 0, output_tokens: 0, estimated_cost_usd: 0, latency_ms: 999 },
        { ...baseActivity, status: "reserved", provider: "deepseek", model: "deepseek-flash", input_tokens: 0, output_tokens: 0, estimated_cost_usd: 0, latency_ms: 0 },
      ]);
      case "/rest/v1/ai_discovery_direct_usage": return Response.json([
        { ...baseActivity, status: "promoted", latency_ms: 0 },
        { ...baseActivity, status: "completed", latency_ms: 100 },
        { ...baseActivity, status: "completed", latency_ms: 200 },
        { ...baseActivity, status: "reserved", expires_at: "2026-12-04T23:30:00Z", latency_ms: 0 },
      ]);
      default: throw new Error("Unexpected storage request");
    }
  };

  const request = (kind?: string, path = "", env = adminEnv) => handleAdminAiOverview(
    new Request(overview + path, { headers: {
      ...(kind ? { Authorization: `Bearer browser-test-credential-${kind}` } : {}),
      "X-User-Role": "platform_admin",
    } }),
    { now, env },
  );

  for (const [kind, status] of [
    [undefined, 401], ["invalid", 401], ["expired", 401], ["anonymous", 403],
    ["unverified", 403], ["customer", 403], ["pilot", 403],
  ] as const) {
    const denied = await request(kind);
    assert.equal(denied.status, status, kind);
    assert.equal(denied.headers.get("cache-control"), "private, no-store");
    assert.equal(readMethods.length, 0);
  }
  for (const value of [undefined, "", "invalid", `${administrator},invalid`, `${administrator},`]) {
    assert.equal((await request("owner", "", { ...adminEnv, HITOWN_PLATFORM_ADMIN_USER_IDS: value })).status, 403);
  }
  for (const path of ["?range=31d", "?range=7d&range=30d", "?page=0", "?page=11", "?page=1e2", "?role=admin"]) {
    assert.equal((await request("owner", path)).status, 400);
  }
  assert.equal(readMethods.length, 0);

  const success = await request("owner", "?range=7d");
  assert.equal(success.status, 200);
  assert.equal(success.headers.get("cache-control"), "private, no-store");
  assert.match(success.headers.get("vary") ?? "", /authorization/i);
  const body = await success.text();
  assert.doesNotMatch(body, /test-secret|provider-secret|provider\.invalid|platform_admin|user@example|user_id|request_id/);
  assert(!body.includes(administrator));
  const data = JSON.parse(body);
  assert.deepEqual(readMethods, ["GET", "GET", "GET", "GET"]);
  assert.deepEqual(selectors.map((params) => params.get("limit")), ["30", "30", "501", "501"]);
  for (const params of selectors) {
    assert.deepEqual(params.getAll("usage_date"), ["gte.2026-11-28", "lte.2026-12-04"]);
    assert.doesNotMatch(params.get("select") ?? "", /user_id|request_id|email|prompt|context/);
  }
  assert.equal(data.configuration.provider, "deepseek");
  assert.equal(data.configuration.publicEnabled, false);
  assert.equal(data.configuration.controlledTesting, true);
  assert.equal(data.configuration.limits.userDailyLimit, 11);
  assert.equal(data.totals.modelStatus.completed, 70);
  assert.equal(data.totals.modelAdmissions, 78);
  assert.equal(data.totals.directAdmissions, 24);
  assert.equal(data.directStatus.promoted, 1);
  assert.equal(data.recent.items.length, 7);
  assert.deepEqual(data.today.budget.remaining, { tokens: 750, costUsd: 0.004223 });
  assert.deepEqual(data.today.budget.counted, { tokens: 3250, costUsd: 0.045777 });
  assert.deepEqual(data.today.budget.retained, { tokens: 750, costUsd: 0.012241 });
  assert.deepEqual(data.today.budget.reserved, { tokens: 500, costUsd: 0.013535 });
  assert.equal(data.leases.modelActive, 1);
  assert.equal(data.leases.directExpired, 1);
  assert.equal(data.performance.model.latencySample, 1);
  assert.equal(data.performance.model.meanMs, 600);
  assert.equal(data.performance.direct.medianMs, 150);
  assert.equal(data.performance.direct.p95Ms, 200);

  empty = true;
  const noData = await (await request("owner")).json();
  assert.deepEqual(noData.daily, []);
  assert.equal(noData.performance.model.meanInputTokens, null);
  assert.equal(noData.performance.direct.p95Ms, null);
  assert.equal(noData.today.model.used, 0);

  outage = true;
  const unavailable = await request("owner");
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await unavailable.json(), { error: "TELEMETRY_UNAVAILABLE" });
});

test("UTC ranges include today and paginate only a bounded merged activity window", () => {
  const midnight = new Date("2026-12-05T00:00:00Z");
  assert.deepEqual(parseAdminAiFilters(overview + "?range=30d", midnight), {
    range: "30d", page: 1, from: "2026-11-06", through: "2026-12-05",
  });
  const rows = Array.from({ length: 501 }, () => ({ ...baseActivity, status: "completed" as const }));
  const result = summarizeDetails([], rows, now, 10);
  assert.equal(result.samples.direct.rows, 500);
  assert.equal(result.samples.direct.truncated, true);
  assert.equal(result.recent.pageCount, 10);
  assert.equal(result.recent.items.length, 20);
  assert.equal(result.recent.limited, true);
});

test("service worker lets admin HTML, RSC and API requests bypass Cache Storage", () => {
  const handlers = new Map<string, (event: object) => void>();
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  runInNewContext(source, {
    URL,
    self: {
      location: { origin: "https://example.test" },
      addEventListener: (event: string, handler: (event: object) => void) => handlers.set(event, handler),
    },
  });
  const fetch = handlers.get("fetch")!;
  for (const [path, mode] of [
    ["/admin", "navigate"], ["/admin/ai", "navigate"], ["/admin/ai?_rsc=test", "cors"],
    ["/api/admin/ai/overview", "cors"],
  ]) {
    fetch({
      request: { method: "GET", url: "https://example.test" + path, mode, headers: new Headers() },
      respondWith: () => assert.fail("Admin request was intercepted by the PWA"),
    });
  }
});
