// ============================================================================
// HT-AI08 Pure UI Helpers for Floating Ask Hi!Town AI Assistant
//
// Zero React/DOM dependencies so every routing, keyboard/IME, scroll,
// stacking, and RMS glow invariant is deterministically unit-tested.
// ============================================================================

const EXCLUDED_EXACT_PATHS = new Set(["/offline", "/request/new"]);
const EXCLUDED_PREFIXES = ["/admin", "/auth", "/request/"];

export interface FloatingAiPathOptions {
  /** Whether the visitor is signed into a non-anonymous customer account. */
  isRegisteredUser?: boolean;
  /** Whether the user is currently completing a password recovery flow. */
  isPasswordRecovery?: boolean;
}

/**
 * Determines whether the shared floating `Ask Hi!Town AI` launcher is eligible
 * to appear on the current route.
 *
 * Strictly hidden on `/admin*`, `/auth*`, `/request/*`, `/offline`, password
 * recovery flows, and the unauthenticated `/me` sign-in/sign-up screen.
 */
export function isFloatingAiEligiblePath(
  pathname: string | null | undefined,
  options?: FloatingAiPathOptions
): boolean {
  if (!pathname || typeof pathname !== "string") return false;
  if (options?.isPasswordRecovery) return false;

  const normalized = pathname.trim();
  if (!normalized.startsWith("/")) return false;

  if (EXCLUDED_EXACT_PATHS.has(normalized)) return false;

  for (const prefix of EXCLUDED_PREFIXES) {
    if (prefix.endsWith("/")) {
      if (normalized.startsWith(prefix)) return false;
    } else if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return false;
    }
  }

  // Hide on `/me` when the user is on the guest sign-in / sign-up auth screen
  if (normalized === "/me" && options && options.isRegisteredUser === false) {
    return false;
  }

  return true;
}

export interface ComposerKeyDownLike {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  /** True on narrow/touch mobile viewports where Enter inserts a newline. */
  isMobileViewport?: boolean;
}

/**
 * Desktop `Enter` submits the chat composer; `Shift+Enter` inserts a newline.
 * Strictly guards against IME composition (`isComposing`, `keyCode === 229`,
 * or `key === "Process"`) so Chinese/Malay/CJK composition commits never
 * accidentally send a half-typed message.
 */
export function shouldSubmitComposerOnKeyDown(event: ComposerKeyDownLike): boolean {
  if (event.isComposing || event.keyCode === 229 || event.key === "Process") {
    return false;
  }
  if (event.key !== "Enter") {
    return false;
  }
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  if (event.isMobileViewport) {
    return false;
  }
  return true;
}

export interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export const DEFAULT_NEAR_BOTTOM_THRESHOLD_PX = 80;

/**
 * Returns true when the message list is already near the bottom so auto-scroll
 * stays helpful without yanking users who scrolled up to read older replies.
 */
export function isNearConversationBottom(
  metrics: ScrollMetrics,
  thresholdPx: number = DEFAULT_NEAR_BOTTOM_THRESHOLD_PX
): boolean {
  const distanceFromBottom =
    metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distanceFromBottom <= Math.max(0, thresholdPx);
}

export interface FloatingLauncherLayoutInput {
  eligiblePath: boolean;
  aiEnabled: boolean | null;
  isOpen: boolean;
  hasExternalModalOpen: boolean;
  hasCartBar: boolean;
  hasBottomBanner: boolean;
}

export interface FloatingLauncherLayoutState {
  visible: boolean;
  mobileBottomOffsetClass: string;
  desktopBottomOffsetClass: string;
}

/**
 * Coordinates floating launcher visibility and bottom clearance across mobile
 * (`BottomNav` + `env(safe-area-inset-bottom)` + `FloatingRequestBar` + PWA
 * banners) and desktop, yielding cleanly whenever another modal is open.
 */
export function computeFloatingLauncherState(
  input: FloatingLauncherLayoutInput
): FloatingLauncherLayoutState {
  const visible =
    input.eligiblePath &&
    input.aiEnabled === true &&
    !input.isOpen &&
    !input.hasExternalModalOpen;

  const hasBottomObstruction = input.hasCartBar || input.hasBottomBanner;

  const mobileBottomOffsetClass = input.hasBottomBanner
    ? "bottom-[calc(12.25rem+env(safe-area-inset-bottom))]"
    : input.hasCartBar
    ? "bottom-[calc(9.75rem+env(safe-area-inset-bottom))]"
    : "bottom-[calc(5.25rem+env(safe-area-inset-bottom))]";

  return {
    visible,
    mobileBottomOffsetClass,
    desktopBottomOffsetClass: hasBottomObstruction
      ? "lg:bottom-24"
      : "lg:bottom-6",
  };
}

export interface VoiceGlowMetrics {
  opacity: number;
  scaleY: number;
}

/**
 * Computes lightweight CSS glow intensity strictly from real microphone RMS
 * level (`0..1` from `microphone.ts`). Returns zero when silent (never faked).
 */
export function computeVoiceGlowMetrics(
  rmsLevel: number,
  reducedMotion: boolean
): VoiceGlowMetrics {
  const clamped = Number.isFinite(rmsLevel)
    ? Math.min(1, Math.max(0, rmsLevel))
    : 0;
  if (clamped <= 0.005) {
    return { opacity: 0, scaleY: 0 };
  }
  if (reducedMotion) {
    return {
      opacity: Number(Math.min(0.45, 0.18 + clamped * 0.27).toFixed(3)),
      scaleY: 0.35,
    };
  }
  return {
    opacity: Number(Math.min(0.92, 0.22 + clamped * 0.7).toFixed(3)),
    scaleY: Number((0.18 + clamped * 0.82).toFixed(3)),
  };
}
