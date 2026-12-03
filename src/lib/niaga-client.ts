import crypto from "crypto";
import { normalizeTownId } from "@/lib/pricing";
import type {
  DeliveryState,
  FulfillmentMode,
  MerchantInquiryStatus,
  NiagaErrorCode,
  OpenApiLanguage,
  V11ErrorDetail,
} from "@/types/hitown";

/**
 * Server-Only Client for Hi!Town × Niaga AI Integration API v1.1
 * Communicates with the deployed Cloudflare Worker (`hitown-edge-gateway`)
 * using `Authorization: Bearer <HITOWN_GATEWAY_AUTH_TOKEN>`.
 *
 * The Cloudflare Worker signs all upstream requests to Niaga AI with canonical HMAC-SHA256.
 * Never import this module from client components or expose HITOWN_GATEWAY_AUTH_TOKEN to browsers.
 */

export const INQUIRY_RETRY_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const DEFAULT_GATEWAY_BASE_URL = "https://hitown-edge-gateway.brianchu1986.workers.dev";
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("niaga-client must only be executed on the server.");
  }
}

export function isLiveMode(): boolean {
  return process.env.NIAGA_AI_MODE === "live";
}

export function getGatewayConfig(): { baseUrl: string; authToken: string } {
  assertServerOnly();
  const baseUrl = (process.env.NIAGA_AI_API_BASE_URL || DEFAULT_GATEWAY_BASE_URL).replace(
    /\/+$/,
    ""
  );
  const authToken = (process.env.HITOWN_GATEWAY_AUTH_TOKEN || "").trim();
  return { baseUrl, authToken };
}

// ============================================================================
// Deployed Niaga AI OpenAPI 3.1.0 Schemas (commit cb1d6d8f92a99f5932cb3fa0ed4ac0acc87af402)
// ============================================================================

export interface NiagaAddress {
  display_address: string;
  latitude: number | null;
  longitude: number | null;
}

export interface NiagaContactChannels {
  whatsapp: string | null; // ^[1-9][0-9]{7,14}$ (no '+')
  phone: string | null; // ^\+[1-9][0-9]{7,14}$
}

export interface NiagaOperatingHour {
  day: "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
  opens_at: string; // HH:MM:SS
  closes_at: string; // HH:MM:SS
}

export interface NiagaDeliveryInfo {
  fee_type: "merchant_quote";
  fee_note: string | null;
}

export interface NiagaOutletLocation {
  public_address: string | null;
  coordinates: { latitude: number; longitude: number } | null;
  verification_status: "unverified" | "merchant_declared" | "independently_verified";
  source: "merchant_declared" | "independently_verified" | null;
  last_verified_at: string | null;
}

export interface NiagaAccessibilityAssertion {
  status: "yes" | "no" | "unknown";
  source: "merchant_declared" | "independently_verified" | null;
  last_verified_at: string | null;
}

export interface NiagaOutletAccessibility {
  wheelchair_accessible_entrance?: NiagaAccessibilityAssertion;
  wheelchair_accessible_seating?: NiagaAccessibilityAssertion;
  accessible_toilet?: NiagaAccessibilityAssertion;
  step_free_access?: NiagaAccessibilityAssertion;
  oku_parking?: NiagaAccessibilityAssertion;
  family_friendly_facilities?: NiagaAccessibilityAssertion;
  baby_changing_facilities?: NiagaAccessibilityAssertion;
}

export interface NiagaNearbyFacility {
  type:
    | "onsite_surau"
    | "nearby_surau"
    | "public_parking"
    | "accessible_parking"
    | "nearby_public_toilets";
  name: string;
  coordinates: { latitude: number; longitude: number } | null;
  source: "merchant_declared" | "independently_verified" | null;
  last_verified_at: string | null;
}

export interface NiagaMerchantOutlet {
  merchant_id: string;
  outlet_id: string;
  merchant_name: string;
  outlet_name: string;
  town_id: string;
  category: string;
  marketplace_category_id?: string | null;
  description: string | null;
  logo_url: string | null;
  cover_image_url: string | null;
  address: NiagaAddress;
  location?: NiagaOutletLocation | null;
  accessibility?: NiagaOutletAccessibility | null;
  nearby_facilities?: NiagaNearbyFacility[] | null;
  is_open: boolean;
  accepting_inquiries: boolean;
  next_open_at: string | null;
  operating_hours: NiagaOperatingHour[];
  fulfillment_modes: FulfillmentMode[];
  delivery: NiagaDeliveryInfo | null;
  contact_channels: NiagaContactChannels;
  catalog_version: string;
  updated_at: string;
}

export interface NiagaMerchantPage {
  data: NiagaMerchantOutlet[];
  next_cursor: string | null;
}

export interface NiagaMarketplaceConfigResponse {
  config_version?: string;
  version?: string;
  updated_at?: string;
  states?: Array<Record<string, unknown>>;
  towns?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  free_plan_offer?: Record<string, unknown> | null;
  merchant_onboarding?: Record<string, unknown> | null;
  compatibility?: {
    town_ids?: Record<string, { town_id?: string | null; postal_parent_id?: string | null }>;
    category_ids?: Record<string, string>;
  } | null;
  next_cursor?: string | null;
}

