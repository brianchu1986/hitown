import { NextRequest, NextResponse } from "next/server";
import { getCatalogData } from "@/lib/catalog";
import type { FulfillmentMode } from "@/types/hitown";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const townId = searchParams.get("town_id") || "batu-pahat";
  const categoryId = searchParams.get("category") || undefined;
  const fulfillmentRaw = searchParams.get("fulfillment");
  const fulfillmentMode: FulfillmentMode | undefined =
    fulfillmentRaw === "self_pickup" || fulfillmentRaw === "merchant_delivery"
      ? fulfillmentRaw
      : undefined;
  const query = searchParams.get("q") || undefined;
  const onlyDeals = searchParams.get("deals") === "true";

  const data = await getCatalogData({
    townId,
    categoryId,
    fulfillmentMode,
    query,
    onlyDeals,
  });

  return NextResponse.json(data);
}
