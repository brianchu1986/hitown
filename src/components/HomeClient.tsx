"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Award,
  Compass,
  Heart,
  History,
  LayoutGrid,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  WifiOff,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AskHiTownAi } from "@/components/AskHiTownAi";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CustomizationModal } from "@/components/CustomizationModal";
import { ExplorerMissionsCard } from "@/components/ExplorerMissionsCard";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { HappeningInTownSection } from "@/components/HappeningInTownSection";
import { ProductCard } from "@/components/ProductCard";
import { ShopCard } from "@/components/ShopCard";
import { MerchantCardSkeleton, ProductCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { TownStatusCard } from "@/components/TownStatusCard";
import { useCatalogFreshness } from "@/components/useCatalogFreshness";
import { pickLocalized } from "@/lib/i18n";
import { computeHaversineDistanceMeters, getOutletCoordinates } from "@/lib/location";
import {
  getDynamicCategoryTileStyle,
  isEventsCategoryActive,
  isEventsCategoryId,
  sortMarketplaceCategoriesWithEventsLast,
} from "@/lib/marketplace-categories";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import {
  buildPersonalizedHomeSections,
  computeExplorerSummary,
} from "@/lib/personalization";
import { normalizeTownId } from "@/lib/pricing";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  CommunityEvent,
  EditorialCollection,
  MalaysiaState,
  MarketplaceCompatibility,
  MarketplaceFreePlanOffer,
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface HomeClientProps {
  states?: MalaysiaState[];
  towns: Town[];
  categories: Category[];
  collections: EditorialCollection[];
  merchantCards: MerchantOutletCard[];
  products: ProductWithOutlet[];
  initialEvents?: CommunityEvent[];
  initialEventsEnabled?: boolean;
  initialEventsPreviewMode?: boolean;
  freePlanOffer?: MarketplaceFreePlanOffer | null;
  compatibility?: MarketplaceCompatibility | null;
  source?: "live" | "supabase" | "seed";
  initialLiveSyncError?: string;
}

export function HomeClient({
  states: initialStates,
  towns: initialTowns,
  categories: initialCategories,
  collections,
  merchantCards: initialMerchantCards,
  products: initialProducts,
  initialEvents = [],
  initialEventsEnabled = false,
  initialEventsPreviewMode = false,
  freePlanOffer: initialFreePlanOffer,
  compatibility: initialCompatibility,
  initialLiveSyncError,
}: HomeClientProps) {
  const router = useRouter();
  const {
    hydrated,
    locale,
    t,
    townId,
    towns: appTowns,
    compatibility: appCompatibility,
    syncMarketplaceMeta,
    syncLiveTownCatalog,
    expireLiveTownCatalog,
    fetchLiveTownCatalog,
    openTownPicker,
    requestTownChange,
    sessionLocation,
    townSuggestion,
    requestSessionLocation,
    clearSessionLocation,
    dismissTownSuggestion,
    personalization,
    authUser,
    addItemToCart,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState("");
  const [towns, setTowns] = useState<Town[]>(initialTowns);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [merchantCards, setMerchantCards] = useState<MerchantOutletCard[]>(initialMerchantCards);
  const [products, setProducts] = useState<ProductWithOutlet[]>(initialProducts);
  const [townEvents, setTownEvents] = useState<CommunityEvent[]>(initialEvents);
  const [catalogFetchedAtMs, setCatalogFetchedAtMs] = useState<number>(() => Date.now());
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [catalogError, setCatalogError] = useState<"network" | "unavailable" | null>(
    initialLiveSyncError ? "unavailable" : null
  );
  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  const loadedTownRef = useRef<string>("batu_pahat");
  const loadedEventsTownRef = useRef<string>("batu_pahat");
  const eventsEtagByTownRef = useRef<Map<string, string>>(new Map());

  // Sync server-rendered nationwide metadata into AppProvider
  useEffect(() => {
    syncMarketplaceMeta({
      states: initialStates,
      towns: initialTowns,
      categories: initialCategories,
      freePlanOffer: initialFreePlanOffer,
      compatibility: initialCompatibility,
    });
  }, [
    initialStates,
    initialTowns,
    initialCategories,
    initialFreePlanOffer,
    initialCompatibility,
    syncMarketplaceMeta,
  ]);

  const effectiveTowns = towns.length > 0 ? towns : appTowns;
  const effectiveCategories = useMemo(
    () => sortMarketplaceCategoriesWithEventsLast(categories),
    [categories]
  );
  const eventsEnabled =
    isEventsCategoryActive(effectiveCategories) ||
    Boolean(initialEventsEnabled && initialEventsPreviewMode);
  const effectiveCompatibility = initialCompatibility ?? appCompatibility;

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
  const isTownActive = !postalParentContext && activeTown.status === "active";

  // Automatically load/revalidate catalog whenever the selected town changes
  useEffect(() => {
    if (!isTownActive) {
      // Never retain stale merchants when switching to a coming_soon or suspended town
      setMerchantCards([]);
      setProducts([]);
      setCatalogError(null);
      loadedTownRef.current = normalizedTownId;
      return;
    }

    if (loadedTownRef.current === normalizedTownId) {
      return;
    }

    let active = true;
    loadedTownRef.current = normalizedTownId;
    setMerchantCards([]);
    setProducts([]);
    setRefreshingLive(true);
    setCatalogError(null);

    fetchLiveTownCatalog(normalizedTownId)
      .then((result) => {
        if (!active) return;
        if (result.towns && result.towns.length > 0) setTowns(result.towns);
        if (result.categories) setCategories(result.categories);
        setMerchantCards(result.merchantCards);
        setProducts(result.products);
        setCatalogFetchedAtMs(result.fetchedAtMs);
        setCatalogError(result.errorKind);
      })
      .finally(() => {
        if (active) setRefreshingLive(false);
      });

    return () => {
      active = false;
    };
  }, [normalizedTownId, isTownActive, fetchLiveTownCatalog]);

  // Reload town-scoped community events on town switch (only when events_activities is enabled)
  useEffect(() => {
    if (!eventsEnabled || !isTownActive) {
      setTownEvents([]);
      loadedEventsTownRef.current = normalizedTownId;
      return;
    }

    if (loadedEventsTownRef.current === normalizedTownId) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    loadedEventsTownRef.current = normalizedTownId;
    // Clear stale events immediately when switching towns
    setTownEvents([]);

    const headers: Record<string, string> = {};
    const prevEtag = eventsEtagByTownRef.current.get(normalizedTownId);
    if (prevEtag) {
      headers["If-None-Match"] = prevEtag;
    }

    fetch(`/api/events?town=${encodeURIComponent(normalizedTownId)}&sweep=1&limit=20`, {
      headers,
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!active || res.status === 304) return;
        if (!res.ok) {
          setTownEvents([]);
          return;
        }
        const etag = res.headers.get("ETag");
        if (etag) {
          eventsEtagByTownRef.current.set(normalizedTownId, etag);
        }
        const data = (await res.json()) as { enabled?: boolean; events?: CommunityEvent[] };
        if (!active) return;
        if (data.enabled && Array.isArray(data.events)) {
          setTownEvents(data.events);
        } else {
          setTownEvents([]);
        }
      })
      .catch(() => {
        // Non-blocking on Home: collapse cleanly if events fetch fails
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [normalizedTownId, isTownActive, eventsEnabled]);

  const townProducts = useMemo(
    () => products.filter((p) => normalizeTownId(p.town_id) === normalizedTownId),
    [products, normalizedTownId]
  );

  // Cap Home horizontal popular shelf to 10 items to keep initial mobile DOM light & fast
  const popularProducts = useMemo(
    () => townProducts.filter((p) => p.is_popular).slice(0, 10),
    [townProducts]
  );

  const townMerchants = useMemo(
    () => merchantCards.filter((c) => normalizeTownId(c.outlet.town_id) === normalizedTownId),
    [merchantCards, normalizedTownId]
  );

  // Share live town catalog snapshot with AppProvider so Me hub avoids redundant `/api/catalog` calls
  useEffect(() => {
    if (!isTownActive) return;
    syncLiveTownCatalog({
      townId: normalizedTownId,
      merchantCards: townMerchants,
      products: townProducts,
      fetchedAtMs: catalogFetchedAtMs,
      expired: catalogError !== null,
    });
  }, [
    isTownActive,
    normalizedTownId,
    townMerchants,
    townProducts,
    catalogFetchedAtMs,
    catalogError,
    syncLiveTownCatalog,
  ]);

  const activeCategoryIdSet = useMemo(
    () => new Set(effectiveCategories.map((c) => c.id)),
    [effectiveCategories]
  );

  const personalizedSections = useMemo(() => {
    if (!hydrated) {
      return {
        yourFavourites: { merchants: [], products: [] },
        continueExploring: { merchants: [], products: [] },
        recentlyViewed: { merchants: [], products: [] },
        recommendedForYou: { products: [] },
        discoverSomethingNew: { merchants: [], products: [] },
      };
    }
    return buildPersonalizedHomeSections(personalization, {
      townId: normalizedTownId,
      townStatus: activeTown.status,
      catalogExpired: catalogError !== null,
      activeCategoryIds: activeCategoryIdSet,
      merchantCards: townMerchants,
      products: townProducts,
    });
  }, [
    hydrated,
    personalization,
    normalizedTownId,
    activeTown.status,
    catalogError,
    activeCategoryIdSet,
    townMerchants,
    townProducts,
  ]);

  const isSignedIn = Boolean(authUser);

  const explorerSummary = useMemo(
    () =>
      computeExplorerSummary(personalization, activeTown.id, effectiveTowns, 5, {
        authoritativeOnly: true,
      }),
    [personalization, activeTown.id, effectiveTowns]
  );

  const handleRefreshLive = useCallback(async () => {
    setRefreshingLive(true);
    try {
      const result = await fetchLiveTownCatalog(normalizedTownId, { forceRefresh: true });
      if (result.towns && result.towns.length > 0) setTowns(result.towns);
      if (result.categories && result.categories.length > 0) {
        setCategories(result.categories);
      }
      setCatalogError(result.errorKind);
      if (result.ok) {
        setMerchantCards(result.merchantCards);
        setProducts(result.products);
        setCatalogFetchedAtMs(result.fetchedAtMs);
      }
    } finally {
      setRefreshingLive(false);
    }
  }, [normalizedTownId, fetchLiveTownCatalog]);

  const handleCatalogExpire = useCallback(() => {
    setMerchantCards([]);
    setProducts([]);
    setCatalogError("unavailable");
    expireLiveTownCatalog(normalizedTownId);
  }, [expireLiveTownCatalog, normalizedTownId]);

  useCatalogFreshness({
    enabled: isTownActive && (merchantCards.length > 0 || products.length > 0),
    fetchedAtMs: catalogFetchedAtMs,
    isRefreshing: refreshingLive,
    onBackgroundRefresh: () => {
      void handleRefreshLive();
    },
    onExpire: handleCatalogExpire,
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/explore?q=${encodeURIComponent(q)}` : "/explore");
  };

  const handleQuickAdd = useCallback(
    (product: ProductWithOutlet) => {
      const match = merchantCards.find((c) => c.outlet.id === product.outlet_id);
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
    [merchantCards, addItemToCart]
  );

  const activeTownName = pickLocalized(activeTown.name, locale);
  const becomeMerchantHref = buildBecomeMerchantHref(
    activeTown.id,
    activeTown.state_slug,
    effectiveTowns
  );

  const outletDistanceById = useMemo(() => {
    const map = new Map<string, number>();
    if (sessionLocation.status !== "granted" || !sessionLocation.coordinates) {
      return map;
    }
    for (const card of townMerchants) {
      const coords = getOutletCoordinates(card.outlet);
      if (coords) {
        const dist = computeHaversineDistanceMeters(sessionLocation.coordinates, coords);
        if (dist !== null) {
          map.set(card.outlet.id, dist);
        }
      }
    }
    return map;
  }, [sessionLocation.status, sessionLocation.coordinates, townMerchants]);

  const homeLocationErrorMessage =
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

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="cream" towns={effectiveTowns} />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-6 lg:space-y-8 pb-8">
        {/* Hero Greeting & Search */}
        <section className="space-y-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-[#003D2B] leading-tight">
                {t.home.greetingPrefix} {activeTownName}!
              </h1>
              <p className="mt-1 text-xs sm:text-sm font-semibold text-[#667085]">{t.tagline}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <button
                type="button"
                onClick={openTownPicker}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-[#E8F3EC] px-3 py-1.5 text-[11px] font-extrabold text-[#003D2B] hover:bg-[#dcebe1] active:scale-95 transition-all"
              >
                <MapPin className="h-3.5 w-3.5 text-[#FF6500]" />
                <span>{activeTown.state}</span>
              </button>

              {sessionLocation.status === "granted" ? (
                <div className="inline-flex items-center gap-1">
                  <Link
                    href="/explore?mode=nearby"
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[#003D2B] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#004D36] active:scale-95 transition-all"
                  >
                    <LocateFixed className="h-3.5 w-3.5 text-[#FFC400]" />
                    <span>{t.location.nearbyActive}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={clearSessionLocation}
                    aria-label={t.location.clearLocation}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white border border-[#003D2B]/12 text-[#667085] hover:text-[#003D2B] transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={sessionLocation.status === "locating"}
                  onClick={requestSessionLocation}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-white border border-[#003D2B]/12 px-3 py-1.5 text-[11px] font-extrabold text-[#003D2B] hover:border-[#FF6500] active:scale-95 disabled:opacity-60 transition-all"
                >
                  {sessionLocation.status === "locating" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF6500]" />
                  ) : (
                    <LocateFixed className="h-3.5 w-3.5 text-[#FF6500]" />
                  )}
                  <span>
                    {sessionLocation.status === "locating"
                      ? t.location.locating
                      : t.location.findNearby}
                  </span>
                </button>
              )}
            </div>
          </div>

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
                  className="min-h-[34px] rounded-xl bg-[#003D2B] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#004D36] transition-colors"
                >
                  {t.location.switchTownCta(pickLocalized(townSuggestion.town.name, locale))}
                </button>
                <button
                  type="button"
                  onClick={dismissTownSuggestion}
                  className="min-h-[34px] rounded-xl bg-white/85 border border-[#003D2B]/12 px-2.5 py-1.5 text-[11px] font-bold text-[#003D2B]"
                >
                  {t.location.stayHereCta}
                </button>
              </div>
            </div>
          )}

          {homeLocationErrorMessage && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white border border-[#FF6500]/25 px-3.5 py-2 text-xs text-[#003D2B]">
              <p className="font-semibold text-[#667085] leading-snug flex-1 min-w-[200px]">
                {homeLocationErrorMessage}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={requestSessionLocation}
                  className="font-extrabold text-[#FF6500] hover:underline"
                >
                  {t.location.tryAgain}
                </button>
                <button
                  type="button"
                  onClick={clearSessionLocation}
                  aria-label={t.location.clearLocation}
                  className="text-[#667085] hover:text-[#003D2B]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSearchSubmit} className="relative max-w-2xl">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#667085]" />
            <input
              id="home-search"
              name="q"
              type="search"
              aria-label={t.home.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.home.searchPlaceholder}
              className="w-full rounded-full bg-white border border-[#003D2B]/12 py-3.5 pl-11 pr-12 text-sm font-medium text-[#202520] placeholder:text-[#667085] shadow-[0_6px_20px_rgba(0,61,43,0.05)] focus:border-[#FF6500] focus:ring-2 focus:ring-[#FF6500]/15 focus:outline-none"
            />
            {searchQuery.trim() && (
              <button
                type="submit"
                aria-label="Search"
                className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-[#FF6500] text-white"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </form>
        </section>

        {!isTownActive ? (
          <>
            <TownStatusCard town={activeTown} postalParentContext={postalParentContext} />
            <AskHiTownAi
              activeTownId={activeTown.id}
              activeTownName={activeTownName}
              variant="home"
            />
          </>
        ) : (
          <>
            {/* 3. Happening in Town (immediately below main search bar, above AI & Explore your town) */}
            <HappeningInTownSection
              townName={activeTownName}
              events={townEvents}
              eventsEnabled={eventsEnabled && isTownActive}
              previewMode={initialEventsPreviewMode}
            />

            {/* 4. Ask Hi!Town AI Local Discovery Assistant */}
            <AskHiTownAi
              activeTownId={activeTown.id}
              activeTownName={activeTownName}
              variant="home"
            />

            {/* 5. Explore your town — Dynamic Responsive Marketplace Category Strip (Events & Activities placed last when enabled) */}
            <section data-testid="explore-your-town-section">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-extrabold text-[#003D2B]">
                  {t.home.categoriesTitle}
                </h2>
                <Link
                  href="/explore"
                  className="inline-flex min-h-[32px] items-center text-xs font-extrabold text-[#FF6500] hover:underline"
                >
                  {t.nationwide.allCategoriesLabel}
                </Link>
              </div>
              <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-12 md:gap-3 md:overflow-visible">
                <Link
                  href="/explore"
                  className="group flex w-[68px] shrink-0 md:w-auto flex-col items-center text-center active:scale-95 transition-transform motion-reduce:transition-none"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#003D2B]/15 bg-[#003D2B] text-[#FFC400] shadow-xs transition-transform group-hover:-translate-y-0.5 motion-reduce:transition-none">
                    <LayoutGrid className="h-5 w-5" strokeWidth={2.3} />
                  </div>
                  <span className="mt-1.5 text-[11px] font-bold text-[#003D2B] leading-tight line-clamp-2">
                    {t.nationwide.allCategoriesLabel}
                  </span>
                </Link>

                {effectiveCategories.map((cat) => {
                  const tileStyle = getDynamicCategoryTileStyle(cat.accent_color);
                  const isEvents = isEventsCategoryId(cat.id);
                  const href = isEvents
                    ? "/events"
                    : `/explore?category=${encodeURIComponent(cat.id)}`;
                  return (
                    <Link
                      key={cat.id}
                      href={href}
                      data-category-id={cat.id}
                      className="group flex w-[68px] shrink-0 md:w-auto flex-col items-center text-center active:scale-95 transition-transform motion-reduce:transition-none"
                    >
                      <div
                        style={tileStyle}
                        className="flex h-12 w-12 items-center justify-center rounded-2xl border shadow-xs transition-transform group-hover:-translate-y-0.5 motion-reduce:transition-none"
                      >
                        <CategoryIcon iconKey={cat.icon_key} className="h-5 w-5" strokeWidth={2.3} />
                      </div>
                      <span className="mt-1.5 text-[11px] font-bold text-[#202520] leading-tight line-clamp-2">
                        {pickLocalized(cat.name, locale)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* Local Explorer & Missions Card (Authenticated) OR Clean Preview (Guest) */}
            {isSignedIn ? (
              <ExplorerMissionsCard
                variant="home"
                activeTown={activeTown}
                towns={effectiveTowns}
                explorerSummary={explorerSummary}
              />
            ) : (
              <Link
                href="/me#account"
                className="block rounded-3xl bg-[#003D2B] p-4 text-white shadow-[0_10px_28px_rgba(0,61,43,0.18)] relative overflow-hidden active:scale-[0.99] transition-transform"
              >
                <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#FFC400]/15" />
                <div className="relative flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFC400] text-[#003D2B] shadow-xs">
                    <Award className="h-6 w-6" strokeWidth={2.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#FFC400]">
                      {activeTownName} · {t.account.guestPreviewBadge}
                    </span>
                    <p className="mt-1 text-sm font-extrabold text-white">
                      {t.account.guestPreviewTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#E8F3EC]/85 leading-relaxed">
                      {t.account.guestPreviewBody}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-[#FFC400] px-3 py-1.5 text-[11px] font-extrabold text-[#003D2B]">
                      <span>{t.account.guestPreviewCta}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Link>
            )}

            {/* Personalized Section 1: Your Favourites (omitted when empty) */}
            {(personalizedSections.yourFavourites.merchants.length > 0 ||
              personalizedSections.yourFavourites.products.length > 0) && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-1.5">
                      <Heart className="h-4 w-4 text-[#FF6500] fill-[#FF6500]" />
                      {t.personalization.yourFavouritesTitle}
                    </h2>
                    <p className="text-xs text-[#667085]">
                      {t.personalization.yourFavouritesSubtitle}
                    </p>
                  </div>
                  <Link href="/me#saved" className="shrink-0 text-xs font-extrabold text-[#FF6500]">
                    {t.common.viewAll}
                  </Link>
                </div>

                {personalizedSections.yourFavourites.merchants.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {personalizedSections.yourFavourites.merchants.map((card) => (
                      <ShopCard key={`fav-${card.outlet.id}`} card={card} />
                    ))}
                  </div>
                )}

                {personalizedSections.yourFavourites.products.length > 0 && (
                  <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                    {personalizedSections.yourFavourites.products.map((product) => (
                      <ProductCard
                        key={`fav-p-${product.id}`}
                        product={product}
                        onQuickAdd={handleQuickAdd}
                        compact
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Personalized Section 2: Continue Exploring (omitted when empty) */}
            {(personalizedSections.continueExploring.merchants.length > 0 ||
              personalizedSections.continueExploring.products.length > 0) && (
              <section className="space-y-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-1.5">
                    <Compass className="h-4 w-4 text-[#FF6500]" />
                    {t.personalization.continueExploringTitle}
                  </h2>
                  <p className="text-xs text-[#667085]">
                    {t.personalization.continueExploringSubtitle}
                  </p>
                </div>

                {personalizedSections.continueExploring.merchants.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {personalizedSections.continueExploring.merchants.map((card) => (
                      <ShopCard key={`cont-${card.outlet.id}`} card={card} />
                    ))}
                  </div>
                )}

                {personalizedSections.continueExploring.products.length > 0 && (
                  <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                    {personalizedSections.continueExploring.products.map((product) => (
                      <ProductCard
                        key={`cont-p-${product.id}`}
                        product={product}
                        onQuickAdd={handleQuickAdd}
                        compact
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Personalized Section 3: Recently Viewed (omitted when empty) */}
            {(personalizedSections.recentlyViewed.merchants.length > 0 ||
              personalizedSections.recentlyViewed.products.length > 0) && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-1.5">
                      <History className="h-4 w-4 text-[#003D2B]" />
                      {t.personalization.recentlyViewedTitle}
                    </h2>
                    <p className="text-xs text-[#667085]">
                      {t.personalization.recentlyViewedSubtitle}
                    </p>
                  </div>
                  <Link href="/me#recent" className="shrink-0 text-xs font-extrabold text-[#FF6500]">
                    {t.common.viewAll}
                  </Link>
                </div>

                {personalizedSections.recentlyViewed.merchants.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {personalizedSections.recentlyViewed.merchants.map((card) => (
                      <ShopCard key={`rec-${card.outlet.id}`} card={card} />
                    ))}
                  </div>
                )}

                {personalizedSections.recentlyViewed.products.length > 0 && (
                  <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                    {personalizedSections.recentlyViewed.products.map((product) => (
                      <ProductCard
                        key={`rec-p-${product.id}`}
                        product={product}
                        onQuickAdd={handleQuickAdd}
                        compact
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Personalized Section 4: Recommended for You (omitted when empty) */}
            {personalizedSections.recommendedForYou.products.length > 0 && (
              <section className="space-y-2.5">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#FF6500]" />
                    {t.personalization.recommendedTitle}
                  </h2>
                  <p className="text-xs text-[#667085]">
                    {t.personalization.recommendedSubtitle}
                  </p>
                </div>
                <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                  {personalizedSections.recommendedForYou.products.map((product) => (
                    <ProductCard
                      key={`rec-u-${product.id}`}
                      product={product}
                      onQuickAdd={handleQuickAdd}
                      compact
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Personalized Section 5: Discover Something New (omitted when empty) */}
            {(personalizedSections.discoverSomethingNew.merchants.length > 0 ||
              personalizedSections.discoverSomethingNew.products.length > 0) && (
              <section className="space-y-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#003D2B]" />
                    {t.personalization.discoverNewTitle}
                  </h2>
                  <p className="text-xs text-[#667085]">
                    {t.personalization.discoverNewSubtitle}
                  </p>
                </div>

                {personalizedSections.discoverSomethingNew.merchants.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {personalizedSections.discoverSomethingNew.merchants.map((card) => (
                      <ShopCard key={`disc-${card.outlet.id}`} card={card} />
                    ))}
                  </div>
                )}

                {personalizedSections.discoverSomethingNew.products.length > 0 && (
                  <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                    {personalizedSections.discoverSomethingNew.products.map((product) => (
                      <ProductCard
                        key={`disc-p-${product.id}`}
                        product={product}
                        onQuickAdd={handleQuickAdd}
                        compact
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Editorial Neighborhood Story Card (only if present; empty in live mode when no curated stories) */}
            {collections.length > 0 && (
              <section>
                <h2 className="text-sm font-extrabold text-[#003D2B] mb-2.5">
                  {t.home.editorialSectionTitle}
                </h2>
                {collections.map((col) => (
                  <Link
                    key={col.id}
                    href={col.target_href}
                    className="group block overflow-hidden rounded-3xl bg-white border border-[#003D2B]/10 shadow-[0_10px_28px_rgba(0,61,43,0.08)]"
                  >
                    <div className="relative h-48 w-full overflow-hidden bg-[#E8F3EC]">
                      <img
                        src={col.image_url}
                        alt={pickLocalized(col.title, locale)}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#003D2B]/90 via-[#003D2B]/25 to-transparent" />
                      <div className="absolute top-3 left-3">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E8]/95 px-3 py-1 text-[11px] font-extrabold text-[#003D2B] shadow-xs">
                          <Sparkles className="h-3 w-3 text-[#FF6500]" />
                          {pickLocalized(col.eyebrow, locale)}
                        </span>
                      </div>
                      <div className="absolute bottom-3.5 left-4 right-4 text-white">
                        <h3 className="text-lg font-extrabold leading-snug">
                          {pickLocalized(col.title, locale)}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-white/90 leading-relaxed">
                          {pickLocalized(col.subtitle, locale)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between px-4 py-3 bg-white">
                      <span className="text-xs font-extrabold text-[#003D2B]">
                        {pickLocalized(col.cta_label, locale)}
                      </span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FF6500] text-white transition-transform group-hover:translate-x-0.5">
                        <ArrowRight className="h-4 w-4" />
                      </span>
                    </div>
                  </Link>
                ))}
              </section>
            )}

            {/* Product-First Shelf: Popular Near You Today */}
            {refreshingLive && popularProducts.length === 0 ? (
              <section aria-busy="true">
                <div className="mb-2.5 space-y-1">
                  <h2 className="text-base font-extrabold text-[#003D2B]">
                    {t.home.popularTitle}
                  </h2>
                  <p className="text-xs text-[#667085]">{t.states.initialLoading}</p>
                </div>
                <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar">
                  <ProductCardSkeleton compact />
                  <ProductCardSkeleton compact />
                </div>
              </section>
            ) : popularProducts.length > 0 ? (
              <section>
                <div className="flex items-end justify-between gap-2 mb-2.5">
                  <div>
                    <h2 className="text-base font-extrabold text-[#003D2B]">
                      {t.home.popularTitle}
                    </h2>
                    <p className="text-xs text-[#667085]">{t.home.popularSubtitle}</p>
                  </div>
                  <Link
                    href="/explore?view=products"
                    className="shrink-0 text-xs font-extrabold text-[#FF6500]"
                  >
                    {t.common.viewAll}
                  </Link>
                </div>

                <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:overflow-visible">
                  {popularProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onQuickAdd={handleQuickAdd}
                      compact
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Merchant-First Shelf: Shops in Town */}
            <section>
              <div className="flex items-end justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B]">
                    {t.home.shopsTitle} · {activeTownName}
                  </h2>
                  <p className="text-xs text-[#667085]">{t.home.shopsSubtitle}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {refreshingLive && townMerchants.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[10px] font-extrabold text-[#003D2B]">
                      <RefreshCw className="h-3 w-3 animate-spin" />
                      {t.states.backgroundRefreshing}
                    </span>
                  )}
                  {townMerchants.length > 0 && (
                    <Link
                      href="/explore?view=shops"
                      className="text-xs font-extrabold text-[#FF6500]"
                    >
                      {t.common.viewAll}
                    </Link>
                  )}
                </div>
              </div>

              {refreshingLive && townMerchants.length === 0 ? (
                <div className="space-y-3" aria-busy="true">
                  <p className="text-xs font-semibold text-[#667085]">{t.states.initialLoading}</p>
                  <MerchantCardSkeleton />
                  <MerchantCardSkeleton />
                </div>
              ) : catalogError && townMerchants.length === 0 ? (
                <div className="rounded-3xl bg-white p-6 text-center border border-[#FF6500]/20 shadow-xs space-y-2.5">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500]">
                    {catalogError === "network" ? (
                      <WifiOff className="h-6 w-6" />
                    ) : (
                      <AlertCircle className="h-6 w-6" />
                    )}
                  </div>
                  <h3 className="text-base font-extrabold text-[#003D2B]">
                    {catalogError === "network"
                      ? t.states.networkErrorTitle
                      : t.states.catalogUnavailableTitle}
                  </h3>
                  <p className="text-xs text-[#667085] leading-relaxed">
                    {catalogError === "network"
                      ? t.states.networkErrorBody
                      : t.states.catalogUnavailableBody}
                  </p>
                  <button
                    type="button"
                    disabled={refreshingLive}
                    onClick={handleRefreshLive}
                    className="mt-2 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingLive ? "animate-spin" : ""}`} />
                    {t.states.retryCta}
                  </button>
                </div>
              ) : townMerchants.length === 0 ? (
                <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-xs">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                    <Store className="h-6 w-6" />
                  </div>
                  <h3 className="mt-3 text-base font-extrabold text-[#003D2B]">
                    {t.home.liveEmptyTownTitle}
                  </h3>
                  <p className="mt-1.5 text-xs text-[#667085] leading-relaxed">
                    {t.home.liveEmptyTownBody}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={refreshingLive}
                      onClick={handleRefreshLive}
                      className="inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshingLive ? "animate-spin" : ""}`} />
                      {t.home.liveEmptyRefreshCta}
                    </button>
                    <Link
                      href={becomeMerchantHref}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                    >
                      <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                      {t.merchant.emptyTownCta}
                    </Link>
                  </div>
                  <p className="mt-3 text-[11px] text-[#667085] leading-relaxed">
                    {t.merchant.emptyTownPrompt(activeTownName)}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {catalogError && (
                    <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#003D2B]">
                      <span className="font-semibold">
                        {catalogError === "network"
                          ? t.states.networkErrorTitle
                          : t.states.catalogUnavailableTitle}
                      </span>
                      <button
                        type="button"
                        onClick={handleRefreshLive}
                        className="shrink-0 font-extrabold text-[#FF6500] hover:underline"
                      >
                        {t.states.retryCta}
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {townMerchants.map((card) => (
                      <ShopCard
                        key={card.outlet.id}
                        card={card}
                        distanceMeters={outletDistanceById.get(card.outlet.id) ?? null}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Town-Aware Community Merchant Recruitment Banner */}
            <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500] border border-[#FF6500]/20">
                  <Store className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="inline-block rounded-full bg-[#E8F3EC] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    {t.merchant.homeBannerBadge} · {activeTownName}
                  </span>
                  <h3 className="mt-1 text-sm font-extrabold text-[#003D2B] leading-snug">
                    {t.merchant.homeBannerTitle}
                  </h3>
                  <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                    {t.merchant.homeBannerDesc}
                  </p>
                  <Link
                    href={becomeMerchantHref}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#004D36] transition-colors"
                  >
                    <span>{t.merchant.homeBannerCta}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#FFC400]" />
                  </Link>
                </div>
              </div>
            </section>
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
