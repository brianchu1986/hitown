"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Globe,
  Lock,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Store,
  Volume2,
  Wallet,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MerchantCoverImage, ProductImage } from "@/components/OptimizedProductImage";
import type {
  AiConversationTurn,
  AiDiscoveryResponse,
  AiDiscoverySuccessResponse,
  AiFollowUpAction,
  AiMicrophoneInput,
  AiSpeechSynthesisAdapter,
  AiVoiceErrorCode,
  AiVoicePhase,
  AiVoiceSearchAdapter,
} from "@/lib/ai/types";
import {
  computeVoiceGlowMetrics,
  isNearConversationBottom,
  shouldSubmitComposerOnKeyDown,
} from "@/lib/ai/floating-ui";
import {
  createBrowserSpeechRecognitionAdapter,
  createBrowserSpeechSynthesisAdapter,
} from "@/lib/ai/voice";
import { createBrowserMicrophoneLevelAdapter, startMicrophoneTest } from "@/lib/ai/microphone";
import {
  AI_CONTEXTUAL_DISCOVERY_COPY,
  AI_DISCOVERY_QUOTA_COPY,
  AI_FLOATING_CHAT_COPY,
  AI_MICROPHONE_COPY,
  formatMYR,
} from "@/lib/i18n";
import { rankNearbyRecommendations, redactCoordinateText } from "@/lib/ai/intent";
import { clearsConversationBudget } from "@/lib/ai/conversation";
import {
  formatEventDateTimeMYT,
  formatEventFeeDisplay,
  isEventsEnabledInCategories,
} from "@/lib/events-shared";
import { evaluateSessionGpsQuality, formatApproximateDistance } from "@/lib/location";
import type { Locale } from "@/types/hitown";

