"use client";

import React from "react";
import Link from "next/link";
import { Plus, SlidersHorizontal, Store, Bike, ShoppingBag } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ProductImage } from "@/components/OptimizedProductImage";
import { SaveButton } from "@/components/SaveButton";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import type { ProductWithOutlet } from "@/types/hitown";

interface ProductCardProps {
  product: ProductWithOutlet;
  onQuickAdd: (product: ProductWithOutlet) => void;
  compact?: boolean;
}

export const ProductCard = React.memo(function ProductCard({
  product,
  onQuickAdd,
  compact = false,
}: ProductCardProps) {
  const { locale, t, isProductSaved, toggleFavouriteProduct, markProductViewed } = useApp();
  const hasOptions = product.option_groups.some((g) => g.is_available);
  const canOrder = product.is_available && product.accepting_inquiries;
  const saved = isProductSaved(product.id, product.outlet_id);
  const productLabel = pickLocalized(product.name, locale);

  const recordView = () => {
    markProductViewed({
      itemId: product.id,
      merchantId: product.merchant_id,
      outletId: product.outlet_id,
      townId: product.town_id,
      categoryId: product.category_id,
    });
  };

  return (
    <div
      className={`group flex flex-col overflow-hidden rounded-3xl bg-white border border-[#003D2B]/8 shadow-[0_6px_20px_rgba(0,61,43,0.05)] transition-transform ${
        compact ? "w-[216px] shrink-0 md:w-full md:shrink" : "w-full"
      }`}
    >
      <div className="relative">
        <Link
          href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`}
          onClick={recordView}
          className="relative block aspect-[4/3] w-full overflow-hidden bg-[#E8F3EC]"
        >
          <ProductImage
            variant="listing"
            imageUrl={product.image_url}
            alt={productLabel}
            width={240}
            height={180}
            loading="lazy"
            placeholderLabel={t.common.imageUnavailable}
            imgClassName="transition-transform duration-300 group-hover:scale-105"
          />
          {product.badge_label && (
            <span className="absolute top-2.5 left-2.5 rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B] shadow-xs">
              {pickLocalized(product.badge_label, locale)}
            </span>
          )}
          {!product.is_open && product.accepting_inquiries && (
            <span className="absolute bottom-2 left-2.5 rounded-full bg-[#003D2B]/90 px-2 py-0.5 text-[10px] font-bold text-white">
              {t.common.preOrder}
            </span>
          )}
        </Link>
        <div className="absolute top-2 right-2">
          <SaveButton
            saved={saved}
            ariaLabel={
              saved
                ? t.personalization.unsaveProductAria(productLabel)
                : t.personalization.saveProductAria(productLabel)
            }
            onToggle={() =>
              toggleFavouriteProduct({
                itemId: product.id,
                merchantId: product.merchant_id,
                outletId: product.outlet_id,
                townId: product.town_id,
                labelHint: `${productLabel} (${product.merchant_name})`,
              })
            }
          />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3">
        <Link
          href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`}
          className="flex items-center gap-1 text-[11px] font-bold text-[#667085] hover:text-[#003D2B]"
        >
          <Store className="h-3 w-3 text-[#FF6500] shrink-0" />
          <span className="truncate">{product.merchant_name}</span>
        </Link>

        <Link href={`/m/${product.merchant_id}?outlet=${product.outlet_id}`} onClick={recordView}>
          <h3 className="mt-1 line-clamp-2 text-sm font-extrabold text-[#202520] leading-snug">
            {productLabel}
          </h3>
        </Link>

        {/* Fulfillment micro-tags */}
        <div className="mt-2 flex flex-wrap gap-1">
          {product.fulfillment_modes.includes("self_pickup") && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
              <ShoppingBag className="h-2.5 w-2.5" />
              {t.common.selfPickup}
            </span>
          )}
          {product.fulfillment_modes.includes("merchant_delivery") && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E8] border border-[#FF6500]/20 px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
              <Bike className="h-2.5 w-2.5 text-[#FF6500]" />
              {t.common.merchantDelivery}
            </span>
          )}
        </div>

        <div className="mt-auto pt-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-base font-extrabold text-[#003D2B]">
              {formatMYR(product.price_sen)}
            </p>
            {hasOptions && (
              <p className="text-[10px] font-semibold text-[#667085] flex items-center gap-0.5">
                <SlidersHorizontal className="h-2.5 w-2.5" />
                {t.common.customize}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={!canOrder}
            onClick={() => onQuickAdd(product)}
            aria-label={`${t.outlet.addToRequest} ${pickLocalized(product.name, locale)}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl btn-tactile-orange disabled:opacity-40"
          >
            <Plus className="h-5 w-5" strokeWidth={3} />
          </button>
        </div>
      </div>
    </div>
  );
});
