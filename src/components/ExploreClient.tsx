"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Accessibility,
  AlertCircle,
  ArrowRight,
  Bike,
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Utensils,
  WifiOff,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AskHiTownAi } from "@/components/AskHiTownAi";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { ProductCard } from "@/components/ProductCard";
import { ShopCard } from "@/components/ShopCard";
import { MerchantCardSkeleton, ProductCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { TownStatusCard } from "@/components/TownStatusCard";
import { useCatalogFreshness } from "@/components/useCatalogFreshness";
import { pickLocalized } from "@/lib/i18n";
import {
  buildFilterFromExploreChipIds,
  evaluateSessionGpsQuality,
  EXPLORE_FACILITY_FILTER_CHIP_IDS,
  filterMerchantCardsByAccessibilityAndFacilities,
  rankMerchantCardsByDistance,
  type ExploreFacilityFilterChipId,
} from "@/lib/location";
import {
  isEventsCategoryId,
  resolveCategoryFilterId,
  sortMarketplaceCategoriesWithEventsLast,
} from "@/lib/marketplace-categories";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  FulfillmentMode,
  MalaysiaState,
  MarketplaceCompatibility,
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface ExploreClientProps {
  initialStates?: MalaysiaState[];
  initialTowns: Town[];
  initialCategories: Category[];
  initialMerchantCards: MerchantOutletCard[];
  initialProducts: ProductWithOutlet[];
  initialCompatibility?: MarketplaceCompatibility | null;
  initialLiveSyncError?: string;
}

type ExploreFetchState = "idle" | "initial_loading" | "refreshing" | "network_error" | "unavailable";

export function ExploreClient({
  initialStates,
  initialTowns,
  initialCategories,
  initialMerchantCards,
  initialProducts,
  initialCompatibility,
  initialLiveSyncError,
}: ExploreClientProps) {
  const searchParams = useSearchParams();
  const {
    locale,
    t,
    townId,
    towns: appTowns,
    compatibility: appCompatibility,
    syncMarketplaceMeta,
    syncLiveTownCatalog,
    expireLiveTownCatalog,
    requestTownChange,
    sessionLocation,
    townSuggestion,
    requestSessionLocation,
    clearSessionLocation,
    dismissTownSuggestion,
    addItemToCart,
  } = useApp();

  const [towns, setTowns] = useState<Town[]>(initialTowns);
  const [categories, setCategories] = useState<Category[]>(initialCategories);

  useEffect(() => {
    syncMarketplaceMeta({
      states: initialStates,
      towns: initialTowns,
      categories: initialCategories,
      compatibility: initialCompatibility,
    });
  }, [initialStates, initialTowns, initialCategories, initialCompatibility, syncMarketplaceMeta]);

  const effectiveTowns = towns.length > 0 ? towns : appTowns;
  const effectiveCategories = useMemo(
    () => sortMarketplaceCategoriesWithEventsLast(categories),
    [categories]
  );
  const effectiveCompatibility = initialCompatibility ?? appCompatibility;

  const initialNearbyMode = searchParams.get("mode") === "nearby";
  const [discoveryMode, setDiscoveryMode] = useState<"discover" | "nearby">(
    initialNearbyMode ? "nearby" : "discover"
  );
  const [maxRadiusKm, setMaxRadiusKm] = useState<number | null>(null);
  const [gpsCheckNowMs, setGpsCheckNowMs] = useState<number>(() => Date.now());
  const [viewMode, setViewMode] = useState<"products" | "shops">(
    initialNearbyMode || searchParams.get("view") === "shops" ? "shops" : "products"
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    const rawCat = searchParams.get("category");
    if (!rawCat || rawCat === "all") return "all";
    return (
      resolveCategoryFilterId(
        rawCat,
        initialCategories,
        initialCompatibility?.category_ids
      ) ?? rawCat
    );
  });
  const [fulfillment, setFulfillment] = useState<FulfillmentMode | "all">("all");
  const [selectedFacilityChips, setSelectedFacilityChips] = useState<ExploreFacilityFilterChipId[]>(
    []
  );
  const [facilityFiltersOpen, setFacilityFiltersOpen] = useState(false);
  const [query, setQuery] = useState<string>(searchParams.get("q") || "");
  const [debouncedQuery, setDebouncedQuery] = useState<string>(searchParams.get("q") || "");

  const [merchantCards, setMerchantCards] = useState<MerchantOutletCard[]>(initialMerchantCards);
  const [products, setProducts] = useState<ProductWithOutlet[]>(initialProducts);
  const [catalogFetchedAtMs, setCatalogFetchedAtMs] = useState<number>(() => Date.now());
  const [fetchState, setFetchState] = useState<ExploreFetchState>(
    initialLiveSyncError ? "unavailable" : "idle"
  );
  const [retryCounter, setRetryCounter] = useState(0);

  // Track whether we can reuse server-rendered Batu Pahat initial data without a redundant mount fetch
  const skippedInitialRef = useRef(false);
  const hasLoadedDataRef = useRef(
    initialMerchantCards.length > 0 || initialProducts.length > 0
  );

  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  const normalizedTownId = normalizeTownId(townId);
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

  // Debounce search typing to avoid redundant API requests on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  // Query catalog API whenever filters/town change (skipping duplicate initial mount fetch)
  useEffect(() => {
    if (!isTownActive) {
      setMerchantCards([]);
      setProducts([]);
      hasLoadedDataRef.current = false;
      setFetchState("idle");
      return;
    }

    const isDefaultInitialQuery =
      !skippedInitialRef.current &&
      retryCounter === 0 &&
      normalizedTownId === "batu_pahat" &&
      selectedCategory === "all" &&
      fulfillment === "all" &&
      debouncedQuery.trim() === "";

    if (isDefaultInitialQuery) {
      skippedInitialRef.current = true;
      return;
    }
    skippedInitialRef.current = true;

    let active = true;
    const controller = new AbortController();

    async function fetchCatalog() {
      // Keep valid cached data visible during background refresh instead of flashing skeletons
      setFetchState(hasLoadedDataRef.current ? "refreshing" : "initial_loading");
      try {
        const qs = new URLSearchParams({ town_id: normalizedTownId });
        if (selectedCategory !== "all") qs.set("category", selectedCategory);
        if (fulfillment !== "all") qs.set("fulfillment", fulfillment);
        if (debouncedQuery.trim()) qs.set("q", debouncedQuery.trim());
        if (retryCounter > 0) qs.set("refresh", "1");

        const res = await fetch(`/api/catalog?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          if (active) setFetchState("unavailable");
          return;
        }
        const data = await res.json();
        if (!active) return;

        if (Array.isArray(data.towns) && data.towns.length > 0) setTowns(data.towns);
        if (Array.isArray(data.categories)) {
          setCategories(data.categories);
        }

        const nextMerchants: MerchantOutletCard[] = Array.isArray(data.merchantCards)
          ? data.merchantCards
          : [];
        const nextProducts: ProductWithOutlet[] = Array.isArray(data.products) ? data.products : [];
        const fetchedAtMs = Date.now();
        setMerchantCards(nextMerchants);
        setProducts(nextProducts);
        setCatalogFetchedAtMs(fetchedAtMs);
        if (selectedCategory === "all" && fulfillment === "all" && !debouncedQuery.trim()) {
          syncLiveTownCatalog({
            townId: normalizedTownId,
            merchantCards: nextMerchants,
            products: nextProducts,
            fetchedAtMs,
            expired: Boolean(data.liveSyncError),
          });
        }
        hasLoadedDataRef.current = nextMerchants.length > 0 || nextProducts.length > 0;
        setFetchState(data.liveSyncError ? "unavailable" : "idle");
      } catch (err) {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setFetchState("network_error");
      }
    }

    fetchCatalog();
    return () => {
      active = false;
      controller.abort();
    };
  }, [normalizedTownId, isTownActive, selectedCategory, fulfillment, debouncedQuery, retryCounter]);

  const handleCatalogExpire = useCallback(() => {
    setMerchantCards([]);
    setProducts([]);
    hasLoadedDataRef.current = false;
    setFetchState("unavailable");
    expireLiveTownCatalog(normalizedTownId);
  }, [expireLiveTownCatalog, normalizedTownId]);

  useCatalogFreshness({
    enabled: isTownActive && (merchantCards.length > 0 || products.length > 0),
    fetchedAtMs: catalogFetchedAtMs,
    isRefreshing: fetchState === "refreshing" || fetchState === "initial_loading",
    onBackgroundRefresh: () => setRetryCounter((n) => n + 1),
    onExpire: handleCatalogExpire,
  });

  const handleQuickAdd = useCallback(
    (product: ProductWithOutlet) => {
      const match =
        merchantCards.find((c) => c.outlet.id === product.outlet_id) ||
        initialMerchantCards.find((c) => c.outlet.id === product.outlet_id);
      if (!match) return;
      const hasOptions = product.option_groups.some((g) => g.is_available);
      if (hasOptions) {
        setCustomizingTarget({
          product,
          merchant: match.merchant,
          outlet: match.outlet,
        });
      } else {
        addItemToCart({
          merchant: match.merchant,
          outlet: match.outlet,
          product,
          quantity: 1,
          selectedOptions: [],
        });
      }
    },
    [merchantCards, initialMerchantCards, addItemToCart]
  );

  // Periodically check stale GPS age (no browser geolocation polling; pure clock check)
  useEffect(() => {
    if (sessionLocation.status !== "granted") return;
    setGpsCheckNowMs(Date.now());
    const timer = window.setInterval(() => {
      setGpsCheckNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [sessionLocation.status, sessionLocation.observedAtMs]);

  const gpsQuality = useMemo(
    () => evaluateSessionGpsQuality(sessionLocation, gpsCheckNowMs),
    [sessionLocation, gpsCheckNowMs]
  );

  const toggleFacilityChip = useCallback((chipId: ExploreFacilityFilterChipId) => {
    setSelectedFacilityChips((prev) =>
      prev.includes(chipId) ? prev.filter((id) => id !== chipId) : [...prev, chipId]
    );
  }, []);

  const filteredMerchantResults = useMemo(() => {
    if (selectedFacilityChips.length === 0) {
      return merchantCards.map((card) => ({ card, matchedEvidence: [] }));
    }
    return filterMerchantCardsByAccessibilityAndFacilities(merchantCards, {
      ...buildFilterFromExploreChipIds(selectedFacilityChips),
      townId: normalizedTownId,
      publishedOnly: true,
    });
  }, [merchantCards, selectedFacilityChips, normalizedTownId]);

  const filteredMerchantCards = useMemo(
    () => filteredMerchantResults.map((r) => r.card),
    [filteredMerchantResults]
  );

  const matchedEvidenceByOutletId = useMemo(() => {
    const map = new Map<string, Array<{ label: string; source: "merchant_declared" | "independently_verified" | null }>>();
    for (const item of filteredMerchantResults) {
      if (item.matchedEvidence.length === 0) continue;
      map.set(
        item.card.outlet.id,
        item.matchedEvidence.map((ev) => ({
          label:
            ev.kind === "facility"
              ? t.location.facilityTypes[ev.key as keyof typeof t.location.facilityTypes]
              : t.location.accessibilityLabels[ev.key as keyof typeof t.location.accessibilityLabels],
          source: ev.source,
        }))
      );
    }
    return map;
  }, [filteredMerchantResults, t.location.accessibilityLabels, t.location.facilityTypes]);

  const filteredProducts = useMemo(() => {
    if (selectedFacilityChips.length === 0) return products;
    const allowedOutlets = new Set(filteredMerchantCards.map((c) => c.outlet.id));
    return products.filter((p) => allowedOutlets.has(p.outlet_id));
  }, [products, selectedFacilityChips.length, filteredMerchantCards]);

  const nearbyRanking = useMemo(
    () =>
      rankMerchantCardsByDistance(
        filteredMerchantCards,
        sessionLocation.status === "granted" ? sessionLocation.coordinates : null,
        {
          townId: normalizedTownId,
          maxDistanceKm: discoveryMode === "nearby" ? maxRadiusKm : null,
        }
      ),
    [filteredMerchantCards, sessionLocation.status, sessionLocation.coordinates, normalizedTownId, discoveryMode, maxRadiusKm]
  );

  const distanceByOutletId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of nearbyRanking.withDistance) {
      if (item.distanceMeters !== null) {
        map.set(item.card.outlet.id, item.distanceMeters);
      }
    }
    return map;
  }, [nearbyRanking.withDistance]);

  const exploreLocationErrorMessage =
    sessionLocation.status === "denied"
      ? t.location.errorDenied
      : sessionLocation.status === "unavailable"
      ? t.location.errorUnavailable
      : sessionLocation.status === "timeout"
      ? t.location.errorTimeout
      : sessionLocation.status === "unsupported"
      ? t.location.errorUnsupported
      : sessionLocation.status === "offline"
      ? t.location.errorOffline
      : null;

  const resetFilters = () => {
    setSelectedCategory("all");
    setFulfillment("all");
    setSelectedFacilityChips([]);
    setQuery("");
    setDebouncedQuery("");
    setMaxRadiusKm(null);
  };

  const hasFacilityFilters = selectedFacilityChips.length > 0;
  const hasActiveFilters =
    selectedCategory !== "all" ||
    fulfillment !== "all" ||
    hasFacilityFilters ||
    query.trim().length > 0 ||
    (discoveryMode === "nearby" && maxRadiusKm !== null);

  const activeCount = useMemo(
    () =>
      discoveryMode === "discover" && viewMode === "products"
        ? filteredProducts.length
        : filteredMerchantCards.length,
    [discoveryMode, viewMode, filteredProducts.length, filteredMerchantCards.length]
  );

  const isInitialLoading = fetchState === "initial_loading";
  const isBackgroundRefreshing = fetchState === "refreshing";
  const hasErrorWithoutData =
    (fetchState === "network_error" || fetchState === "unavailable") && activeCount === 0;

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" towns={effectiveTowns} />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-4 lg:space-y-5 pb-10">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-xl lg:text-2xl font-extrabold text-[#003D2B]">
                {discoveryMode === "nearby"
                  ? t.location.nearbyModeTitle(activeTownName)
                  : `${t.explore.title} · ${activeTownName}`}
              </h1>
              <p className="text-xs sm:text-sm text-[#667085]">{t.explore.subtitle}</p>
            </div>
            {isBackgroundRefreshing && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[10px] font-extrabold text-[#003D2B]">
                <RefreshCw className="h-3 w-3 animate-spin" />
                {t.states.backgroundRefreshing}
              </span>
            )}
          </div>

          {isTownActive && (
            <div
              role="tablist"
              aria-label="Discovery mode"
              className="grid grid-cols-2 rounded-2xl bg-[#E8F3EC] p-1 border border-[#003D2B]/10 sm:w-[240px] shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={discoveryMode === "discover"}
                onClick={() => setDiscoveryMode("discover")}
                className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all ${
                  discoveryMode === "discover"
                    ? "bg-white text-[#003D2B] shadow-xs"
                    : "text-[#003D2B]/75"
                }`}
              >
                <Compass className="h-3.5 w-3.5 text-[#FF6500]" />
                <span>{t.location.discoverMode}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={discoveryMode === "nearby"}
                onClick={() => {
                  setDiscoveryMode("nearby");
                  setViewMode("shops");
                }}
                className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all ${
                  discoveryMode === "nearby"
                    ? "bg-[#003D2B] text-white shadow-xs"
                    : "text-[#003D2B]/75"
                }`}
              >
                <LocateFixed
                  className={`h-3.5 w-3.5 ${
                    discoveryMode === "nearby" ? "text-[#FFC400]" : "text-[#FF6500]"
                  }`}
                />
                <span>{t.location.nearbyMode}</span>
              </button>
            </div>
          )}
        </div>

        {!isTownActive ? (
          <>
            <TownStatusCard town={activeTown} postalParentContext={postalParentContext} />
            <AskHiTownAi
              activeTownId={activeTown.id}
              activeTownName={activeTownName}
              variant="explore"
            />
          </>
        ) : (
          <>
            {/* Ask Hi!Town AI collapsible discovery bar on Explore */}
            <AskHiTownAi
              activeTownId={activeTown.id}
              activeTownName={activeTownName}
              variant="explore"
            />

            {/* HT-LOC02 Nearby Location Controls & Radius Filter (explicit user-triggered GPS only) */}
            {(discoveryMode === "nearby" || sessionLocation.status === "granted") && (
              <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#003D2B] flex items-center gap-1.5">
                      <LocateFixed className="h-3.5 w-3.5 text-[#FF6500]" />
                      <span>
                        {sessionLocation.status === "granted"
                          ? t.location.nearbyModeTitle(activeTownName)
                          : t.location.nearbyModePromptTitle}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                      {sessionLocation.status === "granted"
                        ? t.location.approximateNote
                        : t.location.nearbyModePromptBody(activeTownName)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={sessionLocation.status === "locating"}
                      onClick={requestSessionLocation}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                    >
                      {sessionLocation.status === "locating" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <LocateFixed className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {sessionLocation.status === "locating"
                          ? t.location.locating
                          : sessionLocation.status === "granted"
                          ? t.location.refreshLocation
                          : t.location.useMyLocation}
                      </span>
                    </button>

                    {sessionLocation.status === "granted" && (
                      <button
                        type="button"
                        onClick={clearSessionLocation}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#003D2B]/12 bg-[#FFF7E8] px-3 py-1.5 text-xs font-bold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>{t.location.clearLocation}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Friendly non-technical GPS error state with retry & manual fallback */}
                {exploreLocationErrorMessage && (
                  <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3.5 py-2.5 space-y-2">
                    <p className="text-xs font-semibold text-[#003D2B] leading-relaxed">
                      {exploreLocationErrorMessage}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={requestSessionLocation}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-[#003D2B] px-3 py-1 text-[11px] font-extrabold text-white"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{t.location.tryAgain}</span>
                      </button>
                      {discoveryMode === "nearby" && (
                        <button
                          type="button"
                          onClick={() => setDiscoveryMode("discover")}
                          className="inline-flex min-h-[34px] items-center rounded-xl bg-white border border-[#003D2B]/12 px-3 py-1 text-[11px] font-bold text-[#003D2B]"
                        >
                          {t.location.browseManually}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Low-accuracy and stale reading notices */}
                {sessionLocation.status === "granted" &&
                  (gpsQuality.isLowAccuracy || gpsQuality.isStale) && (
                    <div className="space-y-1.5">
                      {gpsQuality.isLowAccuracy && sessionLocation.accuracyMeters !== null && (
                        <p className="rounded-xl bg-[#FFF7E8] border border-[#FFC400]/50 px-3 py-2 text-[11px] font-semibold text-[#003D2B]">
                          {t.location.lowAccuracyNote(sessionLocation.accuracyMeters)}
                        </p>
                      )}
                      {gpsQuality.isStale && (
                        <p className="rounded-xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3 py-2 text-[11px] font-semibold text-[#003D2B]">
                          {t.location.staleLocationNote}
                        </p>
                      )}
                    </div>
                  )}

                {/* Confirmation-only town suggestion (never auto-switches) */}
                {townSuggestion && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#E8F3EC] border border-[#003D2B]/15 px-3.5 py-2.5 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-extrabold text-[#003D2B]">
                        {t.location.areYouNearTown(
                          pickLocalized(townSuggestion.town.name, locale),
                          townSuggestion.distanceKm
                        )}
                      </p>
                      {townSuggestion.town.status === "coming_soon" && (
                        <p className="text-[11px] font-semibold text-[#003D2B]/80">
                          {t.location.suggestedTownComingSoonNote(
                            pickLocalized(townSuggestion.town.name, locale)
                          )}
                        </p>
                      )}
                      {townSuggestion.town.status === "suspended" && (
                        <p className="text-[11px] font-semibold text-amber-900">
                          {t.location.suggestedTownSuspendedNote(
                            pickLocalized(townSuggestion.town.name, locale)
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => requestTownChange(townSuggestion.town.id)}
                        className="min-h-[34px] rounded-xl bg-[#003D2B] px-3 py-1.5 text-[11px] font-extrabold text-white"
                      >
                        {t.location.switchTownCta(pickLocalized(townSuggestion.town.name, locale))}
                      </button>
                      <button
                        type="button"
                        onClick={dismissTownSuggestion}
                        className="min-h-[34px] rounded-xl bg-white border border-[#003D2B]/12 px-2.5 py-1.5 text-[11px] font-bold text-[#003D2B]"
                      >
                        {t.location.stayHereCta}
                      </button>
                    </div>
                  </div>
                )}

                {/* Optional radius filter chips when GPS is active in Nearby mode */}
                {discoveryMode === "nearby" && sessionLocation.status === "granted" && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                    <span className="shrink-0 text-[11px] font-extrabold text-[#667085]">
                      {t.location.distanceFilterLabel}:
                    </span>
                    {([null, 1, 3, 5, 10] as const).map((km) => {
                      const active = maxRadiusKm === km;
                      return (
                        <button
                          key={km === null ? "any" : `km-${km}`}
                          type="button"
                          onClick={() => setMaxRadiusKm(km)}
                          className={`inline-flex min-h-[34px] shrink-0 items-center rounded-full px-3 py-1 text-xs font-extrabold border transition-all ${
                            active
                              ? "bg-[#003D2B] text-white border-[#003D2B]"
                              : "bg-[#FFF7E8] text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
                          }`}
                        >
                          {km === null ? t.location.anyDistance : t.location.withinKm(km)}
                        </button>
                      );
                    })}
                  </div>
                )}

                <p className="text-[11px] text-[#667085]">{t.location.sessionPrivacyNote}</p>
              </div>
            )}

            {/* Search & Products/Shops Toggle (side-by-side on desktop) */}
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              {/* Search box */}
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
                <input
                  id="explore-search"
                  name="q"
                  type="search"
                  aria-label={t.explore.searchPlaceholder}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.explore.searchPlaceholder}
                  className="w-full rounded-2xl bg-white border border-[#003D2B]/12 py-3 pl-10 pr-10 text-sm text-[#202520] placeholder:text-[#667085] focus:border-[#FF6500] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#667085]"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Products vs Shops segmented toggle (shown in Discover mode) */}
              {discoveryMode === "discover" && (
                <div className="grid grid-cols-2 rounded-2xl bg-[#E8F3EC] p-1 border border-[#003D2B]/10 md:w-[320px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewMode("products")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-all ${
                      viewMode === "products"
                        ? "bg-white text-[#003D2B] shadow-xs"
                        : "text-[#003D2B]/70"
                    }`}
                  >
                    <Utensils className="h-3.5 w-3.5" />
                    {t.explore.productsTab} ({filteredProducts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("shops")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-all ${
                      viewMode === "shops" ? "bg-white text-[#003D2B] shadow-xs" : "text-[#003D2B]/70"
                    }`}
                  >
                    <Store className="h-3.5 w-3.5" />
                    {t.explore.shopsTab} ({filteredMerchantCards.length})
                  </button>
                </div>
              )}
            </div>

            {/* Dynamic Category Filter Chips (with All Categories) */}
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 no-scrollbar md:mx-0 md:px-0 md:flex-wrap md:overflow-visible">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all ${
                  selectedCategory === "all"
                    ? "bg-[#003D2B] text-white border-[#003D2B]"
                    : "bg-white text-[#202520] border-[#003D2B]/12"
                }`}
              >
                {t.nationwide.allCategoriesLabel}
              </button>
              {effectiveCategories.map((cat) => {
                if (isEventsCategoryId(cat.id)) {
                  return (
                    <Link
                      key={cat.id}
                      href="/events"
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold border bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15 hover:border-[#FF6500]/45 transition-all"
                    >
                      <CategoryIcon iconKey={cat.icon_key} className="h-3.5 w-3.5 text-[#FF6500]" />
                      <span>{pickLocalized(cat.name, locale)}</span>
                    </Link>
                  );
                }
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all ${
                      active
                        ? "bg-[#FF6500] text-white border-[#FF6500]"
                        : "bg-white text-[#202520] border-[#003D2B]/12"
                    }`}
                  >
                    <CategoryIcon iconKey={cat.icon_key} className="h-3.5 w-3.5" />
                    <span>{pickLocalized(cat.name, locale)}</span>
                  </button>
                );
              })}
            </div>

            {/* Fulfillment Mode Filter (single clean scrollable row on mobile) */}
            <div className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-0.5 no-scrollbar md:mx-0 md:px-0 md:flex-wrap md:overflow-visible">
              {(
                [
                  { id: "all", label: t.explore.allFulfillment, icon: null },
                  { id: "self_pickup", label: t.common.selfPickup, icon: ShoppingBag },
                  { id: "merchant_delivery", label: t.common.merchantDelivery, icon: Bike },
                ] as const
              ).map((opt) => {
                const active = fulfillment === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFulfillment(opt.id)}
                    className={`inline-flex min-h-[36px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border transition-all ${
                      active
                        ? "bg-[#FFC400] text-[#003D2B] border-[#FFC400]"
                        : "bg-white text-[#667085] border-[#003D2B]/10"
                    }`}
                  >
                    {Icon && <Icon className="h-3.5 w-3.5" />}
                    {opt.label}
                  </button>
                );
              })}

              {/* Compact HT-LOC03 Facilities & Accessibility Filter Drawer Toggle */}
              <button
                type="button"
                aria-expanded={facilityFiltersOpen}
                data-testid="explore-facility-filters-toggle"
                onClick={() => setFacilityFiltersOpen((prev) => !prev)}
                className={`inline-flex min-h-[36px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all ${
                  hasFacilityFilters
                    ? "bg-[#003D2B] text-white border-[#003D2B]"
                    : "bg-white text-[#003D2B] border-[#003D2B]/15 hover:border-[#FF6500]"
                }`}
              >
                <Accessibility className={`h-3.5 w-3.5 ${hasFacilityFilters ? "text-[#FFC400]" : "text-[#FF6500]"}`} />
                <span>{t.location.filtersToggleLabel}</span>
                {hasFacilityFilters && (
                  <span className="rounded-full bg-[#FFC400] px-1.5 py-0.2 text-[10px] font-extrabold text-[#003D2B]">
                    {selectedFacilityChips.length}
                  </span>
                )}
                {facilityFiltersOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {/* Expandable HT-LOC03 Facility & Accessibility Filter Chips */}
            {(facilityFiltersOpen || hasFacilityFilters) && (
              <div
                data-testid="explore-facility-filters-panel"
                className="rounded-3xl bg-white p-3.5 border border-[#003D2B]/10 shadow-xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B] flex items-center gap-1.5">
                    <Accessibility className="h-3.5 w-3.5 text-[#FF6500]" />
                    {t.location.filtersToggleLabel}
                  </span>
                  {hasFacilityFilters && (
                    <button
                      type="button"
                      onClick={() => setSelectedFacilityChips([])}
                      className="text-[11px] font-extrabold text-[#FF6500] hover:underline"
                    >
                      {t.location.clearFacilityFilters}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EXPLORE_FACILITY_FILTER_CHIP_IDS.map((chipId) => {
                    const active = selectedFacilityChips.includes(chipId);
                    return (
                      <button
                        key={chipId}
                        type="button"
                        aria-pressed={active}
                        data-testid={`facility-chip-${chipId}`}
                        onClick={() => toggleFacilityChip(chipId)}
                        className={`inline-flex min-h-[34px] items-center rounded-full px-3 py-1 text-xs font-bold border transition-all ${
                          active
                            ? "bg-[#003D2B] text-white border-[#003D2B]"
                            : "bg-[#FFF7E8] text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
                        }`}
                      >
                        {t.location.filterChips[chipId]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Non-blocking error notice if cached results are still displayed */}
            {(fetchState === "network_error" || fetchState === "unavailable") && activeCount > 0 && (
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#003D2B]">
                <span className="font-semibold">
                  {fetchState === "network_error"
                    ? t.states.networkErrorTitle
                    : t.states.catalogUnavailableTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setRetryCounter((n) => n + 1)}
                  className="shrink-0 font-extrabold text-[#FF6500] hover:underline"
                >
                  {t.states.retryCta}
                </button>
              </div>
            )}

            {/* Explicit Results States */}
            {isInitialLoading ? (
              <div className="space-y-3 pt-1" aria-busy="true">
                <p className="text-xs font-semibold text-[#667085]">{t.states.initialLoading}</p>
                {viewMode === "products" ? (
                  <div className="grid grid-cols-2 gap-3">
                    <ProductCardSkeleton />
                    <ProductCardSkeleton />
                    <ProductCardSkeleton />
                    <ProductCardSkeleton />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <MerchantCardSkeleton />
                    <MerchantCardSkeleton />
                    <MerchantCardSkeleton />
                  </div>
                )}
              </div>
            ) : hasErrorWithoutData ? (
              <div className="rounded-3xl bg-white p-7 text-center border border-[#FF6500]/20 space-y-2.5">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500]">
                  {fetchState === "network_error" ? (
                    <WifiOff className="h-6 w-6" />
                  ) : (
                    <AlertCircle className="h-6 w-6" />
                  )}
                </div>
                <h3 className="text-base font-extrabold text-[#003D2B]">
                  {fetchState === "network_error"
                    ? t.states.networkErrorTitle
                    : t.states.catalogUnavailableTitle}
                </h3>
                <p className="text-xs text-[#667085] leading-relaxed">
                  {fetchState === "network_error"
                    ? t.states.networkErrorBody
                    : t.states.catalogUnavailableBody}
                </p>
                <button
                  type="button"
                  onClick={() => setRetryCounter((n) => n + 1)}
                  className="mt-2 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t.states.retryCta}
                </button>
              </div>
            ) : activeCount === 0 ? (
              <div className="rounded-3xl bg-white p-7 text-center border border-[#003D2B]/10 space-y-2.5">
                {hasActiveFilters ? (
                  <>
                    <h3 className="text-base font-extrabold text-[#003D2B]">
                      {hasFacilityFilters && merchantCards.length > 0
                        ? t.location.noFacilityMatchesTitle
                        : t.explore.noResultsTitle}
                    </h3>
                    <p className="text-xs text-[#667085] leading-relaxed">
                      {hasFacilityFilters && merchantCards.length > 0
                        ? t.location.noFacilityMatchesBody
                        : t.explore.noResultsBody}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                      {hasFacilityFilters && (
                        <button
                          type="button"
                          onClick={() => setSelectedFacilityChips([])}
                          className="rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
                        >
                          {t.location.clearFacilityFilters}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                      >
                        {t.explore.resetFilters}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                      <Store className="h-6 w-6" />
                    </div>
                    <h3 className="text-base font-extrabold text-[#003D2B]">
                      {t.home.liveEmptyTownTitle}
                    </h3>
                    <p className="text-xs text-[#667085] leading-relaxed">
                      {t.merchant.emptyTownPrompt(activeTownName)}
                    </p>
                    <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setRetryCounter((n) => n + 1)}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#FF6500]" />
                        {t.home.liveEmptyRefreshCta}
                      </button>
                      <Link
                        href={buildBecomeMerchantHref(activeTown.id)}
                        className="inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                      >
                        <span>{t.merchant.emptyTownCta}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </>
                )}
              </div>
            ) : discoveryMode === "nearby" && sessionLocation.status === "granted" ? (
              <div className="space-y-5">
                {nearbyRanking.withDistance.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {nearbyRanking.withDistance.map((item) => (
                      <ShopCard
                        key={item.card.outlet.id}
                        card={item.card}
                        distanceMeters={item.distanceMeters}
                        matchedEvidence={matchedEvidenceByOutletId.get(item.card.outlet.id)}
                      />
                    ))}
                  </div>
                ) : maxRadiusKm !== null && nearbyRanking.excludedByRadiusCount > 0 ? (
                  <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 space-y-2.5">
                    <p className="text-sm font-extrabold text-[#003D2B]">
                      {t.location.noOutletsWithinRadius(maxRadiusKm, activeTownName)}
                    </p>
                    <button
                      type="button"
                      onClick={() => setMaxRadiusKm(null)}
                      className="inline-flex min-h-[38px] items-center rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
                    >
                      {t.location.showAnyDistance}
                    </button>
                  </div>
                ) : null}

                {nearbyRanking.withoutCoordinates.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-start gap-2">
                      <MapPin className="h-4 w-4 text-[#667085] shrink-0 mt-0.5" />
                      <div>
                        <h2 className="text-sm font-extrabold text-[#003D2B]">
                          {t.location.unknownLocationSectionTitle} (
                          {nearbyRanking.withoutCoordinates.length})
                        </h2>
                        <p className="text-xs text-[#667085]">
                          {t.location.unknownLocationSectionNote}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      {nearbyRanking.withoutCoordinates.map((card) => (
                        <ShopCard
                          key={card.outlet.id}
                          card={card}
                          showUnknownDistance
                          matchedEvidence={matchedEvidenceByOutletId.get(card.outlet.id)}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : viewMode === "products" && discoveryMode === "discover" ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onQuickAdd={handleQuickAdd}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredMerchantCards.map((card) => (
                  <ShopCard
                    key={card.outlet.id}
                    card={card}
                    distanceMeters={distanceByOutletId.get(card.outlet.id) ?? null}
                    matchedEvidence={matchedEvidenceByOutletId.get(card.outlet.id)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <FloatingRequestBar aboveBottomNav />

      {customizingTarget && (
        <CustomizationModal
          product={customizingTarget.product}
          merchant={customizingTarget.merchant}
          outlet={customizingTarget.outlet}
          onClose={() => setCustomizingTarget(null)}
        />
      )}
    </div>
  );
}
