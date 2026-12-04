import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { handleAdminAiSettings } from "../src/lib/ai/admin-settings.ts";
import { deploymentAiPolicy, resolveEffectiveAiSettings, validateRuntimeSelection } from "../src/lib/ai/runtime-settings.ts";
import { resetRateLimitsForTests } from "../src/lib/rate-limit.ts";
import { createClient } from "@supabase/supabase-js";

const administrator = "63e8dece-ed46-4ddf-97e7-1c6c35070b2b";
const customer = "c60b2e41-c10a-4f29-98cc-a331d6abd1d1";
const site = "https://hitown-fixture.invalid";
const project = "https://auth-fixture.invalid";
const endpoint = site + "/api/admin/ai/settings";
const now = new Date();
const env = {
  NEXT_PUBLIC_SUPABASE_URL: project,
  HITOWN_PLATFORM_ADMIN_USER_IDS: administrator,
  AI_TEST_ACCOUNT_USER_IDS: customer,
  HITOWN_AI_RUNTIME_SETTINGS_ENABLED: "true",
  DEEPSEEK_API_KEY: "fixture-provider",
};
const settings = {
  publicEnabled: false, controlledTesting: true, modelPaused: false, provider: "deepseek", model: "deepseek-flash",
  userDailyLimit: 10, globalDailyLimit: 25, directUserDailyLimit: 60, directGlobalDailyLimit: 500,
  globalDailyTokenLimit: 500000, globalDailySpendCapUsd: 0.5,
} as const;
const row = { revision: 1, settings, updated_at: now.toISOString() };
const json = (value: unknown) => Response.json(value);

test("settings require server-verified, recent AAL2 and use the authenticated audit actor", async () => {
  const keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = "test-fixture-key";
  const header = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid })).toString("base64url");
  const timestamp = Math.floor(now.getTime() / 1000);
  const signer = (aal: string, sub: string, age = 0) => {
    const claims = {
      exp: timestamp + 600, sub, role: "authenticated", iss: project + "/auth/v1",
      aal, amr: [{ method: "totp", timestamp: timestamp - age }],
    };
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signature = sign("SHA256", Buffer.from(header + "." + body), {
      key: keys.privateKey, dsaEncoding: "ieee-p1363",
    }).toString("base64url");
    return header + "." + body + "." + signature;
  };
  const low = signer("aal1", administrator);
  const high = signer("aal2", administrator);
  const forged = high.split(".").slice(0, 2).join(".") + "." + low.split(".")[2];
  let privileged = 0;
  const calls: Record<string, unknown>[] = [];
  const fixtureFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, project);
    if (url.pathname.endsWith("/jwks.json")) {
      return json({ keys: [{ ...keys.publicKey.export({ format: "jwk" }), alg: "ES256", kid }] });
    }
    if (url.pathname.endsWith("hitown_update_ai_runtime_settings")) {
      calls.push(JSON.parse(String(init?.body)));
      return json(calls.length === 2 ? { error: "STALE_REVISION" } : { revision: 2 });
    }
    if (url.pathname.endsWith("ai_runtime_settings")) return json(row);
    if (url.pathname.endsWith("ai_runtime_settings_history")) return json(url.searchParams.has("revision") ? { settings } : []);
    return json([]);
  };
  const client = createClient(project, "fixture", { global: { fetch: fixtureFetch }, auth: { persistSession: false, autoRefreshToken: false } });
  const identity = (id: string, token: string, is_anonymous = false) => ({
    user: { id, email: "fixture@example.com", is_anonymous, email_confirmed_at: now.toISOString(),
      user_metadata: { aal: "aal2", role: "admin" } },
    accessToken: token,
    userClient: client,
  });
  const run = (
    operation: "read" | "update" | "rollback",
    auth: ReturnType<typeof identity> | null,
    data: unknown = { expectedRevision: 1, reason: "Reduce testing allowance", settings: { ...settings, globalDailyLimit: 24 } },
    deployment = env,
    origin = site,
  ) => handleAdminAiSettings(new Request(endpoint, {
    headers: { origin, "content-type": "application/json", "x-aal": "aal2" },
    method: operation === "read" ? "GET" : operation === "update" ? "PATCH" : "POST",
    body: operation === "read" ? undefined : JSON.stringify(data),
  }), operation, {
    env: deployment, now,
    authenticate: async () => auth as never,
    createService: () => { privileged += 1; return client; },
  });

  for (const [id, result] of [
    [null, 401],
    [identity(administrator, high, true), 403],
    [identity(customer, signer("aal2", customer)), 403],
    [identity(administrator, low), 403],
    [identity(administrator, forged), 403],
    [identity(administrator, signer("aal2", administrator, 601)), 403],
    [identity(administrator, signer("aal2", customer)), 403],
  ] as const) assert.equal((await run("update", id)).status, result);
  assert.equal((await run("update", identity(administrator, high), undefined, { ...env, HITOWN_PLATFORM_ADMIN_USER_IDS: "" })).status, 403);
  assert.equal((await run("update", identity(administrator, high), undefined, env, "https://other.invalid")).status, 403);
  assert.equal(privileged, 0);
  const read = await run("read", identity(administrator, low));
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  const view = await read.json();
  assert.equal(view.canWrite, false);
  assert.equal(view.row.revision, 1);
  resetRateLimitsForTests();
  assert.equal((await run("update", identity(administrator, low), { bogus: 1 })).status, 403);
  assert.equal((await run("update", identity(administrator, high), {
    expectedRevision: 1, reason: "A".repeat(5000), settings,
  })).status, 413);
  assert.equal((await run("update", identity(administrator, high))).status, 200);
  assert.equal(calls[0].p_actor, administrator);
  assert.equal(calls[0].p_allow_public, false);
  assert.equal((await run("update", identity(administrator, high))).status, 409);
  const restored = await run("rollback", identity(administrator, high), {
    expectedRevision: 2, restoreRevision: 1, reason: "Restore the previous test values",
  });
  assert.equal(restored.status, 200);
  assert.equal(calls[2].p_restore_revision, 1);
  assert.equal(calls[2].p_settings, null);
});

