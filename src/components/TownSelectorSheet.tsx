"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  LocateFixed,
  Loader2,
  MapPin,
  Search,
  X,
} from "lucide-react";
import {
  groupTownsByState,
  searchMalaysiaTowns,
} from "@/data/malaysia-locations";
import { pickLocalized } from "@/lib/i18n";
import type { SessionGpsState, TownSuggestionResult } from "@/lib/location";
import { normalizeTownId } from "@/lib/pricing";
import { matchPostalParentByQuery } from "@/lib/town-compatibility";
import type { Dictionary } from "@/lib/i18n";
import type { Locale, MalaysiaState, MarketplaceCompatibility, Town } from "@/types/hitown";

interface TownSelectorSheetProps {
  open: boolean;
  onClose: () => void;
  states: MalaysiaState[];
  towns: Town[];
  compatibility?: MarketplaceCompatibility | null;
  currentTownId: string;
  recentTownIds: string[];
  locale: Locale;
  t: Dictionary;
  onSelectTown: (townId: string) => void;
  sessionLocation?: SessionGpsState;
  nearestTownMatch?: TownSuggestionResult | null;
  onRequestLocation?: () => void;
  onClearLocation?: () => void;
}

export function TownSelectorSheet({
  open,
  onClose,
  states,
  towns,
  compatibility,
  currentTownId,
  recentTownIds,
  locale,
  t,
  onSelectTown,
  sessionLocation,
  nearestTownMatch,
  onRequestLocation,
  onClearLocation,
}: TownSelectorSheetProps) {
  const [query, setQuery] = useState("");
  const [expandedStateCode, setExpandedStateCode] = useState<string | null>(() => {
    const active = towns.find((item) => normalizeTownId(item.id) === normalizeTownId(currentTownId));
    return active?.state_code || "JHR";
  });
  const [requestedInSheet, setRequestedInSheet] = useState(false);

  const normalizedCurrent = normalizeTownId(currentTownId);

  // Reset transient search query whenever the sheet closes/reopens
  useEffect(() => {
    if (!open) {
      setQuery("");
      setRequestedInSheet(false);
      return;
    }
    const active = towns.find((item) => normalizeTownId(item.id) === normalizedCurrent);
    if (active?.state_code) {
      setExpandedStateCode(active.state_code);
    }
  }, [open, normalizedCurrent, towns]);

  const recentTowns = useMemo(() => {
    const byId = new Map(towns.map((item) => [normalizeTownId(item.id), item]));
    return recentTownIds
      .map((id) => byId.get(normalizeTownId(id)))
      .filter((item): item is Town => Boolean(item));
  }, [recentTownIds, towns]);

  const searchResults = useMemo(
    () => (query.trim() ? searchMalaysiaTowns(towns, query, locale) : []),
    [towns, query, locale]
  );

  const postalParentHint = useMemo(
    () => (query.trim() ? matchPostalParentByQuery(query, towns, compatibility) : null),
    [query, towns, compatibility]
  );

  const stateGroups = useMemo(() => groupTownsByState(states, towns), [states, towns]);

  if (!open) return null;

  const handleChooseTown = (townId: string) => {
    onSelectTown(townId);
    onClose();
  };

  const locating = sessionLocation?.status === "locating";

  const handleUseMyLocation = () => {
    setRequestedInSheet(true);
    onRequestLocation?.();
  };

  const geoMessage = (() => {
    if (!sessionLocation) return null;
    if (sessionLocation.status === "denied") return t.location.errorDenied;
    if (sessionLocation.status === "unavailable") return t.location.errorUnavailable;
    if (sessionLocation.status === "timeout") return t.location.errorTimeout;
    if (sessionLocation.status === "unsupported") return t.location.errorUnsupported;
    if (sessionLocation.status === "offline") return t.location.errorOffline;
    if (sessionLocation.status === "granted" && !nearestTownMatch && requestedInSheet) {
      return t.nationwide.locationNotInMalaysia;
    }
    return null;
  })();

  const geoSuggestion =
    sessionLocation?.status === "granted" &&
    nearestTownMatch &&
    (requestedInSheet || nearestTownMatch.isDifferentFromCurrent)
      ? nearestTownMatch
      : null;

  const renderStatusBadge = (town: Town) => {
    if (town.status === "active") {
      return (
        <span className="rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
          {t.nationwide.activeBadge}
        </span>
      );
    }
    if (town.status === "suspended") {
      return (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
          {t.nationwide.suspendedBadge}
        </span>
      );
    }
    return (
      <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
        {t.nationwide.comingSoonBadge}
      </span>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.common.selectTown}
      data-hitown-modal="open"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md md:max-w-xl max-h-[88dvh] flex flex-col rounded-t-3xl bg-[#FFF7E8] shadow-2xl border-t border-[#003D2B]/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Search */}
        <div className="p-5 pb-3 border-b border-[#003D2B]/8 shrink-0">
          <div className="mx-auto mb-3.5 h-1.5 w-12 rounded-full bg-[#003D2B]/15" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#003D2B]">{t.common.selectTown}</h2>
              <p className="mt-0.5 text-xs text-[#667085] leading-relaxed">
                {t.nationwide.selectorSubtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#003D2B] border border-[#003D2B]/10 shrink-0"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Search Bar (Town / State / 5-digit Postcode) */}
          <div className="mt-3.5 relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
            <input
              id="town-selector-search"
              name="town_query"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.nationwide.searchPlaceholder}
              aria-label={t.nationwide.searchPlaceholder}
              className="w-full rounded-2xl bg-white border border-[#003D2B]/12 py-2.5 pl-10 pr-10 text-sm font-medium text-[#202520] placeholder:text-[#667085] focus:border-[#FF6500] focus:ring-2 focus:ring-[#FF6500]/15 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full text-[#667085] hover:text-[#003D2B]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Explicit user-triggered geolocation suggestion (never runs automatically) */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={locating}
                onClick={handleUseMyLocation}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white border border-[#003D2B]/12 px-3 py-1.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] disabled:opacity-60 transition-colors"
              >
                {locating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF6500]" />
                ) : (
                  <LocateFixed className="h-3.5 w-3.5 text-[#FF6500]" />
                )}
                <span>
                  {locating
                    ? t.location.locating
                    : sessionLocation?.status === "granted"
                    ? t.location.refreshLocation
                    : t.location.useMyLocation}
                </span>
              </button>
              {sessionLocation?.status === "granted" && onClearLocation && (
                <button
                  type="button"
                  onClick={() => {
                    setRequestedInSheet(false);
                    onClearLocation();
                  }}
                  className="inline-flex min-h-[36px] items-center rounded-full bg-white/80 border border-[#003D2B]/10 px-2.5 py-1.5 text-[11px] font-bold text-[#667085] hover:text-[#003D2B] transition-colors"
                >
                  {t.location.clearLocation}
                </button>
              )}
            </div>
            <span className="text-[11px] font-semibold text-[#667085]">
              {states.length} · {towns.length} MY
            </span>
          </div>

          {geoSuggestion && (
            <div className="mt-2.5 rounded-2xl bg-[#E8F3EC] border border-[#003D2B]/15 px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#003D2B] leading-snug">
                  {t.nationwide.locationSuggestedLabel(
                    pickLocalized(geoSuggestion.town.name, locale),
                    geoSuggestion.town.state,
                    geoSuggestion.distanceKm
                  )}
                </p>
                {geoSuggestion.isDifferentFromCurrent && (
                  <button
                    type="button"
                    onClick={() => handleChooseTown(geoSuggestion.town.id)}
                    className="shrink-0 rounded-xl bg-[#003D2B] px-3 py-1.5 text-[11px] font-extrabold text-white"
                  >
                    {t.nationwide.useSuggestedCta}
                  </button>
                )}
              </div>
              {geoSuggestion.town.status === "coming_soon" && (
                <p className="text-[11px] font-semibold text-[#003D2B]/80">
                  {t.location.suggestedTownComingSoonNote(
                    pickLocalized(geoSuggestion.town.name, locale)
                  )}
                </p>
              )}
              {geoSuggestion.town.status === "suspended" && (
                <p className="text-[11px] font-semibold text-amber-900">
                  {t.location.suggestedTownSuspendedNote(
                    pickLocalized(geoSuggestion.town.name, locale)
                  )}
                </p>
              )}
            </div>
          )}

          {geoMessage && (
            <p className="mt-2 text-[11px] font-semibold text-[#667085] leading-relaxed">
              {geoMessage}
            </p>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-8 space-y-4">
          {query.trim() ? (
            searchResults.length > 0 || postalParentHint ? (
              <div className="space-y-2">
                {postalParentHint && (
                  <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 p-3.5 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#FFE7D6] px-2 py-0.5 text-[10px] font-extrabold text-[#D94E00]">
                        {t.nationwide.postalParentBadge}
                      </span>
                      <span className="text-xs font-extrabold text-[#003D2B]">
                        {pickLocalized(postalParentHint.starterName, locale)}
                      </span>
                    </div>
                    <p className="text-xs text-[#667085] leading-relaxed">
                      {t.nationwide.postalParentBody(
                        pickLocalized(postalParentHint.starterName, locale),
                        postalParentHint.postalParentTown
                          ? pickLocalized(postalParentHint.postalParentTown.name, locale)
                          : postalParentHint.postalParentId.replace(/_/g, " ")
                      )}
                    </p>
                    {postalParentHint.postalParentTown && (
                      <button
                        type="button"
                        onClick={() => handleChooseTown(postalParentHint.postalParentTown!.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#003D2B] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#002E20] transition-colors"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#FFC400]" />
                        <span>
                          {t.nationwide.postalParentSelectParentCta(
                            pickLocalized(postalParentHint.postalParentTown.name, locale)
                          )}
                        </span>
                      </button>
                    )}
                  </div>
                )}
                {searchResults.map(({ town, matchedBy, matchedPostcode, matchedAlias, isDuplicateName }) => {
                  const selected = normalizeTownId(town.id) === normalizedCurrent;
                  return (
                    <button
                      key={town.id}
                      type="button"
                      onClick={() => handleChooseTown(town.id)}
                      className={`w-full flex items-center justify-between rounded-2xl p-3 border text-left transition-all ${
                        selected
                          ? "bg-white border-[#FF6500] ring-2 ring-[#FF6500]/20"
                          : "bg-white/90 border-[#003D2B]/10 hover:bg-white"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-sm text-[#003D2B]">
                            {pickLocalized(town.name, locale)}
                          </span>
                          {isDuplicateName && (
                            <span className="text-xs font-bold text-[#FF6500]">
                              · {town.state}
                            </span>
                          )}
                          {renderStatusBadge(town)}
                        </div>
                        <p className="mt-0.5 text-xs text-[#667085]">
                          {town.state}
                          {matchedBy === "postcode" && matchedPostcode
                            ? ` · ${t.nationwide.postcodeMatchedLabel(matchedPostcode)}`
                            : matchedBy === "alias" && matchedAlias
                            ? ` · ${t.nationwide.aliasMatchedLabel(matchedAlias)}`
                            : matchedBy === "district" && town.district
                            ? ` · ${t.nationwide.districtMatchedLabel(town.district)}`
                            : ""}
                        </p>
                      </div>
                      {selected && (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FF6500] text-white">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 space-y-1.5">
                <p className="text-sm font-extrabold text-[#003D2B]">
                  {t.nationwide.noTownMatchesTitle}
                </p>
                <p className="text-xs text-[#667085]">{t.nationwide.noTownMatchesBody}</p>
              </div>
            )
          ) : (
            <>
              {/* Recently Viewed Towns */}
              {recentTowns.length > 0 && (
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                    <Clock className="h-3 w-3 text-[#FF6500]" />
                    {t.nationwide.recentTownsTitle}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {recentTowns.map((town) => {
                      const selected = normalizeTownId(town.id) === normalizedCurrent;
                      return (
                        <button
                          key={town.id}
                          type="button"
                          onClick={() => handleChooseTown(town.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition-all ${
                            selected
                              ? "bg-[#003D2B] text-white border-[#003D2B]"
                              : "bg-white text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
                          }`}
                        >
                          <MapPin className="h-3 w-3 text-[#FF6500]" />
                          <span>{pickLocalized(town.name, locale)}</span>
                          <span className={`text-[10px] ${selected ? "text-white/75" : "text-[#667085]"}`}>
                            {town.state_code}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Grouped 13 Malaysian States + 3 Federal Territories */}
              <div className="space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  {t.nationwide.statesTitle}
                </p>

                {stateGroups.map(({ state, towns: stateTowns, activeCount }) => {
                  const isExpanded = expandedStateCode === state.code;
                  return (
                    <div
                      key={state.code}
                      className="overflow-hidden rounded-2xl bg-white border border-[#003D2B]/10"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedStateCode(isExpanded ? null : state.code)
                        }
                        className="w-full flex items-center justify-between px-3.5 py-3 text-left hover:bg-[#FFF7E8]/50 transition-colors"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-sm font-extrabold text-[#003D2B] truncate">
                            {pickLocalized(state.name, locale)}
                          </span>
                          {activeCount > 0 && (
                            <span className="rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                              {activeCount} {t.nationwide.activeBadge}
                            </span>
                          )}
                          {state.is_federal_territory && (
                            <span className="hidden sm:inline-block rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
                              {t.nationwide.federalTerritoriesTag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[#667085]">
                          <span className="text-[11px] font-bold">{stateTowns.length}</span>
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-[#FF6500]" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </div>
                      </button>

                      {isExpanded && stateTowns.length > 0 && (
                        <div className="border-t border-[#003D2B]/8 bg-[#FFF7E8]/40 p-2.5 grid grid-cols-1 gap-1.5">
                          {stateTowns.map((town) => {
                            const selected = normalizeTownId(town.id) === normalizedCurrent;
                            return (
                              <button
                                key={town.id}
                                type="button"
                                onClick={() => handleChooseTown(town.id)}
                                className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 border text-left transition-all ${
                                  selected
                                    ? "bg-white border-[#FF6500] ring-1 ring-[#FF6500]"
                                    : "bg-white border-[#003D2B]/8 hover:border-[#003D2B]/25"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <MapPin
                                    className={`h-4 w-4 shrink-0 ${
                                      town.status === "active"
                                        ? "text-[#FF6500]"
                                        : "text-[#003D2B]/50"
                                    }`}
                                  />
                                  <span className="text-xs font-extrabold text-[#003D2B] truncate">
                                    {pickLocalized(town.name, locale)}
                                  </span>
                                  {renderStatusBadge(town)}
                                </div>
                                {selected && (
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FF6500] text-white">
                                    <Check className="h-3 w-3" />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
