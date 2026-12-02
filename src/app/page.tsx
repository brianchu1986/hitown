import React from "react";
import { HomeClient } from "@/components/HomeClient";
import { getCatalogData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const catalog = await getCatalogData({ townId: "batu_pahat" });

  return (
    <HomeClient
      states={catalog.states}
      towns={catalog.towns}
      categories={catalog.categories}
      collections={catalog.collections}
      merchantCards={catalog.merchantCards}
      products={catalog.products}
      freePlanOffer={catalog.freePlanOffer}
      compatibility={catalog.compatibility ?? null}
      source={catalog.source}
      initialLiveSyncError={catalog.liveSyncError}
    />
  );
}
