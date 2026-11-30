export const PWA_APP_VERSION = "1.3.0";
export const PWA_SW_CACHE_NAME = "hitown-pwa-v3";
export const INSTALL_DISMISS_STORAGE_KEY = "hitown_pwa_install_dismissed_v1";
export const INSTALL_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const INSTALL_MIN_ENGAGEMENT_MS = 12_000; // 12 seconds of active browsing
export const INSTALL_MIN_INTERACTIONS = 2; // >= 2 route visits or shop views

export interface IosBrowserInfo {
  isIos: boolean;
  device: "iphone" | "ipad" | null;
  browser: "safari" | "chrome" | "other" | null;
}

/**
 * Detects iPhone / iPad (including iPadOS 13+ desktop Safari UA with touch points)
 * and identifies whether the user is in Safari, Chrome on iOS (CriOS), or another iOS browser.
 */
export function detectIosBrowser(userAgent: string, maxTouchPoints = 0): IosBrowserInfo {
  const ua = userAgent || "";
  const isIphone = /iPhone|iPod/i.test(ua);
  const isIpad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!isIphone && !isIpad) {
    return { isIos: false, device: null, browser: null };
  }

  const device: "iphone" | "ipad" = isIpad ? "ipad" : "iphone";
  if (/CriOS/i.test(ua)) {
    return { isIos: true, device, browser: "chrome" };
  }
  if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo|FBAN|FBAV|Instagram|Line\/|MicroMessenger/i.test(ua)) {
    return { isIos: true, device, browser: "other" };
  }
  if (/Safari/i.test(ua)) {
    return { isIos: true, device, browser: "safari" };
  }
  return { isIos: true, device, browser: "other" };
}

export function isStandaloneDisplayMode(params: {
  matchMediaStandalone?: boolean;
  navigatorStandalone?: boolean;
  appInstalled?: boolean;
}): boolean {
  return Boolean(
    params.matchMediaStandalone || params.navigatorStandalone || params.appInstalled
  );
}

export function isInstallPromptDismissed(
  dismissedAtMs: number | null,
  nowMs: number = Date.now()
): boolean {
  if (dismissedAtMs === null || !Number.isFinite(dismissedAtMs)) return false;
  if (dismissedAtMs > nowMs) return true;
  return nowMs - dismissedAtMs < INSTALL_DISMISS_TTL_MS;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function readInstallDismissedAt(storage: StorageLike | null | undefined): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(INSTALL_DISMISS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function persistInstallDismissedAt(
  storage: StorageLike | null | undefined,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(INSTALL_DISMISS_STORAGE_KEY, String(Math.floor(nowMs)));
  } catch {
    // Ignore storage quota/private-mode errors
  }
}

const BLOCKED_INSTALL_BANNER_PATHS = new Set(["/request/new", "/offline"]);

/**
 * Pure guardrail deciding whether to surface the deferred floating install invitation.
 * Never triggers on first load before meaningful browsing, never covers active inquiry
 * submission or open modals, and respects both standalone mode and 7-day dismissal.
 */
export function shouldShowInstallPrompt(params: {
  isStandalone: boolean;
  isDismissed: boolean;
  canInstallNative: boolean;
  isIos: boolean;
  pathname: string;
  hasMeaningfulEngagement: boolean;
  hasOpenModal?: boolean;
  isSubmittingInquiry?: boolean;
}): boolean {
  if (params.isStandalone) return false;
  if (params.isDismissed) return false;
  if (!params.canInstallNative && !params.isIos) return false;
  if (!params.hasMeaningfulEngagement) return false;
  if (params.hasOpenModal || params.isSubmittingInquiry) return false;
  if (BLOCKED_INSTALL_BANNER_PATHS.has(params.pathname)) return false;
  return true;
}

/**
 * Determines whether applying a waiting Service Worker update (which triggers reload)
 * should be deferred so unsaved customer input or an active inquiry submission is never lost.
 */
export function shouldDeferAppUpdateReload(params: {
  pathname: string;
  hasUnsavedFormInput: boolean;
  isSubmittingInquiry: boolean;
}): boolean {
  if (params.isSubmittingInquiry) return true;
  if (params.pathname === "/request/new") return true;
  if (params.hasUnsavedFormInput) return true;
  return false;
}
