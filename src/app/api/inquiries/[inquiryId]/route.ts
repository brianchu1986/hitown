import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  applyInquiryStatusUpdate,
  DurablePersistenceError,
  getAuthorizedInquiry,
  toPublicInquiryStatus,
} from "@/lib/inquiry-store";
import { isLiveMode, niagaGetInquiryStatus } from "@/lib/niaga-client";
import type { MerchantInquiryStatus } from "@/types/hitown";

const DEMO_FLOW: Array<{ status: MerchantInquiryStatus; note: string }> = [
  {
    status: "contacted",
    note: "Hi! We got your request and are checking your items now. Will WhatsApp you shortly.",
  },
  {
    status: "confirmed",
    note: "Confirmed! Your items will be freshly prepared for your requested slot. Pay directly upon collection.",
  },
  {
    status: "completed",
    note: "Thank you for supporting local in Batu Pahat! See you again soon.",
  },
];

function errorEnvelope(status: number, code: string, message: string, retryable = false) {
  const requestId = `req_${crypto.randomBytes(8).toString("hex")}`;
  return NextResponse.json(
    {
      error: { code, message, retryable },
      error_code: code,
      request_id: requestId,
    },
    { status, headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } }
  );
}

/**
 * GET /api/inquiries/:inquiryId
 * Polls live Niaga AI status via hitown-edge-gateway (`GET /v1/hitown/inquiries/{hitown_inquiry_id}/status`)
 * and returns sanitized PublicInquiryStatus (NEVER includes consumer name, phone, or private notes).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ inquiryId: string }> }
) {
  const { inquiryId } = await context.params;
  const { searchParams } = new URL(request.url);
  const token =
    request.headers.get("x-guest-access-token") || searchParams.get("token") || "";

  if (!token || token.length < 32) {
    return errorEnvelope(401, "UNAUTHORIZED_TOKEN", "Missing or invalid guest access token.");
  }

  const auth = await getAuthorizedInquiry(inquiryId, token);
  if (auth.status === "storage_error") {
    return errorEnvelope(
      503,
      "TEMPORARILY_UNAVAILABLE",
      "Inquiry storage is temporarily unavailable. Please try again shortly.",
      true
    );
  }
  if (auth.status === "not_found") {
    return errorEnvelope(404, "INQUIRY_NOT_FOUND", "Inquiry not found.");
  }
  if (auth.status === "unauthorized") {
    return errorEnvelope(403, "UNAUTHORIZED_TOKEN", "Invalid guest access token.");
  }

  let inquiry = auth.inquiry;
  const live = isLiveMode();

  try {
    const demoAdvance = !live && searchParams.get("demo_advance") === "1";
    if (demoAdvance) {
      const order: MerchantInquiryStatus[] = ["submitted", "contacted", "confirmed", "completed"];
      const idx = order.indexOf(inquiry.merchant_status);
      if (idx >= 0 && idx < DEMO_FLOW.length) {
        const nextStep = DEMO_FLOW[idx];
        const updated = await applyInquiryStatusUpdate({
          hitownInquiryId: inquiry.hitown_inquiry_id,
          merchantStatus: nextStep.status,
          statusVersion: inquiry.status_version + 1,
          customerVisibleNote: nextStep.note,
          deliveryState: "delivered",
          source: "niaga_sync",
        });
        if (updated.outcome === "applied" && updated.inquiry) {
          inquiry = updated.inquiry;
        }
      }
    } else {
      const remote = await niagaGetInquiryStatus(inquiry.hitown_inquiry_id);
      const needsDeliveryRecovery =
        remote !== null &&
        inquiry.delivery_state !== "delivered" &&
        remote.status_version >= inquiry.status_version;
      const hasNewerVersion = remote !== null && remote.status_version > inquiry.status_version;

      if (remote && (hasNewerVersion || needsDeliveryRecovery)) {
        const updated = await applyInquiryStatusUpdate({
          hitownInquiryId: inquiry.hitown_inquiry_id,
          niagaInquiryId: remote.niaga_inquiry_id,
          merchantStatus: remote.status,
          statusVersion: remote.status_version,
          customerVisibleNote: remote.customer_visible_note,
          deliveryState: "delivered",
          source: needsDeliveryRecovery ? "system_recovery" : "niaga_sync",
        });
        if (updated.outcome === "applied" && updated.inquiry) {
          inquiry = updated.inquiry;
        }
      }
    }
  } catch (err) {
    if (err instanceof DurablePersistenceError) {
      return errorEnvelope(
        503,
        "TEMPORARILY_UNAVAILABLE",
        "Unable to persist updated inquiry status right now. Please try again shortly.",
        true
      );
    }
    throw err;
  }

  return NextResponse.json(
    {
      inquiry: toPublicInquiryStatus(inquiry),
      mode: live ? "live" : "mock",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
