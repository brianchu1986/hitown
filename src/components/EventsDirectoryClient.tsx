"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  ExternalLink,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { EventCard } from "@/components/EventCard";
import { TopHeader } from "@/components/TopHeader";
import { TownStatusCard } from "@/components/TownStatusCard";
import {
  deduplicateCommunityEvents,
  EVENT_CATEGORIES,
  getNextRankingBoundaryMs,
  rankUpcomingEvents,
  resolveVerifiedEventLinks,
} from "@/lib/events-shared";
import { pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  CommunityEvent,
  EventCategory,
  EventTimeframeFilter,
  MalaysiaState,
  MarketplaceCompatibility,
  Town,
} from "@/types/hitown";

const TIMEFRAME_OPTIONS: readonly EventTimeframeFilter[] = [
  "all",
  "now",
  "today",
  "tomorrow",
  "weekend",
  "week",
] as const;

type DirectoryFetchState =
  | "idle"
  | "initial_loading"
  | "loading_more"
  | "network_error"
  | "unavailable"
  | "invalid_cursor";

interface EventsDirectoryClientProps {
  initialStates?: MalaysiaState[];
  initialTowns: Town[];
  initialCategories: Category[];
  initialCompatibility?: MarketplaceCompatibility | null;
  initialEventsEnabled: boolean;
  initialPreviewMode?: boolean;
  initialTownId: string;
  initialEvents: CommunityEvent[];
  initialNextCursor: string | null;
  initialErrorKind?: "network" | "unavailable" | "invalid_cursor" | null;
}

