# `hitown-edge-gateway` — Cloudflare Worker (API v1.1)

Server-to-server integration bridge and signed webhook receiver for **Hi!Town × Niaga AI Integration API v1.1**.

## Endpoints

| Method | Path | Behavior |
|---|---|---|
| `GET` | `/health` | Health check (`spec_version: "1.1"`) |
| `GET` | `/v1/hitown/merchants` | Signs & proxies to Niaga AI (preserving exact raw query string) |
| `GET` | `/v1/hitown/merchants/:merchant_id/catalog` | Signs & proxies outlet catalog |
| `POST` | `/v1/hitown/inquiries` | Requires `Idempotency-Key`, enforces `<= 32 KiB` body limit, signs exact raw bytes & forwards |
| `GET` | `/v1/hitown/inquiries/:inquiry_id/status` | Signs & proxies live inquiry status |
| `POST` | `/webhooks/niaga-ai/inquiry-status` | Verifies `X-Key-Id`, `X-Niaga-Timestamp` (`±300s`), `X-Niaga-Nonce` (KV replay check), `X-Niaga-Signature` (`timingSafeEqual`), `event_id` consistency & deduplication, then forwards to `HITOWN_WEBHOOK_SYNC_URL` |

## Setup, Secrets & Deployment

```bash
cd worker
npm install

# 1. Authenticate Wrangler (interactive browser login or set CLOUDFLARE_API_TOKEN)
npx wrangler login

# 2. Provision KV namespaces and copy the returned IDs into worker/wrangler.toml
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
```

The proxy uses the HTTPS `NIAGA_AI_BASE_URL` and `OUTBOUND_KEY_ID` from
`wrangler.toml`. Provision the Niaga Bearer as `NIAGA_API_KEY` and its
64-character hex HMAC key as `NIAGA_SIGNING_KEY_HEX`. The Worker decodes
the hex to raw bytes for signing. The Hi!Town server authenticates to the
Worker by sending a separate `HITOWN_GATEWAY_AUTH_TOKEN` as a Bearer token.
Keep `HITOWN_WEBHOOK_SYNC_URL` empty until the receiver is ready.
