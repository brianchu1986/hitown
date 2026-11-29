import crypto from "crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import type {
  DeliveryState,
  InquiryRecord,
  InquiryStatusHistoryEntry,
  MerchantInquiryStatus,
  OpenApiLanguage,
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
 * Strips all consumer PII (customer_name, customer_phone_e164, customer_note, delivery_area_note)
 * and private merchant fields before returning inquiry status publicly.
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

export function generateGuestAccessToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashGuestAccessToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function verifyGuestAccessToken(token: string, expectedHash: string): boolean {
  const actualHash = hashGuestAccessToken(token);
  const a = Buffer.from(actualHash, "utf8");
  const b = Buffer.from(expectedHash, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getExistingByIdempotencyKey(idempotencyKey: string): IdempotencyEntry | null {
  return getMemoryStore().idempotencyMap.get(idempotencyKey) || null;
}

export async function saveNewInquiry(
  record: InquiryRecord,
  guestAccessToken: string,
  requestBodyHash = ""
): Promise<InquiryRecord> {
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

  const supabase = createSupabaseServiceClient();
  if (supabase) {
    try {
      const { data: inserted, error } = await supabase
        .from("inquiries")
        .insert({
          hitown_inquiry_id: record.hitown_inquiry_id,
          niaga_inquiry_id: record.niaga_inquiry_id || null,
          idempotency_key: record.idempotency_key,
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

      if (!error && inserted) {
        await Promise.all([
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
            state: record.delivery_state === "delivered" ? "delivered" : "uncertain",
            last_http_status: 201,
          }),
        ]);
      }
    } catch {
      // Keep in-memory copy functional if Supabase tables haven't been migrated yet
    }
  }

  // Reconcile any webhook events staged before inquiry persistence completed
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
): Promise<
  { status: "ok"; inquiry: InquiryRecord } | { status: "not_found" } | { status: "unauthorized" }
> {
  const mem = getMemoryStore();
  const inMem = mem.inquiries.get(hitownInquiryId);

  if (inMem) {
    if (!verifyGuestAccessToken(guestAccessToken, inMem.guest_access_token_hash)) {
      return { status: "unauthorized" };
    }
    return { status: "ok", inquiry: inMem.record };
  }

  const supabase = createSupabaseServiceClient();
  if (!supabase) return { status: "not_found" };

  try {
    const { data: row, error } = await supabase
      .from("inquiries")
      .select(
        `
        *,
        merchants(merchant_name),
        outlets(outlet_name, contact_channels),
        inquiry_items(*),
        inquiry_status_history(*)
      `
      )
      .eq("hitown_inquiry_id", hitownInquiryId)
      .single();

    if (error || !row) return { status: "not_found" };

    if (!verifyGuestAccessToken(guestAccessToken, row.guest_access_token_hash)) {
      return { status: "unauthorized" };
    }

    const record: InquiryRecord = {
      hitown_inquiry_id: row.hitown_inquiry_id,
      niaga_inquiry_id: row.niaga_inquiry_id,
      idempotency_key: row.idempotency_key,
      catalog_version: row.catalog_version || "cat_unknown",
      issued_at: row.issued_at || row.created_at,
      language: (row.language as OpenApiLanguage) || "en",
      merchant_id: row.merchant_id,
      merchant_name: row.merchants?.merchant_name || row.merchant_id,
      outlet_id: row.outlet_id,
      outlet_name: row.outlets?.outlet_name || row.outlet_id,
      town_id: row.town_id,
      contact_channels: row.outlets?.contact_channels || {},
      customer_name: row.customer_name,
      customer_phone_e164: row.customer_phone_e164,
      fulfillment_mode: row.fulfillment_mode,
      preferred_pickup_time: row.preferred_pickup_time,
      delivery_area_note: row.delivery_area_note,
      customer_note: row.customer_note,
      estimated_subtotal_sen: row.estimated_subtotal_sen,
      currency: "MYR",
      pricing_status: "estimated",
      payment_handled_by: "merchant",
      delivery_fee_sen: null,
      privacy_notice_version: row.privacy_notice_version,
      privacy_consented_at: row.privacy_consented_at,
      marketing_opt_in: row.marketing_opt_in,
      delivery_state: row.delivery_state,
      merchant_status: row.merchant_status,
      status_version: row.status_version,
      customer_visible_note: row.customer_visible_note,
      last_error_code: row.last_error_code,
      items: (row.inquiry_items || []).map((i: Record<string, unknown>) => ({
        product_id: String(i.product_id),
        product_name_snapshot: String(i.product_name_snapshot),
        unit_price_sen: Number(i.unit_price_sen),
        quantity: Number(i.quantity),
        selected_options: (i.selected_options ||
          []) as InquiryRecord["items"][number]["selected_options"],
        line_subtotal_sen: Number(i.line_subtotal_sen),
        item_note: i.item_note ? String(i.item_note) : undefined,
      })),
      status_history: (row.inquiry_status_history || [])
        .map((h: Record<string, unknown>) => ({
          status: h.status as MerchantInquiryStatus,
          status_version: Number(h.status_version),
          source: h.source as InquiryStatusHistoryEntry["source"],
          customer_visible_note: h.customer_visible_note
            ? String(h.customer_visible_note)
            : null,
          recorded_at: String(h.recorded_at),
        }))
        .sort(
          (a: InquiryStatusHistoryEntry, b: InquiryStatusHistoryEntry) =>
            a.status_version - b.status_version
        ),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    return { status: "ok", inquiry: record };
  } catch {
    return { status: "not_found" };
  }
}

export type StatusUpdateOutcome =
  | { outcome: "applied"; inquiry?: InquiryRecord }
  | { outcome: "duplicate_event" }
  | { outcome: "stale_version"; inquiry?: InquiryRecord }
  | { outcome: "invalid_transition"; inquiry?: InquiryRecord }
  | { outcome: "staged_unknown" };

export async function applyInquiryStatusUpdate(params: {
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
}): Promise<StatusUpdateOutcome> {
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
    if (params.statusVersion <= envelope.record.status_version) {
      if (params.eventId) mem.processedWebhooks.add(params.eventId);
      return { outcome: "stale_version", inquiry: envelope.record };
    }

    if (!isValidStatusTransition(envelope.record.merchant_status, params.merchantStatus)) {
      if (params.eventId) mem.processedWebhooks.add(params.eventId);
      return { outcome: "invalid_transition", inquiry: envelope.record };
    }

    const updated: InquiryRecord = {
      ...envelope.record,
      merchant_status: params.merchantStatus,
      status_version: params.statusVersion,
      delivery_state: params.deliveryState || "delivered",
      customer_visible_note:
        params.customerVisibleNote !== undefined
          ? params.customerVisibleNote
          : envelope.record.customer_visible_note,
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

    const supabase = createSupabaseServiceClient();
    if (supabase) {
      try {
        const { data: row } = await supabase
          .from("inquiries")
          .select("id, status_version")
          .eq("hitown_inquiry_id", updated.hitown_inquiry_id)
          .single();

        if (row && params.statusVersion > row.status_version) {
          await supabase
            .from("inquiries")
            .update({
              merchant_status: params.merchantStatus,
              status_version: params.statusVersion,
              delivery_state: params.deliveryState || "delivered",
              customer_visible_note: params.customerVisibleNote ?? null,
            })
            .eq("id", row.id);

          await supabase.from("inquiry_status_history").insert({
            inquiry_id: row.id,
            status: params.merchantStatus,
            status_version: params.statusVersion,
            source: params.source,
            customer_visible_note: params.customerVisibleNote ?? null,
            recorded_at: now,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    return { outcome: "applied", inquiry: updated };
  }

  const supabase = createSupabaseServiceClient();
  if (supabase && (params.hitownInquiryId || params.niagaInquiryId)) {
    try {
      const query = supabase
        .from("inquiries")
        .select("id, hitown_inquiry_id, merchant_status, status_version");
      const { data: row } = params.hitownInquiryId
        ? await query.eq("hitown_inquiry_id", params.hitownInquiryId).single()
        : await query.eq("niaga_inquiry_id", params.niagaInquiryId!).single();

      if (row) {
        if (params.statusVersion <= row.status_version) {
          if (params.eventId) mem.processedWebhooks.add(params.eventId);
          return { outcome: "stale_version" };
        }
        if (
          !isValidStatusTransition(
            row.merchant_status as MerchantInquiryStatus,
            params.merchantStatus
          )
        ) {
          if (params.eventId) mem.processedWebhooks.add(params.eventId);
          return { outcome: "invalid_transition" };
        }
        await supabase
          .from("inquiries")
          .update({
            merchant_status: params.merchantStatus,
            status_version: params.statusVersion,
            delivery_state: params.deliveryState || "delivered",
            customer_visible_note: params.customerVisibleNote ?? null,
          })
          .eq("id", row.id);

        await supabase.from("inquiry_status_history").insert({
          inquiry_id: row.id,
          status: params.merchantStatus,
          status_version: params.statusVersion,
          source: params.source,
          customer_visible_note: params.customerVisibleNote ?? null,
          recorded_at: now,
        });

        if (params.eventId) mem.processedWebhooks.add(params.eventId);
        return { outcome: "applied" };
      }
    } catch {
      // Fall through to staging
    }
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