export function EventsDirectoryClient({
  initialStates,
  initialTowns,
  initialCategories,
  initialCompatibility,
  initialEventsEnabled,
  initialPreviewMode = false,
  initialTownId,
  initialEvents,
  initialNextCursor,
  initialErrorKind = null,
}: EventsDirectoryClientProps) {
  const {
    locale,
    t,
    townId,
    towns: appTowns,
    compatibility: appCompatibility,
    syncMarketplaceMeta,
  } = useApp();

  useEffect(() => {
    syncMarketplaceMeta({
      states: initialStates,
      towns: initialTowns,
      categories: initialCategories,
      compatibility: initialCompatibility,
    });
  }, [initialStates, initialTowns, initialCategories, initialCompatibility, syncMarketplaceMeta]);

  const effectiveTowns = initialTowns.length > 0 ? initialTowns : appTowns;
  const effectiveCompatibility = initialCompatibility ?? appCompatibility;

  const normalizedTownId = normalizeTownId(townId || initialTownId);
  const townSelection = resolveTownSelection(
    normalizedTownId,
    effectiveTowns,
    effectiveCompatibility
  );
  const postalParentContext = townSelection.kind === "postal_parent" ? townSelection : null;
  const activeTown =
    townSelection.kind === "canonical"
      ? townSelection.town
      : resolveKnownTown(normalizedTownId, effectiveTowns);
  const activeTownName = pickLocalized(activeTown.name, locale);
  const isTownActive = !postalParentContext && activeTown.status === "active";

  const [timeframe, setTimeframe] = useState<EventTimeframeFilter>("all");
  const [category, setCategory] = useState<EventCategory | "all">("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [query, setQuery] = useState<string>("");
  const [debouncedQuery, setDebouncedQuery] = useState<string>("");

  const [events, setEvents] = useState<CommunityEvent[]>(initialEvents);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [fetchState, setFetchState] = useState<DirectoryFetchState>(() => {
    if (initialErrorKind === "network") return "network_error";
    if (initialErrorKind === "invalid_cursor") return "invalid_cursor";
    if (initialErrorKind === "unavailable") return "unavailable";
    return "idle";
  });
  const [retryCounter, setRetryCounter] = useState(0);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());

  const skippedInitialRef = useRef(false);
  const lastEtagRef = useRef<Map<string, string>>(new Map());
  const prevTownRef = useRef<string>(normalizedTownId);

  // Debounce keyword input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim().slice(0, 80)), 240);
    return () => clearTimeout(timer);
  }, [query]);

  // Clear stale results immediately when switching towns
  useEffect(() => {
    if (prevTownRef.current !== normalizedTownId) {
      prevTownRef.current = normalizedTownId;
      setEvents([]);
      setNextCursor(null);
      setFetchState("idle");
    }
  }, [normalizedTownId]);

  // Re-evaluate Malaysia-local ranking at exact boundaries & on app resume
  useEffect(() => {
    if (!initialEventsEnabled || events.length === 0) return;

    const tick = () => setClockMs(Date.now());
    const nextBoundary = getNextRankingBoundaryMs(events, clockMs);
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
  }, [initialEventsEnabled, events, clockMs]);

  const buildQueryParams = useCallback(
    (cursor?: string | null, forceRefresh?: boolean) => {
      const qs = new URLSearchParams({ town: normalizedTownId, limit: "20" });
      if (category !== "all") qs.set("category", category);
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      if (!fromDate && !toDate && timeframe !== "all") qs.set("timeframe", timeframe);
      if (debouncedQuery) qs.set("q", debouncedQuery);
      if (cursor) qs.set("cursor", cursor);
      if (forceRefresh) qs.set("refresh", "1");
      return qs;
    },
    [normalizedTownId, category, fromDate, toDate, timeframe, debouncedQuery]
  );

  // Fetch events whenever town or filters change
  useEffect(() => {
    if (!initialEventsEnabled || !isTownActive) {
      setEvents([]);
      setNextCursor(null);
      setFetchState("idle");
      return;
    }

    const isDefaultInitial =
      !skippedInitialRef.current &&
      retryCounter === 0 &&
      normalizedTownId === normalizeTownId(initialTownId) &&
      timeframe === "all" &&
      category === "all" &&
      !fromDate &&
      !toDate &&
      !debouncedQuery;

    if (isDefaultInitial) {
      skippedInitialRef.current = true;
      return;
    }
    skippedInitialRef.current = true;

    let active = true;
    const controller = new AbortController();

    async function loadFirstPage() {
      setFetchState("initial_loading");
      const qs = buildQueryParams(null, retryCounter > 0);
      const cacheKey = qs.toString();
      const headers: Record<string, string> = {};
      const prevEtag = retryCounter === 0 ? lastEtagRef.current.get(cacheKey) : undefined;
      if (prevEtag) {
        headers["If-None-Match"] = prevEtag;
      }

      try {
        const res = await fetch(`/api/events?${qs.toString()}`, {
          headers,
          signal: controller.signal,
        });
        if (!active) return;

        // NEVER treat 304 Not Modified as empty
        if (res.status === 304) {
          setFetchState("idle");
          return;
        }

        if (res.status === 404) {
          setEvents([]);
          setNextCursor(null);
          setFetchState("unavailable");
          return;
        }

        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error_kind?: string };
          setEvents([]);
          setNextCursor(null);
          setFetchState(
            body.error_kind === "invalid_cursor"
              ? "invalid_cursor"
              : body.error_kind === "network"
              ? "network_error"
              : "unavailable"
          );
          return;
        }

        const etag = res.headers.get("ETag");
        if (etag) lastEtagRef.current.set(cacheKey, etag);
        const data = (await res.json()) as {
          enabled?: boolean;
          events?: CommunityEvent[];
          next_cursor?: string | null;
        };
        if (!active) return;

        setEvents(Array.isArray(data.events) ? data.events : []);
        setNextCursor(typeof data.next_cursor === "string" ? data.next_cursor : null);
        setClockMs(Date.now());
        setFetchState("idle");
      } catch (err) {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return;
        setEvents([]);
        setNextCursor(null);
        setFetchState("network_error");
      }
    }

    void loadFirstPage();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    initialEventsEnabled,
    isTownActive,
    normalizedTownId,
    initialTownId,
    timeframe,
    category,
    fromDate,
    toDate,
    debouncedQuery,
    retryCounter,
    buildQueryParams,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || fetchState === "loading_more" || fetchState === "initial_loading") return;
    setFetchState("loading_more");
    try {
      const qs = buildQueryParams(nextCursor, false);
      const res = await fetch(`/api/events?${qs.toString()}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error_kind?: string };
        setFetchState(
          body.error_kind === "invalid_cursor" ? "invalid_cursor" : "unavailable"
        );
        return;
      }
      const data = (await res.json()) as {
        events?: CommunityEvent[];
        next_cursor?: string | null;
      };
      const incoming = Array.isArray(data.events) ? data.events : [];
      setEvents((prev) => deduplicateCommunityEvents([...prev, ...incoming]));
      setNextCursor(typeof data.next_cursor === "string" ? data.next_cursor : null);
      setClockMs(Date.now());
      setFetchState("idle");
    } catch {
      setFetchState("network_error");
    }
  }, [nextCursor, fetchState, buildQueryParams]);

  const resetFilters = () => {
    setTimeframe("all");
    setCategory("all");
    setFromDate("");
    setToDate("");
    setQuery("");
    setDebouncedQuery("");
  };

  const rankedEvents = useMemo(
    () => (initialEventsEnabled ? rankUpcomingEvents(events, clockMs) : []),
    [initialEventsEnabled, events, clockMs]
  );

  const hasActiveFilters =
    timeframe !== "all" ||
    category !== "all" ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    query.trim().length > 0;

  const externalLinks = useMemo(
    () =>
      resolveVerifiedEventLinks({
        locale,
        townId: activeTown.id,
        stateSlug: activeTown.state_slug,
        towns: effectiveTowns,
      }),
    [locale, activeTown.id, activeTown.state_slug, effectiveTowns]
  );

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" towns={effectiveTowns} />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-5 pb-12">
        {/* Disabled Gate — block direct /events visits when events_activities is disabled */}
        {!initialEventsEnabled ? (
          <section
            data-testid="events-disabled-state"
            className="mx-auto max-w-xl rounded-3xl bg-white border border-[#003D2B]/10 p-7 sm:p-8 text-center shadow-[0_8px_28px_rgba(0,61,43,0.06)] space-y-3"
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
                <span>{t.events.backToHome}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Header & Concise Reviewed Community Policy Explanation */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl lg:text-2xl font-extrabold text-[#003D2B] flex items-center gap-2">
                      <CalendarDays className="h-5 w-5 text-[#FF6500]" />
                      <span>
                        {t.events.directoryTitle} · {activeTownName}
                      </span>
                    </h1>
                    {initialPreviewMode && (
                      <span className="rounded-full bg-[#FFC400]/35 px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                        {t.events.devPreviewBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs sm:text-sm text-[#667085]">
                    {t.events.policyExplanation}
                  </p>
                </div>

                {(externalLinks.communityEventPolicyUrl || externalLinks.eventSubmissionTermsUrl) && (
                  <div className="flex flex-wrap items-center gap-3 text-xs font-extrabold text-[#003D2B]">
                    {externalLinks.communityEventPolicyUrl && (
                      <a
                        href={externalLinks.communityEventPolicyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#003D2B] hover:text-[#FF6500] underline decoration-[#003D2B]/30"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[#FF6500]" />
                        <span>{t.events.communityPolicyLink}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {externalLinks.eventSubmissionTermsUrl && (
                      <a
                        href={externalLinks.eventSubmissionTermsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#003D2B] hover:text-[#FF6500] underline decoration-[#003D2B]/30"
                      >
                        <span>{t.events.submissionTermsLink}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Town Lifecycle Gate (coming_soon / suspended / postal_parent) */}
            {!isTownActive ? (
              <TownStatusCard town={activeTown} postalParentContext={postalParentContext} />
            ) : (
              <>
                {/* Filters Bar: Search + Date Window */}
                <section
                  aria-label="Event Filters"
                  className="rounded-3xl bg-white border border-[#003D2B]/10 p-4 shadow-[0_4px_16px_rgba(0,61,43,0.04)] space-y-3"
                >
                  <div className="flex flex-col lg:flex-row gap-3">
                    {/* Keyword Search */}
                    <div className="relative flex-1 min-w-0">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
                      <input
                        id="events-search"
                        name="q"
                        type="search"
                        maxLength={80}
                        aria-label={t.events.searchPlaceholder}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t.events.searchPlaceholder}
                        className="w-full rounded-2xl bg-[#FFF7E8]/60 border border-[#003D2B]/12 py-2.5 pl-10 pr-10 text-sm text-[#202520] placeholder:text-[#667085] focus:border-[#FF6500] focus:bg-white focus:outline-none"
                      />
                      {query && (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          aria-label="Clear search"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#003D2B]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* Date Range Inputs (Asia/Kuala_Lumpur inclusive window) */}
                    <div className="grid grid-cols-2 gap-2 lg:w-[340px] shrink-0">
                      <label htmlFor="events-from-date" className="flex flex-col gap-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
                          {t.events.dateFromLabel}
                        </span>
                        <input
                          id="events-from-date"
                          name="from"
                          type="date"
                          value={fromDate}
                          onChange={(e) => {
                            setFromDate(e.target.value);
                            if (e.target.value) setTimeframe("all");
                          }}
                          className="rounded-xl bg-[#FFF7E8]/60 border border-[#003D2B]/12 px-2.5 py-2 text-xs font-semibold text-[#003D2B] focus:border-[#FF6500] focus:bg-white focus:outline-none"
                        />
                      </label>
                      <label htmlFor="events-to-date" className="flex flex-col gap-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
                          {t.events.dateToLabel}
                        </span>
                        <input
                          id="events-to-date"
                          name="to"
                          type="date"
                          value={toDate}
                          min={fromDate || undefined}
                          onChange={(e) => {
                            setToDate(e.target.value);
                            if (e.target.value) setTimeframe("all");
                          }}
                          className="rounded-xl bg-[#FFF7E8]/60 border border-[#003D2B]/12 px-2.5 py-2 text-xs font-semibold text-[#003D2B] focus:border-[#FF6500] focus:bg-white focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Timeframe Chips */}
                  <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 no-scrollbar md:flex-wrap md:overflow-visible">
                    {TIMEFRAME_OPTIONS.map((tf) => {
                      const active = !fromDate && !toDate && timeframe === tf;
                      return (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => {
                            setFromDate("");
                            setToDate("");
                            setTimeframe(tf);
                          }}
                          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all motion-reduce:transition-none ${
                            active
                              ? "bg-[#003D2B] text-white border-[#003D2B]"
                              : "bg-white text-[#003D2B] border-[#003D2B]/15 hover:border-[#FF6500]/45"
                          }`}
                        >
                          {t.events.timeframes[tf]}
                        </button>
                      );
                    })}
                  </div>

                  {/* Event Category Chips */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 no-scrollbar md:flex-wrap md:overflow-visible">
                      <button
                        type="button"
                        onClick={() => setCategory("all")}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all motion-reduce:transition-none ${
                          category === "all"
                            ? "bg-[#FF6500] text-white border-[#FF6500]"
                            : "bg-[#FFF7E8] text-[#202520] border-[#003D2B]/10"
                        }`}
                      >
                        {t.events.allCategories}
                      </button>
                      {EVENT_CATEGORIES.map((cat) => {
                        const active = category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setCategory(cat)}
                            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all motion-reduce:transition-none ${
                              active
                                ? "bg-[#FF6500] text-white border-[#FF6500]"
                                : "bg-[#FFF7E8] text-[#202520] border-[#003D2B]/10 hover:border-[#FF6500]/40"
                            }`}
                          >
                            {t.events.categories[cat]}
                          </button>
                        );
                      })}
                    </div>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="shrink-0 text-xs font-extrabold text-[#FF6500] hover:underline"
                      >
                        {t.events.clearFilters}
                      </button>
                    )}
                  </div>
                </section>

                {/* Explicit Results / Loading / Error / Empty States */}
                {fetchState === "initial_loading" ? (
                  <div className="space-y-3" aria-busy="true">
                    <p className="text-xs font-semibold text-[#667085]">{t.events.initialLoading}</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {[0, 1, 2].map((i) => (
                        <div
                          key={i}
                          className="h-72 rounded-3xl bg-white border border-[#003D2B]/8 overflow-hidden"
                        >
                          <div className="h-36 skeleton-shimmer" />
                          <div className="p-4 space-y-2.5">
                            <div className="h-4 w-3/4 rounded-lg skeleton-shimmer" />
                            <div className="h-3 w-1/2 rounded-lg skeleton-shimmer" />
                            <div className="h-3 w-2/3 rounded-lg skeleton-shimmer" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : fetchState === "network_error" ||
                  fetchState === "unavailable" ||
                  fetchState === "invalid_cursor" ? (
                  <section
                    data-testid="events-error-state"
                    className="rounded-3xl bg-white border border-[#FF6500]/20 p-7 text-center space-y-2.5"
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500]">
                      {fetchState === "network_error" ? (
                        <WifiOff className="h-6 w-6" />
                      ) : (
                        <AlertCircle className="h-6 w-6" />
                      )}
                    </div>
                    <h2 className="text-base font-extrabold text-[#003D2B]">
                      {fetchState === "network_error"
                        ? t.events.networkErrorTitle
                        : t.events.errorTitle}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#667085] max-w-md mx-auto leading-relaxed">
                      {fetchState === "invalid_cursor"
                        ? t.events.cursorExpiredBody
                        : fetchState === "network_error"
                        ? t.events.networkErrorBody
                        : t.events.errorBody}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRetryCounter((n) => n + 1)}
                      className="mt-2 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t.events.retryCta}</span>
                    </button>
                  </section>
                ) : rankedEvents.length === 0 ? (
                  <section
                    data-testid="events-empty-state"
                    className="rounded-3xl bg-white border border-[#003D2B]/10 p-7 text-center space-y-2.5"
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                      <CalendarDays className="h-6 w-6" />
                    </div>
                    <h2 className="text-base font-extrabold text-[#003D2B]">
                      {hasActiveFilters
                        ? t.events.emptyFilteredTitle
                        : t.events.emptyTitle(activeTownName)}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#667085] max-w-md mx-auto leading-relaxed">
                      {hasActiveFilters ? t.events.emptyFilteredBody : t.events.emptyBody}
                    </p>
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                      >
                        {t.events.clearFilters}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRetryCounter((n) => n + 1)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#FF6500]" />
                        <span>{t.common.refresh}</span>
                      </button>
                    )}
                  </section>
                ) : (
                  <div className="space-y-4">
                    <div
                      data-testid="events-grid"
                      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                    >
                      {rankedEvents.map((ev) => (
                        <EventCard key={ev.event_id} event={ev} />
                      ))}
                    </div>

                    {nextCursor && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          disabled={fetchState === "loading_more"}
                          onClick={handleLoadMore}
                          className="inline-flex items-center gap-2 rounded-2xl bg-white border border-[#003D2B]/15 px-5 py-2.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] disabled:opacity-60 transition-colors"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 text-[#FF6500] ${
                              fetchState === "loading_more" ? "animate-spin" : ""
                            }`}
                          />
                          <span>
                            {fetchState === "loading_more"
                              ? t.events.loadingMore
                              : t.events.loadMore}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Secondary Organizer Submission Prompt (Verified Niaga AI entry link only; NO in-PWA form) */}
                <section
                  data-testid="organizer-submission-prompt"
                  className="rounded-3xl bg-[#003D2B] text-white p-5 sm:p-6 shadow-[0_10px_28px_rgba(0,61,43,0.16)] space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="space-y-1.5 max-w-2xl">
                      <h2 className="text-sm sm:text-base font-extrabold text-[#FFC400]">
                        {t.events.organizerPromptTitle}
                      </h2>
                      <p className="text-xs text-[#E8F3EC]/90 leading-relaxed">
                        {t.events.organizerPromptBody}
                      </p>
                      <p className="text-[11px] text-[#E8F3EC]/85 flex items-start gap-1.5 pt-0.5">
                        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#FFC400]" />
                        <span>{t.events.organizerGuideNote}</span>
                      </p>
                      <p className="text-[11px] text-[#E8F3EC]/75 pl-5">
                        {t.events.organizerNewNote}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <a
                        href={externalLinks.organizerSubmissionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="organizer-submission-link"
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-[#FFC400] px-4 py-2.5 text-xs font-extrabold text-[#003D2B] hover:bg-[#ffd033] transition-colors"
                      >
                        <span>
                          {externalLinks.hasDedicatedOrganizerSubmissionUrl
                            ? t.events.organizerSubmitCta
                            : t.events.organizerRegisterCta}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
