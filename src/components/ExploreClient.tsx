"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Bike, Search, ShoppingBag, Store, Utensils, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { ProductCard } from "@/components/ProductCard";
import { ShopCard } from "@/components/ShopCard";
import { TopHeader } from "@/components/TopHeader";
import { pickLocalized } from "@/lib/i18n";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import type {
  Category,
  FulfillmentMode,
  Merchant,
  MerchantOutletCard,
  Outlet,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface ExploreClientProps {
  initialTowns: Town[];
  initialCategories: Category[];
  initialMerchantCards: MerchantOutletCard[];
  initialProducts: ProductWithOutlet[];
}

export function ExploreClient({
  initialTowns,
  initialCategories,
  initialMerchantCards,
  initialProducts,
}: ExploreClientProps) {
  const searchParams = useSearchParams();
  const { locale, t, townId, addItemToCart } = useApp();

  const [viewMode, setViewMode] = useState<"products" | "shops">(
    searchParams.get("view") === "shops" ? "shops" : "products"
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(
    searchParams.get("category") || "all"
  );
  const [fulfillment, setFulfillment] = useState<FulfillmentMode | "all">("all");
  const [query, setQuery] = useState<string>(searchParams.get("q") || "");

  const [merchantCards, setMerchantCards] = useState<MerchantOutletCard[]>(initialMerchantCards);
  const [products, setProducts] = useState<ProductWithOutlet[]>(initialProducts);
  const [loading, setLoading] = useState(false);

  const [customizingTarget, setCustomizingTarget] = useState<{
    product: ProductWithOutlet;
    merchant: Merchant;
    outlet: Outlet;
  } | null>(null);

  // Query Supabase catalog cache API whenever filters change
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function fetchCatalog() {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ town_id: townId });
        if (selectedCategory !== "all") qs.set("category", selectedCategory);
        if (fulfillment !== "all") qs.set("fulfillment", fulfillment);
        if (query.trim()) qs.set("q", query.trim());

        const res = await fetch(`/api/catalog?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          setMerchantCards(data.merchantCards || []);
          setProducts(data.products || []);
        }
      } catch {
        // Ignore abort errors
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchCatalog();
    return () => {
      active = false;
      controller.abort();
    };
  }, [townId, selectedCategory, fulfillment, query]);

  const handleQuickAdd = (product: ProductWithOutlet) => {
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
  };

  const resetFilters = () => {
    setSelectedCategory("all");
    setFulfillment("all");
    setQuery("");
  };

  const hasActiveFilters =
    selectedCategory !== "all" || fulfillment !== "all" || query.trim().length > 0;
  const activeTown = resolveKnownTown(townId, initialTowns);
  const activeTownName = pickLocalized(activeTown.name, locale);

  const activeCount = useMemo(
    () => (viewMode === "products" ? products.length : merchantCards.length),
    [viewMode, products.length, merchantCards.length]
  );

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" towns={initialTowns} />

      <div className="px-4 pt-4 space-y-4 pb-10">
        <div>
          <h1 className="text-xl font-extrabold text-[#003D2B]">{t.explore.title}</h1>
          <p className="text-xs text-[#667085]">{t.explore.subtitle}</p>
        </div>

        {/* Search box */}
        <div className="relative">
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

        {/* Products vs Shops segmented toggle */}
        <div className="grid grid-cols-2 rounded-2xl bg-[#E8F3EC] p-1 border border-[#003D2B]/10">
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
            {t.explore.productsTab} ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode("shops")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-all ${
              viewMode === "shops"
                ? "bg-white text-[#003D2B] shadow-xs"
                : "text-[#003D2B]/70"
            }`}
          >
            <Store className="h-3.5 w-3.5" />
            {t.explore.shopsTab} ({merchantCards.length})
          </button>
        </div>

        {/* Category Filter Chips */}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all ${
              selectedCategory === "all"
                ? "bg-[#003D2B] text-white border-[#003D2B]"
                : "bg-white text-[#202520] border-[#003D2B]/12"
            }`}
          >
            {t.explore.allCategories}
          </button>
          {initialCategories.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition-all ${
                  active
                    ? "bg-[#FF6500] text-white border-[#FF6500]"
                    : "bg-white text-[#202520] border-[#003D2B]/12"
                }`}
              >
                {pickLocalized(cat.name, locale)}
              </button>
            );
          })}
        </div>

        {/* Fulfillment Mode Filter */}
        <div className="flex flex-wrap gap-2">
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
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold border transition-all ${
                  active
                    ? "bg-[#FFC400] text-[#003D2B] border-[#FFC400]"
                    : "bg-white text-[#667085] border-[#003D2B]/10"
                }`}
              >
                {Icon && <Icon className="h-3 w-3" />}
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Results */}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-56 rounded-3xl bg-white/70 animate-pulse border border-[#003D2B]/5"
              />
            ))}
          </div>
        ) : activeCount === 0 ? (
          <div className="rounded-3xl bg-white p-7 text-center border border-[#003D2B]/10 space-y-2.5">
            {hasActiveFilters ? (
              <>
                <h3 className="text-base font-extrabold text-[#003D2B]">
                  {t.explore.noResultsTitle}
                </h3>
                <p className="text-xs text-[#667085]">{t.explore.noResultsBody}</p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                >
                  {t.explore.resetFilters}
                </button>
              </>
            ) : (
              <>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
                  <Store className="h-6 w-6" />
                </div>
                <h3 className="text-base font-extrabold text-[#003D2B]">
                  {activeTown.is_coming_soon
                    ? t.home.comingSoonTownTitle
                    : t.home.liveEmptyTownTitle}
                </h3>
                <p className="text-xs text-[#667085] leading-relaxed">
                  {activeTown.is_coming_soon
                    ? t.merchant.emptyTownComingSoonPrompt(activeTownName)
                    : t.merchant.emptyTownPrompt(activeTownName)}
                </p>
                <div className="pt-1">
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
        ) : viewMode === "products" ? (
          <div className="grid grid-cols-2 gap-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onQuickAdd={handleQuickAdd}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {merchantCards.map((card) => (
              <ShopCard key={card.outlet.id} card={card} />
            ))}
          </div>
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