export interface NiagaCategory {
  category_id: string;
  name: string;
  sort_order: number;
}

export interface NiagaOption {
  option_id: string;
  name: string;
  price_delta_sen: number;
  is_available: boolean;
}

export interface NiagaOptionGroup {
  group_id: string;
  name: string;
  min_selections: number;
  max_selections: number;
  included_choices: number;
  extra_choice_price_sen: number;
  options: NiagaOption[];
}

export interface NiagaCatalogItem {
  item_id: string;
  name: string;
  description: string | null;
  category_id: string;
  price_sen: number;
  is_available: boolean;
  image_url: string | null;
  detail_image_url?: string | null;
  option_groups: NiagaOptionGroup[];
}

export interface NiagaCatalogPage {
  merchant_id: string;
  outlet_id: string;
  currency: "MYR";
  catalog_version: string;
  marketplace_category_id?: string | null;
  location?: NiagaOutletLocation | null;
  accessibility?: NiagaOutletAccessibility | null;
  nearby_facilities?: NiagaNearbyFacility[] | null;
  categories: NiagaCategory[];
  items: NiagaCatalogItem[];
  next_cursor: string | null;
  updated_at: string;
}

/**
 * Exact OpenAPI 3.1.0 InquirySubmission schema (`additionalProperties: false`).
 */
export interface NiagaInquirySubmission {
  hitown_inquiry_id: string; // ^ht_[A-Za-z0-9_-]+$
  merchant_id: string; // ^m_[A-Za-z0-9_-]+$
  outlet_id: string; // ^out_[A-Za-z0-9_-]+$
  catalog_version: string; // ^cat_[A-Za-z0-9_-]+$
  issued_at: string; // ISO-8601 ending in 'Z'
  language: OpenApiLanguage; // "en" | "ms" | "zh"
  customer: {
    name: string;
    phone: string; // ^\+[1-9][0-9]{7,14}$
    contact_permission: true;
    privacy_notice_version: string;
  };
  fulfillment: {
    mode: FulfillmentMode;
    preferred_time?: string | null;
  };
  items: Array<{
    item_id: string; // ^itm_[A-Za-z0-9_-]+$
    quantity: number;
    expected_unit_price_sen: number;
    selected_options: Array<{
      group_id: string;
      option_id: string;
    }>;
    note?: string;
  }>;
  expected_subtotal_sen: number;
  customer_note?: string;
}

export interface NiagaInquiryAccepted {
  hitown_inquiry_id: string;
  niaga_inquiry_id: string;
  merchant_id: string;
  outlet_id: string;
  status: "submitted";
  status_version: 1;
  currency: "MYR";
  estimated_subtotal_sen: number;
  pricing_status: "estimated";
  payment_handled_by: "merchant";
  delivery_fee_sen: null;
  merchant_contact: NiagaContactChannels;
  created_at: string;
  updated_at: string;
}

export interface NiagaInquiryStatus {
  hitown_inquiry_id: string;
  niaga_inquiry_id: string;
  merchant_id: string;
  outlet_id: string;
  status: MerchantInquiryStatus;
  status_version: number;
  customer_visible_note: string | null;
  updated_at: string;
}

export interface NiagaSubmitInquiryResultOk {
  ok: true;
  http_status: 200 | 201;
  niaga_inquiry_id: string;
  delivery_state: DeliveryState;
  merchant_status: MerchantInquiryStatus;
  status_version: number;
  estimated_subtotal_sen: number;
  merchant_contact: NiagaContactChannels;
  customer_visible_note: string | null;
  created_at: string;
  updated_at: string;
  recovered_via_status?: boolean;
  attempts?: number;
}

export interface NiagaSubmitInquiryResultError {
  ok: false;
  error_code: NiagaErrorCode;
  delivery_state: DeliveryState;
  http_status: number;
  retryable: boolean;
  retry_after_seconds?: number;
  details?: V11ErrorDetail[];
  message: string;
}

export type NiagaSubmitInquiryResult =
  | NiagaSubmitInquiryResultOk
  | NiagaSubmitInquiryResultError;

export function buildGatewayHeaders(options?: {
  contentType?: string;
  idempotencyKey?: string;
  ifNoneMatch?: string;
}): Record<string, string> {
  const { authToken } = getGatewayConfig();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (authToken) {
    headers["Authorization"] = `Bearer ${authToken}`;
  }
  if (options?.contentType) {
    headers["Content-Type"] = options.contentType;
  }
  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }
  if (options?.ifNoneMatch) {
    headers["If-None-Match"] = options.ifNoneMatch;
  }
  return headers;
}

