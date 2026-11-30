import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { SEED_MERCHANTS, SEED_OUTLETS, SEED_PRODUCTS } from "@/data/batu-pahat-seed";
import { executeInquirySubmission } from "@/lib/inquiry-service";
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
  // operational tables explicitly revoked in 202611280002 remain revoked)
  await db.exec(`
    grant select, insert, update, delete on
      public.towns,
      public.categories,
      public.merchants,
      public.outlets,
      public.products,
      public.product_option_groups,
      public.product_options,
      public.consumer_profiles,
      public.inquiries,
      public.inquiry_items,
      public.inquiry_status_history
    to anon, authenticated;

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
  });
});
