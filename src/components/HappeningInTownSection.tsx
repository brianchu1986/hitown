"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { EventCard } from "@/components/EventCard";
import { getNextRankingBoundaryMs, rankUpcomingEvents } from "@/lib/events-shared";
import type { CommunityEvent } from "@/types/hitown";

interface HappeningInTownSectionProps {
  townName: string;
  events: CommunityEvent[];
  eventsEnabled: boolean;
  previewMode?: boolean;
}

/**
 * Homepage "Happening in Town" discovery shelf:
 * - Placed immediately below the main search bar and above Ask Hi!Town AI & Explore your town.
 * - Re-evaluates Malaysia-local ranking (`Asia/Kuala_Lumpur`) at exact event/midnight time boundaries
 *   and on app resume (`visibilitychange` / `focus`).
 * - Collapses cleanly (renders null) when `events_activities` is disabled OR 0 eligible events exist.
 * - Horizontal swipeable cards on mobile; clean responsive grid on tablet/desktop; NO auto-sliding.
 */
export function HappeningInTownSection({
  townName,
  events,
  eventsEnabled,
  previewMode = false,
}: HappeningInTownSectionProps) {
  const { t } = useApp();
  const [clockMs, setClockMs] = useState<number>(() => Date.now());

  // Re-evaluate ranking deterministically at Malaysia time boundaries & on app resume
  useEffect(() => {
    if (!eventsEnabled || events.length === 0) return;

    const refreshClock = () => setClockMs(Date.now());
    const nextBoundary = getNextRankingBoundaryMs(events, clockMs);
    const delayMs = Math.max(1_000, Math.min(nextBoundary - Date.now() + 250, 60 * 60 * 1000));
    const timer = window.setTimeout(refreshClock, delayMs);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshClock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", refreshClock);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", refreshClock);
    };
  }, [eventsEnabled, events, clockMs]);

  const rankedEvents = useMemo(
    () => (eventsEnabled ? rankUpcomingEvents(events, clockMs).slice(0, 6) : []),
    [eventsEnabled, events, clockMs]
  );

  // Strict conditional visibility: collapse completely when disabled or 0 eligible upcoming events
  if (!eventsEnabled || rankedEvents.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="happening-in-town-heading"
      data-testid="happening-in-town-section"
      className="space-y-3"
    >
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2
              id="happening-in-town-heading"
              className="text-base sm:text-lg font-extrabold text-[#003D2B] flex items-center gap-1.5"
            >
              <CalendarDays className="h-4.5 w-4.5 text-[#FF6500]" />
              <span>{t.events.happeningInTownTitle}</span>
            </h2>
            {previewMode && (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FFC400]/30 px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                {t.events.devPreviewBadge}
              </span>
            )}
          </div>
          <p className="text-xs text-[#667085] mt-0.5">
            {t.events.happeningInTownSubtitle(townName)}
          </p>
        </div>

        <Link
          href="/events"
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1 text-xs font-extrabold text-[#FF6500] hover:underline"
        >
          <span>{t.events.seeAllEvents}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Swipeable horizontal cards on mobile (no auto-sliding); responsive grid on tablet/desktop */}
      <div className="-mx-4 flex gap-3.5 overflow-x-auto px-4 pb-2 no-scrollbar snap-x snap-mandatory md:mx-0 md:px-0 md:grid md:grid-cols-2 lg:grid-cols-3 md:overflow-visible">
        {rankedEvents.map((ev) => (
          <EventCard key={ev.event_id} event={ev} compact />
        ))}
      </div>
    </section>
  );
}
