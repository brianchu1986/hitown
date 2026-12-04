# HT-AI06A AI operations console

Open `/admin/ai` after signing in to Hi!Town. The page starts with an access check. Only its read-only `GET /api/admin/ai/overview` response carries monitoring data.

## Owner setup

1. In the Hi!Town Supabase project, find the Auth UUID for each explicitly approved, email-confirmed platform owner. Use the Auth user record. A consumer profile, email domain, or AI pilot allowlist entry grants no console access.
2. Set `HITOWN_PLATFORM_ADMIN_USER_IDS` as a server-only secret on `hitown-pwa`. Enter one UUID or a comma-separated list of UUIDs at the secret prompt. A missing or malformed list denies access. Keep the value out of source, shell arguments, logs, and any `NEXT_PUBLIC_*` setting.

   From the Hi!Town repository root, the owner can stage the binding with:

   ```powershell
   npx wrangler versions secret put HITOWN_PLATFORM_ADMIN_USER_IDS --config ./wrangler.jsonc --name hitown-pwa
   ```

   Inspect the resulting version and deploy it to `hitown-pwa` using the normal version-release workflow. Rotate or remove this authorization through the same owner-controlled release process.
3. Confirm that the owner session loads `/admin/ai` and the overview returns HTTP 200 with `Cache-Control: private, no-store`. Check that a normal customer and an AI pilot outside the administrator list receive HTTP 403. Check that a signed-out request receives HTTP 401 and the page shows only its access prompt.
4. Compare the console against the read-only daily-total queries in [HT-AI07 quota rollout](HT-AI07-quota-rollout.md). Check sign-out or account switching in the same browser. The console should clear the previous account's data.

## Reading the figures

- Quota days are UTC, reset at 8 AM Malaysia time, and include the current UTC day in each filter. The allowance and financial panels always show today's figures.
- `ai_discovery_daily_totals` and `ai_discovery_direct_daily_totals` are the authoritative global counters, including activity retained after customer account deletion. Model terminal counts come from the paid aggregate.
- `ai_discovery_usage` and `ai_discovery_direct_usage` supply recent activity, lease status, and performance samples. The console reads at most the latest 500 detailed rows per ledger plus one to detect truncation. It shows up to 200 combined recent records in pages of 20. Direct status counts depend on the surviving sample.
- A promoted request claims an admission in each ledger. Historical model-ledger admissions can include earlier deterministic actions. Completed model performance uses records with metered tokens, and latency statistics use rows with recorded positive latency.
- Counted exposure is actual plus reserved plus retained usage. Remaining headroom is the configured cap minus counted exposure, floored at zero. Retained charges are conservative holds for unconfirmed usage. Provider cost figures are estimates.

No database migration is required. Roll back the PWA version through the existing release process if needed. Keep the HT-AI07 migration installed.
