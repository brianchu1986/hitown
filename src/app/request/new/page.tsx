"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ProductImage } from "@/components/OptimizedProductImage";
import { formatMYR, pickLocalized, PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import { computeCartItemLineTotalSen } from "@/lib/pricing";
import type { DeliveryState, FulfillmentMode, NiagaErrorCode } from "@/types/hitown";

function normalizeMalaysianPhone(input: string): string | null {
  const cleaned = input.replace(/[\s\-()]/g, "");
  if (/^\+601\d{8,9}$/.test(cleaned)) return cleaned;
  if (/^601\d{8,9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^01\d{8,9}$/.test(cleaned)) return `+6${cleaned}`;
  return null;
}

function generateClientUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().toLowerCase();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateHiTownInquiryId(): string {
  const rand = Math.random().toString(36).slice(2, 10).toLowerCase();
  const stamp = Date.now().toString(36).slice(-5).toLowerCase();
  return `ht_${stamp}_${rand}`;
}

export default function NewRequestPage() {
  const router = useRouter();
  const {
    locale,
    t,
    cart,
    cartSubtotalSen,
    updateCartItemQuantity,
    removeCartItem,
    clearCart,
    saveGuestInquiry,
    setHasUnsavedFormInput,
    setIsSubmittingInquiry,
  } = useApp();

  const availableModes = useMemo<FulfillmentMode[]>(
    () => (cart?.fulfillment_modes.length ? cart.fulfillment_modes : ["self_pickup"]),
    [cart]
  );

  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>(
    availableModes[0] || "self_pickup"
  );
  const [pickupTime, setPickupTime] = useState("");
  const [deliveryAreaNote, setDeliveryAreaNote] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phoneInput, setPhoneInput] = useState("+60");
  const [customerNote, setCustomerNote] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiErrorCode, setApiErrorCode] = useState<NiagaErrorCode | null>(null);
  const [deliveryBanner, setDeliveryBanner] = useState<DeliveryState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Publish reactive form/submission state to AppProvider for safe PWA update deferral
  useEffect(() => {
    const dirty = Boolean(
      customerName.trim() ||
        (phoneInput.trim() && phoneInput.trim() !== "+60") ||
        pickupTime.trim() ||
        deliveryAreaNote.trim() ||
        customerNote.trim()
    );
    setHasUnsavedFormInput(dirty);
    return () => setHasUnsavedFormInput(false);
  }, [
    customerName,
    phoneInput,
    pickupTime,
    deliveryAreaNote,
    customerNote,
    setHasUnsavedFormInput,
  ]);

  useEffect(() => {
    setIsSubmittingInquiry(submitting);
    return () => setIsSubmittingInquiry(false);
  }, [submitting, setIsSubmittingInquiry]);

  // Preserve client-generated idempotency_key, hitown_inquiry_id, and issued_at across retries of the same draft
  const idempotencyRef = useRef<{ key: string; inquiryId: string; issuedAt: string } | null>(null);

  if (!cart || cart.items.length === 0) {
    return (
      <div className="min-h-dvh bg-[#FFF7E8] px-4 py-6 flex flex-col">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#003D2B] border border-[#003D2B]/10"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-lg font-extrabold text-[#003D2B]">{t.requestNew.title}</h1>
        </div>

        <div className="my-auto rounded-3xl bg-white p-8 text-center border border-[#003D2B]/10 shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-extrabold text-[#003D2B]">{t.requestNew.emptyTitle}</h2>
          <p className="mt-1.5 text-xs text-[#667085] leading-relaxed">
            {t.requestNew.emptyBody}
          </p>
          <Link
            href="/explore"
            className="mt-5 inline-flex items-center justify-center rounded-2xl px-6 py-3 text-sm font-extrabold btn-tactile-orange"
          >
            {t.requestNew.browseTown}
          </Link>
        </div>
      </div>
    );
  }

  const activeFulfillment: FulfillmentMode = availableModes.includes(fulfillmentMode)
    ? fulfillmentMode
    : availableModes[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setApiErrorCode(null);

    if (!customerName.trim()) {
      setValidationError(t.requestNew.validationName);
      return;
    }

    const normalizedPhone = normalizeMalaysianPhone(phoneInput);
    if (!normalizedPhone) {
      setValidationError(t.requestNew.validationPhone);
      return;
    }

    if (activeFulfillment === "merchant_delivery" && deliveryAreaNote.trim().length < 3) {
      setValidationError(t.requestNew.validationDeliveryArea);
      return;
    }

    if (!privacyAccepted) {
      setValidationError(t.requestNew.validationPdpa);
      return;
    }

    if (!idempotencyRef.current) {
      idempotencyRef.current = {
        key: generateClientUuidV4().toLowerCase(),
        inquiryId: generateHiTownInquiryId(),
        issuedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      };
    }

    setSubmitting(true);
    setDeliveryBanner("pending_delivery");

    try {
      const res = await fetch("/api/inquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyRef.current.key,
        },
        body: JSON.stringify({
          hitown_inquiry_id: idempotencyRef.current.inquiryId,
          idempotency_key: idempotencyRef.current.key,
          catalog_version: cart.catalog_version,
          issued_at: idempotencyRef.current.issuedAt,
          language: locale === "bm" ? "ms" : locale,
          merchant_id: cart.merchant_id,
          outlet_id: cart.outlet_id,
          town_id: cart.town_id,
          customer_name: customerName.trim(),
          customer_phone_e164: normalizedPhone,
          fulfillment_mode: activeFulfillment,
          preferred_pickup_time:
            activeFulfillment === "self_pickup" ? pickupTime.trim() || null : null,
          delivery_area_note:
            activeFulfillment === "merchant_delivery" ? deliveryAreaNote.trim() : null,
          customer_note: customerNote.trim() || null,
          privacy_notice_version: PRIVACY_NOTICE_VERSION,
          privacy_accepted: true,
          marketing_opt_in: marketingOptIn,
          items: cart.items.map((item) => ({
            product_id: item.product_id,
            product_name_snapshot: pickLocalized(item.product_name, locale),
            unit_price_sen: item.unit_price_sen,
            extra_choice_surcharge_sen: item.extra_choice_surcharge_sen ?? 0,
            quantity: item.quantity,
            selected_options: item.selected_options,
            item_note: item.item_note,
          })),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        const code =
          (data.error?.code as NiagaErrorCode) ||
          (data.error_code as NiagaErrorCode) ||
          "INTERNAL_ERROR";
        setApiErrorCode(code);
        setDeliveryBanner((data.delivery_state as DeliveryState) || "delivery_failed");
        setSubmitting(false);
        return;
      }

      const inquiry = data.inquiry;
      const guestToken: string = data.guest_access_token;

      setDeliveryBanner(inquiry.delivery_state);

      // Save private guest tracking credentials locally
      saveGuestInquiry({
        hitown_inquiry_id: inquiry.hitown_inquiry_id,
        guest_access_token: guestToken,
        merchant_name: inquiry.merchant_name,
        outlet_name: inquiry.outlet_name,
        estimated_subtotal_sen: inquiry.estimated_subtotal_sen,
        item_count: inquiry.items.reduce(
          (sum: number, i: { quantity: number }) => sum + i.quantity,
          0
        ),
        fulfillment_mode: inquiry.fulfillment_mode,
        delivery_state: inquiry.delivery_state,
        merchant_status: inquiry.merchant_status,
        status_version: inquiry.status_version,
        created_at: inquiry.created_at,
        updated_at: inquiry.updated_at,
      });

      clearCart();
      idempotencyRef.current = null;
      router.replace(
        `/requests/${encodeURIComponent(inquiry.hitown_inquiry_id)}?token=${encodeURIComponent(guestToken)}`
      );
    } catch {
      setDeliveryBanner("delivery_uncertain");
      setApiErrorCode("DELIVERY_TIMEOUT");
      setSubmitting(false);
    }
  };

  return (
    <div
      data-submitting-inquiry={submitting ? "true" : "false"}
      className="min-h-dvh bg-[#FFF7E8] pb-12"
    >
      {/* Sticky top bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#003D2B]/10 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={`/m/${cart.merchant_id}?outlet=${cart.outlet_id}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF7E8] text-[#003D2B] border border-[#003D2B]/10"
          >
            <ArrowLeft className="h-4.5 w-4.5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-[#003D2B] truncate">
              {t.requestNew.title}
            </h1>
            <p className="text-[11px] font-semibold text-[#667085] truncate flex items-center gap-1">
              <Store className="h-3 w-3 text-[#FF6500] shrink-0" />
              {cart.merchant_name} · {cart.outlet_name}
            </p>
          </div>
        </div>
        <img src="/images/logo.png" alt="Hi!Town" className="h-6 w-auto object-contain shrink-0" />
      </header>

      <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-4">
        {/* Live Delivery State Feedback Banner */}
        {deliveryBanner && (
          <div
            className={`rounded-2xl p-3.5 border flex items-start gap-2.5 text-xs ${
              deliveryBanner === "delivered"
                ? "bg-[#E8F3EC] border-[#003D2B]/20 text-[#003D2B]"
                : deliveryBanner === "delivery_failed"
                ? "bg-red-50 border-red-200 text-red-800"
                : "bg-[#FFC400]/25 border-[#FFC400] text-[#003D2B]"
            }`}
          >
            {deliveryBanner === "pending_delivery" || deliveryBanner === "delivery_uncertain" ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0 mt-0.5" />
            ) : deliveryBanner === "delivered" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-extrabold">{t.deliveryStates[deliveryBanner].label}</p>
              <p className="mt-0.5 opacity-90">{t.deliveryStates[deliveryBanner].description}</p>
            </div>
          </div>
        )}

        {/* Friendly Localized Error Alert */}
        {(validationError || apiErrorCode) && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 flex items-start gap-2.5 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <p className="font-semibold leading-relaxed">
              {validationError || (apiErrorCode ? t.errors[apiErrorCode] : "")}
            </p>
          </div>
        )}

        {/* Single-Outlet Selected Items */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-[#003D2B]">{t.requestNew.yourItems}</h2>
            <Link
              href={`/m/${cart.merchant_id}?outlet=${cart.outlet_id}`}
              className="text-xs font-extrabold text-[#FF6500]"
            >
              + {t.common.add}
            </Link>
          </div>

          <div className="divide-y divide-[#003D2B]/8">
            {cart.items.map((item) => {
              const lineTotal = computeCartItemLineTotalSen(item);
              return (
                <div key={item.cart_line_id} className="py-3 first:pt-0 last:pb-0 flex gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-[#E8F3EC]">
                    <ProductImage
                      variant="listing"
                      imageUrl={item.image_url}
                      alt={pickLocalized(item.product_name, locale)}
                      width={56}
                      height={56}
                      loading="lazy"
                      compactPlaceholder
                      placeholderLabel={t.common.imageUnavailable}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold text-[#202520] leading-snug">
                        {pickLocalized(item.product_name, locale)}
                      </p>
                      <span className="text-sm font-extrabold text-[#003D2B] shrink-0">
                        {formatMYR(lineTotal)}
                      </span>
                    </div>

                    {item.selected_options.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-[#667085]">
                        {item.selected_options.map((o) => o.option_name).join(" · ")}
                      </p>
                    )}
                    {item.item_note && (
                      <p className="mt-0.5 text-[11px] italic text-[#003D2B]">
                        &ldquo;{item.item_note}&rdquo;
                      </p>
                    )}

                    <div className="mt-2 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-xl border border-[#003D2B]/15 bg-[#FFF7E8]">
                        <button
                          type="button"
                          onClick={() => updateCartItemQuantity(item.cart_line_id, -1)}
                          className="p-1.5 text-[#003D2B]"
                          aria-label="Decrease"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="px-2 text-xs font-extrabold text-[#003D2B]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartItemQuantity(item.cart_line_id, 1)}
                          className="p-1.5 text-[#003D2B]"
                          aria-label="Increase"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.cart_line_id)}
                        className="p-1.5 text-[#667085] hover:text-red-600"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Estimated Subtotal & Mandatory Disclaimer */}
          <div className="rounded-2xl bg-[#FFF7E8] p-3.5 border border-[#003D2B]/10 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#667085]">
                {t.common.estimatedSubtotal}
              </span>
              <span className="text-lg font-extrabold text-[#003D2B]">
                {formatMYR(cartSubtotalSen)}
              </span>
            </div>
            {activeFulfillment === "merchant_delivery" && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#667085]">{t.requestNew.deliveryFeeLabel}</span>
                <span className="font-bold text-[#FF6500]">
                  {t.requestNew.deliveryFeeQuoteValue}
                </span>
              </div>
            )}
            <p className="pt-1 text-[11px] font-medium text-[#667085] leading-relaxed border-t border-[#003D2B]/8">
              {t.requestNew.subtotalDisclaimer}
            </p>
          </div>
        </section>

        {/* Fulfillment Selector */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-[#003D2B]">{t.requestNew.fulfillmentTitle}</h2>
          <div className="grid grid-cols-2 gap-2.5">
            {availableModes.includes("self_pickup") && (
              <button
                type="button"
                onClick={() => setFulfillmentMode("self_pickup")}
                className={`rounded-2xl p-3 border text-left transition-all ${
                  activeFulfillment === "self_pickup"
                    ? "bg-[#E8F3EC] border-[#003D2B] ring-1 ring-[#003D2B]"
                    : "bg-[#FFF7E8]/60 border-[#003D2B]/12"
                }`}
              >
                <ShoppingBag className="h-5 w-5 text-[#003D2B]" />
                <p className="mt-1.5 text-xs font-extrabold text-[#003D2B]">
                  {t.requestNew.pickupOptionTitle}
                </p>
                <p className="mt-0.5 text-[10px] text-[#667085] leading-snug">
                  {t.requestNew.pickupOptionDesc}
                </p>
              </button>
            )}

            {availableModes.includes("merchant_delivery") && (
              <button
                type="button"
                onClick={() => setFulfillmentMode("merchant_delivery")}
                className={`rounded-2xl p-3 border text-left transition-all ${
                  activeFulfillment === "merchant_delivery"
                    ? "bg-[#FFF7E8] border-[#FF6500] ring-1 ring-[#FF6500]"
                    : "bg-[#FFF7E8]/60 border-[#003D2B]/12"
                }`}
              >
                <Bike className="h-5 w-5 text-[#FF6500]" />
                <p className="mt-1.5 text-xs font-extrabold text-[#003D2B]">
                  {t.requestNew.deliveryOptionTitle}
                </p>
                <p className="mt-0.5 text-[10px] text-[#667085] leading-snug">
                  {t.requestNew.deliveryOptionDesc}
                </p>
              </button>
            )}
          </div>

          {activeFulfillment === "self_pickup" ? (
            <div>
              <label htmlFor="pickup-time" className="block text-xs font-bold text-[#003D2B] mb-1">
                {t.requestNew.pickupTimeLabel}
              </label>
              <input
                id="pickup-time"
                name="preferred_pickup_time"
                type="text"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
                placeholder={t.requestNew.pickupTimePlaceholder}
                className="w-full rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8]/60 px-3.5 py-2.5 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3 py-2 text-[11px] font-semibold text-[#003D2B]">
                {pickLocalized(cart.delivery_note, locale)}
              </div>
              <label htmlFor="delivery-area-note" className="block text-xs font-bold text-[#003D2B]">
                {t.requestNew.deliveryAreaLabel}
              </label>
              <textarea
                id="delivery-area-note"
                name="delivery_area_note"
                rows={2}
                value={deliveryAreaNote}
                onChange={(e) => setDeliveryAreaNote(e.target.value)}
                placeholder={t.requestNew.deliveryAreaPlaceholder}
                className="w-full rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8]/60 px-3.5 py-2.5 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
              />
            </div>
          )}
        </section>

        {/* Frictionless Guest Contact Form */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-[#003D2B]">{t.requestNew.contactTitle}</h2>

          <div>
            <label htmlFor="customer-name" className="block text-xs font-bold text-[#003D2B] mb-1">
              {t.requestNew.nameLabel}
            </label>
            <input
              id="customer-name"
              name="customer_name"
              type="text"
              autoComplete="name"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t.requestNew.namePlaceholder}
              className="w-full rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8]/60 px-3.5 py-2.5 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customer-phone" className="block text-xs font-bold text-[#003D2B] mb-1">
              {t.requestNew.phoneLabel}
            </label>
            <input
              id="customer-phone"
              name="customer_phone"
              type="tel"
              autoComplete="tel"
              required
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder={t.requestNew.phonePlaceholder}
              className="w-full rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8]/60 px-3.5 py-2.5 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#667085]">{t.requestNew.phoneHint}</p>
          </div>

          <div>
            <label htmlFor="customer-note" className="block text-xs font-bold text-[#003D2B] mb-1">
              {t.requestNew.noteLabel}
            </label>
            <input
              id="customer-note"
              name="customer_note"
              type="text"
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder={t.requestNew.notePlaceholder}
              className="w-full rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8]/60 px-3.5 py-2.5 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
            />
          </div>
        </section>

        {/* Versioned PDPA Notice (Strictly separate from marketing opt-in) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#003D2B]" />
              {t.requestNew.pdpaTitle}
            </h2>
            <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
              {t.requestNew.pdpaVersionTag}
            </span>
          </div>

          <label htmlFor="pdpa-consent" className="flex items-start gap-3 rounded-2xl bg-[#FFF7E8] p-3 border border-[#003D2B]/12 cursor-pointer">
            <input
              id="pdpa-consent"
              name="privacy_accepted"
              type="checkbox"
              checked={privacyAccepted}
              onChange={(e) => setPrivacyAccepted(e.target.checked)}
              className="mt-0.5 h-4.5 w-4.5 accent-[#FF6500] rounded shrink-0"
            />
            <span className="text-xs font-semibold text-[#202520] leading-relaxed">
              {t.requestNew.pdpaConsentText(`${cart.merchant_name} — ${cart.outlet_name}`)}
            </span>
          </label>

          {/* Separate Optional Marketing Checkbox */}
          <label htmlFor="marketing-opt-in" className="flex items-start gap-3 px-1 cursor-pointer">
            <input
              id="marketing-opt-in"
              name="marketing_opt_in"
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#003D2B] rounded shrink-0"
            />
            <span className="text-[11px] text-[#667085] leading-relaxed">
              {t.requestNew.marketingOptInText}
            </span>
          </label>
        </section>

        {/* Submit CTA */}
        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-2xl py-4 px-5 text-sm font-extrabold btn-tactile-orange disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? t.requestNew.submittingCta : t.requestNew.submitCta}
          </button>
          <p className="text-center text-[11px] font-medium text-[#667085]">
            {t.requestNew.noOnlinePaymentNote}
          </p>
        </div>
      </form>
    </div>
  );
}
