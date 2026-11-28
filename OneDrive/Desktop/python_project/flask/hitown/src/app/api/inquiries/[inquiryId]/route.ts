import { NextRequest, NextResponse } from "next/server";
import { applyInquiryStatusUpdate, getAuthorizedInquiry } from "@/lib/inquiry-store";
import { niagaGetInquiryStatus } from "@/lib/niaga-client";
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ inquiryId: string }> }
) {
  const { inquiryId } = await context.params;
  const { searchParams } = new URL(request.url);
  const token =
    request.headers.get("x-guest-access-token") || searchParams.get("token") || "";

  if (!token || token.length < 32) {
    return NextResponse.json(
      { error_code: "UNAUTHORIZED_TOKEN", message: "Missing or invalid guest access token." },
      { status: 401 }
    );
  }

  const auth = await getAuthorizedInquiry(inquiryId, token);
  if (auth.status === "not_found") {
    return NextResponse.json(
      { error_code: "INQUIRY_NOT_FOUND", message: "Inquiry not found." },
      { status: 404 }
    );
  }
  if (auth.status === "unauthorized") {
    return NextResponse.json(
      { error_code: "UNAUTHORIZED_TOKEN", message: "Invalid guest access token." },
      { status: 403 }
    );
  }

  let inquiry = auth.inquiry;

  // Optional mock-mode demo status simulation so reviewers can test live Niaga AI status updates
  const demoAdvance =
    searchParams.get("demo_advance") === "1" && process.env.NIAGA_AI_MODE !== "live";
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
        source: "niaga_webhook",
      });
      if (updated.applied && updated.inquiry) {
        inquiry = updated.inquiry;
      }
    }
  } else if (inquiry.niaga_inquiry_id) {
    // Sync from Niaga AI if newer status_version exists
    const remote = await niagaGetInquiryStatus(inquiry.niaga_inquiry_id);
    if (remote && remote.status_version > inquiry.status_version) {
      const updated = await applyInquiryStatusUpdate({
        hitownInquiryId: inquiry.hitown_inquiry_id,
        merchantStatus: remote.merchant_status,
        statusVersion: remote.status_version,
        customerVisibleNote: remote.customer_visible_note,
        deliveryState: "delivered",
        source: "niaga_sync",
      });
      if (updated.applied && updated.inquiry) {
        inquiry = updated.inquiry;
      }
    }
  }

  return NextResponse.json({ inquiry });
}
