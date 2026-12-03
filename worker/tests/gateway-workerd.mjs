import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { unstable_readConfig } from "wrangler";

const workerDir = fileURLToPath(new URL("../", import.meta.url));
const configPath = join(workerDir, "wrangler.toml");
const config = unstable_readConfig({ config: configPath });
const expectedLimits = {
  PRE_AUTH_RATE_LIMIT: 120,
  DISCOVERY_RATE_LIMIT: 60,
  CATALOG_RATE_LIMIT: 120,
  INQUIRY_CREATE_RATE_LIMIT: 30,
  INQUIRY_OUTLET_RATE_LIMIT: 10,
  INQUIRY_STATUS_RATE_LIMIT: 120,
};
assert.deepEqual(Object.fromEntries(
  config.ratelimits.map(({ name, simple }) => [name, simple.limit])
), expectedLimits);
assert.equal(new Set(config.ratelimits.map(({ namespace_id }) => namespace_id)).size, config.ratelimits.length);
assert.ok(config.ratelimits.every(({ simple }) => simple.period === 60));

const tempRoot = realpathSync(tmpdir());
const bundleDir = mkdtempSync(join(tempRoot, "hitown-gw01-workerd-"));
const gatewayToken = "workerd-test-gateway-token";
const upstreamToken = "workerd-test-niaga-token";
const signingKey = "a7".repeat(32);
const gatewayOrigin = "https://gateway.test";
const niagaOrigin = "https://niaga.test";
const discovery = "/v1/hitown/merchants?town=batu%5Fpahat";
const catalog = "/v1/hitown/merchants/m_test/catalog?outlet_id=out_test";
const marketplace = "/v1/hitown/marketplace-config";
const upstreamRequests = [];
const textVar = (value) => ({ type: "text", value });
const moduleManifest = (contents) => ({
  mainModule: "index.js",
  modules: { "index.js": { type: "esm", contents } },
});
let runtime;

try {
  execFileSync(process.execPath, [
    join(workerDir, "node_modules", "wrangler", "bin", "wrangler.js"),
    "deploy", "--config", configPath, "--dry-run", "--outdir", bundleDir,
  ], { cwd: workerDir, env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: "inherit" });

  runtime = new Miniflare({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        config: {
          name: config.name,
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          manifest: moduleManifest(readFileSync(join(bundleDir, "index.js"), "utf8")),
          env: {
            NIAGA_AI_BASE_URL: textVar(niagaOrigin),
            OUTBOUND_KEY_ID: textVar(config.vars.OUTBOUND_KEY_ID),
            HITOWN_GATEWAY_AUTH_TOKEN: textVar(gatewayToken),
            NIAGA_API_KEY: textVar(upstreamToken),
            NIAGA_SIGNING_KEY_HEX: textVar(signingKey),
            ...Object.fromEntries(config.kv_namespaces.map(({ binding, preview_id }) => [
              binding, { type: "kv", id: preview_id },
            ])),
            ...Object.fromEntries(config.ratelimits.map(({ name, namespace_id, simple }) => [
              name, { type: "rate-limit", namespace: namespace_id, simple },
            ])),
          },
        },
        dev: {
          outboundService: {
            type: "fetcher",
            handler: async (request) => {
              const url = new URL(request.url);
              const timestamp = request.headers.get("X-HiTown-Timestamp");
              const nonce = request.headers.get("X-HiTown-Nonce");
              const keyId = request.headers.get("X-Key-Id");
              const signature = request.headers.get("X-HiTown-Signature");
              const canonical = [
                "GET", url.pathname, url.search.slice(1), timestamp, nonce, keyId, "",
                "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
              ].join("\n");
              const expected = "sha256=" + createHmac("sha256", Buffer.from(signingKey, "hex"))
                .update(canonical).digest("hex");
              assert.equal(url.origin, niagaOrigin);
              assert.equal(request.headers.get("Authorization"), "Bearer " + upstreamToken);
              assert.equal(signature, expected);
              upstreamRequests.push({ path: url.pathname + url.search, nonce });
              if (request.headers.get("If-None-Match") === '"test-catalog"') {
                return new Response(null, { status: 304, headers: { ETag: '"test-catalog"' } });
              }
              return Response.json({ ok: true }, { headers: { ETag: '"test-catalog"' } });
            },
          },
        },
      },
      {
        config: {
          name: "pwa-service-fixture",
          compatibilityDate: config.compatibility_date,
          manifest: moduleManifest(`export default { fetch(request, env) {
            const input = new URL(request.url);
            return env.GATEWAY_SERVICE.fetch(${JSON.stringify(gatewayOrigin)} + input.pathname + input.search, {
              headers: { Authorization: "Bearer " + env.TEST_GATEWAY_TOKEN }
            });
          } };`),
          env: {
            GATEWAY_SERVICE: { type: "worker", worker: config.name },
            TEST_GATEWAY_TOKEN: textVar(gatewayToken),
          },
        },
      },
    ],
  });
  const address = await runtime.ready;
  console.log(`Local workerd ${address.origin}, test process ${process.pid}, bundle ${bundleDir}`);
  const kv = await runtime.getKVNamespace("NONCE_STORE", config.name);
  const pwa = await runtime.getWorker("pwa-service-fixture");
  const publicGateway = await runtime.getWorker(config.name);
  const direct = (path, headers = {}) => publicGateway.fetch(gatewayOrigin + path, { headers });
  const service = (path) => pwa.fetch("https://pwa.test" + path);

  assert.equal((await direct(discovery, { "X-Forwarded-For": "192.0.2.123" })).status, 401);
  assert.equal(upstreamRequests.length, 0);

  const parallel = await Promise.all([discovery, marketplace, catalog].flatMap((path) =>
    Array.from({ length: 8 }, () => service(path))
  ));
  for (const response of parallel) {
    assert.equal(response.status, 200, await response.text());
  }
  assert.equal(upstreamRequests.length, 24);
  assert.equal(new Set(upstreamRequests.map(({ nonce }) => nonce)).size, 24);
  assert.ok(upstreamRequests.some(({ path }) => path === discovery));
  assert.deepEqual((await kv.list()).keys, []);

  for (let i = 8; i < expectedLimits.DISCOVERY_RATE_LIMIT; i++) {
    const response = await service(discovery);
    assert.equal(response.status, 200, await response.text());
  }
  const throttled = await service(discovery);
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get("Retry-After"), "60");
  assert.equal((await throttled.json()).error.code, "RATE_LIMIT_EXCEEDED");
  assert.equal((await service(marketplace)).status, 200);

  const nonce = crypto.randomUUID();
  const auth = { Authorization: "Bearer " + gatewayToken };
  const condition = { ...auth, "If-None-Match": '"test-catalog"' };
  const cached = await direct(catalog, condition);
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get("ETag"), '"test-catalog"');
  assert.deepEqual((await kv.list()).keys, []);

  const nonceHeaders = { ...auth, "X-HiTown-Nonce": nonce };
  assert.equal((await direct(catalog, nonceHeaders)).status, 200);
  assert.equal((await direct(catalog, nonceHeaders)).status, 409);
  assert.deepEqual((await kv.list()).keys.map(({ name }) => name), [
    "nonce:outbound:" + config.vars.OUTBOUND_KEY_ID + ":" + nonce,
  ]);
  console.log("Verified native limits, parallel service-binding reads with zero KV keys, route isolation, signed requests, 304, and nonce replay.");
} finally {
  try {
    await runtime?.dispose();
  } finally {
    const path = realpathSync(bundleDir);
    if (dirname(path) === tempRoot && path === bundleDir) rmSync(path, { recursive: true, force: true });
  }
}
