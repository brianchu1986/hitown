import React from "react";
import { HomeClient } from "@/components/HomeClient";
import { getCatalogData } from "@/lib/catalog";
import {
  isEventsDevPreviewEnabled,
  maybeAppendDevPreviewEventsCategory,
  searchEvents,
} from "@/lib/events";
import { sortMarketplaceCategoriesWithEventsLast } from "@/lib/marketplace-categories";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const catalog = await getCatalogData({ townId: "batu_pahat" });
  const effectiveCategories = sortMarketplaceCategoriesWithEventsLast(
    maybeAppendDevPreviewEventsCategory(catalog.categories)
  );
  const eventsRes = await searchEvents({
    townId: "batu_pahat",
    sweepAll: true,
    limit: 20,
  });

  return (
    <HomeClient
      states={catalog.states}
      towns={catalog.towns}
      categories={effectiveCategories}
      collections={catalog.collections}
      merchantCards={catalog.merchantCards}
      products={catalog.products}
      initialEvents={eventsRes.enabled ? eventsRes.events : []}
      initialEventsEnabled={eventsRes.enabled}
      initialEventsPreviewMode={eventsRes.previewMode && isEventsDevPreviewEnabled()}
      freePlanOffer={catalog.freePlanOffer}
      compatibility={catalog.compatibility ?? null}
      source={catalog.source}
      initialLiveSyncError={catalog.liveSyncError}
    />
  );
}