const AiThinkingOrb = dynamic(
  () => import("@/components/AiThinkingOrb").then((mod) => mod.AiThinkingOrb),
  {
    ssr: false,
    loading: () => (
      <span
        aria-hidden="true"
        className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-[#FF6500]/30 border-t-[#FF6500] motion-safe:animate-spin"
      />
    ),
  }
);

export interface AskHiTownAiProps {
  activeTownId: string;
  activeTownName: string;
  /** Controlled open/minimized state for the floating overlay. */
  isOpen: boolean;
  /** Close/minimize overlay (preserves active session, immediately stops voice/TTS). */
  onClose: () => void;
  /** Controlled feature-gate state from the single shared launcher probe (avoids duplicate GET polls). */
  aiEnabled: boolean | null;
  /** Called if POST /api/ai/discover responds with AI_DISABLED mid-session. */
  onAiDisabled?: () => void;
  /** Reports in-flight pending state back to the launcher badge when minimized. */
  onPendingChange?: (pending: boolean) => void;
  /** Optional injectable HT-AI02 speech recognition adapter (defaults to browser Web Speech API). */
  voiceAdapter?: AiVoiceSearchAdapter;
  /** Optional injectable HT-AI02 speech synthesis adapter (defaults to browser speechSynthesis). */
  speechAdapter?: AiSpeechSynthesisAdapter;
}

interface ChatExchange {
  id: string;
  userPrompt: string;
  budgetMaxRm: number | null;
  responseLocale: Locale;
  response?: AiDiscoverySuccessResponse;
  error?: { code?: string; message: string; retryable: boolean };
}

const BUDGET_PRESETS = [15, 30, 50] as const;
const VOICE_LOCALES = [
  { locale: "en", tag: "en-MY" },
  { locale: "en", tag: "en-US" },
  { locale: "bm", tag: "ms-MY" },
  { locale: "zh", tag: "zh-CN" },
] as const;
const MICROPHONE_BARS = 15;
const MAX_COMPOSER_HEIGHT_PX = 120;

export function AskHiTownAi({
  activeTownId,
  activeTownName,
  isOpen,
  onClose,
  aiEnabled,
  onAiDisabled,
  onPendingChange,
  voiceAdapter: injectedVoiceAdapter,
  speechAdapter: injectedSpeechAdapter,
}: AskHiTownAiProps) {
  const pathname = usePathname();
  const {
    locale,
    t,
    personalization,
    authMode,
    authUser,
    categories,
    sessionLocation,
    requestSessionLocation,
    registerOpenModal,
  } = useApp();
  const copy = AI_CONTEXTUAL_DISCOVERY_COPY[locale];
  const floatingCopy = AI_FLOATING_CHAT_COPY[locale];
  const eventsAvailable = isEventsEnabledInCategories(categories);
  const sessionCoordinates =
    sessionLocation.status === "granted" && !evaluateSessionGpsQuality(sessionLocation).isStale
      ? sessionLocation.coordinates
      : null;
  const ai = t.aiDiscovery;
  const voiceCopy = ai.voice;
  const micCopy = AI_MICROPHONE_COPY[locale];
  const isRegisteredUser = authMode === "authenticated" && Boolean(authUser && !authUser.isAnonymous);

  const [portalReady, setPortalReady] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(false);
  const [openPopover, setOpenPopover] = useState<"budget" | "voice" | null>(null);
  const [mobileViewportStyle, setMobileViewportStyle] = useState<React.CSSProperties | undefined>(
    undefined
  );

  const [input, setInput] = useState("");
  const [budgetMaxRm, setBudgetMaxRm] = useState<number | null>(null);
  const [exchanges, setExchanges] = useState<ChatExchange[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  // HT-AI02 / HT-AI02B Voice input & spoken reply playback state (strictly client-side, never auto-started)
  const [spokenLocale, setSpokenLocale] = useState<Locale>(locale);
  const [useUsEnglish, setUseUsEnglish] = useState(false);
  const [microphoneSupported, setMicrophoneSupported] = useState(false);
  const [microphoneInputs, setMicrophoneInputs] = useState<AiMicrophoneInput[]>([]);
  const [microphoneDeviceId, setMicrophoneDeviceId] = useState("");
  const [voiceMode, setVoiceMode] = useState<"recognition" | "test" | null>(null);
  const [voicePhase, setVoicePhase] = useState<AiVoicePhase>("connecting");
  const [meterStatus, setMeterStatus] = useState<"waiting" | "available" | "unavailable">("waiting");
  const voiceListening = voiceMode !== null;
  const voiceLanguageLabel =
    spokenLocale === "en" && useUsEnglish
      ? micCopy.englishUs
      : voiceCopy.languageNames[spokenLocale];
  const [voiceAdapterReady, setVoiceAdapterReady] = useState(Boolean(injectedVoiceAdapter));
  const [voiceSupported, setVoiceSupported] = useState(Boolean(injectedVoiceAdapter?.supported));
  const [speechSupported, setSpeechSupported] = useState(Boolean(injectedSpeechAdapter?.supported));
  const [voicesVersion, setVoicesVersion] = useState(0);
  const [voiceDisclosureAccepted, setVoiceDisclosureAccepted] = useState(false);
  const [showVoiceDisclosure, setShowVoiceDisclosure] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [voiceNotice, setVoiceNotice] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const [speakingExchangeId, setSpeakingExchangeId] = useState<string | null>(null);
  const [spokenExchangeIds, setSpokenExchangeIds] = useState<Record<string, true>>({});
  const [playbackNoticeByExchangeId, setPlaybackNoticeByExchangeId] = useState<
    Record<string, string>
  >({});

  const abortRef = useRef<AbortController | null>(null);
  const lastSubmittedRef = useRef<{
    prompt: string;
    budget: number | null;
    action?: AiFollowUpAction;
  } | null>(null);
  const conversationScope = `${isRegisteredUser ? authUser?.id : ""}:${activeTownId}`;
  const conversationScopeRef = useRef(conversationScope);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const voiceAdapterRef = useRef<AiVoiceSearchAdapter | null>(injectedVoiceAdapter ?? null);
  const speechAdapterRef = useRef<AiSpeechSynthesisAdapter | null>(injectedSpeechAdapter ?? null);
  const microphoneRef = useRef<ReturnType<typeof createBrowserMicrophoneLevelAdapter> | null>(null);
  const microphoneTestCancelRef = useRef<(() => void) | null>(null);
  const microphoneOperationRef = useRef<symbol | null>(null);
  const disclosurePurposeRef = useRef<"recognition" | "test">("recognition");
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const voiceGlowRef = useRef<HTMLDivElement | null>(null);
  const meterSeenRef = useRef(false);
  const meterHistoryRef = useRef<number[]>([]);
  const latestTranscriptRef = useRef<string>("");
  const prevPathnameRef = useRef<string>(pathname);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    onPendingChange?.(loading);
  }, [loading, onPendingChange]);

  // Register open dialog with AppProvider so PWA update reloads & install prompts defer safely
  useEffect(() => {
    if (!isOpen) return;
    return registerOpenModal();
  }, [isOpen, registerOpenModal]);

  // Sync mobile full-screen sheet height to visualViewport so header + composer stay visible above virtual keyboards
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") {
      setMobileViewportStyle(undefined);
      return;
    }

    const syncViewport = () => {
      const isDesktop = window.innerWidth >= 1024;
      if (isDesktop) {
        setMobileViewportStyle(undefined);
        return;
      }
      const vv = window.visualViewport;
      if (vv && vv.height > 0) {
        setMobileViewportStyle({
          height: `${Math.round(vv.height)}px`,
          top: `${Math.max(0, Math.round(vv.offsetTop))}px`,
        });
      } else {
        setMobileViewportStyle(undefined);
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, [isOpen]);

  // Lock background scroll & mark app shell inert on mobile full-screen modal so background interaction is contained
  useEffect(() => {
    if (!isOpen || typeof document === "undefined" || typeof window === "undefined") return;

    const appShell = document.getElementById("hitown-app-shell");
    const prevOverflow = document.body.style.overflow;

    const applyContainment = () => {
      const isMobile = window.innerWidth < 1024;
      document.body.style.overflow = isMobile ? "hidden" : prevOverflow;
      if (appShell) {
        if (isMobile) {
          appShell.setAttribute("inert", "");
          appShell.setAttribute("aria-hidden", "true");
        } else {
          appShell.removeAttribute("inert");
          appShell.removeAttribute("aria-hidden");
        }
      }
    };

    applyContainment();
    window.addEventListener("resize", applyContainment);
    return () => {
      window.removeEventListener("resize", applyContainment);
      document.body.style.overflow = prevOverflow;
      if (appShell) {
        appShell.removeAttribute("inert");
        appShell.removeAttribute("aria-hidden");
      }
    };
  }, [isOpen]);

  // Initial focus management when overlay opens
  useEffect(() => {
    if (!isOpen) {
      setOpenPopover(null);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      if (aiEnabled !== false && isRegisteredUser && inputRef.current) {
        inputRef.current.focus({ preventScroll: true });
      } else {
        closeButtonRef.current?.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, aiEnabled, isRegisteredUser]);

  // Close compact preference popovers on outside pointer click
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(event.target as Node)
      ) {
        setOpenPopover(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [openPopover]);

  // Escape key closes popovers first, then closes overlay; Tab cycles focus inside mobile dialog
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (openPopover) {
          setOpenPopover(null);
          return;
        }
        onClose();
        return;
      }
      if (event.key === "Tab" && dialogRef.current && window.innerWidth < 1024) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose, openPopover]);

  // Auto-grow multiline composer textarea cleanly (capped at MAX_COMPOSER_HEIGHT_PX)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT_PX)}px`;
  }, [input, isOpen]);

  // Initialize browser speech adapters strictly on client after hydration (never starts mic or audio)
  useEffect(() => {
    const microphone = createBrowserMicrophoneLevelAdapter();
    microphoneRef.current = microphone;
    const vAdapter =
      injectedVoiceAdapter ?? createBrowserSpeechRecognitionAdapter(undefined, { microphone });
    setMicrophoneSupported(microphone.supported);
    const sAdapter = injectedSpeechAdapter ?? createBrowserSpeechSynthesisAdapter();
    voiceAdapterRef.current = vAdapter;
    speechAdapterRef.current = sAdapter;
    setVoiceSupported(vAdapter.supported);
    setSpeechSupported(sAdapter.supported);
    setVoiceAdapterReady(true);

    const unsubscribeVoices = sAdapter.subscribeVoicesChanged?.(() => {
      setVoicesVersion((v) => v + 1);
    });

    return () => {
      unsubscribeVoices?.();
      microphoneOperationRef.current = null;
      microphoneTestCancelRef.current?.();
      microphoneTestCancelRef.current = null;
      vAdapter.cancelListening?.();
      if (!vAdapter.cancelListening) {
        vAdapter.stopListening();
      }
      sAdapter.stop();
    };
  }, [injectedVoiceAdapter, injectedSpeechAdapter]);

  // Keep spoken language aligned with UI language changes by default (user can still override independently)
  useEffect(() => {
    setSpokenLocale(locale);
    setUseUsEnglish(false);
  }, [locale]);

  const resetVoiceVisuals = useCallback(() => {
    const glow = voiceGlowRef.current;
    if (glow) {
      glow.style.setProperty("--voice-glow-opacity", "0");
      glow.style.setProperty("--voice-glow-scale-y", "0");
    }
    const waveform = waveformRef.current;
    if (waveform) {
      for (let index = 0; index < waveform.children.length; index++) {
        (waveform.children[index] as HTMLElement).style.transform = "scaleY(0.08)";
      }
    }
  }, []);

  const stopAllVoiceActivity = useCallback(() => {
    microphoneOperationRef.current = null;
    microphoneTestCancelRef.current?.();
    microphoneTestCancelRef.current = null;
    const vAdapter = voiceAdapterRef.current;
    if (vAdapter) {
      if (vAdapter.cancelListening) {
        vAdapter.cancelListening();
      } else {
        vAdapter.stopListening();
      }
    }
    speechAdapterRef.current?.stop();
    resetVoiceVisuals();
    setVoiceMode(null);
    setLiveTranscript("");
    setSpeakingExchangeId(null);
  }, [resetVoiceVisuals]);

  // Clean up any in-flight request or active voice session on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      voiceAdapterRef.current?.cancelListening?.();
      speechAdapterRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") stopAllVoiceActivity();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", stopAllVoiceActivity);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", stopAllVoiceActivity);
    };
  }, [stopAllVoiceActivity]);

  useEffect(() => {
    stopAllVoiceActivity();
    setMicrophoneInputs([]);
    setMicrophoneDeviceId("");
    setVoiceDisclosureAccepted(false);
  }, [authUser?.id, stopAllVoiceActivity]);

  useEffect(() => {
    if (aiEnabled === false) stopAllVoiceActivity();
  }, [aiEnabled, stopAllVoiceActivity]);

  // Stop listening & speech playback immediately on route navigation
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      stopAllVoiceActivity();
    }
  }, [pathname, stopAllVoiceActivity]);

  // Stop active voice capture and TTS playback immediately whenever the overlay closes/minimizes
  useEffect(() => {
    if (!isOpen) {
      stopAllVoiceActivity();
    }
  }, [isOpen, stopAllVoiceActivity]);

  const scrollToLatest = useCallback((forceBehavior?: ScrollBehavior) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reducedMotion ? "auto" : forceBehavior ?? "smooth";
    container.scrollTo({ top: container.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  }, []);

  const handleMessagesScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const nearBottom = isNearConversationBottom({
      scrollHeight: container.scrollHeight,
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
    });
    isNearBottomRef.current = nearBottom;
    const hasScrollableOverflow = container.scrollHeight - container.clientHeight > 40;
    setShowJumpToLatest(!nearBottom && hasScrollableOverflow);
  }, []);

  // Auto-scroll ONLY when the customer is already near the bottom; never yank users reading older messages
  useEffect(() => {
    if (!isOpen) return;
    if (!isNearBottomRef.current) {
      const container = messagesContainerRef.current;
      if (container && container.scrollHeight - container.clientHeight > 40) {
        setShowJumpToLatest(true);
      }
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      scrollToLatest("smooth");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [exchanges, loading, isOpen, scrollToLatest]);

  const resetConversation = useCallback(() => {
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
    lastSubmittedRef.current = null;
    stopAllVoiceActivity();
    setLoading(false);
    setExchanges([]);
    setBudgetMaxRm(null);
    setStatusNotice(null);
    setVoiceNotice(null);
    setShowVoiceDisclosure(false);
    setPlaybackNoticeByExchangeId({});
    setSpokenExchangeIds({});
    setInput("");
    setOpenPopover(null);
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  }, [stopAllVoiceActivity]);

  // Results and in-flight requests belong strictly to the selected town and signed-in account.
  useEffect(() => {
    if (conversationScopeRef.current === conversationScope) return;
    conversationScopeRef.current = conversationScope;
    resetConversation();
  }, [conversationScope, resetConversation]);

  const buildHistory = useCallback((items: ChatExchange[]): AiConversationTurn[] => {
    const turns: AiConversationTurn[] = [];
    for (const item of items.filter((exchange) => exchange.response).slice(-4)) {
      turns.push({ role: "user", content: item.userPrompt.slice(0, 500) });
      if (item.response?.reply)
        turns.push({ role: "assistant", content: item.response.reply.slice(0, 600) });
    }
    return turns;
  }, []);

  const submitPrompt = useCallback(
    async (
      rawPrompt: string,
      overrideBudget?: number | null,
      followUpAction?: AiFollowUpAction
    ) => {
      const prompt = redactCoordinateText(rawPrompt).trim();
      if (
        !prompt ||
        loading ||
        abortRef.current ||
        aiEnabled === false ||
        !isRegisteredUser ||
        conversationScopeRef.current !== conversationScope ||
        microphoneOperationRef.current
      ) {
        return;
      }

      stopAllVoiceActivity();
      setVoiceNotice(null);
      setShowVoiceDisclosure(false);
      setOpenPopover(null);

      const removeBudget = clearsConversationBudget(prompt);
      const effectiveBudget = removeBudget
        ? null
        : overrideBudget !== undefined
        ? overrideBudget
        : budgetMaxRm;
      if (removeBudget) setBudgetMaxRm(null);
      const requestLocale: Locale = spokenLocale;

      const controller = new AbortController();
      abortRef.current = controller;

      // Sending a new turn intentionally anchors view to the latest message
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
      setStatusNotice(null);
      setLoading(true);
      setInput("");
      lastSubmittedRef.current = { prompt, budget: effectiveBudget, action: followUpAction };

      const exchangeId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const historySnapshot = buildHistory(exchanges);
      const conversationContext = exchanges
        .slice()
        .reverse()
        .find((item) => item.response)?.response?.conversation_context;

      setExchanges((prev) => [
        ...prev.slice(-14),
        {
          id: exchangeId,
          userPrompt: prompt,
          budgetMaxRm: effectiveBudget,
          responseLocale: requestLocale,
        },
      ]);

      try {
        const supabaseMod = await import("@/lib/supabase/client");
        const supabase = supabaseMod.getSupabaseBrowserClient();
        const sessionRes = supabase ? await supabase.auth.getSession() : null;
        if (abortRef.current !== controller) return;
        controller.signal.throwIfAborted();
        const accessToken = sessionRes?.data?.session?.access_token;

        if (!accessToken) {
          setExchanges((prev) =>
            prev.map((item) =>
              item.id === exchangeId
                ? {
                    ...item,
                    error: {
                      code: "AUTH_REQUIRED",
                      message: ai.signInRequiredBody,
                      retryable: false,
                    },
                  }
                : item
            )
          );
          return;
        }

        const res = await fetch("/api/ai/discover", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
            "Idempotency-Key": globalThis.crypto?.randomUUID?.() ?? exchangeId,
          },
          signal: controller.signal,
          body: JSON.stringify({
            prompt,
            townId: activeTownId,
            locale: requestLocale,
            budgetMaxRm: effectiveBudget,
            history: historySnapshot,
            conversationContext,
            followUpAction,
            personalizationContext: {
              favouriteMerchantIds: personalization.favourite_merchants
                .map((m) => m.merchant_id)
                .slice(0, 20),
              favouriteProductIds: personalization.favourite_products
                .map((p) => p.item_id)
                .slice(0, 25),
              recentOutletIds: personalization.recent_outlets
                .map((o) => o.outlet_id)
                .slice(0, 20),
            },
          }),
        });

        const data = (await res.json().catch(() => null)) as AiDiscoveryResponse | null;
        if (abortRef.current !== controller) return;
        controller.signal.throwIfAborted();

        if (!res.ok || !data || !data.ok) {
          const errCode = data && !data.ok ? data.error?.code : undefined;
          if (errCode === "AI_DISABLED") {
            onAiDisabled?.();
            setExchanges((prev) => prev.filter((item) => item.id !== exchangeId));
            return;
          }
          const errMessage =
            data && !data.ok && data.error?.message
              ? data.error.message
              : ai.errorUnavailableBody;
          const retryable = data && !data.ok ? data.error.retryable : true;
          setExchanges((prev) =>
            prev.map((item) =>
              item.id === exchangeId
                ? { ...item, error: { code: errCode, message: errMessage, retryable } }
                : item
            )
          );
          return;
        }

        setExchanges((prev) =>
          prev.map((item) => (item.id === exchangeId ? { ...item, response: data } : item))
        );
      } catch (err) {
        if (abortRef.current !== controller) return;
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          setExchanges((prev) => prev.filter((item) => item.id !== exchangeId));
          setStatusNotice(ai.cancelledNotice);
          setInput(prompt);
          return;
        }
        setExchanges((prev) =>
          prev.map((item) =>
            item.id === exchangeId
              ? {
                  ...item,
                  error: { message: ai.errorUnavailableBody, retryable: true },
                }
              : item
          )
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [
      activeTownId,
      ai.cancelledNotice,
      ai.errorUnavailableBody,
      ai.signInRequiredBody,
      aiEnabled,
      budgetMaxRm,
      buildHistory,
      conversationScope,
      exchanges,
      isRegisteredUser,
      loading,
      onAiDisabled,
      personalization.favourite_merchants,
      personalization.favourite_products,
      personalization.recent_outlets,
      spokenLocale,
      stopAllVoiceActivity,
    ]
  );

  const mapVoiceErrorMessage = useCallback(
    (code: AiVoiceErrorCode): string => {
      switch (code) {
        case "unsupported":
          return voiceCopy.unsupportedNotice;
        case "permission_denied":
          return voiceCopy.errorPermissionDenied;
        case "no_microphone":
          return voiceCopy.errorNoMicrophone;
        case "no_speech":
          return voiceCopy.errorNoSpeech;
        case "timeout":
          return voiceCopy.errorTimeout;
        case "network":
          return voiceCopy.errorNetwork;
        case "language_not_supported":
          return micCopy.languageUnavailable;
        case "microphone_timeout":
          return micCopy.initializationTimeout;
        case "no_sound":
          return micCopy.noSound;
        case "sound_without_speech":
          return micCopy.soundWithoutSpeech;
        case "no_transcript":
          return micCopy.noTranscript;
        case "recognition_unavailable":
          return micCopy.recognitionUnavailable;
        case "capture_busy":
          return micCopy.captureBusy;
        case "meter_unavailable":
          return micCopy.meterUnavailable;
        case "cancelled":
          return voiceCopy.cancelledNotice;
        case "interrupted":
          return voiceCopy.errorInterrupted;
        default:
          return voiceCopy.errorGeneric;
      }
    },
    [voiceCopy, micCopy]
  );

  const paintMicrophoneLevel = useCallback((level: number) => {
    if (!meterSeenRef.current) {
      meterSeenRef.current = true;
      setMeterStatus("available");
    }
    const history = meterHistoryRef.current;
    history.push(level);
    if (history.length > MICROPHONE_BARS) history.shift();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const waveform = waveformRef.current;
    if (waveform) {
      for (let index = 0; index < waveform.children.length; index++) {
        const value = reducedMotion
          ? level
          : history[index - (MICROPHONE_BARS - history.length)] ?? 0;
        (waveform.children[index] as HTMLElement).style.transform =
          "scaleY(" + (0.08 + value * 0.92).toFixed(3) + ")";
      }
    }
    // Drive lightweight CSS Voice Glow strictly from real microphone RMS amplitude (zero second mic hook)
    const glow = voiceGlowRef.current;
    if (glow) {
      const glowMetrics = computeVoiceGlowMetrics(level, reducedMotion);
      glow.style.setProperty("--voice-glow-opacity", String(glowMetrics.opacity));
      glow.style.setProperty("--voice-glow-scale-y", String(glowMetrics.scaleY));
    }
  }, []);

  const openVoicePanel = useCallback(
    (mode: "recognition" | "test") => {
      if (loading || aiEnabled === false || !isRegisteredUser || microphoneOperationRef.current) {
        return null;
      }
      const operation = Symbol(mode);
      microphoneOperationRef.current = operation;
      speechAdapterRef.current?.stop();
      setSpeakingExchangeId(null);
      latestTranscriptRef.current = "";
      meterHistoryRef.current = [];
      meterSeenRef.current = false;
      setOpenPopover(null);
      setLiveTranscript("");
      setVoiceNotice(null);
      setShowVoiceDisclosure(false);
      setMeterStatus("waiting");
      setVoicePhase("connecting");
      setVoiceMode(mode);
      return operation;
    },
    [aiEnabled, isRegisteredUser, loading]
  );

  const beginVoiceRecognition = useCallback(() => {
    const adapter = voiceAdapterRef.current;
    if (!adapter?.supported) {
      setVoiceNotice({ kind: "error", text: voiceCopy.unsupportedNotice });
      return;
    }
    const operation = openVoicePanel("recognition");
    if (!operation) return;
    const current = () => microphoneOperationRef.current === operation;
    if (!adapter.supportsTrackInput) setMeterStatus("unavailable");

    adapter.startListening({
      locale: spokenLocale,
      langTag: spokenLocale === "en" && useUsEnglish ? "en-US" : undefined,
      deviceId: microphoneDeviceId || undefined,
      onPhase: (phase) => {
        if (current()) setVoicePhase(phase);
      },
      // Existing injected adapters may only implement onStart.
      onStart: () => {
        if (current() && adapter.supportsTrackInput === undefined)
          setVoicePhase("microphone_ready");
      },
      onLevel: (level) => {
        if (current()) paintMicrophoneLevel(level);
      },
      onMeterUnavailable: () => {
        if (current()) setMeterStatus("unavailable");
      },
      onDevices: (devices) => {
        if (current()) setMicrophoneInputs(devices);
      },
      onTranscript: (event) => {
        if (!current()) return;
        latestTranscriptRef.current = event.transcript.slice(0, 500);
        setLiveTranscript(latestTranscriptRef.current);
      },
      onError: (code) => {
        if (current())
          setVoiceNotice({
            kind: code === "cancelled" ? "info" : "error",
            text: mapVoiceErrorMessage(code),
          });
      },
      onEnd: (reason) => {
        if (!current()) return;
        microphoneOperationRef.current = null;
        resetVoiceVisuals();
        setVoiceMode(null);
        setLiveTranscript("");
        const draft = latestTranscriptRef.current.trim();
        if (draft && reason !== "cancelled") {
          setInput(draft);
          if (reason === "completed")
            setVoiceNotice({ kind: "info", text: voiceCopy.reviewBeforeSendHint });
          inputRef.current?.focus();
        }
      },
    });
  }, [
    mapVoiceErrorMessage,
    microphoneDeviceId,
    openVoicePanel,
    paintMicrophoneLevel,
    resetVoiceVisuals,
    spokenLocale,
    useUsEnglish,
    voiceCopy.reviewBeforeSendHint,
    voiceCopy.unsupportedNotice,
  ]);

  const beginMicTest = () => {
    const microphone = microphoneRef.current;
    if (!microphone?.supported) return;
    const operation = openVoicePanel("test");
    if (!operation) return;
    const current = () => microphoneOperationRef.current === operation;
    microphoneTestCancelRef.current = startMicrophoneTest(microphone, {
      deviceId: microphoneDeviceId || undefined,
      onReady: () => {
        if (current()) setVoicePhase("microphone_ready");
      },
      onLevel: (sample) => {
        if (current()) paintMicrophoneLevel(sample.level);
      },
      onDevices: (devices) => {
        if (current()) setMicrophoneInputs(devices);
      },
      onEnd: ({ heardSound, error }) => {
        if (!current()) return;
        microphoneOperationRef.current = null;
        microphoneTestCancelRef.current = null;
        resetVoiceVisuals();
        setVoiceMode(null);
        setVoiceNotice(
          error
            ? { kind: "error", text: mapVoiceErrorMessage(error) }
            : { kind: "info", text: heardSound ? micCopy.testHeardSound : micCopy.testNoSound }
        );
      },
    });
  };

  const requestVoiceOperation = (mode: "recognition" | "test") => {
    if (loading || aiEnabled === false || !isRegisteredUser || microphoneOperationRef.current)
      return;
    if (mode === "recognition" && !voiceSupported) {
      setVoiceNotice({ kind: "error", text: voiceCopy.unsupportedNotice });
      return;
    }
    disclosurePurposeRef.current = mode;
    if (!voiceDisclosureAccepted) {
      setShowVoiceDisclosure(true);
      setVoiceNotice(null);
    } else if (mode === "test") {
      beginMicTest();
    } else {
      beginVoiceRecognition();
    }
  };

  const handleAcceptVoiceDisclosureAndSpeak = () => {
    setVoiceDisclosureAccepted(true);
    if (disclosurePurposeRef.current === "test") beginMicTest();
    else beginVoiceRecognition();
  };

  const handleCancelVoiceListening = () => {
    stopAllVoiceActivity();
    latestTranscriptRef.current = "";
    setVoiceNotice({ kind: "info", text: voiceCopy.cancelledNotice });
  };

  const handleToggleReplyPlayback = (exchange: ChatExchange) => {
    const replyText = exchange.response?.reply;
    if (!replyText) return;
    const sAdapter = speechAdapterRef.current;

    // Pressing Stop while this exchange is speaking stops immediately
    if (speakingExchangeId === exchange.id) {
      sAdapter?.stop();
      setSpeakingExchangeId(null);
      return;
    }

    // Stop any active mic recording before speaking
    if (voiceListening) {
      handleCancelVoiceListening();
    }

    if (!sAdapter || !sAdapter.supported) {
      setPlaybackNoticeByExchangeId((prev) => ({
        ...prev,
        [exchange.id]: voiceCopy.playbackUnavailableNotice,
      }));
      return;
    }

    const targetLocale = exchange.responseLocale;
    const langLabel = voiceCopy.languageNames[targetLocale];
    setPlaybackNoticeByExchangeId((prev) => {
      const next = { ...prev };
      delete next[exchange.id];
      return next;
    });

    const started = sAdapter.speak({
      text: replyText,
      locale: targetLocale,
      onStart: () => {
        setSpeakingExchangeId(exchange.id);
        setSpokenExchangeIds((prev) => ({ ...prev, [exchange.id]: true }));
      },
      onEnd: () => {
        setSpeakingExchangeId((prev) => (prev === exchange.id ? null : prev));
      },
      onError: (errCode) => {
        setSpeakingExchangeId((prev) => (prev === exchange.id ? null : prev));
        if (errCode === "interrupted") return;
        const msg =
          errCode === "no_matching_voice"
            ? voiceCopy.playbackNoMatchingVoiceNotice(langLabel)
            : errCode === "unsupported"
            ? voiceCopy.playbackUnavailableNotice
            : voiceCopy.playbackErrorNotice;
        setPlaybackNoticeByExchangeId((prev) => ({ ...prev, [exchange.id]: msg }));
      },
    });

    if (started) {
      setSpeakingExchangeId(exchange.id);
      setSpokenExchangeIds((prev) => ({ ...prev, [exchange.id]: true }));
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleResetChat = () => {
    resetConversation();
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  };

  const handleRetryLast = () => {
    const last = lastSubmittedRef.current;
    if (!last) return;
    setExchanges((prev) => prev.slice(0, -1));
    void submitPrompt(last.prompt, last.budget, last.action);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 1024;
    if (
      shouldSubmitComposerOnKeyDown({
        key: e.key,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isComposing: e.nativeEvent.isComposing,
        keyCode: e.keyCode,
        isMobileViewport,
      })
    ) {
      e.preventDefault();
      void submitPrompt(input);
    }
  };

  const followUpResponse = exchanges
    .slice()
    .reverse()
    .find((item) => item.response)?.response;

  const canReset = exchanges.length > 0 || Boolean(input.trim()) || budgetMaxRm !== null;
  const isChatInteractive = aiEnabled !== false && isRegisteredUser;

  if (!isOpen || !portalReady) {
    return null;
  }

  const overlayNode = (
    <div
      data-testid="ask-hitown-ai-portal"
      className="fixed inset-0 z-50 lg:pointer-events-none"
    >
      {/* Mobile dim backdrop (tap outside to close on tablets; desktop stays non-blocking around corner window) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[#003D2B]/40 backdrop-blur-[2px] lg:hidden"
      />

      {/* Responsive Dialog Surface: Mobile 100dvh full-screen sheet -> Desktop bottom-right floating window */}
      <div
        ref={dialogRef}
        id="hitown-ai-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hitown-ai-dialog-title"
        data-hitown-modal="open"
        data-testid="ask-hitown-ai"
        style={mobileViewportStyle}
        className={`hitown-ai-overlay-enter pointer-events-auto fixed inset-x-0 top-0 h-[100dvh] w-full flex flex-col bg-[#FFFDF8] shadow-2xl overflow-hidden lg:inset-auto lg:bottom-6 lg:right-6 lg:rounded-3xl lg:border lg:border-[#003D2B]/14 lg:shadow-[0_24px_64px_rgba(0,61,43,0.24)] ${
          !isChatInteractive
            ? "lg:w-[min(420px,calc(100vw-2rem))] lg:h-auto lg:max-h-[min(420px,calc(100dvh-3rem))]"
            : desktopExpanded
            ? "lg:w-[min(520px,calc(100vw-2rem))] lg:h-[min(780px,calc(100dvh-2.5rem))]"
            : "lg:w-[min(448px,calc(100vw-2rem))] lg:h-[min(700px,calc(100dvh-3rem))]"
        }`}
      >
        {/* 1. Compact Fixed Header */}
        <header className="shrink-0 bg-[#003D2B] text-white px-3.5 pb-3 sm:px-4 pt-safe border-b border-white/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFC400] text-[#003D2B] shadow-xs">
                <Sparkles className="h-4 w-4" strokeWidth={2.5} />
              </span>
              <div className="min-w-0">
                <h2
                  id="hitown-ai-dialog-title"
                  className="text-sm font-extrabold leading-tight text-white truncate"
                >
                  {ai.title}
                </h2>
                <p
                  data-testid="ask-hitown-ai-town"
                  className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#E8F3EC]/90 truncate"
                >
                  <MapPin className="h-3 w-3 text-[#FFC400] shrink-0" />
                  <span className="truncate">{activeTownName}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isChatInteractive && canReset && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  data-testid="ask-hitown-ai-new-chat"
                  aria-label={ai.newChatCta}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-white/12 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden xs:inline sm:inline">{ai.newChatCta}</span>
                </button>
              )}

              {isChatInteractive && (
                <button
                  type="button"
                  onClick={() => setDesktopExpanded((prev) => !prev)}
                  data-testid="ask-hitown-ai-expand-toggle"
                  aria-label={desktopExpanded ? floatingCopy.compactCta : floatingCopy.expandCta}
                  title={desktopExpanded ? floatingCopy.compactCta : floatingCopy.expandCta}
                  className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/90 hover:bg-white/20 hover:text-white transition-colors"
                >
                  {desktopExpanded ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
              )}

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                data-testid="ask-hitown-ai-close"
                aria-label={floatingCopy.minimizeCta}
                title={floatingCopy.minimizeCta}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 text-white hover:bg-white/22 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* 2. Independently Scrollable Conversation Body (`flex-1 min-h-0`) */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            data-testid="ask-hitown-ai-messages"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3.5 sm:px-4 space-y-3.5"
          >
            {aiEnabled === false ? (
              <div
                data-testid="ask-hitown-ai-disabled"
                className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="h-4 w-4 text-[#FF6500] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#003D2B]">{ai.disabledTitle}</p>
                    <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                      {ai.disabledBody}
                    </p>
                  </div>
                </div>
                <Link
                  href="/explore"
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#003D2B] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#004e38] transition-colors"
                >
                  <span>{ai.browseExploreCta}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#FFC400]" />
                </Link>
              </div>
            ) : !isRegisteredUser ? (
              <div
                data-testid="ask-hitown-ai-guest-gate"
                className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/10 text-[#FF6500]">
                    <Lock className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#003D2B]">
                      {ai.signInRequiredTitle}
                    </p>
                    <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                      {ai.signInRequiredBody}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/me#account"
                    onClick={onClose}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
                  >
                    <span>{ai.signInCta}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/explore"
                    onClick={onClose}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-white border border-[#003D2B]/15 px-3.5 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                  >
                    <span>{ai.browseExploreCta}</span>
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {/* Welcome & Suggested Discovery Prompts (before first turn) */}
                {exchanges.length === 0 && (
                  <div className="space-y-3 pt-1">
                    <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3.5 space-y-1">
                      <p className="text-xs font-extrabold text-[#003D2B]">
                        {ai.subtitle(activeTownName)}
                      </p>
                      <p className="text-[11px] text-[#667085] leading-relaxed">
                        {ai.groundedFootnote}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-extrabold text-[#667085]">
                        {ai.suggestedTitle}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {[...copy.prompts, ...(eventsAvailable ? [copy.eventsPrompt] : [])].map(
                          (suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              disabled={loading}
                              onClick={() => void submitPrompt(suggestion)}
                              className="min-h-[38px] rounded-2xl bg-white border border-[#003D2B]/14 px-3 py-2 text-left text-xs font-bold text-[#003D2B] hover:border-[#FF6500] hover:bg-[#FFF7E8]/80 active:scale-[0.99] transition-all disabled:opacity-50"
                            >
                              {suggestion}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {statusNotice && (
                  <p className="text-xs font-semibold text-[#667085]" role="status">
                    {statusNotice}
                  </p>
                )}

                {/* Conversation Thread & Grounded Recommendations */}
                {exchanges.length > 0 && (
                  <div className="space-y-3.5">
                    {exchanges.map((item) => (
                      <div key={item.id} className="space-y-2.5">
                        {/* Customer Prompt Bubble */}
                        <div className="flex justify-end">
                          <div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#003D2B] px-3.5 py-2.5 text-xs sm:text-[13px] font-semibold text-white leading-relaxed break-words">
                            <span>{item.userPrompt}</span>
                            {item.budgetMaxRm ? (
                              <span className="ml-2 inline-block rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B] align-middle">
                                {ai.budgetUnderRm(item.budgetMaxRm)}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {/* Pending Response with Libraries.dev Thinking Orb */}
                        {!item.response && !item.error && loading && (
                          <div
                            role="status"
                            aria-live="polite"
                            data-testid="ask-hitown-ai-pending"
                            className="inline-flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-[#FFF7E8] border border-[#003D2B]/10 px-3.5 py-2.5 text-xs font-bold text-[#003D2B]"
                          >
                            <AiThinkingOrb label={ai.loadingText} />
                            <span>{ai.loadingText}</span>
                          </div>
                        )}

                        {/* Error / Unavailable Fallback */}
                        {item.error && (
                          <div
                            role="alert"
                            className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start gap-2">
                              <AlertCircle className="h-4 w-4 text-[#FF6500] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold text-[#003D2B]">
                                  {item.error.code === "QUOTA_EXCEEDED"
                                    ? AI_DISCOVERY_QUOTA_COPY[locale].modelTitle
                                    : item.error.code === "DIRECT_QUOTA_EXCEEDED"
                                    ? AI_DISCOVERY_QUOTA_COPY[locale].directTitle
                                    : item.error.code === "CONCURRENCY_LIMIT"
                                    ? ai.concurrencyBusyTitle
                                    : item.error.code === "AUTH_REQUIRED" ||
                                      item.error.code === "ANONYMOUS_NOT_ALLOWED"
                                    ? ai.signInRequiredTitle
                                    : ai.errorUnavailableTitle}
                                </p>
                                <p className="mt-0.5 text-xs text-[#667085] leading-relaxed">
                                  {item.error.message}
                                </p>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {item.error.retryable && (
                                <button
                                  type="button"
                                  onClick={handleRetryLast}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#FF6500] px-3 py-1.5 text-xs font-extrabold text-white"
                                >
                                  <RefreshCw className="h-3.5 w-3.5" />
                                  <span>{ai.retryCta}</span>
                                </button>
                              )}
                              <Link
                                href="/explore"
                                onClick={onClose}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-white border border-[#003D2B]/15 px-3 py-1.5 text-xs font-extrabold text-[#003D2B]"
                              >
                                <span>{ai.browseExploreCta}</span>
                                <ArrowRight className="h-3.5 w-3.5 text-[#FF6500]" />
                              </Link>
                            </div>
                          </div>
                        )}

                        {/* Grounded AI Answer & Cards */}
                        {item.response && (
                          <div className="rounded-2xl rounded-bl-md bg-[#FFF7E8]/90 border border-[#003D2B]/10 p-3.5 space-y-3">
                            <p className="text-xs sm:text-[13px] text-[#202520] leading-relaxed whitespace-pre-line break-words">
                              {item.response.reply}
                            </p>

                            {/* On-Demand Spoken Reply Playback (Play / Stop / Replay — never auto-plays) */}
                            {(() => {
                              void voicesVersion;
                              const isSpeaking = speakingExchangeId === item.id;
                              const hasSpokenOnce = Boolean(spokenExchangeIds[item.id]);
                              const hasMatchingVoice =
                                speechSupported &&
                                Boolean(
                                  speechAdapterRef.current?.hasVoiceForLocale(item.responseLocale)
                                );
                              const playbackNote = playbackNoticeByExchangeId[item.id];
                              const langLabel = voiceCopy.languageNames[item.responseLocale];

                              return (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {speechSupported && hasMatchingVoice ? (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleReplyPlayback(item)}
                                      aria-pressed={isSpeaking}
                                      data-testid={`ask-hitown-ai-listen-${item.id}`}
                                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold border transition-all ${
                                        isSpeaking
                                          ? "bg-[#003D2B] text-white border-[#003D2B]"
                                          : "bg-white text-[#003D2B] border-[#003D2B]/15 hover:border-[#FF6500]"
                                      }`}
                                    >
                                      {isSpeaking ? (
                                        <>
                                          <Square className="h-3.5 w-3.5 fill-current text-[#FFC400]" />
                                          <span>{voiceCopy.stopSpeakingCta}</span>
                                        </>
                                      ) : hasSpokenOnce ? (
                                        <>
                                          <RotateCcw className="h-3.5 w-3.5 text-[#FF6500]" />
                                          <span>{voiceCopy.replayCta}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Volume2 className="h-3.5 w-3.5 text-[#FF6500]" />
                                          <span>{voiceCopy.listenCta}</span>
                                        </>
                                      )}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] font-medium text-[#667085]">
                                      {!speechSupported
                                        ? voiceCopy.playbackUnavailableNotice
                                        : voiceCopy.playbackNoMatchingVoiceNotice(langLabel)}
                                    </span>
                                  )}
                                  {isSpeaking && (
                                    <span
                                      role="status"
                                      aria-live="polite"
                                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003D2B]"
                                    >
                                      <span className="inline-block h-2 w-2 rounded-full bg-[#FF6500] motion-safe:animate-pulse" />
                                      {voiceCopy.speakingStatus}
                                    </span>
                                  )}
                                  {playbackNote && (
                                    <span
                                      role="status"
                                      className="text-[11px] font-semibold text-[#667085]"
                                    >
                                      {playbackNote}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Estimated Budget Summary */}
                            {item.response.budget_summary && (
                              <div className="rounded-2xl bg-[#E8F3EC] border border-[#003D2B]/12 p-3 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                                    {ai.estimatedBudgetBadge}
                                  </span>
                                  <span className="text-xs font-extrabold text-[#003D2B]">
                                    {ai.estimatedTotalLabel(
                                      formatMYR(item.response.budget_summary.estimated_total_sen),
                                      item.response.budget_summary.budget_rm
                                    )}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#003D2B]/85 leading-snug">
                                  {item.response.budget_summary.note}
                                </p>
                              </div>
                            )}

                            {/* Honest Data Notes */}
                            {item.response.data_notes.length > 0 && (
                              <div className="rounded-xl bg-white/90 border border-[#003D2B]/10 px-3 py-2 space-y-1">
                                {item.response.data_notes.map((note, idx) => (
                                  <p key={idx} className="text-[11px] font-semibold text-[#667085]">
                                    • {note}
                                  </p>
                                ))}
                              </div>
                            )}

                            {item.response.nearby && (
                              <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                                <span>
                                  {sessionCoordinates &&
                                  [...item.response.merchants, ...item.response.products].some(
                                    (pick) =>
                                      pick.town_id === activeTownId && pick.outlet_coordinates
                                  )
                                    ? copy.nearbyRanked
                                    : copy.nearbyTown}
                                </span>
                                {!sessionCoordinates && (
                                  <button
                                    type="button"
                                    onClick={requestSessionLocation}
                                    disabled={sessionLocation.status === "locating"}
                                    className="font-bold text-[#003D2B] underline"
                                  >
                                    {t.location.useMyLocation}
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Grounded Merchant Cards (fixed thumbnail dimensions prevent scroll jump) */}
                            {item.response.merchants.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                                  {ai.merchantsHeading}
                                </p>
                                <div className="grid grid-cols-1 gap-2">
                                  {rankNearbyRecommendations(
                                    item.response.merchants,
                                    activeTownId,
                                    item.response.nearby ? sessionCoordinates : null
                                  ).map(({ item: m, distance }) => (
                                    <Link
                                      key={`${m.merchant_id}::${m.outlet_id}`}
                                      href={m.href}
                                      onClick={onClose}
                                      className="flex items-start gap-2.5 rounded-2xl bg-white p-2.5 border border-[#003D2B]/10 hover:border-[#FF6500] transition-colors"
                                    >
                                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#E8F3EC]">
                                        <MerchantCoverImage
                                          coverImageUrl={m.cover_image_url}
                                          alt={m.merchant_name}
                                          width={56}
                                          height={56}
                                          loading="lazy"
                                          compactPlaceholder
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-1.5">
                                          <p className="truncate text-xs font-extrabold text-[#003D2B]">
                                            {m.merchant_name}
                                          </p>
                                          <span
                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                              m.is_open
                                                ? "bg-[#E8F3EC] text-[#003D2B]"
                                                : "bg-gray-100 text-[#667085]"
                                            }`}
                                          >
                                            {m.is_open ? t.common.open : t.common.closed}
                                          </span>
                                        </div>
                                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#667085] truncate">
                                          <MapPin className="h-3 w-3 text-[#FF6500] shrink-0" />
                                          <span className="truncate">
                                            {m.area_label || m.outlet_name}
                                          </span>
                                        </p>
                                        {m.operating_hours_text && (
                                          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-[#667085] truncate">
                                            <Clock className="h-2.5 w-2.5 shrink-0" />
                                            <span className="truncate">
                                              {m.operating_hours_text}
                                            </span>
                                          </p>
                                        )}
                                        {distance !== null && (
                                          <p className="text-[11px] text-[#667085]">
                                            {formatApproximateDistance(distance, locale)}
                                          </p>
                                        )}
                                        {m.evidence?.map((fact) => (
                                          <p key={fact} className="mt-1 text-[11px] text-[#003D2B]">
                                            {fact}
                                          </p>
                                        ))}
                                        {m.reason && (
                                          <p className="mt-1 line-clamp-2 text-[11px] text-[#202520]">
                                            {m.reason}
                                          </p>
                                        )}
                                        <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-extrabold text-[#FF6500]">
                                          <span>{ai.viewShopCta}</span>
                                          <ArrowRight className="h-3 w-3" />
                                        </span>
                                      </div>
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            )}

                            {item.response.full_menu && (
                              <Link
                                href={item.response.full_menu.href}
                                onClick={onClose}
                                className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-3 py-1.5 text-xs font-bold text-[#003D2B] hover:underline"
                              >
                                {item.response.full_menu.label}
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            )}

                            {/* Grounded Product Cards (fixed thumbnail box prevents scroll shift on load) */}
                            {item.response.products.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                                  {ai.productsHeading}
                                </p>
                                <div className="grid grid-cols-1 gap-2">
                                  {rankNearbyRecommendations(
                                    item.response.products,
                                    activeTownId,
                                    item.response.nearby ? sessionCoordinates : null
                                  ).map(({ item: p, distance }) => (
                                    <Link
                                      key={p.outlet_id + ":" + p.product_id}
                                      href={p.href}
                                      onClick={onClose}
                                      className="flex items-start gap-2.5 rounded-2xl bg-white p-2.5 border border-[#003D2B]/10 hover:border-[#FF6500] transition-colors"
                                    >
                                      <div className="h-13 w-13 shrink-0 overflow-hidden rounded-xl bg-[#E8F3EC]">
                                        <ProductImage
                                          variant="listing"
                                          imageUrl={p.image_url}
                                          alt={p.name}
                                          width={52}
                                          height={52}
                                          loading="lazy"
                                          compactPlaceholder
                                          placeholderLabel={t.common.imageUnavailable}
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-extrabold text-[#202520]">
                                          {p.name}
                                        </p>
                                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#667085] truncate">
                                          <Store className="h-3 w-3 text-[#FF6500] shrink-0" />
                                          <span className="truncate">{p.merchant_name}</span>
                                        </p>
                                        {p.evidence?.map((fact) => (
                                          <p key={fact} className="mt-1 text-[11px] text-[#003D2B]">
                                            {fact}
                                          </p>
                                        ))}
                                        {distance !== null && (
                                          <p className="text-[11px] text-[#667085]">
                                            {formatApproximateDistance(distance, locale)}
                                          </p>
                                        )}
                                        <div className="mt-1 flex items-center justify-between gap-2">
                                          <span className="text-xs font-extrabold text-[#003D2B]">
                                            {formatMYR(p.price_sen)}
                                          </span>
                                          <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-[#FF6500]">
                                            {ai.viewItemCta}
                                            <ArrowRight className="h-3 w-3" />
                                          </span>
                                        </div>
                                      </div>
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Grounded Community Event Cards */}
                            {eventsAvailable && !!item.response.events?.length && (
                              <div className="space-y-2">
                                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                                  {copy.eventsHeading}
                                </p>
                                <div className="grid grid-cols-1 gap-2">
                                  {item.response.events.map((event) => (
                                    <Link
                                      key={event.event_id}
                                      href={event.href}
                                      onClick={onClose}
                                      className="flex items-start gap-2.5 rounded-2xl border border-[#003D2B]/10 bg-white p-2.5 hover:border-[#FF6500] transition-colors"
                                    >
                                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#E8F3EC]">
                                        <MerchantCoverImage
                                          coverImageUrl={event.cover_image_url ?? ""}
                                          alt={event.title}
                                          width={56}
                                          height={56}
                                          loading="lazy"
                                          compactPlaceholder
                                        />
                                      </div>
                                      <div className="min-w-0 space-y-0.5 text-[11px] text-[#667085]">
                                        <p className="text-xs font-extrabold text-[#003D2B]">
                                          {event.title}
                                        </p>
                                        <p>
                                          {
                                            formatEventDateTimeMYT(
                                              event.starts_at,
                                              event.ends_at,
                                              locale
                                            ).compactLabel
                                          }
                                        </p>
                                        <p>
                                          {event.venue} · {event.organizer_name}
                                        </p>
                                        <p>
                                          {
                                            formatEventFeeDisplay(event.participation_fee_sen, {
                                              free: t.events.feeFree,
                                              unspecified: t.events.feeNotSpecified,
                                            }).label
                                          }
                                        </p>
                                      </div>
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}

                    {/* Per-reply follow-up chips from the latest grounded response */}
                    {followUpResponse?.follow_up_actions &&
                      followUpResponse.follow_up_actions.length > 0 &&
                      !loading && (
                        <div className="space-y-1.5 pt-0.5">
                          <p className="text-[11px] font-extrabold text-[#667085]">
                            {ai.followUpTitle}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {followUpResponse.follow_up_actions.map(({ label, action }) => (
                              <button
                                key={JSON.stringify(action)}
                                type="button"
                                onClick={() => void submitPrompt(label, undefined, action)}
                                className="min-h-[34px] rounded-full bg-[#E8F3EC] border border-[#003D2B]/14 px-3 py-1.5 text-xs font-bold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Floating "Jump to latest" pill when scrolled up */}
          {showJumpToLatest && isChatInteractive && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
              <button
                type="button"
                onClick={() => scrollToLatest("smooth")}
                data-testid="ask-hitown-ai-jump-latest"
                className="pointer-events-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#003D2B] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-[0_8px_20px_rgba(0,61,43,0.28)] border border-white/15 hover:bg-[#004e38] transition-colors"
              >
                <ArrowDown className="h-3.5 w-3.5 text-[#FFC400]" />
                <span>{floatingCopy.jumpToLatestCta}</span>
              </button>
            </div>
          )}
        </div>

        {/* 3. Fixed Bottom Composer (`Budget | Voice language` + `Mic | Multiline input | Send/Stop`) */}
        {isChatInteractive && (
          <footer className="relative shrink-0 border-t border-[#003D2B]/10 bg-white px-3 pt-2.5 pb-safe sm:px-3.5 space-y-2">
            {/* Pre-First-Use Voice Privacy Disclosure (explicit opt-in before first microphone prompt) */}
            {showVoiceDisclosure && (
              <div
                role="region"
                aria-label={voiceCopy.disclosureTitle}
                data-testid="ask-hitown-ai-voice-disclosure"
                className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/30 p-3 space-y-2"
              >
                <p className="text-xs font-extrabold text-[#003D2B] flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{voiceCopy.disclosureTitle}</span>
                </p>
                <p className="text-[11px] text-[#667085] leading-relaxed">
                  {voiceCopy.disclosureBody}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAcceptVoiceDisclosureAndSpeak}
                    data-testid="ask-hitown-ai-voice-disclosure-continue"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold btn-tactile-orange"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>
                      {disclosurePurposeRef.current === "test"
                        ? micCopy.testMicrophone
                        : voiceCopy.disclosureContinueCta}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowVoiceDisclosure(false);
                      inputRef.current?.focus();
                    }}
                    className="inline-flex min-h-[38px] items-center rounded-xl bg-white border border-[#003D2B]/15 px-3 py-1.5 text-xs font-bold text-[#003D2B]"
                  >
                    {voiceCopy.disclosureTypeInsteadCta}
                  </button>
                </div>
              </div>
            )}

            {/* Active Voice Capture + Real RMS Waveform + RMS-Driven CSS Voice Glow */}
            {voiceListening && (
              <div
                data-testid="ask-hitown-ai-voice-listening"
                className="relative overflow-hidden space-y-2 rounded-2xl border-2 border-[#FF6500] bg-[#FFF7E8] p-3"
              >
                {/* RMS-driven bottom glow beam (zero when silent, driven strictly by microphone.ts) */}
                <div
                  ref={voiceGlowRef}
                  aria-hidden="true"
                  data-testid="ask-hitown-ai-voice-glow"
                  className="hitown-voice-glow pointer-events-none absolute inset-x-0 bottom-0 h-10"
                />

                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div
                    className="flex items-center gap-2 text-xs font-extrabold text-[#003D2B] min-w-0"
                    role="status"
                    aria-live="polite"
                  >
                    <Mic className="h-4 w-4 shrink-0 text-[#FF6500]" aria-hidden="true" />
                    <span className="truncate">
                      {voiceMode === "test" && voicePhase !== "connecting"
                        ? micCopy.testReady
                        : micCopy.phases[voicePhase] +
                          (voiceMode === "recognition" ? " · " + voiceLanguageLabel : "")}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {voiceMode === "recognition" &&
                      voicePhase !== "connecting" &&
                      voicePhase !== "processing" && (
                        <button
                          type="button"
                          onClick={() => voiceAdapterRef.current?.stopListening()}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-xl bg-[#003D2B] px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          <Square className="h-3 w-3 fill-current" /> {voiceCopy.stopListeningCta}
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={handleCancelVoiceListening}
                      data-testid="ask-hitown-ai-voice-cancel"
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-[#003D2B]/20 bg-white px-2.5 py-1 text-[11px] font-bold text-[#003D2B]"
                    >
                      <X className="h-3 w-3" /> {voiceCopy.cancelListeningCta}
                    </button>
                  </div>
                </div>

                <div
                  hidden={meterStatus !== "available"}
                  role="img"
                  aria-label={micCopy.meterLabel}
                  data-testid="ask-hitown-ai-waveform"
                  className="relative z-10 rounded-xl border border-[#003D2B]/10 bg-[#E8F3EC]/90 px-3 py-1.5"
                >
                  <div
                    ref={waveformRef}
                    aria-hidden="true"
                    className="flex h-8 min-w-0 items-center gap-1 sm:gap-1.5"
                  >
                    {Array.from({ length: MICROPHONE_BARS }, (_, index) => (
                      <span
                        key={index}
                        style={{ transform: "scaleY(0.08)" }}
                        className="h-full min-w-0 flex-1 rounded-full bg-[#003D2B] origin-center transition-transform duration-75 motion-reduce:transition-none"
                      />
                    ))}
                  </div>
                </div>

                {meterStatus === "unavailable" && (
                  <p className="relative z-10 text-[11px] text-[#667085]">
                    {micCopy.meterUnavailable}
                  </p>
                )}

                {voiceMode === "test" ? (
                  <p className="relative z-10 text-[11px] text-[#667085]">{micCopy.testHint}</p>
                ) : (
                  <p
                    data-testid="ask-hitown-ai-voice-transcript"
                    className="relative z-10 break-words text-xs sm:text-sm text-[#202520]"
                  >
                    {liveTranscript || voiceCopy.listeningHint}
                  </p>
                )}
              </div>
            )}

            {/* Voice Notice + Explicit Mic Test Action */}
            {voiceNotice && !voiceListening && (
              <div
                data-testid="ask-hitown-ai-voice-status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#003D2B]/15 bg-[#E8F3EC] px-3 py-2 text-xs text-[#003D2B]"
              >
                <p
                  role={voiceNotice.kind === "error" ? "alert" : "status"}
                  className="min-w-0 flex-1 leading-snug"
                >
                  {voiceNotice.text}
                </p>
                {voiceNotice.kind === "error" && microphoneSupported && (
                  <button
                    type="button"
                    onClick={() => requestVoiceOperation("test")}
                    data-testid="ask-hitown-ai-test-microphone"
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border border-[#003D2B]/20 bg-white px-2.5 py-1 text-[11px] font-bold"
                  >
                    <Mic className="h-3.5 w-3.5" /> {micCopy.testMicrophone}
                  </button>
                )}
              </div>
            )}

            {/* Compact Preference Row (`Budget` | `Voice language`) with upward popovers */}
            <div
              ref={popoverContainerRef}
              className="relative flex flex-wrap items-center gap-1.5"
            >
              {/* Budget Selector Trigger */}
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openPopover === "budget"}
                aria-label={`${ai.budgetLabel}: ${floatingCopy.budgetShort(budgetMaxRm, ai.budgetAny)}`}
                data-testid="ask-hitown-ai-budget-trigger"
                onClick={() => setOpenPopover((prev) => (prev === "budget" ? null : "budget"))}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                  budgetMaxRm !== null
                    ? "border-[#FF6500] bg-[#FF6500]/12 text-[#003D2B]"
                    : "border-[#003D2B]/14 bg-[#FFF7E8] text-[#003D2B] hover:border-[#FF6500]"
                }`}
              >
                <Wallet className="h-3.5 w-3.5 text-[#FF6500] shrink-0" />
                <span>
                  {ai.budgetLabel}:{" "}
                  {floatingCopy.budgetShort(budgetMaxRm, ai.budgetAny)}
                </span>
                <ChevronDown className="h-3 w-3 opacity-70 shrink-0" />
              </button>

              {/* Voice Language Selector Trigger */}
              {voiceSupported && (
                <button
                  type="button"
                  disabled={voiceListening}
                  aria-haspopup="menu"
                  aria-expanded={openPopover === "voice"}
                  aria-label={`${voiceCopy.spokenLanguageLabel}: ${voiceLanguageLabel}`}
                  data-testid="ask-hitown-ai-voice-lang"
                  onClick={() => setOpenPopover((prev) => (prev === "voice" ? null : "voice"))}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-[#003D2B]/14 bg-[#FFF7E8] px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5 text-[#003D2B] shrink-0" />
                  <span className="max-w-[130px] truncate">{voiceLanguageLabel}</span>
                  <ChevronDown className="h-3 w-3 opacity-70 shrink-0" />
                </button>
              )}

              {/* Upward Budget Popover */}
              {openPopover === "budget" && (
                <div
                  role="menu"
                  aria-label={ai.budgetLabel}
                  data-testid="ask-hitown-ai-budget-popover"
                  className="absolute bottom-full left-0 mb-2 z-20 min-w-[180px] rounded-2xl bg-white p-1.5 shadow-[0_12px_32px_rgba(0,61,43,0.18)] border border-[#003D2B]/14 space-y-0.5"
                >
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={budgetMaxRm === null}
                    onClick={() => {
                      setBudgetMaxRm(null);
                      setOpenPopover(null);
                    }}
                    className={`flex w-full min-h-[36px] items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-bold ${
                      budgetMaxRm === null
                        ? "bg-[#003D2B] text-white"
                        : "text-[#003D2B] hover:bg-[#FFF7E8]"
                    }`}
                  >
                    <span>{ai.budgetAny}</span>
                    {budgetMaxRm === null && <Check className="h-3.5 w-3.5 text-[#FFC400]" />}
                  </button>
                  {BUDGET_PRESETS.map((rm) => {
                    const active = budgetMaxRm === rm;
                    return (
                      <button
                        key={rm}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setBudgetMaxRm(active ? null : rm);
                          setOpenPopover(null);
                        }}
                        className={`flex w-full min-h-[36px] items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-bold ${
                          active
                            ? "bg-[#FF6500] text-white"
                            : "text-[#003D2B] hover:bg-[#FFF7E8]"
                        }`}
                      >
                        <span>{ai.budgetUnderRm(rm)}</span>
                        {active && <Check className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Upward Voice Language & Mic Input Popover */}
              {openPopover === "voice" && voiceSupported && (
                <div
                  role="menu"
                  aria-label={voiceCopy.spokenLanguageLabel}
                  data-testid="ask-hitown-ai-voice-lang-popover"
                  className="absolute bottom-full left-0 mb-2 z-20 min-w-[210px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white p-1.5 shadow-[0_12px_32px_rgba(0,61,43,0.18)] border border-[#003D2B]/14 space-y-0.5"
                >
                  {VOICE_LOCALES.map(({ locale: langCode, tag }) => {
                    const active =
                      spokenLocale === langCode &&
                      (langCode !== "en" || useUsEnglish === (tag === "en-US"));
                    return (
                      <button
                        key={tag}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSpokenLocale(langCode);
                          setUseUsEnglish(tag === "en-US");
                          setOpenPopover(null);
                        }}
                        className={`flex w-full min-h-[36px] items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-bold ${
                          active
                            ? "bg-[#003D2B] text-white"
                            : "text-[#003D2B] hover:bg-[#FFF7E8]"
                        }`}
                      >
                        <span>
                          {tag === "en-US" ? micCopy.englishUs : voiceCopy.languageNames[langCode]}
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-[#FFC400]" />}
                      </button>
                    );
                  })}

                  {microphoneInputs.length > 0 && (
                    <div className="mt-1 border-t border-[#003D2B]/10 pt-1.5 px-2 pb-1">
                      <label className="block space-y-1 text-[11px] font-bold text-[#003D2B]">
                        <span>{micCopy.microphoneInput}</span>
                        <select
                          value={microphoneDeviceId}
                          onChange={(event) => setMicrophoneDeviceId(event.target.value)}
                          className="w-full rounded-xl border border-[#003D2B]/20 bg-[#FFF7E8] px-2 py-1.5 text-xs"
                        >
                          <option value="">{micCopy.defaultInput}</option>
                          {microphoneInputs.map(({ deviceId, label }, index) => (
                            <option key={deviceId} value={deviceId}>
                              {label || micCopy.unnamedInput(index + 1)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Main Composer Row: Mic | Expandable Multiline Textarea | Send / Stop */}
            <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
              {!loading && !voiceListening && (
                <button
                  type="button"
                  onClick={() => requestVoiceOperation("recognition")}
                  disabled={!voiceAdapterReady}
                  aria-label={voiceCopy.speakCta + " (" + voiceLanguageLabel + ")"}
                  title={voiceCopy.speakCta + " (" + voiceLanguageLabel + ")"}
                  data-testid="ask-hitown-ai-mic"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#003D2B]/15 bg-[#E8F3EC] text-[#003D2B] hover:border-[#FF6500] transition-colors disabled:opacity-50"
                >
                  {voiceSupported ? (
                    <Mic className="h-4.5 w-4.5 text-[#FF6500]" />
                  ) : (
                    <MicOff className="h-4.5 w-4.5" />
                  )}
                </button>
              )}

              <div className="relative flex-1 min-w-0">
                <textarea
                  ref={inputRef}
                  name="ai_prompt"
                  rows={1}
                  maxLength={500}
                  value={input}
                  disabled={loading}
                  onKeyDown={handleTextareaKeyDown}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (voiceNotice?.kind === "info") {
                      setVoiceNotice(null);
                    }
                  }}
                  placeholder={ai.inputPlaceholder}
                  aria-label={ai.inputPlaceholder}
                  data-testid="ask-hitown-ai-input"
                  className="block w-full min-h-[44px] max-h-[120px] resize-none overflow-y-auto rounded-2xl bg-[#FFF7E8]/80 border border-[#003D2B]/15 px-3.5 py-2.5 text-sm font-medium text-[#202520] placeholder:text-[#667085] leading-snug focus:border-[#FF6500] focus:bg-white focus:ring-2 focus:ring-[#FF6500]/15 focus:outline-none disabled:opacity-60"
                />
              </div>

              {loading ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  data-testid="ask-hitown-ai-cancel"
                  aria-label={ai.cancelCta}
                  title={ai.cancelCta}
                  className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-2xl border border-red-200 bg-red-50 px-3 text-xs font-extrabold text-red-700 hover:bg-red-100 transition-colors"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="hidden sm:inline">{ai.cancelCta}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || voiceListening}
                  data-testid="ask-hitown-ai-submit"
                  aria-label={ai.sendCta}
                  title={ai.sendCta}
                  className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-2xl px-3.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">{ai.sendCta}</span>
                </button>
              )}
            </form>

            {/* Compact Footnote / Desktop Shortcut Hint */}
            <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-[#667085] leading-tight">
              <p className="truncate">
                {voiceSupported ? voiceCopy.privacyFootnote : ai.groundedFootnote}
              </p>
              <span className="hidden lg:inline shrink-0 opacity-80">
                {floatingCopy.composerHintDesktop}
              </span>
            </div>
          </footer>
        )}
      </div>
    </div>
  );

  return createPortal(overlayNode, document.body);
}
