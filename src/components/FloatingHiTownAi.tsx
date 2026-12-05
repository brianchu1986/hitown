"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { usePwa } from "@/components/PwaProvider";
import {
  computeFloatingLauncherState,
  isFloatingAiEligiblePath,
} from "@/lib/ai/floating-ui";
import { AI_FLOATING_CHAT_COPY, pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";

const LazyAskHiTownAi = dynamic(
  () => import("@/components/AskHiTownAi").then((mod) => mod.AskHiTownAi),
  { ssr: false }
);

/**
 * Single shared floating `Ask Hi!Town AI` launcher mounted once in the app shell.
 *
 * - Keeps initial Home / Explore JS lean by lazy-loading `AskHiTownAi` (and its
 *   voice/motion internals) only when the user explicitly opens the assistant.
 * - Performs a single `GET /api/ai/discover` gate probe per eligible auth state
 *   (zero duplicate polls across pages, zero polling on `/admin*`, `/auth*`,
 *   `/request/*`, `/offline`, or password-recovery flows).
 * - Preserves active session messages, draft, and in-flight request across
 *   minimize/reopen while restoring keyboard focus cleanly to the launcher.
 */
export function FloatingHiTownAi() {
  const pathname = usePathname();
  const {
    locale,
    t,
    townId,
    towns,
    authMode,
    authUser,
    isPasswordRecovery,
    cartItemCount,
    hasOpenModal,
  } = useApp();
  const { updateAvailable, installPromptOpen, iosGuideOpen } = usePwa();

  const isRegisteredUser =
    authMode === "authenticated" && Boolean(authUser && !authUser.isAnonymous);

  const eligiblePath = isFloatingAiEligiblePath(pathname, {
    isRegisteredUser,
    isPasswordRecovery,
  });

  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [hasActivated, setHasActivated] = useState(false);
  const [hasPendingResponse, setHasPendingResponse] = useState(false);

  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);
  const lastProbedKeyRef = useRef<string | null>(null);
  const prevAuthKeyRef = useRef<string>(`${isRegisteredUser ? authUser?.id ?? "" : "guest"}`);

  const authKey = `${isRegisteredUser ? authUser?.id ?? "" : "guest"}`;

  // Close overlay immediately on sign-out or account switch so unauthorized users never retain controlled AI
  useEffect(() => {
    if (prevAuthKeyRef.current !== authKey) {
      prevAuthKeyRef.current = authKey;
      lastProbedKeyRef.current = null;
      setAiEnabled(null);
      shouldRestoreFocusRef.current = false;
      setIsOpen(false);
    }
  }, [authKey]);

  // Single shared feature-gate probe on eligible customer routes only (never on /admin* or /auth*)
  useEffect(() => {
    if (!eligiblePath) {
      return;
    }
    if (lastProbedKeyRef.current === authKey) {
      return;
    }
    let active = true;
    (async () => {
      try {
        const headers: Record<string, string> = {};
        if (isRegisteredUser) {
          const supabaseMod = await import("@/lib/supabase/client");
          const supabase = supabaseMod.getSupabaseBrowserClient();
          const sessionRes = supabase ? await supabase.auth.getSession() : null;
          const accessToken = sessionRes?.data?.session?.access_token;
          if (accessToken) {
            headers.Authorization = `Bearer ${accessToken}`;
          }
        }
        const res = await fetch("/api/ai/discover", {
          method: "GET",
          cache: "no-store",
          headers,
        });
        const data = (res.ok ? await res.json() : { enabled: false }) as { enabled?: boolean };
        if (active) {
          lastProbedKeyRef.current = authKey;
          setAiEnabled(data?.enabled === true);
        }
      } catch {
        if (active) setAiEnabled(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [eligiblePath, isRegisteredUser, authKey]);

  // Close overlay cleanly whenever navigating to an ineligible route (e.g. /admin, /request/new)
  useEffect(() => {
    if (!eligiblePath && isOpen) {
      shouldRestoreFocusRef.current = false;
      setIsOpen(false);
    }
  }, [eligiblePath, isOpen]);

  const handleOpen = useCallback(() => {
    setHasActivated(true);
    setIsOpen(true);
  }, []);

  const handleClose = useCallback(() => {
    shouldRestoreFocusRef.current = true;
    setIsOpen(false);
  }, []);

  const handleAiDisabled = useCallback(() => {
    setAiEnabled(false);
  }, []);

  const activeTown = resolveKnownTown(townId, towns);
  const activeTownName = pickLocalized(activeTown.name, locale);
  const floatingCopy = AI_FLOATING_CHAT_COPY[locale];

  // When our own overlay is closed, `hasOpenModal || iosGuideOpen` reflects external modals only
  const launcherState = computeFloatingLauncherState({
    eligiblePath,
    aiEnabled,
    isOpen,
    hasExternalModalOpen: isOpen ? false : hasOpenModal || iosGuideOpen,
    hasCartBar: cartItemCount > 0,
    hasBottomBanner: updateAvailable || installPromptOpen,
  });

  // Restore keyboard focus cleanly back to the floating launcher after overlay closes
  useEffect(() => {
    if (!isOpen && shouldRestoreFocusRef.current && launcherState.visible) {
      shouldRestoreFocusRef.current = false;
      const frame = window.requestAnimationFrame(() => {
        launcherRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [isOpen, launcherState.visible]);

  return (
    <>
      {launcherState.visible && (
        <div
          data-testid="ask-hitown-ai-launcher-wrap"
          className={`fixed right-4 lg:right-6 z-40 pointer-events-none ${launcherState.mobileBottomOffsetClass} ${launcherState.desktopBottomOffsetClass}`}
        >
          <button
            ref={launcherRef}
            type="button"
            onClick={handleOpen}
            aria-label={t.aiDiscovery.title}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            aria-controls="hitown-ai-dialog"
            data-testid="ask-hitown-ai-launcher"
            className="hitown-ai-launcher pointer-events-auto relative inline-flex min-h-[52px] min-w-[52px] items-center justify-center gap-2 rounded-full bg-[#003D2B] px-3.5 py-2.5 sm:px-4 text-[#FFF7E8] border-2 border-[#FF6500]/75 shadow-[0_12px_28px_rgba(0,61,43,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFF7E8]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFC400] text-[#003D2B]">
              <Sparkles className="h-4 w-4" strokeWidth={2.5} />
            </span>
            <span className="hidden sm:inline text-xs font-extrabold tracking-tight text-[#FFF7E8] whitespace-nowrap">
              {floatingCopy.launcherCompactLabel}
            </span>
            {hasPendingResponse && (
              <span
                aria-label={floatingCopy.pendingBadgeAria}
                data-testid="ask-hitown-ai-launcher-pending"
                className="absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[#FF6500] ring-2 ring-[#FFF7E8]"
              />
            )}
          </button>
        </div>
      )}

      {/* Lazy-load chat surface once opened; stays mounted afterward so minimize preserves conversation & in-flight state */}
      {hasActivated && (
        <LazyAskHiTownAi
          activeTownId={activeTown.id}
          activeTownName={activeTownName}
          isOpen={isOpen}
          onClose={handleClose}
          aiEnabled={aiEnabled}
          onAiDisabled={handleAiDisabled}
          onPendingChange={setHasPendingResponse}
        />
      )}
    </>
  );
}
