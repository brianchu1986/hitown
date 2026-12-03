import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { SEED_MERCHANTS, SEED_OUTLETS, SEED_PRODUCTS } from "@/data/batu-pahat-seed";
import { executeInquirySubmission } from "@/lib/inquiry-service";
import {
  MARKETPLACE_CONFIG_MAX_STALE_MS,
  MARKETPLACE_CONFIG_REFRESH_MS,
  MARKETPLACE_CONFIG_SYNC_KEY,
  MarketplaceConfigManager,
  parsePersistedSyncStateRow,
  type MarketplaceConfigPersistenceAdapter,
} from "@/lib/marketplace-config";
import {
  applyInquiryStatusUpdate,
  computeCanonicalInquiryHash,
  DurablePersistenceError,
  generateGuestAccessToken,
  getAuthorizedInquiry,
  hashGuestAccessToken,
  resetMemoryStoreForTests,
  sealGuestAccessToken,
  setLiveInquiryAdapterForTests,
  toPublicInquiryStatus,
  unsealGuestAccessToken,
  verifyGuestAccessToken,
  type DurableInquiryPersistenceAdapter,
} from "@/lib/inquiry-store";
import type { InquiryRecord } from "@/types/hitown";

const MIGRATION_FILES = [
  "supabase/migrations/202611280001_initial_schema.sql",
  "supabase/migrations/202611280002_rls_policies.sql",
  "supabase/migrations/202611290001_live_sync_metadata.sql",
  "supabase/migrations/202611300001_durable_inquiry_rpcs.sql",
  "supabase/migrations/202612010001_nationwide_marketplace_config.sql",
  "supabase/migrations/202612020001_customer_identity_sync_gamification.sql",
  "supabase/migrations/202612030001_customer_sync_security_hardening.sql",
  "supabase/migrations/202612030002_ht_m10c_security_lock.sql",
  "supabase/migrations/202612030003_clear_personalization_clock_skew_fix.sql",
];

async function createMigratedPostgres(): Promise<PGlite> {
  const db = new PGlite();

  // Supabase-compatible auth schema + role shims inside real PostgreSQL
  await db.exec(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin bypassrls;
      end if;
    end $$;

    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key
    );
    create or replace function auth.uid()
    returns uuid
    language sql
    stable
    as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    grant usage on schema public to anon, authenticated, service_role;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);

  for (const relPath of MIGRATION_FILES) {
    // PostgreSQL 13+ provides gen_random_uuid() natively; PGlite omits the legacy pgcrypto extension
    const sql = fs
      .readFileSync(path.join(process.cwd(), relPath), "utf8")
      .replace(/^\s*create\s+extension\s+if\s+not\s+exists\s+"pgcrypto";\s*$/gim, "");
    await db.exec(sql);
  }

  // Mirror Supabase default table grants (RLS policies still govern row visibility;
  // operational tables explicitly revoked in 202611280002 & consumer tables revoked from anon in 202612020001 remain revoked)
  await db.exec(`
    grant select, insert, update, delete on
      public.towns,
      public.categories,
      public.merchants,
      public.outlets,
      public.products,
      public.product_option_groups,
      public.product_options,
      public.inquiries,
      public.inquiry_items,
      public.inquiry_status_history
    to anon, authenticated;

    grant select, insert, update, delete on
      public.consumer_profiles
    to authenticated;

    grant all on all tables in schema public to service_role;
  `);

  // Insert 1 fictional merchant & outlet strictly inside the ephemeral in-memory Postgres instance
  await db.exec(`
    insert into public.merchants (id, slug, merchant_name, category_id, is_active)
    values ('m_pg_test_01', 'pg-test-cafe', 'Synthetic Test Cafe', 'coffee-tea', true);

    insert into public.outlets (
      id, merchant_id, town_id, outlet_name, address_line, area_label,
      is_open, accepting_inquiries, fulfillment_modes, contact_channels, is_active
    )
    values (
      'out_pg_test_01', 'm_pg_test_01', 'batu_pahat', 'Batu Pahat Test Outlet',
      '123 Jalan Test, Batu Pahat', 'Town Center',
      true, true, array['self_pickup', 'merchant_delivery']::text[],
      '{"whatsapp_e164":"+601100000001","phone_e164":"+601100000001"}'::jsonb,
      true
    );
  `);

  return db;
}

/**
 * Bridges `DurableInquiryPersistenceAdapter` directly to the REAL PostgreSQL RPCs
 * inside PGlite so `executeInquirySubmission` and `getAuthorizedInquiry` exercise
 * the actual PL/pgSQL functions, constraints, and byte-level TEXT persistence.
 */
function createPGliteRpcAdapter(
  db: PGlite,
  faults: { failReserve?: boolean; failFinalize?: boolean } = {}
): DurableInquiryPersistenceAdapter {
  async function loadInquiryByHitownId(hitownInquiryId: string): Promise<{
    row: Record<string, unknown>;
    items: Record<string, unknown>[];
    history: Record<string, unknown>[];
  } | null> {
    const inqRes = await db.query<Record<string, unknown>>(
      `select * from public.inquiries where hitown_inquiry_id = $1`,
      [hitownInquiryId]
    );
    if (inqRes.rows.length === 0) return null;
    const row = inqRes.rows[0];
    const itemsRes = await db.query<Record<string, unknown>>(
      `select * from public.inquiry_items where inquiry_id = $1 order by created_at asc`,
      [row.id]
    );
    const histRes = await db.query<Record<string, unknown>>(
      `select * from public.inquiry_status_history where inquiry_id = $1 order by status_version asc`,
      [row.id]
    );
    return { row, items: itemsRes.rows, history: histRes.rows };
  }

  function toRecord(loaded: {
    row: Record<string, unknown>;
    items: Record<string, unknown>[];
    history: Record<string, unknown>[];
  }): InquiryRecord {
    const r = loaded.row;
    return {
      hitown_inquiry_id: String(r.hitown_inquiry_id),
      niaga_inquiry_id: r.niaga_inquiry_id ? String(r.niaga_inquiry_id) : null,
      idempotency_key: String(r.idempotency_key),
      catalog_version: String(r.catalog_version || "cat_unknown"),
      issued_at: new Date(String(r.issued_at || r.created_at))
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z"),
      language: (String(r.language || "en") as InquiryRecord["language"]),
      request_body_hash: r.request_body_hash ? String(r.request_body_hash) : null,
      submission_body_raw: typeof r.submission_body_raw === "string" ? r.submission_body_raw : null,
      submission_payload: (r.submission_payload as Record<string, unknown> | null) ?? null,
      merchant_id: String(r.merchant_id),
      merchant_name: String(r.merchant_name_snapshot || r.merchant_id),
      outlet_id: String(r.outlet_id),
      outlet_name: String(r.outlet_name_snapshot || r.outlet_id),
      town_id: String(r.town_id),
      contact_channels: (r.contact_channels_snapshot as InquiryRecord["contact_channels"]) || {},
      customer_name: String(r.customer_name),
      customer_phone_e164: String(r.customer_phone_e164),
      fulfillment_mode: r.fulfillment_mode as InquiryRecord["fulfillment_mode"],
      preferred_pickup_time: r.preferred_pickup_time ? String(r.preferred_pickup_time) : null,
      delivery_area_note: r.delivery_area_note ? String(r.delivery_area_note) : null,
      customer_note: r.customer_note ? String(r.customer_note) : null,
      estimated_subtotal_sen: Number(r.estimated_subtotal_sen),
      currency: "MYR",
      pricing_status: "estimated",
      payment_handled_by: "merchant",
      delivery_fee_sen: null,
      privacy_notice_version: String(r.privacy_notice_version),
      privacy_consented_at: new Date(String(r.privacy_consented_at)).toISOString(),
      marketing_opt_in: Boolean(r.marketing_opt_in),
      delivery_state: r.delivery_state as InquiryRecord["delivery_state"],
      merchant_status: r.merchant_status as InquiryRecord["merchant_status"],
      status_version: Number(r.status_version),
      customer_visible_note: r.customer_visible_note ? String(r.customer_visible_note) : null,
      last_error_code: r.last_error_code
        ? (String(r.last_error_code) as InquiryRecord["last_error_code"])
        : null,
      items: loaded.items.map((i) => ({
        product_id: String(i.product_id),
        product_name_snapshot: String(i.product_name_snapshot),
        unit_price_sen: Number(i.unit_price_sen),
        extra_choice_surcharge_sen: Number(i.extra_choice_surcharge_sen || 0),
        quantity: Number(i.quantity),
        selected_options: (i.selected_options as InquiryRecord["items"][number]["selected_options"]) || [],
        line_subtotal_sen: Number(i.line_subtotal_sen),
        item_note: i.item_note ? String(i.item_note) : undefined,
      })),
      status_history: loaded.history.map((h) => ({
        status: h.status as InquiryRecord["merchant_status"],
        status_version: Number(h.status_version),
        source: h.source as InquiryRecord["status_history"][number]["source"],
        customer_visible_note: h.customer_visible_note ? String(h.customer_visible_note) : null,
        recorded_at: new Date(String(h.recorded_at)).toISOString(),
      })),
      created_at: new Date(String(r.created_at)).toISOString(),
      updated_at: new Date(String(r.updated_at)).toISOString(),
    };
  }

  return {
    async reserveInquiry(params) {
      if (faults.failReserve) {
        throw new DurablePersistenceError("Injected DB failure before upstream submission");
      }
      const tokenSealed = sealGuestAccessToken(params.guestAccessToken);
      if (!tokenSealed) {
        throw new DurablePersistenceError("HITOWN_GUEST_TOKEN_SECRET missing");
      }
      const res = await db.query<{ result: Record<string, unknown> }>(
        `select public.hitown_reserve_inquiry($1::jsonb, $2::jsonb, $3::text, $4::text) as result`,
        [
          JSON.stringify({
            hitown_inquiry_id: params.record.hitown_inquiry_id,
            niaga_inquiry_id: params.record.niaga_inquiry_id ?? null,
            idempotency_key: params.record.idempotency_key,
            merchant_id: params.record.merchant_id,
            outlet_id: params.record.outlet_id,
            town_id: params.record.town_id,
            merchant_name: params.record.merchant_name,
            outlet_name: params.record.outlet_name,
            contact_channels: params.record.contact_channels,
            catalog_version: params.record.catalog_version,
            issued_at: params.record.issued_at,
            language: params.record.language,
            request_body_hash: params.requestBodyHash,
            submission_payload: params.submissionPayload,
            customer_name: params.record.customer_name,
            customer_phone_e164: params.record.customer_phone_e164,
            fulfillment_mode: params.record.fulfillment_mode,
            preferred_pickup_time: params.record.preferred_pickup_time ?? null,
            delivery_area_note: params.record.delivery_area_note ?? null,
            customer_note: params.record.customer_note ?? null,
            estimated_subtotal_sen: params.record.estimated_subtotal_sen,
            currency: params.record.currency,
            privacy_notice_version: params.record.privacy_notice_version,
            privacy_consented_at: params.record.privacy_consented_at,
            marketing_opt_in: params.record.marketing_opt_in,
            guest_access_token_hash: hashGuestAccessToken(params.guestAccessToken),
            delivery_state: params.record.delivery_state,
            merchant_status: params.record.merchant_status,
            status_version: params.record.status_version,
            customer_visible_note: params.record.customer_visible_note ?? null,
            last_error_code: params.record.last_error_code ?? null,
            created_at: params.record.created_at,
          }),
          JSON.stringify(params.record.items),
          tokenSealed,
          params.submissionBodyRaw,
        ]
      );
      const out = res.rows[0].result;
      if (out.outcome === "idempotency_conflict") {
        return { outcome: "idempotency_conflict" };
      }
      if (out.outcome === "idempotent_replay") {
        const loaded = await loadInquiryByHitownId(String(out.hitown_inquiry_id));
        assert.ok(loaded);
        const unsealed = unsealGuestAccessToken(
          out.guest_token_sealed ? String(out.guest_token_sealed) : null,
          String(loaded.row.guest_access_token_hash)
        );
        return {
          outcome: "idempotent_replay",
          inquiry: toRecord(loaded),
          guest_access_token: unsealed,
        };
      }
      const loaded = await loadInquiryByHitownId(params.record.hitown_inquiry_id);
      assert.ok(loaded);
      return {
        outcome: "created",
        inquiry: toRecord(loaded),
        guest_access_token: params.guestAccessToken,
      };
    },

    async finalizeInquiryDelivery(params) {
      if (faults.failFinalize) {
        throw new DurablePersistenceError("Injected DB failure after upstream acceptance");
      }
      const res = await db.query<{ result: Record<string, unknown> }>(
        `select public.hitown_finalize_inquiry_delivery(
          $1::text, $2::text, $3::text, $4::text, $5::integer, $6::integer,
          $7::jsonb, $8::text, $9::text, $10::integer, $11::text
        ) as result`,
        [
          params.hitownInquiryId,
          params.deliveryState,
          params.niagaInquiryId ?? null,
          params.merchantStatus ?? null,
          params.statusVersion ?? null,
          params.estimatedSubtotalSen ?? null,
          params.contactChannels ? JSON.stringify(params.contactChannels) : null,
          params.customerVisibleNote ?? null,
          params.lastErrorCode ?? null,
          params.lastHttpStatus ?? null,
          params.source ?? "consumer_submit",
        ]
      );
      assert.equal(res.rows[0].result.outcome, "updated");
      const loaded = await loadInquiryByHitownId(params.hitownInquiryId);
      assert.ok(loaded);
      return toRecord(loaded);
    },

    async getAuthorizedInquiry(hitownInquiryId, guestAccessToken) {
      const loaded = await loadInquiryByHitownId(hitownInquiryId);
      if (!loaded) return { status: "not_found" };
      if (!verifyGuestAccessToken(guestAccessToken, String(loaded.row.guest_access_token_hash))) {
        return { status: "unauthorized" };
      }
      return { status: "ok", inquiry: toRecord(loaded) };
    },

    async applyStatusUpdate(params) {
      const res = await db.query<{ result: Record<string, unknown> }>(
        `select public.hitown_apply_inquiry_status(
          $1::text, $2::text, $3::text, $4::integer, $5::text,
          $6::text, $7::text, $8::text, $9::jsonb, $10::boolean
        ) as result`,
        [
          params.hitownInquiryId ?? null,
          params.niagaInquiryId ?? null,
          params.merchantStatus,
          params.statusVersion,
          params.customerVisibleNote ?? null,
          params.deliveryState ?? "delivered",
          params.source,
          params.eventId ?? null,
          params.rawPayload ? JSON.stringify(params.rawPayload) : null,
          Boolean(params.signatureValid),
        ]
      );
      const out = res.rows[0].result;
      if (out.outcome === "applied") {
        const loaded = await loadInquiryByHitownId(
          String(out.hitown_inquiry_id || params.hitownInquiryId)
        );
        return { outcome: "applied", inquiry: loaded ? toRecord(loaded) : undefined };
      }
      return { outcome: out.outcome as "duplicate_event" | "stale_version" | "invalid_transition" | "staged_unknown" };
    },
  };
}