test("runtime caps and provider credentials fail closed without discarding direct eligibility", async () => {
  const resolve = (overrides: object, database = row) => {
    const service = createClient(project, "fixture", {
      global: { fetch: async () => database ? json(database) : new Response(null, { status: 503 }) },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return resolveEffectiveAiSettings({ ...env, ...overrides }, { service });
  };
  const policy = deploymentAiPolicy(env);
  assert.equal(validateRuntimeSelection({ ...settings, globalDailySpendCapUsd: 0.51 }, policy, env), "DEPLOYMENT_CEILING");
  assert.equal(validateRuntimeSelection({ ...settings, model: "unknown" }, policy, env), "UNSUPPORTED_MODEL");
  assert.equal(validateRuntimeSelection({ ...settings, provider: "openai", model: "gpt-4o-mini" }, policy, env), "PROVIDER_CREDENTIALS_MISSING");
  assert.equal(validateRuntimeSelection({ ...settings, publicEnabled: true }, policy, env), "PUBLIC_ACTIVATION_BLOCKED");
  assert.equal((await resolve({ HITOWN_AI_ALLOW_PUBLIC_ACTIVATION: "true" }, {
    ...row, settings: { ...settings, publicEnabled: true } as never,
  })).publicEnabled, false);
  const stop = await resolve({ HITOWN_AI_MODEL_EMERGENCY_STOP: "true" });
  assert.equal(stop.pauseReason, "deployment");
  assert.equal(stop.controlledTesting, true);
  const pause = await resolve({ AI_GLOBAL_DAILY_LIMIT: "22" }, { ...row, settings: { ...settings, modelPaused: true } as never });
  assert.equal(pause.pauseReason, "runtime");
  assert.equal(pause.limits.globalDailyLimit, 22);
  assert.equal(pause.controlledTesting, true);
  const down = await resolve({}, null as never);
  assert.equal(down.pauseReason, "unavailable");
  assert.equal(down.controlledTesting, false);
  assert.equal(down.limits.globalDailySpendCapUsd, 0);
});
