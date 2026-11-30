"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  detectIosBrowser,
  INSTALL_MIN_ENGAGEMENT_MS,
  INSTALL_MIN_INTERACTIONS,
  isInstallPromptDismissed,
  isStandaloneDisplayMode,
  persistInstallDismissedAt,
  PWA_APP_VERSION,
  PWA_SW_CACHE_NAME,
  readInstallDismissedAt,
  shouldDeferAppUpdateReload,
  shouldShowInstallPrompt,
  type IosBrowserInfo,
} from "@/lib/pwa";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

export type InstallOutcome = "accepted" | "dismissed" | "ios_guide" | "unavailable";

interface PwaContextValue {
  appVersion: string;
  swVersion: string;
  isOnline: boolean;
  justReconnected: boolean;
  isStandalone: boolean;
  canInstallNative: boolean;
  iosInfo: IosBrowserInfo;
  updateAvailable: boolean;
  checkingUpdates: boolean;
  updateDeferredReason: boolean;
  installPromptOpen: boolean;
  iosGuideOpen: boolean;
  openIosGuide: () => void;
  closeIosGuide: () => void;
  triggerInstall: () => Promise<InstallOutcome>;
  dismissInstallBanner: () => void;
  checkForUpdates: () => Promise<"update_found" | "up_to_date" | "unsupported">;
  applyAppUpdate: () => boolean;
  dismissUpdateBanner: () => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

function detectActiveUnsavedFormInput(): boolean {
  if (typeof document === "undefined") return false;
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "form input:not([type='hidden']):not([type='search']):not([type='checkbox']):not([type='radio']), form textarea"
  );
  for (const field of fields) {
    const val = (field.value || "").trim();
    if (val.length > 0 && val !== "+60") {
      return true;
    }
  }
  return false;
}