function parseErrorEnvelope(
  body: Record<string, unknown>,
  fallbackCode: NiagaErrorCode
): { code: NiagaErrorCode; message: string; retryable: boolean; details?: V11ErrorDetail[] } {
  const errObj = body.error as Record<string, unknown> | undefined;
  if (errObj && typeof errObj.code === "string") {
    return {
      code: errObj.code as NiagaErrorCode,
      message: typeof errObj.message === "string" ? errObj.message : "Request failed.",
      retryable: Boolean(errObj.retryable),
      details: Array.isArray(errObj.details) ? (errObj.details as V11ErrorDetail[]) : undefined,
    };
  }
  if (typeof body.error_code === "string") {
    return {
      code: body.error_code as NiagaErrorCode,
      message: typeof body.message === "string" ? body.message : "Request failed.",
      retryable: false,
    };
  }
  return { code: fallbackCode, message: "Request failed.", retryable: false };
}

interface GatewayServiceBinding {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

async function getGatewayFetcher(): Promise<
  (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
> {
  try {
    const mod = await import("@opennextjs/cloudflare");
    const ctx = await mod.getCloudflareContext?.({ async: true });
    const env = ctx?.env as Record<string, unknown> | undefined;
    const svc = env?.GATEWAY_SERVICE as GatewayServiceBinding | undefined;
    if (svc && typeof svc.fetch === "function") {
      return (input, init) => svc.fetch(input, init);
    }
  } catch {
    // Running outside Cloudflare Workers (Node.js dev/test/build) -> fall back to global fetch
  }
  return (input, init) => fetch(input, init);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const doFetch = await getGatewayFetcher();
    // Cloudflare Workers only supports "follow" and "manual" redirect modes;
    // reject any 3xx redirect (except 304 Not Modified) explicitly.
    const response = await doFetch(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400 && response.status !== 304) {
      await response.body?.cancel();
      throw new Error("Unexpected upstream redirect.");
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Endpoint 0: GET /v1/hitown/marketplace-config
// ============================================================================

export type GatewayMarketplaceConfigResult =
  | {
      status: 200;
      config: NiagaMarketplaceConfigResponse;
      etag: string | null;
      cacheControl?: string | null;
    }
  | { status: 304; etag: string | null; cacheControl?: string | null }
  | { status: 404 | 501; code: NiagaErrorCode }
  | { status: number; code: NiagaErrorCode; message: string; retryAfterSeconds?: number };

export async function fetchGatewayMarketplaceConfig(params?: {
  ifNoneMatch?: string;
  state?: string;
  limit?: number;
  cursor?: string | null;
}): Promise<GatewayMarketplaceConfigResult> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Gateway authentication token is not configured.",
    };
  }

  const queryParts: string[] = [];
  if (params?.state && params.state.trim()) {
    queryParts.push(`state=${encodeURIComponent(normalizeTownId(params.state))}`);
  }
  if (typeof params?.limit === "number" && Number.isFinite(params.limit)) {
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(params.limit)));
    queryParts.push(`limit=${clampedLimit}`);
  }
  if (params?.cursor && params.cursor.trim()) {
    queryParts.push(`cursor=${encodeURIComponent(params.cursor.trim())}`);
  }

  // Omit limit by default so the gateway sends a clean empty query string for full-snapshot retrieval.
  const url =
    queryParts.length > 0
      ? `${baseUrl}/v1/hitown/marketplace-config?${queryParts.join("&")}`
      : `${baseUrl}/v1/hitown/marketplace-config`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders({ ifNoneMatch: params?.ifNoneMatch }),
    });

    const etag = res.headers.get("ETag");
    const cacheControl = res.headers.get("Cache-Control");
    if (res.status === 304) {
      return { status: 304, etag, cacheControl };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 404 || res.status === 501) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      return { status: res.status, code: parsed.code };
    }

    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      const ra = res.headers.get("Retry-After");
      return {
        status: res.status,
        code: parsed.code,
        message: parsed.message,
        retryAfterSeconds: ra ? Number.parseInt(ra, 10) : undefined,
      };
    }

    return {
      status: 200,
      config: body as unknown as NiagaMarketplaceConfigResponse,
      etag,
      cacheControl,
    };
  } catch {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Unable to reach Hi!Town gateway for marketplace configuration.",
    };
  }
}

const MAX_MARKETPLACE_CONFIG_PAGES = 25;

/**
 * Retrieves a complete nationwide marketplace configuration snapshot.
 *
 * - Default mode omits `limit` to request the full snapshot in one call and revalidates
 *   with strong `If-None-Match` (`304 Not Modified`).
 * - If upstream returns a paginated response (`next_cursor != null`), scans all remaining
 *   pages until `next_cursor === null` and verifies an identical `version` on every page.
 *   Never returns a partial or mixed-version snapshot.
 */
