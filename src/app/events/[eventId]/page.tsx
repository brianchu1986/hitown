import React from "react";
import type { Metadata } from "next";
import { EventDetailClient } from "@/components/EventDetailClient";
import {
  getEventDetails,
  maybeAppendDevPreviewEventsCategory,
} from "@/lib/events";
import { buildFactualEventJsonLd } from "@/lib/events-shared";
import { getMarketplaceConfig } from "@/lib/marketplace-config";
import { sortMarketplaceCategoriesWithEventsLast } from "@/lib/marketplace-categories";

export const dynamic = "force-dynamic";

const DEFAULT_APP_URL = "https://hitown-pwa.brianchu1986.workers.dev";

function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, "");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ eventId: string }>;
}): Promise<Metadata> {
  const { eventId } = await params;
  const config = await getMarketplaceConfig();
  const res = await getEventDetails({ eventId, configOverride: config });

  // Emit factual Event SEO metadata ONLY for eligible public live event pages (never disabled/unavailable/preview)
  if (res.status !== "ok" || !res.event || res.previewMode) {
    return {
      title: "Community Event — Hi!Town",
      robots: { index: false, follow: false },
    };
  }

  const title = res.event.title.en || res.event.title.bm || res.event.title.zh;
  const desc = res.event.description.en || res.event.description.bm || res.event.description.zh;
  const townName = res.town?.name.en || res.event.town_id;
  const canonical = `${getAppBaseUrl()}/events/${encodeURIComponent(res.event.event_id)}`;

  return {
    title: `${title} — ${townName} | Hi!Town`,
    description: desc.slice(0, 160),
    alternates: { canonical },
    openGraph: {
      title: `${title} — ${townName} | Hi!Town`,
      description: desc.slice(0, 160),
      url: canonical,
      type: "website",
      ...(res.event.cover_image_url && res.event.cover_image_url.startsWith("https://")
        ? { images: [{ url: res.event.cover_image_url }] }
        : {}),
    },
  };
}

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const config = await getMarketplaceConfig();
  const effectiveCategories = sortMarketplaceCategoriesWithEventsLast(
    maybeAppendDevPreviewEventsCategory(config.categories)
  );
  const res = await getEventDetails({ eventId, configOverride: config });

  const canonicalUrl = `${getAppBaseUrl()}/events/${encodeURIComponent(eventId)}`;
  // Emit factual schema.org Event JSON-LD ONLY for eligible live public event pages when required fields exist
  const jsonLd =
    res.status === "ok" && res.event && !res.previewMode
      ? buildFactualEventJsonLd(res.event, canonicalUrl)
      : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <EventDetailClient
        states={config.states}
        towns={config.towns}
        categories={effectiveCategories}
        compatibility={config.compatibility ?? null}
        status={res.status}
        previewMode={res.previewMode}
        event={res.event}
        eventTown={res.town}
      />
    </>
  );
}
