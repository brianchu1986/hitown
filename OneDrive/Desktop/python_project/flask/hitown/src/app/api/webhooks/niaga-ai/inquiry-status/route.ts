import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { applyInquiryStatusUpdate } from "@/lib/inquiry-store";
import { verifyNiagaWebhookSignature } from "@/lib/niaga-client";

const webhookSchema = z.object({
  event_id: z.string().min(1),
  event_type: z.literal("inquiry.status_updated"),
  hitown_inquiry_id: z.string().optional(),
  niaga_inquiry_id: z.string().optional(),
  merchant_status: z.enum([
    "submitted",
    "contacted",
    "confirmed",
    "completed",
    "cancelled",
    "expired",
  ]),
  status_version: z.number().int().min(1),
  customer_visible_note: z.string().max(500).nullable().optional(),
  occurred_at: z.string().optional(),
});

/**
 * Signed Webhook Receiver for Niaga AI v1.1
 * POST /api/webhooks/niaga-ai/inquiry-status
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signatureHeader = request.headers.get("X-Niaga-Signature");
  const timestampHeader = request.headers.get("X-Niaga-Timestamp");

  const signatureValid = verifyNiagaWebhookSignature(rawBody, signatureHeader, timestampHeader);
  if (!signatureValid) {
    return NextResponse.json(
      { error: "Invalid webhook signature" },
      { status: 401 }
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON body" }, { status: 400 });
  }

  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success || (!parsed.data.hitown_inquiry_id && !parsed.data.niaga_inquiry_id)) {
    return NextResponse.json(
      { error: "Invalid webhook payload", details: parsed.success ? null : parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const result = await applyInquiryStatusUpdate({
    hitownInquiryId: data.hitown_inquiry_id,
    niagaInquiryId: data.niaga_inquiry_id,
    merchantStatus: data.merchant_status,
    statusVersion: data.status_version,
    customerVisibleNote: data.customer_visible_note,
    deliveryState: "delivered",
    source: "niaga_webhook",
    eventId: data.event_id,
    rawPayload: data as unknown as Record<string, unknown>,
    signatureValid: true,
  });

  return NextResponse.json({
    received: true,
    applied: result.applied,
    reason: result.reason || null,
  });
}
