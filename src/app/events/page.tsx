import React from "react";
import type { Metadata } from "next";
import { EventsDirectoryClient } from "@/components/EventsDirectoryClient";
import {
  isEventsDevPreviewEnabled,
  maybeAppendDevPreviewEventsCategory,
  searchEvents,
} from "@/lib/events";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import { sortMarketplaceCategoriesWithEventsLast } from "@/lib/marketplace-categories";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const config = await getMarketplaceConfig();
  const preview = isEventsDevPreviewEnabled();
  const hasEvents = config.categories.some(
    (c) => (c.id === "events_activities" || c.id === "events-activities") && c.is_active !== false
  );

  if (!hasEvents || preview) {
    return {
      title: "Community Events — Hi!Town",
      robots: { index: false, follow: false },
    };
  }

  return {
    title: "Community Events — Hi!Town",
    description:
      "Discover genuine community activities, local markets, festivals, workshops and public events reviewed by Hi!Town.",
  };
}

export default async function EventsPage() {
  const config = await getMarketplaceConfig();
  const effectiveCategories = sortMarketplaceCategoriesWithEventsLast(
    maybeAppendDevPreviewEventsCategory(config.categories)
  );
  const initialTownId = "batu_pahat";
  const result = await searchEvents({
    townId: initialTownId,
    limit: 20,
    configOverride: config,
  });

  return (
    <EventsDirectoryClient
      initialStates={config.states}
      initialTowns={config.towns}
      initialCategories={effectiveCategories}
      initialCompatibility={config.compatibility ?? null}
      initialEventsEnabled={result.enabled}
      initialPreviewMode={result.previewMode}
      initialTownId={initialTownId}
      initialEvents={result.enabled ? result.events : []}
      initialNextCursor={result.enabled ? result.nextCursor : null}
      initialErrorKind={result.errorKind}
    />
  );
}
