"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Compass,
  Flame,
  Plus,
  RefreshCw,
  Sparkles,
  Store,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { ProductCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import type {
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface DealsClientProps {
  towns: Town[];
  dealProducts: ProductWithOutlet[];
  merchantCards: MerchantOutletCard[];
  initialLiveSyncError?: string;
}

export function DealsClient({
  towns,
  dealProducts: initialDealProducts,
  merchantCards: initialMerchantCards,
  initialLiveSyncError,
}: DealsClientProps) {
  const { locale, townId, setTownId, t, addItemToCart } = useApp();
  const [dealProducts, setDealProducts] = useState(initialDealProducts);
  const [merchantCards, setMerchantCards] = useState(initialMerchantCards);
  const [refreshing, setRefreshing] = useState(false);
  const [catalogError, setCatalogError] = useState<"network" | "unavailable" | null>(
    initialLiveSyncError ? "unavailable" : null
  );
  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  const normalizedTownId = normalizeTownId(townId);
  const activeTown = resolveKnownTown(normalizedTownId, towns);
  const activeTownName = pickLocalized(activeTown.name, locale);
  const isComingSoon = Boolean(activeTown.is_coming_soon);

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
      setCatalogError(data.liveSyncError ? "unavailable" : null);
      if (Array.isArray(data.products)) {
        setDealProducts(data.products);
      }
      if (Array.isArray(data.merchantCards)) {
        setMerchantCards(data.merchantCards);
      }
    } catch {
      setCatalogError("network");
    } finally {
      setRefreshing(false);
    }
  }, [normalizedTownId]);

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
      <TopHeader surface="cream" towns={towns} />

      <div className="px-4 pt-4 space-y-5 pb-10">
        {/* Warm editorial header banner */}
        <section className="rounded-3xl bg-gradient-to-br from-[#FF6500] to-[#E05300] p-5 text-white shadow-[0_10px_28px_rgba(255,101,0,0.22)]">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-3 py-1 text-[11px] font-extrabold text-[#003D2B]">
            <Flame className="h-3.5 w-3.5" />
            {t.deals.townPicksBadge}
          </span>
          <h1 className="mt-2.5 text-xl font-extrabold leading-tight">{t.deals.title}</h1>
          <p className="mt-1 text-xs text-white/90 leading-relaxed">{t.deals.subtitle}</p>
        </section>

        {isComingSoon ? (
          <section className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-xs">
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
                {t.merchant.emptyTownComingSoonPrompt(activeTownName)}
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
          /* Featured Deals / Local Picks */
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#003D2B]">
                {t.deals.featuredPicksTitle}
              </h2>
              {refreshing && dealProducts.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[10px] font-extrabold text-[#003D2B]">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  {t.states.backgroundRefreshing}
                </span>
              )}
            </div>

            {refreshing && dealProducts.length === 0 ? (
              <div className="grid grid-cols-2 gap-3" aria-busy="true">
                <ProductCardSkeleton />
                <ProductCardSkeleton />
              </div>
            ) : catalogError && dealProducts.length === 0 ? (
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
            ) : dealProducts.length === 0 ? (
              <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-xs">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                  <Flame className="h-6 w-6 text-[#FF6500]" />
                </div>
                <h3 className="mt-3 text-base font-extrabold text-[#003D2B]">
                  {t.home.liveEmptyTownTitle}
                </h3>
                <p className="mt-1.5 text-xs text-[#667085] leading-relaxed">
                  {t.home.liveEmptyTownBody}
                </p>
                <div className="mt-4 pt-3 border-t border-[#003D2B]/8 space-y-2.5">
                  <p className="text-[11px] text-[#667085] leading-relaxed">
                    {t.merchant.emptyTownPrompt(activeTownName)}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={handleRefresh}
                      className="inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                      {t.home.liveEmptyRefreshCta}
                    </button>
                    <Link
                      href={buildBecomeMerchantHref(activeTown.id)}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                    >
                      <Store className="h-3.5 w-3.5 text-[#FF6500]" />
                      <span>{t.merchant.emptyTownCta}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#FF6500]" />
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              dealProducts.map((product) => (
                <div
                  key={product.id}
                  className="overflow-hidden rounded-3xl bg-white border border-[#003D2B]/8 shadow-[0_6px_22px_rgba(0,61,43,0.06)]"
                >
                  <Link
                    href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`}
                    className="relative block h-44 w-full overflow-hidden bg-[#E8F3EC]"
                  >
                    <img
                      src={product.image_url}
                      alt={pickLocalized(product.name, locale)}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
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
                      {product.merchant_name} · {product.outlet_name}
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
                        className="inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                      >
                        <Plus className="h-4 w-4" strokeWidth={3} />
                        {t.deals.addToRequest}
                      </button>
                    </div>
                  </div>
                </div>
              ))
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
