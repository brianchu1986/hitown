import React, { Suspense } from "react";
import { ExploreClient } from "@/components/ExploreClient";
import { getCatalogData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function ExplorePage() {
  const catalog = await getCatalogData({ townId: "batu-pahat" });

  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#FFF7E8]" />}>
      <ExploreClient
        initialTowns={catalog.towns}
        initialCategories={catalog.categories}
        initialMerchantCards={catalog.merchantCards}
        initialProducts={catalog.products}
      />
    </Suspense>
  );
}
