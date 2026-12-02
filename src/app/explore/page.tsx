import React, { Suspense } from "react";
import { ExploreClient } from "@/components/ExploreClient";
import { ExplorePageSkeleton } from "@/components/Skeletons";
import { getCatalogData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function ExplorePage() {
  const catalog = await getCatalogData({ townId: "batu_pahat" });

  return (
    <Suspense fallback={<ExplorePageSkeleton />}>
      <ExploreClient
        initialStates={catalog.states}
        initialTowns={catalog.towns}
        initialCategories={catalog.categories}
        initialMerchantCards={catalog.merchantCards}
        initialProducts={catalog.products}
        initialCompatibility={catalog.compatibility ?? null}
        initialLiveSyncError={catalog.liveSyncError}
      />
    </Suspense>
  );
}