export async function fetchCompleteMarketplaceConfig(
  fetchPage: (params?: {
    ifNoneMatch?: string;
    state?: string;
    limit?: number;
    cursor?: string | null;
  }) => Promise<GatewayMarketplaceConfigResult> = fetchGatewayMarketplaceConfig,
  params?: {
    ifNoneMatch?: string;
    state?: string;
    limit?: number;
  }
): Promise<GatewayMarketplaceConfigResult> {
  const first = await fetchPage({
    ifNoneMatch: params?.ifNoneMatch,
    state: params?.state,
    limit: params?.limit,
  });

  if (first.status !== 200 || !("config" in first)) {
    return first;
  }

  const nextCursor =
    typeof first.config.next_cursor === "string" && first.config.next_cursor.trim()
      ? first.config.next_cursor.trim()
      : null;

  if (!nextCursor) {
    return first;
  }

  const expectedVersion =
    (typeof first.config.version === "string" && first.config.version.trim()) ||
    (typeof first.config.config_version === "string" && first.config.config_version.trim()) ||
    "";

  if (!expectedVersion) {
    return {
      status: 502,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Paginated marketplace configuration is missing a snapshot version.",
    };
  }

  const combinedTowns: Array<Record<string, unknown>> = Array.isArray(first.config.towns)
    ? [...first.config.towns]
    : [];
  const seenCursors = new Set<string>([nextCursor]);
  let cursor: string | null = nextCursor;
  let pagesFetched = 1;

  while (cursor) {
    if (pagesFetched >= MAX_MARKETPLACE_CONFIG_PAGES) {
      return {
        status: 502,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "Marketplace configuration pagination exceeded safe page cap.",
      };
    }

    const pageRes = await fetchPage({
      state: params?.state,
      limit: params?.limit,
      cursor,
    });

    if (pageRes.status !== 200 || !("config" in pageRes)) {
      return pageRes.status === 304
        ? {
            status: 502,
            code: "TEMPORARILY_UNAVAILABLE",
            message: "Unexpected 304 while scanning paginated marketplace configuration.",
          }
        : pageRes;
    }

    const pageVersion =
      (typeof pageRes.config.version === "string" && pageRes.config.version.trim()) ||
      (typeof pageRes.config.config_version === "string" && pageRes.config.config_version.trim()) ||
      "";

    if (!pageVersion || pageVersion !== expectedVersion) {
      return {
        status: 409,
        code: "CATALOG_CHANGED",
        message: "Marketplace configuration version changed during paginated snapshot scan.",
      };
    }

    if (Array.isArray(pageRes.config.towns)) {
      combinedTowns.push(...pageRes.config.towns);
    }

    pagesFetched += 1;
    const followingCursor =
      typeof pageRes.config.next_cursor === "string" && pageRes.config.next_cursor.trim()
        ? pageRes.config.next_cursor.trim()
        : null;

    if (followingCursor && seenCursors.has(followingCursor)) {
      return {
        status: 502,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "Marketplace configuration pagination returned a repeated cursor.",
      };
    }
    if (followingCursor) {
      seenCursors.add(followingCursor);
    }
    cursor = followingCursor;
  }

  return {
    status: 200,
    config: {
      ...first.config,
      towns: combinedTowns,
      next_cursor: null,
    },
    // Multi-page stitched snapshot cannot reuse a single page ETag for full-snapshot revalidation
    etag: null,
    cacheControl: first.cacheControl ?? null,
  };
}

// ============================================================================
// Endpoint 1: GET /v1/hitown/merchants?town=...&limit=...&cursor=...
// ============================================================================

export async function fetchGatewayMerchantsPage(params: {
  town: string;
  limit?: number;
  cursor?: string | null;
}): Promise<
  | { ok: true; page: NiagaMerchantPage }
  | { ok: false; status: number; code: NiagaErrorCode; message: string; retryAfterSeconds?: number }
> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return {
      ok: false,
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Gateway authentication token is not configured.",
    };
  }

  const town = normalizeTownId(params.town);
  const limit = Math.max(1, Math.min(100, Math.floor(params.limit ?? 50)));
  const parts = [`town=${encodeURIComponent(town)}`, `limit=${limit}`];
  if (params.cursor) {
    parts.push(`cursor=${encodeURIComponent(params.cursor)}`);
  }

  const url = `${baseUrl}/v1/hitown/merchants?${parts.join("&")}`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders(),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      const ra = res.headers.get("Retry-After");
      return {
        ok: false,
        status: res.status,
        code: parsed.code,
        message: parsed.message,
        retryAfterSeconds: ra ? Number.parseInt(ra, 10) : undefined,
      };
    }

    const page: NiagaMerchantPage = {
      data: Array.isArray(body.data) ? (body.data as NiagaMerchantOutlet[]) : [],
      next_cursor: typeof body.next_cursor === "string" ? body.next_cursor : null,
    };
    return { ok: true, page };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Unable to reach Hi!Town gateway for merchant discovery.",
    };
  }
}

// ============================================================================
// Endpoint 2: GET /v1/hitown/merchants/{merchant_id}/catalog?outlet_id=...
// ============================================================================

