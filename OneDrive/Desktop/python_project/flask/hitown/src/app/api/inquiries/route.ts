import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getOutletCatalog } from "@/lib/catalog";
import { PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import {
  generateGuestAccessToken,
  getAuthorizedInquiry,
  getExistingByIdempotencyKey,
  saveNewInquiry,
  toPublicInquiryStatus,
} from "@/lib/inquiry-store";
import {
  niagaSubmitInquiry,
  type NiagaInquirySubmission,
} from "@/lib/niaga-client";
import { computeExtraChoiceSurchargeSen, normalizeTownId } from "@/lib/pricing";
import type {
  ContactChannels,
  InquiryItemRecord,
  InquiryRecord,
  NiagaErrorCode,
  OpenApiLanguage,
  V11ErrorDetail,
} from "@/types/hitown";

const MAX_INQUIRY_BODY_BYTES = 32 * 1024; // 32 KiB
const LOWERCASE_UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HITOWN_INQUIRY_ID_RE = /^ht_[A-Za-z0-9_-]{1,77}$/;
const RFC3339_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const selectedOptionSchema = z.object({
  group_id: z.string().min(1).max(80),
  group_name: z.string().min(1).max(150),
  option_id: z.string().min(1).max(80),
  option_name: z.string().min(1).max(150),
  price_delta_sen: z.number().int(),
});

const inquiryPayloadSchema = z.object({
  hitown_inquiry_id: z.string().regex(HITOWN_INQUIRY_ID_RE, "hitown_inquiry_id must start with ht_"),
  idempotency_key: z.string().regex(LOWERCASE_UUID_V4_RE, "Lowercase UUIDv4 required"),
  catalog_version: z.string().min(1).max(80).optional(),
  issued_at: z.string().datetime().optional(),
  language: z.enum(["en", "bm", "ms", "zh"]).optional(),
  merchant_id: z.string().min(1).max(80),
  outlet_id: z.string().min(1).max(80),
  town_id: z.string().min(1).max(60),
  customer_name: z.string().trim().min(1).max(100),
  customer_phone_e164: z.string().trim().min(1).max(20),
  fulfillment_mode: z.enum(["self_pickup", "merchant_delivery"]),
  preferred_pickup_time: z.string().trim().max(120).optional().nullable(),
  delivery_area_note: z.string().trim().max(300).optional().nullable(),
  customer_note: z.string().trim().max(400).optional().nullable(),
  privacy_notice_version: z.literal(PRIVACY_NOTICE_VERSION),
  privacy_accepted: z.literal(true),
  marketing_opt_in: z.boolean().default(false),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1).max(80),
        product_name_snapshot: z.string().min(1).max(180),
        unit_price_sen: z.number().int().min(0),
        extra_choice_surcharge_sen: z.number().int().min(0).optional(),
        quantity: z.number().int().min(1).max(99),
        selected_options: z.array(selectedOptionSchema).default([]),
        item_note: z.string().trim().max(200).optional(),
      })
    )
    .min(1)
    .max(30),
});

function sanitizeNoteText(input: string): string {
  // Strip control characters disallowed by OpenAPI pattern ^[^\x00-\x09\x0B-\x1F\x7F]*$
  return input.replace(/[\x00-\x09\x0B-\x1F\x7F]/g, " ").trim();
}

function mapLanguage(lang?: "en" | "bm" | "ms" | "zh"): OpenApiLanguage {
  if (lang === "zh") return "zh";
  if (lang === "bm" || lang === "ms") return "ms";
  return "en";
}

