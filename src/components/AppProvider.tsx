"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DICTIONARIES, type Dictionary } from "@/lib/i18n";
import {
  computeCartItemLineTotalSen,
  computeExtraChoiceSurchargeSen,
  normalizeTownId,
} from "@/lib/pricing";
import type {
  Locale,
  LocalGuestInquirySummary,
  Merchant,
  Outlet,
  Product,
  RequestCart,
  RequestCartItem,
  SelectedOptionSnapshot,
} from "@/types/hitown";

const STORAGE_KEYS = {
  locale: "hitown_locale_v1",
  townId: "hitown_town_v1",
  cart: "hitown_cart_v1",
  inquiries: "hitown_guest_inquiries_v1",
  visitedOutlets: "hitown_visited_outlets_v1",
};

interface PendingSwitchRequest {
  merchant: Merchant;
  outlet: Outlet;
  product: Product;
  quantity: number;
  selectedOptions: SelectedOptionSnapshot[];
  itemNote?: string;
}

interface AppContextValue {
  hydrated: boolean;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
  townId: string;
  setTownId: (townId: string) => void;
  cart: RequestCart | null;
  cartItemCount: number;
  cartSubtotalSen: number;
  addItemToCart: (params: {
    merchant: Merchant;
    outlet: Outlet;
    product: Product;
    quantity?: number;
    selectedOptions?: SelectedOptionSnapshot[];
    itemNote?: string;
  }) => void;
  updateCartItemQuantity: (cartLineId: string, delta: number) => void;
  removeCartItem: (cartLineId: string) => void;
  clearCart: () => void;
  guestInquiries: LocalGuestInquirySummary[];
  saveGuestInquiry: (summary: LocalGuestInquirySummary) => void;
  updateGuestInquiryStatus: (
    hitownInquiryId: string,
    patch: Partial<LocalGuestInquirySummary>
  ) => void;
  clearGuestInquiries: () => void;
  getTokenForInquiry: (hitownInquiryId: string) => string | null;
  visitedOutletIds: string[];
  markOutletVisited: (outletId: string) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeCartLineId(productId: string, options: SelectedOptionSnapshot[], note?: string) {
  const optKey = options
    .map((o) => `${o.group_id}:${o.option_id}`)
    .sort()
    .join("|");
  return `${productId}__${optKey}__${(note || "").trim().toLowerCase()}`;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");
  const [townId, setTownIdState] = useState<string>("batu_pahat");
  const [cart, setCart] = useState<RequestCart | null>(null);
  const [guestInquiries, setGuestInquiries] = useState<LocalGuestInquirySummary[]>([]);
  const [visitedOutletIds, setVisitedOutletIds] = useState<string[]>([]);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitchRequest | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate persisted state safely on client
  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(STORAGE_KEYS.locale) as Locale | null;
      if (savedLocale === "en" || savedLocale === "bm" || savedLocale === "zh") {
        setLocaleState(savedLocale);
      }
      const savedTown = localStorage.getItem(STORAGE_KEYS.townId);
      if (savedTown) setTownIdState(normalizeTownId(savedTown));

      const savedCart = localStorage.getItem(STORAGE_KEYS.cart);
      if (savedCart) setCart(JSON.parse(savedCart));

      const savedInquiries = localStorage.getItem(STORAGE_KEYS.inquiries);
      if (savedInquiries) setGuestInquiries(JSON.parse(savedInquiries));

      const savedVisited = localStorage.getItem(STORAGE_KEYS.visitedOutlets);
      if (savedVisited) {
        const parsed = JSON.parse(savedVisited);
        if (Array.isArray(parsed) && parsed.length > 0) setVisitedOutletIds(parsed);
      }
    } catch {
      // Ignore corrupt localStorage entries
    }
    setHydrated(true);