export type GatewayCatalogPageResult =
  | { status: 200; page: NiagaCatalogPage; etag: string | null }
  | { status: 304; etag: string | null }
  | { status: 404; code: NiagaErrorCode }
  | { status: 409; code: NiagaErrorCode }
  | { status: number; code: NiagaErrorCode; message: string; retryAfterSeconds?: number };

export async function fetchGatewayCatalogPage(params: {
  merchantId: string;
  outletId: string;
  limit?: number;
  cursor?: string | null;
  ifNoneMatch?: string;
}): Promise<GatewayCatalogPageResult> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Gateway authentication token is not configured.",
    };
  }

  const limit = Math.max(1, Math.min(50, Math.floor(params.limit ?? 25)));
  const parts = [`outlet_id=${encodeURIComponent(params.outletId)}`, `limit=${limit}`];
  if (params.cursor) {
    parts.push(`cursor=${encodeURIComponent(params.cursor)}`);
  }

  const url = `${baseUrl}/v1/hitown/merchants/${encodeURIComponent(params.merchantId)}/catalog?${parts.join("&")}`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders({ ifNoneMatch: params.ifNoneMatch }),
    });

    const etag = res.headers.get("ETag");
    if (res.status === 304) {
      return { status: 304, etag };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 404) {
      const parsed = parseErrorEnvelope(body, "OUTLET_NOT_FOUND");
      return { status: 404, code: parsed.code };
    }
    if (res.status === 409) {
      const parsed = parseErrorEnvelope(body, "CATALOG_CHANGED");
      return { status: 409, code: parsed.code };
    }
    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      const ra = res.headers.get("Retry-After");
      return {
        status: res.status,
        code: parsed.code,
        message: parsed.message,
        retryAfterSeconds: ra ? Number.parseInt(ra, 10) : undefined,
      };
    }

    return {
      status: 200,
      page: body as unknown as NiagaCatalogPage,
      etag,
    };
  } catch {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Unable to reach Hi!Town gateway for outlet catalog.",
    };
  }
}

// ============================================================================
// Endpoint 3 & 4: POST /v1/hitown/inquiries & GET /v1/hitown/inquiries/{id}/status
// ============================================================================

export interface InquiryTransport {
  postInquiry: (params: {
    rawBodyBytes: Uint8Array;
    idempotencyKey: string;
  }) => Promise<
    | { kind: "timeout" }
    | { kind: "ok"; status: 200 | 201; receipt: NiagaInquiryAccepted }
    | {
        kind: "http_error";
        status: number;
        body: Record<string, unknown>;
        retryAfterSeconds?: number;
      }
  >;
  getInquiryStatus: (params: {
    hitownInquiryId: string;
  }) => Promise<
    | { kind: "found"; status: NiagaInquiryStatus }
    | { kind: "not_found" }
    | { kind: "error"; status?: number; code?: NiagaErrorCode }
  >;
}

/**
 * v1.1 Inquiry Submission with Timeout Recovery:
 * - Preserves `issued_at`, `hitown_inquiry_id`, `Idempotency-Key`, and exact raw request body bytes.
 * - On timeout: queries GET /v1/hitown/inquiries/{hitown_inquiry_id}/status FIRST.
 *   - If inquiry exists -> returns `delivered` with reconciled status (no duplicate POST).
 *   - If 404 -> retries exact original bytes with the same `Idempotency-Key` ONLY if
 *     `now - issued_at <= 5 minutes`; otherwise returns `INQUIRY_STALE`.
 */
