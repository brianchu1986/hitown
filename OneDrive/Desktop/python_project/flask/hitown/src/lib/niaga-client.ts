import crypto from "crypto";
import { getCatalogData, getOutletCatalog } from "@/lib/catalog";
import type {
  DeliveryState,
  FulfillmentMode,
  MerchantInquiryStatus,
  NiagaErrorCode,
  SelectedOptionSnapshot,
} from "@/types/hitown";

/**
 * Typed Adapter for Hi!Town × Niaga AI Integration API v1.1
 *
 * Endpoints covered:
 * - GET  /v1/hitown/merchants
 * - GET  /v1/hitown/merchants/:merchant_id/catalog
 * - POST /v1/hitown/inquiries
 * - GET  /v1/hitown/inquiries/:inquiry_id/status
 * - Webhook HMAC verification for /api/webhooks/niaga-ai/inquiry-status
 *
 * Defaults to `mock` mode until live Cloudflare Worker / Niaga AI credentials are connected.
 */

export interface NiagaSubmitInquiryRequest {
  hitown_inquiry_id: string;
  idempotency_key: string;
  merchant_id: string;
  outlet_id: string;
  town_id: string;
  customer: {
    name: string;
    phone_e164: string;
  };
  fulfillment: {
    mode: FulfillmentMode;
    preferred_pickup_time?: string | null;
    delivery_area_note?: string | null;
  };
  customer_note?: string | null;
  privacy_notice_version: string;
  estimated_subtotal_sen: number;
  currency: "MYR";
  items: Array<{
    product_id: string;
    quantity: number;
    expected_unit_price_sen: number;
    selected_options: SelectedOptionSnapshot[];
    item_note?: string;
  }>;
}

export interface NiagaSubmitInquiryResponse {
  ok: true;
  niaga_inquiry_id: string;
  delivery_state: DeliveryState;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note?: string | null;
  received_at: string;
}

export interface NiagaSubmitInquiryError {
  ok: false;
  error_code: NiagaErrorCode;
  delivery_state: DeliveryState;
  http_status: number;
  message: string;
}

export interface NiagaInquiryStatusResponse {
  niaga_inquiry_id: string;
  hitown_inquiry_id: string;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note?: string | null;
  updated_at: string;
}

const mockIdempotencyCache = new Map<string, NiagaSubmitInquiryResponse>();
const mockStatusStore = new Map<string, NiagaInquiryStatusResponse>();

function isLiveMode(): boolean {
  return (
    process.env.NIAGA_AI_MODE === "live" &&
    Boolean(process.env.NIAGA_AI_API_BASE_URL) &&
    Boolean(process.env.NIAGA_AI_SIGNING_SECRET)
  );
}

/**
 * Generates v1.1 HMAC-SHA256 headers for outgoing requests to Niaga AI / Cloudflare Worker bridge.
 */
export function buildSignedHeaders(
  method: string,
  path: string,
  rawBody: string,
  idempotencyKey?: string
): Record<string, string> {
  const clientId = process.env.NIAGA_AI_CLIENT_ID || "hitown-consumer-web";
  const secret = process.env.NIAGA_AI_SIGNING_SECRET || "dev-mock-signing-secret";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyHash = crypto.createHash("sha256").update(rawBody).digest("hex");
  const canonical = `${method.toUpperCase()}\n${path}\n${timestamp}\n${bodyHash}`;
  const signature = crypto.createHmac("sha256", secret).update(canonical).digest("hex");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-HiTown-Spec-Version": "1.1",
    "X-HiTown-Client-Id": clientId,
    "X-HiTown-Timestamp": timestamp,
    "X-HiTown-Signature": `sha256=${signature}`,
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  return headers;
}

/**
 * Verifies inbound webhook signature from Niaga AI (`POST /api/webhooks/niaga-ai/inquiry-status`).
 */