    // Register PWA Service Worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.locale, locale);
      document.documentElement.lang = locale === "zh" ? "zh-Hans" : locale === "bm" ? "ms-MY" : "en";
    } catch {}
  }, [locale, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.townId, townId);
    } catch {}
  }, [townId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (cart && cart.items.length > 0) {
        localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
      } else {
        localStorage.removeItem(STORAGE_KEYS.cart);
      }
    } catch {}
  }, [cart, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.inquiries, JSON.stringify(guestInquiries));
    } catch {}
  }, [guestInquiries, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.visitedOutlets, JSON.stringify(visitedOutletIds));
    } catch {}
  }, [visitedOutletIds, hydrated]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const setTownId = useCallback((next: string) => {
    setTownIdState(normalizeTownId(next));
  }, []);

  const commitAddItem = useCallback(
    (params: {
      merchant: Merchant;
      outlet: Outlet;
      product: Product;
      quantity: number;
      selectedOptions: SelectedOptionSnapshot[];
      itemNote?: string;
    }) => {
      const lineId = makeCartLineId(params.product.id, params.selectedOptions, params.itemNote);
      const extraChoiceSurchargeSen = computeExtraChoiceSurchargeSen(
        params.product.option_groups,
        params.selectedOptions
      );
      const newItem: RequestCartItem = {
        cart_line_id: lineId,
        product_id: params.product.id,
        product_name: params.product.name,
        image_url: params.product.image_url,
        unit_price_sen: params.product.price_sen,
        extra_choice_surcharge_sen: extraChoiceSurchargeSen,
        quantity: params.quantity,
        selected_options: params.selectedOptions,
        item_note: params.itemNote?.trim() || undefined,
      };

      setCart((prev) => {
        if (!prev || prev.outlet_id !== params.outlet.id) {
          return {
            merchant_id: params.merchant.id,
            merchant_name: params.merchant.merchant_name,
            outlet_id: params.outlet.id,
            outlet_name: params.outlet.outlet_name,
            town_id: normalizeTownId(params.outlet.town_id),
            catalog_version: params.outlet.catalog_version,
            fulfillment_modes: params.outlet.fulfillment_modes,
            delivery_fee_type: params.outlet.delivery_fee_type,
            delivery_note: params.outlet.delivery_note,
            contact_channels: params.outlet.contact_channels,
            items: [newItem],
          };
        }

        const existingIndex = prev.items.findIndex((i) => i.cart_line_id === lineId);
        if (existingIndex >= 0) {
          const updatedItems = [...prev.items];
          updatedItems[existingIndex] = {
            ...updatedItems[existingIndex],
            quantity: updatedItems[existingIndex].quantity + params.quantity,
          };
          return { ...prev, items: updatedItems };
        }
        return { ...prev, items: [...prev.items, newItem] };
      });
    },
    []
  );

  const addItemToCart = useCallback(
    (params: {
      merchant: Merchant;
      outlet: Outlet;
      product: Product;
      quantity?: number;
      selectedOptions?: SelectedOptionSnapshot[];
      itemNote?: string;
    }) => {
      const quantity = params.quantity ?? 1;
      const selectedOptions = params.selectedOptions ?? [];

      if (cart && cart.items.length > 0 && cart.outlet_id !== params.outlet.id) {
        setPendingSwitch({
          merchant: params.merchant,
          outlet: params.outlet,
          product: params.product,
          quantity,
          selectedOptions,
          itemNote: params.itemNote,
        });
        return;
      }

      commitAddItem({
        merchant: params.merchant,
        outlet: params.outlet,
        product: params.product,
        quantity,
        selectedOptions,
        itemNote: params.itemNote,
      });
      showToast(DICTIONARIES[locale].common.added);
    },
    [cart, commitAddItem, locale, showToast]
  );

  const updateCartItemQuantity = useCallback((cartLineId: string, delta: number) => {
    setCart((prev) => {
      if (!prev) return null;
      const nextItems = prev.items
        .map((item) =>
          item.cart_line_id === cartLineId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0);

      if (nextItems.length === 0) return null;
      return { ...prev, items: nextItems };
    });
  }, []);

  const removeCartItem = useCallback((cartLineId: string) => {
    setCart((prev) => {
      if (!prev) return null;
      const nextItems = prev.items.filter((item) => item.cart_line_id !== cartLineId);
      return nextItems.length === 0 ? null : { ...prev, items: nextItems };
    });
  }, []);

  const clearCart = useCallback(() => {
    setCart(null);
  }, []);

  const saveGuestInquiry = useCallback((summary: LocalGuestInquirySummary) => {
    setGuestInquiries((prev) => {
      const filtered = prev.filter((item) => item.hitown_inquiry_id !== summary.hitown_inquiry_id);
      return [summary, ...filtered];
    });
  }, []);

  const updateGuestInquiryStatus = useCallback(
    (hitownInquiryId: string, patch: Partial<LocalGuestInquirySummary>) => {
      setGuestInquiries((prev) =>
        prev.map((item) =>
          item.hitown_inquiry_id === hitownInquiryId ? { ...item, ...patch } : item
        )
      );
    },
    []
  );

  const clearGuestInquiries = useCallback(() => {
    setGuestInquiries([]);
  }, []);

  const getTokenForInquiry = useCallback(
    (hitownInquiryId: string) => {
      return (
        guestInquiries.find((i) => i.hitown_inquiry_id === hitownInquiryId)
          ?.guest_access_token || null
      );
    },
    [guestInquiries]
  );

  const markOutletVisited = useCallback((outletId: string) => {
    setVisitedOutletIds((prev) => (prev.includes(outletId) ? prev : [...prev, outletId]));
  }, []);

  const cartItemCount = useMemo(
    () => (cart ? cart.items.reduce((sum, i) => sum + i.quantity, 0) : 0),
    [cart]
  );

  const cartSubtotalSen = useMemo(() => {
    if (!cart) return 0;
    return cart.items.reduce((sum, item) => sum + computeCartItemLineTotalSen(item), 0);
  }, [cart]);

  const t = DICTIONARIES[locale];

  return (
    <AppContext.Provider
      value={{
        hydrated,
        locale,
        setLocale,
        t,
        townId,
        setTownId,
        cart,
        cartItemCount,
        cartSubtotalSen,
        addItemToCart,
        updateCartItemQuantity,
        removeCartItem,
        clearCart,
        guestInquiries,
        saveGuestInquiry,
        updateGuestInquiryStatus,
        clearGuestInquiries,
        getTokenForInquiry,
        visitedOutletIds,
        markOutletVisited,
        toastMessage,
        showToast,
      }}
    >
      {children}

      {/* Playful floating toast feedback */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className="rounded-full bg-[#003D2B] text-white px-4 py-2 text-xs font-bold shadow-lg flex items-center gap-2 animate-bounce">
            <span className="inline-block h-2 w-2 rounded-full bg-[#FFC400]" />
            {toastMessage}
          </div>
        </div>
      )}

      {/* Single-outlet confirmation modal */}
      {pendingSwitch && cart && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-[#003D2B]/10">
            <h3 className="text-lg font-extrabold text-[#003D2B]">
              {t.outlet.switchOutletTitle}
            </h3>
            <p className="mt-2 text-sm text-[#667085] leading-relaxed">
              {t.outlet.switchOutletBody(
                `${cart.merchant_name} (${cart.outlet_name})`,
                `${pendingSwitch.merchant.merchant_name} (${pendingSwitch.outlet.outlet_name})`
              )}
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setPendingSwitch(null)}
                className="flex-1 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-3 text-sm font-bold text-[#003D2B]"
              >
                {t.outlet.switchOutletCancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  commitAddItem(pendingSwitch);
                  setPendingSwitch(null);
                  showToast(t.common.added);
                }}
                className="flex-1 rounded-2xl px-4 py-3 text-sm font-bold btn-tactile-orange"
              >
                {t.outlet.switchOutletConfirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