export async function submitInquiryWithTimeoutRecovery(params: {
  hitownInquiryId: string;
  idempotencyKey: string;
  issuedAtMs: number;
  expectedSubtotalSen: number;
  rawBodyBytes: Uint8Array;
  transport: InquiryTransport;
  nowMs?: () => number;
}): Promise<NiagaSubmitInquiryResult> {
  const nowFn = params.nowMs ?? (() => Date.now());

  const toError = (
    status: number,
    body: Record<string, unknown>,
    retryAfterSeconds?: number
  ): NiagaSubmitInquiryResultError => {
    const parsed = parseErrorEnvelope(body, "INTERNAL_ERROR");
    return {
      ok: false,
      error_code: parsed.code,
      delivery_state: status >= 500 ? "delivery_uncertain" : "delivery_failed",
      http_status: status,
      retryable: parsed.retryable || status === 429 || status >= 500,
      retry_after_seconds: retryAfterSeconds,
      details: parsed.details,
      message: parsed.message,
    };
  };

  const toOk = (
    status: 200 | 201,
    receipt: NiagaInquiryAccepted,
    attempts: number
  ): NiagaSubmitInquiryResultOk => ({
    ok: true,
    http_status: status,
    niaga_inquiry_id: receipt.niaga_inquiry_id,
    delivery_state: "delivered",
    merchant_status: receipt.status,
    status_version: receipt.status_version,
    estimated_subtotal_sen: receipt.estimated_subtotal_sen,
    merchant_contact: receipt.merchant_contact,
    customer_visible_note: null,
    created_at: receipt.created_at,
    updated_at: receipt.updated_at,
    attempts,
  });

  const first = await params.transport.postInquiry({
    rawBodyBytes: params.rawBodyBytes,
    idempotencyKey: params.idempotencyKey,
  });

  if (first.kind === "ok") {
    return toOk(first.status, first.receipt, 1);
  }
  if (first.kind === "http_error") {
    return toError(first.status, first.body, first.retryAfterSeconds);
  }

  // Timed out -> Query GET /v1/hitown/inquiries/{hitown_inquiry_id}/status FIRST
  const statusCheck = await params.transport.getInquiryStatus({
    hitownInquiryId: params.hitownInquiryId,
  });

  if (statusCheck.kind === "found") {
    return {
      ok: true,
      http_status: 200,
      niaga_inquiry_id: statusCheck.status.niaga_inquiry_id,
      delivery_state: "delivered",
      merchant_status: statusCheck.status.status,
      status_version: statusCheck.status.status_version,
      estimated_subtotal_sen: params.expectedSubtotalSen,
      merchant_contact: { whatsapp: null, phone: null },
      customer_visible_note: statusCheck.status.customer_visible_note,
      created_at: statusCheck.status.updated_at,
      updated_at: statusCheck.status.updated_at,
      recovered_via_status: true,
      attempts: 1,
    };
  }

  if (statusCheck.kind === "error") {
    return {
      ok: false,
      error_code: "DELIVERY_TIMEOUT",
      delivery_state: "delivery_uncertain",
      http_status: 504,
      retryable: true,
      message: "Inquiry delivery timed out and status check could not confirm receipt.",
    };
  }

  // Status returned 404 (not created). Enforce 5-minute issued_at retry cutoff.
  if (nowFn() - params.issuedAtMs > INQUIRY_RETRY_WINDOW_MS) {
    return {
      ok: false,
      error_code: "INQUIRY_STALE",
      delivery_state: "delivery_failed",
      http_status: 422,
      retryable: false,
      message: "Inquiry exceeded the 5-minute retry window after timeout.",
    };
  }

  // Retry exact original bytes with the same Idempotency-Key
  const retry = await params.transport.postInquiry({
    rawBodyBytes: params.rawBodyBytes,
    idempotencyKey: params.idempotencyKey,
  });

  if (retry.kind === "ok") {
    return toOk(retry.status, retry.receipt, 2);
  }
  if (retry.kind === "http_error") {
    return toError(retry.status, retry.body, retry.retryAfterSeconds);
  }

  return {
    ok: false,
    error_code: "DELIVERY_TIMEOUT",
    delivery_state: "delivery_uncertain",
    http_status: 504,
    retryable: true,
    message: "Retry timed out; delivery state remains uncertain.",
  };
}

function createGatewayInquiryTransport(): InquiryTransport {
  const { baseUrl } = getGatewayConfig();
  return {
    async postInquiry({ rawBodyBytes, idempotencyKey }) {
      try {
        const res = await fetchWithTimeout(`${baseUrl}/v1/hitown/inquiries`, {
          method: "POST",
          headers: buildGatewayHeaders({
            contentType: "application/json",
            idempotencyKey,
          }),
          body: Buffer.from(rawBodyBytes),
        });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.status === 200 || res.status === 201) {
          return {
            kind: "ok",
            status: res.status,
            receipt: body as unknown as NiagaInquiryAccepted,
          };
        }
        const ra = res.headers.get("Retry-After");
        const retryAfterSeconds = ra ? Number.parseInt(ra, 10) : undefined;
        return {
          kind: "http_error",
          status: res.status,
          body,
          retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
        };
      } catch {
        return { kind: "timeout" };
      }
    },
    async getInquiryStatus({ hitownInquiryId }) {
      const result = await fetchGatewayInquiryStatus(hitownInquiryId);
      return result;
    },
  };
}

export async function fetchGatewayInquiryStatus(
  hitownInquiryId: string
): Promise<
  | { kind: "found"; status: NiagaInquiryStatus }
  | { kind: "not_found" }
  | { kind: "error"; status?: number; code?: NiagaErrorCode }
> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return { kind: "error", status: 503, code: "TEMPORARILY_UNAVAILABLE" };
  }

  const url = `${baseUrl}/v1/hitown/inquiries/${encodeURIComponent(hitownInquiryId)}/status`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders(),
    });
    if (res.status === 404) {
      return { kind: "not_found" };
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      return { kind: "error", status: res.status, code: parsed.code };
    }
    return { kind: "found", status: body as unknown as NiagaInquiryStatus };
  } catch {
    return { kind: "error", status: 503, code: "TEMPORARILY_UNAVAILABLE" };
  }
}

// --- Mock-only local store (NEVER used when NIAGA_AI_MODE=live) ---
const mockIdempotencyCache = new Map<
  string,
  { bodyHash: string; receipt: NiagaSubmitInquiryResultOk }
>();
const mockStatusStore = new Map<string, NiagaInquiryStatus>();

