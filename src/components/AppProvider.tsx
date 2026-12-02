"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BASELINE_MALAYSIA_TOWNS, MALAYSIA_STATES } from "@/data/malaysia-locations";
import { TownSelectorSheet } from "@/components/TownSelectorSheet";
import { evaluateClientCatalogFreshness } from "@/lib/catalog-freshness";
import {
  buildGuestUpgradeSyncOperations,
  canAttemptAnonymousAuth,
  clearLocalConsumerProfile,
  clearPendingSyncQueue,
  compactSyncQueue,
  computeExplorerProgression,
  CONSUMER_OWNER_STORAGE_KEY,
  createDefaultConsumerProfile,
  enqueueSyncOperation,
  loadLocalConsumerProfile,
  loadPendingSyncQueue,
  mergePersonalizationStates,
  recordAnonymousAuthAttempt,
  sanitizeNotificationPreferences,
  saveLocalConsumerProfile,
  savePendingSyncQueue,
  type ConsumerAuthMode,
  type ConsumerCloudSnapshot,
  type ConsumerNotificationPreferences,
  type ConsumerProfileState,
  type ConsumerSyncBatchResponse,
  type ConsumerSyncStatus,
  type PendingSyncOperation,
  type PendingSyncOpType,
} from "@/lib/consumer-sync";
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
  type DiscoveryMilestoneId,
  type PersonalizationStateV1,
} from "@/lib/personalization";
import {
  computeCartItemLineTotalSen,
  computeExtraChoiceSurchargeSen,
  normalizeTownId,
} from "@/lib/pricing";

async function loadSupabaseBrowserClient() {
  const mod = await import("@/lib/supabase/client");
  return mod.getSupabaseBrowserClient();
}

function hasLikelySupabaseSessionCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.includes("sb-");
}
import { isTurnstileConfigured } from "@/lib/turnstile";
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

const SSR_CONFIG_ROUTES = new Set(["/", "/explore", "/deals", "/become-a-merchant"]);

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

