import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getOutletCatalog } from "@/lib/catalog";
import { PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import {
  generateGuestAccessToken,
  getAuthorizedInquiry,
  getExistingByIdempotencyKey,
  saveNewInquiry,
} from "@/lib/inquiry-store";
import { niagaSubmitInquiry } from "@/lib/niaga-client";
import type { InquiryItemRecord, InquiryRecord } from "@/types/hitown";

const selectedOptionSchema = z.object({
  group_id: z.string().min(1),
  group_name: z.string().min(1),
  option_id: z.string().min(1),
  option_name: z.string().min(1),
  price_delta_sen: z.number().int(),
});

const inquiryPayloadSchema = z.object({
  hitown_inquiry_id: z.string().min(8).max(80),
  idempotency_key: z.string().uuid(),
  merchant_id: z.string().min(1),
  outlet_id: z.string().min(1),
  town_id: z.string().min(1),
  customer_name: z.string().trim().min(1).max(100),
  customer_phone_e164: z
    .string()
    .trim()
    .regex(/^\+601\d{8,9}$/, "Invalid Malaysian mobile number (+601XXXXXXXX)"),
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
        product_id: z.string().min(1),
        product_name_snapshot: z.string().min(1),
        unit_price_sen: z.number().int().min(0),
        quantity: z.number().int().min(1).max(50),
        selected_options: z.array(selectedOptionSchema).default([]),
        item_note: z.string().trim().max(200).optional(),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const headerIdempotencyKey = request.headers.get("Idempotency-Key");
    if (headerIdempotencyKey && !raw.idempotency_key) {
      raw.idempotency_key = headerIdempotencyKey;
    }

    const parsed = inquiryPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error_code: "VALIDATION_ERROR",
          message: "Invalid inquiry fields",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const body = parsed.data;

    if (
      body.fulfillment_mode === "merchant_delivery" &&
      (!body.delivery_area_note || body.delivery_area_note.trim().length < 3)
    ) {
      return NextResponse.json(
        { error_code: "VALIDATION_ERROR", message: "Delivery area note is required." },
        { status: 400 }
      );
    }

    // Idempotent replay check
    const existing = getExistingByIdempotencyKey(body.idempotency_key);
    if (existing) {
      const auth = await getAuthorizedInquiry(
        existing.hitown_inquiry_id,
        existing.guest_access_token
      );
      if (auth.status === "ok") {
        return NextResponse.json({
          inquiry: auth.inquiry,
          guest_access_token: existing.guest_access_token,
          idempotent_replay: true,
        });
      }
    }

    const outletCatalog = await getOutletCatalog(body.merchant_id, body.outlet_id);
    if (!outletCatalog) {
      return NextResponse.json(
        { error_code: "MERCHANT_NOT_ACCEPTING", message: "Outlet not found." },
        { status: 404 }
      );
    }

    // Calculate authoritative integer sen subtotal on server
    const items: InquiryItemRecord[] = body.items.map((item) => {
      const optionsDelta = item.selected_options.reduce((sum, opt) => sum + opt.price_delta_sen, 0);
      const lineSubtotalSen = (item.unit_price_sen + optionsDelta) * item.quantity;
      return {
        product_id: item.product_id,
        product_name_snapshot: item.product_name_snapshot,
        unit_price_sen: item.unit_price_sen,
        quantity: item.quantity,
        selected_options: item.selected_options,
        line_subtotal_sen: lineSubtotalSen,
        item_note: item.item_note,
      };
    });

    const estimatedSubtotalSen = items.reduce((sum, item) => sum + item.line_subtotal_sen, 0);

    // Send to Niaga AI v1.1 bridge
    const niagaResult = await niagaSubmitInquiry({
      hitown_inquiry_id: body.hitown_inquiry_id,
      idempotency_key: body.idempotency_key,
      merchant_id: body.merchant_id,
      outlet_id: body.outlet_id,
      town_id: body.town_id,
      customer: {
        name: body.customer_name,
        phone_e164: body.customer_phone_e164,
      },
      fulfillment: {
        mode: body.fulfillment_mode,
        preferred_pickup_time: body.preferred_pickup_time || null,
        delivery_area_note: body.delivery_area_note || null,
      },
      customer_note: body.customer_note || null,
      privacy_notice_version: body.privacy_notice_version,
      estimated_subtotal_sen: estimatedSubtotalSen,
      currency: "MYR",
      items: items.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity,
        expected_unit_price_sen: item.unit_price_sen,
        selected_options: item.selected_options,
        item_note: item.item_note,
      })),
    });

    if (!niagaResult.ok) {
      // If uncertain/timeout, still persist inquiry so consumer can track and contact shop
      if (niagaResult.delivery_state === "delivery_uncertain") {
        const guestToken = generateGuestAccessToken();
        const now = new Date().toISOString();
        const uncertainRecord: InquiryRecord = {
          hitown_inquiry_id: body.hitown_inquiry_id,
          niaga_inquiry_id: null,
          idempotency_key: body.idempotency_key,
          merchant_id: outletCatalog.merchant.id,
          merchant_name: outletCatalog.merchant.merchant_name,
          outlet_id: outletCatalog.outlet.id,
          outlet_name: outletCatalog.outlet.outlet_name,
          town_id: outletCatalog.outlet.town_id,
          contact_channels: outletCatalog.outlet.contact_channels,
          customer_name: body.customer_name,
          customer_phone_e164: body.customer_phone_e164,
          fulfillment_mode: body.fulfillment_mode,
          preferred_pickup_time: body.preferred_pickup_time || null,
          delivery_area_note: body.delivery_area_note || null,
          customer_note: body.customer_note || null,
          estimated_subtotal_sen: estimatedSubtotalSen,
          currency: "MYR",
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
        await saveNewInquiry(uncertainRecord, guestToken);
        return NextResponse.json(
          {
            inquiry: uncertainRecord,
            guest_access_token: guestToken,
          },
          { status: 202 }
        );
      }

      return NextResponse.json(
        {
          error_code: niagaResult.error_code,
          delivery_state: niagaResult.delivery_state,
          message: niagaResult.message,
        },
        { status: niagaResult.http_status }
      );
    }

    const guestAccessToken = generateGuestAccessToken();
    const now = new Date().toISOString();

    const record: InquiryRecord = {
      hitown_inquiry_id: body.hitown_inquiry_id,
      niaga_inquiry_id: niagaResult.niaga_inquiry_id,
      idempotency_key: body.idempotency_key,
      merchant_id: outletCatalog.merchant.id,
      merchant_name: outletCatalog.merchant.merchant_name,
      outlet_id: outletCatalog.outlet.id,
      outlet_name: outletCatalog.outlet.outlet_name,
      town_id: outletCatalog.outlet.town_id,
      contact_channels: outletCatalog.outlet.contact_channels,
      customer_name: body.customer_name,
      customer_phone_e164: body.customer_phone_e164,
      fulfillment_mode: body.fulfillment_mode,
      preferred_pickup_time: body.preferred_pickup_time || null,
      delivery_area_note: body.delivery_area_note || null,
      customer_note: body.customer_note || null,
      estimated_subtotal_sen: estimatedSubtotalSen,
      currency: "MYR",
      privacy_notice_version: body.privacy_notice_version,
      privacy_consented_at: now,
      marketing_opt_in: body.marketing_opt_in,
      delivery_state: niagaResult.delivery_state,
      merchant_status: niagaResult.merchant_status,
      status_version: niagaResult.status_version,
      customer_visible_note: niagaResult.customer_visible_note || null,
      last_error_code: null,
      items,
      status_history: [
        {
          status: niagaResult.merchant_status,
          status_version: niagaResult.status_version,
          source: "consumer_submit",
          customer_visible_note: niagaResult.customer_visible_note || null,
          recorded_at: now,
        },
      ],
      created_at: now,
      updated_at: now,
    };

    await saveNewInquiry(record, guestAccessToken);

    return NextResponse.json(
      {
        inquiry: record,
        guest_access_token: guestAccessToken,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error_code: "INTERNAL_ERROR", message: "Unable to process inquiry" },
      { status: 500 }
    );
  }
}
