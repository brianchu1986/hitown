"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Minus, Plus, X, Check } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ProductImage } from "@/components/OptimizedProductImage";
import { SaveButton } from "@/components/SaveButton";
import { CustomizationOptionsSkeleton } from "@/components/Skeletons";
import { formatMYR, pickLocalized } from "@/lib/i18n";
import { computeExtraChoiceSurchargeSen } from "@/lib/pricing";
import type { Merchant, Outlet, Product, SelectedOptionSnapshot } from "@/types/hitown";

interface CustomizationModalProps {
  product: Product | null;
  merchant: Merchant;
  outlet: Outlet;
  loading?: boolean;
  onClose: () => void;
}

export function CustomizationModal({
  product,
  merchant,
  outlet,
  loading = false,
  onClose,
}: CustomizationModalProps) {
  const {
    locale,
    t,
    addItemToCart,
    registerOpenModal,
    markProductViewed,
    isProductSaved,
    toggleFavouriteProduct,
  } = useApp();
  const [quantity, setQuantity] = useState(1);
  const [itemNote, setItemNote] = useState("");
  const [selections, setSelections] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!product && !loading) return;
    return registerOpenModal();
  }, [product, loading, registerOpenModal]);

  useEffect(() => {
    if (!product) return;
    markProductViewed({
      itemId: product.id,
      merchantId: merchant.id,
      outletId: outlet.id,
      townId: outlet.town_id,
      categoryId: product.category_id,
    });
  }, [product, merchant.id, outlet.id, outlet.town_id, markProductViewed]);

  useEffect(() => {
    if (!product) return;
    setQuantity(1);
    setItemNote("");
    // Pre-select first available option for required groups
    const initial: Record<string, string[]> = {};
    for (const group of product.option_groups) {
      if (group.is_available && group.min_selections > 0) {
        const firstAvailable = group.options.find((o) => o.is_available);
        if (firstAvailable) {
          initial[group.group_id] = [firstAvailable.option_id];
        }
      } else {
        initial[group.group_id] = [];
      }
    }
    setSelections(initial);
  }, [product]);

  const selectedSnapshots: SelectedOptionSnapshot[] = useMemo(() => {
    if (!product) return [];
    const list: SelectedOptionSnapshot[] = [];
    for (const group of product.option_groups) {
      const chosenIds = selections[group.group_id] || [];
      for (const option of group.options) {
        if (chosenIds.includes(option.option_id)) {
          list.push({
            group_id: group.group_id,
            group_name: pickLocalized(group.name, locale),
            option_id: option.option_id,
            option_name: pickLocalized(option.name, locale),
            price_delta_sen: option.price_delta_sen,
          });
        }
      }
    }
    return list;
  }, [product, selections, locale]);

  const isValid = useMemo(() => {
    if (!product || !product.is_available || !outlet.accepting_inquiries) return false;
    for (const group of product.option_groups) {
      if (!group.is_available) continue;
      const count = (selections[group.group_id] || []).length;
      if (count < group.min_selections || count > group.max_selections) {
        return false;
      }
    }
    return true;
  }, [product, selections, outlet.accepting_inquiries]);

  if (!product) return null;

  const optionsDeltaSen = selectedSnapshots.reduce((s, o) => s + o.price_delta_sen, 0);
  const extraChoiceSurchargeSen = computeExtraChoiceSurchargeSen(
    product.option_groups,
    selectedSnapshots
  );
  const totalSen = (product.price_sen + optionsDeltaSen + extraChoiceSurchargeSen) * quantity;

  const toggleOption = (groupId: string, optionId: string, maxSelections: number) => {
    setSelections((prev) => {
      const current = prev[groupId] || [];
      if (maxSelections === 1) {
        return { ...prev, [groupId]: current.includes(optionId) ? [] : [optionId] };
      }
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (current.length >= maxSelections) {
        return { ...prev, [groupId]: [...current.slice(1), optionId] };
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const handleConfirm = () => {
    if (!isValid) return;
    addItemToCart({
      merchant,
      outlet,
      product,
      quantity,
      selectedOptions: selectedSnapshots,
      itemNote,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-hitown-modal="open"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FFF7E8] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top high-resolution photo header (loads detail_image_url only while modal is open) */}
        <div className="relative aspect-[16/10] max-h-60 w-full shrink-0 bg-[#E8F3EC] overflow-hidden">
          <ProductImage
            variant="detail"
            imageUrl={product.image_url}
            detailImageUrl={product.detail_image_url}
            alt={pickLocalized(product.name, locale)}
            width={600}
            height={375}
            loading="eager"
            showLoadingIndicator
            placeholderLabel={t.common.imageUnavailable}
            loadingLabel={t.common.loadingPhoto}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20" />
          <div className="absolute top-3.5 right-3.5 flex items-center gap-2">
            <SaveButton
              saved={isProductSaved(product.id, outlet.id)}
              ariaLabel={
                isProductSaved(product.id, outlet.id)
                  ? t.personalization.unsaveProductAria(pickLocalized(product.name, locale))
                  : t.personalization.saveProductAria(pickLocalized(product.name, locale))
              }
              onToggle={() =>
                toggleFavouriteProduct({
                  itemId: product.id,
                  merchantId: merchant.id,
                  outletId: outlet.id,
                  townId: outlet.town_id,
                  labelHint: `${pickLocalized(product.name, locale)} (${merchant.merchant_name})`,
                })
              }
              className="h-9 w-9 shadow-md"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#003D2B] shadow-md"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="absolute bottom-3 left-4 right-4 text-white">
            <p className="text-xs font-bold opacity-90">{merchant.merchant_name}</p>
            <h3 className="text-lg font-extrabold leading-tight">
              {pickLocalized(product.name, locale)}
            </h3>
          </div>
        </div>

        {/* Scrollable options body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-[#667085] leading-relaxed">
              {pickLocalized(product.description, locale)}
            </p>
            <span className="shrink-0 rounded-xl bg-white px-2.5 py-1 text-sm font-extrabold text-[#003D2B] border border-[#003D2B]/10">
              {formatMYR(product.price_sen)}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#667085]">{t.states.loadingOptions}</p>
              <CustomizationOptionsSkeleton />
            </div>
          ) : (
            product.option_groups
              .filter((g) => g.is_available)
              .map((group) => {
              const selectedIds = selections[group.group_id] || [];
              const required = group.min_selections > 0;
              return (
                <div
                  key={group.group_id}
                  className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/8 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div>
                      <h4 className="text-sm font-extrabold text-[#003D2B]">
                        {pickLocalized(group.name, locale)}
                      </h4>
                      <p className="text-[11px] text-[#667085]">
                        {group.min_selections === group.max_selections
                          ? t.outlet.chooseExact(group.min_selections)
                          : t.outlet.chooseUpTo(group.max_selections)}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                        required
                          ? "bg-[#FFC400] text-[#003D2B]"
                          : "bg-[#E8F3EC] text-[#003D2B]"
                      }`}
                    >
                      {required ? t.common.required : t.common.optional}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {group.options.map((opt) => {
                      const active = selectedIds.includes(opt.option_id);
                      const disabled = !opt.is_available;
                      return (
                        <button
                          key={opt.option_id}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            toggleOption(group.group_id, opt.option_id, group.max_selections)
                          }
                          className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 border text-left transition-all ${
                            disabled
                              ? "opacity-50 bg-gray-50 border-gray-200 cursor-not-allowed"
                              : active
                              ? "bg-[#FFF7E8] border-[#FF6500] ring-1 ring-[#FF6500]/30"
                              : "bg-white border-[#003D2B]/10 hover:border-[#003D2B]/25"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                                active
                                  ? "bg-[#FF6500] border-[#FF6500] text-white"
                                  : "border-[#003D2B]/25 bg-white"
                              }`}
                            >
                              {active && <Check className="h-3 w-3" strokeWidth={3} />}
                            </span>
                            <span className="text-sm font-semibold text-[#202520]">
                              {pickLocalized(opt.name, locale)}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-[#667085]">
                            {disabled
                              ? t.common.soldOut
                              : opt.price_delta_sen > 0
                              ? `+${formatMYR(opt.price_delta_sen)}`
                              : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}

          {/* Optional note for merchant */}
          <div className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/8">
            <label htmlFor="customization-item-note" className="block text-xs font-extrabold text-[#003D2B] mb-1.5">
              {t.outlet.itemNoteLabel}
            </label>
            <input
              id="customization-item-note"
              name="item_note"
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              maxLength={140}
              placeholder={t.outlet.itemNotePlaceholder}
              className="w-full rounded-xl border border-[#003D2B]/12 bg-[#FFF7E8]/60 px-3 py-2 text-sm text-[#202520] placeholder:text-[#667085]/80 focus:border-[#FF6500] focus:outline-none"
            />
          </div>
        </div>

        {/* Sticky footer CTA */}
        <div className="border-t border-[#003D2B]/10 bg-white px-4 py-3.5 pb-safe flex items-center gap-3">
          <div className="flex items-center rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] p-1">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#003D2B] active:scale-90"
              aria-label="Decrease quantity"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-7 text-center text-sm font-extrabold text-[#003D2B]">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#003D2B] active:scale-90"
              aria-label="Increase quantity"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!isValid || loading}
            onClick={handleConfirm}
            className="flex-1 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-between"
          >
            <span>{t.outlet.addToRequest}</span>
            <span>{formatMYR(totalSen)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