export interface LiveTownCatalogFetchResult {
  ok: boolean;
  errorKind: "network" | "unavailable" | null;
  townId: string;
  merchantCards: MerchantOutletCard[];
  products: ProductWithOutlet[];
  towns?: Town[];
  categories?: Category[];
  fetchedAtMs: number;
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
    fetchedAtMs?: number;
    expired?: boolean;
  }) => void;
  expireLiveTownCatalog: (townId: string) => void;
  fetchLiveTownCatalog: (
    townId: string,
    options?: { forceRefresh?: boolean }
  ) => Promise<LiveTownCatalogFetchResult>;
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
  // HT-M10 Customer Identity, Backend Sync & Gamification
  authMode: ConsumerAuthMode;
  authReady: boolean;
  authUser: { id: string; email: string | null; isAnonymous: boolean } | null;
  consumerProfile: ConsumerProfileState;
  syncStatus: ConsumerSyncStatus;
  pendingSyncCount: number;
  isPasswordRecovery: boolean;
  updateConsumerProfile: (patch: {
    displayName?: string | null;
    notificationPreferences?: Partial<ConsumerNotificationPreferences>;
  }) => void;
  syncNow: () => Promise<boolean>;
  enableGuestCloudSync: (captchaToken?: string) => Promise<{
    ok: boolean;
    outcome:
      | "synced"
      | "pending_offline"
      | "disabled"
      | "rate_limited"
      | "captcha_required"
      | "error";
    error?: string;
  }>;
  signUpWithEmail: (params: {
    email: string;
    password: string;
    displayName?: string;
    captchaToken?: string;
  }) => Promise<{ ok: boolean; needsEmailConfirm?: boolean; upgraded?: boolean; error?: string }>;
  signInWithEmail: (params: {
    email: string;
    password: string;
    captchaToken?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  sendMagicLink: (email: string, captchaToken?: string) => Promise<{ ok: boolean; error?: string }>;
  sendPasswordReset: (
    email: string,
    captchaToken?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateAccountPassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  signOutAccount: () => Promise<void>;
  deleteAccountAndData: () => Promise<{ ok: boolean; error?: string }>;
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
  const pathname = usePathname();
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

  // HT-M10 Customer Identity, Cloud Sync & Offline Queue state
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<{
    id: string;
    email: string | null;
    isAnonymous: boolean;
  } | null>(null);
  const [consumerProfile, setConsumerProfile] = useState<ConsumerProfileState>(() =>
    createDefaultConsumerProfile("batu_pahat", "en")
  );
  const [pendingSyncOps, setPendingSyncOps] = useState<PendingSyncOperation[]>([]);
  const [syncStatus, setSyncStatus] = useState<ConsumerSyncStatus>("local_only");
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  // Refs for deterministic React 18/19 state transitions, deduplication, and zero redundant SSR fetches
  const hasSyncedMarketplaceMetaRef = useRef(false);
  const liveTownCatalogRef = useRef<LiveTownCatalogCache | null>(null);
  const inFlightCatalogRef = useRef<Map<string, Promise<LiveTownCatalogFetchResult>>>(new Map());
  const personalizationRef = useRef<PersonalizationStateV1>(personalization);
  const seenMilestonesRef = useRef<Set<DiscoveryMilestoneId> | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const cartRef = useRef<RequestCart | null>(cart);
  const localeRef = useRef<Locale>(locale);
  const townIdRef = useRef<string>(townId);
  const recentTownIdsRef = useRef<string[]>(recentTownIds);
  const consumerProfileRef = useRef<ConsumerProfileState>(consumerProfile);
  const pendingSyncOpsRef = useRef<PendingSyncOperation[]>(pendingSyncOps);
  const accessTokenRef = useRef<string | null>(null);
  const authUserRef = useRef<{ id: string; email: string | null; isAnonymous: boolean } | null>(null);
  const schemaReadyRef = useRef<boolean>(true);
  const flushingSyncRef = useRef<boolean>(false);
  const flushTimerRef = useRef<number | null>(null);
  const anonInitInFlightRef = useRef<Promise<string | null> | null>(null);
  const syncedUserIdRef = useRef<string | null>(null);
  const sessionEpochRef = useRef<number>(0);
  const queueOwnerRef = useRef<string>("guest");

  const bumpSessionEpoch = useCallback(() => {
    sessionEpochRef.current += 1;
    if (flushTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    return sessionEpochRef.current;
  }, []);

  liveTownCatalogRef.current = liveTownCatalog;
  personalizationRef.current = personalization;
  cartRef.current = cart;
  localeRef.current = locale;
  townIdRef.current = townId;
  recentTownIdsRef.current = recentTownIds;
  consumerProfileRef.current = consumerProfile;
  pendingSyncOpsRef.current = pendingSyncOps;
  authUserRef.current = authUser;

  // Hydrate persisted state safely on client
  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(STORAGE_KEYS.locale) as Locale | null;
      const initialLocale: Locale =
        savedLocale === "en" || savedLocale === "bm" || savedLocale === "zh" ? savedLocale : "en";
      if (savedLocale === "en" || savedLocale === "bm" || savedLocale === "zh") {
        setLocaleState(savedLocale);
        localeRef.current = savedLocale;
      }
      const savedTown = localStorage.getItem(STORAGE_KEYS.townId);
      const initialTown = savedTown ? normalizeTownId(savedTown) : "batu_pahat";
      if (savedTown) {
        setTownIdState(initialTown);
        townIdRef.current = initialTown;
      }

      const savedRecents = localStorage.getItem(STORAGE_KEYS.recentTowns);
      if (savedRecents) {
        const parsed = JSON.parse(savedRecents);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const nextRecents = recordRecentTown(
            parsed.filter((v): v is string => typeof v === "string"),
            initialTown
          );
          setRecentTownIds(nextRecents);
          recentTownIdsRef.current = nextRecents;
        } else {
          setRecentTownIds([initialTown]);
          recentTownIdsRef.current = [initialTown];
        }
      } else {
        setRecentTownIds([initialTown]);
        recentTownIdsRef.current = [initialTown];
      }

      const savedCart = localStorage.getItem(STORAGE_KEYS.cart);
      if (savedCart) {
        const parsedCart = JSON.parse(savedCart);
        setCart(parsedCart);
        cartRef.current = parsedCart;
      }

      const savedInquiries = localStorage.getItem(STORAGE_KEYS.inquiries);
      if (savedInquiries) setGuestInquiries(JSON.parse(savedInquiries));

      const loadedPersonalization = loadPersonalizationState(localStorage, {
        defaultTownId: initialTown,
      });
      personalizationRef.current = loadedPersonalization;
      seenMilestonesRef.current = new Set(loadedPersonalization.unlocked_milestones);
      setPersonalization(loadedPersonalization);

      const loadedProfile = loadLocalConsumerProfile(localStorage, initialTown, initialLocale);
      const prog = computeExplorerProgression(loadedPersonalization);
      const hydratedProfile: ConsumerProfileState = {
        ...loadedProfile,
        preferred_town_id: initialTown,
        preferred_locale: initialLocale,
        explorer_xp: prog.xp,
        explorer_level: prog.level,
      };
      consumerProfileRef.current = hydratedProfile;
      setConsumerProfile(hydratedProfile);

      const storedOwner = localStorage.getItem(CONSUMER_OWNER_STORAGE_KEY) || "guest";
      queueOwnerRef.current = storedOwner;
      const loadedQueue = loadPendingSyncQueue(localStorage, storedOwner);
      pendingSyncOpsRef.current = loadedQueue;
      setPendingSyncOps(loadedQueue);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (loadedQueue.length > 0) {
        setSyncStatus("pending");
      }
    } catch {
      seenMilestonesRef.current = new Set();
    }
    setHydrated(true);
  }, []);

  // Fallback refresh of dynamic nationwide marketplace config ONLY on non-SSR routes
  // (SSR routes `/`, `/explore`, `/deals`, `/become-a-merchant` already pass server-fetched
  // config via `syncMarketplaceMeta`, avoiding a redundant ~2s client fetch during streaming hydration.)
  useEffect(() => {
    if (hasSyncedMarketplaceMetaRef.current || SSR_CONFIG_ROUTES.has(pathname)) {
      return;
    }
    let active = true;
    fetch("/api/marketplace-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || typeof data !== "object") return;
        hasSyncedMarketplaceMetaRef.current = true;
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
  }, [pathname]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.locale, locale);
      document.documentElement.lang = locale === "zh" ? "zh-Hans" : locale === "bm" ? "ms-MY" : "en";
    } catch { }
  }, [locale, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.townId, townId);
    } catch { }
  }, [townId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.recentTowns, JSON.stringify(recentTownIds));
    } catch { }
  }, [recentTownIds, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (cart && cart.items.length > 0) {
        localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
      } else {
        localStorage.removeItem(STORAGE_KEYS.cart);
      }
    } catch { }
  }, [cart, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.inquiries, JSON.stringify(guestInquiries));
    } catch { }
  }, [guestInquiries, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    savePersonalizationState(localStorage, personalization);
    // Only derive local preview XP/level for purely local guests; signed-in accounts strictly
    // display server-authoritative progression returned by `/api/consumer/sync`.
    if (!authUserRef.current) {
      const prog = computeExplorerProgression(personalization);
      setConsumerProfile((prev) => {
        if (prev.explorer_xp === prog.xp && prev.explorer_level === prog.level) return prev;
        const next = { ...prev, explorer_xp: prog.xp, explorer_level: prog.level };
        consumerProfileRef.current = next;
        return next;
      });
    }
  }, [personalization, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveLocalConsumerProfile(localStorage, consumerProfile);
  }, [consumerProfile, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    savePendingSyncQueue(localStorage, pendingSyncOps, queueOwnerRef.current);
  }, [pendingSyncOps, hydrated]);

  const applyCloudSnapshot = useCallback(
    (snapshot: ConsumerCloudSnapshot, options?: { mergeWithLocal?: boolean }) => {
      const nextPersonalization = options?.mergeWithLocal
        ? mergePersonalizationStates(personalizationRef.current, snapshot.personalization)
        : snapshot.personalization;

      personalizationRef.current = nextPersonalization;
      seenMilestonesRef.current = new Set([
        ...(seenMilestonesRef.current ? Array.from(seenMilestonesRef.current) : []),
        ...nextPersonalization.unlocked_milestones,
      ]);
      setPersonalization(nextPersonalization);

      // Strictly preserve server-authoritative progression & cart_revision from cloud snapshot
      const nextProfile: ConsumerProfileState = {
        ...snapshot.profile,
        email: snapshot.email ?? snapshot.profile.email,
        is_anonymous: snapshot.is_anonymous,
        explorer_xp: snapshot.profile.explorer_xp,
        explorer_level: snapshot.profile.explorer_level,
        cart_revision: snapshot.profile.cart_revision,
        last_synced_at: snapshot.synced_at,
      };
      consumerProfileRef.current = nextProfile;
      setConsumerProfile(nextProfile);

      if (!options?.mergeWithLocal) {
        const nextTown = normalizeTownId(nextProfile.preferred_town_id || "batu_pahat");
        townIdRef.current = nextTown;
        setTownIdState(nextTown);
        if (nextProfile.recent_town_ids.length > 0) {
          recentTownIdsRef.current = nextProfile.recent_town_ids;
          setRecentTownIds(nextProfile.recent_town_ids);
        }
        localeRef.current = nextProfile.preferred_locale;
        setLocaleState(nextProfile.preferred_locale);
        cartRef.current = snapshot.cart;
        setCart(snapshot.cart);
      } else if (!cartRef.current && snapshot.cart) {
        cartRef.current = snapshot.cart;
        setCart(snapshot.cart);
      }

      queueOwnerRef.current = snapshot.user_id;
      try {
        localStorage.setItem(CONSUMER_OWNER_STORAGE_KEY, snapshot.user_id);
      } catch { }
    },
    []
  );

  const flushSyncQueue = useCallback(
    async (options?: {
      tokenOverride?: string;
      expectedUserId?: string;
      expectedEpoch?: number;
      forceEvenIfEmpty?: boolean;
    }): Promise<boolean> => {
      const epoch = options?.expectedEpoch ?? sessionEpochRef.current;
      const expectedUserId = options?.expectedUserId ?? authUserRef.current?.id ?? null;
      const token = options?.tokenOverride ?? accessTokenRef.current;
      if (!token) {
        setSyncStatus(
          typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
        );
        return false;
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return false;
      }

      if (!schemaReadyRef.current) {
        setSyncStatus("local_only");
        return false;
      }

      const opsToFlush = [...pendingSyncOpsRef.current];
      if (!options?.forceEvenIfEmpty && opsToFlush.length === 0) {
        setSyncStatus("synced");
        return true;
      }

      if (flushingSyncRef.current) {
        return false;
      }

      flushingSyncRef.current = true;
      setSyncStatus("syncing");
      try {
        const res = await fetch("/api/consumer/sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            operations: opsToFlush,
          }),
        });

        // Stale session guard: discard response completely if user signed out or switched accounts mid-flight
        if (
          sessionEpochRef.current !== epoch ||
          (expectedUserId && authUserRef.current?.id !== expectedUserId)
        ) {
          return false;
        }

        if (res.status === 409) {
          const conflictBody = (await res.json().catch(() => ({}))) as {
            code?: string;
            current_cart_revision?: number;
          };
          if (conflictBody.code === "CART_REVISION_CONFLICT") {
            // Reconcile cart from authoritative cloud state and drop only the stale cart op
            const withoutStaleCart = pendingSyncOpsRef.current.filter(
              (op) => op.op_type !== "cart_upsert" && op.op_type !== "cart_clear"
            );
            pendingSyncOpsRef.current = withoutStaleCart;
            setPendingSyncOps(withoutStaleCart);
            const refreshRes = await fetch("/api/consumer/sync", {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (
              refreshRes.ok &&
              sessionEpochRef.current === epoch &&
              (!expectedUserId || authUserRef.current?.id === expectedUserId)
            ) {
              const latest = (await refreshRes.json()) as ConsumerCloudSnapshot;
              if (latest && latest.schema_ready !== false) {
                applyCloudSnapshot(latest, { mergeWithLocal: false });
              }
            }
            setSyncStatus(withoutStaleCart.length > 0 ? "pending" : "synced");
            return false;
          }
          if (conflictBody.code === "CONSUMER_ACCOUNT_MERGED") {
            // Stale merged anonymous session: clear local auth state so it cannot replay
            bumpSessionEpoch();
            const supabase = await loadSupabaseBrowserClient().catch(() => null);
            await supabase?.auth.signOut().catch(() => {});
            accessTokenRef.current = null;
            authUserRef.current = null;
            syncedUserIdRef.current = null;
            setAuthUser(null);
            setSyncStatus("local_only");
            return false;
          }
          if (conflictBody.code === "OPERATION_ID_CONFLICT") {
            // Re-mint fresh operation IDs for any still-pending ops on the next retry
            setSyncStatus("error");
            return false;
          }
        }

        if (!res.ok) {
          setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
          return false;
        }

        const data = (await res.json()) as ConsumerSyncBatchResponse | { schema_ready: false };
        if (
          sessionEpochRef.current !== epoch ||
          (expectedUserId && authUserRef.current?.id !== expectedUserId)
        ) {
          return false;
        }

        if (!data || data.schema_ready === false) {
          schemaReadyRef.current = false;
          setSyncStatus("local_only");
          return false;
        }

        // Remove ONLY operations explicitly confirmed by the server (`applied`, `duplicate`, or `stale`)
        const confirmedIds = new Set<string>([
          ...(Array.isArray(data.applied_op_ids) ? data.applied_op_ids : []),
          ...(Array.isArray(data.duplicate_op_ids) ? data.duplicate_op_ids : []),
          ...(Array.isArray(data.stale_op_ids) ? data.stale_op_ids : []),
        ]);
        const remaining = pendingSyncOpsRef.current.filter(
          (op) => !confirmedIds.has(op.operation_id)
        );
        pendingSyncOpsRef.current = remaining;
        setPendingSyncOps(remaining);

        // Apply server-authoritative progression, milestones, and cart revision
        const mergedPersonalization: PersonalizationStateV1 = {
          ...personalizationRef.current,
          explorer_by_town: data.personalization.explorer_by_town,
          unlocked_milestones: data.personalization.unlocked_milestones,
        };
        personalizationRef.current = mergedPersonalization;
        setPersonalization(mergedPersonalization);

        const nextProfile: ConsumerProfileState = {
          ...consumerProfileRef.current,
          email: data.email ?? consumerProfileRef.current.email,
          is_anonymous: data.is_anonymous,
          explorer_xp: data.profile.explorer_xp,
          explorer_level: data.profile.explorer_level,
          cart_revision: data.profile.cart_revision,
          last_synced_at: data.synced_at,
        };
        consumerProfileRef.current = nextProfile;
        setConsumerProfile(nextProfile);

        setSyncStatus(remaining.length > 0 ? "pending" : "synced");
        return true;
      } catch {
        if (sessionEpochRef.current === epoch) {
          setSyncStatus(
            typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error"
          );
        }
        return false;
      } finally {
        flushingSyncRef.current = false;
      }
    },
    [applyCloudSnapshot, bumpSessionEpoch]
  );

  const lastAnonAuthErrorRef = useRef<{
    reason: "disabled" | "rate_limited" | "captcha_required" | "offline" | "error";
    message?: string;
  } | null>(null);

  // Lazy anonymous Supabase Auth sign-in (ONLY when a real human triggers a syncable action
  // or explicitly enables Guest Cloud Sync; NEVER on passive page loads, bots/crawlers, when
  // Turnstile requires a fresh human token that hasn't been provided yet, or when disabled).
  const ensureLazyAnonymousSession = useCallback(
    async (
      captchaToken?: string,
      options?: { explicitUserAction?: boolean }
    ): Promise<string | null> => {
      lastAnonAuthErrorRef.current = null;
      if (accessTokenRef.current) return accessTokenRef.current;
      if (typeof window === "undefined" || (typeof navigator !== "undefined" && !navigator.onLine)) {
        lastAnonAuthErrorRef.current = { reason: "offline" };
        return null;
      }
      if (!schemaReadyRef.current) {
        lastAnonAuthErrorRef.current = { reason: "disabled" };
        return null;
      }

      // When Cloudflare Turnstile is configured, NEVER fire an anonymous sign-in without a
      // fresh single-use captchaToken (prevents burning Supabase Auth CAPTCHA/rate-limit quotas).
      if (isTurnstileConfigured() && !captchaToken) {
        lastAnonAuthErrorRef.current = { reason: "captcha_required" };
        return null;
      }

      const guard = canAttemptAnonymousAuth(window.localStorage, {
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      });
      if (!guard.allowed) {
        // Explicit user tap on "Enable Cloud Sync" may retry if provider_disabled backoff was cached earlier,
        // while still strictly honoring bot & rate-limit guards.
        if (!(options?.explicitUserAction && guard.reason === "provider_disabled")) {
          lastAnonAuthErrorRef.current = {
            reason: guard.reason === "rate_limited" ? "rate_limited" : "disabled",
          };
          return null;
        }
      }

      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        lastAnonAuthErrorRef.current = { reason: "error" };
        return null;
      }

      if (anonInitInFlightRef.current) {
        return anonInitInFlightRef.current;
      }

      const epoch = sessionEpochRef.current;
      const promise = (async () => {
        try {
          const { data, error } = await supabase.auth.signInAnonymously(
            captchaToken ? { options: { captchaToken } } : undefined
          );
          if (sessionEpochRef.current !== epoch) {
            return null;
          }
          if (error || !data.session?.access_token || !data.user) {
            const msg = (error?.message || "").toLowerCase();
            const code = (error as { code?: string } | null)?.code || "";
            const disabled =
              code === "anonymous_provider_disabled" ||
              msg.includes("anonymous sign-ins are disabled");
            const captchaErr = msg.includes("captcha") || code.includes("captcha");
            const rateErr =
              code === "over_request_rate_limit" ||
              msg.includes("rate limit") ||
              (error as { status?: number } | null)?.status === 429;
            recordAnonymousAuthAttempt(window.localStorage, { providerDisabled: disabled });
            lastAnonAuthErrorRef.current = {
              reason: disabled
                ? "disabled"
                : captchaErr
                ? "captcha_required"
                : rateErr
                ? "rate_limited"
                : "error",
              message: error?.message,
            };
            return null;
          }
          recordAnonymousAuthAttempt(window.localStorage);
          accessTokenRef.current = data.session.access_token;
          const nextUser = {
            id: data.user.id,
            email: data.user.email ?? null,
            isAnonymous: Boolean(data.user.is_anonymous),
          };
          authUserRef.current = nextUser;
          setAuthUser(nextUser);
          syncedUserIdRef.current = nextUser.id;
          // Convert eligible local guest data (excluding legacy localStorage history) + pending guest queue
          // into this new anonymous user's isolated operation queue.
          const guestUpgradeOps = buildGuestUpgradeSyncOperations({
            personalization: personalizationRef.current,
            profile: consumerProfileRef.current,
            cart: cartRef.current,
          });
          const mergedOps = compactSyncQueue([
            ...guestUpgradeOps,
            ...pendingSyncOpsRef.current,
          ]);
          clearPendingSyncQueue(window.localStorage, "guest");
          queueOwnerRef.current = nextUser.id;
          pendingSyncOpsRef.current = mergedOps;
          setPendingSyncOps(mergedOps);
          savePendingSyncQueue(window.localStorage, mergedOps, nextUser.id);
          try {
            window.localStorage.setItem(CONSUMER_OWNER_STORAGE_KEY, nextUser.id);
          } catch {}
          return data.session.access_token;
        } catch {
          recordAnonymousAuthAttempt(window.localStorage);
          lastAnonAuthErrorRef.current = { reason: "error" };
          return null;
        } finally {
          anonInitInFlightRef.current = null;
        }
      })();

      anonInitInFlightRef.current = promise;
      return promise;
    },
    []
  );

  const scheduleSyncFlush = useCallback(
    (triggerLazyAnon = true) => {
      if (typeof window === "undefined") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return;
      }
      if (!schemaReadyRef.current) {
        setSyncStatus("local_only");
        return;
      }
      const epoch = sessionEpochRef.current;
      const scheduledUserId = authUserRef.current?.id ?? null;
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
      }
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        if (sessionEpochRef.current !== epoch) return;
        void (async () => {
          let token = accessTokenRef.current;
          let targetUserId = scheduledUserId;
          if (!token && triggerLazyAnon) {
            token = await ensureLazyAnonymousSession();
            targetUserId = authUserRef.current?.id ?? null;
          }
          if (sessionEpochRef.current !== epoch) return;
          if (token) {
            await flushSyncQueue({
              tokenOverride: token,
              expectedUserId: targetUserId ?? undefined,
              expectedEpoch: epoch,
            });
          } else {
            setSyncStatus("local_only");
          }
        })();
      }, 900);
    },
    [ensureLazyAnonymousSession, flushSyncQueue]
  );

  const queueSyncOp = useCallback(
    (opType: PendingSyncOpType, payload?: Record<string, unknown>, triggerLazyAnon = true) => {
      const next = enqueueSyncOperation(pendingSyncOpsRef.current, {
        op_type: opType,
        payload,
      });
      pendingSyncOpsRef.current = next;
      setPendingSyncOps(next);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (accessTokenRef.current) {
        setSyncStatus("pending");
      }
      scheduleSyncFlush(triggerLazyAnon);
    },
    [scheduleSyncFlush]
  );

  // Pull & reconcile cloud snapshot for an authenticated/anonymous session
  const hydrateCloudSession = useCallback(
    async (
      user: { id: string; email: string | null; isAnonymous: boolean },
      accessToken: string,
      options?: { forceMergeLocal?: boolean }
    ) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return;
      }
      const epoch = sessionEpochRef.current;
      setSyncStatus("syncing");
      try {
        let prevOwner: string | null = null;
        try {
          prevOwner = localStorage.getItem(CONSUMER_OWNER_STORAGE_KEY);
        } catch { }

        // Strict per-identity queue isolation:
        // - Load THIS user's own previously unsynchronized offline queue (if any).
        // - Only import guest-local items when the previous active cache belonged to `"guest"`
        //   (or `forceMergeLocal` on guest-to-account upgrade) — NEVER import Account A's
        //   pending operations into Account B!
        const ownSavedQueue = loadPendingSyncQueue(window.localStorage, user.id);
        const isPureGuestUpgrade =
          (!prevOwner || prevOwner === "guest" || Boolean(options?.forceMergeLocal)) &&
          prevOwner !== user.id;

        const guestQueue = isPureGuestUpgrade
          ? loadPendingSyncQueue(window.localStorage, "guest")
          : [];
        const guestUpgradeOps = isPureGuestUpgrade
          ? buildGuestUpgradeSyncOperations({
              personalization: personalizationRef.current,
              profile: consumerProfileRef.current,
              cart: cartRef.current,
            })
          : [];

        const combinedOps = compactSyncQueue([
          ...ownSavedQueue,
          ...guestUpgradeOps,
          ...guestQueue,
        ]);

        // Switch active queue owner to `user.id` BEFORE saving so User A's separate key is untouched
        queueOwnerRef.current = user.id;
        pendingSyncOpsRef.current = combinedOps;
        setPendingSyncOps(combinedOps);
        savePendingSyncQueue(window.localStorage, combinedOps, user.id);

        const res = await fetch("/api/consumer/sync", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (sessionEpochRef.current !== epoch || authUserRef.current?.id !== user.id) {
          return;
        }
        if (res.status === 409) {
          const body = (await res.json().catch(() => ({}))) as { code?: string };
          if (body.code === "CONSUMER_ACCOUNT_MERGED") {
            bumpSessionEpoch();
            const supabase = await loadSupabaseBrowserClient().catch(() => null);
            await supabase?.auth.signOut().catch(() => {});
            accessTokenRef.current = null;
            authUserRef.current = null;
            syncedUserIdRef.current = null;
            setAuthUser(null);
            setSyncStatus("local_only");
            return;
          }
        }
        if (!res.ok) {
          setSyncStatus("error");
          return;
        }
        const data = (await res.json()) as ConsumerCloudSnapshot | { schema_ready: false };
        if (sessionEpochRef.current !== epoch || authUserRef.current?.id !== user.id) {
          return;
        }
        if (!data || data.schema_ready === false) {
          schemaReadyRef.current = false;
          setSyncStatus("local_only");
          return;
        }

        schemaReadyRef.current = true;
        applyCloudSnapshot(data, { mergeWithLocal: combinedOps.length > 0 });

        if (combinedOps.length > 0) {
          const ok = await flushSyncQueue({
            tokenOverride: accessToken,
            expectedUserId: user.id,
            expectedEpoch: epoch,
          });
          if (ok && isPureGuestUpgrade) {
            clearPendingSyncQueue(window.localStorage, "guest");
          }
          // Reload final authoritative cloud snapshot after flushing guest upgrade ops
          if (ok && sessionEpochRef.current === epoch && authUserRef.current?.id === user.id) {
            const postRes = await fetch("/api/consumer/sync", {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (
              postRes.ok &&
              sessionEpochRef.current === epoch &&
              authUserRef.current?.id === user.id
            ) {
              const postData = (await postRes.json()) as ConsumerCloudSnapshot;
              if (postData && postData.schema_ready !== false) {
                applyCloudSnapshot(postData, { mergeWithLocal: false });
              }
            }
          }
        } else {
          setSyncStatus("synced");
        }
      } catch {
        if (sessionEpochRef.current === epoch) {
          setSyncStatus(
            typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error"
          );
        }
      }
    },
    [applyCloudSnapshot, bumpSessionEpoch, flushSyncQueue]
  );

  // Restore existing Supabase Auth session (dynamically loads Supabase client ONLY when an auth
  // cookie, callback code, or /me route is active — keeping guest initial JS bundle lean!)
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hasCallbackParams = Boolean(params.get("code") || params.get("auth") === "recovery");
    const shouldBootstrapAuth =
      hasCallbackParams || hasLikelySupabaseSessionCookie() || pathname === "/me";

    if (!shouldBootstrapAuth) {
      setAuthReady(true);
      return;
    }

    let active = true;
    let unsubscribe: (() => void) | null = null;

    const initSession = async () => {
      try {
        const supabase = await loadSupabaseBrowserClient();
        if (!active || !supabase) {
          if (active) setAuthReady(true);
          return;
        }

        const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
          if (!active) return;
          if (event === "PASSWORD_RECOVERY") {
            setIsPasswordRecovery(true);
          }
          if (session?.user && session.access_token) {
            const nextUser = {
              id: session.user.id,
              email: session.user.email ?? null,
              isAnonymous: Boolean(session.user.is_anonymous),
            };
            const userChanged = authUserRef.current?.id !== nextUser.id;
            if (userChanged) {
              bumpSessionEpoch();
            }
            accessTokenRef.current = session.access_token;
            authUserRef.current = nextUser;
            setAuthUser(nextUser);
            if (event === "SIGNED_IN" && syncedUserIdRef.current !== nextUser.id) {
              syncedUserIdRef.current = nextUser.id;
              void hydrateCloudSession(nextUser, session.access_token);
            }
          } else if (event === "SIGNED_OUT") {
            bumpSessionEpoch();
            accessTokenRef.current = null;
            authUserRef.current = null;
            syncedUserIdRef.current = null;
            setAuthUser(null);
            setSyncStatus(
              typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
            );
          }
        });
        unsubscribe = () => sub.subscription.unsubscribe();

        const code = params.get("code");
        const authParam = params.get("auth");
        if (authParam === "recovery") {
          setIsPasswordRecovery(true);
        }
        if (code) {
          await supabase.auth.exchangeCodeForSession(code).catch(() => { });
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("code");
          window.history.replaceState({}, "", cleanUrl.toString());
        }

        const { data } = await supabase.auth.getSession();
        if (!active) return;
        const session = data.session;
        if (session?.user && session.access_token) {
          accessTokenRef.current = session.access_token;
          const nextUser = {
            id: session.user.id,
            email: session.user.email ?? null,
            isAnonymous: Boolean(session.user.is_anonymous),
          };
          authUserRef.current = nextUser;
          setAuthUser(nextUser);
          if (syncedUserIdRef.current !== nextUser.id) {
            syncedUserIdRef.current = nextUser.id;
            void hydrateCloudSession(nextUser, session.access_token);
          }
        }
      } catch {
        // Stay cleanly in local guest mode
      } finally {
        if (active) setAuthReady(true);
      }
    };

    void initSession();

    const onOnline = () => {
      if (accessTokenRef.current && pendingSyncOpsRef.current.length > 0) {
        void flushSyncQueue({ tokenOverride: accessTokenRef.current });
      } else if (accessTokenRef.current && schemaReadyRef.current) {
        setSyncStatus("synced");
      } else {
        setSyncStatus("local_only");
      }
    };

    const onOffline = () => {
      setSyncStatus("offline");
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [hydrated, pathname, bumpSessionEpoch, hydrateCloudSession, flushSyncQueue]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  // Announce newly unlocked discovery milestones deterministically (React 18/19 safe, never on hydration)
  useEffect(() => {
    if (!hydrated) return;
    if (seenMilestonesRef.current === null) {
      seenMilestonesRef.current = new Set(personalization.unlocked_milestones);
      return;
    }
    const newlyUnlocked: DiscoveryMilestoneId[] = [];
    for (const id of personalization.unlocked_milestones) {
      if (!seenMilestonesRef.current.has(id)) {
        seenMilestonesRef.current.add(id);
        newlyUnlocked.push(id);
      }
    }
    if (newlyUnlocked.length > 0) {
      const dict = DICTIONARIES[locale].personalization;
      const milestone = dict.milestones[newlyUnlocked[0]];
      if (milestone) {
        showToast(dict.milestoneUnlockedToast(milestone.title));
      }
    }
  }, [hydrated, personalization.unlocked_milestones, locale, showToast]);

  const setLocale = useCallback(
    (next: Locale) => {
      localeRef.current = next;
      setLocaleState(next);
      setConsumerProfile((prev) => {
        const updated = { ...prev, preferred_locale: next };
        consumerProfileRef.current = updated;
        return updated;
      });
      queueSyncOp("profile_update", { preferred_locale: next }, false);
    },
    [queueSyncOp]
  );

  const applyTownChange = useCallback(
    (next: string) => {
      const normalized = normalizeTownId(next);
      townIdRef.current = normalized;
      setTownIdState(normalized);
      const nextRecents = recordRecentTown(recentTownIdsRef.current, normalized);
      recentTownIdsRef.current = nextRecents;
      setRecentTownIds(nextRecents);
      setConsumerProfile((prev) => {
        const updated = {
          ...prev,
          preferred_town_id: normalized,
          recent_town_ids: nextRecents,
        };
        consumerProfileRef.current = updated;
        return updated;
      });
      queueSyncOp(
        "profile_update",
        { preferred_town_id: normalized, recent_town_ids: nextRecents },
        false
      );
    },
    [queueSyncOp]
  );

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
    if (
      (patch.states && patch.states.length > 0) ||
      (patch.towns && patch.towns.length > 0) ||
      patch.categories !== undefined
    ) {
      hasSyncedMarketplaceMetaRef.current = true;
    }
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
      fetchedAtMs?: number;
      expired?: boolean;
    }) => {
      const nextCache: LiveTownCatalogCache = {
        townId: normalizeTownId(patch.townId),
        merchantCards: patch.merchantCards,
        products: patch.products,
        fetchedAtMs: patch.fetchedAtMs ?? Date.now(),
        expired: Boolean(patch.expired),
      };
      liveTownCatalogRef.current = nextCache;
      setLiveTownCatalog(nextCache);
    },
    []
  );

  const expireLiveTownCatalog = useCallback((targetTownId: string) => {
    const normalized = normalizeTownId(targetTownId);
    setLiveTownCatalog((prev) => {
      if (!prev || prev.townId !== normalized) return prev;
      if (prev.expired && prev.merchantCards.length === 0 && prev.products.length === 0) {
        return prev;
      }
      const expiredCache: LiveTownCatalogCache = {
        townId: normalized,
        merchantCards: [],
        products: [],
        fetchedAtMs: prev.fetchedAtMs,
        expired: true,
      };
      liveTownCatalogRef.current = expiredCache;
      return expiredCache;
    });
  }, []);

  const fetchLiveTownCatalog = useCallback(
    async (
      targetTownId: string,
      options?: { forceRefresh?: boolean }
    ): Promise<LiveTownCatalogFetchResult> => {
      const normalized = normalizeTownId(targetTownId);
      const forceRefresh = Boolean(options?.forceRefresh);
      const current = liveTownCatalogRef.current;

      if (
        !forceRefresh &&
        current &&
        current.townId === normalized &&
        !current.expired &&
        evaluateClientCatalogFreshness(current.fetchedAtMs) === "fresh"
      ) {
        return {
          ok: true,
          errorKind: null,
          townId: normalized,
          merchantCards: current.merchantCards,
          products: current.products,
          fetchedAtMs: current.fetchedAtMs,
        };
      }

      const key = `${normalized}::${forceRefresh ? "refresh" : "normal"}`;
      const existing = inFlightCatalogRef.current.get(key);
      if (existing) {
        return existing;
      }

      const promise = (async (): Promise<LiveTownCatalogFetchResult> => {
        try {
          const url = forceRefresh
            ? `/api/catalog?town=${encodeURIComponent(normalized)}&refresh=1`
            : `/api/catalog?town=${encodeURIComponent(normalized)}`;
          const res = await fetch(url, forceRefresh ? { cache: "no-store" } : undefined);
          if (!res.ok) {
            expireLiveTownCatalog(normalized);
            return {
              ok: false,
              errorKind: "unavailable",
              townId: normalized,
              merchantCards: [],
              products: [],
              fetchedAtMs: Date.now(),
            };
          }
          const data = await res.json();
          const fetchedAtMs = Date.now();
          const nextMerchants: MerchantOutletCard[] = Array.isArray(data.merchantCards)
            ? data.merchantCards
            : [];
          const nextProducts: ProductWithOutlet[] = Array.isArray(data.products)
            ? data.products
            : [];
          const hasLiveError = Boolean(data.liveSyncError);

          syncMarketplaceMeta({
            states: Array.isArray(data.states) ? data.states : undefined,
            towns: Array.isArray(data.towns) ? data.towns : undefined,
            categories: Array.isArray(data.categories) ? data.categories : undefined,
            freePlanOffer: "freePlanOffer" in data ? data.freePlanOffer : undefined,
          });

          syncLiveTownCatalog({
            townId: normalized,
            merchantCards: hasLiveError ? [] : nextMerchants,
            products: hasLiveError ? [] : nextProducts,
            fetchedAtMs,
            expired: hasLiveError,
          });

          return {
            ok: !hasLiveError,
            errorKind: hasLiveError ? "unavailable" : null,
            townId: normalized,
            merchantCards: hasLiveError ? [] : nextMerchants,
            products: hasLiveError ? [] : nextProducts,
            towns: Array.isArray(data.towns) ? data.towns : undefined,
            categories: Array.isArray(data.categories) ? data.categories : undefined,
            fetchedAtMs,
          };
        } catch {
          return {
            ok: false,
            errorKind: "network",
            townId: normalized,
            merchantCards: [],
            products: [],
            fetchedAtMs: Date.now(),
          };
        } finally {
          inFlightCatalogRef.current.delete(key);
        }
      })();

      inFlightCatalogRef.current.set(key, promise);
      return promise;
    },
    [expireLiveTownCatalog, syncLiveTownCatalog, syncMarketplaceMeta]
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

      const prev = cartRef.current;
      let nextCart: RequestCart;
      if (!prev || prev.outlet_id !== params.outlet.id) {
        nextCart = {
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
      } else {
        const existingIndex = prev.items.findIndex((i) => i.cart_line_id === lineId);
        if (existingIndex >= 0) {
          const updatedItems = [...prev.items];
          updatedItems[existingIndex] = {
            ...updatedItems[existingIndex],
            quantity: updatedItems[existingIndex].quantity + params.quantity,
          };
          nextCart = { ...prev, items: updatedItems };
        } else {
          nextCart = { ...prev, items: [...prev.items, newItem] };
        }
      }
      cartRef.current = nextCart;
      setCart(nextCart);
      queueSyncOp(
        "cart_upsert",
        {
          cart: nextCart,
          expected_revision: consumerProfileRef.current.cart_revision,
        },
        true
      );
    },
    [queueSyncOp]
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

  const updateCartItemQuantity = useCallback(
    (cartLineId: string, delta: number) => {
      const prev = cartRef.current;
      if (!prev) return;
      const nextItems = prev.items
        .map((item) =>
          item.cart_line_id === cartLineId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0);

      if (nextItems.length === 0) {
        cartRef.current = null;
        setCart(null);
        queueSyncOp(
          "cart_clear",
          { expected_revision: consumerProfileRef.current.cart_revision },
          false
        );
        return;
      }
      const nextCart = { ...prev, items: nextItems };
      cartRef.current = nextCart;
      setCart(nextCart);
      queueSyncOp(
        "cart_upsert",
        {
          cart: nextCart,
          expected_revision: consumerProfileRef.current.cart_revision,
        },
        false
      );
    },
    [queueSyncOp]
  );

  const removeCartItem = useCallback(
    (cartLineId: string) => {
      const prev = cartRef.current;
      if (!prev) return;
      const nextItems = prev.items.filter((item) => item.cart_line_id !== cartLineId);
      if (nextItems.length === 0) {
        cartRef.current = null;
        setCart(null);
        queueSyncOp(
          "cart_clear",
          { expected_revision: consumerProfileRef.current.cart_revision },
          false
        );
        return;
      }
      const nextCart = { ...prev, items: nextItems };
      cartRef.current = nextCart;
      setCart(nextCart);
      queueSyncOp(
        "cart_upsert",
        {
          cart: nextCart,
          expected_revision: consumerProfileRef.current.cart_revision,
        },
        false
      );
    },
    [queueSyncOp]
  );

  const clearCart = useCallback(() => {
    cartRef.current = null;
    setCart(null);
    queueSyncOp(
      "cart_clear",
      { expected_revision: consumerProfileRef.current.cart_revision },
      false
    );
  }, [queueSyncOp]);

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
      const targetTown = meta?.townId || townId;
      setPersonalization((prev) => {
        const res = recordVisitedOutletInState(prev, {
          merchant_id: meta?.merchantId || outletId,
          outlet_id: outletId,
          town_id: targetTown,
          category_id: meta?.categoryId,
        });
        personalizationRef.current = res.next;
        return res.next;
      });
      // Queue for sync without triggering lazy anonymous sign-in on passive page visits
      queueSyncOp(
        "recent_outlet_add",
        {
          merchant_id: meta?.merchantId || outletId,
          outlet_id: outletId,
          town_id: targetTown,
          ...(meta?.categoryId ? { category_id: meta.categoryId } : {}),
        },
        false
      );
    },
    [townId, queueSyncOp]
  );

  const markProductViewed = useCallback(
    (entry: {
      itemId: string;
      merchantId: string;
      outletId: string;
      townId: string;
      categoryId?: string;
    }) => {
      setPersonalization((prev) => {
        const res = recordViewedProductInState(prev, {
          item_id: entry.itemId,
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          category_id: entry.categoryId,
        });
        personalizationRef.current = res.next;
        return res.next;
      });
      queueSyncOp(
        "recent_product_add",
        {
          item_id: entry.itemId,
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          ...(entry.categoryId ? { category_id: entry.categoryId } : {}),
        },
        false
      );
    },
    [queueSyncOp]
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
      // Compute deterministically from latest synchronized state ref so rapid toggling
      // never races with React 18/19 batched updater execution.
      const res = toggleFavouriteMerchantInState(personalizationRef.current, {
        merchant_id: entry.merchantId,
        outlet_id: entry.outletId,
        town_id: entry.townId,
        label_hint: entry.labelHint,
      });
      personalizationRef.current = res.next;
      setPersonalization(res.next);

      queueSyncOp(
        res.saved ? "fav_merchant_add" : "fav_merchant_remove",
        {
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          ...(entry.labelHint ? { label_hint: entry.labelHint } : {}),
        },
        true
      );

      if (!res.newlyUnlocked) {
        const dict = DICTIONARIES[locale].personalization;
        showToast(res.saved ? dict.savedToFavourites : dict.removedFromFavourites);
      }
      return res.saved;
    },
    [locale, showToast, queueSyncOp]
  );

  const toggleFavouriteProduct = useCallback(
    (entry: {
      itemId: string;
      merchantId: string;
      outletId: string;
      townId: string;
      labelHint?: string;
    }): boolean => {
      const res = toggleFavouriteProductInState(personalizationRef.current, {
        item_id: entry.itemId,
        merchant_id: entry.merchantId,
        outlet_id: entry.outletId,
        town_id: entry.townId,
        label_hint: entry.labelHint,
      });
      personalizationRef.current = res.next;
      setPersonalization(res.next);

      queueSyncOp(
        res.saved ? "fav_product_add" : "fav_product_remove",
        {
          item_id: entry.itemId,
          merchant_id: entry.merchantId,
          outlet_id: entry.outletId,
          town_id: entry.townId,
          ...(entry.labelHint ? { label_hint: entry.labelHint } : {}),
        },
        true
      );

      if (!res.newlyUnlocked) {
        const dict = DICTIONARIES[locale].personalization;
        showToast(res.saved ? dict.savedToFavourites : dict.removedFromFavourites);
      }
      return res.saved;
    },
    [locale, showToast, queueSyncOp]
  );

  const clearBrowsingHistory = useCallback(() => {
    setPersonalization((prev) => {
      const next = clearBrowsingHistoryInState(prev);
      personalizationRef.current = next;
      return next;
    });
    queueSyncOp("clear_history", undefined, false);
  }, [queueSyncOp]);

  const clearPersonalizationData = useCallback(() => {
    const empty = createEmptyPersonalizationState();
    personalizationRef.current = empty;
    seenMilestonesRef.current = new Set();
    setPersonalization(empty);
    if (typeof window !== "undefined") {
      clearPersonalizationStorage(window.localStorage);
    }
    if (accessTokenRef.current) {
      queueSyncOp("clear_personalization", undefined, false);
    } else {
      pendingSyncOpsRef.current = [];
      setPendingSyncOps([]);
      if (typeof window !== "undefined") {
        clearPendingSyncQueue(window.localStorage, queueOwnerRef.current);
      }
    }
  }, [queueSyncOp]);

  // HT-M10 Account, Profile & Cloud Sync Actions
  const updateConsumerProfile = useCallback(
    (patch: {
      displayName?: string | null;
      notificationPreferences?: Partial<ConsumerNotificationPreferences>;
    }) => {
      const prev = consumerProfileRef.current;
      const nextNotif = patch.notificationPreferences
        ? sanitizeNotificationPreferences({
            ...prev.notification_preferences,
            ...patch.notificationPreferences,
          })
        : prev.notification_preferences;
      const nextProfile: ConsumerProfileState = {
        ...prev,
        ...(patch.displayName !== undefined
          ? {
              display_name: patch.displayName?.trim()
                ? patch.displayName.trim().slice(0, 80)
                : null,
            }
          : {}),
        ...(patch.notificationPreferences ? { notification_preferences: nextNotif } : {}),
      };
      consumerProfileRef.current = nextProfile;
      setConsumerProfile(nextProfile);

      if (patch.notificationPreferences) {
        queueSyncOp("notification_prefs_update", { ...nextNotif }, true);
      } else {
        queueSyncOp("profile_update", { display_name: nextProfile.display_name }, true);
      }
      showToast(DICTIONARIES[locale].account.profileSavedToast);
    },
    [locale, queueSyncOp, showToast]
  );

  const syncNow = useCallback(async (): Promise<boolean> => {
    let token = accessTokenRef.current;
    if (!token) {
      token = await ensureLazyAnonymousSession();
    }
    if (!token) {
      setSyncStatus(
        typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
      );
      return false;
    }
    return flushSyncQueue({ tokenOverride: token, forceEvenIfEmpty: true });
  }, [ensureLazyAnonymousSession, flushSyncQueue]);

  const enableGuestCloudSync = useCallback(
    async (
      captchaToken?: string
    ): Promise<{
      ok: boolean;
      outcome:
        | "synced"
        | "pending_offline"
        | "disabled"
        | "rate_limited"
        | "captcha_required"
        | "error";
      error?: string;
    }> => {
      const a = DICTIONARIES[locale].account;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return { ok: false, outcome: "pending_offline", error: a.guestSyncOfflineError };
      }
      if (isTurnstileConfigured() && !captchaToken) {
        return { ok: false, outcome: "captcha_required", error: a.errorCaptchaRequired };
      }

      const token = await ensureLazyAnonymousSession(captchaToken, { explicitUserAction: true });
      if (!token) {
        const err = lastAnonAuthErrorRef.current;
        if (err?.reason === "offline") {
          return { ok: false, outcome: "pending_offline", error: a.guestSyncOfflineError };
        }
        if (err?.reason === "captcha_required") {
          return {
            ok: false,
            outcome: "captcha_required",
            error: err.message || a.errorCaptchaRequired,
          };
        }
        if (err?.reason === "rate_limited") {
          return { ok: false, outcome: "rate_limited", error: a.guestSyncRateLimitedError };
        }
        if (err?.reason === "disabled") {
          return { ok: false, outcome: "disabled", error: a.guestSyncUnavailableError };
        }
        return { ok: false, outcome: "error", error: err?.message || a.errorGeneric };
      }

      const flushed = await flushSyncQueue({
        tokenOverride: token,
        expectedUserId: authUserRef.current?.id ?? undefined,
        forceEvenIfEmpty: true,
      });
      if (!flushed) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          return { ok: false, outcome: "pending_offline", error: a.guestSyncOfflineError };
        }
        return { ok: false, outcome: "error", error: a.errorGeneric };
      }
      return { ok: true, outcome: "synced" };
    },
    [ensureLazyAnonymousSession, flushSyncQueue, locale]
  );

  const signUpWithEmail = useCallback(
    async (params: {
      email: string;
      password: string;
      displayName?: string;
      captchaToken?: string;
    }): Promise<{ ok: boolean; needsEmailConfirm?: boolean; upgraded?: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const cleanEmail = params.email.trim().toLowerCase();
      const cleanName = params.displayName?.trim().slice(0, 80) || undefined;
      const emailRedirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;

      // Guest-to-permanent upgrade: if currently in an anonymous Supabase session, upgrade in-place
      // preserving exact auth.uid() and all synced favourites, Town Passport stamps & cart!
      if (authUserRef.current?.isAnonymous && accessTokenRef.current) {
        const { data, error } = await supabase.auth.updateUser(
          {
            email: cleanEmail,
            password: params.password,
            ...(cleanName ? { data: { display_name: cleanName } } : {}),
          },
          emailRedirectTo ? { emailRedirectTo } : undefined
        );
        if (error) {
          return { ok: false, error: error.message };
        }
        if (cleanName) {
          setConsumerProfile((prev) => {
            const next = { ...prev, display_name: cleanName, email: cleanEmail };
            consumerProfileRef.current = next;
            return next;
          });
        }
        const confirmedNow = Boolean(data.user && !data.user.is_anonymous && data.user.email_confirmed_at);
        if (confirmedNow && data.user) {
          const nextUser = { id: data.user.id, email: cleanEmail, isAnonymous: false };
          authUserRef.current = nextUser;
          setAuthUser(nextUser);
          await flushSyncQueue({ forceEvenIfEmpty: true });
          showToast(DICTIONARIES[locale].account.signedInToast);
          return { ok: true, upgraded: true, needsEmailConfirm: false };
        }
        return { ok: true, upgraded: true, needsEmailConfirm: true };
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: params.password,
        options: {
          emailRedirectTo,
          ...(params.captchaToken ? { captchaToken: params.captchaToken } : {}),
          ...(cleanName ? { data: { display_name: cleanName } } : {}),
        },
      });
      if (error) {
        return { ok: false, error: error.message };
      }
      if (cleanName) {
        setConsumerProfile((prev) => {
          const next = { ...prev, display_name: cleanName };
          consumerProfileRef.current = next;
          return next;
        });
      }
      if (data.session?.access_token && data.user) {
        bumpSessionEpoch();
        accessTokenRef.current = data.session.access_token;
        const nextUser = {
          id: data.user.id,
          email: data.user.email ?? cleanEmail,
          isAnonymous: false,
        };
        authUserRef.current = nextUser;
        setAuthUser(nextUser);
        syncedUserIdRef.current = nextUser.id;
        await hydrateCloudSession(nextUser, data.session.access_token, { forceMergeLocal: true });
        showToast(DICTIONARIES[locale].account.signedInToast);
        return { ok: true, needsEmailConfirm: false };
      }
      return { ok: true, needsEmailConfirm: true };
    },
    [bumpSessionEpoch, flushSyncQueue, hydrateCloudSession, locale, showToast]
  );

  const signInWithEmail = useCallback(
    async (params: {
      email: string;
      password: string;
      captchaToken?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const prevAnonToken =
        authUserRef.current?.isAnonymous && accessTokenRef.current
          ? accessTokenRef.current
          : null;
      const prevAnonUserId =
        authUserRef.current?.isAnonymous ? authUserRef.current.id : null;

      const { data, error } = await supabase.auth.signInWithPassword({
        email: params.email.trim().toLowerCase(),
        password: params.password,
        ...(params.captchaToken ? { options: { captchaToken: params.captchaToken } } : {}),
      });
      if (error || !data.session?.access_token || !data.user) {
        return { ok: false, error: error?.message || DICTIONARIES[locale].account.errorGeneric };
      }

      bumpSessionEpoch();
      accessTokenRef.current = data.session.access_token;
      const nextUser = {
        id: data.user.id,
        email: data.user.email ?? params.email.trim().toLowerCase(),
        isAnonymous: false,
      };
      authUserRef.current = nextUser;
      setAuthUser(nextUser);

      // If upgrading/signing in from an active anonymous session, merge server-side atomically.
      // Check outcome explicitly: if the server merge fails or source token expired, fall back
      // to merging unsent local guest operations without falsely claiming merge succeeded.
      let mergeSucceeded = false;
      if (prevAnonToken) {
        try {
          const mergeRes = await fetch("/api/consumer/merge", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${data.session.access_token}`,
            },
            body: JSON.stringify({ source_access_token: prevAnonToken }),
          });
          mergeSucceeded = mergeRes.ok;
          if (mergeSucceeded && prevAnonUserId && typeof window !== "undefined") {
            clearPendingSyncQueue(window.localStorage, prevAnonUserId);
          }
        } catch {
          mergeSucceeded = false;
        }
      }

      syncedUserIdRef.current = nextUser.id;
      await hydrateCloudSession(nextUser, data.session.access_token, {
        forceMergeLocal: Boolean(prevAnonToken && !mergeSucceeded),
      });
      showToast(DICTIONARIES[locale].account.signedInToast);
      return { ok: true };
    },
    [bumpSessionEpoch, hydrateCloudSession, locale, showToast]
  );

  const sendMagicLink = useCallback(
    async (email: string, captchaToken?: string): Promise<{ ok: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const emailRedirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo,
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    },
    [locale]
  );

  const sendPasswordReset = useCallback(
    async (email: string, captchaToken?: string): Promise<{ ok: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}/auth/callback?type=recovery`
          : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        redirectTo || captchaToken
          ? {
              ...(redirectTo ? { redirectTo } : {}),
              ...(captchaToken ? { captchaToken } : {}),
            }
          : undefined
      );
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    },
    [locale]
  );

  const updateAccountPassword = useCallback(
    async (newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { ok: false, error: error.message };
      setIsPasswordRecovery(false);
      showToast(DICTIONARIES[locale].account.passwordUpdatedToast);
      return { ok: true };
    },
    [locale, showToast]
  );

  const resetLocalConsumerStateForGuest = useCallback(
    (options?: { preserveUserIdQueue?: string | null; clearDeletedUserIdQueue?: string | null }) => {
      const emptyPers = createEmptyPersonalizationState();
      personalizationRef.current = emptyPers;
      seenMilestonesRef.current = new Set();
      setPersonalization(emptyPers);

      cartRef.current = null;
      setCart(null);

      const freshProfile = createDefaultConsumerProfile(townIdRef.current, localeRef.current);
      consumerProfileRef.current = freshProfile;
      setConsumerProfile(freshProfile);

      if (typeof window !== "undefined") {
        // Preserve signing-out user's unsynchronized offline queue under their own scoped key
        // so it is never silently discarded AND never leaks into guest or User B!
        if (options?.preserveUserIdQueue && pendingSyncOpsRef.current.length > 0) {
          savePendingSyncQueue(
            window.localStorage,
            pendingSyncOpsRef.current,
            options.preserveUserIdQueue
          );
        }
        if (options?.clearDeletedUserIdQueue) {
          clearPendingSyncQueue(window.localStorage, options.clearDeletedUserIdQueue);
        }
        clearPersonalizationStorage(window.localStorage);
        clearLocalConsumerProfile(window.localStorage);
        queueOwnerRef.current = "guest";
        const guestQueue = options?.clearDeletedUserIdQueue
          ? []
          : loadPendingSyncQueue(window.localStorage, "guest");
        if (options?.clearDeletedUserIdQueue) {
          clearPendingSyncQueue(window.localStorage, "guest");
        }
        pendingSyncOpsRef.current = guestQueue;
        setPendingSyncOps(guestQueue);
        try {
          window.localStorage.removeItem(STORAGE_KEYS.cart);
          window.localStorage.setItem(CONSUMER_OWNER_STORAGE_KEY, "guest");
        } catch {}
      } else {
        queueOwnerRef.current = "guest";
        pendingSyncOpsRef.current = [];
        setPendingSyncOps([]);
      }
    },
    []
  );

  const signOutAccount = useCallback(async () => {
    const prevUserId = authUserRef.current?.id ?? null;
    bumpSessionEpoch();
    const supabase = await loadSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => { });
    }
    accessTokenRef.current = null;
    authUserRef.current = null;
    syncedUserIdRef.current = null;
    setAuthUser(null);
    setIsPasswordRecovery(false);
    resetLocalConsumerStateForGuest({ preserveUserIdQueue: prevUserId });
    setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only");
    showToast(DICTIONARIES[locale].account.signedOutToast);
  }, [bumpSessionEpoch, locale, resetLocalConsumerStateForGuest, showToast]);

  const deleteAccountAndData = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const token = accessTokenRef.current;
    const prevUserId = authUserRef.current?.id ?? null;
    if (!token) {
      return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
    }
    try {
      const res = await fetch("/api/consumer/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirm_delete: true }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: errData.error || DICTIONARIES[locale].account.errorGeneric };
      }
      bumpSessionEpoch();
      const supabase = await loadSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut().catch(() => { });
      }
      accessTokenRef.current = null;
      authUserRef.current = null;
      syncedUserIdRef.current = null;
      setAuthUser(null);
      setIsPasswordRecovery(false);
      resetLocalConsumerStateForGuest({ clearDeletedUserIdQueue: prevUserId });
      setSyncStatus(
        typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
      );
      showToast(DICTIONARIES[locale].account.deleteAccountDoneToast);
      return { ok: true };
    } catch {
      return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
    }
  }, [bumpSessionEpoch, locale, resetLocalConsumerStateForGuest, showToast]);

  const authMode: ConsumerAuthMode = authUser
    ? authUser.isAnonymous
      ? "guest_anonymous"
      : "authenticated"
    : "guest_local";
  const pendingSyncCount = pendingSyncOps.length;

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

  const contextValue = useMemo<AppContextValue>(
    () => ({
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
      expireLiveTownCatalog,
      fetchLiveTownCatalog,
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
      authMode,
      authReady,
      authUser,
      consumerProfile,
      syncStatus,
      pendingSyncCount,
      isPasswordRecovery,
      updateConsumerProfile,
      syncNow,
      enableGuestCloudSync,
      signUpWithEmail,
      signInWithEmail,
      sendMagicLink,
      sendPasswordReset,
      updateAccountPassword,
      signOutAccount,
      deleteAccountAndData,
      toastMessage,
      showToast,
      hasOpenModal,
      registerOpenModal,
      hasUnsavedFormInput,
      setHasUnsavedFormInput,
      isSubmittingInquiry,
      setIsSubmittingInquiry,
    }),
    [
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
      expireLiveTownCatalog,
      fetchLiveTownCatalog,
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
      authMode,
      authReady,
      authUser,
      consumerProfile,
      syncStatus,
      pendingSyncCount,
      isPasswordRecovery,
      updateConsumerProfile,
      syncNow,
      enableGuestCloudSync,
      signUpWithEmail,
      signInWithEmail,
      sendMagicLink,
      sendPasswordReset,
      updateAccountPassword,
      signOutAccount,
      deleteAccountAndData,
      toastMessage,
      showToast,
      hasOpenModal,
      registerOpenModal,
      hasUnsavedFormInput,
      isSubmittingInquiry,
    ]
  );

  return (
    <AppContext.Provider value={contextValue}>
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