function detectOpenModalInDom(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector("[data-hitown-modal='open'], [role='dialog']"));
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, visitedOutletIds, showToast } = useApp();

  const [isOnline, setIsOnline] = useState(true);
  const [justReconnected, setJustReconnected] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [iosInfo, setIosInfo] = useState<IosBrowserInfo>({
    isIos: false,
    device: null,
    browser: null,
  });
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissedAtMs, setDismissedAtMs] = useState<number | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  // Meaningful engagement tracking (avoid aggressive popup on first page load)
  const [elapsedEngaged, setElapsedEngaged] = useState(false);
  const [navCount, setNavCount] = useState(0);
  const lastPathRef = useRef<string | null>(null);

  // Service worker safe update tracking
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateDeferredReason, setUpdateDeferredReason] = useState(false);
  const [activeSwVersion, setActiveSwVersion] = useState<string>(PWA_SW_CACHE_NAME);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadRequestedRef = useRef(false);
  const wasOfflineRef = useRef(false);

  // Track route navigations as meaningful browsing engagement
  useEffect(() => {
    if (lastPathRef.current === null) {
      lastPathRef.current = pathname;
      return;
    }
    if (lastPathRef.current !== pathname) {
      lastPathRef.current = pathname;
      setNavCount((n) => n + 1);
      setUpdateDeferredReason(false);
    }
  }, [pathname]);

  // Elapsed active engagement timer (only ticks while visible)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        setElapsedEngaged(true);
      }
    }, INSTALL_MIN_ENGAGEMENT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Platform, standalone mode, online/offline, and install event lifecycle
  useEffect(() => {
    if (typeof window === "undefined") return;

    setIsOnline(navigator.onLine);
    wasOfflineRef.current = !navigator.onLine;
    setDismissedAtMs(readInstallDismissedAt(window.localStorage));
    setIosInfo(detectIosBrowser(navigator.userAgent, navigator.maxTouchPoints || 0));

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const computeStandalone = (appInstalled = false) => {
      const navStandalone = Boolean(
        (navigator as Navigator & { standalone?: boolean }).standalone
      );
      setIsStandalone(
        isStandaloneDisplayMode({
          matchMediaStandalone: Boolean(mediaQuery?.matches),
          navigatorStandalone: navStandalone,
          appInstalled,
        })
      );
    };
    computeStandalone(false);

    const onDisplayModeChange = () => computeStandalone(false);
    mediaQuery?.addEventListener?.("change", onDisplayModeChange);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIosGuideOpen(false);
      computeStandalone(true);
    };

    const onOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setJustReconnected(true);
        // Safely revalidate route data when connection returns
        router.refresh();
        window.setTimeout(() => setJustReconnected(false), 3800);
      }
    };

    const onOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
      setJustReconnected(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      mediaQuery?.removeEventListener?.("change", onDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [router]);

  // Register Service Worker & detect safe user-triggered updates (NEVER force-reload mid-session)
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let unmounted = false;

    const watchInstalling = (reg: ServiceWorkerRegistration) => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (
          !unmounted &&
          installing.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          setWaitingWorker(reg.waiting || installing);
          setUpdateBannerDismissed(false);
        }
      });
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (unmounted) return;
        registrationRef.current = reg;

        if (reg.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting);
        }

        reg.addEventListener("updatefound", () => watchInstalling(reg));

        // Ask active SW for its cache version label if available
        const active = reg.active;
        if (active && typeof MessageChannel !== "undefined") {
          const channel = new MessageChannel();
          channel.port1.onmessage = (evt) => {
            if (!unmounted && evt.data?.cacheName) {
              setActiveSwVersion(String(evt.data.cacheName));
            }
          };
          active.postMessage({ type: "GET_VERSION" }, [channel.port2]);
        }
      })
      .catch(() => {
        // Ignore registration errors in restricted contexts
      });

    const onControllerChange = () => {
      if (reloadRequestedRef.current) {
        reloadRequestedRef.current = false;
        window.location.reload();
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      unmounted = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  const dismissInstallBanner = useCallback(() => {
    const now = Date.now();
    setDismissedAtMs(now);
    if (typeof window !== "undefined") {
      persistInstallDismissedAt(window.localStorage, now);
    }
  }, []);

  const openIosGuide = useCallback(() => {
    setIosGuideOpen(true);
  }, []);

  const closeIosGuide = useCallback(() => {
    setIosGuideOpen(false);
    dismissInstallBanner();
  }, [dismissInstallBanner]);

  const triggerInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (isStandalone) return "unavailable";

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
          return "accepted";
        }
        dismissInstallBanner();
        return "dismissed";
      } catch {
        return "unavailable";
      }
    }

    if (iosInfo.isIos) {
      setIosGuideOpen(true);
      return "ios_guide";
    }

    return "unavailable";
  }, [deferredPrompt, dismissInstallBanner, iosInfo.isIos, isStandalone]);

  const checkForUpdates = useCallback(async (): Promise<
    "update_found" | "up_to_date" | "unsupported"
  > => {
    const reg = registrationRef.current;
    if (!reg) return "unsupported";
    setCheckingUpdates(true);
    try {
      await reg.update();
      if (reg.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(reg.waiting);
        setUpdateBannerDismissed(false);
        return "update_found";
      }
      if (reg.installing) {
        return "update_found";
      }
      return "up_to_date";
    } catch {
      return "unsupported";
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  const applyAppUpdate = useCallback((): boolean => {
    if (!waitingWorker) return false;
    const defer = shouldDeferAppUpdateReload({
      pathname,
      hasUnsavedFormInput: detectActiveUnsavedFormInput(),
      isSubmittingInquiry: Boolean(
        typeof document !== "undefined" &&
          document.querySelector("[data-submitting-inquiry='true']")
      ),
    });
    if (defer) {
      setUpdateDeferredReason(true);
      showToast(t.pwa.updateDeferredNote);
      return false;
    }

    setUpdateDeferredReason(false);
    reloadRequestedRef.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    return true;
  }, [pathname, showToast, t.pwa.updateDeferredNote, waitingWorker]);

  const dismissUpdateBanner = useCallback(() => {
    setUpdateBannerDismissed(true);
  }, []);

  const hasMeaningfulEngagement =
    elapsedEngaged ||
    navCount >= INSTALL_MIN_INTERACTIONS ||
    visitedOutletIds.length >= 1;

  const isDismissed = isInstallPromptDismissed(dismissedAtMs);

  const installPromptOpen = useMemo(
    () =>
      shouldShowInstallPrompt({
        isStandalone,
        isDismissed,
        canInstallNative: Boolean(deferredPrompt),
        isIos: iosInfo.isIos,
        pathname,
        hasMeaningfulEngagement,
        hasOpenModal: iosGuideOpen || detectOpenModalInDom(),
        isSubmittingInquiry: false,
      }),
    [
      deferredPrompt,
      hasMeaningfulEngagement,
      iosGuideOpen,
      iosInfo.isIos,
      isDismissed,
      isStandalone,
      pathname,
    ]
  );

  const showUpdateBanner = Boolean(waitingWorker) && !updateBannerDismissed;

  const value = useMemo<PwaContextValue>(
    () => ({
      appVersion: PWA_APP_VERSION,
      swVersion: activeSwVersion,
      isOnline,
      justReconnected,
      isStandalone,
      canInstallNative: Boolean(deferredPrompt),
      iosInfo,
      updateAvailable: Boolean(waitingWorker),
      checkingUpdates,
      updateDeferredReason,
      installPromptOpen,
      iosGuideOpen,
      openIosGuide,
      closeIosGuide,
      triggerInstall,
      dismissInstallBanner,
      checkForUpdates,
      applyAppUpdate,
      dismissUpdateBanner,
    }),
    [
      activeSwVersion,
      applyAppUpdate,
      checkForUpdates,
      checkingUpdates,
      closeIosGuide,
      deferredPrompt,
      dismissInstallBanner,
      dismissUpdateBanner,
      installPromptOpen,
      iosGuideOpen,
      iosInfo,
      isOnline,
      isStandalone,
      justReconnected,
      openIosGuide,
      triggerInstall,
      updateDeferredReason,
      waitingWorker,
    ]
  );

  const iosBrowserHint =
    iosInfo.browser === "chrome"
      ? t.pwa.iosStep1Chrome
      : iosInfo.browser === "other"
      ? t.pwa.iosStep1Other
      : t.pwa.iosStep1Safari;

  return (
    <PwaContext.Provider value={value}>
      {/* Non-blocking Offline / Back-Online Recovery Strip */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-0 z-50 bg-[#003D2B] text-white px-4 py-2 text-xs font-bold flex items-center justify-between gap-2 shadow-sm"
        >
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="h-3.5 w-3.5 text-[#FFC400] shrink-0" />
            <span className="truncate">{t.pwa.offlineBannerText}</span>
          </div>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#FFC400]"
          >
            {t.states.retryCta}
          </button>
        </div>
      )}

      {isOnline && justReconnected && (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-0 z-50 bg-[#E8F3EC] border-b border-[#003D2B]/15 text-[#003D2B] px-4 py-2 text-xs font-extrabold flex items-center gap-2"
        >
          <Wifi className="h-3.5 w-3.5 text-[#003D2B] shrink-0" />
          <span>{t.pwa.backOnlineText}</span>
        </div>
      )}

      {children}

      {/* Non-intrusive App Update Banner (user-triggered safe reload) */}
      {showUpdateBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-[416px]"
        >
          <div className="rounded-2xl bg-[#003D2B] text-white p-3.5 shadow-xl border border-[#FFC400]/30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-4 w-4 text-[#FFC400] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold leading-tight">{t.pwa.updateReadyTitle}</p>
                  <p className="text-[11px] text-[#E8F3EC] truncate">{t.pwa.updateReadyBody}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={applyAppUpdate}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FF6500] px-3 py-1.5 text-[11px] font-extrabold text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t.pwa.updateNowCta}
                </button>
                <button
                  type="button"
                  onClick={dismissUpdateBanner}
                  aria-label={t.pwa.laterCta}
                  className="rounded-lg p-1.5 text-white/75 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {updateDeferredReason && (
              <p className="rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] text-[#FFC400]">
                {t.pwa.updateDeferredNote}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Deferred Custom Install Invitation Banner (only after meaningful browsing) */}
      {installPromptOpen && !showUpdateBanner && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-[416px]">
          <div className="rounded-3xl bg-white p-3.5 border border-[#FF6500]/25 shadow-[0_12px_32px_rgba(0,61,43,0.16)] flex items-center gap-3">
            <img
              src="/icons/icon-192x192.png"
              alt="Hi!Town"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-2xl border border-[#003D2B]/10 object-cover"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-extrabold text-[#003D2B] leading-tight">
                {t.pwa.installBannerTitle}
              </p>
              <p className="mt-0.5 text-[11px] text-[#667085] leading-snug line-clamp-2">
                {t.pwa.installBannerBody}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold btn-tactile-orange"
              >
                <Download className="h-3.5 w-3.5" />
                {t.pwa.installShortCta}
              </button>
              <button
                type="button"
                onClick={dismissInstallBanner}
                aria-label={t.pwa.dismissCta}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#667085] hover:bg-[#FFF7E8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iPhone / iPad Safari & iOS Browser Instructional Bottom Sheet */}
      {iosGuideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hitown-ios-install-title"
          data-hitown-modal="open"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={closeIosGuide}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-[#FFF7E8] p-5 pb-8 shadow-2xl border-t border-[#003D2B]/10 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto h-1.5 w-12 rounded-full bg-[#003D2B]/15" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/icons/icon-192x192.png"
                  alt="Hi!Town"
                  width={48}
                  height={48}
                  className="h-12 w-12 rounded-2xl border border-[#003D2B]/10 shadow-xs"
                />
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                    <Smartphone className="h-3 w-3" />
                    {iosInfo.device === "ipad" ? "iPad" : "iPhone"}
                  </span>
                  <h2
                    id="hitown-ios-install-title"
                    className="mt-1 text-base font-extrabold text-[#003D2B]"
                  >
                    {t.pwa.iosSheetTitle}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={closeIosGuide}
                aria-label={t.pwa.dismissCta}
                className="rounded-full bg-white p-2 text-[#003D2B] border border-[#003D2B]/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-[#667085] leading-relaxed">{t.pwa.iosSheetSubtitle}</p>

            <ol className="space-y-2.5">
              <li className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/10 flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#FF6500]/12 text-[#FF6500]">
                  <Share className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-extrabold text-[#003D2B]">1. {t.pwa.iosStep1Title}</p>
                  <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                    {iosBrowserHint}
                  </p>
                </div>
              </li>

              <li className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/10 flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#E8F3EC] text-[#003D2B]">
                  <PlusSquare className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-extrabold text-[#003D2B]">2. {t.pwa.iosStep2Title}</p>
                  <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                    {t.pwa.iosStep2Body}
                  </p>
                </div>
              </li>

              <li className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/10 flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#FFC400]/35 text-[#003D2B]">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-extrabold text-[#003D2B]">3. {t.pwa.iosStep3Title}</p>
                  <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                    {t.pwa.iosStep3Body}
                  </p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              onClick={closeIosGuide}
              className="w-full rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-forest"
            >
              {t.pwa.iosGotItCta}
            </button>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error("usePwa must be used inside PwaProvider");
  }
  return ctx;
}
