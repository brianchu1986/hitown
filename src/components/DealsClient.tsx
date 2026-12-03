"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Flame,
  Plus,
  RefreshCw,
  Sparkles,
  Store,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { ProductImage } from "@/components/OptimizedProductImage";
import { ProductCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { TownStatusCard } from "@/components/TownStatusCard";
import { useCatalogFreshness } from "@/components/useCatalogFreshness";
import { hasDistinctOutletName } from "@/lib/catalog-freshness";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type {
  Category,
  MalaysiaState,
  MarketplaceCompatibility,
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface DealsClientProps {
  states?: MalaysiaState[];
  towns: Town[];
  categories: Category[];
  dealProducts: ProductWithOutlet[];
  merchantCards: MerchantOutletCard[];
  initialCompatibility?: MarketplaceCompatibility | null;
  initialLiveSyncError?: string;
}

export function DealsClient({
  states: initialStates,
  towns: initialTowns,
  categories: initialCategories,
  dealProducts: initialDealProducts,
  merchantCards: initialMerchantCards,
  initialCompatibility,
  initialLiveSyncError,
}: DealsClientProps) {
  const {
    locale,
    townId,
    towns: appTowns,
    compatibility: appCompatibility,
    syncMarketplaceMeta,
    expireLiveTownCatalog,
    t,
    addItemToCart,
  } = useApp();

  const [towns, setTowns] = useState<Town[]>(initialTowns);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [dealProducts, setDealProducts] = useState(initialDealProducts);
  const [merchantCards, setMerchantCards] = useState(initialMerchantCards);
  const [catalogFetchedAtMs, setCatalogFetchedAtMs] = useState<number>(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [catalogError, setCatalogError] = useState<"network" | "unavailable" | null>(
    initialLiveSyncError ? "unavailable" : null
  );
  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  const loadedTownRef = useRef<string>("batu_pahat");

  useEffect(() => {
    syncMarketplaceMeta({
      states: initialStates,
      towns: initialTowns,
      categories: initialCategories,
      compatibility: initialCompatibility,
    });
  }, [initialStates, initialTowns, initialCategories, initialCompatibility, syncMarketplaceMeta]);

  const effectiveTowns = towns.length > 0 ? towns : appTowns;
  const effectiveCategories = categories;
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
  const activeTownName = pickLocalized(activeTown.name, locale);
  const isTownActive = !postalParentContext && activeTown.status === "active";

  // Automatically fetch/clear deals whenever selected town changes
  useEffect(() => {
    if (!isTownActive) {
      setDealProducts([]);
      setMerchantCards([]);
      setCatalogError(null);
      loadedTownRef.current = normalizedTownId;
      return;
    }

    if (loadedTownRef.current === normalizedTownId) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    loadedTownRef.current = normalizedTownId;
    setDealProducts([]);
    setMerchantCards([]);
    setRefreshing(true);
    setCatalogError(null);

    fetch(`/api/catalog?town=${encodeURIComponent(normalizedTownId)}&deals=true`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setCatalogError("unavailable");
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (Array.isArray(data.towns) && data.towns.length > 0) setTowns(data.towns);
        if (Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
        setDealProducts(Array.isArray(data.products) ? data.products : []);
        setMerchantCards(Array.isArray(data.merchantCards) ? data.merchantCards : []);
        setCatalogFetchedAtMs(Date.now());
        setCatalogError(data.liveSyncError ? "unavailable" : null);
      })
      .catch((err) => {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return;
        setCatalogError("network");
      })
      .finally(() => {
        if (active) setRefreshing(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [normalizedTownId, isTownActive]);

  const filteredDeals = useMemo(() => {
    if (selectedCategory === "all") return dealProducts;
    const merchantCatMap = new Map(merchantCards.map((c) => [c.merchant.id, c.merchant.category_id]));
    return dealProducts.filter(
      (p) => p.category_id === selectedCategory || merchantCatMap.get(p.merchant_id) === selectedCategory
    );
  }, [dealProducts, merchantCards, selectedCategory]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/catalog?town=${encodeURIComponent(normalizedTownId)}&deals=true&refresh=1`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        setCatalogError("unavailable");
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.towns) && data.towns.length > 0) setTowns(data.towns);
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        setCategories(data.categories);
      }
      setCatalogError(data.liveSyncError ? "unavailable" : null);
      if (Array.isArray(data.products)) {
        setDealProducts(data.products);
      }
      if (Array.isArray(data.merchantCards)) {
        setMerchantCards(data.merchantCards);
      }
      setCatalogFetchedAtMs(Date.now());
    } catch {
      setCatalogError("network");
    } finally {
      setRefreshing(false);
    }
  }, [normalizedTownId]);

  const handleCatalogExpire = useCallback(() => {
    setDealProducts([]);
    setMerchantCards([]);
    setCatalogError("unavailable");
    expireLiveTownCatalog(normalizedTownId);
  }, [expireLiveTownCatalog, normalizedTownId]);

  useCatalogFreshness({
    enabled: isTownActive && (dealProducts.length > 0 || merchantCards.length > 0),
    fetchedAtMs: catalogFetchedAtMs,
    isRefreshing: refreshing,
    onBackgroundRefresh: () => {
      void handleRefresh();
    },
    onExpire: handleCatalogExpire,
  });

  const handleQuickAdd = useCallback(
    (product: ProductWithOutlet) => {
      const match = merchantCards.find((c) => c.outlet.id === product.outlet_id);
      if (!match) return;
      if (product.option_groups.some((g) => g.is_available)) {
        setCustomizingTarget({ product, merchant: match.merchant, outlet: match.outlet });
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

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="cream" towns={effectiveTowns} />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-5 pb-10">
        {/* Warm editorial header banner */}
        <section className="rounded-3xl bg-gradient-to-br from-[#FF6500] to-[#E05300] p-5 lg:p-6 text-white shadow-[0_10px_28px_rgba(255,101,0,0.22)]">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-3 py-1 text-[11px] font-extrabold text-[#003D2B]">
            <Flame className="h-3.5 w-3.5" />
            {t.deals.townPicksBadge} · {activeTownName}
          </span>
          <h1 className="mt-2.5 text-xl lg:text-2xl font-extrabold leading-tight">{t.deals.title}</h1>
          <p className="mt-1 text-xs sm:text-sm text-white/90 leading-relaxed max-w-2xl">{t.deals.subtitle}</p>
        </section>

        {!isTownActive ? (
          <TownStatusCard town={activeTown} postalParentContext={postalParentContext} />
        ) : (
          <section className="space-y-3.5">
            {/* Dynamic Category Filter Chips for Deals */}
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

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#003D2B]">
                {t.deals.featuredPicksTitle}
              </h2>
              {refreshing && filteredDeals.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[10px] font-extrabold text-[#003D2B]">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  {t.states.backgroundRefreshing}
                </span>
              )}
            </div>

            {refreshing && filteredDeals.length === 0 ? (
              <div className="grid grid-cols-2 gap-3" aria-busy="true">
                <ProductCardSkeleton />
                <ProductCardSkeleton />
              </div>
            ) : catalogError && filteredDeals.length === 0 ? (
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
                  disabled={refreshing}
                  onClick={handleRefresh}
                  className="mt-2 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  {t.states.retryCta}
                </button>
              </div>
            ) : filteredDeals.length === 0 ? (
              <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-xs">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                  <Flame className="h-6 w-6 text-[#FF6500]" />
                </div>
                <h3 className="mt-3 text-base font-extrabold text-[#003D2B]">
                  {selectedCategory !== "all"
                    ? t.explore.noResultsTitle
                    : merchantCards.length > 0
                    ? t.deals.noDealsYetTitle(activeTownName)
                    : t.home.liveEmptyTownTitle}
                </h3>
                <p className="mt-1.5 text-xs text-[#667085] leading-relaxed">
                  {selectedCategory !== "all"
                    ? t.explore.noResultsBody
                    : merchantCards.length > 0
                    ? t.deals.noDealsYetBody(activeTownName, merchantCards.length)
                    : t.home.liveEmptyTownBody}
                </p>
                {selectedCategory !== "all" ? (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory("all")}
                    className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
                  >
                    {t.explore.resetFilters}
                  </button>
                ) : merchantCards.length > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    <Link
                      href="/explore"
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                    >
                      <span>{t.deals.browseLiveMenuCta}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={handleRefresh}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B] disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 text-[#FF6500] ${refreshing ? "animate-spin" : ""}`} />
                      {t.common.refresh}
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 pt-3 border-t border-[#003D2B]/8 space-y-2.5">
                    <p className="text-[11px] text-[#667085] leading-relaxed">
                      {t.merchant.emptyTownPrompt(activeTownName)}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={refreshing}
                        onClick={handleRefresh}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        {t.home.liveEmptyRefreshCta}
                      </button>
                      <Link
                        href={buildBecomeMerchantHref(
                          activeTown.id,
                          activeTown.state_slug,
                          effectiveTowns
                        )}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                      >
                        <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                        <span>{t.merchant.emptyTownCta}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#FF6500]" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredDeals.map((product) => (
                  <div
                    key={product.id}
                    className="overflow-hidden rounded-3xl bg-white border border-[#003D2B]/8 shadow-[0_6px_22px_rgba(0,61,43,0.06)]"
                  >
                    <Link
                      href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`}
                      className="relative block h-44 w-full overflow-hidden bg-[#E8F3EC]"
                    >
                      <ProductImage
                        variant="listing"
                        imageUrl={product.image_url}
                        alt={pickLocalized(product.name, locale)}
                        width={420}
                        height={176}
                        loading="lazy"
                        placeholderLabel={t.common.imageUnavailable}
                      />
                      {product.badge_label && (
                        <span className="absolute top-3 left-3 rounded-full bg-[#FFC400] px-3 py-1 text-[11px] font-extrabold text-[#003D2B] shadow-xs">
                          {pickLocalized(product.badge_label, locale)}
                        </span>
                      )}
                    </Link>

                    <div className="p-4">
                      <Link
                        href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#667085] hover:text-[#003D2B]"
                      >
                        <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                        {hasDistinctOutletName(product.merchant_name, product.outlet_name)
                          ? `${product.merchant_name} · ${product.outlet_name}`
                          : product.merchant_name}
                      </Link>

                      <h3 className="mt-1 text-base font-extrabold text-[#003D2B]">
                        {pickLocalized(product.name, locale)}
                      </h3>

                      {product.deal_highlight && (
                        <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#E8F3EC] px-3 py-1.5 text-xs font-bold text-[#003D2B]">
                          <Sparkles className="h-3.5 w-3.5 text-[#FF6500] shrink-0" />
                          <span>{pickLocalized(product.deal_highlight, locale)}</span>
                        </div>
                      )}

                      <p className="mt-2 text-xs text-[#667085] leading-relaxed">
                        {pickLocalized(product.description, locale)}
                      </p>

                      <div className="mt-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-lg font-extrabold text-[#003D2B]">
                            {formatMYR(product.price_sen)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleQuickAdd(product)}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                        >
                          <Plus className="h-4 w-4" strokeWidth={3} />
                          {t.deals.addToRequest}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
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
