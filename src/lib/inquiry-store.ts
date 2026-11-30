import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isLiveMode } from "@/lib/niaga-client";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import type {
  ContactChannels,
  DeliveryState,
  InquiryRecord,
  InquiryStatusHistoryEntry,
  Merchant,
  MerchantInquiryStatus,
  NiagaErrorCode,
  OpenApiLanguage,
  Outlet,
  PublicInquiryStatus,
} from "@/types/hitown";

// Reachable forward state transitions in the v1.1 inquiry lifecycle DAG.
// Supports skipped intermediate statuses on authoritative polling recovery
// (e.g., submitted -> confirmed -> completed) while strictly preventing regressions.
const ALLOWED_TRANSITIONS: Record<MerchantInquiryStatus, ReadonlySet<MerchantInquiryStatus>> = {
  submitted: new Set(["contacted", "confirmed", "completed", "cancelled", "expired"]),
  contacted: new Set(["confirmed", "completed", "cancelled", "expired"]),
  confirmed: new Set(["completed", "cancelled"]),
  completed: new Set(),
  cancelled: new Set(),
  expired: new Set(),
};

export function isValidStatusTransition(
  from: MerchantInquiryStatus,
  to: MerchantInquiryStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

/**
 * Thrown in live mode whenever durable Supabase persistence or required atomic RPCs
 * are unavailable, misconfigured, or fail. Live mode NEVER falls back to memory or
 * non-atomic multi-statement writes.
 */
export class DurablePersistenceError extends Error {
  readonly code: NiagaErrorCode = "TEMPORARILY_UNAVAILABLE";
  readonly httpStatus = 503;
  readonly retryable = true;

  constructor(message = "Durable inquiry storage is temporarily unavailable.") {
    super(message);
    this.name = "DurablePersistenceError";
  }
}

/**
 * Strips all consumer PII (customer_name, customer_phone_e164, customer_note, delivery_area_note)
 * and private merchant/request fields before returning inquiry status publicly.
 */
export function toPublicInquiryStatus(record: InquiryRecord): PublicInquiryStatus {
  return {
    hitown_inquiry_id: record.hitown_inquiry_id,
    niaga_inquiry_id: record.niaga_inquiry_id ?? null,
    merchant_id: record.merchant_id,
    merchant_name: record.merchant_name,
    outlet_id: record.outlet_id,
    outlet_name: record.outlet_name,
    town_id: record.town_id,
    contact_channels: record.contact_channels,
    fulfillment_mode: record.fulfillment_mode,
    preferred_pickup_time: record.preferred_pickup_time ?? null,
    estimated_subtotal_sen: record.estimated_subtotal_sen,
    currency: record.currency,
    pricing_status: record.pricing_status,
    payment_handled_by: record.payment_handled_by,
    delivery_fee_sen: null,
    delivery_state: record.delivery_state,
    merchant_status: record.merchant_status,
    status_version: record.status_version,
    customer_visible_note: record.customer_visible_note ?? null,
    last_error_code: record.last_error_code ?? null,
    items: record.items,
    status_history: record.status_history,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

interface StoredInquiryEnvelope {
  record: InquiryRecord;
  guest_access_token_hash: string;
}

export interface StagedWebhookEvent {
  event_id: string;
  hitown_inquiry_id?: string;
  niaga_inquiry_id?: string;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note?: string | null;
  received_at: string;
}

interface IdempotencyEntry {
  hitown_inquiry_id: string;
  guest_access_token: string;
  request_body_hash: string;
}

interface GlobalStore {
  inquiries: Map<string, StoredInquiryEnvelope>;
  idempotencyMap: Map<string, IdempotencyEntry>;
  processedWebhooks: Set<string>;
  stagedWebhooks: Map<string, StagedWebhookEvent[]>;
}

const globalForHiTown = globalThis as unknown as { __hitownStore?: GlobalStore };

function getMemoryStore(): GlobalStore {
  if (!globalForHiTown.__hitownStore) {
    globalForHiTown.__hitownStore = {
      inquiries: new Map(),
      idempotencyMap: new Map(),
      processedWebhooks: new Set(),
      stagedWebhooks: new Map(),
    };
  }
  return globalForHiTown.__hitownStore;
}

export function resetMemoryStoreForTests(): void {
  globalForHiTown.__hitownStore = {
    inquiries: new Map(),
    idempotencyMap: new Map(),
    processedWebhooks: new Set(),
    stagedWebhooks: new Map(),
  };
}

// ============================================================================
// Guest Access Token Helpers (SHA-256 verification + AES-256-GCM sealing)
// ============================================================================

export function generateGuestAccessToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashGuestAccessToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function verifyGuestAccessToken(token: string, expectedHash: string): boolean {
  if (!token || !expectedHash) return false;
  const actualHash = hashGuestAccessToken(token);
  const a = Buffer.from(actualHash, "utf8");
  const b = Buffer.from(expectedHash, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getDedicatedGuestTokenSecret(): string | null {
  const secret = (process.env.HITOWN_GUEST_TOKEN_SECRET || "").trim();
  if (secret.length < 32 || secret.includes("your-")) {
    return null;
  }
  return secret;
}

function deriveSealKeyV2(secret: string): Buffer {
  return crypto.createHash("sha256").update(`hitown:guest-token-seal:v2:${secret}`).digest();
}

function deriveLegacySealKeyV1(secret: string): Buffer {
  return crypto.createHash("sha256").update(`hitown:guest-token-seal:v1:${secret}`).digest();
}

/**
 * Seals a guest tracking token with AES-256-GCM using the dedicated `HITOWN_GUEST_TOKEN_SECRET`.
 * Returns null if `HITOWN_GUEST_TOKEN_SECRET` is not configured (live mode enforces presence).
 */
export function sealGuestAccessToken(token: string): string | null {
  const secret = getDedicatedGuestTokenSecret();
  if (!secret) return null;
  const key = deriveSealKeyV2(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2.${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

function tryDecryptAesGcm(
  key: Buffer,
  ivB64: string,
  tagB64: string,
  cipherB64: string
): string | null {
  try {
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const ciphertext = Buffer.from(cipherB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Unseals a sealed guest token.
 * - `v2.` envelopes use `HITOWN_GUEST_TOKEN_SECRET`.
 * - Legacy `v1.` envelopes preserve compatibility by checking `HITOWN_GUEST_TOKEN_SECRET`
 *   and legacy `SUPABASE_SERVICE_ROLE_KEY` derivation.
 * Always verifies the decrypted token against `expectedHash` (`guest_access_token_hash`) when provided.
 */
export function unsealGuestAccessToken(
  sealed: string | null | undefined,
  expectedHash?: string
): string | null {
  if (!sealed) return null;
  const parts = sealed.split(".");
  if (parts.length !== 4) return null;
  const [version, ivB64, tagB64, cipherB64] = parts;

  const candidateKeys: Buffer[] = [];
  const dedicated = getDedicatedGuestTokenSecret();
  if (version === "v2") {
    if (dedicated) candidateKeys.push(deriveSealKeyV2(dedicated));
  } else if (version === "v1") {
    if (dedicated) candidateKeys.push(deriveLegacySealKeyV1(dedicated));
    const legacySvc = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    if (legacySvc && !legacySvc.includes("your-supabase")) {
      candidateKeys.push(deriveLegacySealKeyV1(legacySvc));
    }
  } else {
    return null;
  }

  for (const key of candidateKeys) {
    const plain = tryDecryptAesGcm(key, ivB64, tagB64, cipherB64);
    if (!plain) continue;
    if (expectedHash && !verifyGuestAccessToken(plain, expectedHash)) {
      continue;
    }
    return plain;
  }
  return null;
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) {
        sorted[k] = canonicalizeJson(v);
      }
    }
    return sorted;
  }
  return value;
}

export function computeCanonicalInquiryHash(payload: Record<string, unknown>): string {
  const serialized = JSON.stringify(canonicalizeJson(payload));
  return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

// ============================================================================
// Pluggable Durable Persistence Adapter (Supabase RPCs in live mode)
// ============================================================================

export type ReserveInquiryResult =
  | {
      outcome: "created";
      inquiry: InquiryRecord;
      guest_access_token: string;
    }
  | {
      outcome: "idempotent_replay";
      inquiry: InquiryRecord;
      guest_access_token: string | null;
    }
  | {
      outcome: "idempotency_conflict";
    };

export interface ReserveInquiryParams {
  record: InquiryRecord;
  guestAccessToken: string;
  requestBodyHash: string;
  submissionBodyRaw: string;
  submissionPayload: Record<string, unknown>;
  merchant?: Merchant;
  outlet?: Outlet;
}

export interface FinalizeInquiryDeliveryParams {
  hitownInquiryId: string;
  deliveryState: DeliveryState;
  niagaInquiryId?: string | null;
  merchantStatus?: MerchantInquiryStatus;
  statusVersion?: number;
  estimatedSubtotalSen?: number;
  contactChannels?: ContactChannels;
  customerVisibleNote?: string | null;
  lastErrorCode?: NiagaErrorCode | null;
  lastHttpStatus?: number | null;
  source?: InquiryStatusHistoryEntry["source"];
}

export type AuthorizedInquiryResult =
  | { status: "ok"; inquiry: InquiryRecord }
  | { status: "not_found" }
  | { status: "unauthorized" }
  | { status: "storage_error" };

export type StatusUpdateOutcome =
  | { outcome: "applied"; inquiry?: InquiryRecord }
  | { outcome: "duplicate_event" }
  | { outcome: "stale_version"; inquiry?: InquiryRecord }
  | { outcome: "invalid_transition"; inquiry?: InquiryRecord }
  | { outcome: "staged_unknown" };

export interface ApplyStatusUpdateParams {
  hitownInquiryId?: string;
  niagaInquiryId?: string;
  merchantStatus: MerchantInquiryStatus;
  statusVersion: number;
  customerVisibleNote?: string | null;
  deliveryState?: DeliveryState;
  source: InquiryStatusHistoryEntry["source"];
  eventId?: string;
  rawPayload?: Record<string, unknown>;
  signatureValid?: boolean;
}

export interface DurableInquiryPersistenceAdapter {
  reserveInquiry(params: ReserveInquiryParams): Promise<ReserveInquiryResult>;
  finalizeInquiryDelivery(params: FinalizeInquiryDeliveryParams): Promise<InquiryRecord>;
  getAuthorizedInquiry(
    hitownInquiryId: string,
    guestAccessToken: string
  ): Promise<AuthorizedInquiryResult>;
  applyStatusUpdate(params: ApplyStatusUpdateParams): Promise<StatusUpdateOutcome>;
}

let customLiveAdapterForTests: DurableInquiryPersistenceAdapter | null = null;

export function setLiveInquiryAdapterForTests(
  adapter: DurableInquiryPersistenceAdapter | null
): void {
  customLiveAdapterForTests = adapter;
}

function isNotFoundRowError(error: { code?: string } | null | undefined): boolean {
  return Boolean(error && error.code === "PGRST116");
}

function mapSupabaseInquiryRow(row: Record<string, unknown>): InquiryRecord {
  const merchantRel = row.merchants as { merchant_name?: string } | null | undefined;
  const outletRel = row.outlets as
    | { outlet_name?: string; contact_channels?: ContactChannels }
    | null
    | undefined;
  const snapshotChannels = row.contact_channels_snapshot as ContactChannels | null | undefined;
  const hasSnapshotChannels =
    snapshotChannels && Boolean(snapshotChannels.whatsapp_e164 || snapshotChannels.phone_e164);

  const itemsRaw = Array.isArray(row.inquiry_items)
    ? (row.inquiry_items as Record<string, unknown>[])
    : [];
  const historyRaw = Array.isArray(row.inquiry_status_history)
    ? (row.inquiry_status_history as Record<string, unknown>[])
    : [];

  return {
    hitown_inquiry_id: String(row.hitown_inquiry_id),
    niaga_inquiry_id: row.niaga_inquiry_id ? String(row.niaga_inquiry_id) : null,
    idempotency_key: String(row.idempotency_key),
    catalog_version: row.catalog_version ? String(row.catalog_version) : "cat_unknown",
    issued_at: String(row.issued_at || row.created_at),
    language: ((row.language as OpenApiLanguage) || "en") as OpenApiLanguage,
    request_body_hash: row.request_body_hash ? String(row.request_body_hash) : null,
    submission_body_raw:
      typeof row.submission_body_raw === "string" ? row.submission_body_raw : null,
    submission_payload:
      row.submission_payload && typeof row.submission_payload === "object"
        ? (row.submission_payload as Record<string, unknown>)
        : null,
    merchant_id: String(row.merchant_id),
    merchant_name: String(
      row.merchant_name_snapshot || merchantRel?.merchant_name || row.merchant_id
    ),
    outlet_id: String(row.outlet_id),
    outlet_name: String(row.outlet_name_snapshot || outletRel?.outlet_name || row.outlet_id),
    town_id: String(row.town_id),
    contact_channels: hasSnapshotChannels
      ? snapshotChannels
      : outletRel?.contact_channels || {},
    customer_name: String(row.customer_name),
    customer_phone_e164: String(row.customer_phone_e164),
    fulfillment_mode: row.fulfillment_mode as InquiryRecord["fulfillment_mode"],
    preferred_pickup_time: row.preferred_pickup_time ? String(row.preferred_pickup_time) : null,
    delivery_area_note: row.delivery_area_note ? String(row.delivery_area_note) : null,
    customer_note: row.customer_note ? String(row.customer_note) : null,
    estimated_subtotal_sen: Number(row.estimated_subtotal_sen),
    currency: "MYR",
    pricing_status: "estimated",
    payment_handled_by: "merchant",
    delivery_fee_sen: null,
    privacy_notice_version: String(row.privacy_notice_version),
    privacy_consented_at: String(row.privacy_consented_at),
    marketing_opt_in: Boolean(row.marketing_opt_in),
    delivery_state: row.delivery_state as DeliveryState,
    merchant_status: row.merchant_status as MerchantInquiryStatus,
    status_version: Number(row.status_version),
    customer_visible_note: row.customer_visible_note ? String(row.customer_visible_note) : null,
    last_error_code: row.last_error_code ? (String(row.last_error_code) as NiagaErrorCode) : null,
    items: itemsRaw.map((i) => ({
      product_id: String(i.product_id),
      product_name_snapshot: String(i.product_name_snapshot),
      unit_price_sen: Number(i.unit_price_sen),
      extra_choice_surcharge_sen:
        i.extra_choice_surcharge_sen !== undefined ? Number(i.extra_choice_surcharge_sen) : 0,
      quantity: Number(i.quantity),
      selected_options: (i.selected_options ||
        []) as InquiryRecord["items"][number]["selected_options"],
      line_subtotal_sen: Number(i.line_subtotal_sen),
      item_note: i.item_note ? String(i.item_note) : undefined,
    })),
    status_history: historyRaw
      .map((h) => ({
        status: h.status as MerchantInquiryStatus,
        status_version: Number(h.status_version),
        source: h.source as InquiryStatusHistoryEntry["source"],
        customer_visible_note: h.customer_visible_note ? String(h.customer_visible_note) : null,
        recorded_at: String(h.recorded_at),
      }))
      .sort((a, b) => a.status_version - b.status_version),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function fetchFullSupabaseInquiryRow(
  supabase: SupabaseClient,
  filter: { hitownInquiryId?: string; idempotencyKey?: string; niagaInquiryId?: string }
): Promise<{ row: Record<string, unknown> | null; error: { code?: string; message?: string } | null }> {
  const query = supabase.from("inquiries").select(
    `
      *,
      merchants(merchant_name),
      outlets(outlet_name, contact_channels),
      inquiry_items(*),
      inquiry_status_history(*)
    `
  );

  const res = filter.hitownInquiryId
    ? await query.eq("hitown_inquiry_id", filter.hitownInquiryId).single()
    : filter.idempotencyKey
    ? await query.eq("idempotency_key", filter.idempotencyKey).single()
    : await query.eq("niaga_inquiry_id", filter.niagaInquiryId!).single();

  if (res.error) {
    if (isNotFoundRowError(res.error)) {
      return { row: null, error: null };
    }
    return { row: null, error: res.error };
  }
  return { row: (res.data as Record<string, unknown>) || null, error: null };
}

async function ensureMerchantOutletExistsInSupabase(
  supabase: SupabaseClient,
  merchant?: Merchant,
  outlet?: Outlet
): Promise<void> {
  if (!merchant || !outlet) return;
  const nowIso = new Date().toISOString();

  const mRes = await supabase.from("merchants").upsert(
    {
      id: merchant.id,
      slug: merchant.slug,
      merchant_name: merchant.merchant_name,
      tagline_en: merchant.tagline.en,
      tagline_bm: merchant.tagline.bm,
      tagline_zh: merchant.tagline.zh,
      description_en: merchant.description.en,
      description_bm: merchant.description.bm,
      description_zh: merchant.description.zh,
      category_id: merchant.category_id,
      logo_url: merchant.logo_url ?? null,
      cover_image_url: merchant.cover_image_url,
      is_featured: merchant.is_featured,
      is_active: true,
      niaga_synced_at: nowIso,
    },
    { onConflict: "id" }
  );
  if (mRes.error) {
    throw new DurablePersistenceError(
      "Unable to persist merchant cache before inquiry reservation."
    );
  }

  const oRes = await supabase.from("outlets").upsert(
    {
      id: outlet.id,
      merchant_id: outlet.merchant_id,
      town_id: outlet.town_id,
      outlet_name: outlet.outlet_name,
      address_line: outlet.address_line,
      area_label: outlet.area_label,
      is_open: outlet.is_open,
      accepting_inquiries: outlet.accepting_inquiries,
      fulfillment_modes: outlet.fulfillment_modes,
      delivery_fee_type: outlet.delivery_fee_type,
      delivery_note_en: outlet.delivery_note.en,
      delivery_note_bm: outlet.delivery_note.bm,
      delivery_note_zh: outlet.delivery_note.zh,
      operating_hours_text: outlet.operating_hours_text,
      prep_time_label: outlet.prep_time_label,
      contact_channels: outlet.contact_channels,
      catalog_version: outlet.catalog_version,
      is_active: true,
      niaga_synced_at: nowIso,
    },
    { onConflict: "id" }
  );
  if (oRes.error) {
    throw new DurablePersistenceError("Unable to persist outlet cache before inquiry reservation.");
  }
}

/**
 * Strict live-mode Supabase adapter.
 * Requires atomic Postgres RPCs from `202611300001_durable_inquiry_rpcs.sql` and a
 * dedicated `HITOWN_GUEST_TOKEN_SECRET`. Never falls back to non-atomic multi-statement
 * writes or in-memory storage.
 */
export function createSupabaseDurableAdapter(
  supabase: SupabaseClient
): DurableInquiryPersistenceAdapter {
  return {
    async reserveInquiry(params) {
      const {
        record,
        guestAccessToken,
        requestBodyHash,
        submissionBodyRaw,
        submissionPayload,
        merchant,
        outlet,
      } = params;

      if (!submissionBodyRaw) {
        throw new DurablePersistenceError("Serialized inquiry submission bytes are required.");
      }

      const tokenSealed = sealGuestAccessToken(guestAccessToken);
      if (!tokenSealed) {
        throw new DurablePersistenceError(
          "HITOWN_GUEST_TOKEN_SECRET (>= 32 chars) must be configured in live mode."
        );
      }

      const tokenHash = hashGuestAccessToken(guestAccessToken);
      await ensureMerchantOutletExistsInSupabase(supabase, merchant, outlet);

      // Strictly require atomic single-transaction Postgres RPC (NO PGRST202 fallback!)
      const rpcRes = await supabase.rpc("hitown_reserve_inquiry", {
        p_inquiry: {
          hitown_inquiry_id: record.hitown_inquiry_id,
          niaga_inquiry_id: record.niaga_inquiry_id ?? null,
          idempotency_key: record.idempotency_key,
          merchant_id: record.merchant_id,
          outlet_id: record.outlet_id,
          town_id: record.town_id,
          merchant_name: record.merchant_name,
          outlet_name: record.outlet_name,
          contact_channels: record.contact_channels,
          catalog_version: record.catalog_version,
          issued_at: record.issued_at,
          language: record.language,
          request_body_hash: requestBodyHash,
          submission_payload: submissionPayload,
          customer_name: record.customer_name,
          customer_phone_e164: record.customer_phone_e164,
          fulfillment_mode: record.fulfillment_mode,
          preferred_pickup_time: record.preferred_pickup_time ?? null,
          delivery_area_note: record.delivery_area_note ?? null,
          customer_note: record.customer_note ?? null,
          estimated_subtotal_sen: record.estimated_subtotal_sen,
          currency: record.currency,
          privacy_notice_version: record.privacy_notice_version,
          privacy_consented_at: record.privacy_consented_at,
          marketing_opt_in: record.marketing_opt_in,
          guest_access_token_hash: tokenHash,
          delivery_state: record.delivery_state,
          merchant_status: record.merchant_status,
          status_version: record.status_version,
          customer_visible_note: record.customer_visible_note ?? null,
          last_error_code: record.last_error_code ?? null,
          created_at: record.created_at,
        },
        p_items: record.items,
        p_guest_token_sealed: tokenSealed,
        p_submission_body_raw: submissionBodyRaw,
      });

      if (rpcRes.error || !rpcRes.data || typeof rpcRes.data !== "object") {
        throw new DurablePersistenceError(
          "Required atomic inquiry reservation RPC is unavailable or failed."
        );
      }

      const payload = rpcRes.data as Record<string, unknown>;
      const outcome = String(payload.outcome || "");
      if (outcome === "idempotency_conflict") {
        return { outcome: "idempotency_conflict" };
      }
      if (outcome === "idempotent_replay") {
        const loaded = await fetchFullSupabaseInquiryRow(supabase, {
          hitownInquiryId: String(payload.hitown_inquiry_id || record.hitown_inquiry_id),
        });
        if (loaded.error || !loaded.row) {
          throw new DurablePersistenceError("Unable to load replayed inquiry from database.");
        }
        const mapped = mapSupabaseInquiryRow(loaded.row);
        const unsealed = unsealGuestAccessToken(
          payload.guest_token_sealed ? String(payload.guest_token_sealed) : null,
          String(loaded.row.guest_access_token_hash || "")
        );
        return {
          outcome: "idempotent_replay",
          inquiry: mapped,
          guest_access_token: unsealed,
        };
      }
      if (outcome === "created") {
        return {
          outcome: "created",
          inquiry: {
            ...record,
            request_body_hash: requestBodyHash,
            submission_body_raw: submissionBodyRaw,
            submission_payload: submissionPayload,
          },
          guest_access_token: guestAccessToken,
        };
      }

      throw new DurablePersistenceError("Unexpected response from atomic inquiry reservation RPC.");
    },

    async finalizeInquiryDelivery(params) {
      // Strictly require atomic single-transaction Postgres RPC (NO PGRST202 fallback!)
      const rpcRes = await supabase.rpc("hitown_finalize_inquiry_delivery", {
        p_hitown_inquiry_id: params.hitownInquiryId,
        p_delivery_state: params.deliveryState,
        p_niaga_inquiry_id: params.niagaInquiryId ?? null,
        p_merchant_status: params.merchantStatus ?? null,
        p_status_version: params.statusVersion ?? null,
        p_estimated_subtotal_sen: params.estimatedSubtotalSen ?? null,
        p_contact_channels: params.contactChannels ?? null,
        p_customer_visible_note: params.customerVisibleNote ?? null,
        p_last_error_code: params.lastErrorCode ?? null,
        p_last_http_status: params.lastHttpStatus ?? null,
        p_source: params.source ?? "consumer_submit",
      });

      if (rpcRes.error || !rpcRes.data || typeof rpcRes.data !== "object") {
        throw new DurablePersistenceError(
          "Required atomic inquiry finalization RPC is unavailable or failed."
        );
      }

      const payload = rpcRes.data as Record<string, unknown>;
      if (payload.outcome !== "updated") {
        throw new DurablePersistenceError("Unable to locate reserved inquiry for finalization.");
      }

      const loaded = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: params.hitownInquiryId,
      });
      if (loaded.error || !loaded.row) {
        throw new DurablePersistenceError("Unable to reload finalized inquiry from database.");
      }
      return mapSupabaseInquiryRow(loaded.row);
    },

    async getAuthorizedInquiry(hitownInquiryId, guestAccessToken) {
      const loaded = await fetchFullSupabaseInquiryRow(supabase, { hitownInquiryId });
      if (loaded.error) {
        return { status: "storage_error" };
      }
      if (!loaded.row) {
        return { status: "not_found" };
      }

      const expectedHash = String(loaded.row.guest_access_token_hash || "");
      if (!verifyGuestAccessToken(guestAccessToken, expectedHash)) {
        return { status: "unauthorized" };
      }

      return {
        status: "ok",
        inquiry: mapSupabaseInquiryRow(loaded.row),
      };
    },

    async applyStatusUpdate(params) {
      // Strictly require atomic single-transaction Postgres RPC (NO PGRST202 fallback!)
      const rpcRes = await supabase.rpc("hitown_apply_inquiry_status", {
        p_hitown_inquiry_id: params.hitownInquiryId ?? null,
        p_niaga_inquiry_id: params.niagaInquiryId ?? null,
        p_merchant_status: params.merchantStatus,
        p_status_version: params.statusVersion,
        p_customer_visible_note: params.customerVisibleNote ?? null,
        p_delivery_state: params.deliveryState ?? "delivered",
        p_source: params.source,
        p_event_id: params.eventId ?? null,
        p_raw_payload: params.rawPayload ?? null,
        p_signature_valid: Boolean(params.signatureValid),
      });

      if (rpcRes.error || !rpcRes.data || typeof rpcRes.data !== "object") {
        throw new DurablePersistenceError(
          "Required atomic inquiry status RPC is unavailable or failed."
        );
      }

      const resObj = rpcRes.data as Record<string, unknown>;
      const outcome = String(resObj.outcome || "");
      if (outcome === "duplicate_event") return { outcome: "duplicate_event" };
      if (outcome === "staged_unknown") return { outcome: "staged_unknown" };
      if (outcome === "stale_version") return { outcome: "stale_version" };
      if (outcome === "invalid_transition") return { outcome: "invalid_transition" };
      if (outcome === "applied") {
        const targetId = String(resObj.hitown_inquiry_id || params.hitownInquiryId || "");
        if (targetId) {
          const refreshed = await fetchFullSupabaseInquiryRow(supabase, {
            hitownInquiryId: targetId,
          });
          if (!refreshed.error && refreshed.row) {
            return { outcome: "applied", inquiry: mapSupabaseInquiryRow(refreshed.row) };
          }
        }
        return { outcome: "applied" };
      }

      throw new DurablePersistenceError("Unexpected response from atomic inquiry status RPC.");
    },
  };
}

function requireLiveDurableAdapter(): DurableInquiryPersistenceAdapter {
  if (customLiveAdapterForTests) {
    return customLiveAdapterForTests;
  }
  const supabase = createSupabaseServiceClient();
  if (!supabase) {
    throw new DurablePersistenceError(
      "SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL are required in live mode."
    );
  }
  return createSupabaseDurableAdapter(supabase);
}

// ============================================================================
// Public Store Operations (Strict Live Durability; Mock Memory Only When Mock)
// ============================================================================

export function getExistingByIdempotencyKey(idempotencyKey: string): IdempotencyEntry | null {
  if (isLiveMode()) return null;
  return getMemoryStore().idempotencyMap.get(idempotencyKey) || null;
}

export async function reserveInquiryBeforeSubmission(
  params: ReserveInquiryParams
): Promise<ReserveInquiryResult> {
  if (isLiveMode()) {
    const adapter = requireLiveDurableAdapter();
    return adapter.reserveInquiry(params);
  }

  // Mock / development mode ONLY (explicitly non-live)
  const mem = getMemoryStore();
  const existingKey = mem.idempotencyMap.get(params.record.idempotency_key);
  if (existingKey) {
    if (
      existingKey.request_body_hash &&
      existingKey.request_body_hash === params.requestBodyHash &&
      existingKey.hitown_inquiry_id === params.record.hitown_inquiry_id
    ) {
      const env = mem.inquiries.get(existingKey.hitown_inquiry_id);
      if (env) {
        return {
          outcome: "idempotent_replay",
          inquiry: env.record,
          guest_access_token: existingKey.guest_access_token,
        };
      }
    }
    return { outcome: "idempotency_conflict" };
  }

  if (mem.inquiries.has(params.record.hitown_inquiry_id)) {
    return { outcome: "idempotency_conflict" };
  }

  const recordWithSnapshot: InquiryRecord = {
    ...params.record,
    request_body_hash: params.requestBodyHash,
    submission_body_raw: params.submissionBodyRaw,
    submission_payload: params.submissionPayload,
  };

  mem.inquiries.set(recordWithSnapshot.hitown_inquiry_id, {
    record: recordWithSnapshot,
    guest_access_token_hash: hashGuestAccessToken(params.guestAccessToken),
  });
  mem.idempotencyMap.set(recordWithSnapshot.idempotency_key, {
    hitown_inquiry_id: recordWithSnapshot.hitown_inquiry_id,
    guest_access_token: params.guestAccessToken,
    request_body_hash: params.requestBodyHash,
  });

  return {
    outcome: "created",
    inquiry: recordWithSnapshot,
    guest_access_token: params.guestAccessToken,
  };
}

export async function finalizeInquiryDelivery(
  params: FinalizeInquiryDeliveryParams
): Promise<InquiryRecord> {
  if (isLiveMode()) {
    const adapter = requireLiveDurableAdapter();
    return adapter.finalizeInquiryDelivery(params);
  }

  // Mock / development mode ONLY
  const mem = getMemoryStore();
  const env = mem.inquiries.get(params.hitownInquiryId);
  if (!env) {
    throw new DurablePersistenceError("Inquiry not found in mock store.");
  }

  const nowIso = new Date().toISOString();
  const shouldAdvance =
    params.statusVersion !== undefined &&
    params.statusVersion > env.record.status_version &&
    params.merchantStatus !== undefined &&
    isValidStatusTransition(env.record.merchant_status, params.merchantStatus);

  const updated: InquiryRecord = {
    ...env.record,
    niaga_inquiry_id: params.niagaInquiryId ?? env.record.niaga_inquiry_id,
    delivery_state:
      env.record.delivery_state === "delivered" ? "delivered" : params.deliveryState,
    merchant_status: shouldAdvance ? params.merchantStatus! : env.record.merchant_status,
    status_version: shouldAdvance ? params.statusVersion! : env.record.status_version,
    estimated_subtotal_sen: params.estimatedSubtotalSen ?? env.record.estimated_subtotal_sen,
    contact_channels: params.contactChannels ?? env.record.contact_channels,
    customer_visible_note:
      params.customerVisibleNote !== undefined
        ? params.customerVisibleNote
        : env.record.customer_visible_note,
    last_error_code: params.deliveryState === "delivered" ? null : params.lastErrorCode ?? null,
    updated_at: nowIso,
    status_history: shouldAdvance
      ? [
          ...env.record.status_history,
          {
            status: params.merchantStatus!,
            status_version: params.statusVersion!,
            source: params.source || "niaga_sync",
            customer_visible_note: params.customerVisibleNote ?? null,
            recorded_at: nowIso,
          },
        ]
      : env.record.status_history,
  };

  mem.inquiries.set(updated.hitown_inquiry_id, {
    ...env,
    record: updated,
  });
  return updated;
}

/**
 * Legacy helper retained strictly for mock/development mode and existing unit tests.
 * In live mode, routes must use `reserveInquiryBeforeSubmission` + `finalizeInquiryDelivery`.
 */
export async function saveNewInquiry(
  record: InquiryRecord,
  guestAccessToken: string,
  requestBodyHash = ""
): Promise<InquiryRecord> {
  if (isLiveMode()) {
    const rawBody =
      record.submission_body_raw ||
      JSON.stringify(record.submission_payload || { hitown_inquiry_id: record.hitown_inquiry_id });
    const reserved = await reserveInquiryBeforeSubmission({
      record,
      guestAccessToken,
      requestBodyHash:
        requestBodyHash ||
        computeCanonicalInquiryHash({
          hitown_inquiry_id: record.hitown_inquiry_id,
          idempotency_key: record.idempotency_key,
        }),
      submissionBodyRaw: rawBody,
      submissionPayload: record.submission_payload || {},
    });
    if (reserved.outcome === "idempotency_conflict") {
      throw new DurablePersistenceError("Idempotency conflict persisting inquiry.");
    }
    return reserved.inquiry;
  }

  const tokenHash = hashGuestAccessToken(guestAccessToken);
  const mem = getMemoryStore();

  mem.inquiries.set(record.hitown_inquiry_id, {
    record,
    guest_access_token_hash: tokenHash,
  });
  mem.idempotencyMap.set(record.idempotency_key, {
    hitown_inquiry_id: record.hitown_inquiry_id,
    guest_access_token: guestAccessToken,
    request_body_hash: requestBodyHash,
  });

  // Reconcile any webhook events staged before inquiry persistence completed (mock/test mode)
  const stageKeys = [record.hitown_inquiry_id];
  if (record.niaga_inquiry_id) stageKeys.push(record.niaga_inquiry_id);

  const pendingEvents: StagedWebhookEvent[] = [];
  for (const sk of stageKeys) {
    const staged = mem.stagedWebhooks.get(sk);
    if (staged?.length) {
      pendingEvents.push(...staged);
      mem.stagedWebhooks.delete(sk);
    }
  }

  let latestRecord = record;
  if (pendingEvents.length > 0) {
    pendingEvents.sort((a, b) => a.status_version - b.status_version);
    for (const evt of pendingEvents) {
      const res = await applyInquiryStatusUpdate({
        hitownInquiryId: record.hitown_inquiry_id,
        merchantStatus: evt.merchant_status,
        statusVersion: evt.status_version,
        customerVisibleNote: evt.customer_visible_note,
        deliveryState: "delivered",
        source: "niaga_webhook",
      });
      if (res.outcome === "applied" && res.inquiry) {
        latestRecord = res.inquiry;
      }
    }
  }

  return latestRecord;
}

export async function getAuthorizedInquiry(
  hitownInquiryId: string,
  guestAccessToken: string
): Promise<AuthorizedInquiryResult> {
  if (isLiveMode()) {
    try {
      const adapter = requireLiveDurableAdapter();
      return await adapter.getAuthorizedInquiry(hitownInquiryId, guestAccessToken);
    } catch {
      return { status: "storage_error" };
    }
  }

  // Mock / development mode ONLY
  const mem = getMemoryStore();
  const inMem = mem.inquiries.get(hitownInquiryId);
  if (!inMem) {
    return { status: "not_found" };
  }
  if (!verifyGuestAccessToken(guestAccessToken, inMem.guest_access_token_hash)) {
    return { status: "unauthorized" };
  }
  return { status: "ok", inquiry: inMem.record };
}

export async function applyInquiryStatusUpdate(
  params: ApplyStatusUpdateParams
): Promise<StatusUpdateOutcome> {
  if (isLiveMode()) {
    const adapter = requireLiveDurableAdapter();
    return adapter.applyStatusUpdate(params);
  }

  // Mock / development mode ONLY
  const mem = getMemoryStore();

  if (params.eventId && mem.processedWebhooks.has(params.eventId)) {
    return { outcome: "duplicate_event" };
  }

  let targetKey = params.hitownInquiryId;
  if (!targetKey && params.niagaInquiryId) {
    for (const [k, v] of mem.inquiries.entries()) {
      if (v.record.niaga_inquiry_id === params.niagaInquiryId) {
        targetKey = k;
        break;
      }
    }
  }

  const envelope = targetKey ? mem.inquiries.get(targetKey) : undefined;
  const now = new Date().toISOString();

  if (envelope) {
    if (params.statusVersion < envelope.record.status_version) {
      if (params.eventId) mem.processedWebhooks.add(params.eventId);
      return { outcome: "stale_version", inquiry: envelope.record };
    }

    if (params.statusVersion === envelope.record.status_version) {
      if (
        envelope.record.delivery_state !== "delivered" &&
        (params.deliveryState || "delivered") === "delivered"
      ) {
        const recovered: InquiryRecord = {
          ...envelope.record,
          niaga_inquiry_id: params.niagaInquiryId ?? envelope.record.niaga_inquiry_id,
          delivery_state: "delivered",
          last_error_code: null,
          updated_at: now,
        };
        mem.inquiries.set(recovered.hitown_inquiry_id, {
          ...envelope,
          record: recovered,
        });
        if (params.eventId) mem.processedWebhooks.add(params.eventId);
        return { outcome: "applied", inquiry: recovered };
      }
      if (params.eventId) mem.processedWebhooks.add(params.eventId);
      return { outcome: "stale_version", inquiry: envelope.record };
    }

    if (!isValidStatusTransition(envelope.record.merchant_status, params.merchantStatus)) {
      if (params.eventId) mem.processedWebhooks.add(params.eventId);
      return { outcome: "invalid_transition", inquiry: envelope.record };
    }

    const updated: InquiryRecord = {
      ...envelope.record,
      niaga_inquiry_id: params.niagaInquiryId ?? envelope.record.niaga_inquiry_id,
      merchant_status: params.merchantStatus,
      status_version: params.statusVersion,
      delivery_state: params.deliveryState || "delivered",
      customer_visible_note:
        params.customerVisibleNote !== undefined
          ? params.customerVisibleNote
          : envelope.record.customer_visible_note,
      last_error_code: null,
      updated_at: now,
      status_history: [
        ...envelope.record.status_history,
        {
          status: params.merchantStatus,
          status_version: params.statusVersion,
          source: params.source,
          customer_visible_note: params.customerVisibleNote ?? null,
          recorded_at: now,
        },
      ],
    };

    mem.inquiries.set(updated.hitown_inquiry_id, {
      ...envelope,
      record: updated,
    });
    if (params.eventId) mem.processedWebhooks.add(params.eventId);
    return { outcome: "applied", inquiry: updated };
  }

  const stageKey = params.hitownInquiryId || params.niagaInquiryId;
  if (stageKey) {
    const existingStage = mem.stagedWebhooks.get(stageKey) || [];
    existingStage.push({
      event_id: params.eventId || `staged_${Date.now()}`,
      hitown_inquiry_id: params.hitownInquiryId,
      niaga_inquiry_id: params.niagaInquiryId,
      merchant_status: params.merchantStatus,
      status_version: params.statusVersion,
      customer_visible_note: params.customerVisibleNote ?? null,
      received_at: now,
    });
    mem.stagedWebhooks.set(stageKey, existingStage);
    if (params.eventId) mem.processedWebhooks.add(params.eventId);
  }

  return { outcome: "staged_unknown" };
}
