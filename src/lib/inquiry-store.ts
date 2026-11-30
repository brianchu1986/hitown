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

// Valid v1.1 inquiry state transition graph
const ALLOWED_TRANSITIONS: Record<MerchantInquiryStatus, ReadonlySet<MerchantInquiryStatus>> = {
  submitted: new Set(["contacted", "confirmed", "cancelled", "expired"]),
  contacted: new Set(["confirmed", "cancelled", "expired"]),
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
 * Thrown in live mode whenever durable Supabase persistence is unavailable or fails.
 * Live mode NEVER silently falls back to in-memory storage.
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

function getGuestTokenSealKey(): Buffer | null {
  const secret = (
    process.env.HITOWN_GUEST_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!secret || secret.includes("your-supabase")) return null;
  return crypto.createHash("sha256").update(`hitown:guest-token-seal:v1:${secret}`).digest();
}

export function sealGuestAccessToken(token: string): string | null {
  const key = getGuestTokenSealKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function unsealGuestAccessToken(
  sealed: string | null | undefined,
  expectedHash?: string
): string | null {
  if (!sealed) return null;
  const key = getGuestTokenSealKey();
  if (!key) return null;
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    if (expectedHash && !verifyGuestAccessToken(plain, expectedHash)) {
      return null;
    }
    return plain;
  } catch {
    return null;
  }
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
// Pluggable Durable Persistence Adapter (Supabase in live mode; injectable in tests)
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

function isRpcMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    (typeof error.message === "string" && error.message.includes("Could not find the function"))
  );
}

function isNotFoundRowError(error: { code?: string } | null | undefined): boolean {
  return Boolean(error && error.code === "PGRST116");
}

function isUniqueViolationError(error: { code?: string } | null | undefined): boolean {
  return Boolean(error && error.code === "23505");
}

