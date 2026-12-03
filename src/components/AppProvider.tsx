"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BASELINE_MALAYSIA_TOWNS, MALAYSIA_STATES } from "@/data/malaysia-locations";
import { TownSelectorSheet } from "@/components/TownSelectorSheet";
import { evaluateClientCatalogFreshness } from "@/lib/catalog-freshness";
import {
  buildGuestUpgradeSyncOperations,
  clearLocalConsumerProfile,
  clearPendingSyncQueue,
  compactSyncQueue,
  CONSUMER_OWNER_STORAGE_KEY,
  createDefaultConsumerProfile,
  enqueueSyncOperation,
  loadLocalConsumerProfile,
  loadPendingSyncQueue,
  mergePersonalizationStates,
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
import { validateDisplayNameDraft } from "@/lib/auth-ux";
import {
  pickGamificationText,
  type AuthoritativeGamificationSnapshot,
} from "@/lib/gamification";
import {
  classifyGeolocationError,
  createIdleSessionGpsState,
  suggestNearestAuthoritativeTown,
  validateCoordinates,
  type SessionGpsState,
  type TownSuggestionResult,
} from "@/lib/location";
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
  MarketplaceCompatibility,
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
const SYNC_RETRY_DELAYS_MS = [4_000, 12_000, 30_000] as const;
const FOREGROUND_SYNC_COOLDOWN_MS = 15_000;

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
  compatibility?: MarketplaceCompatibility | null;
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
  compatibility: MarketplaceCompatibility | null;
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
  // HT-LOC02 Session-only GPS & non-binding town suggestion (never persisted or synced)
  sessionLocation: SessionGpsState;
  nearestTownMatch: TownSuggestionResult | null;
  townSuggestion: TownSuggestionResult | null;
  requestSessionLocation: () => void;
  clearSessionLocation: () => void;
  dismissTownSuggestion: () => void;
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
  gamification: AuthoritativeGamificationSnapshot | null;
  recentXpGain: number | null;
  syncStatus: ConsumerSyncStatus;
  pendingSyncCount: number;
  isPasswordRecovery: boolean;
  updateConsumerProfile: (patch: {
    displayName?: string | null;
    notificationPreferences?: Partial<ConsumerNotificationPreferences>;
  }) => void;
  saveDisplayName: (
    displayName: string
  ) => Promise<{ ok: boolean; savedName?: string; error?: string }>;
  syncNow: () => Promise<boolean>;
  signUpWithEmail: (params: {
    email: string;
    password: string;
    displayName?: string;
    captchaToken?: string;
  }) => Promise<{ ok: boolean; needsEmailConfirm?: boolean; error?: string }>;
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
  const [compatibility, setCompatibility] = useState<MarketplaceCompatibility | null>(null);
  const [townPickerOpen, setTownPickerOpen] = useState(false);

  // HT-LOC02: Strictly session-only in-memory GPS state (NEVER persisted to storage, synced, or sent to APIs)
  const [sessionLocation, setSessionLocation] = useState<SessionGpsState>(
    createIdleSessionGpsState
  );
  const [dismissedSuggestedTownId, setDismissedSuggestedTownId] = useState<string | null>(null);
  const locationRequestEpochRef = useRef<number>(0);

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
  const [gamification, setGamification] = useState<AuthoritativeGamificationSnapshot | null>(null);
  const [recentXpGain, setRecentXpGain] = useState<number | null>(null);

  // Refs for deterministic React 18/19 state transitions, deduplication, and zero redundant SSR fetches
  const hasSyncedMarketplaceMetaRef = useRef(false);
  const liveTownCatalogRef = useRef<LiveTownCatalogCache | null>(null);
  const inFlightCatalogRef = useRef<Map<string, Promise<LiveTownCatalogFetchResult>>>(new Map());
  const personalizationRef = useRef<PersonalizationStateV1>(personalization);
  const seenMilestonesRef = useRef<Set<DiscoveryMilestoneId> | null>(null);
  const seenCompletedMissionsRef = useRef<Set<string> | null>(null);
  const prevAuthoritativeXpRef = useRef<number | null>(null);
  const xpGainTimerRef = useRef<number | null>(null);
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
  const retryTimerRef = useRef<number | null>(null);
  const syncRetryCountRef = useRef<number>(0);
  const lastForegroundSyncMsRef = useRef<number>(0);
  const syncedUserIdRef = useRef<string | null>(null);
  const sessionEpochRef = useRef<number>(0);
  const queueOwnerRef = useRef<string>("guest");

  const bumpSessionEpoch = useCallback(() => {
    sessionEpochRef.current += 1;
    syncRetryCountRef.current = 0;
    if (typeof window !== "undefined") {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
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
      const hydratedProfile: ConsumerProfileState = {
        ...loadedProfile,
        preferred_town_id: initialTown,
        preferred_locale: initialLocale,
      };
      consumerProfileRef.current = hydratedProfile;
      setConsumerProfile(hydratedProfile);

      const storedOwner = localStorage.getItem(CONSUMER_OWNER_STORAGE_KEY) || "guest";
      queueOwnerRef.current = storedOwner;
      const loadedQueue =
        storedOwner !== "guest" ? loadPendingSyncQueue(localStorage, storedOwner) : [];
      pendingSyncOpsRef.current = loadedQueue;
      setPendingSyncOps(loadedQueue);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (storedOwner !== "guest" && loadedQueue.length > 0) {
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
        if ("compatibility" in data) {
          setCompatibility(data.compatibility ?? null);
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

      if (snapshot.gamification) {
        const nextGame = snapshot.gamification;
        setGamification(nextGame);
        if (prevAuthoritativeXpRef.current === null) {
          prevAuthoritativeXpRef.current = nextGame.progression.current_xp;
        }
        if (seenCompletedMissionsRef.current === null) {
          seenCompletedMissionsRef.current = new Set(
            nextGame.missions.filter((m) => m.completed).map((m) => m.id)
          );
        }
      }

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

      const scheduleBoundedRetry = () => {
        if (typeof window === "undefined") {
          setSyncStatus("error");
          return;
        }
        const attempt = syncRetryCountRef.current;
        if (
          attempt >= SYNC_RETRY_DELAYS_MS.length ||
          pendingSyncOpsRef.current.length === 0
        ) {
          setSyncStatus("error");
          return;
        }
        const delayMs = SYNC_RETRY_DELAYS_MS[attempt];
        syncRetryCountRef.current = attempt + 1;
        setSyncStatus("pending");
        if (retryTimerRef.current !== null) {
          window.clearTimeout(retryTimerRef.current);
        }
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (
            sessionEpochRef.current !== epoch ||
            !accessTokenRef.current ||
            (expectedUserId && authUserRef.current?.id !== expectedUserId)
          ) {
            return;
          }
          void flushSyncQueue({
            tokenOverride: accessTokenRef.current,
            expectedUserId: expectedUserId ?? undefined,
            expectedEpoch: epoch,
          });
        }, delayMs);
      };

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
            if (withoutStaleCart.length > 0) {
              syncRetryCountRef.current = 0;
              setSyncStatus("pending");
              scheduleBoundedRetry();
            } else {
              syncRetryCountRef.current = 0;
              setSyncStatus("synced");
            }
            return false;
          }
          if (conflictBody.code === "CONSUMER_ACCOUNT_MERGED") {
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
            setSyncStatus("error");
            return false;
          }
        }

        if (!res.ok) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setSyncStatus("offline");
          } else if (res.status >= 500 || res.status === 429) {
            scheduleBoundedRetry();
          } else {
            setSyncStatus("error");
          }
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

        if (data.gamification) {
          const nextGame = data.gamification;
          const prevXp = prevAuthoritativeXpRef.current;
          const nextXp = nextGame.progression.current_xp;
          if (prevXp !== null && nextXp > prevXp) {
            const delta = nextXp - prevXp;
            setRecentXpGain(delta);
            if (typeof window !== "undefined") {
              if (xpGainTimerRef.current !== null) {
                window.clearTimeout(xpGainTimerRef.current);
              }
              xpGainTimerRef.current = window.setTimeout(() => {
                xpGainTimerRef.current = null;
                setRecentXpGain(null);
              }, 3400);
            }
          }
          prevAuthoritativeXpRef.current = nextXp;
          setGamification(nextGame);
        }

        syncRetryCountRef.current = 0;
        lastForegroundSyncMsRef.current = Date.now();
        if (retryTimerRef.current !== null && typeof window !== "undefined") {
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }

        if (remaining.length > 0) {
          setSyncStatus("pending");
          scheduleBoundedRetry();
        } else {
          setSyncStatus("synced");
        }
        return true;
      } catch {
        if (sessionEpochRef.current === epoch) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setSyncStatus("offline");
          } else {
            scheduleBoundedRetry();
          }
        }
        return false;
      } finally {
        flushingSyncRef.current = false;
      }
    },
    [applyCloudSnapshot, bumpSessionEpoch]
  );

  // Automatic debounced flush strictly for logged-in customers (guests stay purely local).
  const scheduleSyncFlush = useCallback(() => {
    if (typeof window === "undefined") return;
    if (!accessTokenRef.current) {
      setSyncStatus(
        typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
      );
      return;
    }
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
      const token = accessTokenRef.current;
      if (token) {
        void flushSyncQueue({
          tokenOverride: token,
          expectedUserId: scheduledUserId ?? undefined,
          expectedEpoch: epoch,
        });
      } else {
        setSyncStatus("local_only");
      }
    }, 900);
  }, [flushSyncQueue]);

  // Queue sync mutations ONLY for authenticated sessions (guests browse & save locally,
  // and eligible favourites/prefs/cart are imported cleanly on sign-in with zero retroactive XP).
  const queueSyncOp = useCallback(
    (opType: PendingSyncOpType, payload?: Record<string, unknown>) => {
      if (!accessTokenRef.current) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setSyncStatus("offline");
        } else {
          setSyncStatus("local_only");
        }
        return;
      }
      syncRetryCountRef.current = 0;
      if (retryTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      const next = enqueueSyncOperation(pendingSyncOpsRef.current, {
        op_type: opType,
        payload,
      });
      pendingSyncOpsRef.current = next;
      setPendingSyncOps(next);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else {
        setSyncStatus("pending");
      }
      scheduleSyncFlush();
    },
    [scheduleSyncFlush]
  );

  // Pull & reconcile cloud snapshot for an authenticated customer session
  const hydrateCloudSession = useCallback(
    async (
      user: { id: string; email: string | null; isAnonymous: boolean },
      accessToken: string,
      options?: { forceMergeLocal?: boolean }
    ) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const ownOfflineQueue = loadPendingSyncQueue(window.localStorage, user.id);
        queueOwnerRef.current = user.id;
        pendingSyncOpsRef.current = ownOfflineQueue;
        setPendingSyncOps(ownOfflineQueue);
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

        // Fetch authoritative cloud snapshot FIRST so guest cart import never overwrites
        // an existing account's cloud cart and uses the current cart_revision.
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
        lastForegroundSyncMsRef.current = Date.now();

        // Strict per-identity queue isolation:
        // - Load THIS user's own previously unsynchronized offline queue (if any).
        // - Only import guest-local items when the previous active cache belonged strictly to `"guest"`
        //   (or `forceMergeLocal` on fresh registration) — NEVER import Account A's cached data into Account B,
        //   NEVER overwrite an existing cloud cart, and NEVER grant retroactive verified XP!
        const ownSavedQueue = loadPendingSyncQueue(window.localStorage, user.id);
        const isPureGuestUpgrade =
          (!prevOwner || prevOwner === "guest" || Boolean(options?.forceMergeLocal)) &&
          prevOwner !== user.id;

        const guestUpgradeOps = isPureGuestUpgrade
          ? buildGuestUpgradeSyncOperations({
              personalization: personalizationRef.current,
              profile: consumerProfileRef.current,
              cart: cartRef.current,
              includeCart: !data.cart,
              expectedCartRevision: data.profile.cart_revision,
            })
          : [];

        const combinedOps = compactSyncQueue([...ownSavedQueue, ...guestUpgradeOps]);

        // Switch active queue owner to `user.id` BEFORE saving so other users' keys stay isolated
        queueOwnerRef.current = user.id;
        pendingSyncOpsRef.current = combinedOps;
        setPendingSyncOps(combinedOps);
        savePendingSyncQueue(window.localStorage, combinedOps, user.id);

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
          // Reload final authoritative cloud snapshot after flushing guest upgrade / offline ops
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

  // Restore existing authenticated Supabase session + automatic foreground/reconnect sync
  // (dynamically loads Supabase client ONLY when an auth cookie, stored account owner,
  // callback code, or /me route is active — keeping guest initial JS bundle lean!)
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hasCallbackParams = Boolean(params.get("code") || params.get("auth") === "recovery");
    let hasAuthenticatedOwnerHint = false;
    try {
      const owner = window.localStorage.getItem(CONSUMER_OWNER_STORAGE_KEY);
      hasAuthenticatedOwnerHint = Boolean(owner && owner !== "guest");
    } catch { }
    const shouldBootstrapAuth =
      hasCallbackParams ||
      hasLikelySupabaseSessionCookie() ||
      hasAuthenticatedOwnerHint ||
      pathname === "/me";

    if (!shouldBootstrapAuth) {
      setAuthReady(true);
      return;
    }

    let active = true;
    let unsubscribe: (() => void) | null = null;

    const triggerForegroundOrReconnectSync = (bypassCooldown: boolean) => {
      const token = accessTokenRef.current;
      const user = authUserRef.current;
      if (!token || !user || !schemaReadyRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return;
      }
      if (pendingSyncOpsRef.current.length > 0) {
        syncRetryCountRef.current = 0;
        void flushSyncQueue({
          tokenOverride: token,
          expectedUserId: user.id,
          expectedEpoch: sessionEpochRef.current,
        });
        return;
      }
      const now = Date.now();
      if (!bypassCooldown && now - lastForegroundSyncMsRef.current < FOREGROUND_SYNC_COOLDOWN_MS) {
        return;
      }
      lastForegroundSyncMsRef.current = now;
      const epoch = sessionEpochRef.current;
      void (async () => {
        try {
          const res = await fetch("/api/consumer/sync", {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (
            !res.ok ||
            sessionEpochRef.current !== epoch ||
            authUserRef.current?.id !== user.id
          ) {
            return;
          }
          const latest = (await res.json()) as ConsumerCloudSnapshot | { schema_ready: false };
          if (!latest || latest.schema_ready === false) return;
          if (pendingSyncOpsRef.current.length === 0) {
            applyCloudSnapshot(latest, { mergeWithLocal: false });
            setSyncStatus("synced");
          }
        } catch {
          // Keep current synced state quietly on transient foreground refresh failure
        }
      })();
    };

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
          if (session?.user && session.access_token && !session.user.is_anonymous) {
            const nextUser = {
              id: session.user.id,
              email: session.user.email ?? null,
              isAnonymous: false,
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
        if (session?.user && session.access_token && !session.user.is_anonymous) {
          accessTokenRef.current = session.access_token;
          const nextUser = {
            id: session.user.id,
            email: session.user.email ?? null,
            isAnonymous: false,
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
      if (accessTokenRef.current) {
        triggerForegroundOrReconnectSync(true);
      } else {
        setSyncStatus("local_only");
      }
    };

    const onOffline = () => {
      setSyncStatus("offline");
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerForegroundOrReconnectSync(false);
      }
    };

    const onFocus = () => {
      triggerForegroundOrReconnectSync(false);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [hydrated, pathname, applyCloudSnapshot, bumpSessionEpoch, hydrateCloudSession, flushSyncQueue]);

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

  // Announce newly unlocked discovery milestones ONLY for authenticated customers
  // (guests preview gamification without awarding official milestones).
  useEffect(() => {
    if (!hydrated || !authUser) return;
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
  }, [hydrated, authUser, personalization.unlocked_milestones, locale, showToast]);

  // Announce newly completed discovery missions ONLY for registered authenticated customers
  useEffect(() => {
    if (!hydrated || !authUser || !gamification) return;
    const completed = gamification.missions.filter((m) => m.completed);
    if (seenCompletedMissionsRef.current === null) {
      seenCompletedMissionsRef.current = new Set(completed.map((m) => m.id));
      return;
    }
    const newlyCompleted = completed.filter(
      (m) => !seenCompletedMissionsRef.current!.has(m.id)
    );
    if (newlyCompleted.length > 0) {
      for (const m of newlyCompleted) {
        seenCompletedMissionsRef.current.add(m.id);
      }
      const first = newlyCompleted[0];
      const title = pickGamificationText(first.title, locale);
      const xp = first.xp_awarded || first.xp_reward;
      showToast(DICTIONARIES[locale].gamification.missionCompletedToast(title, xp));
    }
  }, [hydrated, authUser, gamification, locale, showToast]);

  const setLocale = useCallback(
    (next: Locale) => {
      localeRef.current = next;
      setLocaleState(next);
      setConsumerProfile((prev) => {
        const updated = { ...prev, preferred_locale: next };
        consumerProfileRef.current = updated;
        return updated;
      });
      queueSyncOp("profile_update", { preferred_locale: next });
    },
    [queueSyncOp]
  );

  const applyTownChange = useCallback(
    (next: string) => {
      const normalized = normalizeTownId(next);
      townIdRef.current = normalized;
      setTownIdState(normalized);
      setDismissedSuggestedTownId(null);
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
        { preferred_town_id: normalized, recent_town_ids: nextRecents }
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
    if (patch.compatibility !== undefined) {
      setCompatibility(patch.compatibility);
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

  // Explicit user-triggered single-shot browser geolocation (never automatic, never watchPosition)
  const requestSessionLocation = useCallback(() => {
    locationRequestEpochRef.current += 1;
    const reqEpoch = locationRequestEpochRef.current;
    setDismissedSuggestedTownId(null);

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setSessionLocation({
        status: "unsupported",
        coordinates: null,
        accuracyMeters: null,
        observedAtMs: null,
      });
      return;
    }

    if (navigator.onLine === false) {
      setSessionLocation({
        status: "offline",
        coordinates: null,
        accuracyMeters: null,
        observedAtMs: null,
      });
      return;
    }

    setSessionLocation((prev) => ({
      ...prev,
      status: "locating",
    }));

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (locationRequestEpochRef.current !== reqEpoch) return;
        const coords = validateCoordinates({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        if (!coords) {
          setSessionLocation({
            status: "unavailable",
            coordinates: null,
            accuracyMeters: null,
            observedAtMs: null,
          });
          return;
        }
        const accuracy =
          typeof pos.coords.accuracy === "number" &&
          Number.isFinite(pos.coords.accuracy) &&
          pos.coords.accuracy >= 0
            ? pos.coords.accuracy
            : null;
        setSessionLocation({
          status: "granted",
          coordinates: coords,
          accuracyMeters: accuracy,
          observedAtMs: Date.now(),
        });
      },
      (err) => {
        if (locationRequestEpochRef.current !== reqEpoch) return;
        const status = classifyGeolocationError(
          err?.code,
          typeof navigator === "undefined" ? true : navigator.onLine !== false
        );
        setSessionLocation({
          status,
          coordinates: null,
          accuracyMeters: null,
          observedAtMs: null,
        });
      },
      {
        enableHighAccuracy: false,
        timeout: 10_000,
        maximumAge: 60_000,
      }
    );
  }, []);

  const clearSessionLocation = useCallback(() => {
    locationRequestEpochRef.current += 1;
    setSessionLocation(createIdleSessionGpsState());
    setDismissedSuggestedTownId(null);
  }, []);

  const dismissTownSuggestion = useCallback(() => {
    const match = suggestNearestAuthoritativeTown(
      towns,
      sessionLocation.coordinates,
      townIdRef.current
    );
    if (match) {
      setDismissedSuggestedTownId(normalizeTownId(match.town.id));
    }
  }, [towns, sessionLocation.coordinates]);

  const nearestTownMatch = useMemo(() => {
    if (sessionLocation.status !== "granted" || !sessionLocation.coordinates) {
      return null;
    }
    return suggestNearestAuthoritativeTown(towns, sessionLocation.coordinates, townId);
  }, [sessionLocation.status, sessionLocation.coordinates, towns, townId]);

  const townSuggestion = useMemo(() => {
    if (!nearestTownMatch || !nearestTownMatch.isDifferentFromCurrent) {
      return null;
    }
    if (
      dismissedSuggestedTownId &&
      normalizeTownId(nearestTownMatch.town.id) === dismissedSuggestedTownId
    ) {
      return null;
    }
    return nearestTownMatch;
  }, [nearestTownMatch, dismissedSuggestedTownId]);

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
        }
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
          { expected_revision: consumerProfileRef.current.cart_revision }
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
        }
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
          { expected_revision: consumerProfileRef.current.cart_revision }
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
        }
      );
    },
    [queueSyncOp]
  );

  const clearCart = useCallback(() => {
    cartRef.current = null;
    setCart(null);
    queueSyncOp(
      "cart_clear",
      { expected_revision: consumerProfileRef.current.cart_revision }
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
      queueSyncOp(
        "recent_outlet_add",
        {
          merchant_id: meta?.merchantId || outletId,
          outlet_id: outletId,
          town_id: targetTown,
          ...(meta?.categoryId ? { category_id: meta.categoryId } : {}),
        }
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
        }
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
        }
      );

      if (!authUserRef.current || !res.newlyUnlocked) {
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
        }
      );

      if (!authUserRef.current || !res.newlyUnlocked) {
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
    queueSyncOp("clear_history");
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
      queueSyncOp("clear_personalization");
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
        queueSyncOp("notification_prefs_update", { ...nextNotif });
      } else {
        queueSyncOp("profile_update", { display_name: nextProfile.display_name });
      }
      showToast(DICTIONARIES[locale].account.profileSavedToast);
    },
    [locale, queueSyncOp, showToast]
  );

  // HT-M11.1 Confirmed display name save: reuses /api/consumer/sync (`profile_update`)
  // and only transitions to saved state + toast once persistence is confirmed by the backend.
  const saveDisplayName = useCallback(
    async (
      rawDisplayName: string
    ): Promise<{ ok: boolean; savedName?: string; error?: string }> => {
      const a = DICTIONARIES[locale].account;
      const validation = validateDisplayNameDraft(rawDisplayName);
      if (!validation.valid) {
        return { ok: false, error: a.displayNameEmptyError };
      }
      const nextName = validation.normalized;
      const token = accessTokenRef.current;
      const expectedUserId = authUserRef.current?.id ?? null;
      if (!token || !expectedUserId) {
        return { ok: false, error: a.profileSaveFailedError };
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return { ok: false, error: a.profileSaveOfflineError };
      }

      const epoch = sessionEpochRef.current;
      const [op] = enqueueSyncOperation([], {
        op_type: "profile_update",
        payload: { display_name: nextName },
      });

      setSyncStatus("syncing");
      try {
        const res = await fetch("/api/consumer/sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ operations: [op] }),
        });

        // Stale session guard: never mutate new user's profile after sign-out/switch
        if (
          sessionEpochRef.current !== epoch ||
          authUserRef.current?.id !== expectedUserId
        ) {
          return { ok: false, error: a.profileSaveFailedError };
        }

        if (!res.ok) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setSyncStatus("offline");
            return { ok: false, error: a.profileSaveOfflineError };
          }
          setSyncStatus("error");
          return { ok: false, error: a.profileSaveFailedError };
        }

        const data = (await res.json()) as ConsumerSyncBatchResponse | { schema_ready: false };
        if (
          sessionEpochRef.current !== epoch ||
          authUserRef.current?.id !== expectedUserId
        ) {
          return { ok: false, error: a.profileSaveFailedError };
        }

        if (!data || data.schema_ready === false) {
          schemaReadyRef.current = false;
          setSyncStatus("local_only");
          return { ok: false, error: a.profileSaveFailedError };
        }

        const confirmed =
          (Array.isArray(data.applied_op_ids) && data.applied_op_ids.includes(op.operation_id)) ||
          (Array.isArray(data.duplicate_op_ids) &&
            data.duplicate_op_ids.includes(op.operation_id));
        if (!confirmed) {
          setSyncStatus("error");
          return { ok: false, error: a.profileSaveFailedError };
        }

        const nextProfile: ConsumerProfileState = {
          ...consumerProfileRef.current,
          display_name: nextName,
          email: data.email ?? consumerProfileRef.current.email,
          is_anonymous: data.is_anonymous,
          explorer_xp: data.profile.explorer_xp,
          explorer_level: data.profile.explorer_level,
          cart_revision: data.profile.cart_revision,
          last_synced_at: data.synced_at,
        };
        consumerProfileRef.current = nextProfile;
        setConsumerProfile(nextProfile);

        if (data.gamification) {
          prevAuthoritativeXpRef.current = data.gamification.progression.current_xp;
          setGamification(data.gamification);
        }

        setSyncStatus(pendingSyncOpsRef.current.length > 0 ? "pending" : "synced");
        showToast(a.profileSavedToast);
        return { ok: true, savedName: nextName };
      } catch {
        if (sessionEpochRef.current === epoch) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setSyncStatus("offline");
            return { ok: false, error: a.profileSaveOfflineError };
          }
          setSyncStatus("error");
        }
        return { ok: false, error: a.profileSaveFailedError };
      }
    },
    [locale, showToast]
  );

  // Error-recovery retry action strictly for logged-in customers (normal sync is automatic).
  const syncNow = useCallback(async (): Promise<boolean> => {
    const token = accessTokenRef.current;
    if (!token) {
      setSyncStatus(
        typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
      );
      return false;
    }
    syncRetryCountRef.current = 0;
    if (pendingSyncOpsRef.current.length === 0 && authUserRef.current) {
      await hydrateCloudSession(authUserRef.current, token);
      return true;
    }
    return flushSyncQueue({ tokenOverride: token, forceEvenIfEmpty: false });
  }, [flushSyncQueue, hydrateCloudSession]);

  const signUpWithEmail = useCallback(
    async (params: {
      email: string;
      password: string;
      displayName?: string;
      captchaToken?: string;
    }): Promise<{ ok: boolean; needsEmailConfirm?: boolean; error?: string }> => {
      const supabase = await loadSupabaseBrowserClient();
      if (!supabase) {
        return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
      }
      const cleanEmail = params.email.trim().toLowerCase();
      const cleanName = params.displayName?.trim().slice(0, 80) || undefined;
      const emailRedirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;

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
    [bumpSessionEpoch, hydrateCloudSession, locale, showToast]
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

      syncedUserIdRef.current = nextUser.id;
      await hydrateCloudSession(nextUser, data.session.access_token);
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
      setGamification(null);
      setRecentXpGain(null);
      seenCompletedMissionsRef.current = null;
      prevAuthoritativeXpRef.current = null;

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
    clearSessionLocation();
    resetLocalConsumerStateForGuest({ preserveUserIdQueue: prevUserId });
    setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only");
    showToast(DICTIONARIES[locale].account.signedOutToast);
  }, [bumpSessionEpoch, clearSessionLocation, locale, resetLocalConsumerStateForGuest, showToast]);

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
      clearSessionLocation();
      resetLocalConsumerStateForGuest({ clearDeletedUserIdQueue: prevUserId });
      setSyncStatus(
        typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local_only"
      );
      showToast(DICTIONARIES[locale].account.deleteAccountDoneToast);
      return { ok: true };
    } catch {
      return { ok: false, error: DICTIONARIES[locale].account.errorGeneric };
    }
  }, [bumpSessionEpoch, clearSessionLocation, locale, resetLocalConsumerStateForGuest, showToast]);

  const authMode: ConsumerAuthMode = authUser ? "authenticated" : "guest_local";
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
      compatibility,
      syncMarketplaceMeta,
      liveTownCatalog,
      syncLiveTownCatalog,
      expireLiveTownCatalog,
      fetchLiveTownCatalog,
      townPickerOpen,
      openTownPicker,
      closeTownPicker,
      sessionLocation,
      nearestTownMatch,
      townSuggestion,
      requestSessionLocation,
      clearSessionLocation,
      dismissTownSuggestion,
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
      gamification,
      recentXpGain,
      syncStatus,
      pendingSyncCount,
      isPasswordRecovery,
      updateConsumerProfile,
      saveDisplayName,
      syncNow,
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
      compatibility,
      syncMarketplaceMeta,
      liveTownCatalog,
      syncLiveTownCatalog,
      expireLiveTownCatalog,
      fetchLiveTownCatalog,
      townPickerOpen,
      openTownPicker,
      closeTownPicker,
      sessionLocation,
      nearestTownMatch,
      townSuggestion,
      requestSessionLocation,
      clearSessionLocation,
      dismissTownSuggestion,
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
      gamification,
      recentXpGain,
      syncStatus,
      pendingSyncCount,
      isPasswordRecovery,
      updateConsumerProfile,
      saveDisplayName,
      syncNow,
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
        <div className="fixed top-16 left-1/2 -translate-x-1/2 lg:left-[calc(50%+118px)] xl:left-[calc(50%+124px)] z-50 pointer-events-none">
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
        compatibility={compatibility}
        currentTownId={townId}
        recentTownIds={recentTownIds}
        locale={locale}
        t={t}
        onSelectTown={requestTownChange}
        sessionLocation={sessionLocation}
        nearestTownMatch={nearestTownMatch}
        onRequestLocation={requestSessionLocation}
        onClearLocation={clearSessionLocation}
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
