import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { applyInquiryStatusUpdate, DurablePersistenceError } from "@/lib/inquiry-store";

const MAX_WEBHOOK_BODY_BYTES = 4 * 1024; // 4 KiB

const webhookSchema = z.object({
  schema_version: z.literal("1.1").optional(),
  event_id: z.string().min(1).max(80),
  event_type: z.literal("inquiry.status_updated"),
  hitown_inquiry_id: z.string().min(1).max(80).optional(),
  niaga_inquiry_id: z.string().min(1).max(80).optional(),
  merchant_id: z.string().min(1).max(80).optional(),
  outlet_id: z.string().min(1).max(80).optional(),
  status: z
    .enum(["submitted", "contacted", "confirmed", "completed", "cancelled", "expired"])
    .optional(),
  merchant_status: z
    .enum(["submitted", "contacted", "confirmed", "completed", "cancelled", "expired"])
    .optional(),
  status_version: z.number().int().min(1),
  customer_visible_note: z.string().max(120).nullable().optional(),
  reason_code: z
    .enum(["merchant_cancelled", "customer_requested", "expired_unconfirmed"])
    .nullable()
    .optional(),
  updated_at: z.string().optional(),
});

function errorEnvelope(status: number, code: string, message: string, retryable = false) {
  const requestId = `req_${crypto.randomBytes(8).toString("hex")}`;
  return NextResponse.json(
    {
      error: { code, message, retryable },
      request_id: requestId,
    },
    { status, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
  );
}

function verifyInternalGatewayToken(authHeader: string | null): boolean {
  const expected = process.env.HITOWN_INTERNAL_WEBHOOK_TOKEN;
  if (!expected || !authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const provided = authHeader.slice("Bearer ".length).trim();
  const a = crypto.createHash("sha256").update(expected).digest();
  const b = crypto.createHash("sha256").update(provided).digest();
  return expected.length === provided.length && crypto.timingSafeEqual(a, b);
}

/**
 * Internal Webhook Sync Receiver for Hi!Town
 * POST /api/webhooks/niaga-ai/inquiry-status
 *
 * Kept disabled while status polling is active (`HITOWN_WEBHOOKS_ENABLED !== "true"`).
 * When enabled, only accepts pre-verified forwards from hitown-edge-gateway carrying
 * `Authorization: Bearer <HITOWN_INTERNAL_WEBHOOK_TOKEN>` (HMAC verification is handled by the Worker).
 */
export async function POST(request: NextRequest) {
  if (process.env.HITOWN_WEBHOOKS_ENABLED !== "true") {
    return errorEnvelope(
      503,
      "INTEGRATION_DISABLED",
      "Webhook delivery is disabled; status reconciliation uses polling.",
      false
    );
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (contentType.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return errorEnvelope(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json.");
  }

  const rawBuffer = Buffer.from(await request.arrayBuffer());
  if (rawBuffer.byteLength > MAX_WEBHOOK_BODY_BYTES) {
    return errorEnvelope(413, "PAYLOAD_TOO_LARGE", "Webhook payload exceeds 4 KiB limit.");
  }

  if (!verifyInternalGatewayToken(request.headers.get("Authorization"))) {
    return errorEnvelope(401, "INVALID_AUTHENTICATION", "Unauthorized webhook forwarder.");
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBuffer.toString("utf8"));
  } catch {
    return errorEnvelope(400, "INVALID_REQUEST", "Malformed JSON body.");
  }

  const parsed = webhookSchema.safeParse(json);
  const nextStatus = parsed.success ? parsed.data.status || parsed.data.merchant_status : undefined;
  if (
    !parsed.success ||
    !nextStatus ||
    (!parsed.data.hitown_inquiry_id && !parsed.data.niaga_inquiry_id)
  ) {
    return errorEnvelope(400, "INVALID_REQUEST", "Invalid webhook payload.");
  }

  const data = parsed.data;
  const headerEventId = request.headers.get("X-Event-Id");
  if (headerEventId && headerEventId !== data.event_id) {
    return errorEnvelope(400, "INVALID_REQUEST", "X-Event-Id does not match payload event_id.");
  }

  let result;
  try {
    result = await applyInquiryStatusUpdate({
      hitownInquiryId: data.hitown_inquiry_id,
      niagaInquiryId: data.niaga_inquiry_id,
      merchantStatus: nextStatus,
      statusVersion: data.status_version,
      customerVisibleNote: data.customer_visible_note,
      deliveryState: "delivered",
      source: "niaga_webhook",
      eventId: data.event_id,
      rawPayload: data as unknown as Record<string, unknown>,
      signatureValid: true,
    });
  } catch (err) {
    if (err instanceof DurablePersistenceError) {
      return errorEnvelope(
        503,
        "TEMPORARILY_UNAVAILABLE",
        "Durable inquiry storage temporarily unavailable.",
        true
      );
    }
    throw err;
  }

  if (result.outcome === "staged_unknown") {
    return NextResponse.json(
      { accepted: true, staged: true, event_id: data.event_id },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  }

  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
