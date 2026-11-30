import { NextRequest, NextResponse } from "next/server";
import { computeCatalogEtag, getCatalogData } from "@/lib/catalog";
import { normalizeTownId } from "@/lib/pricing";
import type { FulfillmentMode } from "@/types/hitown";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const townId = normalizeTownId(
    searchParams.get("town") || searchParams.get("town_id") || "batu_pahat"
  );
  const categoryId = searchParams.get("category") || undefined;
  const fulfillmentRaw = searchParams.get("fulfillment");
  const fulfillmentMode: FulfillmentMode | undefined =
    fulfillmentRaw === "self_pickup" || fulfillmentRaw === "merchant_delivery"
      ? fulfillmentRaw
      : undefined;
  const query = searchParams.get("q") || undefined;
  const onlyDeals = searchParams.get("deals") === "true";
  const forceRefresh = searchParams.get("refresh") === "1";
  const limitRaw = searchParams.get("limit");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;

  const data = await getCatalogData({
    townId,
    categoryId,
    fulfillmentMode,
    query,
    onlyDeals,
    limit: Number.isFinite(limit) ? limit : undefined,
    forceRefresh,
  });

  const etag = computeCatalogEtag({
    townId,
    townStatus: data.townStatus,
    configVersion: data.configVersion,
    source: data.source,
    categories: data.categories,
    merchantCards: data.merchantCards,
    products: data.products,
  });

  const ifNoneMatch = request.headers.get("If-None-Match");
  const normalizedEtag = etag.replace(/^W\//, "");
  const matchesEtag =
    ifNoneMatch &&
    ifNoneMatch
      .split(",")
      .map((tag) => tag.trim().replace(/^W\//, ""))
      .includes(normalizedEtag);
  if (!forceRefresh && matchesEtag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=0, must-revalidate",
      },
    });
  }

  return NextResponse.json(data, {
    headers: {
      ETag: etag,
      "Cache-Control": "private, max-age=0, must-revalidate",
    },
  });
}
