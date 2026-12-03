"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Accessibility,
  ArrowLeft,
  Bike,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Landmark,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CustomizationModal } from "@/components/CustomizationModal";
import { FloatingRequestBar } from "@/components/FloatingRequestBar";
import { MerchantCoverImage, ProductImage } from "@/components/OptimizedProductImage";
import { SaveButton } from "@/components/SaveButton";
import { hasDistinctOutletName } from "@/lib/catalog-freshness";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import {
  buildOutletDirectionsUrl,
  computeHaversineDistanceMeters,
  formatApproximateDistance,
  formatCompactApproximateDistance,
  formatVerificationDateMYT,
  getOutletCoordinates,
  summarizeOutletAccessibility,
  summarizeOutletNearbyFacilities,
} from "@/lib/location";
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
    sessionLocation,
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

  const outletCoords = useMemo(() => getOutletCoordinates(outlet), [outlet]);
  const distanceMeters = useMemo(() => {
    if (sessionLocation.status !== "granted" || !sessionLocation.coordinates || !outletCoords) {
      return null;
    }
    return computeHaversineDistanceMeters(sessionLocation.coordinates, outletCoords);
  }, [sessionLocation.status, sessionLocation.coordinates, outletCoords]);

  const effectivePublicAddress =
    outlet.location?.public_address ?? (outlet.address_line?.trim() || null);
  const directionsUrl = useMemo(() => buildOutletDirectionsUrl(outlet), [outlet]);
  const locationVerificationStatus = outlet.location?.verification_status ?? "unverified";
  const locationVerifiedDate = formatVerificationDateMYT(outlet.location?.last_verified_at, locale);
  const showAddressWithoutCoordsNote =
    Boolean(effectivePublicAddress) &&
    !outletCoords &&
    locationVerificationStatus !== "unverified";
  const accessibilitySummary = useMemo(
    () => summarizeOutletAccessibility(outlet.accessibility),
    [outlet.accessibility]
  );
  const facilitiesSummary = useMemo(
    () => summarizeOutletNearbyFacilities(outlet),
    [outlet]
  );

  const statusPill = outlet.is_open
    ? { label: t.common.open, cls: "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15" }
    : outlet.accepting_inquiries
    ? { label: t.common.preOrder, cls: "bg-[#FFC400] text-[#003D2B] border-[#FFC400]" }
    : { label: t.common.closed, cls: "bg-gray-100 text-[#667085] border-gray-200" };

  const handleProductTap = (product: Product) => {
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
      <div className="relative h-52 w-full bg-[#003D2B] overflow-hidden">
        <MerchantCoverImage
          coverImageUrl={merchant.cover_image_url}
          alt={merchant.merchant_name}
          width={640}
          height={208}
          loading="eager"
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

        {/* HT-LOC02 Lightweight Location & Accessibility Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Location & Directions Card */}
          <section
            aria-label={t.location.locationSectionTitle}
            className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#FF6500]" />
                <span>{t.location.locationSectionTitle}</span>
              </h2>
              {distanceMeters !== null && (
                <span
                  title={t.location.approximateNote}
                  className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] border border-[#003D2B]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#003D2B]"
                >
                  <LocateFixed className="h-3 w-3 text-[#FF6500]" />
                  <span>{formatApproximateDistance(distanceMeters, locale)}</span>
                </span>
              )}
            </div>

            {effectivePublicAddress ? (
              <p className="text-xs font-medium text-[#202520] leading-relaxed">
                {effectivePublicAddress}
              </p>
            ) : (
              <p className="text-xs text-[#667085] leading-relaxed">
                {t.location.addressUnavailable}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-extrabold border ${
                  locationVerificationStatus === "independently_verified"
                    ? "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/20"
                    : locationVerificationStatus === "merchant_declared"
                    ? "bg-[#FFF7E8] text-[#003D2B] border-[#FFC400]"
                    : "bg-gray-100 text-[#667085] border-gray-200"
                }`}
              >
                <ShieldCheck className="h-3 w-3 text-[#FF6500]" />
                <span>
                  {locationVerificationStatus === "independently_verified"
                    ? t.location.verificationIndependentlyVerified
                    : locationVerificationStatus === "merchant_declared"
                    ? t.location.verificationMerchantDeclared
                    : t.location.verificationUnverified}
                </span>
              </span>
              {locationVerifiedDate && (
                <span className="text-[11px] font-semibold text-[#667085]">
                  {t.location.recordedOn(locationVerifiedDate)}
                </span>
              )}
            </div>

            {showAddressWithoutCoordsNote && (
              <p className="rounded-xl bg-[#FFF7E8] border border-[#003D2B]/10 px-3 py-2 text-[11px] font-medium text-[#667085] leading-relaxed">
                {t.location.addressVerifiedCoordsMissingNote}
              </p>
            )}

            {directionsUrl ? (
              <div className="pt-0.5 flex flex-wrap items-center justify-between gap-2">
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-2xl bg-[#003D2B] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#004D36] active:scale-95 transition-all"
                >
                  <Navigation className="h-3.5 w-3.5 text-[#FFC400]" />
                  <span>{t.location.getDirections}</span>
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
                {distanceMeters !== null && (
                  <span className="text-[10px] font-semibold text-[#667085]">
                    {t.location.approximateNote}
                  </span>
                )}
              </div>
            ) : (
              <p className="text-[11px] font-medium text-[#667085]">
                {t.location.directionsUnavailable}
              </p>
            )}
          </section>

          {/* Accessibility Card */}
          <section
            aria-label={t.location.accessibilitySectionTitle}
            className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
          >
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
              <Accessibility className="h-4 w-4 text-[#FF6500]" />
              <span>{t.location.accessibilitySectionTitle}</span>
            </h2>

            {accessibilitySummary.disclosed.length > 0 ? (
              <div className="space-y-2">
                <ul className="space-y-1.5">
                  {accessibilitySummary.disclosed.map(({ key, assertion }) => {
                    const verifiedDate = formatVerificationDateMYT(
                      assertion.last_verified_at,
                      locale
                    );
                    const provenanceLabel =
                      assertion.source === "independently_verified"
                        ? t.location.verificationIndependentlyVerified
                        : t.location.verificationMerchantDeclared;
                    return (
                      <li
                        key={key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FFF7E8]/70 border border-[#003D2B]/8 px-3 py-2 text-xs"
                      >
                        <span className="inline-flex items-center gap-1.5 font-bold text-[#003D2B]">
                          {assertion.status === "yes" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#003D2B] shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-[#667085] shrink-0" />
                          )}
                          <span>{t.location.accessibilityLabels[key]}</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              assertion.status === "yes"
                                ? "bg-[#E8F3EC] text-[#003D2B]"
                                : "bg-gray-100 text-[#667085]"
                            }`}
                          >
                            {assertion.status === "yes"
                              ? t.location.accessibilityYes
                              : t.location.accessibilityNo}
                          </span>
                          <span className="rounded-full bg-white border border-[#003D2B]/12 px-2 py-0.5 text-[10px] font-bold text-[#667085]">
                            {provenanceLabel}
                            {verifiedDate ? ` · ${verifiedDate}` : ""}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {accessibilitySummary.undisclosed.length > 0 && (
                  <details className="rounded-2xl bg-[#FFF7E8]/50 border border-[#003D2B]/8 px-3 py-2 text-[11px] text-[#667085]">
                    <summary className="cursor-pointer font-bold text-[#003D2B]">
                      {t.location.accessibilityUndisclosedToggle(
                        accessibilitySummary.undisclosed.length
                      )}
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {accessibilitySummary.undisclosed.map((key) => (
                        <li key={key} className="flex items-center justify-between gap-2">
                          <span>{t.location.accessibilityLabels[key]}</span>
                          <span className="font-semibold text-[#667085]">
                            {t.location.accessibilityUnknown}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ) : (
              <p className="rounded-2xl bg-[#FFF7E8]/60 border border-[#003D2B]/8 px-3 py-2.5 text-xs font-medium text-[#667085]">
                {t.location.accessibilityNoneDisclosed}
              </p>
            )}

            <p className="text-[11px] text-[#667085] leading-relaxed">
              {t.location.accessibilityDisclaimer}
            </p>
          </section>
        </div>

        {/* HT-LOC03 Compact Nearby Facilities Card */}
        <section
          aria-label={t.location.facilitiesSectionTitle}
          data-testid="outlet-nearby-facilities"
          className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
        >
          <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
            <Building2 className="h-4 w-4 text-[#FF6500]" />
            <span>{t.location.facilitiesSectionTitle}</span>
          </h2>

          {facilitiesSummary.hasAnyDisclosed ? (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {facilitiesSummary.items.map((item) => {
                const { facility } = item;
                const verifiedDate = formatVerificationDateMYT(item.lastVerifiedAt, locale);
                const provenanceLabel =
                  item.provenance === "independently_verified"
                    ? t.location.verificationIndependentlyVerified
                    : item.provenance === "merchant_declared"
                    ? t.location.verificationMerchantDeclared
                    : null;
                const distLabel =
                  item.distanceFromOutletMeters !== null
                    ? t.location.distanceFromOutlet(
                        formatCompactApproximateDistance(item.distanceFromOutletMeters, locale)
                      )
                    : null;

                const FacilityIcon =
                  facility.type === "onsite_surau" || facility.type === "nearby_surau"
                    ? Landmark
                    : facility.type === "accessible_parking"
                    ? Accessibility
                    : facility.type === "public_parking"
                    ? Car
                    : MapPin;

                return (
                  <li
                    key={facility.type}
                    className="rounded-2xl bg-[#FFF7E8]/70 border border-[#003D2B]/10 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/10 text-[#FF6500]">
                          <FacilityIcon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-extrabold text-[#003D2B]">
                              {t.location.facilityTypes[facility.type]}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                item.isOnsite
                                  ? "bg-[#003D2B] text-[#FFC400]"
                                  : "bg-[#E8F3EC] text-[#003D2B]"
                              }`}
                            >
                              {item.isOnsite ? t.location.onsiteBadge : t.location.nearbyBadge}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs font-semibold text-[#202520] break-words">
                            {facility.name}
                          </p>
                        </div>
                      </div>

                      {item.directionsUrl ? (
                        <a
                          href={item.directionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-[#003D2B] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#004D36] transition-colors"
                        >
                          <Navigation className="h-3 w-3 text-[#FFC400]" />
                          <span>{t.location.facilityDirectionsCta}</span>
                          <ExternalLink className="h-2.5 w-2.5 opacity-80" />
                        </a>
                      ) : (
                        <span className="shrink-0 text-[10px] font-semibold text-[#667085]">
                          {t.location.facilityDirectionsUnavailable}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {distLabel && (
                        <span
                          title={t.location.approximateNote}
                          className="inline-flex items-center gap-1 rounded-full bg-white border border-[#003D2B]/12 px-2 py-0.5 font-extrabold text-[#003D2B]"
                        >
                          <LocateFixed className="h-2.5 w-2.5 text-[#FF6500]" />
                          <span>{distLabel}</span>
                        </span>
                      )}
                      {provenanceLabel && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold border ${
                            item.provenance === "independently_verified"
                              ? "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/20"
                              : "bg-white text-[#667085] border-[#003D2B]/12"
                          }`}
                        >
                          <ShieldCheck className="h-2.5 w-2.5 text-[#FF6500]" />
                          <span>
                            {provenanceLabel}
                            {verifiedDate ? ` · ${verifiedDate}` : ""}
                          </span>
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-2xl bg-[#FFF7E8]/60 border border-[#003D2B]/8 px-3 py-2.5 text-xs font-medium text-[#667085]">
              {t.location.facilitiesNoneDisclosed}
            </p>
          )}

          <p className="text-[11px] text-[#667085] leading-relaxed">
            {t.location.facilitiesDisclaimer}
          </p>
        </section>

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
                          className="text-left focus:outline-none"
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

                      <button
                        type="button"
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
                        aria-label={productLabel}
                        className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-[#E8F3EC] focus:outline-none focus:ring-2 focus:ring-[#FF6500]/40"
                      >
                        <ProductImage
                          variant="listing"
                          imageUrl={product.image_url}
                          alt={productLabel}
                          width={96}
                          height={96}
                          loading="lazy"
                          compactPlaceholder
                          placeholderLabel={t.common.imageUnavailable}
                        />
                        {!product.is_available && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-[11px] font-extrabold text-white">
                            {t.common.soldOut}
                          </div>
                        )}
                      </button>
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
