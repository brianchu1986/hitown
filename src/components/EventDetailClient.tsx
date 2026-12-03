"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Accessibility,
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarDays,
  Check,
  Clock,
  ExternalLink,
  Flag,
  Info,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Share2,
  Tag,
  UserRound,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TopHeader } from "@/components/TopHeader";
import {
  buildEventDirectionsUrl,
  buildEventTelUrl,
  buildEventWhatsAppUrl,
  classifyEventRanking,
  formatEventDateTimeMYT,
  formatEventFeeDisplay,
  getNextRankingBoundaryMs,
  resolveVerifiedEventLinks,
} from "@/lib/events-shared";
import { pickLocalized } from "@/lib/i18n";
import type {
  Category,
  CommunityEvent,
  MalaysiaState,
  MarketplaceCompatibility,
  Town,
} from "@/types/hitown";

interface EventDetailClientProps {
  states?: MalaysiaState[];
  towns: Town[];
  categories: Category[];
  compatibility?: MarketplaceCompatibility | null;
  status: "ok" | "disabled" | "not_found" | "error";
  previewMode?: boolean;
  event: CommunityEvent | null;
  eventTown: Town | null;
}

export function EventDetailClient({
  states,
  towns,
  categories,
  compatibility,
  status,
  previewMode = false,
  event,
  eventTown,
}: EventDetailClientProps) {
  const { locale, t, syncMarketplaceMeta } = useApp();
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [copiedLink, setCopiedLink] = useState(false);
  const [coverError, setCoverError] = useState(false);

  useEffect(() => {
    syncMarketplaceMeta({
      states,
      towns,
      categories,
      compatibility,
    });
  }, [states, towns, categories, compatibility, syncMarketplaceMeta]);

  // Re-evaluate live event status (Happening Now / Upcoming / Ended) at exact boundaries & on resume
  useEffect(() => {
    if (!event) return;
    const tick = () => setClockMs(Date.now());
    const nextBoundary = getNextRankingBoundaryMs([event], clockMs);
    const delayMs = Math.max(1_000, Math.min(nextBoundary - Date.now() + 250, 60 * 60 * 1000));
    const timer = window.setTimeout(tick, delayMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", tick);
    };
  }, [event, clockMs]);

  const externalLinks = useMemo(
    () =>
      resolveVerifiedEventLinks({
        locale,
        townId: eventTown?.id || event?.town_id,
        stateSlug: eventTown?.state_slug,
        towns,
      }),
    [locale, eventTown?.id, eventTown?.state_slug, event?.town_id, towns]
  );

  const handleShare = async () => {
    if (!event || typeof window === "undefined") return;
    const url = window.location.href;
    const title = pickLocalized(event.title, locale);

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // User cancelled or native share unsupported -> fall back to copy link
      }
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(url);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2400);
      }
    } catch {
      // Ignore clipboard write failure in restricted contexts
    }
  };

  if (status === "disabled") {
    return (
      <div className="min-h-dvh bg-[#FFF7E8]">
        <TopHeader surface="white" towns={towns} />
        <div className="mx-auto max-w-xl px-4 py-10">
          <section
            data-testid="event-detail-disabled"
            className="rounded-3xl bg-white border border-[#003D2B]/10 p-7 sm:p-8 text-center shadow-[0_8px_28px_rgba(0,61,43,0.06)] space-y-3"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
              <CalendarDays className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold text-[#003D2B]">{t.events.disabledTitle}</h1>
            <p className="text-xs sm:text-sm text-[#667085] leading-relaxed">
              {t.events.disabledBody}
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-2xl px-5 py-2.5 text-xs font-extrabold btn-tactile-orange"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t.events.backToHome}</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (status !== "ok" || !event) {
    return (
      <div className="min-h-dvh bg-[#FFF7E8]">
        <TopHeader surface="white" towns={towns} />
        <div className="mx-auto max-w-xl px-4 py-10">
          <section
            data-testid="event-detail-unavailable"
            className="rounded-3xl bg-white border border-[#003D2B]/10 p-7 sm:p-8 text-center shadow-[0_8px_28px_rgba(0,61,43,0.06)] space-y-3"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500]">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-extrabold text-[#003D2B]">
              {status === "error" ? t.events.errorTitle : t.events.unavailableTitle}
            </h1>
            <p className="text-xs sm:text-sm text-[#667085] leading-relaxed">
              {status === "error" ? t.events.errorBody : t.events.unavailableBody}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/events"
                className="inline-flex items-center gap-1.5 rounded-2xl px-5 py-2.5 text-xs font-extrabold btn-tactile-orange"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t.events.backToEvents}</span>
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
              >
                <span>{t.events.backToHome}</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const title = pickLocalized(event.title, locale);
  const description = pickLocalized(event.description, locale);
  const accessibilityText = event.accessibility ? pickLocalized(event.accessibility, locale) : "";
  const facilitiesText = event.nearby_facilities
    ? pickLocalized(event.nearby_facilities, locale)
    : "";
  const townLabel = eventTown ? pickLocalized(eventTown.name, locale) : event.town_id;
  const dt = formatEventDateTimeMYT(event.starts_at, event.ends_at, locale);
  const fee = formatEventFeeDisplay(event.participation_fee_sen, {
    free: t.events.feeFree,
    unspecified: t.events.feeNotSpecified,
  });
  const cls = classifyEventRanking(event, clockMs);
  const statusLabel =
    cls.tier === "ended"
      ? t.events.statusEnded
      : cls.isOngoing
      ? t.events.statusOngoing
      : t.events.rankingTiers[cls.tier];

  const directionsUrl = buildEventDirectionsUrl(event.venue);
  const telUrl = buildEventTelUrl(event.contact_channels.phone);
  const whatsappUrl = buildEventWhatsAppUrl(event.contact_channels.whatsapp, title);
  const hasPublicContacts = Boolean(telUrl || whatsappUrl);

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" towns={towns} />

      <article
        data-testid="event-detail-view"
        className="mx-auto w-full max-w-[1040px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 pb-14 space-y-5"
      >
        {/* Top Back + Share Bar */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/events"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white border border-[#003D2B]/12 px-3.5 py-1.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500]/50 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#FF6500]" />
            <span>{t.events.backToEvents}</span>
          </Link>

          <div className="flex items-center gap-2">
            {previewMode && (
              <span className="rounded-full bg-[#FFC400]/35 px-2.5 py-1 text-[10px] font-extrabold text-[#003D2B]">
                {t.events.devPreviewBadge}
              </span>
            )}
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white border border-[#003D2B]/12 px-3.5 py-1.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500]/50 transition-colors"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  <span>{t.events.linkCopied}</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{t.events.shareEvent}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Hero Cover & Headline Card */}
        <div className="overflow-hidden rounded-3xl bg-white border border-[#003D2B]/10 shadow-[0_10px_30px_rgba(0,61,43,0.08)]">
          <div className="relative h-56 sm:h-72 lg:h-80 w-full overflow-hidden bg-gradient-to-br from-[#003D2B] via-[#0B5540] to-[#286E70]">
            {event.cover_image_url && !coverError ? (
              <img
                src={event.cover_image_url}
                alt={title}
                loading="lazy"
                decoding="async"
                onError={() => setCoverError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#FFF7E8]/90 px-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFC400]/20 text-[#FFC400]">
                  <CalendarDays className="h-7 w-7" />
                </div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#FFC400]">
                  {t.events.categories[event.category]} · {townLabel}
                </span>
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent" />

            <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold shadow-xs ${
                  cls.isOngoing
                    ? "bg-[#FF6500] text-white"
                    : cls.tier === "ended"
                    ? "bg-[#475569] text-white"
                    : cls.tier === "today"
                    ? "bg-[#FFC400] text-[#003D2B]"
                    : "bg-[#003D2B] text-white"
                }`}
              >
                {statusLabel}
              </span>
              <span className="inline-flex items-center rounded-full bg-white/95 px-3 py-1 text-xs font-extrabold text-[#003D2B] shadow-xs">
                {t.events.categories[event.category]}
              </span>
              {dt.isMultiDay && (
                <span className="inline-flex items-center rounded-full bg-[#FFF7E8]/95 px-3 py-1 text-xs font-extrabold text-[#003D2B] shadow-xs">
                  {t.events.multiDayBadge}
                </span>
              )}
            </div>
          </div>

          <div className="p-5 sm:p-7 space-y-5">
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-[#003D2B] leading-tight">
                {title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm font-semibold text-[#667085]">
                <span className="inline-flex items-center gap-1.5">
                  <UserRound className="h-4 w-4 text-[#FF6500]" />
                  <span>
                    {t.events.organizerLabel}:{" "}
                    <strong className="text-[#003D2B]">{event.organizer_name}</strong>
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#003D2B]" />
                  <span>{townLabel}</span>
                </span>
              </div>
            </div>

            {/* Key Facts Grid: Date/Time, Venue, Fee */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Date & Time */}
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <Clock className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{t.events.dateAndTimeLabel}</span>
                </div>
                <p className="text-sm font-extrabold text-[#003D2B]">{dt.dateLabel}</p>
                <p className="text-xs font-semibold text-[#202520]">{dt.timeLabel}</p>
              </div>

              {/* Venue & Directions */}
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-4 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <MapPin className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{t.events.venueLabel}</span>
                </div>
                <p className="text-sm font-extrabold text-[#003D2B]">{event.venue.name}</p>
                {event.venue.address && (
                  <p className="text-xs text-[#667085] leading-relaxed">{event.venue.address}</p>
                )}
                {directionsUrl && (
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="event-directions-link"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-extrabold text-[#FF6500] hover:underline"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>{t.events.getDirections}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {/* Participation Fee */}
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <Tag className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{t.events.feeLabel}</span>
                </div>
                <p
                  data-testid="event-fee-value"
                  className={`text-base font-extrabold ${
                    fee.kind === "free"
                      ? "text-[#003D2B]"
                      : fee.kind === "paid"
                      ? "text-[#FF6500]"
                      : "text-[#667085]"
                  }`}
                >
                  {fee.label}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Two-Column Body on Desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Main Description & Facilities */}
          <div className="lg:col-span-2 space-y-4">
            <section className="rounded-3xl bg-white border border-[#003D2B]/10 p-5 sm:p-6 space-y-2.5">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#003D2B]">
                {t.events.descriptionLabel}
              </h2>
              <p className="text-sm text-[#202520] leading-relaxed whitespace-pre-line">
                {description}
              </p>
            </section>

            {(accessibilityText || facilitiesText) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {accessibilityText && (
                  <section className="rounded-3xl bg-white border border-[#003D2B]/10 p-5 space-y-1.5">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003D2B] flex items-center gap-1.5">
                      <Accessibility className="h-4 w-4 text-[#FF6500]" />
                      <span>{t.events.accessibilityLabel}</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-[#202520] leading-relaxed">
                      {accessibilityText}
                    </p>
                  </section>
                )}

                {facilitiesText && (
                  <section className="rounded-3xl bg-white border border-[#003D2B]/10 p-5 space-y-1.5">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003D2B] flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-[#003D2B]" />
                      <span>{t.events.nearbyFacilitiesLabel}</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-[#202520] leading-relaxed">
                      {facilitiesText}
                    </p>
                  </section>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar: Approved Public Organizer Contacts + Direct Arrangement Notice */}
          <div className="space-y-4">
            <section
              data-testid="event-contacts-section"
              className="rounded-3xl bg-white border border-[#003D2B]/10 p-5 space-y-3"
            >
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003D2B]">
                {t.events.contactOrganizerLabel}
              </h2>

              {hasPublicContacts ? (
                <div className="flex flex-col gap-2.5">
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-forest"
                    >
                      <MessageCircle className="h-4 w-4 text-[#FFC400]" />
                      <span>{t.events.whatsappOrganizer}</span>
                      <ExternalLink className="h-3.5 w-3.5 opacity-75" />
                    </a>
                  )}
                  {telUrl && (
                    <a
                      href={telUrl}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                    >
                      <Phone className="h-4 w-4 text-[#FF6500]" />
                      <span>
                        {t.events.callOrganizer} ({event.contact_channels.phone})
                      </span>
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#667085] leading-relaxed">
                  {t.events.contactNotProvided}
                </p>
              )}
            </section>

            {/* Informational Direct-Arrangement Disclaimer (Zero ticketing/payments/reservations) */}
            <section className="rounded-3xl bg-[#E8F3EC]/70 border border-[#003D2B]/10 p-4 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-[#003D2B] leading-relaxed">
                <Info className="h-4 w-4 text-[#FF6500] shrink-0 mt-0.5" />
                <p>{t.events.directArrangementNote}</p>
              </div>

              {externalLinks.reportEventUrl && (
                <div className="pt-2 border-t border-[#003D2B]/10">
                  <a
                    href={externalLinks.reportEventUrl}
                    target={externalLinks.reportEventUrl.startsWith("https://") ? "_blank" : undefined}
                    rel={
                      externalLinks.reportEventUrl.startsWith("https://")
                        ? "noopener noreferrer"
                        : undefined
                    }
                    data-testid="report-event-link"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#667085] hover:text-[#FF6500] transition-colors"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>{t.events.reportEventLink}</span>
                  </a>
                </div>
              )}
            </section>
          </div>
        </div>
      </article>
    </div>
  );
}
