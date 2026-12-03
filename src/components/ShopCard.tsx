"use client";

import React from "react";
import Link from "next/link";
import { Bike, Clock, LocateFixed, MapPin, ShieldCheck, ShoppingBag, ChevronRight } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CategoryIcon } from "@/components/CategoryIcon";
import { MerchantCoverImage } from "@/components/OptimizedProductImage";
import { SaveButton } from "@/components/SaveButton";
import { hasDistinctOutletName } from "@/lib/catalog-freshness";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import { formatCompactApproximateDistance } from "@/lib/location";
import type { MerchantOutletCard, OutletLocationSource } from "@/types/hitown";

interface ShopCardProps {
  card: MerchantOutletCard;
  distanceMeters?: number | null;
  showUnknownDistance?: boolean;
  matchedEvidence?: Array<{ label: string; source: OutletLocationSource }>;
}

export const ShopCard = React.memo(function ShopCard({
  card,
  distanceMeters,
  showUnknownDistance = false,
  matchedEvidence,
}: ShopCardProps) {
  const { locale, t, categories, isMerchantSaved, toggleFavouriteMerchant } = useApp();
  const { merchant, outlet } = card;
  const saved = isMerchantSaved(merchant.id, outlet.id);
  const businessCategory =
    card.category || categories.find((c) => c.id === merchant.category_id);

  // Clearly separate is_open vs accepting_inquiries
  const statusPill = outlet.is_open
    ? { label: t.common.open, cls: "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15" }
    : outlet.accepting_inquiries
    ? { label: t.common.preOrder, cls: "bg-[#FFC400] text-[#003D2B] border-[#FFC400]" }
    : { label: t.common.closed, cls: "bg-gray-100 text-[#667085] border-gray-200" };

  return (
    <Link
      href={`/m/${merchant.id}?outlet=${outlet.id}`}
      className="group flex gap-3.5 rounded-3xl bg-white p-3 border border-[#003D2B]/8 shadow-[0_6px_20px_rgba(0,61,43,0.05)] active:scale-[0.99] transition-all"
    >
      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-[#E8F3EC]">
        <MerchantCoverImage
          coverImageUrl={merchant.cover_image_url}
          alt={merchant.merchant_name}
          width={96}
          height={96}
          loading="lazy"
          compactPlaceholder
          imgClassName="transition-transform duration-300 group-hover:scale-105"
        />
        <div className="absolute top-1.5 right-1.5">
          <SaveButton
            saved={saved}
            ariaLabel={
              saved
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
          />
        </div>
      </div>

      <div className="flex flex-1 min-w-0 flex-col justify-between py-0.5">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold text-[#003D2B]">
                {merchant.merchant_name}
              </h3>
              {hasDistinctOutletName(merchant.merchant_name, outlet.outlet_name) && (
                <p className="truncate text-xs font-semibold text-[#667085]">
                  {outlet.outlet_name}
                </p>
              )}
            </div>
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${statusPill.cls}`}
            >
              {statusPill.label}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {businessCategory && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E8] border border-[#003D2B]/10 px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
                <CategoryIcon iconKey={businessCategory.icon_key} className="h-2.5 w-2.5 text-[#FF6500]" />
                <span className="truncate max-w-[130px]">
                  {pickLocalized(businessCategory.name, locale)}
                </span>
              </span>
            )}
            {distanceMeters != null && Number.isFinite(distanceMeters) ? (
              <span
                title={t.location.approximateNote}
                className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] border border-[#003D2B]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]"
              >
                <LocateFixed className="h-2.5 w-2.5 text-[#FF6500]" />
                <span>{formatCompactApproximateDistance(distanceMeters, locale)}</span>
              </span>
            ) : showUnknownDistance ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-[#667085]">
                {t.location.unknownLocationBadge}
              </span>
            ) : null}
          </div>

          <p className="mt-1 line-clamp-1 text-xs text-[#667085]">
            {pickLocalized(merchant.tagline, locale)}
          </p>

          {matchedEvidence && matchedEvidence.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1" data-testid="shop-card-facility-evidence">
              {matchedEvidence.slice(0, 3).map((ev, idx) => {
                const prov =
                  ev.source === "independently_verified"
                    ? t.location.verificationIndependentlyVerified
                    : ev.source === "merchant_declared"
                    ? t.location.verificationMerchantDeclared
                    : null;
                return (
                  <span
                    key={`${ev.label}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] border border-[#003D2B]/15 px-2 py-0.5 text-[10px] font-bold text-[#003D2B]"
                  >
                    <ShieldCheck className="h-2.5 w-2.5 text-[#FF6500] shrink-0" />
                    <span className="truncate max-w-[180px]">
                      {prov ? `${ev.label} · ${prov}` : ev.label}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {outlet.fulfillment_modes.includes("self_pickup") && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
                <ShoppingBag className="h-2.5 w-2.5" />
                {t.common.selfPickup}
              </span>
            )}
            {outlet.fulfillment_modes.includes("merchant_delivery") && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E8] border border-[#FF6500]/20 px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
                <Bike className="h-2.5 w-2.5 text-[#FF6500]" />
                {t.common.merchantDelivery}
              </span>
            )}
          </div>
          <span className="inline-flex items-center text-xs font-extrabold text-[#FF6500] shrink-0">
            {card.highlight_price_sen > 0 ? formatMYR(card.highlight_price_sen) : ""}
            <ChevronRight className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-1.5 flex items-center gap-3 text-[10px] font-semibold text-[#667085]">
          <span className="inline-flex items-center gap-1 truncate">
            <MapPin className="h-3 w-3 text-[#FF6500] shrink-0" />
            <span className="truncate">{outlet.area_label}</span>
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <Clock className="h-3 w-3 text-[#003D2B] shrink-0" />
            {outlet.prep_time_label}
          </span>
        </div>
      </div>
    </Link>
  );
});
