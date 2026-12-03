# `hitown-edge-gateway` â€” Cloudflare Worker (API v1.1)

Server-to-server integration bridge and signed webhook receiver for **Hi!Town Ã— Niaga AI Integration API v1.1**.

## Endpoints

| Method | Path | Behavior |
|---|---|---|
| `GET` | `/health` | Health check (`spec_version: "1.1"`) |
| `GET` | `/v1/hitown/marketplace-config` | Signs & proxies the authoritative registry and preserves conditional revalidation |
| `GET` | `/v1/hitown/events`, `/v1/hitown/events/:event_id` | Signs & proxies the configured Niaga event routes |
| `GET` | `/v1/hitown/merchants` | Signs & proxies to Niaga AI (preserving exact raw query string) |
| `GET` | `/v1/hitown/merchants/:merchant_id/catalog` | Signs & proxies outlet catalog |
| `POST` | `/v1/hitown/inquiries` | Requires `Idempotency-Key`, enforces `<= 32 KiB` body limit, signs exact raw bytes & forwards |
| `GET` | `/v1/hitown/inquiries/:inquiry_id/status` | Signs & proxies live inquiry status |
| `POST` | `/webhooks/niaga-ai/inquiry-status` | Verifies `X-Key-Id`, `X-Niaga-Timestamp` (`Â±300s`), `X-Niaga-Nonce` (KV replay check), `X-Niaga-Signature` (`timingSafeEqual`), `event_id` consistency & deduplication, then forwards to `HITOWN_WEBHOOK_SYNC_URL` |

## Rate limits and KV

Wrangler 4.36.0 or newer supports the native `ratelimits` configuration. The
gateway uses these bindings with 60-second windows.

| Binding | Requests / minute | Key scope |
|---|---:|---|
| `PRE_AUTH_RATE_LIMIT` | 120 | Source, with verified gateway callers separated from public and webhook traffic |
| `DISCOVERY_RATE_LIMIT` | 60 | Principal and route, with separate buckets for discovery, marketplace config, event list, and event detail |
| `CATALOG_RATE_LIMIT` | 120 | Principal |
| `INQUIRY_CREATE_RATE_LIMIT` | 30 | Principal |
| `INQUIRY_OUTLET_RATE_LIMIT` | 10 | Trimmed outlet ID, hashed to a fixed-length key |
| `INQUIRY_STATUS_RATE_LIMIT` | 120 | Principal |

The gateway checks the Bearer token in constant time to choose the source bucket,
then applies the source limit before returning an authentication decision or
contacting Niaga AI. The source key uses a valid `CF-Connecting-IP` on requests
with Cloudflare edge metadata. Calls without that metadata use a shared fallback
within their respective bucket, including PWA service-binding calls. The limiter
ignores `X-Forwarded-For` and uses the configured outbound key ID for the single
gateway principal. Keep the rate-limit namespace IDs stable. Version preview URLs
are disabled because they inherit production bindings. Use different namespace
IDs if deploying a separate preview Worker.

Cloudflare limits are approximate and apply per Cloudflare location. A native
rejection returns `429` with `Retry-After: 60`. A missing or unavailable binding
returns `503` with `Retry-After: 30`. Niaga AI applies its own per-principal
limits, per-outlet inquiry limits, and inquiry idempotency. See [Cloudflare's
Rate Limiting API documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

Ordinary requests use zero KV operations. The PWA does not send an optional
inbound `X-HiTown-Nonce`. When an authenticated caller supplies one, the gateway
validates it after admission and checks and writes its replay marker in
`NONCE_STORE`. A detected replay returns `409`, and storage failure returns
`503`. Every outbound upstream attempt generates its own signing nonce. When a
callback is configured, a valid signed webhook checks and writes a nonce marker,
checks the event marker, and records the event after downstream success.
Production callback forwarding stays disabled while the callback URL is empty.
KV's eventually consistent read-then-write checks can miss simultaneous repeats
and are separate from Niaga AI's atomic inbound nonce claim.

## Setup, Secrets & Deployment

```bash
cd worker
npm ci

# 1. Authenticate Wrangler (interactive browser login or set CLOUDFLARE_API_TOKEN)
npx wrangler login

# 2. Only for a fresh installation, provision KV namespaces.
# For the existing gateway, preserve both NONCE_STORE IDs in wrangler.toml.
npx wrangler kv namespace create NONCE_STORE
npx wrangler kv namespace create NONCE_STORE --preview

# 3. Configure Worker secrets via Wrangler before opening the proxy to callers.
# Required: NIAGA_API_KEY, NIAGA_SIGNING_KEY_HEX, HITOWN_GATEWAY_AUTH_TOKEN.
# Keep callback secrets unset until receiver verification.

# 4. Verify the selected account, Worker, and [vars] before deployment.
npx wrangler deployments status --name hitown-edge-gateway
```

## Verification

```bash
cd worker
npm run typecheck
npm test
node tests/gateway-workerd.mjs
```

The proxy uses the HTTPS `NIAGA_AI_BASE_URL` and `OUTBOUND_KEY_ID` from
`wrangler.toml`. Provision the Niaga Bearer as `NIAGA_API_KEY` and its
64-character hex HMAC key as `NIAGA_SIGNING_KEY_HEX`. The Worker decodes
the hex to raw bytes for signing. The Hi!Town server authenticates to the
Worker by sending a separate `HITOWN_GATEWAY_AUTH_TOKEN` as a Bearer token.
Keep `HITOWN_WEBHOOK_SYNC_URL` empty until the receiver is ready.

The workerd check runs a Wrangler dry-run bundle with the configured native
limits, isolated local KV, a mock Niaga upstream, and a local PWA service binding.

## Rollback

Record the active Worker version before deploying. If a gateway regression
requires rollback, run `npx wrangler rollback <previous-version-id> --name
hitown-edge-gateway` from `worker/`, then verify deployment status and
authenticated discovery. Rolling back to the KV counters can restore the
original rate-limit storage `503` errors.
