# HT-AI06B runtime AI settings

## Precedence

1. `HITOWN_AI_MODEL_EMERGENCY_STOP=true` blocks new paid admissions, promotions, and provider turns. It applies to public and pilot requests. Catalog browsing and otherwise eligible direct actions remain available. The console cannot override it.
2. With `HITOWN_AI_RUNTIME_SETTINGS_ENABLED=true`, the Worker reads the canonical revision from Supabase for each request. Effective allowances are the smaller of the six database settings and the six corresponding `AI_*_LIMIT` / `AI_GLOBAL_DAILY_SPEND_CAP_USD` deployment values. Missing ceilings use the HT-AI07 pilot values. Invalid ceilings or unavailable runtime configuration deny AI admissions. Ordinary Home, Explore, and merchant menus remain available.
3. Runtime public activation requires `HITOWN_AI_ENABLED=true`, `HITOWN_AI_ALLOW_PUBLIC_ACTIVATION=true`, and an enabled database setting. Keep both deployment flags false in production until the owner approves public launch. With public AI disabled, controlled testing requires the runtime flag and the existing server-side pilot allowlist.
4. When runtime settings are explicitly off or unset, the deployment environment remains the compatibility baseline. The legacy admission contract is available through revision 1. Once an audited edit advances the revision, the database declines legacy admissions to protect against stale limits or access rules. Old Workers can still reconcile existing leases and serve the catalog.

Only DeepSeek Flash and OpenAI GPT-4o mini are offered, using the existing adapters and approved pricing entries. A provider must have its server-side credential configured. Each admitted model run retains its original provider, model, and durable hold. An uncached gate runs immediately before each provider call. A call already dispatched, or past its last successful gate just as a pause commits, can complete. The Worker reconciles measured usage and conservatively retains unreported charges.

## Production preflight and apply

1. Verify the active PWA, the platform administrator secret binding, and successful owner access to the HT-AI06A Overview. Record the current paid and direct counters using the read-only queries below.
2. Confirm that both HT-AI07 reconcile RPCs and the admission RPC are visible through PostgREST. Confirm the paid aggregate contains the retained columns. Apply [the exact versioned migration](../supabase/migrations/202612050005_ai_runtime_settings.sql) using the approved production migration workflow. The migration seeds one revision and its audit row in a single transaction. It leaves usage and reconciliation intact.
3. Run the read-only checks below. Verify the old admission signature and both reconcile signatures remain visible and that PostgREST resolves the two new RPCs for `service_role`. Use its authenticated OpenAPI document or a safe read-only request. A write RPC must not be invoked for migration verification.
4. Verify the existing Worker still serves the catalog, has public AI off, and retains the owner binding. Deploy only `hitown-pwa` from the reviewed committed build with the root `wrangler.jsonc`. The new deployment enables runtime settings, leaves public activation disabled, and preserves secrets, service bindings, Community Events and webhook policy. Keep gateway traffic unchanged.
5. Verify the production Overview, settings, and history. In a current AAL1 session, attempt a valid low-impact change and confirm HTTP 403 before any telemetry write. Enroll or verify TOTP using the console. The server validates the bearer JWT with Supabase and requires a TOTP authentication method within the last 10 minutes. If a code or enrollment is unavailable, leave writes pending.

```sql
begin read only;
select revision, settings, updated_at from public.ai_runtime_settings;
select revision, operation, updated_at from public.ai_runtime_settings_history order by revision desc limit 5;
select p.proname,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as customer,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'hitown_update_ai_runtime_settings', 'hitown_admit_ai_discovery_v3',
  'hitown_admit_ai_discovery_v2', 'hitown_admit_ai_discovery_quota_engine',
  'hitown_reconcile_direct_discovery_v2', 'hitown_reconcile_model_discovery_v2');
select t.name, has_table_privilege('service_role', t.name, 'SELECT') as service_read,
       has_table_privilege('service_role', t.name, 'INSERT,UPDATE,DELETE') as service_write,
       has_table_privilege('authenticated', t.name, 'SELECT') as customer_read,
       has_table_privilege('anon', t.name, 'SELECT') as anon_read
from (values ('public.ai_runtime_settings'), ('public.ai_runtime_settings_history')) t(name);
select usage_date, requests_count, actual_tokens, reserved_tokens, retained_tokens,
       actual_cost_usd, reserved_cost_usd, retained_cost_usd
from public.ai_discovery_daily_totals order by usage_date desc limit 7;
select usage_date, requests_count
from public.ai_discovery_direct_daily_totals order by usage_date desc limit 7;
rollback;
```

Expect revision 1 with a single seed audit entry. Expected seed is DeepSeek Flash, public AI off, controlled testing on, model running, model caps 10/25, direct caps 60/500, token cap 500,000, and estimated spend cap USD 0.50. Expect service-only RPC grants except for the internal quota engine, which is owner-only. Both runtime tables grant service-role reads only and deny customer and anonymous reads. Settings changes do not update the accounting tables.

## Owner acceptance and rollback

With fresh TOTP verification, lower a quota without increasing exposure and enter a concise reason. Verify the new revision and previous/current values in History. Roll back to the seed and verify a new revision with the original values. Compare the counters across the settings operations before deliberately making discovery requests.

Pause execution, confirm a new model request is blocked, and try a grounded direct menu action. Restore the initial settings with an audited rollback. Check that public activation is still unavailable and ordinary accounts cannot read settings or history. If the pilot still has quota, verify one allowlisted model request after restoration. Keep all real usage records.

The write RPC acquires an exclusive lock on the canonical row before checking the expected revision and appending audit history. Admission v3 takes a shared lock on the same row before entering the HT-AI07 quota engine. If an edit commits first, a request carrying an older revision receives a conflict without charging either ledger for that admission. A request admitted earlier holds its existing reservation. Settings and audit history commit together.

Use History to restore an older approved configuration through a new revision. The same MFA, input, and current ceiling checks apply. If the Worker itself must be rolled back, use a known compatible HT-AI06B version. Returning to HT-AI06A keeps browsing and reconciliation available. After the first edit, HT-AI06A discovery stays closed until a compatible Worker is restored. Keep the additive migration, its audit history, and both paid and direct ledgers installed.