function mapSupabaseInquiryRow(row: Record<string, unknown>): InquiryRecord {
  const merchantRel = row.merchants as { merchant_name?: string } | null | undefined;
  const outletRel = row.outlets as
    | { outlet_name?: string; contact_channels?: ContactChannels }
    | null
    | undefined;
  const snapshotChannels = row.contact_channels_snapshot as ContactChannels | null | undefined;
  const hasSnapshotChannels =
    snapshotChannels &&
    Boolean(snapshotChannels.whatsapp_e164 || snapshotChannels.phone_e164);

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
    throw new DurablePersistenceError("Unable to persist merchant cache before inquiry reservation.");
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

function createSupabaseDurableAdapter(supabase: SupabaseClient): DurableInquiryPersistenceAdapter {
  return {
    async reserveInquiry(params) {
      const { record, guestAccessToken, requestBodyHash, submissionPayload, merchant, outlet } =
        params;
      const tokenHash = hashGuestAccessToken(guestAccessToken);
      const tokenSealed = sealGuestAccessToken(guestAccessToken);

      await ensureMerchantOutletExistsInSupabase(supabase, merchant, outlet);

      // 1. Primary path: single-transaction Postgres RPC (`202611300001_durable_inquiry_rpcs.sql`)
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
      });

      if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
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
              submission_payload: submissionPayload,
            },
            guest_access_token: guestAccessToken,
          };
        }
      }

      if (rpcRes.error && !isRpcMissingError(rpcRes.error)) {
        throw new DurablePersistenceError("Failed to atomically reserve inquiry in database.");
      }

      // 2. Schema-compatible fallback ONLY when RPC migration (`202611300001`) has not yet been applied
      //    Uses strict error checking + compensating cascade rollback so partial writes cannot survive.
      const existingByKey = await fetchFullSupabaseInquiryRow(supabase, {
        idempotencyKey: record.idempotency_key,
      });
      if (existingByKey.error) {
        throw new DurablePersistenceError("Unable to verify inquiry idempotency in database.");
      }
      if (existingByKey.row) {
        const existingHash = String(existingByKey.row.request_body_hash || "");
        const existingInquiryId = String(existingByKey.row.hitown_inquiry_id || "");
        if (
          existingHash &&
          existingHash === requestBodyHash &&
          existingInquiryId === record.hitown_inquiry_id
        ) {
          return {
            outcome: "idempotent_replay",
            inquiry: mapSupabaseInquiryRow(existingByKey.row),
            guest_access_token: null,
          };
        }
        return { outcome: "idempotency_conflict" };
      }

      const existingById = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: record.hitown_inquiry_id,
      });
      if (existingById.error) {
        throw new DurablePersistenceError("Unable to verify inquiry reference in database.");
      }
      if (existingById.row) {
        return { outcome: "idempotency_conflict" };
      }

      const { data: inserted, error: insertErr } = await supabase
        .from("inquiries")
        .insert({
          hitown_inquiry_id: record.hitown_inquiry_id,
          niaga_inquiry_id: record.niaga_inquiry_id || null,
          idempotency_key: record.idempotency_key,
          catalog_version: record.catalog_version,
          issued_at: record.issued_at,
          language: record.language,
          request_body_hash: requestBodyHash,
          merchant_id: record.merchant_id,
          outlet_id: record.outlet_id,
          town_id: record.town_id,
          customer_name: record.customer_name,
          customer_phone_e164: record.customer_phone_e164,
          fulfillment_mode: record.fulfillment_mode,
          preferred_pickup_time: record.preferred_pickup_time || null,
          delivery_area_note: record.delivery_area_note || null,
          customer_note: record.customer_note || null,
          estimated_subtotal_sen: record.estimated_subtotal_sen,
          currency: record.currency,
          privacy_notice_version: record.privacy_notice_version,
          privacy_consented_at: record.privacy_consented_at,
          marketing_opt_in: record.marketing_opt_in,
          guest_access_token_hash: tokenHash,
          delivery_state: record.delivery_state,
          merchant_status: record.merchant_status,
          status_version: record.status_version,
          customer_visible_note: record.customer_visible_note || null,
          last_error_code: record.last_error_code || null,
        })
        .select("id")
        .single();

      if (insertErr) {
        if (isUniqueViolationError(insertErr)) {
          const raced = await fetchFullSupabaseInquiryRow(supabase, {
            idempotencyKey: record.idempotency_key,
          });
          if (!raced.error && raced.row) {
            const racedHash = String(raced.row.request_body_hash || "");
            const racedId = String(raced.row.hitown_inquiry_id || "");
            if (racedHash && racedHash === requestBodyHash && racedId === record.hitown_inquiry_id) {
              return {
                outcome: "idempotent_replay",
                inquiry: mapSupabaseInquiryRow(raced.row),
                guest_access_token: null,
              };
            }
          }
          return { outcome: "idempotency_conflict" };
        }
        throw new DurablePersistenceError("Failed to persist new inquiry header.");
      }

      if (!inserted?.id) {
        throw new DurablePersistenceError("Database did not return persisted inquiry identifier.");
      }

      const [itemsRes, historyRes, jobRes] = await Promise.all([
        supabase.from("inquiry_items").insert(
          record.items.map((item) => ({
            inquiry_id: inserted.id,
            product_id: item.product_id,
            product_name_snapshot: item.product_name_snapshot,
            unit_price_sen: item.unit_price_sen,
            quantity: item.quantity,
            selected_options: item.selected_options,
            line_subtotal_sen: item.line_subtotal_sen,
            item_note: item.item_note || null,
          }))
        ),
        supabase.from("inquiry_status_history").insert(
          record.status_history.map((entry) => ({
            inquiry_id: inserted.id,
            status: entry.status,
            status_version: entry.status_version,
            source: entry.source,
            customer_visible_note: entry.customer_visible_note || null,
            recorded_at: entry.recorded_at,
          }))
        ),
        supabase.from("inquiry_delivery_jobs").insert({
          inquiry_id: inserted.id,
          idempotency_key: record.idempotency_key,
          attempt_count: 1,
          state:
            record.delivery_state === "delivered"
              ? "delivered"
              : record.delivery_state === "delivery_uncertain"
              ? "uncertain"
              : record.delivery_state === "delivery_failed"
              ? "failed"
              : "in_flight",
          last_error_code: record.last_error_code || null,
        }),
      ]);

      if (itemsRes.error || historyRes.error || jobRes.error) {
        // Compensating cascade delete prevents partial writes from surviving
        await supabase.from("inquiries").delete().eq("id", inserted.id);
        throw new DurablePersistenceError(
          "Failed to persist inquiry line items or audit rows; reservation rolled back."
        );
      }

      return {
        outcome: "created",
        inquiry: {
          ...record,
          request_body_hash: requestBodyHash,
          submission_payload: submissionPayload,
        },
        guest_access_token: guestAccessToken,
      };
    },

    async finalizeInquiryDelivery(params) {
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

      if (!rpcRes.error && rpcRes.data) {
        const loaded = await fetchFullSupabaseInquiryRow(supabase, {
          hitownInquiryId: params.hitownInquiryId,
        });
        if (loaded.error || !loaded.row) {
          throw new DurablePersistenceError("Unable to reload finalized inquiry from database.");
        }
        return mapSupabaseInquiryRow(loaded.row);
      }

      if (rpcRes.error && !isRpcMissingError(rpcRes.error)) {
        throw new DurablePersistenceError("Failed to finalize inquiry delivery state in database.");
      }

      // Strict table fallback when RPC migration is pending
      const loaded = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: params.hitownInquiryId,
      });
      if (loaded.error || !loaded.row) {
        throw new DurablePersistenceError("Unable to locate reserved inquiry for finalization.");
      }

      const rowId = String(loaded.row.id);
      const currentVersion = Number(loaded.row.status_version);
      const currentDelivery = String(loaded.row.delivery_state);
      const nowIso = new Date().toISOString();

      const shouldAdvanceStatus =
        params.statusVersion !== undefined &&
        params.statusVersion > currentVersion &&
        params.merchantStatus !== undefined;

      const updateFields: Record<string, unknown> = {
        delivery_state: currentDelivery === "delivered" ? "delivered" : params.deliveryState,
        last_error_code: params.deliveryState === "delivered" ? null : params.lastErrorCode ?? null,
      };
      if (params.niagaInquiryId) {
        updateFields.niaga_inquiry_id = params.niagaInquiryId;
      }
      if (params.estimatedSubtotalSen !== undefined) {
        updateFields.estimated_subtotal_sen = params.estimatedSubtotalSen;
      }
      if (shouldAdvanceStatus) {
        updateFields.merchant_status = params.merchantStatus;
        updateFields.status_version = params.statusVersion;
      }
      if (
        params.customerVisibleNote !== undefined &&
        (params.statusVersion === undefined || params.statusVersion >= currentVersion)
      ) {
        updateFields.customer_visible_note = params.customerVisibleNote;
      }

      const updRes = await supabase.from("inquiries").update(updateFields).eq("id", rowId);
      if (updRes.error) {
        throw new DurablePersistenceError("Failed to update inquiry delivery state in database.");
      }

      if (shouldAdvanceStatus && params.merchantStatus && params.statusVersion) {
        const histRes = await supabase.from("inquiry_status_history").insert({
          inquiry_id: rowId,
          status: params.merchantStatus,
          status_version: params.statusVersion,
          source: params.source || "niaga_sync",
          customer_visible_note: params.customerVisibleNote ?? null,
          recorded_at: nowIso,
        });
        if (histRes.error && !isUniqueViolationError(histRes.error)) {
          throw new DurablePersistenceError("Failed to append inquiry status history.");
        }
      }

      const jobState =
        currentDelivery === "delivered" || params.deliveryState === "delivered"
          ? "delivered"
          : params.deliveryState === "delivery_uncertain"
          ? "uncertain"
          : params.deliveryState === "delivery_failed"
          ? "failed"
          : "in_flight";

      const jobRes = await supabase
        .from("inquiry_delivery_jobs")
        .update({
          state: jobState,
          last_http_status: params.lastHttpStatus ?? null,
          last_error_code: jobState === "delivered" ? null : params.lastErrorCode ?? null,
        })
        .eq("inquiry_id", rowId);
      if (jobRes.error) {
        throw new DurablePersistenceError("Failed to update inquiry delivery job state.");
      }

      const refreshed = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: params.hitownInquiryId,
      });
      if (refreshed.error || !refreshed.row) {
        throw new DurablePersistenceError("Failed to reload finalized inquiry.");
      }
      return mapSupabaseInquiryRow(refreshed.row);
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

      if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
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
      }

      if (rpcRes.error && !isRpcMissingError(rpcRes.error)) {
        throw new DurablePersistenceError("Failed to apply inquiry status update in database.");
      }

      // Strict table fallback when RPC migration is pending
      const nowIso = new Date().toISOString();
      if (params.eventId) {
        const evtRes = await supabase.from("webhook_events").insert({
          event_id: params.eventId,
          event_type: "inquiry.status_updated",
          signature_valid: Boolean(params.signatureValid),
          payload: params.rawPayload || {},
          processing_status: "received",
          received_at: nowIso,
        });
        if (evtRes.error) {
          if (isUniqueViolationError(evtRes.error)) {
            return { outcome: "duplicate_event" };
          }
          throw new DurablePersistenceError("Failed to record webhook event deduplication row.");
        }
      }

      const loaded = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: params.hitownInquiryId,
        niagaInquiryId: params.hitownInquiryId ? undefined : params.niagaInquiryId,
      });
      if (loaded.error) {
        throw new DurablePersistenceError("Failed to read inquiry for status reconciliation.");
      }
      if (!loaded.row) {
        return { outcome: "staged_unknown" };
      }

      const rowId = String(loaded.row.id);
      const currentVersion = Number(loaded.row.status_version);
      const currentStatus = loaded.row.merchant_status as MerchantInquiryStatus;
      const currentDelivery = String(loaded.row.delivery_state);

      if (params.statusVersion < currentVersion) {
        return { outcome: "stale_version", inquiry: mapSupabaseInquiryRow(loaded.row) };
      }

      if (params.statusVersion === currentVersion) {
        if (currentDelivery !== "delivered" && (params.deliveryState || "delivered") === "delivered") {
          const recRes = await supabase
            .from("inquiries")
            .update({
              niaga_inquiry_id: params.niagaInquiryId || loaded.row.niaga_inquiry_id || null,
              delivery_state: "delivered",
              last_error_code: null,
            })
            .eq("id", rowId);
          if (recRes.error) {
            throw new DurablePersistenceError("Failed to persist recovered delivery state.");
          }
          await supabase
            .from("inquiry_delivery_jobs")
            .update({ state: "delivered", last_error_code: null })
            .eq("inquiry_id", rowId);
          const refreshed = await fetchFullSupabaseInquiryRow(supabase, {
            hitownInquiryId: String(loaded.row.hitown_inquiry_id),
          });
          return {
            outcome: "applied",
            inquiry: refreshed.row ? mapSupabaseInquiryRow(refreshed.row) : undefined,
          };
        }
        return { outcome: "stale_version", inquiry: mapSupabaseInquiryRow(loaded.row) };
      }

      if (!isValidStatusTransition(currentStatus, params.merchantStatus)) {
        return { outcome: "invalid_transition", inquiry: mapSupabaseInquiryRow(loaded.row) };
      }

      // Guard against concurrent regression with `.lt("status_version", params.statusVersion)`
      const updRes = await supabase
        .from("inquiries")
        .update({
          niaga_inquiry_id: params.niagaInquiryId || loaded.row.niaga_inquiry_id || null,
          merchant_status: params.merchantStatus,
          status_version: params.statusVersion,
          delivery_state: params.deliveryState || "delivered",
          customer_visible_note:
            params.customerVisibleNote !== undefined
              ? params.customerVisibleNote
              : (loaded.row.customer_visible_note as string | null),
          last_error_code: null,
        })
        .eq("id", rowId)
        .lt("status_version", params.statusVersion)
        .select("id");

      if (updRes.error) {
        throw new DurablePersistenceError("Failed to update inquiry status version in database.");
      }
      if (!updRes.data || updRes.data.length === 0) {
        return { outcome: "stale_version" };
      }

      const histRes = await supabase.from("inquiry_status_history").insert({
        inquiry_id: rowId,
        status: params.merchantStatus,
        status_version: params.statusVersion,
        source: params.source,
        customer_visible_note: params.customerVisibleNote ?? null,
        recorded_at: nowIso,
      });
      if (histRes.error && !isUniqueViolationError(histRes.error)) {
        throw new DurablePersistenceError("Failed to persist inquiry status history row.");
      }

      if (params.eventId) {
        await supabase
          .from("webhook_events")
          .update({ processing_status: "processed", processed_at: nowIso })
          .eq("event_id", params.eventId);
      }

      const refreshed = await fetchFullSupabaseInquiryRow(supabase, {
        hitownInquiryId: String(loaded.row.hitown_inquiry_id),
      });
      return {
        outcome: "applied",
        inquiry: refreshed.row ? mapSupabaseInquiryRow(refreshed.row) : undefined,
      };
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
    params.merchantStatus !== undefined;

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
    const reserved = await reserveInquiryBeforeSubmission({
      record,
      guestAccessToken,
      requestBodyHash:
        requestBodyHash ||
        computeCanonicalInquiryHash({
          hitown_inquiry_id: record.hitown_inquiry_id,
          idempotency_key: record.idempotency_key,
        }),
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
