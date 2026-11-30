"use client";

import React, { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Apple,
  ArrowRight,
  Coffee,
  Compass,
  Croissant,
  Search,
  Sparkles,
  UtensilsCrossed,
  Award,
  MapPin,
  RefreshCw,
  Store,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { ProductCard } from "@/components/ProductCard";
import { ShopCard } from "@/components/ShopCard";
import { MerchantCardSkeleton, ProductCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { pickLocalized } from "@/lib/i18n";
import { buildBecomeMerchantHref } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import type {
  Category,
  EditorialCollection,
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface HomeClientProps {
  towns: Town[];
  categories: Category[];
  collections: EditorialCollection[];
  merchantCards: MerchantOutletCard[];
  products: ProductWithOutlet[];
  source?: "live" | "supabase" | "seed";
  initialLiveSyncError?: string;
}

const CATEGORY_ICONS = {
  coffee: Coffee,
  croissant: Croissant,
  utensils: UtensilsCrossed,
  apple: Apple,
  sparkles: Sparkles,
};

const CATEGORY_TILE_STYLES: Record<string, string> = {
  "coffee-tea": "bg-[#FFE7D6] text-[#D94E00] border-[#FF6500]/15",
  bakery: "bg-[#FEF3C7] text-[#B45309] border-[#FFC400]/40",
  "local-eats": "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15",
  groceries: "bg-[#DCFCE7] text-[#15803D] border-[#15803D]/15",
  lifestyle: "bg-[#FDE68A]/50 text-[#92400E] border-[#FFC400]/40",
};

export function HomeClient({
  towns,
  categories,
  collections,
  merchantCards: initialMerchantCards,
  products: initialProducts,
  initialLiveSyncError,
}: HomeClientProps) {
  const router = useRouter();
  const { locale, t, townId, setTownId, visitedOutletIds, addItemToCart } = useApp();
  const [searchQuery, setSearchQuery] = useState("");
  const [merchantCards, setMerchantCards] = useState(initialMerchantCards);
  const [products, setProducts] = useState(initialProducts);
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [catalogError, setCatalogError] = useState<"network" | "unavailable" | null>(
    initialLiveSyncError ? "unavailable" : null
  );
  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  const normalizedTownId = normalizeTownId(townId);
  const activeTown = towns.find((item) => normalizeTownId(item.id) === normalizedTownId) || towns[0];
  const isComingSoon = activeTown?.is_coming_soon;

  const townProducts = useMemo(
    () => products.filter((p) => normalizeTownId(p.town_id) === normalizedTownId),
    [products, normalizedTownId]
  );

  const popularProducts = useMemo(
    () => townProducts.filter((p) => p.is_popular),
    [townProducts]
  );

  const townMerchants = useMemo(
    () => merchantCards.filter((c) => normalizeTownId(c.outlet.town_id) === normalizedTownId),
    [merchantCards, normalizedTownId]
  );

  const handleRefreshLive = useCallback(async () => {
    setRefreshingLive(true);
    try {
      const res = await fetch(`/api/catalog?town=${encodeURIComponent(normalizedTownId)}&refresh=1`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setCatalogError("unavailable");
        return;
      }
      const data = await res.json();
      if (data.liveSyncError) {
        setCatalogError("unavailable");
      } else {
        setCatalogError(null);
      }
      if (Array.isArray(data.merchantCards)) {
        setMerchantCards(data.merchantCards);
      }
      if (Array.isArray(data.products)) {
        setProducts(data.products);
      }
    } catch {
      setCatalogError("network");
    } finally {
      setRefreshingLive(false);
    }
  }, [normalizedTownId]);

  const explorerGoal = 5;
  const explorerCount = Math.min(explorerGoal, visitedOutletIds.length);
  const explorerPct = Math.round((explorerCount / explorerGoal) * 100);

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

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="cream" towns={towns} />

      <div className="px-4 pt-4 space-y-6 pb-8">
        {/* Hero Greeting & Search */}
        <section>
          <div className="flex items-end justify-between gap-2">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#003D2B] leading-tight">
                {t.home.greetingPrefix} {pickLocalized(activeTown.name, locale)}!
              </h1>
              <p className="mt-1 text-xs font-semibold text-[#667085]">{t.tagline}</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]">
              <MapPin className="h-3 w-3 text-[#FF6500]" />
              {activeTown.state}
            </span>
          </div>

          <form onSubmit={handleSearchSubmit} className="mt-3.5 relative">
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

        {isComingSoon ? (
          <section className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFC400]/25 text-[#FF6500]">
              <Compass className="h-7 w-7" />
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-[#003D2B]">
              {t.home.comingSoonTownTitle}
            </h2>
            <p className="mt-1.5 text-sm text-[#667085] leading-relaxed">
              {t.home.comingSoonTownBody}
            </p>
            <button
              type="button"
              onClick={() => setTownId("batu_pahat")}
              className="mt-5 inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-extrabold btn-tactile-orange"
            >
              {t.home.switchToBatuPahat}
              <ArrowRight className="h-4 w-4" />
            </button>
            <div className="mt-5 border-t border-[#003D2B]/10 pt-4 space-y-2.5">
              <p className="text-xs text-[#667085] leading-relaxed">
                {t.merchant.emptyTownComingSoonPrompt(pickLocalized(activeTown.name, locale))}
              </p>
              <Link
                href={buildBecomeMerchantHref(activeTown.id)}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
              >
                <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                <span>{t.merchant.emptyTownCta}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#FF6500]" />
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Large Chunky Playful Category Tiles */}
            <section>
              <div className="flex items-center justify-between mb-2.5">
                <h2 className="text-sm font-extrabold text-[#003D2B]">
                  {t.home.categoriesTitle}
                </h2>
                <Link
                  href="/explore"
                  className="text-xs font-extrabold text-[#FF6500] hover:underline"
                >
                  {t.common.viewAll}
                </Link>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {categories.map((cat) => {
                  const Icon = CATEGORY_ICONS[cat.icon_key] || Sparkles;
                  const tileClass =
                    CATEGORY_TILE_STYLES[cat.id] ||
                    "bg-white text-[#003D2B] border-[#003D2B]/10";
                  return (
                    <Link
                      key={cat.id}
                      href={`/explore?category=${cat.id}`}
                      className="group flex flex-col items-center text-center active:scale-95 transition-transform"
                    >
                      <div
                        className={`flex h-14 w-14 items-center justify-center rounded-2xl border shadow-xs transition-transform group-hover:-translate-y-0.5 ${tileClass}`}
                      >
                        <Icon className="h-6 w-6" strokeWidth={2.3} />
                      </div>
                      <span className="mt-1.5 text-[11px] font-bold text-[#202520] leading-tight line-clamp-2">
                        {pickLocalized(cat.name, locale)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* Light Gamified Town Explorer Progress Card (Visual-only, no points ledger) */}
            <section className="rounded-3xl bg-[#003D2B] p-4 text-white shadow-[0_10px_28px_rgba(0,61,43,0.18)] relative overflow-hidden">
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#FFC400]/15" />
              <div className="relative flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFC400] text-[#003D2B] shadow-xs">
                  <Award className="h-6 w-6" strokeWidth={2.5} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#FFC400]">
                      {pickLocalized(activeTown.name, locale)} {t.home.explorerBadgeTitle}
                    </span>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      {explorerCount}/{explorerGoal}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm font-extrabold text-white">
                    {explorerCount >= explorerGoal
                      ? t.home.explorerCompleted
                      : t.home.explorerProgressLabel(explorerCount, explorerGoal)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#E8F3EC]/85">
                    {t.home.explorerSubtitle}
                  </p>

                  {/* Sunshine Yellow Progress Bar */}
                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-[#FFC400] transition-all duration-500"
                      style={{ width: `${Math.max(12, explorerPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Airbnb-Style Editorial Neighborhood Story Card */}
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
            {refreshingLive && popularProducts.length === 0 && catalogError !== null ? (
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

                <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar">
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

            {/* Merchant-First Shelf: Shops in Town (explicit loading, refresh, error, and empty states) */}
            <section>
              <div className="flex items-end justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B]">
                    {t.home.shopsTitle}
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
                      href={buildBecomeMerchantHref(activeTown.id)}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                    >
                      <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                      {t.merchant.emptyTownCta}
                    </Link>
                  </div>
                  <p className="mt-3 text-[11px] text-[#667085] leading-relaxed">
                    {t.merchant.emptyTownPrompt(pickLocalized(activeTown.name, locale))}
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
                  {townMerchants.map((card) => (
                    <ShopCard key={card.outlet.id} card={card} />
                  ))}
                </div>
              )}
            </section>

            {/* Tasteful Community Merchant Recruitment Banner */}
            <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500] border border-[#FF6500]/20">
                  <Store className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className="inline-block rounded-full bg-[#E8F3EC] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    {t.merchant.homeBannerBadge}
                  </span>
                  <h3 className="mt-1 text-sm font-extrabold text-[#003D2B] leading-snug">
                    {t.merchant.homeBannerTitle}
                  </h3>
                  <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                    {t.merchant.homeBannerDesc}
                  </p>
                  <Link
                    href={buildBecomeMerchantHref(activeTown.id)}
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