function toIsoUtcZ(iso?: string): string {
  const parsed = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return safe.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function errorEnvelope(
  status: number,
  code: NiagaErrorCode,
  message: string,
  options?: {
    retryable?: boolean;
    deliveryState?: string;
    retryAfterSeconds?: number;
    details?: V11ErrorDetail[];
  }
) {
  const requestId = `req_${crypto.randomBytes(8).toString("hex")}`;
  const headers: Record<string, string> = {
    "X-Request-Id": requestId,
    "Cache-Control": "no-store",
  };
  if (options?.retryAfterSeconds && (status === 429 || status === 503)) {
    headers["Retry-After"] = String(options.retryAfterSeconds);
  }
  return NextResponse.json(
    {
      error: {
        code,
        message,
        retryable: options?.retryable ?? (status === 429 || status >= 500),
        ...(options?.details ? { details: options.details } : {}),
      },
      error_code: code,
      delivery_state: options?.deliveryState,
      request_id: requestId,
    },
    { status, headers }
  );
}

export async function POST(request: NextRequest) {
  try {
    // 1. Enforce Content-Type: application/json
    const contentType = request.headers.get("Content-Type") || "";
    if (contentType.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      return errorEnvelope(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json.", {
        retryable: false,
      });
    }

    // 2. Enforce <= 32 KiB raw body limit
    const rawBuffer = Buffer.from(await request.arrayBuffer());
    if (rawBuffer.byteLength > MAX_INQUIRY_BODY_BYTES) {
      return errorEnvelope(413, "PAYLOAD_TOO_LARGE", "Inquiry body exceeds 32 KiB limit.", {
        retryable: false,
      });
    }

    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(rawBuffer.toString("utf8")) as Record<string, unknown>;
    } catch {
      return errorEnvelope(400, "INVALID_REQUEST", "Malformed JSON body.", { retryable: false });
    }

    const headerIdempotencyKey = request.headers.get("Idempotency-Key");
    if (headerIdempotencyKey && !raw.idempotency_key) {
      raw.idempotency_key = headerIdempotencyKey;
    }

    const parsed = inquiryPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return errorEnvelope(400, "VALIDATION_ERROR", "Invalid inquiry fields.", {
        retryable: false,
      });
    }

    const body = parsed.data;

    if (!/^\+[1-9][0-9]{7,14}$/.test(body.customer_phone_e164)) {
      return errorEnvelope(422, "INVALID_PHONE", "Invalid Malaysian mobile number (+601XXXXXXXX).", {
        retryable: false,
      });
    }

    if (
      body.fulfillment_mode === "merchant_delivery" &&
      (!body.delivery_area_note || body.delivery_area_note.trim().length < 3)
    ) {
      return errorEnvelope(422, "VALIDATION_ERROR", "Delivery area note is required.", {
        retryable: false,
      });
    }

    // 3. Idempotent replay & conflict detection
    const requestBodyHash = crypto.createHash("sha256").update(rawBuffer).digest("hex");
    const existing = getExistingByIdempotencyKey(body.idempotency_key);
    if (existing) {
      if (existing.request_body_hash && existing.request_body_hash !== requestBodyHash) {
        return errorEnvelope(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key already used with a different request payload.",
          { retryable: false }
        );
      }
      const auth = await getAuthorizedInquiry(
        existing.hitown_inquiry_id,
        existing.guest_access_token
      );
      if (auth.status === "ok") {
        return NextResponse.json({
          inquiry: toPublicInquiryStatus(auth.inquiry),
          guest_access_token: existing.guest_access_token,
          idempotent_replay: true,
        });
      }
    }

    const outletCatalog = await getOutletCatalog(body.merchant_id, body.outlet_id);
    if (!outletCatalog) {
      return errorEnvelope(404, "OUTLET_NOT_FOUND", "Outlet is not currently published.", {
        retryable: false,
      });
    }

    const productById = new Map(outletCatalog.products.map((p) => [p.id, p]));

    const items: InquiryItemRecord[] = body.items.map((item) => {
      const catalogProduct = productById.get(item.product_id);
      const optionsDelta = item.selected_options.reduce((sum, opt) => sum + opt.price_delta_sen, 0);
      const extraChoiceSurcharge = catalogProduct
        ? computeExtraChoiceSurchargeSen(catalogProduct.option_groups, item.selected_options)
        : item.extra_choice_surcharge_sen ?? 0;
      const lineSubtotalSen =
        (item.unit_price_sen + optionsDelta + extraChoiceSurcharge) * item.quantity;

      return {
        product_id: item.product_id,
        product_name_snapshot: item.product_name_snapshot,
        unit_price_sen: item.unit_price_sen,
        extra_choice_surcharge_sen: extraChoiceSurcharge,
        quantity: item.quantity,
        selected_options: item.selected_options,
        line_subtotal_sen: lineSubtotalSen,
        item_note: item.item_note ? sanitizeNoteText(item.item_note) : undefined,
      };
    });

    const expectedSubtotalSen = items.reduce((sum, item) => sum + item.line_subtotal_sen, 0);
    const catalogVersion = body.catalog_version || outletCatalog.outlet.catalog_version;
    const issuedAt = toIsoUtcZ(body.issued_at);
    const language = mapLanguage(body.language);

    // Map fulfillment & notes strictly to OpenAPI InquirySubmission (`additionalProperties: false`)
    const preferredRaw = body.preferred_pickup_time?.trim() || "";
    const preferredTimeIso = RFC3339_WITH_OFFSET_RE.test(preferredRaw) ? preferredRaw : null;

    const noteParts: string[] = [];
    if (body.fulfillment_mode === "self_pickup" && preferredRaw && !preferredTimeIso) {
      noteParts.push(`Preferred pickup: ${preferredRaw}`);
    }
    if (body.fulfillment_mode === "merchant_delivery" && body.delivery_area_note?.trim()) {
      noteParts.push(`Delivery area: ${body.delivery_area_note.trim()}`);
    }
    if (body.customer_note?.trim()) {
      noteParts.push(body.customer_note.trim());
    }
    const combinedCustomerNote = sanitizeNoteText(noteParts.join(" | ")).slice(0, 500);

    const submission: NiagaInquirySubmission = {
      hitown_inquiry_id: body.hitown_inquiry_id,
      merchant_id: outletCatalog.merchant.id,
      outlet_id: outletCatalog.outlet.id,
      catalog_version: catalogVersion,
      issued_at: issuedAt,
      language,
      customer: {
        name: body.customer_name,
        phone: body.customer_phone_e164,
        contact_permission: true,
        privacy_notice_version: body.privacy_notice_version,
      },
      fulfillment: {
        mode: body.fulfillment_mode,
        preferred_time: preferredTimeIso,
      },
      items: items.map((item) => {
        const line: NiagaInquirySubmission["items"][number] = {
          item_id: item.product_id,
          quantity: item.quantity,
          expected_unit_price_sen: item.unit_price_sen,
          selected_options: item.selected_options.map((opt) => ({
            group_id: opt.group_id,
            option_id: opt.option_id,
          })),
        };
        if (item.item_note) {
          line.note = item.item_note.slice(0, 200);
        }
        return line;
      }),
      expected_subtotal_sen: expectedSubtotalSen,
      ...(combinedCustomerNote ? { customer_note: combinedCustomerNote } : {}),
    };

    const niagaBytes = new TextEncoder().encode(JSON.stringify(submission));
    const niagaResult = await niagaSubmitInquiry(submission, body.idempotency_key, niagaBytes);

    if (!niagaResult.ok) {
      if (niagaResult.delivery_state === "delivery_uncertain") {
        const guestToken = generateGuestAccessToken();
        const now = new Date().toISOString();
        const uncertainRecord: InquiryRecord = {
          hitown_inquiry_id: body.hitown_inquiry_id,
          niaga_inquiry_id: null,
          idempotency_key: body.idempotency_key,
          catalog_version: catalogVersion,
          issued_at: issuedAt,
          language,
          merchant_id: outletCatalog.merchant.id,
          merchant_name: outletCatalog.merchant.merchant_name,
          outlet_id: outletCatalog.outlet.id,
          outlet_name: outletCatalog.outlet.outlet_name,
          town_id: normalizeTownId(outletCatalog.outlet.town_id),
          contact_channels: outletCatalog.outlet.contact_channels,
          customer_name: body.customer_name,
          customer_phone_e164: body.customer_phone_e164,
          fulfillment_mode: body.fulfillment_mode,
          preferred_pickup_time: body.preferred_pickup_time || null,
          delivery_area_note: body.delivery_area_note || null,
          customer_note: combinedCustomerNote || null,
          estimated_subtotal_sen: expectedSubtotalSen,
          currency: "MYR",
          pricing_status: "estimated",
          payment_handled_by: "merchant",
          delivery_fee_sen: null,
          privacy_notice_version: body.privacy_notice_version,
          privacy_consented_at: now,
          marketing_opt_in: body.marketing_opt_in,
          delivery_state: "delivery_uncertain",
          merchant_status: "submitted",
          status_version: 1,
          customer_visible_note: null,
          last_error_code: niagaResult.error_code,
          items,
          status_history: [
            {
              status: "submitted",
              status_version: 1,
              source: "consumer_submit",
              customer_visible_note: null,
              recorded_at: now,
            },
          ],
          created_at: now,
          updated_at: now,
        };
        const persisted = await saveNewInquiry(uncertainRecord, guestToken, requestBodyHash);
        return NextResponse.json(
          {
            inquiry: toPublicInquiryStatus(persisted),
            guest_access_token: guestToken,
          },
          { status: 202 }
        );
      }

      return errorEnvelope(niagaResult.http_status, niagaResult.error_code, niagaResult.message, {
        retryable: niagaResult.retryable,
        deliveryState: niagaResult.delivery_state,
        retryAfterSeconds: niagaResult.retry_after_seconds,
        details: niagaResult.details,
      });
    }

    const guestAccessToken = generateGuestAccessToken();
    const now = new Date().toISOString();

    const mergedContactChannels: ContactChannels = {
      whatsapp_e164: niagaResult.merchant_contact.whatsapp
        ? `+${niagaResult.merchant_contact.whatsapp}`
        : outletCatalog.outlet.contact_channels.whatsapp_e164,
      phone_e164:
        niagaResult.merchant_contact.phone || outletCatalog.outlet.contact_channels.phone_e164,
      preferred: outletCatalog.outlet.contact_channels.preferred,
    };

    const record: InquiryRecord = {
      hitown_inquiry_id: body.hitown_inquiry_id,
      niaga_inquiry_id: niagaResult.niaga_inquiry_id,
      idempotency_key: body.idempotency_key,
      catalog_version: catalogVersion,
      issued_at: issuedAt,
      language,
      merchant_id: outletCatalog.merchant.id,
      merchant_name: outletCatalog.merchant.merchant_name,
      outlet_id: outletCatalog.outlet.id,
      outlet_name: outletCatalog.outlet.outlet_name,
      town_id: normalizeTownId(outletCatalog.outlet.town_id),
      contact_channels: mergedContactChannels,
      customer_name: body.customer_name,
      customer_phone_e164: body.customer_phone_e164,
      fulfillment_mode: body.fulfillment_mode,
      preferred_pickup_time: body.preferred_pickup_time || null,
      delivery_area_note: body.delivery_area_note || null,
      customer_note: combinedCustomerNote || null,
      estimated_subtotal_sen: niagaResult.estimated_subtotal_sen,
      currency: "MYR",
      pricing_status: "estimated",
      payment_handled_by: "merchant",
      delivery_fee_sen: null,
      privacy_notice_version: body.privacy_notice_version,
      privacy_consented_at: now,
      marketing_opt_in: body.marketing_opt_in,
      delivery_state: niagaResult.delivery_state,
      merchant_status: niagaResult.merchant_status,
      status_version: niagaResult.status_version,
      customer_visible_note: niagaResult.customer_visible_note,
      last_error_code: null,
      items,
      status_history: [
        {
          status: niagaResult.merchant_status,
          status_version: niagaResult.status_version,
          source: "consumer_submit",
          customer_visible_note: niagaResult.customer_visible_note,
          recorded_at: niagaResult.created_at || now,
        },
      ],
      created_at: niagaResult.created_at || now,
      updated_at: niagaResult.updated_at || now,
    };

    const persisted = await saveNewInquiry(record, guestAccessToken, requestBodyHash);

    return NextResponse.json(
      {
        inquiry: toPublicInquiryStatus(persisted),
        guest_access_token: guestAccessToken,
      },
      { status: niagaResult.http_status }
    );
  } catch {
    return errorEnvelope(500, "INTERNAL_ERROR", "Unable to process inquiry.", { retryable: true });
  }
}
