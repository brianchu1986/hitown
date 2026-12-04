# HT-AI07 quota rollout

## Accounting

| Admission | Per account per UTC day | Global per UTC day | Budget |
| --- | ---: | ---: | --- |
| Model-assisted | 10 | 25 | 500,000 tokens and USD 0.50 shared globally |
| Direct catalog/event | 60 | 500 | Read-only operation with zero provider tokens and cost |

These are pilot defaults. The public AI and Community Events gates remain off. Both admissions share the existing per-account concurrency limit and request deadline.

A direct request may finish entirely in the read-only executor. If the executor needs the model, one database transaction claims the paid quota and changes that request's direct row to `promoted`. The direct admission remains counted because it admitted catalog work. A denied promotion consumes only the already-admitted direct attempt, and no provider call runs. Request IDs are checked across both ledgers.

The paid ledger still counts earlier requests as originally admitted, including older zero-token requests. The new direct aggregate starts with the first new direct admission. Deleting personal rows preserves both global request aggregates, and paid leases with unknown charges retain conservative budget. Unreported usage after one or more successful provider turns keeps the unreported part of the hold alongside measured actual usage.

The Worker reserves a full per-request token ceiling at the higher configured input/output rate and dispatches against its own hold. Concurrent Workers cannot claim the same unreserved capacity. Provider input sizes and billing are estimates, so the application spend cap is an estimated safeguard.

## Deployment order

1. In the intended Hi!Town database, run the read-only preflight below. Confirm that the previous paid RPCs and retained-spend columns exist. Use an authorized database connection or the Hi!Town project's SQL editor.
2. Apply [202612050004_ai_separate_direct_discovery_quotas.sql](../supabase/migrations/202612050004_ai_separate_direct_discovery_quotas.sql) once through the normal migration process. The migration is a single transaction. It creates no paid usage, deletes no history, and asks PostgREST to refresh its schema cache.
3. Confirm the new RPCs and service-role grants, then confirm that PostgREST sees the new RPC signatures. Compare the existing paid aggregates before and after migration. Compare completed days directly. Concurrent paid traffic can change the current day's totals.
4. From a verified build, deploy only `hitown-pwa` with its explicit `wrangler.jsonc`. Verify `HITOWN_AI_ENABLED=false`, `HITOWN_REQUIRE_AUTHORITATIVE_CONFIG=true`, `HITOWN_WEBHOOKS_ENABLED=false`, and disabled Community Events. Check that an installed PWA receives the `hitown-pwa-v7` update.
5. With a registered allowlisted test account, run the seven-turn Muu Tea Cafe conversation and repeat a deterministic action after model quota is exhausted. Verify the two ledgers using the read-only queries. Do not reset or delete real usage to run this check. The separate direct allowance begins when the new Worker starts using the new RPC.

## Read-only verification

```sql
begin read only;

select to_regprocedure('public.hitown_reserve_ai_discovery_usage(text,uuid,text,text,integer,integer,integer,bigint,numeric,integer,timestamptz,integer,numeric)') as legacy_reserve,
       to_regprocedure('public.hitown_reconcile_ai_discovery_usage(text,uuid,text,integer,integer,numeric,integer,integer,timestamptz,boolean)') as legacy_reconcile,
       to_regclass('public.ai_discovery_daily_totals') as paid_totals,
       to_regclass('public.ai_discovery_direct_daily_totals') as direct_totals,
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'ai_discovery_daily_totals'
           and column_name = 'retained_cost_usd'
       ) as retained_spend_available;

-- Run after migration. Expect service_role only for all three v2 RPCs.
select p.proname,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as customer_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('hitown_admit_ai_discovery_v2', 'hitown_reconcile_direct_discovery_v2', 'hitown_reconcile_model_discovery_v2')
order by p.proname;

select usage_date, requests_count, actual_tokens, reserved_tokens, retained_tokens,
       actual_cost_usd, reserved_cost_usd, retained_cost_usd
from public.ai_discovery_daily_totals
where usage_date >= (now() at time zone 'UTC')::date - 1
order by usage_date;

-- Run after migration. Direct rows have no provider, token, or cost columns.
select usage_date, requests_count
from public.ai_discovery_direct_daily_totals
where usage_date >= (now() at time zone 'UTC')::date - 1
order by usage_date;

select status, count(*) as direct_records
from public.ai_discovery_direct_usage
where usage_date = (now() at time zone 'UTC')::date
group by status order by status;

rollback;
```

## Rollback

Restore the previous `hitown-pwa` Worker version and leave the additive migration installed. Its legacy RPC names and argument shapes remain available. The legacy Worker counts all of its newly admitted requests in the paid ledger as before. Compatibility wrappers enforce shared concurrency and replay with new Workers, bound legacy dispatch to the old Worker's hold, and retain uncertain paid charges. The direct ledger stays available for verification and a later roll-forward.

If migration fails, the transaction rolls back. Keep serving the previous Worker until the database contract is available. Never rerun the historical activation script on top of HT-AI07 or drop the direct tables to roll back Worker traffic.

## Reproduce the checks

Run `npm run typecheck`, `npm test`, `npm run build`, `npx opennextjs-cloudflare build` and `node tests/workerd-ai-runtime.mjs`. Run `node tests/ai-quota-postgres.mjs <postgresql-bin-directory>` with native PostgreSQL binaries. The latter starts a password-protected, loopback-only test cluster in a unique temporary directory, uses independent PostgreSQL sessions, and stops and removes the cluster after the suite.
