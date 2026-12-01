"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { BASELINE_MALAYSIA_TOWNS, MALAYSIA_STATES } from "@/data/malaysia-locations";
import { TownSelectorSheet } from "@/components/TownSelectorSheet";
import { DICTIONARIES, pickLocalized, type Dictionary } from "@/lib/i18n";
import { DEFAULT_MARKETPLACE_CATEGORIES } from "@/lib/marketplace-categories";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
import {
  clearBrowsingHistoryInState,
  clearPersonalizationStorage,
  createEmptyPersonalizationState,
  getAllUniqueVisitedOutletIds,
  loadPersonalizationState,
  recordViewedProductInState,
  recordVisitedOutletInState,
  savePersonalizationState,
  toggleFavouriteMerchantInState,
  toggleFavouriteProductInState,
  type PersonalizationStateV1,
} from "@/lib/personalization";
import {
  computeCartItemLineTotalSen,
  computeExtraChoiceSurchargeSen,
  normalizeTownId,
} from "@/lib/pricing";
import {
  RECENT_TOWNS_STORAGE_KEY,
  recordRecentTown,
  requiresCartClearOnTownSwitch,
} from "@/lib/town-switch";
import type {
  Category,
  Locale,
  LocalGuestInquirySummary,
  MalaysiaState,
  MarketplaceFreePlanOffer,
  Merchant,
  MerchantOutletCard,
  Outlet,
  Product,
  ProductWithOutlet,
  RequestCart,
  RequestCartItem,
  SelectedOptionSnapshot,
  Town,
} from "@/types/hitown";

const STORAGE_KEYS = {
  locale: "hitown_locale_v1",
  townId: "hitown_town_v1",
  recentTowns: RECENT_TOWNS_STORAGE_KEY,
  cart: "hitown_cart_v1",
  inquiries: "hitown_guest_inquiries_v1",
};

interface PendingSwitchRequest {
  merchant: Merchant;
  outlet: Outlet;
  product: Product;
  quantity: number;
  selectedOptions: SelectedOptionSnapshot[];
  itemNote?: string;
}

interface MarketplaceMetaPatch {
  states?: MalaysiaState[];
  towns?: Town[];
  categories?: Category[];
  freePlanOffer?: MarketplaceFreePlanOffer | null;
}

export interface LiveTownCatalogCache {
  townId: string;
  merchantCards: MerchantOutletCard[];
  products: ProductWithOutlet[];
  fetchedAtMs: number;
  expired: boolean;
}

interface AppContextValue {
  hydrated: boolean;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
  townId: string;
  setTownId: (townId: string) => void;
  requestTownChange: (townId: string) => void;
  recentTownIds: string[];
  states: MalaysiaState[];
  towns: Town[];
  categories: Category[];
  freePlanOffer: MarketplaceFreePlanOffer | null;
  syncMarketplaceMeta: (patch: MarketplaceMetaPatch) => void;
  liveTownCatalog: LiveTownCatalogCache | null;
  syncLiveTownCatalog: (patch: {
    townId: string;
    merchantCards: MerchantOutletCard[];
    products: ProductWithOutlet[];
    expired?: boolean;
  }) => void;
  townPickerOpen: boolean;
  openTownPicker: () => void;
  closeTownPicker: () => void;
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
  // Unified Guest Personalization & Local Explorer state (no duplicate stores)
  personalization: PersonalizationStateV1;
  visitedOutletIds: string[];
  markOutletVisited: (
    outletId: string,
    meta?: { merchantId?: string; townId?: string; categoryId?: string }
  ) => void;
  markProductViewed: (entry: {
    itemId: string;
    merchantId: string;
    outletId: string;
    townId: string;
    categoryId?: string;
  }) => void;
  isMerchantSaved: (merchantId: string, outletId: string) => boolean;
  isProductSaved: (itemId: string, outletId: string) => boolean;
  toggleFavouriteMerchant: (entry: {
    merchantId: string;
    outletId: string;
    townId: string;
    labelHint?: string;
  }) => boolean;
  toggleFavouriteProduct: (entry: {
    itemId: string;
    merchantId: string;
    outletId: string;
    townId: string;
    labelHint?: string;
  }) => boolean;
  clearBrowsingHistory: () => void;
  clearPersonalizationData: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  // Reactive UI deferral state (used by PwaProvider instead of fragile DOM queries)
  hasOpenModal: boolean;
  registerOpenModal: () => () => void;
  hasUnsavedFormInput: boolean;
  setHasUnsavedFormInput: (dirty: boolean) => void;
  isSubmittingInquiry: boolean;
  setIsSubmittingInquiry: (submitting: boolean) => void;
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
  const [recentTownIds, setRecentTownIds] = useState<string[]>(["batu_pahat"]);
  const [states, setStates] = useState<MalaysiaState[]>(MALAYSIA_STATES);
  const [towns, setTowns] = useState<Town[]>(BASELINE_MALAYSIA_TOWNS);
  const [categories, setCategories] = useState<Category[]>(DEFAULT_MARKETPLACE_CATEGORIES);
  const [freePlanOffer, setFreePlanOffer] = useState<MarketplaceFreePlanOffer | null>(null);
  const [townPickerOpen, setTownPickerOpen] = useState(false);

