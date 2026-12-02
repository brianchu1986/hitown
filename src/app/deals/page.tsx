import React from "react";
import { DealsClient } from "@/components/DealsClient";
import { getCatalogData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function DealsPage() {
  const catalog = await getCatalogData({ townId: "batu_pahat" });
  const dealProducts = catalog.products.filter((p) => p.is_deal);

  return (
    <DealsClient
      states={catalog.states}
      towns={catalog.towns}
      categories={catalog.categories}
      dealProducts={dealProducts}
      merchantCards={catalog.merchantCards}
      initialCompatibility={catalog.compatibility ?? null}
      initialLiveSyncError={catalog.liveSyncError}
    />
  );
}
