"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CalendarDays, Clock, MapPin, Tag } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { formatEventDateTimeMYT, formatEventFeeDisplay } from "@/lib/events-shared";
import { pickLocalized } from "@/lib/i18n";
import type { EventRankingTier, RankedCommunityEvent } from "@/types/hitown";

function getTierBadgeStyle(tier: EventRankingTier): string {
  switch (tier) {
    case "happening_now":
      return "bg-[#FF6500] text-white";
    case "today":
      return "bg-[#FFC400] text-[#003D2B]";
    case "tomorrow":
      return "bg-[#003D2B] text-white";
    case "this_weekend":
      return "bg-[#E8F3EC] text-[#003D2B] border border-[#003D2B]/15";
    default:
      return "bg-[#FFF7E8] text-[#003D2B] border border-[#003D2B]/12";
  }
}

interface EventCardProps {
  event: RankedCommunityEvent;
  /** Compact horizontal card styling for the mobile Home swipe row */
  compact?: boolean;
}

export function EventCard({ event, compact = false }: EventCardProps) {
  const { locale, t } = useApp();
  const [imageError, setImageError] = useState(false);
  const title = pickLocalized(event.title, locale);
  const dt = formatEventDateTimeMYT(event.starts_at, event.ends_at, locale);
  const fee = formatEventFeeDisplay(event.participation_fee_sen, {
    free: t.events.feeFree,
    unspecified: t.events.feeNotSpecified,
  });
  const tierLabel = t.events.rankingTiers[event.ranking_tier];
  const categoryLabel = t.events.categories[event.category];

  return (
    <Link
      href={`/events/${encodeURIComponent(event.event_id)}`}
      data-testid={`event-card-${event.event_id}`}
      className={`group flex flex-col overflow-hidden rounded-3xl bg-white border border-[#003D2B]/10 shadow-[0_6px_22px_rgba(0,61,43,0.06)] hover:border-[#FF6500]/45 hover:shadow-[0_10px_28px_rgba(0,61,43,0.10)] transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] ${
        compact ? "w-[272px] shrink-0 snap-start md:w-auto" : "w-full"
      }`}
    >
      {/* Cover Image or Warm Branded Fallback */}
      <div className="relative h-36 sm:h-40 w-full overflow-hidden bg-gradient-to-br from-[#003D2B] via-[#0B5540] to-[#286E70]">
        {event.cover_image_url && !imageError ? (
          <img
            src={event.cover_image_url}
            alt={title}
            loading="lazy"
            decoding="async"
            onError={() => setImageError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:transform-none"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[#FFF7E8]/85 px-4 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFC400]/20 text-[#FFC400]">
              <CalendarDays className="h-6 w-6" />
            </div>
            <span className="text-[11px] font-bold tracking-wide uppercase text-[#FFF7E8]/80">
              {categoryLabel}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 to-transparent" />

        {/* Top-left Ranking Tier Badge */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold shadow-xs ${getTierBadgeStyle(
              event.ranking_tier
            )}`}
          >
            {event.ranking_tier === "happening_now" && (
              <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
            )}
            {tierLabel}
          </span>
          {event.is_multi_day && (
            <span className="inline-flex items-center rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B] shadow-xs">
              {t.events.multiDayBadge}
            </span>
          )}
        </div>

        {/* Bottom-right Category Pill */}
        <span className="absolute bottom-2.5 right-2.5 inline-flex items-center rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B] shadow-xs">
          {categoryLabel}
        </span>
      </div>

      {/* Card Content */}
      <div className="flex flex-1 flex-col justify-between p-3.5 sm:p-4 space-y-2.5">
        <div className="space-y-1.5">
          <h3 className="text-sm sm:text-[15px] font-extrabold text-[#003D2B] leading-snug line-clamp-2 group-hover:text-[#FF6500] transition-colors motion-reduce:transition-none">
            {title}
          </h3>

          <div className="flex items-start gap-1.5 text-[11px] font-semibold text-[#003D2B]/85">
            <Clock className="h-3.5 w-3.5 text-[#FF6500] shrink-0 mt-0.5" />
            <span className="line-clamp-1">{dt.compactLabel}</span>
          </div>

          <div className="flex items-start gap-1.5 text-[11px] font-medium text-[#667085]">
            <MapPin className="h-3.5 w-3.5 text-[#003D2B]/60 shrink-0 mt-0.5" />
            <span className="line-clamp-1">{event.venue.name}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#003D2B]/8">
          <span className="truncate text-[11px] font-semibold text-[#667085]">
            {event.organizer_name}
          </span>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
              fee.kind === "free"
                ? "bg-[#E8F3EC] text-[#003D2B]"
                : fee.kind === "paid"
                ? "bg-[#FFF7E8] text-[#FF6500] border border-[#FF6500]/20"
                : "bg-[#F4F5F6] text-[#667085]"
            }`}
          >
            <Tag className="h-3 w-3" />
            {fee.label}
          </span>
        </div>
      </div>
    </Link>
  );
}