  const [cart, setCart] = useState<RequestCart | null>(null);
  const [guestInquiries, setGuestInquiries] = useState<LocalGuestInquirySummary[]>([]);
  const [personalization, setPersonalization] = useState<PersonalizationStateV1>(
    createEmptyPersonalizationState
  );
  const [liveTownCatalog, setLiveTownCatalog] = useState<LiveTownCatalogCache | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitchRequest | null>(null);
  const [pendingTownSwitch, setPendingTownSwitch] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Reactive PWA deferral state
  const [externalModalCount, setExternalModalCount] = useState(0);
  const [hasUnsavedFormInput, setHasUnsavedFormInput] = useState(false);
  const [isSubmittingInquiry, setIsSubmittingInquiry] = useState(false);

  // Hydrate persisted state safely on client
  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(STORAGE_KEYS.locale) as Locale | null;
      if (savedLocale === "en" || savedLocale === "bm" || savedLocale === "zh") {
        setLocaleState(savedLocale);
      }
      const savedTown = localStorage.getItem(STORAGE_KEYS.townId);
      const initialTown = savedTown ? normalizeTownId(savedTown) : "batu_pahat";
      if (savedTown) setTownIdState(initialTown);

      const savedRecents = localStorage.getItem(STORAGE_KEYS.recentTowns);
      if (savedRecents) {
        const parsed = JSON.parse(savedRecents);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRecentTownIds(
            recordRecentTown(
              parsed.filter((v): v is string => typeof v === "string"),
              initialTown
            )
          );
        } else {
          setRecentTownIds([initialTown]);
        }
      } else {
        setRecentTownIds([initialTown]);
      }

      const savedCart = localStorage.getItem(STORAGE_KEYS.cart);
      if (savedCart) setCart(JSON.parse(savedCart));

      const savedInquiries = localStorage.getItem(STORAGE_KEYS.inquiries);
      if (savedInquiries) setGuestInquiries(JSON.parse(savedInquiries));

      setPersonalization(
        loadPersonalizationState(localStorage, { defaultTownId: initialTown })
      );
    } catch {
      // Ignore corrupt localStorage entries
    }
    setHydrated(true);
  }, []);

  // Background refresh of dynamic nationwide marketplace config on mount (non-blocking)
  useEffect(() => {
    let active = true;
    fetch("/api/marketplace-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || typeof data !== "object") return;
        if (Array.isArray(data.states) && data.states.length > 0) {
          setStates(data.states);
        }
        if (Array.isArray(data.towns) && data.towns.length > 0) {
          setTowns(data.towns);
        }
        if (Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
        if ("free_plan_offer" in data) {
          setFreePlanOffer(data.free_plan_offer ?? null);
        }
      })
      .catch(() => {
        // Offline or transient error: keep baseline nationwide config cleanly
      });
    return () => {
      active = false;
    };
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
      localStorage.setItem(STORAGE_KEYS.recentTowns, JSON.stringify(recentTownIds));
    } catch {}
  }, [recentTownIds, hydrated]);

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
    savePersonalizationState(localStorage, personalization);
  }, [personalization, hydrated]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const applyTownChange = useCallback((next: string) => {
    const normalized = normalizeTownId(next);
    setTownIdState(normalized);
    setRecentTownIds((prev) => recordRecentTown(prev, normalized));
  }, []);

  const setTownId = useCallback(
    (next: string) => {
      applyTownChange(next);
    },
    [applyTownChange]
  );

  const requestTownChange = useCallback(
    (next: string) => {
      const normalized = normalizeTownId(next);
      if (normalized === normalizeTownId(townId)) {
        return;
      }
      if (requiresCartClearOnTownSwitch(cart, normalized)) {
        setPendingTownSwitch(normalized);
        return;
      }
      applyTownChange(normalized);
    },
    [applyTownChange, cart, townId]
  );

  const syncMarketplaceMeta = useCallback((patch: MarketplaceMetaPatch) => {
    if (patch.states && patch.states.length > 0) {
      setStates(patch.states);
    }
    if (patch.towns && patch.towns.length > 0) {
      setTowns(patch.towns);
    }
    if (patch.categories !== undefined) {
      setCategories(patch.categories);
    }
    if (patch.freePlanOffer !== undefined) {
      setFreePlanOffer(patch.freePlanOffer);
    }
  }, []);

  const syncLiveTownCatalog = useCallback(
    (patch: {
      townId: string;
      merchantCards: MerchantOutletCard[];
      products: ProductWithOutlet[];
      expired?: boolean;
    }) => {
      setLiveTownCatalog({
        townId: normalizeTownId(patch.townId),
        merchantCards: patch.merchantCards,
        products: patch.products,
        fetchedAtMs: Date.now(),
        expired: Boolean(patch.expired),
      });
    },
    []
  );

  const openTownPicker = useCallback(() => setTownPickerOpen(true), []);
  const closeTownPicker = useCallback(() => setTownPickerOpen(false), []);

  const registerOpenModal = useCallback(() => {
    setExternalModalCount((c) => c + 1);
    return () => {
      setExternalModalCount((c) => Math.max(0, c - 1));
    };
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

  const markOutletVisited = useCallback(
    (
      outletId: string,
      meta?: { merchantId?: string; townId?: string; categoryId?: string }
    ) => {
      let unlockedId: string | null = null;
      setPersonalization((prev) => {
        const res = recordVisitedOutletInState(prev, {
          merchant_id: meta?.merchantId || outletId,
          outlet_id: outletId,
          town_id: meta?.townId || townId,
          category_id: meta?.categoryId,
        });
        unlockedId = res.newlyUnlocked;
        return res.next;
      });
      if (unlockedId) {
        const dict = DICTIONARIES[locale].personalization;
        const milestone = dict.milestones[unlockedId as keyof typeof dict.milestones];
        if (milestone) showToast(dict.milestoneUnlockedToast(milestone.title));
      }
    },
    [locale, showToast, townId]
  );

  const markProductViewed = useCallback(
    (entry: {
      itemId: string;
      merchantId: string;
      outletId: string;
      townId: string;
      categoryId?: string;
    }) => {
      let unlockedId: string | null = null;
      setPersonalization((prev) => {
        const res = recordViewedProductInState(prev, {
          item_id: entry.itemId,
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          category_id: entry.categoryId,
        });
        unlockedId = res.newlyUnlocked;
        return res.next;
      });
      if (unlockedId) {
        const dict = DICTIONARIES[locale].personalization;
        const milestone = dict.milestones[unlockedId as keyof typeof dict.milestones];
        if (milestone) showToast(dict.milestoneUnlockedToast(milestone.title));
      }
    },
    [locale, showToast]
  );

  const isMerchantSaved = useCallback(
    (merchantId: string, outletId: string) =>
      personalization.favourite_merchants.some(
        (m) => m.merchant_id === merchantId && m.outlet_id === outletId
      ),
    [personalization.favourite_merchants]
  );

  const isProductSaved = useCallback(
    (itemId: string, outletId: string) =>
      personalization.favourite_products.some(
        (p) => p.item_id === itemId && p.outlet_id === outletId
      ),
    [personalization.favourite_products]
  );

  const toggleFavouriteMerchant = useCallback(
    (entry: {
      merchantId: string;
      outletId: string;
      townId: string;
      labelHint?: string;
    }): boolean => {
      let savedNow = false;
      let unlockedId: string | null = null;
      setPersonalization((prev) => {
        const res = toggleFavouriteMerchantInState(prev, {
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          label_hint: entry.labelHint,
        });
        savedNow = res.saved;
        unlockedId = res.newlyUnlocked;
        return res.next;
      });
      const dict = DICTIONARIES[locale].personalization;
      if (unlockedId) {
        const milestone = dict.milestones[unlockedId as keyof typeof dict.milestones];
        showToast(
          milestone ? dict.milestoneUnlockedToast(milestone.title) : dict.savedToFavourites
        );
      } else {
        showToast(savedNow ? dict.savedToFavourites : dict.removedFromFavourites);
      }
      return savedNow;
    },
    [locale, showToast]
  );

  const toggleFavouriteProduct = useCallback(
    (entry: {
      itemId: string;
      merchantId: string;
      outletId: string;
      townId: string;
      labelHint?: string;
    }): boolean => {
      let savedNow = false;
      let unlockedId: string | null = null;
      setPersonalization((prev) => {
        const res = toggleFavouriteProductInState(prev, {
          item_id: entry.itemId,
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          label_hint: entry.labelHint,
        });
        savedNow = res.saved;
        unlockedId = res.newlyUnlocked;
        return res.next;
      });
      const dict = DICTIONARIES[locale].personalization;
      if (unlockedId) {
        const milestone = dict.milestones[unlockedId as keyof typeof dict.milestones];
        showToast(
          milestone ? dict.milestoneUnlockedToast(milestone.title) : dict.savedToFavourites
        );
      } else {
        showToast(savedNow ? dict.savedToFavourites : dict.removedFromFavourites);
      }
      return savedNow;
    },
    [locale, showToast]
  );

  const clearBrowsingHistory = useCallback(() => {
    setPersonalization((prev) => clearBrowsingHistoryInState(prev));
  }, []);

  const clearPersonalizationData = useCallback(() => {
    setPersonalization(createEmptyPersonalizationState());
    if (typeof window !== "undefined") {
      clearPersonalizationStorage(window.localStorage);
    }
  }, []);

  const visitedOutletIds = useMemo(
    () => getAllUniqueVisitedOutletIds(personalization),
    [personalization]
  );

  const cartItemCount = useMemo(
    () => (cart ? cart.items.reduce((sum, i) => sum + i.quantity, 0) : 0),
    [cart]
  );

  const cartSubtotalSen = useMemo(() => {
    if (!cart) return 0;
    return cart.items.reduce((sum, item) => sum + computeCartItemLineTotalSen(item), 0);
  }, [cart]);

  const hasOpenModal =
    externalModalCount > 0 ||
    townPickerOpen ||
    Boolean(pendingSwitch) ||
    Boolean(pendingTownSwitch);

  const t = DICTIONARIES[locale];

  const currentCartTownName = cart
    ? pickLocalized(resolveKnownTown(cart.town_id, towns).name, locale)
    : "";
  const pendingNextTownName = pendingTownSwitch
    ? pickLocalized(resolveKnownTown(pendingTownSwitch, towns).name, locale)
    : "";

  return (
    <AppContext.Provider
      value={{
        hydrated,
        locale,
        setLocale,
        t,
        townId,
        setTownId,
        requestTownChange,
        recentTownIds,
        states,
        towns,
        categories,
        freePlanOffer,
        syncMarketplaceMeta,
        liveTownCatalog,
        syncLiveTownCatalog,
        townPickerOpen,
        openTownPicker,
        closeTownPicker,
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
        personalization,
        visitedOutletIds,
        markOutletVisited,
        markProductViewed,
        isMerchantSaved,
        isProductSaved,
        toggleFavouriteMerchant,
        toggleFavouriteProduct,
        clearBrowsingHistory,
        clearPersonalizationData,
        toastMessage,
        showToast,
        hasOpenModal,
        registerOpenModal,
        hasUnsavedFormInput,
        setHasUnsavedFormInput,
        isSubmittingInquiry,
        setIsSubmittingInquiry,
      }}
    >
      {children}

      {/* Playful floating toast feedback (prefers-reduced-motion compliant) */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className="rounded-full bg-[#003D2B] text-white px-4 py-2 text-xs font-bold shadow-lg flex items-center gap-2 motion-safe:animate-bounce">
            <span className="inline-block h-2 w-2 rounded-full bg-[#FFC400]" />
            {toastMessage}
          </div>
        </div>
      )}

      {/* Global Nationwide Malaysian Town Selector Sheet */}
      <TownSelectorSheet
        open={townPickerOpen}
        onClose={closeTownPicker}
        states={states}
        towns={towns}
        currentTownId={townId}
        recentTownIds={recentTownIds}
        locale={locale}
        t={t}
        onSelectTown={requestTownChange}
      />

      {/* Single-outlet confirmation modal */}
      {pendingSwitch && cart && (
        <div
          role="dialog"
          aria-modal="true"
          data-hitown-modal="open"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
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

      {/* Town-switch cart protection modal (active inquiries are preserved safely) */}
      {pendingTownSwitch && cart && (
        <div
          role="dialog"
          aria-modal="true"
          data-hitown-modal="open"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-[#003D2B]/10">
            <h3 className="text-lg font-extrabold text-[#003D2B]">
              {t.nationwide.switchTownCartTitle}
            </h3>
            <p className="mt-2 text-sm text-[#667085] leading-relaxed">
              {t.nationwide.switchTownCartBody(
                currentCartTownName,
                pendingNextTownName,
                cartItemCount
              )}
            </p>
            <p className="mt-2 rounded-xl bg-[#E8F3EC] px-3 py-2 text-[11px] font-bold text-[#003D2B]">
              {t.nationwide.switchTownInquiriesSafeNote}
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setPendingTownSwitch(null)}
                className="flex-1 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-3 text-xs font-extrabold text-[#003D2B]"
              >
                {t.nationwide.switchTownCartCancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCart();
                  applyTownChange(pendingTownSwitch);
                  setPendingTownSwitch(null);
                }}
                className="flex-1 rounded-2xl px-4 py-3 text-xs font-extrabold btn-tactile-orange"
              >
                {t.nationwide.switchTownCartConfirm}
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