describe("Real PostgreSQL Migrations, Atomic RPCs, Byte Preservation & RLS", () => {
  let db: PGlite;
  const prevMode = process.env.NIAGA_AI_MODE;
  const prevSecret = process.env.HITOWN_GUEST_TOKEN_SECRET;

  before(async () => {
    db = await createMigratedPostgres();
    process.env.NIAGA_AI_MODE = "live";
    process.env.HITOWN_GUEST_TOKEN_SECRET = "pg-test-dedicated-secret-0123456789abcdef0123456789abcdef";
  });

  after(async () => {
    setLiveInquiryAdapterForTests(null);
    if (prevMode === undefined) delete process.env.NIAGA_AI_MODE;
    else process.env.NIAGA_AI_MODE = prevMode;
    if (prevSecret === undefined) delete process.env.HITOWN_GUEST_TOKEN_SECRET;
    else process.env.HITOWN_GUEST_TOKEN_SECRET = prevSecret;
    await db.close();
  });

  it("preserves exact submission bytes verbatim across real PostgreSQL persistence & cold-start retry", async () => {
    const adapter = createPGliteRpcAdapter(db);
    setLiveInquiryAdapterForTests(adapter);
    resetMemoryStoreForTests();

    // Deliberately non-alphabetical key ordering + Unicode text so JSONB would reorder keys
    const exactRawJson =
      '{"z_key_order":"preserve-me","hitown_inquiry_id":"ht_pg_bytes_01","merchant_id":"m_pg_test_01","outlet_id":"out_pg_test_01","catalog_version":"cat_pg_v1","issued_at":"2026-11-30T07:00:00Z","language":"zh","customer":{"name":"测试顾客","phone":"+601100000000","contact_permission":true,"privacy_notice_version":"2026-11-v1"},"fulfillment":{"mode":"self_pickup","preferred_time":null},"items":[{"item_id":"itm_pg_1","quantity":1,"expected_unit_price_sen":550,"selected_options":[]}],"expected_subtotal_sen":550,"a_trailing_note":"峇株巴辖"}';
    const expectedBytes = Buffer.from(exactRawJson, "utf8");
    const parsedSubmission = JSON.parse(exactRawJson);
    const idempotencyKey = "aaaaaaaa-1111-4111-8111-111111111111";
    const requestBodyHash = computeCanonicalInquiryHash({
      hitown_inquiry_id: "ht_pg_bytes_01",
      idempotency_key: idempotencyKey,
      raw: exactRawJson,
    });

    const merchant = { ...SEED_MERCHANTS[0], id: "m_pg_test_01", merchant_name: "Synthetic Test Cafe" };
    const outlet = { ...SEED_OUTLETS[0], id: "out_pg_test_01", merchant_id: "m_pg_test_01", town_id: "batu_pahat" };
    const initialRecord: InquiryRecord = {
      hitown_inquiry_id: "ht_pg_bytes_01",
      niaga_inquiry_id: null,
      idempotency_key: idempotencyKey,
      catalog_version: "cat_pg_v1",
      issued_at: "2026-11-30T07:00:00Z",
      language: "zh",
      request_body_hash: requestBodyHash,
      submission_body_raw: exactRawJson,
      submission_payload: parsedSubmission,
      merchant_id: merchant.id,
      merchant_name: merchant.merchant_name,
      outlet_id: outlet.id,
      outlet_name: outlet.outlet_name,
      town_id: "batu_pahat",
      contact_channels: outlet.contact_channels,
      customer_name: "测试顾客",
      customer_phone_e164: "+601100000000",
      fulfillment_mode: "self_pickup",
      preferred_pickup_time: null,
      delivery_area_note: null,
      customer_note: "峇株巴辖",
      estimated_subtotal_sen: 550,
      currency: "MYR",
      pricing_status: "estimated",
      payment_handled_by: "merchant",
      delivery_fee_sen: null,
      privacy_notice_version: "2026-11-v1",
      privacy_consented_at: "2026-11-30T07:00:00Z",
      marketing_opt_in: false,
      delivery_state: "pending_delivery",
      merchant_status: "submitted",
      status_version: 1,
      customer_visible_note: null,
      last_error_code: null,
      items: [
        {
          product_id: "itm_pg_1",
          product_name_snapshot: "Kopi Test",
          unit_price_sen: 550,
          extra_choice_surcharge_sen: 0,
          quantity: 1,
          selected_options: [],
          line_subtotal_sen: 550,
        },
      ],
      status_history: [
        {
          status: "submitted",
          status_version: 1,
          source: "consumer_submit",
          customer_visible_note: null,
          recorded_at: "2026-11-30T07:00:00Z",
        },
      ],
      created_at: "2026-11-30T07:00:00Z",
      updated_at: "2026-11-30T07:00:00Z",
    };

    const capturedPayloads: Uint8Array[] = [];

    // Attempt 1: Upstream times out -> stored as delivery_uncertain in real Postgres
    const first = await executeInquirySubmission({
      initialRecord,
      submission: parsedSubmission,
      submissionBodyRaw: exactRawJson,
      requestBodyHash,
      merchant,
      outlet,
      deps: {
        nowMs: () => Date.parse("2026-11-30T07:00:05Z"),
        submitInquiry: async (_sub, _key, bytes) => {
          capturedPayloads.push(new Uint8Array(bytes));
          return {
            ok: false,
            error_code: "DELIVERY_TIMEOUT",
            delivery_state: "delivery_uncertain",
            http_status: 504,
            retryable: true,
            message: "Timed out",
          };
        },
      },
    });
    assert.equal(first.ok, true);
    if (first.ok) assert.equal(first.httpStatus, 202);

    // Inspect raw Postgres row directly: JSONB reordered keys, while submission_body_raw is byte-for-byte identical
    const pgRow = await db.query<{ submission_body_raw: string; submission_payload: Record<string, unknown> }>(
      `select submission_body_raw, submission_payload from public.inquiries where hitown_inquiry_id = $1`,
      ["ht_pg_bytes_01"]
    );
    assert.equal(
      Buffer.compare(Buffer.from(pgRow.rows[0].submission_body_raw, "utf8"), expectedBytes),
      0
    );
    assert.notEqual(JSON.stringify(pgRow.rows[0].submission_payload), exactRawJson);

    // Simulate Worker cold start (wipe memory) + replay within 5-minute window
    resetMemoryStoreForTests();
    const replay = await executeInquirySubmission({
      initialRecord,
      submission: parsedSubmission,
      submissionBodyRaw: exactRawJson,
      requestBodyHash,
      merchant,
      outlet,
      deps: {
        nowMs: () => Date.parse("2026-11-30T07:02:00Z"),
        checkStatus: async () => ({ kind: "not_found" }),
        submitInquiry: async (sub, key, bytes) => {
          capturedPayloads.push(new Uint8Array(bytes));
          assert.equal(key, idempotencyKey);
          assert.equal(sub.hitown_inquiry_id, "ht_pg_bytes_01");
          assert.equal(sub.issued_at, "2026-11-30T07:00:00Z");
          return {
            ok: true,
            http_status: 201,
            niaga_inquiry_id: "ngt_pg_bytes_01",
            delivery_state: "delivered",
            merchant_status: "submitted",
            status_version: 1,
            estimated_subtotal_sen: 550,
            merchant_contact: { whatsapp: "601100000001", phone: "+601100000001" },
            customer_visible_note: null,
            created_at: "2026-11-30T07:02:01Z",
            updated_at: "2026-11-30T07:02:01Z",
          };
        },
      },
    });

    assert.equal(replay.ok, true);
    assert.equal(capturedPayloads.length, 2);
    assert.equal(Buffer.compare(Buffer.from(capturedPayloads[0]), expectedBytes), 0);
    assert.equal(Buffer.compare(Buffer.from(capturedPayloads[1]), expectedBytes), 0);
    if (replay.ok) {
      assert.equal(replay.httpStatus, 200);
      assert.equal(replay.idempotent_replay, true);
      assert.ok(replay.guest_access_token);
      const auth = await getAuthorizedInquiry("ht_pg_bytes_01", replay.guest_access_token!);
      assert.equal(auth.status, "ok");
      if (auth.status === "ok") {
        const pub = toPublicInquiryStatus(auth.inquiry) as unknown as Record<string, unknown>;
        assert.equal("customer_name" in pub, false);
        assert.equal("customer_phone_e164" in pub, false);
      }
      const wrong = await getAuthorizedInquiry("ht_pg_bytes_01", "b".repeat(64));
      assert.equal(wrong.status, "unauthorized");
    }
  });

  it("rolls back atomic reservation cleanly when child inquiry_items insert fails constraint", async () => {
    const badKey = "bbbbbbbb-2222-4222-8222-222222222222";
    await assert.rejects(
      db.query(
        `select public.hitown_reserve_inquiry($1::jsonb, $2::jsonb, $3::text, $4::text)`,
        [
          JSON.stringify({
            hitown_inquiry_id: "ht_pg_rollback_01",
            idempotency_key: badKey,
            merchant_id: "m_pg_test_01",
            outlet_id: "out_pg_test_01",
            town_id: "batu_pahat",
            catalog_version: "cat_pg_v1",
            issued_at: "2026-11-30T07:00:00Z",
            language: "en",
            request_body_hash: "h".repeat(64),
            customer_name: "Rollback Test",
            customer_phone_e164: "+601100000000",
            fulfillment_mode: "self_pickup",
            estimated_subtotal_sen: 100,
            guest_access_token_hash: "a".repeat(64),
          }),
          // Violates `quantity > 0` check constraint on public.inquiry_items
          JSON.stringify([
            {
              product_id: "itm_bad",
              product_name_snapshot: "Invalid Qty",
              unit_price_sen: 100,
              quantity: 0,
              selected_options: [],
              line_subtotal_sen: 0,
            },
          ]),
          "v2.sealed.test.token",
          '{"hitown_inquiry_id":"ht_pg_rollback_01"}',
        ]
      )
    );

    const orphanInq = await db.query(
      `select count(*)::int as c from public.inquiries where hitown_inquiry_id = 'ht_pg_rollback_01'`
    );
    const orphanJobs = await db.query(
      `select count(*)::int as c from public.inquiry_delivery_jobs where idempotency_key = $1::uuid`,
      [badKey]
    );
    assert.equal(orphanInq.rows[0].c, 0);
    assert.equal(orphanJobs.rows[0].c, 0);
  });

  it("handles concurrent duplicate requests, conflicts, and post-upstream DB failure cleanly via real RPCs", async () => {
    const faults = { failReserve: false, failFinalize: true };
    const adapter = createPGliteRpcAdapter(db, faults);
    setLiveInquiryAdapterForTests(adapter);

    const idemKey = "cccccccc-3333-4333-8333-333333333333";
    const rawJson = JSON.stringify({
      hitown_inquiry_id: "ht_pg_conc_01",
      merchant_id: "m_pg_test_01",
      outlet_id: "out_pg_test_01",
      catalog_version: "cat_pg_v1",
      issued_at: "2026-11-30T07:05:00Z",
      language: "en",
      customer: { name: "Conc User", phone: "+601100000000", contact_permission: true, privacy_notice_version: "2026-11-v1" },
      fulfillment: { mode: "self_pickup", preferred_time: null },
      items: [{ item_id: SEED_PRODUCTS[0].id, quantity: 1, expected_unit_price_sen: 400, selected_options: [] }],
      expected_subtotal_sen: 400,
    });
    const hash = computeCanonicalInquiryHash({ k: idemKey, rawJson });
    const merchant = { ...SEED_MERCHANTS[0], id: "m_pg_test_01" };
    const outlet = { ...SEED_OUTLETS[0], id: "out_pg_test_01", merchant_id: "m_pg_test_01", town_id: "batu_pahat" };
    const baseRecord: InquiryRecord = {
      hitown_inquiry_id: "ht_pg_conc_01",
      niaga_inquiry_id: null,
      idempotency_key: idemKey,
      catalog_version: "cat_pg_v1",
      issued_at: "2026-11-30T07:05:00Z",
      language: "en",
      request_body_hash: hash,
      submission_body_raw: rawJson,
      submission_payload: JSON.parse(rawJson),
      merchant_id: merchant.id,
      merchant_name: merchant.merchant_name,
      outlet_id: outlet.id,
      outlet_name: outlet.outlet_name,
      town_id: "batu_pahat",
      contact_channels: outlet.contact_channels,
      customer_name: "Conc User",
      customer_phone_e164: "+601100000000",
      fulfillment_mode: "self_pickup",
      preferred_pickup_time: null,
      delivery_area_note: null,
      customer_note: null,
      estimated_subtotal_sen: 400,
      currency: "MYR",
      pricing_status: "estimated",
      payment_handled_by: "merchant",
      delivery_fee_sen: null,
      privacy_notice_version: "2026-11-v1",
      privacy_consented_at: "2026-11-30T07:05:00Z",
      marketing_opt_in: false,
      delivery_state: "pending_delivery",
      merchant_status: "submitted",
      status_version: 1,
      customer_visible_note: null,
      last_error_code: null,
      items: [
        {
          product_id: SEED_PRODUCTS[0].id,
          product_name_snapshot: "Test Item",
          unit_price_sen: 400,
          extra_choice_surcharge_sen: 0,
          quantity: 1,
          selected_options: [],
          line_subtotal_sen: 400,
        },
      ],
      status_history: [
        { status: "submitted", status_version: 1, source: "consumer_submit", customer_visible_note: null, recorded_at: "2026-11-30T07:05:00Z" },
      ],
      created_at: "2026-11-30T07:05:00Z",
      updated_at: "2026-11-30T07:05:00Z",
    };

    // Failed DB write AFTER upstream acceptance must return 503 (never 200/201)
    let upstreamPosts = 0;
    const postFail = await executeInquirySubmission({
      initialRecord: baseRecord,
      submission: JSON.parse(rawJson),
      submissionBodyRaw: rawJson,
      requestBodyHash: hash,
      merchant,
      outlet,
      deps: {
        submitInquiry: async () => {
          upstreamPosts += 1;
          return {
            ok: true,
            http_status: 201,
            niaga_inquiry_id: "ngt_pg_conc_01",
            delivery_state: "delivered",
            merchant_status: "submitted",
            status_version: 1,
            estimated_subtotal_sen: 400,
            merchant_contact: { whatsapp: null, phone: null },
            customer_visible_note: null,
            created_at: "2026-11-30T07:05:01Z",
            updated_at: "2026-11-30T07:05:01Z",
          };
        },
      },
    });
    assert.equal(postFail.ok, false);
    if (!postFail.ok) assert.equal(postFail.httpStatus, 503);
    assert.equal(upstreamPosts, 1);

    // Recover DB and run 2 concurrent replays -> both resolve cleanly via status check, 0 extra POSTs
    faults.failFinalize = false;
    const [rep1, rep2] = await Promise.all([
      executeInquirySubmission({
        initialRecord: baseRecord,
        submission: JSON.parse(rawJson),
        submissionBodyRaw: rawJson,
        requestBodyHash: hash,
        merchant,
        outlet,
        deps: {
          checkStatus: async () => ({
            kind: "found",
            status: {
              hitown_inquiry_id: "ht_pg_conc_01",
              niaga_inquiry_id: "ngt_pg_conc_01",
              merchant_id: merchant.id,
              outlet_id: outlet.id,
              status: "submitted",
              status_version: 1,
              customer_visible_note: null,
              updated_at: "2026-11-30T07:05:02Z",
            },
          }),
        },
      }),
      executeInquirySubmission({
        initialRecord: baseRecord,
        submission: JSON.parse(rawJson),
        submissionBodyRaw: rawJson,
        requestBodyHash: hash,
        merchant,
        outlet,
        deps: {
          checkStatus: async () => ({
            kind: "found",
            status: {
              hitown_inquiry_id: "ht_pg_conc_01",
              niaga_inquiry_id: "ngt_pg_conc_01",
              merchant_id: merchant.id,
              outlet_id: outlet.id,
              status: "submitted",
              status_version: 1,
              customer_visible_note: null,
              updated_at: "2026-11-30T07:05:02Z",
            },
          }),
        },
      }),
    ]);
    assert.equal(rep1.ok, true);
    assert.equal(rep2.ok, true);
    assert.equal(upstreamPosts, 1);

    // Conflicting hash on same idempotency_key returns 409 IDEMPOTENCY_CONFLICT
    const conflict = await executeInquirySubmission({
      initialRecord: baseRecord,
      submission: JSON.parse(rawJson),
      submissionBodyRaw: rawJson,
      requestBodyHash: "z".repeat(64),
      merchant,
      outlet,
    });
    assert.equal(conflict.ok, false);
    if (!conflict.ok) {
      assert.equal(conflict.httpStatus, 409);
      assert.equal(conflict.code, "IDEMPOTENCY_CONFLICT");
    }

    const rowCount = await db.query<{ c: number }>(
      `select count(*)::int as c from public.inquiries where idempotency_key = $1::uuid`,
      [idemKey]
    );
    assert.equal(rowCount.rows[0].c, 1);
  });

  it("reconciles skipped intermediate status versions without inventing history and rejects regressions", async () => {
    const adapter = createPGliteRpcAdapter(db);
    setLiveInquiryAdapterForTests(adapter);

    // Reserve a fresh inquiry at submitted (v1)
    const token = generateGuestAccessToken();
    const res = await db.query<{ result: Record<string, unknown> }>(
      `select public.hitown_reserve_inquiry($1::jsonb, $2::jsonb, $3::text, $4::text) as result`,
      [
        JSON.stringify({
          hitown_inquiry_id: "ht_pg_skip_01",
          idempotency_key: "dddddddd-4444-4444-8444-444444444444",
          merchant_id: "m_pg_test_01",
          outlet_id: "out_pg_test_01",
          town_id: "batu_pahat",
          catalog_version: "cat_pg_v1",
          issued_at: "2026-11-30T07:10:00Z",
          language: "en",
          request_body_hash: "s".repeat(64),
          customer_name: "Skip Status User",
          customer_phone_e164: "+601100000000",
          fulfillment_mode: "self_pickup",
          estimated_subtotal_sen: 300,
          guest_access_token_hash: hashGuestAccessToken(token),
        }),
        JSON.stringify([
          {
            product_id: "itm_1",
            product_name_snapshot: "Toast",
            unit_price_sen: 300,
            quantity: 1,
            selected_options: [],
            line_subtotal_sen: 300,
          },
        ]),
        sealGuestAccessToken(token),
        '{"hitown_inquiry_id":"ht_pg_skip_01"}',
      ]
    );
    assert.equal(res.rows[0].result.outcome, "created");

    // Jump directly from submitted (v1) -> completed (v4) (skipping contacted v2 & confirmed v3)
    const jumped = await applyInquiryStatusUpdate({
      hitownInquiryId: "ht_pg_skip_01",
      niagaInquiryId: "ngt_pg_skip_01",
      merchantStatus: "completed",
      statusVersion: 4,
      customerVisibleNote: "Collected by customer",
      deliveryState: "delivered",
      source: "niaga_sync",
    });
    assert.equal(jumped.outcome, "applied");
    assert.equal(jumped.inquiry?.merchant_status, "completed");
    assert.equal(jumped.inquiry?.status_version, 4);
    // Must contain ONLY [v1: submitted, v4: completed] — NO invented v2/v3 rows!
    assert.deepEqual(
      jumped.inquiry?.status_history.map((h) => ({ status: h.status, v: h.status_version })),
      [
        { status: "submitted", v: 1 },
        { status: "completed", v: 4 },
      ]
    );

    // Reject backward status regression (completed v4 -> confirmed v5)
    const backStatus = await applyInquiryStatusUpdate({
      hitownInquiryId: "ht_pg_skip_01",
      merchantStatus: "confirmed",
      statusVersion: 5,
      source: "niaga_sync",
    });
    assert.equal(backStatus.outcome, "invalid_transition");

    // Reject lower status_version regression (v3 < v4)
    const backVersion = await applyInquiryStatusUpdate({
      hitownInquiryId: "ht_pg_skip_01",
      merchantStatus: "completed",
      statusVersion: 3,
      source: "niaga_sync",
    });
    assert.equal(backVersion.outcome, "stale_version");
  });

  it("enforces RLS with populated fictional records and denies RPC execution to anon and authenticated roles", async () => {
    // Populate 2 authenticated consumers + their own inquiries alongside existing guest inquiries
    const userA = "10000000-0000-4000-8000-00000000000a";
    const userB = "20000000-0000-4000-8000-00000000000b";
    await db.exec(`
      insert into auth.users (id) values ('${userA}'), ('${userB}') on conflict do nothing;
      insert into public.consumer_profiles (id, display_name) values ('${userA}', 'User A'), ('${userB}', 'User B') on conflict do nothing;

      insert into public.inquiries (
        hitown_inquiry_id, idempotency_key, consumer_id, merchant_id, outlet_id, town_id,
        customer_name, customer_phone_e164, fulfillment_mode, estimated_subtotal_sen,
        guest_access_token_hash, submission_body_raw
      ) values
      (
        'ht_rls_user_a', 'eeeeeeee-5555-4555-8555-55555555555a', '${userA}', 'm_pg_test_01', 'out_pg_test_01', 'batu_pahat',
        'Private User A', '+601100000011', 'self_pickup', 200, '${"a".repeat(64)}', '{}'
      ),
      (
        'ht_rls_user_b', 'eeeeeeee-5555-4555-8555-55555555555b', '${userB}', 'm_pg_test_01', 'out_pg_test_01', 'batu_pahat',
        'Private User B', '+601100000022', 'self_pickup', 200, '${"b".repeat(64)}', '{}'
      );
    `);

    async function assertRoleDenied(roleSql: string, sql: string) {
      await db.transaction(async (tx) => {
        await tx.exec(roleSql);
        await assert.rejects(tx.query(sql), /permission denied/i);
        await tx.rollback();
      });
    }

    // 1. Verify `anon` role sees public catalog, sees 0 private inquiries, and is denied operational tables + ALL 3 RPCs
    await db.transaction(async (tx) => {
      await tx.exec(`set local role anon;`);

      const towns = await tx.query(`select id from public.towns`);
      assert.equal(towns.rows.length, 4);

      const inq = await tx.query(`select * from public.inquiries`);
      assert.equal(inq.rows.length, 0);

      const items = await tx.query(`select * from public.inquiry_items`);
      assert.equal(items.rows.length, 0);

      const hist = await tx.query(`select * from public.inquiry_status_history`);
      assert.equal(hist.rows.length, 0);
    });

    for (const forbidden of [
      `select * from public.inquiry_delivery_jobs`,
      `select * from public.webhook_events`,
      `select * from public.sync_state`,
      `select public.hitown_reserve_inquiry('{}'::jsonb, '[]'::jsonb, null, '{}')`,
      `select public.hitown_finalize_inquiry_delivery('ht_pg_bytes_01', 'delivered')`,
      `select public.hitown_apply_inquiry_status('ht_pg_bytes_01', null, 'contacted', 2)`,
    ]) {
      await assertRoleDenied(`set local role anon;`, forbidden);
    }

    // 2. Verify `authenticated` (User A) sees ONLY User A's inquiry (never User B or guest rows) and is denied ALL 3 RPCs
    const authRoleSql = `set local role authenticated; set local "request.jwt.claim.sub" = '${userA}';`;
    await db.transaction(async (tx) => {
      await tx.exec(authRoleSql);

      const visible = await tx.query<{ hitown_inquiry_id: string }>(
        `select hitown_inquiry_id from public.inquiries`
      );
      assert.deepEqual(
        visible.rows.map((r) => r.hitown_inquiry_id),
        ["ht_rls_user_a"]
      );
    });

    for (const forbidden of [
      `select * from public.inquiry_delivery_jobs`,
      `select * from public.webhook_events`,
      `select * from public.sync_state`,
      `select public.hitown_reserve_inquiry('{}'::jsonb, '[]'::jsonb, null, '{}')`,
      `select public.hitown_finalize_inquiry_delivery('ht_rls_user_a', 'delivered')`,
      `select public.hitown_apply_inquiry_status('ht_rls_user_a', null, 'contacted', 2)`,
    ]) {
      await assertRoleDenied(authRoleSql, forbidden);
    }
  });

  it("applies 202612010001_nationwide_marketplace_config non-destructively while preserving existing town/category FKs and enforcing town status constraint", async () => {
    const cats = await db.query<{ id: string }>(
      `select id from public.categories where is_active = true order by sort_order asc`
    );
    assert.equal(cats.rows.length, 10);
    const catIds = new Set(cats.rows.map((r) => r.id));
    for (const id of [
      "coffee-tea",
      "local-eats",
      "bakery",
      "groceries",
      "fashion-accessories",
      "beauty-wellness",
      "lifestyle",
      "electronics",
      "local-services",
      "other-businesses",
    ]) {
      assert.equal(catIds.has(id), true, `Missing nationwide category ${id}`);
    }

    // Verify existing towns were backfilled cleanly with state_code & status
    const towns = await db.query<{ id: string; state_code: string; status: string }>(
      `select id, state_code, status from public.towns where id in ('batu_pahat', 'muar') order by id`
    );
    assert.deepEqual(towns.rows, [
      { id: "batu_pahat", state_code: "JHR", status: "active" },
      { id: "muar", state_code: "JHR", status: "coming_soon" },
    ]);

    // Verify check constraint rejects invalid town status values
    await assert.rejects(
      db.query(
        `insert into public.towns (id, name_en, name_bm, name_zh, state, state_code, state_slug, status)
         values ('bad_town', 'Bad', 'Bad', 'Bad', 'Johor', 'JHR', 'johor', 'bogus_status')`
      ),
      /towns_status_check|check constraint/i
    );

    // Verify sync_state has metadata + last_validated_at and preserves last_status constraint
    await assert.rejects(
      db.query(
        `insert into public.sync_state (sync_key, last_status) values ('bad_sync', 'ok')`
      ),
      /check constraint|sync_state_last_status_check/i
    );
  });

  it("persists authoritative marketplace config to PostgreSQL sync_state, updates last_validated_at on 304, fails closed on expired cold-start, and respects empty/deactivated categories without breaking FKs", async () => {
    // Insert a merchant referencing `coffee-tea` to explicitly prove FK preservation when categories deactivate
    await db.query(
      `insert into public.merchants (id, slug, merchant_name, category_id, is_active)
       values ('m_fk_cat_check', 'm_fk_cat_check', 'FK Check Kopitiam', 'coffee-tea', true)
       on conflict (id) do nothing`
    );

    // Real PostgreSQL adapter mirroring createSupabaseMarketplaceConfigAdapter SQL semantics
    const pgAdapter: MarketplaceConfigPersistenceAdapter = {
      async load() {
        const res = await db.query<{
          last_synced_at: Date | string | null;
          last_validated_at: Date | string | null;
          updated_at: Date | string | null;
          metadata: unknown;
        }>(
          `select last_synced_at, last_validated_at, updated_at, metadata
             from public.sync_state
            where sync_key = $1`,
          [MARKETPLACE_CONFIG_SYNC_KEY]
        );
        if (res.rows.length === 0) return null;
        const row = res.rows[0];
        const toIso = (v: Date | string | null) =>
          v instanceof Date ? v.toISOString() : typeof v === "string" ? v : null;
        return parsePersistedSyncStateRow({
          last_synced_at: toIso(row.last_synced_at),
          last_validated_at: toIso(row.last_validated_at),
          updated_at: toIso(row.updated_at),
          metadata: row.metadata,
        });
      },
      async save(snapshot) {
        const validatedAt = snapshot.last_validated_at || snapshot.updated_at;
        await db.query(
          `insert into public.sync_state (
             sync_key, cursor, last_synced_at, last_validated_at, last_status, error_message, metadata
           ) values ($1, $2, $3::timestamptz, $4::timestamptz, 'succeeded', null, $5::jsonb)
           on conflict (sync_key) do update set
             cursor = excluded.cursor,
             last_synced_at = excluded.last_synced_at,
             last_validated_at = excluded.last_validated_at,
             last_status = excluded.last_status,
             error_message = null,
             metadata = excluded.metadata`,
          [
            MARKETPLACE_CONFIG_SYNC_KEY,
            snapshot.config_version,
            snapshot.updated_at,
            validatedAt,
            JSON.stringify({
              schema_version: snapshot.schema_version,
              config_version: snapshot.config_version,
              etag: snapshot.etag,
              updated_at: snapshot.updated_at,
              last_validated_at: validatedAt,
              authoritative: snapshot.authoritative,
              states: snapshot.states,
              towns: snapshot.towns,
              categories: snapshot.categories,
              all_categories: snapshot.all_categories ?? snapshot.categories,
              free_plan_offer: snapshot.free_plan_offer ?? null,
              compatibility: snapshot.compatibility ?? null,
            }),
          ]
        );

        const allCats = snapshot.all_categories ?? snapshot.categories;
        const activeIds = snapshot.categories.map((c) => c.id);
        const activeIdSet = new Set(activeIds);

        for (const cat of allCats) {
          await db.query(
            `insert into public.categories (
               id, name_en, name_bm, name_zh, icon_key, accent_color, sort_order, is_active, config_version
             ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             on conflict (id) do update set
               name_en = excluded.name_en,
               name_bm = excluded.name_bm,
               name_zh = excluded.name_zh,
               icon_key = excluded.icon_key,
               accent_color = excluded.accent_color,
               sort_order = excluded.sort_order,
               is_active = excluded.is_active,
               config_version = excluded.config_version`,
            [
              cat.id,
              cat.name.en,
              cat.name.bm,
              cat.name.zh,
              cat.icon_key,
              cat.accent_color,
              cat.sort_order,
              cat.is_active !== false && activeIdSet.has(cat.id),
              snapshot.config_version,
            ]
          );
        }

        // Deactivate any existing categories not in the authoritative active set WITHOUT deleting rows (preserves FKs)
        if (activeIds.length === 0) {
          await db.query(
            `update public.categories set is_active = false, config_version = $1 where is_active = true`,
            [snapshot.config_version]
          );
        } else {
          await db.query(
            `update public.categories set is_active = false, config_version = $1
              where is_active = true and not (id = any($2::text[]))`,
            [snapshot.config_version, activeIds]
          );
        }

        for (const t of snapshot.towns) {
          await db.query(
            `insert into public.towns (
               id, name_en, name_bm, name_zh, state, state_code, state_slug, status,
               is_active, is_coming_soon, postcodes, center_lat, center_lng, sort_order, config_version
             ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::text[],$12,$13,$14,$15)
             on conflict (id) do update set
               name_en = excluded.name_en,
               name_bm = excluded.name_bm,
               name_zh = excluded.name_zh,
               state = excluded.state,
               state_code = excluded.state_code,
               state_slug = excluded.state_slug,
               status = excluded.status,
               is_active = excluded.is_active,
               is_coming_soon = excluded.is_coming_soon,
               postcodes = excluded.postcodes,
               center_lat = excluded.center_lat,
               center_lng = excluded.center_lng,
               sort_order = excluded.sort_order,
               config_version = excluded.config_version`,
            [
              t.id,
              t.name.en,
              t.name.bm,
              t.name.zh,
              t.state,
              t.state_code,
              t.state_slug,
              t.status,
              t.status === "active",
              t.status === "coming_soon",
              t.postcodes ?? [],
              t.center_lat ?? null,
              t.center_lng ?? null,
              t.sort_order,
              snapshot.config_version,
            ]
          );
        }
      },
      async touchValidatedAt(validatedAtIso, configVersion) {
        await db.query(
          `update public.sync_state
              set cursor = $2,
                  last_validated_at = $3::timestamptz,
                  last_status = 'succeeded',
                  error_message = null,
                  metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{last_validated_at}', to_jsonb($3::text), true)
            where sync_key = $1`,
          [MARKETPLACE_CONFIG_SYNC_KEY, configVersion, validatedAtIso]
        );
      },
    };

    const t0 = Date.UTC(2026, 11, 1, 10, 0, 0);
    const mgr1 = new MarketplaceConfigManager();

    // 1. Live authoritative 200 suspends batu_pahat, activates ipoh, disables electronics, adds pet-care
    const liveSnap = await mgr1.resolveConfig({
      nowMs: t0,
      persistence: pgAdapter,
      fetchConfig: async () => ({
        status: 200,
        etag: '"etag-pg-1"',
        config: {
          config_version: "cfg_pg_v1",
          towns: [
            { id: "batu_pahat", status: "suspended", state_code: "MY-01" },
            { id: "ipoh", status: "active", state_code: "MY-08" },
          ],
          categories: [
            {
              id: "pet-care",
              labels: { en: "Pet Care", bm: "Haiwan", zh: "宠物" },
              icon_key: "pet",
              accent_color: "#0EA5E9",
              sort_order: 1,
              is_active: true,
            },
            {
              id: "coffee-tea",
              labels: { en: "Coffee & Tea", bm: "Kopi & Teh", zh: "咖啡茶饮" },
              icon_key: "coffee",
              accent_color: "#FF6500",
              sort_order: 2,
              is_active: false,
            },
          ],
          free_plan_offer: {
            verified: true,
            plan_name: "Niaga AI Free",
            monthly_fee_sen: 0,
            max_active_outlets: 1,
            includes_product_management: true,
            includes_cashier: true,
            commission_rate_pct: 0,
          },
        },
      }),
    });

    assert.equal(liveSnap.source, "niaga_live");
    assert.equal(liveSnap.authoritative, true);
    assert.equal(liveSnap.towns.find((t) => t.id === "batu_pahat")?.status, "suspended");
    assert.equal(liveSnap.towns.find((t) => t.id === "ipoh")?.status, "active");
    assert.deepEqual(
      liveSnap.categories.map((c) => c.id),
      ["pet-care"]
    );

    // Verify PostgreSQL `sync_state` row used `last_status = 'succeeded'` + `last_validated_at` + `metadata`
    const syncRow = await db.query<{
      last_status: string;
      cursor: string;
      last_validated_at: Date;
    }>(
      `select last_status, cursor, last_validated_at from public.sync_state where sync_key = $1`,
      [MARKETPLACE_CONFIG_SYNC_KEY]
    );
    assert.equal(syncRow.rows.length, 1);
    assert.equal(syncRow.rows[0].last_status, "succeeded");
    assert.equal(syncRow.rows[0].cursor, "cfg_pg_v1");
    assert.equal(syncRow.rows[0].last_validated_at.toISOString(), new Date(t0).toISOString());

    // Verify `coffee-tea` in PostgreSQL was deactivated (NOT deleted, so existing merchants FK stayed intact!)
    const catState = await db.query<{ id: string; is_active: boolean }>(
      `select id, is_active from public.categories where id in ('coffee-tea', 'pet-care') order by id`
    );
    assert.deepEqual(catState.rows, [
      { id: "coffee-tea", is_active: false },
      { id: "pet-care", is_active: true },
    ]);

    // 2. Cold-start recovery within stale window (t0 + 6 min) while upstream is down:
    //    MUST preserve original last_validated_at (t0) and MUST NOT reset freshness to t0 + 6 min!
    const t6m = t0 + MARKETPLACE_CONFIG_REFRESH_MS + 60_000;
    const coldValidMgr = new MarketplaceConfigManager();
    const recovered = await coldValidMgr.resolveConfig({
      nowMs: t6m,
      persistence: pgAdapter,
      fetchConfig: async () => ({
        status: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "upstream down",
      }),
    });
    assert.equal(recovered.source, "supabase_cache");
    assert.equal(recovered.is_expired, false);
    assert.equal(recovered.last_validated_at, new Date(t0).toISOString());
    assert.equal(recovered.towns.find((t) => t.id === "batu_pahat")?.status, "suspended");

    // 3. Successful HTTP 304 revalidation at t0 + 8 min persists new last_validated_at in PostgreSQL!
    const t8m = t0 + 8 * 60_000;
    const revalidated = await coldValidMgr.resolveConfig({
      nowMs: t8m,
      persistence: pgAdapter,
      fetchConfig: async (p) => {
        assert.equal(p?.ifNoneMatch, '"etag-pg-1"');
        return { status: 304, etag: '"etag-pg-1"' };
      },
    });
    assert.equal(revalidated.last_validated_at, new Date(t8m).toISOString());
    const syncRowAfter304 = await db.query<{ last_validated_at: Date }>(
      `select last_validated_at from public.sync_state where sync_key = $1`,
      [MARKETPLACE_CONFIG_SYNC_KEY]
    );
    assert.equal(
      syncRowAfter304.rows[0].last_validated_at.toISOString(),
      new Date(t8m).toISOString()
    );

    // 4. Cold-start AFTER expiry (t8m + MAX_STALE + 60s) while upstream is unavailable:
    //    MUST NOT fall back to baseline, MUST NOT reactivate suspended batu_pahat or disabled coffee-tea!
    const tExpired = t8m + MARKETPLACE_CONFIG_MAX_STALE_MS + 60_000;
    const coldExpiredMgr = new MarketplaceConfigManager();
    const expiredSnap = await coldExpiredMgr.resolveConfig({
      nowMs: tExpired,
      persistence: pgAdapter,
      fetchConfig: async () => ({
        status: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "upstream outage",
      }),
    });
    assert.equal(expiredSnap.source, "authoritative_expired");
    assert.equal(expiredSnap.is_expired, true);
    assert.equal(expiredSnap.authoritative, true);
    assert.equal(expiredSnap.last_validated_at, new Date(t8m).toISOString()); // NOT reset to tExpired!
    assert.equal(expiredSnap.towns.find((t) => t.id === "batu_pahat")?.status, "suspended");
    assert.equal(expiredSnap.towns.find((t) => t.id === "ipoh")?.status, "suspended"); // fail-closed!
    assert.deepEqual(
      expiredSnap.categories.map((c) => c.id),
      ["pet-care"] // coffee-tea NEVER reactivated!
    );
    assert.equal(expiredSnap.free_plan_offer, null);

    // 5. Empty authoritative category registry (`categories: []`) in real PostgreSQL:
    //    MUST keep categories === [] (never restore defaults!) and deactivate all DB rows without breaking FKs
    const tEmpty = tExpired + 60_000;
    const emptyCatSnap = await coldExpiredMgr.resolveConfig({
      nowMs: tEmpty,
      forceRefresh: true,
      persistence: pgAdapter,
      fetchConfig: async () => ({
        status: 200,
        etag: '"etag-pg-empty-cats"',
        config: {
          config_version: "cfg_pg_empty_cats",
          towns: [{ id: "batu_pahat", status: "active", state_code: "JHR" }],
          categories: [],
        },
      }),
    });
    assert.equal(emptyCatSnap.categories.length, 0);
    const activeCatsInDb = await db.query<{ id: string }>(
      `select id from public.categories where is_active = true`
    );
    assert.equal(activeCatsInDb.rows.length, 0);
    // Existing merchant FK row in public.merchants still intact!
    const existingMerchants = await db.query<{ id: string; category_id: string }>(
      `select id, category_id from public.merchants where id = 'm_fk_cat_check'`
    );
    assert.equal(existingMerchants.rows.length, 1);
    assert.equal(existingMerchants.rows[0].category_id, "coffee-tea");

    // 6. Cold-start simultaneous DB + upstream outage with requireAuthoritative=true fails closed cleanly,
    //    while valid persisted Postgres config still recovers when only upstream is down
    const coldOutageMgr = new MarketplaceConfigManager();
    const failClosedOutage = await coldOutageMgr.resolveConfig({
      nowMs: tEmpty + 10_000,
      requireAuthoritative: true,
      persistence: {
        async load() {
          throw new Error("Simulated Postgres connection refused");
        },
        async save() {
          throw new Error("Simulated Postgres connection refused");
        },
        async touchValidatedAt() {
          throw new Error("Simulated Postgres connection refused");
        },
      },
      fetchConfig: async () => ({
        status: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "upstream unavailable",
      }),
    });
    assert.equal(failClosedOutage.source, "authoritative_expired");
    assert.equal(failClosedOutage.is_expired, true);
    assert.equal(failClosedOutage.towns.every((t) => t.status === "suspended"), true);
    assert.deepEqual(failClosedOutage.categories, []);

    // When Postgres is reachable (valid non-expired row) and only upstream is down, cold start recovers from Postgres
    const coldPgOnlyMgr = new MarketplaceConfigManager();
    const recoveredFromPg = await coldPgOnlyMgr.resolveConfig({
      nowMs: tEmpty + 10_000,
      requireAuthoritative: true,
      persistence: pgAdapter,
      fetchConfig: async () => ({
        status: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "upstream unavailable",
      }),
    });
    assert.equal(recoveredFromPg.source, "supabase_cache");
    assert.equal(recoveredFromPg.is_expired, false);
    assert.equal(recoveredFromPg.config_version, "cfg_pg_empty_cats");
    assert.deepEqual(recoveredFromPg.categories, []);
  });

  it("enforces HT-M10/HT-M10B/HT-M10C 74-town FK alignment, SELECT-only client lock, operation-bound anti-replay progression, transactional rollout, merge & delete RPCs", async () => {
    // 1. Execute the exact single-transaction SQL Editor rollout script (`BEGIN; ... COMMIT;`) to prove idempotency
    const rolloutSql = fs.readFileSync(
      path.join(process.cwd(), "supabase/rollouts/ht_m10_production_activation.sql"),
      "utf8"
    );
    await db.exec(rolloutSql);

    // 2. All 74 starter Malaysian towns exist without altering batu_pahat active status
    const townsCountRes = await db.query<{ cnt: string }>(`select count(*)::text as cnt from public.towns`);
    assert.ok(Number(townsCountRes.rows[0].cnt) >= 74);
    const bpRow = await db.query<{ status: string; is_active: boolean }>(
      `select status, is_active from public.towns where id = 'batu_pahat'`
    );
    assert.equal(bpRow.rows[0]?.status, "active");
    assert.equal(bpRow.rows[0]?.is_active, true);
    const gtRow = await db.query<{ status: string; is_active: boolean }>(
      `select status, is_active from public.towns where id = 'george_town'`
    );
    assert.equal(gtRow.rows[0]?.status, "coming_soon");
    assert.equal(gtRow.rows[0]?.is_active, false);

    // 3. Create synthetic auth.users: User A (anonymous guest), User B (permanent), User C (third party)
    const userA = "11111111-1111-4111-8111-111111111111";
    const userB = "22222222-2222-4222-8222-222222222222";
    const userC = "33333333-3333-4333-8333-333333333333";
    await db.exec(`
      insert into auth.users (id) values ('${userA}'), ('${userB}'), ('${userC}')
      on conflict (id) do nothing;
    `);

    // 4. Verify `anon` has ZERO read/write access to consumer_profiles and all 12 consumer tables
    for (const tbl of [
      "consumer_profiles",
      "consumer_favourite_merchants",
      "consumer_favourite_products",
      "consumer_recent_outlets",
      "consumer_recent_products",
      "consumer_carts",
      "consumer_cart_items",
      "consumer_town_explorer",
      "consumer_achievements",
      "consumer_sync_operations",
      "consumer_progression_events",
      "consumer_engagement_progress",
      "consumer_merged_accounts",
    ]) {
      await db.exec(`begin; set local role anon;`);
      await assert.rejects(
        () => db.query(`select * from public.${tbl}`),
        /permission denied/i,
        `anon must be denied SELECT on ${tbl}`
      );
      await db.exec(`rollback;`);
    }

    // 5. Bootstrap User A profile via service_role-only `hitown_ensure_consumer_profile` RPC
    const ensuredA = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_ensure_consumer_profile($1, true, null, 'Guest Explorer') as res`,
      [userA]
    );
    assert.equal(ensuredA.rows[0].res.id, userA);
    assert.equal(ensuredA.rows[0].res.explorer_xp, 0);

    // 6. Verify authenticated clients are BLOCKED from ALL direct INSERT/UPDATE/DELETE mutations
    //    on `consumer_profiles` AND ALL 6 sync-managed tables + authoritative progression tables
    await db.exec(`
      begin;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', '${userA}', true);
    `);

    // Authenticated user CAN read own profile under RLS
    const selfRead = await db.query(`select id, display_name from public.consumer_profiles where id = '${userA}'`);
    assert.equal(selfRead.rows.length, 1);

    for (const stmt of [
      `insert into public.consumer_profiles (id, display_name, preferred_town_id, preferred_locale, is_anonymous) values ('${userA}', 'Spoof', 'batu_pahat', 'en', false)`,
      `update public.consumer_profiles set explorer_xp = 9999, explorer_level = 6 where id = '${userA}'`,
      `update public.consumer_profiles set display_name = 'DirectEdit' where id = '${userA}'`,
      `delete from public.consumer_profiles where id = '${userA}'`,
      `insert into public.consumer_favourite_merchants (consumer_id, merchant_id, outlet_id, town_id) values ('${userA}', 'm_direct', 'o_direct', 'batu_pahat')`,
      `insert into public.consumer_favourite_products (consumer_id, item_id, merchant_id, outlet_id, town_id) values ('${userA}', 'i_direct', 'm_direct', 'o_direct', 'batu_pahat')`,
      `insert into public.consumer_recent_outlets (consumer_id, merchant_id, outlet_id, town_id) values ('${userA}', 'm_direct', 'o_direct', 'batu_pahat')`,
      `insert into public.consumer_recent_products (consumer_id, item_id, merchant_id, outlet_id, town_id) values ('${userA}', 'i_direct', 'm_direct', 'o_direct', 'batu_pahat')`,
      `insert into public.consumer_carts (consumer_id, merchant_id, merchant_name, outlet_id, outlet_name, town_id) values ('${userA}', 'm_direct', 'Direct', 'o_direct', 'Direct', 'batu_pahat')`,
      `insert into public.consumer_cart_items (consumer_id, cart_line_id, product_id, product_name, unit_price_sen, quantity) values ('${userA}', 'line1', 'p1', '{}'::jsonb, 100, 1)`,
      `insert into public.consumer_town_explorer (consumer_id, town_id, visited_outlet_ids) values ('${userA}', 'batu_pahat', array['fake_1']::text[])`,
      `insert into public.consumer_achievements (consumer_id, milestone_id, xp_awarded) values ('${userA}', 'first_spot', 25)`,
      `insert into public.consumer_sync_operations (consumer_id, operation_id, op_type, client_timestamp) values ('${userA}', 'op_spoof', 'fav_merchant_add', now())`,
      `insert into public.consumer_progression_events (consumer_id, event_key, event_kind, xp_delta) values ('${userA}', 'spoof:1', 'mission_progress', 500)`,
      `insert into public.consumer_engagement_progress (consumer_id, track_type, track_key, progress_value, target_value) values ('${userA}', 'mission', 'spoof_m', 1, 1)`,
      `select * from public.consumer_merged_accounts`,
    ]) {
      await db.exec(`savepoint sp_auth_deny;`);
      await assert.rejects(() => db.exec(stmt), /permission denied/i, `Expected permission denied for: ${stmt}`);
      await db.exec(`rollback to savepoint sp_auth_deny;`);
    }

    // Authenticated users MUST be denied direct execution of ALL 5 service_role RPCs
    for (const rpcSql of [
      `select public.hitown_ensure_consumer_profile('${userA}', true, null, null)`,
      `select public.hitown_apply_consumer_sync_batch('${userA}', true, null, '[]'::jsonb, '[]'::jsonb)`,
      `select public.hitown_recompute_consumer_progression('${userA}')`,
      `select public.hitown_merge_consumer_account('${userA}', '${userB}')`,
      `select public.hitown_delete_consumer_account('${userA}')`,
    ]) {
      await db.exec(`savepoint sp_rpc_deny;`);
      await assert.rejects(() => db.query(rpcSql), /permission denied/i);
      await db.exec(`rollback to savepoint sp_rpc_deny;`);
    }
    await db.exec(`commit;`);

    // Invalid town_id inside service_role batch MUST fail FK constraint and roll back entire batch
    await assert.rejects(
      () =>
        db.query(
          `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, '[]'::jsonb)`,
          [
            userA,
            JSON.stringify([
              {
                operation_id: "op_fk_bad_town",
                op_type: "fav_merchant_add",
                client_timestamp: "2026-12-03T00:59:00Z",
                payload: { merchant_id: "m_bad", outlet_id: "out_bad", town_id: "nonexistent_town_999" },
                payload_hash: "h_bad_fk",
              },
            ]),
          ]
        ),
      /foreign key constraint/i
    );

    // 7. Execute atomic service_role `hitown_apply_consumer_sync_batch` for User A with operation-bound verified events
    const batch1Ops = [
      {
        operation_id: "op_a_fav_m1",
        op_type: "fav_merchant_add",
        client_timestamp: "2026-12-03T01:00:00Z",
        payload: { merchant_id: "m_pg_test_01", outlet_id: "out_pg_test_01", town_id: "batu_pahat", label_hint: "Test Cafe" },
        payload_hash: "hash_a_fav_m1",
      },
      {
        operation_id: "op_a_fav_p1",
        op_type: "fav_product_add",
        client_timestamp: "2026-12-03T01:01:00Z",
        payload: { item_id: "itm_1", merchant_id: "m_pg_test_01", outlet_id: "out_pg_test_01", town_id: "george_town" },
        payload_hash: "hash_a_fav_p1",
      },
      {
        operation_id: "op_a_recent_1",
        op_type: "recent_outlet_add",
        client_timestamp: "2026-12-03T01:02:00Z",
        payload: { merchant_id: "m_pg_test_01", outlet_id: "out_pg_test_01", town_id: "batu_pahat" },
        payload_hash: "hash_a_recent_1",
      },
      {
        operation_id: "op_a_recent_item_1",
        op_type: "recent_product_add",
        client_timestamp: "2026-12-03T01:02:30Z",
        payload: { item_id: "itm_1", merchant_id: "m_pg_test_01", outlet_id: "out_pg_test_01", town_id: "batu_pahat" },
        payload_hash: "hash_a_recent_item_1",
      },
      {
        operation_id: "op_a_cart_1",
        op_type: "cart_upsert",
        client_timestamp: "2026-12-03T01:03:00Z",
        payload: {
          expected_revision: 0,
          cart: {
            merchant_id: "m_pg_test_01",
            merchant_name: "Synthetic Test Cafe",
            outlet_id: "out_pg_test_01",
            outlet_name: "Batu Pahat Test Outlet",
            town_id: "batu_pahat",
            catalog_version: "v1",
            fulfillment_modes: ["self_pickup"],
            delivery_fee_type: "merchant_quote",
            delivery_note: { en: "", bm: "", zh: "" },
            contact_channels: {},
            items: [
              {
                cart_line_id: "itm_1__",
                product_id: "itm_1",
                product_name: { en: "Kopi", bm: "Kopi", zh: "咖啡" },
                image_url: "",
                unit_price_sen: 450,
                extra_choice_surcharge_sen: 0,
                quantity: 2,
                selected_options: [],
              },
            ],
          },
        },
        payload_hash: "hash_a_cart_1",
      },
    ];
    const batch1Verified = [
      {
        operation_id: "op_a_recent_1",
        event_kind: "verified_outlet_visit",
        town_id: "batu_pahat",
        merchant_id: "m_pg_test_01",
        outlet_id: "out_pg_test_01",
        observed_at: "2026-12-03T01:02:00Z",
      },
      {
        operation_id: "op_a_recent_item_1",
        event_kind: "verified_item_view",
        town_id: "batu_pahat",
        merchant_id: "m_pg_test_01",
        outlet_id: "out_pg_test_01",
        item_id: "itm_1",
        observed_at: "2026-12-03T01:02:30Z",
      },
      // Unlinked verified event without a matching applied operation_id MUST be ignored!
      {
        operation_id: "op_not_in_applied_batch",
        event_kind: "verified_outlet_visit",
        town_id: "ipoh",
        merchant_id: "m_ghost",
        outlet_id: "out_ghost",
        observed_at: "2026-12-03T01:02:45Z",
      },
    ];

    const syncRes1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, $3::jsonb) as res`,
      [userA, JSON.stringify(batch1Ops), JSON.stringify(batch1Verified)]
    );
    assert.equal(syncRes1.rows[0].res.outcome, "applied");
    assert.deepEqual(syncRes1.rows[0].res.applied_op_ids, [
      "op_a_fav_m1",
      "op_a_fav_p1",
      "op_a_recent_1",
      "op_a_recent_item_1",
      "op_a_cart_1",
    ]);
    assert.equal(syncRes1.rows[0].res.cart_revision, 1);
    // Only Batu Pahat verified visit counted (`first_spot` 25 XP + 1 town stamp 15 XP = 40 XP); unlinked Ipoh event ignored!
    assert.equal(syncRes1.rows[0].res.explorer_xp, 40);

    // 8. Exact duplicate replay MUST be idempotent (`duplicate_op_ids`, zero side effects)
    const replayRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, '[]'::jsonb) as res`,
      [userA, JSON.stringify([batch1Ops[0]])]
    );
    assert.deepEqual(replayRes.rows[0].res.duplicate_op_ids, ["op_a_fav_m1"]);
    assert.deepEqual(replayRes.rows[0].res.applied_op_ids, []);

    // 9. Conflicting reuse of an `operation_id` with a DIFFERENT payload_hash MUST reject & roll back entire batch
    await assert.rejects(
      () =>
        db.query(
          `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, '[]'::jsonb)`,
          [
            userA,
            JSON.stringify([
              {
                operation_id: "op_should_rollback_1",
                op_type: "fav_merchant_add",
                client_timestamp: "2026-12-03T01:05:00Z",
                payload: { merchant_id: "m_rollback", outlet_id: "out_rollback", town_id: "batu_pahat" },
                payload_hash: "hash_rollback_1",
              },
              {
                operation_id: "op_a_fav_m1",
                op_type: "fav_merchant_add",
                client_timestamp: "2026-12-03T01:06:00Z",
                payload: { merchant_id: "m_tampered", outlet_id: "out_tampered", town_id: "batu_pahat" },
                payload_hash: "DIFFERENT_HASH",
              },
            ]),
          ]
        ),
      /operation_id_conflict/i
    );
    const rolledBackRow = await db.query(
      `select * from public.consumer_favourite_merchants where consumer_id = $1 and merchant_id = 'm_rollback'`,
      [userA]
    );
    assert.equal(rolledBackRow.rows.length, 0, "Conflicting batch must roll back earlier ops atomically");

    // 10. Stale offline `cart_clear` with outdated expected_revision MUST raise `cart_revision_conflict`
    await assert.rejects(
      () =>
        db.query(
          `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, '[]'::jsonb)`,
          [
            userA,
            JSON.stringify([
              {
                operation_id: "op_stale_cart",
                op_type: "cart_clear",
                client_timestamp: "2026-12-03T01:07:00Z",
                payload: { expected_revision: 0 },
                payload_hash: "hash_stale_cart",
              },
            ]),
          ]
        ),
      /cart_revision_conflict:0:1/i
    );

    // 11. Tombstones & Clear Watermarks: stale offline add MUST NEVER resurrect removed favourite, cleared history, OR earn progression
    const removeAndStaleAddRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, $3::jsonb) as res`,
      [
        userA,
        JSON.stringify([
          {
            operation_id: "op_rm_m2",
            op_type: "fav_merchant_remove",
            client_timestamp: "2026-12-03T02:00:00Z",
            payload: { merchant_id: "m_tombstone", outlet_id: "out_tombstone", town_id: "batu_pahat" },
            payload_hash: "hash_rm_m2",
          },
          {
            operation_id: "op_stale_add_m2",
            op_type: "fav_merchant_add",
            client_timestamp: "2026-12-03T01:55:00Z",
            payload: { merchant_id: "m_tombstone", outlet_id: "out_tombstone", town_id: "batu_pahat" },
            payload_hash: "hash_stale_add_m2",
          },
          {
            operation_id: "op_clear_hist",
            op_type: "clear_history",
            client_timestamp: "2026-12-03T02:10:00Z",
            payload: {},
            payload_hash: "hash_clear_hist",
          },
          {
            operation_id: "op_stale_recent",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-03T02:05:00Z",
            payload: { merchant_id: "m_old", outlet_id: "out_old", town_id: "ipoh" },
            payload_hash: "hash_stale_recent",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_stale_recent",
            event_kind: "verified_outlet_visit",
            town_id: "ipoh",
            merchant_id: "m_old",
            outlet_id: "out_old",
            observed_at: "2026-12-03T02:05:00Z",
          },
        ]),
      ]
    );
    assert.deepEqual(removeAndStaleAddRes.rows[0].res.stale_op_ids, [
      "op_stale_add_m2",
      "op_stale_recent",
    ]);
    // Stale `op_stale_recent` was ignored -> MUST NOT award Ipoh town stamp or XP (still 40 XP)!
    assert.equal(removeAndStaleAddRes.rows[0].res.explorer_xp, 40);
    const tombstoneRow = await db.query<{ deleted_at: string | null }>(
      `select deleted_at from public.consumer_favourite_merchants where consumer_id = $1 and merchant_id = 'm_tombstone'`,
      [userA]
    );
    assert.ok(tombstoneRow.rows[0]?.deleted_at !== null, "Stale offline add must NOT resurrect deleted favourite");
    const recentsAfterClear = await db.query(
      `select * from public.consumer_recent_outlets where consumer_id = $1`,
      [userA]
    );
    assert.equal(recentsAfterClear.rows.length, 0, "Stale offline view must NOT resurrect cleared history");

    // 12. Personalization reset anti-replay + unverified 0-XP check on User C
    const unverifiedRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'userc@example.com', $2::jsonb, '[]'::jsonb) as res`,
      [
        userC,
        JSON.stringify([
          {
            operation_id: "op_c_fake_1",
            op_type: "fav_merchant_add",
            client_timestamp: "2026-12-03T03:00:00Z",
            payload: { merchant_id: "fake_m1", outlet_id: "fake_o1", town_id: "batu_pahat" },
            payload_hash: "hc1",
          },
          {
            operation_id: "op_c_fake_2",
            op_type: "fav_merchant_add",
            client_timestamp: "2026-12-03T03:01:00Z",
            payload: { merchant_id: "fake_m2", outlet_id: "fake_o2", town_id: "batu_pahat" },
            payload_hash: "hc2",
          },
          {
            operation_id: "op_c_fake_3",
            op_type: "fav_merchant_add",
            client_timestamp: "2026-12-03T03:02:00Z",
            payload: { merchant_id: "fake_m3", outlet_id: "fake_o3", town_id: "batu_pahat" },
            payload_hash: "hc3",
          },
          {
            operation_id: "op_c_fake_visit",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-03T03:03:00Z",
            payload: { merchant_id: "fake_m1", outlet_id: "fake_o1", town_id: "ipoh" },
            payload_hash: "hc4",
          },
        ]),
      ]
    );
    assert.equal(unverifiedRes.rows[0].res.explorer_xp, 0, "Unverified/fabricated entities must earn 0 XP");
    assert.deepEqual(unverifiedRes.rows[0].res.unlocked_milestones, []);

    // User C gets a verified visit, resets personalization with a client_timestamp behind server now() (clock skew!),
    // then attempts to replay pre-reset verified event -> MUST still clear achievements to 0 XP!
    const cVerifiedBeforeReset = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'userc@example.com', $2::jsonb, $3::jsonb) as res`,
      [
        userC,
        JSON.stringify([
          {
            operation_id: "op_c_real_1",
            op_type: "recent_outlet_add",
            client_timestamp: "2020-01-01T00:10:00Z",
            payload: { merchant_id: "m_c", outlet_id: "out_c", town_id: "batu_pahat" },
            payload_hash: "hc_r1",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_c_real_1",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_c",
            outlet_id: "out_c",
            observed_at: "2020-01-01T00:10:00Z",
          },
        ]),
      ]
    );
    assert.equal(cVerifiedBeforeReset.rows[0].res.explorer_xp, 40);

    const cAfterResetAndReplay = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'userc@example.com', $2::jsonb, $3::jsonb) as res`,
      [
        userC,
        JSON.stringify([
          {
            operation_id: "op_c_reset",
            op_type: "clear_personalization",
            client_timestamp: "2020-01-01T00:20:00Z",
            payload: {},
            payload_hash: "hc_reset",
          },
          {
            operation_id: "op_c_old_replay",
            op_type: "recent_outlet_add",
            client_timestamp: "2020-01-01T00:15:00Z",
            payload: { merchant_id: "m_c", outlet_id: "out_c", town_id: "batu_pahat" },
            payload_hash: "hc_old_replay",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_c_old_replay",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_c",
            outlet_id: "out_c",
            observed_at: "2020-01-01T00:15:00Z",
          },
        ]),
      ]
    );
    assert.equal(cAfterResetAndReplay.rows[0].res.explorer_xp, 0, "Clock-skewed clear_personalization & pre-reset replay must stay 0 XP");
    assert.deepEqual(cAfterResetAndReplay.rows[0].res.unlocked_milestones, []);
    assert.deepEqual(cAfterResetAndReplay.rows[0].res.stale_op_ids, ["op_c_old_replay"]);

    // 13. As authenticated User B, verify strict cross-user RLS isolation (0 rows visible)
    await db.exec(`
      begin;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', '${userB}', true);
    `);
    const bReadAProfile = await db.query(`select * from public.consumer_profiles where id = '${userA}'`);
    assert.equal(bReadAProfile.rows.length, 0);
    const bReadAFavs = await db.query(`select * from public.consumer_favourite_merchants`);
    assert.equal(bReadAFavs.rows.length, 0);
    const bReadACart = await db.query(`select * from public.consumer_carts`);
    assert.equal(bReadACart.rows.length, 0);
    await db.exec(`commit;`);

    // Create User B's profile & verified town stamp in batu_pahat (different outlet) via service_role RPC
    await db.query(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'verified@example.com', $2::jsonb, $3::jsonb)`,
      [
        userB,
        JSON.stringify([
          {
            operation_id: "op_b_profile",
            op_type: "profile_update",
            client_timestamp: "2026-12-03T01:00:00Z",
            payload: { display_name: "Verified User", preferred_town_id: "ipoh", preferred_locale: "en" },
            payload_hash: "hb_prof",
          },
          {
            operation_id: "op_b_visit",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-03T01:00:00Z",
            payload: { merchant_id: "m_b", outlet_id: "out_existing_b", town_id: "batu_pahat" },
            payload_hash: "hb_visit",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_b_visit",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_b",
            outlet_id: "out_existing_b",
            observed_at: "2026-12-03T01:00:00Z",
          },
        ]),
      ]
    );

    // Attach a synthetic inquiry to User A to verify inquiry ownership transfers on merge and survives deletion
    await db.exec(`
      insert into public.inquiries (
        hitown_inquiry_id, idempotency_key, consumer_id, merchant_id, outlet_id, town_id,
        customer_name, customer_phone_e164, fulfillment_mode, estimated_subtotal_sen,
        guest_access_token_hash
      )
      values (
        'ht_merge_test_01', '99999999-9999-4999-8999-999999999999', '${userA}',
        'm_pg_test_01', 'out_pg_test_01', 'batu_pahat',
        'Guest Tester', '+60123456789', 'self_pickup', 900,
        '${"a".repeat(64)}'
      );
    `);

    // 14. Execute atomic guest-to-permanent merge RPC as service_role
    const mergeRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_merge_consumer_account($1, $2) as res`,
      [userA, userB]
    );
    assert.equal(mergeRes.rows[0].res.outcome, "merged");
    assert.equal(mergeRes.rows[0].res.merged_inquiries, 1);

    // Idempotent retry of same merge returns `already_merged`; different target returns `already_merged_elsewhere`
    const mergeRetry = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_merge_consumer_account($1, $2) as res`,
      [userA, userB]
    );
    assert.equal(mergeRetry.rows[0].res.outcome, "already_merged");

    const mergeElsewhere = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_merge_consumer_account($1, $2) as res`,
      [userA, userC]
    );
    assert.equal(mergeElsewhere.rows[0].res.outcome, "already_merged_elsewhere");

    // Merged anonymous account MUST be blocked from replaying via BOTH sync AND ensure_profile RPCs
    await assert.rejects(
      () =>
        db.query(
          `select public.hitown_apply_consumer_sync_batch($1, true, null, '[]'::jsonb, '[]'::jsonb)`,
          [userA]
        ),
      /consumer_account_merged/i
    );
    await assert.rejects(
      () =>
        db.query(
          `select public.hitown_ensure_consumer_profile($1, true, null, null)`,
          [userA]
        ),
      /consumer_account_merged/i
    );

    // Verify User A profile was removed, while User B holds active merged favs, unioned Town Passport, cart & inquiry
    const srcRemaining = await db.query(`select id from public.consumer_profiles where id = '${userA}'`);
    assert.equal(srcRemaining.rows.length, 0);

    const bActiveFavsAfter = await db.query(
      `select * from public.consumer_favourite_merchants where consumer_id = '${userB}' and deleted_at is null`
    );
    assert.equal(bActiveFavsAfter.rows.length, 1);

    const bExplorerAfter = await db.query<{ visited_outlet_ids: string[]; viewed_item_ids: string[] }>(
      `select visited_outlet_ids, viewed_item_ids from public.consumer_town_explorer where consumer_id = '${userB}' and town_id = 'batu_pahat'`
    );
    assert.equal(bExplorerAfter.rows[0].visited_outlet_ids.includes("out_pg_test_01"), true);
    assert.equal(bExplorerAfter.rows[0].visited_outlet_ids.includes("out_existing_b"), true);

    const bCartItemsAfter = await db.query(`select * from public.consumer_cart_items where consumer_id = '${userB}'`);
    assert.equal(bCartItemsAfter.rows.length, 1);

    const inqOwnerAfter = await db.query<{ consumer_id: string | null }>(
      `select consumer_id from public.inquiries where hitown_inquiry_id = 'ht_merge_test_01'`
    );
    assert.equal(inqOwnerAfter.rows[0].consumer_id, userB);

    // 15. Atomic account deletion RPC: cascades all consumer tables while preserving inquiry with consumer_id = NULL
    const delRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_delete_consumer_account($1) as res`,
      [userB]
    );
    assert.equal(delRes.rows[0].res.outcome, "deleted");
    assert.equal(delRes.rows[0].res.deleted_profiles, 1);
    assert.equal(delRes.rows[0].res.detached_inquiries, 1);

    const bFavsDeleted = await db.query(`select * from public.consumer_favourite_merchants where consumer_id = '${userB}'`);
    assert.equal(bFavsDeleted.rows.length, 0);
    const bCartDeleted = await db.query(`select * from public.consumer_carts where consumer_id = '${userB}'`);
    assert.equal(bCartDeleted.rows.length, 0);
    const bProgDeleted = await db.query(`select * from public.consumer_progression_events where consumer_id = '${userB}'`);
    assert.equal(bProgDeleted.rows.length, 0);
    const inqPreserved = await db.query<{ consumer_id: string | null }>(
      `select consumer_id from public.inquiries where hitown_inquiry_id = 'ht_merge_test_01'`
    );
    assert.equal(inqPreserved.rows.length, 1);
    assert.equal(inqPreserved.rows[0].consumer_id, null);
  });

  it("applies 202612040001 configurable gamification & missions: atomic completion, anti-farming, config v2 upgrades preserving history, RLS & privacy reset", async () => {
    const sql11 = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612040001_configurable_gamification_missions.sql"),
      "utf8"
    );
    await db.exec(sql11);
    // Re-applying migration must be idempotent
    await db.exec(sql11);

    const regUser = "44444444-4444-4444-8444-444444444444";
    const anonUser = "55555555-5555-4555-8555-555555555555";
    await db.exec(`
      insert into auth.users (id) values ('${regUser}'), ('${anonUser}')
      on conflict (id) do nothing;
    `);

    // 1. Default v1 config seeded active & single-active partial unique index enforced
    const cfgRows = await db.query<{ version: string; is_active: boolean }>(
      `select version, is_active from public.gamification_configs where is_active = true`
    );
    assert.equal(cfgRows.rows.length, 1);
    assert.equal(cfgRows.rows[0].version, "v1");

    await assert.rejects(
      () =>
        db.query(
          `insert into public.gamification_configs (version, is_active) values ('v_dupe', true)`
        ),
      /unique constraint|idx_gamification_configs_single_active/i
    );

    // 2. RLS & Grants: authenticated role can SELECT active config, NEVER INSERT/UPDATE/DELETE
    await db.exec(`
      begin;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', '${regUser}', true);
    `);
    const authReadCfg = await db.query(`select version from public.gamification_configs`);
    assert.equal(authReadCfg.rows.length, 1);
    await assert.rejects(
      () => db.query(`update public.gamification_configs set is_active = false where version = 'v1'`),
      /permission denied/i
    );
    await db.exec(`commit;`);

    // 3. Anonymous session passing eligible missions MUST NOT be assigned or awarded HT-M11 missions
    const anonRes = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, true, null, $2::jsonb, $3::jsonb, $4::text[]) as res`,
      [
        anonUser,
        JSON.stringify([
          {
            operation_id: "op_anon_v1",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-04T01:00:00Z",
            payload: { merchant_id: "m_1", outlet_id: "out_1", town_id: "batu_pahat" },
            payload_hash: "h_anon_v1",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_anon_v1",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_1",
            outlet_id: "out_1",
            category_id: "coffee-tea",
            observed_at: "2026-12-04T01:00:00Z",
          },
        ]),
        ["discover_first_shop", "collect_first_passport_stamp"],
      ]
    );
    assert.deepEqual(anonRes.rows[0].res.completed_missions, []);

    // 4. Registered user with limited eligible missions completes discover_first_shop (+20) &
    //    collect_first_passport_stamp (+15) + first_spot (+25) + 1 town stamp (+15) = 75 XP (Level 2!)
    const eligibleLimited = [
      "discover_first_shop",
      "explore_three_products",
      "save_two_products",
      "collect_first_passport_stamp",
    ];
    const r1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'explorer@example.com', $2::jsonb, $3::jsonb, $4::text[]) as res`,
      [
        regUser,
        JSON.stringify([
          {
            operation_id: "op_reg_visit_1",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-04T02:00:00Z",
            payload: { merchant_id: "m_1", outlet_id: "out_1", town_id: "batu_pahat" },
            payload_hash: "h_reg_v1",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_reg_visit_1",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_1",
            outlet_id: "out_1",
            category_id: "coffee-tea",
            observed_at: "2026-12-04T02:00:00Z",
          },
        ]),
        eligibleLimited,
      ]
    );
    assert.equal(r1.rows[0].res.config_version, "v1");
    assert.equal(r1.rows[0].res.explorer_xp, 75);
    assert.equal(r1.rows[0].res.explorer_level, 2);
    assert.equal(
      (r1.rows[0].res.completed_missions as string[]).includes("discover_first_shop"),
      true
    );
    assert.equal(
      (r1.rows[0].res.completed_missions as string[]).includes("collect_first_passport_stamp"),
      true
    );

    // Ineligible mission (`discover_two_categories`) was NOT assigned!
    const assignedKeys = await db.query<{ track_key: string }>(
      `select track_key from public.consumer_engagement_progress where consumer_id = $1 and track_type = 'mission'`,
      [regUser]
    );
    assert.equal(assignedKeys.rows.some((r) => r.track_key === "discover_two_categories"), false);
    assert.equal(assignedKeys.rows.length, 4);

    // 5. Anti-farming & idempotency: repeated refreshes on the same outlet + duplicate operation_id earn 0 extra XP
    const rRepeat = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'explorer@example.com', $2::jsonb, $3::jsonb, $4::text[]) as res`,
      [
        regUser,
        JSON.stringify([
          {
            operation_id: "op_reg_visit_1",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-04T02:00:00Z",
            payload: { merchant_id: "m_1", outlet_id: "out_1", town_id: "batu_pahat" },
            payload_hash: "h_reg_v1",
          },
          {
            operation_id: "op_reg_refresh_same_outlet",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-04T02:05:00Z",
            payload: { merchant_id: "m_1", outlet_id: "out_1", town_id: "batu_pahat" },
            payload_hash: "h_reg_refresh",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_reg_refresh_same_outlet",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_1",
            outlet_id: "out_1",
            category_id: "coffee-tea",
            observed_at: "2026-12-04T02:05:00Z",
          },
        ]),
        eligibleLimited,
      ]
    );
    assert.equal(rRepeat.rows[0].res.explorer_xp, 75, "Repeated refreshes / duplicates must not farm XP");
    assert.deepEqual(rRepeat.rows[0].res.duplicate_op_ids, ["op_reg_visit_1"]);

    // 6. Category mission completes when town expands to 2 categories & user visits 2nd category
    const rCat2 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'explorer@example.com', $2::jsonb, $3::jsonb, $4::text[]) as res`,
      [
        regUser,
        JSON.stringify([
          {
            operation_id: "op_reg_visit_cat2",
            op_type: "recent_outlet_add",
            client_timestamp: "2026-12-04T02:10:00Z",
            payload: { merchant_id: "m_2", outlet_id: "out_2", town_id: "batu_pahat" },
            payload_hash: "h_reg_v2",
          },
        ]),
        JSON.stringify([
          {
            operation_id: "op_reg_visit_cat2",
            event_kind: "verified_outlet_visit",
            town_id: "batu_pahat",
            merchant_id: "m_2",
            outlet_id: "out_2",
            category_id: "bakery",
            observed_at: "2026-12-04T02:10:00Z",
          },
        ]),
        [...eligibleLimited, "discover_two_categories"],
      ]
    );
    assert.equal(rCat2.rows[0].res.explorer_xp, 105); // 75 + 30 for discover_two_categories
    assert.equal(
      (rCat2.rows[0].res.completed_missions as string[]).includes("discover_two_categories"),
      true
    );

    // 7. Config Version Change (v1 -> v2):
    //    - Deactivate v1, activate v2 with higher level threshold (Lv2=150), deactivated `first_spot`,
    //      inflated `discover_first_shop` reward (999), and new custom achievement `category_scout` (+40 XP).
    //    - MUST preserve `first_spot` (25 XP, v1), MUST NOT re-award `discover_first_shop` (keeps 20 XP),
    //      and MUST award new `category_scout` (+40 XP) bringing XP to 145 (Lv1 under v2's 150 threshold)!
    await db.exec(`
      update public.gamification_configs set is_active = false where version = 'v1';
      insert into public.gamification_configs (
        version, is_active, name, description, xp_rules, levels, achievements, missions
      )
      values (
        'v2', true,
        '{"en":"Season 2","bm":"Musim 2","zh":"第二季"}'::jsonb,
        '{"en":"Updated rules","bm":"Peraturan baharu","zh":"新规则"}'::jsonb,
        '{"town_stamp_xp":15,"town_stamp_xp_cap":200,"verified_outlet_visit_xp":10,"verified_item_view_xp":0,"verified_favourite_xp":0}'::jsonb,
        '[{"level":1,"min_xp":0,"badge_color":"#003D2B","title":{"en":"Starter","bm":"Permulaan","zh":"起步"}},{"level":2,"min_xp":150,"badge_color":"#FF6500","title":{"en":"Pro","bm":"Pro","zh":"专家"}}]'::jsonb,
        '[
          {"id":"first_spot","is_active":false,"metric":"unique_outlets","target":1,"xp_reward":999,"sort_order":1,"icon_key":"store","title":{"en":"First","bm":"Pertama","zh":"首店"},"description":{"en":"d","bm":"d","zh":"d"}},
          {"id":"category_scout","is_active":true,"metric":"unique_categories","target":2,"xp_reward":40,"sort_order":2,"icon_key":"grid","title":{"en":"Category Scout","bm":"Pengakap Kategori","zh":"分类达人"},"description":{"en":"d","bm":"d","zh":"d"}}
        ]'::jsonb,
        '[
          {"id":"discover_first_shop","is_active":true,"cadence":"evergreen","track_type":"mission","metric":"unique_outlets","target":1,"xp_reward":999,"sort_order":1,"action_route":"/explore","icon_key":"store","eligibility":{},"title":{"en":"Shop","bm":"Kedai","zh":"小店"},"description":{"en":"d","bm":"d","zh":"d"}}
        ]'::jsonb
      );
    `);

    const rV2 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_recompute_consumer_progression($1, $2::text[]) as res`,
      [regUser, ["discover_first_shop"]]
    );
    assert.equal(rV2.rows[0].res.config_version, "v2");
    assert.equal(rV2.rows[0].res.explorer_xp, 145); // 105 preserved + 40 new category_scout (NOT +999!)
    assert.equal(rV2.rows[0].res.explorer_level, 1); // Lv2 threshold raised to 150 in v2
    assert.equal((rV2.rows[0].res.unlocked_milestones as string[]).includes("first_spot"), true);
    assert.equal((rV2.rows[0].res.unlocked_milestones as string[]).includes("category_scout"), true);

    // 8. Privacy Reset (`clear_personalization`) clears achievements, missions, and XP cleanly
    const rClear = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_apply_consumer_sync_batch($1, false, 'explorer@example.com', $2::jsonb, '[]'::jsonb, $3::text[]) as res`,
      [
        regUser,
        JSON.stringify([
          {
            operation_id: "op_reg_clear_all",
            op_type: "clear_personalization",
            client_timestamp: "2026-12-04T03:00:00Z",
            payload: {},
            payload_hash: "h_reg_clear",
          },
        ]),
        ["discover_first_shop"],
      ]
    );
    assert.equal(rClear.rows[0].res.explorer_xp, 0);
    assert.deepEqual(rClear.rows[0].res.unlocked_milestones, []);
    assert.deepEqual(rClear.rows[0].res.completed_missions, []);

    // Restore v1 active config & clean up test users
    await db.exec(`
      update public.gamification_configs set is_active = false where version = 'v2';
      update public.gamification_configs set is_active = true where version = 'v1';
      delete from public.gamification_configs where version = 'v2';
    `);
    await db.query(`select public.hitown_delete_consumer_account($1)`, [regUser]);
    await db.query(`select public.hitown_delete_consumer_account($1)`, [anonUser]);
  });

  it("applies 202612050001 AI usage controls: atomic concurrency, abandoned-lease recovery, daily/token/spend caps, RLS & account-delete cleanup", async () => {
    const aiMig = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612050001_ai_discovery_usage_controls.sql"),
      "utf8"
    );
    await db.exec(aiMig);

    const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
    const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

    await db.exec(`
      insert into auth.users (id) values
        ('${userA}'),
        ('${userB}')
      on conflict (id) do nothing;
      insert into public.consumer_profiles (id, email, is_anonymous) values
        ('${userA}', 'ai-user-a@example.my', false),
        ('${userB}', 'ai-user-b@example.my', false)
      on conflict (id) do nothing;
    `);

    const t0 = "2026-12-05T04:00:00Z";
    const tExpired = "2026-12-05T04:01:00Z"; // 60s later (> 45s lease)

    // 1. User A reserves 1 active slot -> allowed
    const r1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage($1, $2, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $3::timestamptz) as res`,
      ["req_a_1", userA, t0]
    );
    assert.equal(r1.rows[0].res.allowed, true);
    assert.equal(r1.rows[0].res.duplicate, false);

    // 2. Duplicate request_id for same user is idempotent (no double count)
    const rDup = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage($1, $2, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $3::timestamptz) as res`,
      ["req_a_1", userA, t0]
    );
    assert.equal(rDup.rows[0].res.allowed, true);
    assert.equal(rDup.rows[0].res.duplicate, true);

    // 3. Second concurrent request for User A while req_a_1 is active -> denied USER_CONCURRENCY_LIMIT
    const rConc = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage($1, $2, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $3::timestamptz) as res`,
      ["req_a_2", userA, t0]
    );
    assert.equal(rConc.rows[0].res.allowed, false);
    assert.equal(rConc.rows[0].res.reason, "USER_CONCURRENCY_LIMIT");

    // 4. Abandoned reservation recovery: 60s later (> 45s lease), req_a_1 is auto-marked 'abandoned'
    //    and req_a_2 succeeds cleanly (with user_daily_used = 2 since abandoned still counts toward daily cap!)
    const rAfterLease = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage($1, $2, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $3::timestamptz) as res`,
      ["req_a_2", userA, tExpired]
    );
    assert.equal(rAfterLease.rows[0].res.allowed, true);
    assert.equal(rAfterLease.rows[0].res.user_daily_used, 2);

    const abandonedCheck = await db.query<{ status: string }>(
      `select status from public.ai_discovery_usage where request_id = 'req_a_1'`
    );
    assert.equal(abandonedCheck.rows[0].status, "abandoned");

    // 5. Reconcile req_a_2 as completed with tokens & cost; duplicate reconcile is idempotent
    const rec1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reconcile_ai_discovery_usage('req_a_2', $1, 'completed', 800, 200, 0.05, 2, 1450, $2::timestamptz) as res`,
      [userA, tExpired]
    );
    assert.equal(rec1.rows[0].res.reconciled, true);
    assert.equal(rec1.rows[0].res.already_reconciled, false);

    const recDup = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reconcile_ai_discovery_usage('req_a_2', $1, 'failed', 9999, 9999, 9.99, 9, 9999, $2::timestamptz) as res`,
      [userA, tExpired]
    );
    assert.equal(recDup.rows[0].res.already_reconciled, true);
    assert.equal(recDup.rows[0].res.status, "completed");

    // 6. Per-user daily cap (limit=3): req_a_3 allowed, then req_a_4 denied USER_DAILY_LIMIT
    const r3 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage('req_a_3', $1, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $2::timestamptz) as res`,
      [userA, tExpired]
    );
    assert.equal(r3.rows[0].res.allowed, true);
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage('req_a_3', $1, 'failed', 400, 100, 0.05, 1, 500, $2::timestamptz)`,
      [userA, tExpired]
    );

    const r4 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage('req_a_4', $1, 'deepseek', 'deepseek-chat', 3, 5, 1, 5000, 0.50, 45, $2::timestamptz) as res`,
      [userA, tExpired]
    );
    assert.equal(r4.rows[0].res.allowed, false);
    assert.equal(r4.rows[0].res.reason, "USER_DAILY_LIMIT");

    // 7. Global token cap & global spend cap tested via User B
    const rB1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage('req_b_1', $1, 'deepseek', 'deepseek-chat', 10, 10, 1, 5000, 0.50, 45, $2::timestamptz) as res`,
      [userB, tExpired]
    );
    assert.equal(rB1.rows[0].res.allowed, true);
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage('req_b_1', $1, 'completed', 3000, 600, 0.45, 2, 1200, $2::timestamptz)`,
      [userB, tExpired]
    );
    // Total tokens now = 1000 + 500 + 3600 = 5100 >= 5000 -> GLOBAL_TOKEN_LIMIT
    const rTokCap = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage('req_b_tok', $1, 'deepseek', 'deepseek-chat', 10, 10, 1, 5000, 5.00, 45, $2::timestamptz) as res`,
      [userB, tExpired]
    );
    assert.equal(rTokCap.rows[0].res.allowed, false);
    assert.equal(rTokCap.rows[0].res.reason, "GLOBAL_TOKEN_LIMIT");

    // Raise token cap above 5100 -> spend is 0.05 + 0.05 + 0.45 = 0.55 >= 0.50 -> GLOBAL_SPEND_CAP
    const rSpendCap = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage('req_b_spend', $1, 'deepseek', 'deepseek-chat', 10, 10, 1, 50000, 0.50, 45, $2::timestamptz) as res`,
      [userB, tExpired]
    );
    assert.equal(rSpendCap.rows[0].res.allowed, false);
    assert.equal(rSpendCap.rows[0].res.reason, "GLOBAL_SPEND_CAP");

    // 8. RLS & privilege lockdown: anon denied; authenticated sees ONLY own rows & cannot mutate or invoke RPCs
    await db.transaction(async (tx) => {
      await tx.exec(`set local role anon;`);
      await assert.rejects(() => tx.query(`select * from public.ai_discovery_usage`));
      await tx.rollback();
    });
    await db.transaction(async (tx) => {
      await tx.exec(`set local role anon;`);
      await assert.rejects(() =>
        tx.query(
          `select public.hitown_reserve_ai_discovery_usage('hack_anon', '${userA}', 'deepseek', 'deepseek-chat')`
        )
      );
      await tx.rollback();
    });

    await db.transaction(async (tx) => {
      await tx.exec(`
        set local role authenticated;
        select set_config('request.jwt.claim.sub', '${userA}', true);
      `);
      const ownRows = await tx.query<{ user_id: string }>(
        `select user_id from public.ai_discovery_usage`
      );
      assert.equal(ownRows.rows.length, 3);
      assert.equal(ownRows.rows.every((r) => r.user_id === userA), true);
    });

    await db.transaction(async (tx) => {
      await tx.exec(`
        set local role authenticated;
        select set_config('request.jwt.claim.sub', '${userA}', true);
      `);
      await assert.rejects(() =>
        tx.query(
          `insert into public.ai_discovery_usage (request_id, user_id, usage_date, provider, model, status, expires_at)
           values ('hack', '${userA}', '2026-12-05', 'deepseek', 'deepseek-chat', 'completed', now())`
        )
      );
      await tx.rollback();
    });

    await db.transaction(async (tx) => {
      await tx.exec(`
        set local role authenticated;
        select set_config('request.jwt.claim.sub', '${userA}', true);
      `);
      await assert.rejects(() =>
        tx.query(
          `select public.hitown_reserve_ai_discovery_usage('hack_rpc', '${userA}', 'deepseek', 'deepseek-chat')`
        )
      );
      await tx.rollback();
    });

    // 9. Account deletion cleanup: hitown_delete_consumer_account triggers full cleanup of userA rows
    await db.query(`select public.hitown_delete_consumer_account($1)`, [userA]);
    const remainingA = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.ai_discovery_usage where user_id = $1`,
      [userA]
    );
    assert.equal(remainingA.rows[0].cnt, "0");

    // Deleting userB from auth.users also cascades cleanly
    await db.query(`delete from auth.users where id = $1`, [userB]);
    const remainingB = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.ai_discovery_usage where user_id = $1`,
      [userB]
    );
    assert.equal(remainingB.rows[0].cnt, "0");
  });

  it("applies 202612050002 HT-AI01C: atomic token/cost reservations, anti-replay, failed/timeout/aborted totals & deletion-safe global caps", async () => {
    const mig02 = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612050002_ai_atomic_budget_reservations.sql"),
      "utf8"
    );
    await db.exec(mig02);

    const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11";
    const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22";
    const userC = "cccccccc-cccc-4ccc-8ccc-cccccccccc33";

    await db.exec(`
      insert into auth.users (id) values
        ('${userA}'),
        ('${userB}'),
        ('${userC}')
      on conflict (id) do nothing;
      insert into public.consumer_profiles (id, email, is_anonymous) values
        ('${userA}', 'ht-ai01c-a@example.my', false),
        ('${userB}', 'ht-ai01c-b@example.my', false),
        ('${userC}', 'ht-ai01c-c@example.my', false)
      on conflict (id) do nothing;
    `);

    const t0 = "2026-12-06T08:00:00Z";
    const tExpired = "2026-12-06T08:02:00Z"; // 120s later (> 45s lease)

    // 1. Atomic pre-flight token & cost reservation blocks concurrent overrun BEFORE provider call
    const resA1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_a1', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 3000, 0.300000
       ) as res`,
      [userA, t0]
    );
    assert.equal(resA1.rows[0].res.allowed, true);
    assert.equal(resA1.rows[0].res.reserved_tokens, 3000);
    assert.equal(Number(resA1.rows[0].res.global_daily_tokens), 3000);

    // Concurrent User B requesting 2500 tokens (3000 + 2500 > 5000) -> denied GLOBAL_TOKEN_LIMIT
    const resBTokenRace = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_tok', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 2500, 0.100000
       ) as res`,
      [userB, t0]
    );
    assert.equal(resBTokenRace.rows[0].res.allowed, false);
    assert.equal(resBTokenRace.rows[0].res.reason, "GLOBAL_TOKEN_LIMIT");

    // Concurrent User B requesting $0.25 (0.30 + 0.25 > 0.50) -> denied GLOBAL_SPEND_CAP
    const resBSpendRace = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_spend', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 1500, 0.250000
       ) as res`,
      [userB, t0]
    );
    assert.equal(resBSpendRace.rows[0].res.allowed, false);
    assert.equal(resBSpendRace.rows[0].res.reason, "GLOBAL_SPEND_CAP");

    // 2. Reconcile User A to actual 1000 tokens / $0.10 -> releases 3000/$0.30 hold and records actuals
    const recA1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_c_a1', $1, 'completed', 800, 200, 0.100000, 2, 1100, $2::timestamptz
       ) as res`,
      [userA, t0]
    );
    assert.equal(recA1.rows[0].res.reconciled, true);
    assert.equal(Number(recA1.rows[0].res.released_reserved_tokens), 3000);

    // Replaying finalized request_id is BLOCKED (never allowed: true!)
    const replayFinalized = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_a1', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 500, 0.050000
       ) as res`,
      [userA, t0]
    );
    assert.equal(replayFinalized.rows[0].res.allowed, false);
    assert.equal(replayFinalized.rows[0].res.reason, "REQUEST_REPLAY_BLOCKED");

    // 3. Failed, timeout, and aborted reconciliations accurately update global daily totals
    await db.query(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_a_fail', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 1000, 0.100000
       )`,
      [userA, t0]
    );
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_c_a_fail', $1, 'failed', 500, 100, 0.080000, 1, 900, $2::timestamptz
       )`,
      [userA, t0]
    );
    await db.query(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_a_timeout', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 1000, 0.100000
       )`,
      [userA, t0]
    );
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_c_a_timeout', $1, 'timeout', 700, 0, 0.070000, 1, 30000, $2::timestamptz
       )`,
      [userA, t0]
    );
    await db.query(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_abort', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 1000, 0.100000
       )`,
      [userB, t0]
    );
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_c_b_abort', $1, 'aborted', 400, 0, 0.050000, 0, 450, $2::timestamptz
       )`,
      [userB, t0]
    );
    // Duplicate reconcile does not double-count
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_c_b_abort', $1, 'aborted', 9999, 9999, 9.99, 9, 9999, $2::timestamptz
       )`,
      [userB, t0]
    );

    // 4. Abandoned reservation releases reserved hold after lease expiry AND blocks replay
    const resBAbandon = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_abandon', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 2000, 0.150000
       ) as res`,
      [userB, t0]
    );
    assert.equal(resBAbandon.rows[0].res.allowed, true);

    // After lease expires, replaying 'req_c_b_abandon' reaps it and returns REQUEST_REPLAY_BLOCKED
    const replayAbandoned = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_abandon', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 500, 0.050000
       ) as res`,
      [userB, tExpired]
    );
    assert.equal(replayAbandoned.rows[0].res.allowed, false);
    assert.equal(replayAbandoned.rows[0].res.reason, "REQUEST_REPLAY_BLOCKED");

    // Verify daily totals reflect exact actuals (1000+600+700+400 = 2700 tokens, $0.30 spend) and 0 reserved
    const totalsBeforeDel = await db.query<{
      requests_count: number;
      reserved_tokens: string;
      actual_tokens: string;
      actual_cost_usd: string;
      completed_count: number;
      failed_count: number;
      timeout_count: number;
      aborted_count: number;
      abandoned_count: number;
    }>(`select * from public.ai_discovery_daily_totals where usage_date = '2026-12-06'`);
    assert.equal(totalsBeforeDel.rows[0].requests_count, 5);
    assert.equal(Number(totalsBeforeDel.rows[0].reserved_tokens), 0);
    assert.equal(Number(totalsBeforeDel.rows[0].actual_tokens), 2700);
    assert.equal(Number(totalsBeforeDel.rows[0].actual_cost_usd), 0.3);
    assert.equal(totalsBeforeDel.rows[0].completed_count, 1);
    assert.equal(totalsBeforeDel.rows[0].failed_count, 1);
    assert.equal(totalsBeforeDel.rows[0].timeout_count, 1);
    assert.equal(totalsBeforeDel.rows[0].aborted_count, 1);
    assert.equal(totalsBeforeDel.rows[0].abandoned_count, 1);

    // Give User B an active in-flight reservation right before deleting BOTH User A and User B
    const resBInFlight = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_b_inflight_del', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 1200, 0.120000
       ) as res`,
      [userB, tExpired]
    );
    assert.equal(resBInFlight.rows[0].res.allowed, true);

    // 5. Deletion-safe spend accounting: delete User A via RPC and User B via auth.users
    await db.query(`select public.hitown_delete_consumer_account($1)`, [userA]);
    await db.query(`delete from auth.users where id = $1`, [userB]);

    // Personal usage rows are 100% removed
    const personalRemaining = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.ai_discovery_usage where user_id in ($1, $2)`,
      [userA, userB]
    );
    assert.equal(personalRemaining.rows[0].cnt, "0");

    // Global daily totals STILL preserve requests_count=6, actual_tokens=2700, actual_cost_usd=0.30,
    // while releasing User B's deleted in-flight reserved hold cleanly (reserved_tokens=0)!
    const totalsAfterDel = await db.query<{
      requests_count: number;
      reserved_tokens: string;
      reserved_cost_usd: string;
      actual_tokens: string;
      actual_cost_usd: string;
    }>(`select * from public.ai_discovery_daily_totals where usage_date = '2026-12-06'`);
    assert.equal(totalsAfterDel.rows[0].requests_count, 6);
    assert.equal(Number(totalsAfterDel.rows[0].reserved_tokens), 0);
    assert.equal(Number(totalsAfterDel.rows[0].reserved_cost_usd), 0);
    assert.equal(Number(totalsAfterDel.rows[0].actual_tokens), 2700);
    assert.equal(Number(totalsAfterDel.rows[0].actual_cost_usd), 0.3);

    // User C CANNOT bypass the daily token cap (2700 + 2500 > 5000) or spend cap ($0.30 + $0.25 > $0.50)
    // even though User A & User B deleted their accounts!
    const resCBlockedTok = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_c_tok', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 2500, 0.100000
       ) as res`,
      [userC, tExpired]
    );
    assert.equal(resCBlockedTok.rows[0].res.allowed, false);
    assert.equal(resCBlockedTok.rows[0].res.reason, "GLOBAL_TOKEN_LIMIT");

    const resCBlockedSpend = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_c_c_spend', $1, 'deepseek', 'deepseek-chat',
         10, 20, 1, 5000, 0.500000, 45, $2::timestamptz, 500, 0.250000
       ) as res`,
      [userC, tExpired]
    );
    assert.equal(resCBlockedSpend.rows[0].res.allowed, false);
    assert.equal(resCBlockedSpend.rows[0].res.reason, "GLOBAL_SPEND_CAP");

    // 6. Strict RLS lockdown on public.ai_discovery_daily_totals (anon & authenticated denied)
    await db.transaction(async (tx) => {
      await tx.exec(`set local role anon;`);
      await assert.rejects(() => tx.query(`select * from public.ai_discovery_daily_totals`));
      await tx.rollback();
    });
    await db.transaction(async (tx) => {
      await tx.exec(`
        set local role authenticated;
        select set_config('request.jwt.claim.sub', '${userC}', true);
      `);
      await assert.rejects(() => tx.query(`select * from public.ai_discovery_daily_totals`));
      await tx.rollback();
    });

    await db.query(`delete from auth.users where id = $1`, [userC]);
  });

  it("applies 202612050003 & transactional ht_ai01d rollout: retains conservative spend on expiry/deletion/unknown charge with ZERO double-counting", async () => {
    const mig03 = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612050003_ai_retained_spend_and_budget_enforcement.sql"),
      "utf8"
    );
    await db.exec(mig03);

    // Also verify the combined single-transaction rollout file is idempotent & cleanly executable
    const rolloutSql = fs.readFileSync(
      path.join(process.cwd(), "supabase/rollouts/ht_ai01d_production_activation.sql"),
      "utf8"
    );
    await db.exec(rolloutSql);

    const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaad01";
    const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbd02";
    const userC = "cccccccc-cccc-4ccc-8ccc-cccccccccd03";

    await db.exec(`
      insert into auth.users (id) values
        ('${userA}'),
        ('${userB}'),
        ('${userC}')
      on conflict (id) do nothing;
      insert into public.consumer_profiles (id, email, is_anonymous) values
        ('${userA}', 'ht-ai01d-a@example.my', false),
        ('${userB}', 'ht-ai01d-b@example.my', false),
        ('${userC}', 'ht-ai01d-c@example.my', false)
      on conflict (id) do nothing;
    `);

    const t0 = "2026-12-07T04:00:00Z";
    const tExpired = "2026-12-07T04:02:00Z";

    // 1. Expired (abandoned) reservation retains conservative spend (2000 tokens / $0.30) instead of refunding to $0
    const rA1 = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_d_a_abandon', $1, 'deepseek', 'deepseek-flash',
         10, 25, 1, 5000, 0.500000, 45, $2::timestamptz, 2000, 0.300000
       ) as res`,
      [userA, t0]
    );
    assert.equal(rA1.rows[0].res.allowed, true);

    // At tExpired, User B attempts to reserve $0.25 -> reaps req_d_a_abandon into retained ($0.30),
    // so $0.30 retained + $0.25 requested = $0.55 > $0.50 -> DENIED GLOBAL_SPEND_CAP!
    const rBBlockedByRetained = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_d_b_blocked', $1, 'deepseek', 'deepseek-flash',
         10, 25, 1, 5000, 0.500000, 45, $2::timestamptz, 1000, 0.250000
       ) as res`,
      [userB, tExpired]
    );
    assert.equal(rBBlockedByRetained.rows[0].res.allowed, false);
    assert.equal(rBBlockedByRetained.rows[0].res.reason, "GLOBAL_SPEND_CAP");

    const totalsAfterAbandon = await db.query<{
      reserved_tokens: string;
      retained_tokens: string;
      retained_cost_usd: string;
      actual_tokens: string;
      abandoned_count: number;
    }>(`select * from public.ai_discovery_daily_totals where usage_date = '2026-12-07'`);
    assert.equal(Number(totalsAfterAbandon.rows[0].reserved_tokens), 0);
    assert.equal(Number(totalsAfterAbandon.rows[0].retained_tokens), 2000);
    assert.equal(Number(totalsAfterAbandon.rows[0].retained_cost_usd), 0.3);
    assert.equal(totalsAfterAbandon.rows[0].abandoned_count, 1);

    // 2. Late reconciliation on the abandoned row replaces retained ($0.30) with actual ($0.05) -> ZERO double-counting!
    const lateRec = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_d_a_abandon', $1, 'completed', 400, 100, 0.050000, 1, 1800, $2::timestamptz, false
       ) as res`,
      [userA, tExpired]
    );
    assert.equal(lateRec.rows[0].res.reconciled, true);
    assert.equal(Number(lateRec.rows[0].res.released_retained_tokens), 2000);
    assert.equal(Number(lateRec.rows[0].res.released_retained_cost_usd), 0.3);

    const totalsAfterLateRec = await db.query<{
      retained_tokens: string;
      retained_cost_usd: string;
      actual_tokens: string;
      actual_cost_usd: string;
      abandoned_count: number;
      completed_count: number;
    }>(`select * from public.ai_discovery_daily_totals where usage_date = '2026-12-07'`);
    assert.equal(Number(totalsAfterLateRec.rows[0].retained_tokens), 0);
    assert.equal(Number(totalsAfterLateRec.rows[0].retained_cost_usd), 0);
    assert.equal(Number(totalsAfterLateRec.rows[0].actual_tokens), 500);
    assert.equal(Number(totalsAfterLateRec.rows[0].actual_cost_usd), 0.05);
    assert.equal(totalsAfterLateRec.rows[0].abandoned_count, 0);
    assert.equal(totalsAfterLateRec.rows[0].completed_count, 1);

    // 3. Reconciling a failed call with unknown provider charges (p_charge_unknown=true, 0 actual tokens)
    //    retains the conservative reservation (1000 tokens / $0.15) without double-counting on duplicate reconcile
    await db.query(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_d_a_unknown', $1, 'deepseek', 'deepseek-flash',
         10, 25, 1, 5000, 0.500000, 45, $2::timestamptz, 1000, 0.150000
       )`,
      [userA, tExpired]
    );
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_d_a_unknown', $1, 'failed', 0, 0, 0, 0, 12000, $2::timestamptz, true
       )`,
      [userA, tExpired]
    );
    // Duplicate reconcile must NOT double-count retained or actual
    await db.query(
      `select public.hitown_reconcile_ai_discovery_usage(
         'req_d_a_unknown', $1, 'failed', 0, 0, 0, 0, 12000, $2::timestamptz, true
       )`,
      [userA, tExpired]
    );

    // 4. Account deletion while an in-flight reservation is active retains its conservative spend ($0.20)
    //    even after personal rows in ai_discovery_usage are completely deleted!
    const rBInFlight = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_d_b_del_inflight', $1, 'deepseek', 'deepseek-flash',
         10, 25, 1, 5000, 0.500000, 45, $2::timestamptz, 1500, 0.200000
       ) as res`,
      [userB, tExpired]
    );
    assert.equal(rBInFlight.rows[0].res.allowed, true);

    await db.query(`select public.hitown_delete_consumer_account($1)`, [userA]);
    await db.query(`delete from auth.users where id = $1`, [userB]);

    const personalLeft = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.ai_discovery_usage where user_id in ($1, $2)`,
      [userA, userB]
    );
    assert.equal(personalLeft.rows[0].cnt, "0");

    // Totals now: actual=$0.05 (500 tok) + retained=$0.15+$0.20=$0.35 (2500 tok) = $0.40 total (3000 tok), reserved=0!
    const totalsAfterDel = await db.query<{
      reserved_tokens: string;
      reserved_cost_usd: string;
      retained_tokens: string;
      retained_cost_usd: string;
      actual_tokens: string;
      actual_cost_usd: string;
    }>(`select * from public.ai_discovery_daily_totals where usage_date = '2026-12-07'`);
    assert.equal(Number(totalsAfterDel.rows[0].reserved_tokens), 0);
    assert.equal(Number(totalsAfterDel.rows[0].reserved_cost_usd), 0);
    assert.equal(Number(totalsAfterDel.rows[0].retained_tokens), 2500);
    assert.equal(Number(totalsAfterDel.rows[0].retained_cost_usd), 0.35);
    assert.equal(Number(totalsAfterDel.rows[0].actual_tokens), 500);
    assert.equal(Number(totalsAfterDel.rows[0].actual_cost_usd), 0.05);

    // User C attempting $0.15 ($0.40 + $0.15 = $0.55 > $0.50) is DENIED GLOBAL_SPEND_CAP!
    const rCSpendExhausted = await db.query<{ res: Record<string, unknown> }>(
      `select public.hitown_reserve_ai_discovery_usage(
         'req_d_c_exhausted', $1, 'deepseek', 'deepseek-flash',
         10, 25, 1, 5000, 0.500000, 45, $2::timestamptz, 500, 0.150000
       ) as res`,
      [userC, tExpired]
    );
    assert.equal(rCSpendExhausted.rows[0].res.allowed, false);
    assert.equal(rCSpendExhausted.rows[0].res.reason, "GLOBAL_SPEND_CAP");

    await db.query(`delete from auth.users where id = $1`, [userC]);
  });
});