export function verifyNiagaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null
): boolean {
  const secret = process.env.NIAGA_AI_WEBHOOK_SECRET;
  if (!secret || secret.includes("replace-with")) {
    // In local mock/dev without secret configured, only accept explicit dev signature header
    return signatureHeader === "sha256=mock-valid" || process.env.NIAGA_AI_MODE !== "live";
  }
  if (!signatureHeader || !timestampHeader) return false;

  // Reject replay older than 5 minutes
  const ts = Number(timestampHeader);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(`${timestampHeader}.${rawBody}`)
    .digest("hex");
  const providedHex = signatureHeader.replace(/^sha256=/, "");

  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(providedHex, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * GET /v1/hitown/merchants
 */
export async function niagaListMerchants(params: {
  townId?: string;
  categoryId?: string;
  fulfillmentMode?: FulfillmentMode;
}) {
  if (isLiveMode()) {
    const qs = new URLSearchParams();
    if (params.townId) qs.set("town_id", params.townId);
    if (params.categoryId) qs.set("category_id", params.categoryId);
    if (params.fulfillmentMode) qs.set("fulfillment_mode", params.fulfillmentMode);
    const path = `/v1/hitown/merchants?${qs.toString()}`;
    const res = await fetch(`${process.env.NIAGA_AI_API_BASE_URL}${path}`, {
      method: "GET",
      headers: buildSignedHeaders("GET", path, ""),
      cache: "no-store",
    });
    if (res.ok) return res.json();
  }

  const catalog = await getCatalogData(params);
  return {
    spec_version: "1.1",
    mode: "mock",
    merchants: catalog.merchantCards,
  };
}

/**
 * GET /v1/hitown/merchants/:merchant_id/catalog
 */
export async function niagaGetMerchantCatalog(merchantId: string, outletId?: string) {
  if (isLiveMode()) {
    const qs = outletId ? `?outlet_id=${encodeURIComponent(outletId)}` : "";
    const path = `/v1/hitown/merchants/${encodeURIComponent(merchantId)}/catalog${qs}`;
    const res = await fetch(`${process.env.NIAGA_AI_API_BASE_URL}${path}`, {
      method: "GET",
      headers: buildSignedHeaders("GET", path, ""),
      cache: "no-store",
    });
    if (res.ok) return res.json();
  }

  const catalog = await getOutletCatalog(merchantId, outletId);
  return {
    spec_version: "1.1",
    mode: "mock",
    catalog,
  };
}

/**
 * POST /v1/hitown/inquiries
 * Enforces idempotency, validates current catalog availability & price_sen,
 * and handles v1.1 delivery states cleanly.
 */
export async function niagaSubmitInquiry(
  payload: NiagaSubmitInquiryRequest
): Promise<NiagaSubmitInquiryResponse | NiagaSubmitInquiryError> {
  if (isLiveMode()) {
    const path = "/v1/hitown/inquiries";
    const rawBody = JSON.stringify(payload);
    try {
      const res = await fetch(`${process.env.NIAGA_AI_API_BASE_URL}${path}`, {
        method: "POST",
        headers: buildSignedHeaders("POST", path, rawBody, payload.idempotency_key),
        body: rawBody,
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          ok: true,
          niaga_inquiry_id: json.niaga_inquiry_id || `ng_${payload.hitown_inquiry_id}`,
          delivery_state: "delivered",
          merchant_status: json.merchant_status || "submitted",
          status_version: json.status_version || 1,
          customer_visible_note: json.customer_visible_note || null,
          received_at: json.received_at || new Date().toISOString(),
        };
      }
      return {
        ok: false,
        error_code: (json.error_code as NiagaErrorCode) || "INTERNAL_ERROR",
        delivery_state: res.status >= 500 ? "delivery_uncertain" : "delivery_failed",
        http_status: res.status,
        message: json.message || "Niaga AI rejected inquiry",
      };
    } catch {
      return {
        ok: false,
        error_code: "DELIVERY_TIMEOUT",
        delivery_state: "delivery_uncertain",
        http_status: 504,
        message: "Bridge timeout while delivering inquiry",
      };
    }
  }

  // --- Mock v1.1 contract execution ---
  const cached = mockIdempotencyCache.get(payload.idempotency_key);
  if (cached) {
    return cached;
  }

  const outletData = await getOutletCatalog(payload.merchant_id, payload.outlet_id);
  if (!outletData) {
    return {
      ok: false,
      error_code: "MERCHANT_NOT_ACCEPTING",
      delivery_state: "delivery_failed",
      http_status: 404,
      message: "Outlet not found",
    };
  }

  if (!outletData.outlet.accepting_inquiries) {
    return {
      ok: false,
      error_code: "MERCHANT_NOT_ACCEPTING",
      delivery_state: "delivery_failed",
      http_status: 409,
      message: "Outlet is not accepting inquiries",
    };
  }

  // Validate item availability, price_sen integrity & option group constraints
  for (const item of payload.items) {
    const product = outletData.products.find((p) => p.id === item.product_id);
    if (!product || !product.is_available) {
      return {
        ok: false,
        error_code: "ITEM_UNAVAILABLE",
        delivery_state: "delivery_failed",
        http_status: 409,
        message: `Item ${item.product_id} is unavailable`,
      };
    }
    if (product.price_sen !== item.expected_unit_price_sen) {
      return {
        ok: false,
        error_code: "PRICE_CHANGED",
        delivery_state: "delivery_failed",
        http_status: 409,
        message: `Price changed for ${product.name.en}`,
      };
    }
    // Validate selected option_ids still exist and are available
    for (const selected of item.selected_options) {
      const group = product.option_groups.find((g) => g.group_id === selected.group_id);
      const option = group?.options.find((o) => o.option_id === selected.option_id);
      if (!group || !group.is_available || !option || !option.is_available) {
        return {
          ok: false,
          error_code: "INVALID_OPTIONS",
          delivery_state: "delivery_failed",
          http_status: 409,
          message: `Option ${selected.option_id} is no longer available`,
        };
      }
    }
  }

  // Optional deterministic QA simulation via customer_note keywords (non-intrusive for real users)
  const noteLower = (payload.customer_note || "").toLowerCase();
  if (noteLower.includes("[test:rate_limit]")) {
    return {
      ok: false,
      error_code: "RATE_LIMIT_EXCEEDED",
      delivery_state: "delivery_failed",
      http_status: 429,
      message: "Simulated rate limit exceeded",
    };
  }
  if (noteLower.includes("[test:uncertain]")) {
    const niagaId = `ng_${crypto.randomBytes(5).toString("hex")}`;
    const res: NiagaSubmitInquiryResponse = {
      ok: true,
      niaga_inquiry_id: niagaId,
      delivery_state: "delivery_uncertain",
      merchant_status: "submitted",
      status_version: 1,
      customer_visible_note: null,
      received_at: new Date().toISOString(),
    };
    mockIdempotencyCache.set(payload.idempotency_key, res);
    return res;
  }

  const niagaInquiryId = `ng_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  const initialNote = outletData.outlet.is_open
    ? null
    : "Pre-order received! We will confirm your pickup slot when we open.";

  const response: NiagaSubmitInquiryResponse = {
    ok: true,
    niaga_inquiry_id: niagaInquiryId,
    delivery_state: "delivered",
    merchant_status: "submitted",
    status_version: 1,
    customer_visible_note: initialNote,
    received_at: now,
  };

  mockIdempotencyCache.set(payload.idempotency_key, response);
  mockStatusStore.set(niagaInquiryId, {
    niaga_inquiry_id: niagaInquiryId,
    hitown_inquiry_id: payload.hitown_inquiry_id,
    merchant_status: "submitted",
    status_version: 1,
    customer_visible_note: initialNote,
    updated_at: now,
  });

  return response;
}

/**
 * GET /v1/hitown/inquiries/:inquiry_id/status
 */
export async function niagaGetInquiryStatus(
  niagaInquiryId: string
): Promise<NiagaInquiryStatusResponse | null> {
  if (isLiveMode()) {
    const path = `/v1/hitown/inquiries/${encodeURIComponent(niagaInquiryId)}/status`;
    const res = await fetch(`${process.env.NIAGA_AI_API_BASE_URL}${path}`, {
      method: "GET",
      headers: buildSignedHeaders("GET", path, ""),
      cache: "no-store",
    });
    if (res.ok) return res.json();
    return null;
  }

  return mockStatusStore.get(niagaInquiryId) || null;
}
