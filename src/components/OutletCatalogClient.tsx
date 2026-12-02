"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bike,
  Clock,
  Info,
  MapPin,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { SaveButton } from "@/components/SaveButton";
import { hasDistinctOutletName } from "@/lib/catalog-freshness";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import type { Category, Merchant, Outlet, Product } from "@/types/hitown";

interface OutletCatalogClientProps {
  merchant: Merchant;
  outlet: Outlet;
  products: Product[];
  category?: Category;
}

export function OutletCatalogClient({
  merchant,
  outlet,
  products,
  category,
}: OutletCatalogClientProps) {
  const {
    locale,
    t,
    categories,
    addItemToCart,
    markOutletVisited,
    markProductViewed,
    isMerchantSaved,
    toggleFavouriteMerchant,
    isProductSaved,
    toggleFavouriteProduct,
  } = useApp();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const businessCategory = category || categories.find((c) => c.id === merchant.category_id);
  const merchantSaved = isMerchantSaved(merchant.id, outlet.id);

  useEffect(() => {
    markOutletVisited(outlet.id, {
      merchantId: merchant.id,
      townId: outlet.town_id,
      categoryId: merchant.category_id,
    });
  }, [outlet.id, outlet.town_id, merchant.id, merchant.category_id, markOutletVisited]);

  const sections = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of products) {
      const list = map.get(p.catalog_section) || [];
      list.push(p);
      map.set(p.catalog_section, list);
    }
    return Array.from(map.entries());
  }, [products]);

  const statusPill = outlet.is_open
    ? { label: t.common.open, cls: "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15" }
    : outlet.accepting_inquiries
    ? { label: t.common.preOrder, cls: "bg-[#FFC400] text-[#003D2B] border-[#FFC400]" }
    : { label: t.common.closed, cls: "bg-gray-100 text-[#667085] border-gray-200" };

  const handleProductTap = (product: Product) => {
    if (!product.is_available || !outlet.accepting_inquiries) return;
    setSelectedProduct(product);
  };

  const handleQuickPlus = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (!product.is_available || !outlet.accepting_inquiries) return;
    const hasRequiredOrAnyOptions = product.option_groups.some((g) => g.is_available);
    if (hasRequiredOrAnyOptions) {
      setSelectedProduct(product);
    } else {
      addItemToCart({
        merchant,
        outlet,
        product,
        quantity: 1,
        selectedOptions: [],
      });
    }
  };

  return (
    <div className="min-h-dvh bg-[#FFF7E8] pb-24">
      {/* Cover Hero */}
      <div className="relative h-52 w-full bg-[#003D2B]">
        <img
          src={merchant.cover_image_url}
          alt={merchant.merchant_name}
          width={640}
          height={208}
          decoding="async"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#003D2B]/90 via-[#003D2B]/25 to-black/25" />

        <div className="absolute top-3.5 left-4 right-4 flex items-center justify-between">
          <Link
            href="/"
            aria-label={t.common.back}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#003D2B] shadow-md active:scale-95"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex items-center gap-2">
            <img
              src="/images/logo.png"
              alt="Hi!Town"
              width={84}
              height={28}
              className="h-7 w-auto rounded-full bg-[#FFF7E8]/95 px-2.5 py-1 shadow-md object-contain"
            />
            <SaveButton
              size="md"
              saved={merchantSaved}
              ariaLabel={
                merchantSaved
                  ? t.personalization.unsaveMerchantAria(merchant.merchant_name)
                  : t.personalization.saveMerchantAria(merchant.merchant_name)
              }
              onToggle={() =>
                toggleFavouriteMerchant({
                  merchantId: merchant.id,
                  outletId: outlet.id,
                  townId: outlet.town_id,
                  labelHint: hasDistinctOutletName(merchant.merchant_name, outlet.outlet_name)
                    ? `${merchant.merchant_name} — ${outlet.outlet_name}`
                    : merchant.merchant_name,
                })
              }
              className="shadow-md"
            />
          </div>
        </div>

        <div className="absolute bottom-4 left-4 right-4 text-white">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${statusPill.cls}`}
            >
              {statusPill.label}
            </span>
            {businessCategory && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-extrabold text-[#003D2B]">
                <CategoryIcon iconKey={businessCategory.icon_key} className="h-3 w-3 text-[#FF6500]" />
                {pickLocalized(businessCategory.name, locale)}
              </span>
            )}
            {!outlet.accepting_inquiries && (
              <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                {t.common.notAccepting}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-extrabold leading-tight">{merchant.merchant_name}</h1>
          {hasDistinctOutletName(merchant.merchant_name, outlet.outlet_name) && (
            <p className="text-xs font-semibold text-white/90">{outlet.outlet_name}</p>
          )}
        </div>
      </div>

      {/* Outlet Info Card */}
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 -mt-3 relative z-10 space-y-4">
        <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-[0_8px_24px_rgba(0,61,43,0.08)] space-y-3">
          <p className="text-xs text-[#667085] leading-relaxed">
            {pickLocalized(merchant.description, locale)}
          </p>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-2xl bg-[#FFF7E8] p-2.5 border border-[#003D2B]/8">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                {t.outlet.operatingHours}
              </p>
              <p className="mt-0.5 font-extrabold text-[#003D2B] flex items-start gap-1 leading-snug">
                <Clock className="h-3.5 w-3.5 text-[#FF6500] shrink-0 mt-0.5" />
                <span className="break-words">{outlet.operating_hours_text}</span>
              </p>
            </div>
            <div className="rounded-2xl bg-[#FFF7E8] p-2.5 border border-[#003D2B]/8">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                {t.outlet.prepTime}
              </p>
              <p className="mt-0.5 font-extrabold text-[#003D2B] leading-snug">
                {outlet.prep_time_label}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-[#202520]">
            <MapPin className="h-4 w-4 text-[#FF6500] shrink-0 mt-0.5" />
            <span>{outlet.address_line}</span>
          </div>

          {/* Fulfillment & Merchant-Quoted Delivery Note */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {outlet.fulfillment_modes.includes("self_pickup") && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]">
                <ShoppingBag className="h-3 w-3" />
                {t.common.selfPickup}
              </span>
            )}
            {outlet.fulfillment_modes.includes("merchant_delivery") && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E8] border border-[#FF6500]/25 px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]">
                <Bike className="h-3 w-3 text-[#FF6500]" />
                {t.common.merchantDelivery} · {t.common.merchantQuotedFee}
              </span>
            )}
          </div>

          <div className="rounded-2xl bg-[#E8F3EC]/70 p-3 flex items-start gap-2 text-xs text-[#003D2B]">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#003D2B]" />
            <p className="leading-relaxed">{pickLocalized(outlet.delivery_note, locale)}</p>
          </div>
        </div>

        {/* Pre-order / Paused notice */}
        {!outlet.is_open && outlet.accepting_inquiries && (
          <div className="rounded-2xl bg-[#FFC400]/25 border border-[#FFC400] px-4 py-3 text-xs font-bold text-[#003D2B]">
            {t.outlet.preOrderBanner}
          </div>
        )}
        {!outlet.accepting_inquiries && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-bold text-red-700">
            {t.outlet.closedBanner}
          </div>
        )}

        {/* Sticky Menu Section Jump Bar for multi-section menus */}
        {sections.length > 1 && (
          <div className="sticky top-0 z-20 -mx-4 bg-[#FFF7E8]/95 backdrop-blur-md border-y border-[#003D2B]/8 px-4 py-2">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {sections.map(([sectionName, sectionProducts], idx) => (
                <a
                  key={`jump-${sectionName}`}
                  href={`#menu-section-${idx}`}
                  className="inline-flex min-h-[36px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full bg-white border border-[#003D2B]/12 px-3 py-1.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] active:scale-95 transition-all"
                >
                  <span>{sectionName}</span>
                  <span className="text-[10px] font-bold text-[#667085]">
                    {sectionProducts.length}
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Categorized Menu List */}
        <div className="space-y-6 pt-1">
          {sections.map(([sectionName, sectionProducts], idx) => (
            <section
              key={sectionName}
              id={`menu-section-${idx}`}
              className="scroll-mt-16 space-y-3"
            >
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[#003D2B]">{sectionName}</h2>
                <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                  {sectionProducts.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {sectionProducts.map((product) => {
                  const hasOptions = product.option_groups.some((g) => g.is_available);
                  const canAdd = product.is_available && outlet.accepting_inquiries;
                  const productSaved = isProductSaved(product.id, outlet.id);
                  const productLabel = pickLocalized(product.name, locale);
                  return (
                    <div
                      key={product.id}
                      className={`flex gap-3 rounded-3xl bg-white p-3 border border-[#003D2B]/8 shadow-[0_4px_16px_rgba(0,61,43,0.04)] transition-all ${
                        canAdd ? "" : "opacity-60"
                      }`}
                    >
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <button
                          type="button"
                          disabled={!canAdd}
                          onClick={() => {
                            markProductViewed({
                              itemId: product.id,
                              merchantId: merchant.id,
                              outletId: outlet.id,
                              townId: outlet.town_id,
                              categoryId: product.category_id,
                            });
                            handleProductTap(product);
                          }}
                          className="text-left focus:outline-none disabled:cursor-default"
                        >
                          {product.badge_label && (
                            <span className="inline-block mb-1 rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                              {pickLocalized(product.badge_label, locale)}
                            </span>
                          )}
                          <h3 className="text-sm font-extrabold text-[#202520] leading-snug">
                            {productLabel}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs text-[#667085] leading-relaxed">
                            {pickLocalized(product.description, locale)}
                          </p>
                        </button>

                        <div className="mt-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-[#003D2B]">
                              {formatMYR(product.price_sen)}
                            </span>
                            {hasOptions && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7E8] px-2 py-0.5 text-[10px] font-bold text-[#667085]">
                                <SlidersHorizontal className="h-2.5 w-2.5" />
                                {t.common.customize}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <SaveButton
                              saved={productSaved}
                              ariaLabel={
                                productSaved
                                  ? t.personalization.unsaveProductAria(productLabel)
                                  : t.personalization.saveProductAria(productLabel)
                              }
                              onToggle={() =>
                                toggleFavouriteProduct({
                                  itemId: product.id,
                                  merchantId: merchant.id,
                                  outletId: outlet.id,
                                  townId: outlet.town_id,
                                  labelHint: `${productLabel} (${merchant.merchant_name})`,
                                })
                              }
                            />
                            <button
                              type="button"
                              disabled={!canAdd}
                              onClick={(e) => {
                                markProductViewed({
                                  itemId: product.id,
                                  merchantId: merchant.id,
                                  outletId: outlet.id,
                                  townId: outlet.town_id,
                                  categoryId: product.category_id,
                                });
                                handleQuickPlus(e, product);
                              }}
                              aria-label={`${t.outlet.addToRequest} ${productLabel}`}
                              className="flex h-10 w-10 items-center justify-center rounded-2xl btn-tactile-orange disabled:opacity-40"
                            >
                              <Plus className="h-4.5 w-4.5" strokeWidth={3} />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-[#E8F3EC]">
                        <img
                          src={product.image_url}
                          alt={pickLocalized(product.name, locale)}
                          width={96}
                          height={96}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                        {!product.is_available && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-[11px] font-extrabold text-white">
                            {t.common.soldOut}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>

      <FloatingRequestBar aboveBottomNav />

      <CustomizationModal
        product={selectedProduct}
        merchant={merchant}
        outlet={outlet}
        onClose={() => setSelectedProduct(null)}
      />
    </div>
  );
}