export async function niagaSubmitInquiry(
  submission: NiagaInquirySubmission,
  idempotencyKey: string,
  rawBodyBytes?: Uint8Array
): Promise<NiagaSubmitInquiryResult> {
  assertServerOnly();
  const bytes = rawBodyBytes ?? new TextEncoder().encode(JSON.stringify(submission));
  const issuedAtMs = Date.parse(submission.issued_at) || Date.now();

  if (isLiveMode()) {
    const { authToken } = getGatewayConfig();
    if (!authToken) {
      return {
        ok: false,
        error_code: "TEMPORARILY_UNAVAILABLE",
        delivery_state: "delivery_failed",
        http_status: 503,
        retryable: true,
        message: "Live gateway authentication token is not configured.",
      };
    }
    return submitInquiryWithTimeoutRecovery({
      hitownInquiryId: submission.hitown_inquiry_id,
      idempotencyKey,
      issuedAtMs,
      expectedSubtotalSen: submission.expected_subtotal_sen,
      rawBodyBytes: bytes,
      transport: createGatewayInquiryTransport(),
    });
  }

  // Mock mode ONLY (offline UI prototyping)
  const bodyHash = crypto.createHash("sha256").update(bytes).digest("hex");
  const cached = mockIdempotencyCache.get(idempotencyKey);
  if (cached) {
    if (cached.bodyHash !== bodyHash) {
      return {
        ok: false,
        error_code: "IDEMPOTENCY_CONFLICT",
        delivery_state: "delivery_failed",
        http_status: 409,
        retryable: false,
        message: "Idempotency-Key already used with a different request payload.",
      };
    }
    return { ...cached.receipt, http_status: 200 };
  }

  if (Date.now() - issuedAtMs > INQUIRY_RETRY_WINDOW_MS) {
    return {
      ok: false,
      error_code: "INQUIRY_STALE",
      delivery_state: "delivery_failed",
      http_status: 422,
      retryable: false,
      message: "Inquiry exceeded the 5-minute validity window.",
    };
  }

  const niagaInquiryId = `ngt_${crypto.randomBytes(6).toString("hex")}`;
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const receipt: NiagaSubmitInquiryResultOk = {
    ok: true,
    http_status: 201,
    niaga_inquiry_id: niagaInquiryId,
    delivery_state: "delivered",
    merchant_status: "submitted",
    status_version: 1,
    estimated_subtotal_sen: submission.expected_subtotal_sen,
    merchant_contact: { whatsapp: null, phone: null },
    customer_visible_note: null,
    created_at: nowIso,
    updated_at: nowIso,
    attempts: 1,
  };

  mockIdempotencyCache.set(idempotencyKey, { bodyHash, receipt });
  mockStatusStore.set(submission.hitown_inquiry_id, {
    hitown_inquiry_id: submission.hitown_inquiry_id,
    niaga_inquiry_id: niagaInquiryId,
    merchant_id: submission.merchant_id,
    outlet_id: submission.outlet_id,
    status: "submitted",
    status_version: 1,
    customer_visible_note: null,
    updated_at: nowIso,
  });

  return receipt;
}

export async function niagaGetInquiryStatus(
  hitownInquiryId: string
): Promise<NiagaInquiryStatus | null> {
  assertServerOnly();
  if (isLiveMode()) {
    const res = await fetchGatewayInquiryStatus(hitownInquiryId);
    return res.kind === "found" ? res.status : null;
  }
  return mockStatusStore.get(hitownInquiryId) || null;
}

// ============================================================================
// Endpoint 5 & 6: GET /v1/hitown/events & GET /v1/hitown/events/{event_id}
// ============================================================================

export interface NiagaEventText {
  en?: string;
  ms?: string;
  zh?: string;
}

export interface NiagaEvent {
  event_id: string;
  town_id: string;
  category: "market" | "festival" | "workshop" | "community" | "other";
  marketplace_category_id: "events_activities";
  title: NiagaEventText;
  description: NiagaEventText;
  venue: {
    name: string;
    address: string;
    coordinates: { latitude: number; longitude: number } | null;
  };
  starts_at: string;
  ends_at: string;
  timezone: "Asia/Kuala_Lumpur";
  participation_fee_sen: number | null;
  currency: "MYR";
  organizer_name: string;
  cover_image_url: string | null;
  contact_channels: {
    phone: string | null;
    whatsapp: string | null;
  };
  accessibility: NiagaEventText;
  nearby_facilities: NiagaEventText;
  publication_revision: number;
  published_at: string;
}

export interface NiagaEventPage {
  data: NiagaEvent[];
  next_cursor: string | null;
  version: string;
}

export interface NiagaEventDetail {
  data: NiagaEvent;
  version: string;
}

export type GatewayEventsPageResult =
  | { status: 200; page: NiagaEventPage; etag: string | null; cacheControl?: string | null }
  | { status: 304; etag: string | null; cacheControl?: string | null }
  | { status: number; code: NiagaErrorCode; message: string; retryAfterSeconds?: number };

