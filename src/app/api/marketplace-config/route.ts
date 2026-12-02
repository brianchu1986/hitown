import { NextRequest, NextResponse } from "next/server";
import { computeCatalogEtag } from "@/lib/catalog";
import { getMarketplaceConfig } from "@/lib/marketplace-config";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  const config = await getMarketplaceConfig({ forceRefresh });
  const etag =
    config.etag ||
    computeCatalogEtag({
      configVersion: config.config_version,
      states: config.states,
      towns: config.towns,
      categories: config.categories,
      freePlanOffer: config.free_plan_offer ?? null,
      compatibility: config.compatibility ?? null,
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

  const publicConfig = {
    config_version: config.config_version,
    source: config.source,
    authoritative: config.authoritative,
    is_expired: Boolean(config.is_expired),
    etag: config.etag,
    updated_at: config.updated_at,
    last_validated_at: config.last_validated_at,
    states: config.states,
    towns: config.towns,
    categories: config.categories,
    free_plan_offer: config.free_plan_offer ?? null,
    compatibility: config.compatibility ?? null,
  };

  return NextResponse.json(publicConfig, {
    headers: {
      ETag: etag,
      "Cache-Control": "private, max-age=0, must-revalidate",
    },
  });
}