export type GatewayEventDetailResult =
  | { status: 200; detail: NiagaEventDetail; etag: string | null; cacheControl?: string | null }
  | { status: 304; etag: string | null; cacheControl?: string | null }
  | { status: 404; code: NiagaErrorCode }
  | { status: number; code: NiagaErrorCode; message: string; retryAfterSeconds?: number };

const VALID_EVENT_CATEGORIES = new Set(["market", "festival", "workshop", "community", "other"]);
const VALID_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_EVENT_ID = /^evt_[A-Za-z0-9_-]{1,76}$/;

export async function fetchGatewayEventsPage(params: {
  town: string;
  category?: string | null;
  from?: string | null;
  to?: string | null;
  upcoming?: boolean;
  q?: string | null;
  limit?: number;
  cursor?: string | null;
  ifNoneMatch?: string;
}): Promise<GatewayEventsPageResult> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Gateway authentication token is not configured.",
    };
  }

  const town = normalizeTownId(params.town);
  if (!town) {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      message: "Canonical town ID is required.",
    };
  }

  const parts: string[] = [`town=${encodeURIComponent(town)}`];
  if (params.category && VALID_EVENT_CATEGORIES.has(params.category.trim().toLowerCase())) {
    parts.push(`category=${encodeURIComponent(params.category.trim().toLowerCase())}`);
  }
  if (params.from && VALID_ISO_DATE.test(params.from.trim())) {
    parts.push(`from=${encodeURIComponent(params.from.trim())}`);
  }
  if (params.to && VALID_ISO_DATE.test(params.to.trim())) {
    parts.push(`to=${encodeURIComponent(params.to.trim())}`);
  }
  if (typeof params.upcoming === "boolean") {
    parts.push(`upcoming=${params.upcoming ? "true" : "false"}`);
  }
  if (params.q && params.q.trim()) {
    const trimmedQ = params.q.trim().slice(0, 80);
    parts.push(`q=${encodeURIComponent(trimmedQ)}`);
  }
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    const clamped = Math.max(1, Math.min(50, Math.floor(params.limit)));
    parts.push(`limit=${clamped}`);
  }
  if (params.cursor && params.cursor.trim()) {
    parts.push(`cursor=${encodeURIComponent(params.cursor.trim())}`);
  }

  const url = `${baseUrl}/v1/hitown/events?${parts.join("&")}`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders({ ifNoneMatch: params.ifNoneMatch }),
    });

    const etag = res.headers.get("ETag");
    const cacheControl = res.headers.get("Cache-Control");
    if (res.status === 304) {
      return { status: 304, etag, cacheControl };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      const ra = res.headers.get("Retry-After");
      return {
        status: res.status,
        code: parsed.code,
        message: parsed.message,
        retryAfterSeconds: ra ? Number.parseInt(ra, 10) : undefined,
      };
    }

    const page: NiagaEventPage = {
      data: Array.isArray(body.data) ? (body.data as NiagaEvent[]) : [],
      next_cursor: typeof body.next_cursor === "string" && body.next_cursor.trim() ? body.next_cursor.trim() : null,
      version: typeof body.version === "string" ? body.version : "",
    };
    return { status: 200, page, etag, cacheControl };
  } catch {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Unable to reach Hi!Town gateway for community events.",
    };
  }
}

export async function fetchGatewayEventDetail(params: {
  eventId: string;
  ifNoneMatch?: string;
}): Promise<GatewayEventDetailResult> {
  const { baseUrl, authToken } = getGatewayConfig();
  if (!authToken) {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Gateway authentication token is not configured.",
    };
  }

  const eventId = (params.eventId || "").trim();
  if (!VALID_EVENT_ID.test(eventId)) {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      message: "Invalid event ID format.",
    };
  }

  const url = `${baseUrl}/v1/hitown/events/${encodeURIComponent(eventId)}`;
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: buildGatewayHeaders({ ifNoneMatch: params.ifNoneMatch }),
    });

    const etag = res.headers.get("ETag");
    const cacheControl = res.headers.get("Cache-Control");
    if (res.status === 304) {
      return { status: 304, etag, cacheControl };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 404) {
      const parsed = parseErrorEnvelope(body, "EVENT_NOT_FOUND");
      return { status: 404, code: parsed.code };
    }
    if (!res.ok) {
      const parsed = parseErrorEnvelope(body, "TEMPORARILY_UNAVAILABLE");
      const ra = res.headers.get("Retry-After");
      return {
        status: res.status,
        code: parsed.code,
        message: parsed.message,
        retryAfterSeconds: ra ? Number.parseInt(ra, 10) : undefined,
      };
    }

    if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
      return { status: 404, code: "EVENT_NOT_FOUND" };
    }

    return {
      status: 200,
      detail: {
        data: body.data as NiagaEvent,
        version: typeof body.version === "string" ? body.version : "",
      },
      etag,
      cacheControl,
    };
  } catch {
    return {
      status: 503,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "Unable to reach Hi!Town gateway for event details.",
    };
  }
}
