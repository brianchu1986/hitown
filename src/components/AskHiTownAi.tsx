"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MicOff,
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
  AiSpeechSynthesisAdapter,
  AiVoiceErrorCode,
  AiVoiceSearchAdapter,
} from "@/lib/ai/types";
import {
  createBrowserSpeechRecognitionAdapter,
  createBrowserSpeechSynthesisAdapter,
} from "@/lib/ai/voice";
import { AI_CONTEXTUAL_DISCOVERY_COPY, formatMYR } from "@/lib/i18n";
import { rankNearbyRecommendations, redactCoordinateText } from "@/lib/ai/intent";
import { formatEventDateTimeMYT, formatEventFeeDisplay, isEventsEnabledInCategories } from "@/lib/events-shared";
import { evaluateSessionGpsQuality, formatApproximateDistance } from "@/lib/location";
import type { Locale } from "@/types/hitown";

interface AskHiTownAiProps {
  activeTownId: string;
  activeTownName: string;
  variant?: "home" | "explore";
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
const VOICE_LOCALES: readonly Locale[] = ["en", "bm", "zh"] as const;

export function AskHiTownAi({
  activeTownId,
  activeTownName,
  variant = "home",
  voiceAdapter: injectedVoiceAdapter,
  speechAdapter: injectedSpeechAdapter,
}: AskHiTownAiProps) {
  const pathname = usePathname();
  const { locale, t, personalization, authMode, authUser, categories, sessionLocation, requestSessionLocation } = useApp();
  const copy = AI_CONTEXTUAL_DISCOVERY_COPY[locale];
  const eventsAvailable = isEventsEnabledInCategories(categories);
  const sessionCoordinates = sessionLocation.status === "granted" && !evaluateSessionGpsQuality(sessionLocation).isStale
    ? sessionLocation.coordinates : null;
  const ai = t.aiDiscovery;
  const voiceCopy = ai.voice;
  const isRegisteredUser = authMode === "authenticated" && Boolean(authUser && !authUser.isAnonymous);

  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(variant === "home");
  const [input, setInput] = useState("");
  const [budgetMaxRm, setBudgetMaxRm] = useState<number | null>(null);
  const [exchanges, setExchanges] = useState<ChatExchange[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // HT-AI02 Voice input & spoken reply playback state (strictly client-side, never auto-started)
  const [spokenLocale, setSpokenLocale] = useState<Locale>(locale);
  const [voiceAdapterReady, setVoiceAdapterReady] = useState(Boolean(injectedVoiceAdapter));
  const [voiceSupported, setVoiceSupported] = useState(Boolean(injectedVoiceAdapter?.supported));
  const [speechSupported, setSpeechSupported] = useState(Boolean(injectedSpeechAdapter?.supported));
  const [voicesVersion, setVoicesVersion] = useState(0);
  const [voiceDisclosureAccepted, setVoiceDisclosureAccepted] = useState(false);
  const [showVoiceDisclosure, setShowVoiceDisclosure] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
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
  const lastSubmittedRef = useRef<{ prompt: string; budget: number | null } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const voiceAdapterRef = useRef<AiVoiceSearchAdapter | null>(injectedVoiceAdapter ?? null);
  const speechAdapterRef = useRef<AiSpeechSynthesisAdapter | null>(injectedSpeechAdapter ?? null);
  const preListenInputRef = useRef<string>("");
  const latestTranscriptRef = useRef<string>("");
  const prevPathnameRef = useRef<string>(pathname);

  // Check server-side HITOWN_AI_ENABLED (and optional server-enforced controlled test-account
  // access for registered users) without triggering any paid model calls
  useEffect(() => {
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
        if (active) setAiEnabled(data?.enabled === true);
      } catch {
        if (active) setAiEnabled(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isRegisteredUser, authUser?.id]);

  // Initialize browser speech adapters strictly on client after hydration (never starts mic or audio)
  useEffect(() => {
    const vAdapter = injectedVoiceAdapter ?? createBrowserSpeechRecognitionAdapter();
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
  }, [locale]);

  const stopAllVoiceActivity = useCallback(() => {
    const vAdapter = voiceAdapterRef.current;
    if (vAdapter) {
      if (vAdapter.cancelListening) {
        vAdapter.cancelListening();
      } else {
        vAdapter.stopListening();
      }
    }
    speechAdapterRef.current?.stop();
    setVoiceListening(false);
    setLiveTranscript("");
    setSpeakingExchangeId(null);
  }, []);

  // Clean up any in-flight request or active voice session on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      voiceAdapterRef.current?.cancelListening?.();
      speechAdapterRef.current?.stop();
    };
  }, []);

  // Stop listening & speech playback immediately on route navigation
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      stopAllVoiceActivity();
    }
  }, [pathname, stopAllVoiceActivity]);

  // Stop active voice session if panel collapses
  useEffect(() => {
    if (!expanded) {
      stopAllVoiceActivity();
    }
  }, [expanded, stopAllVoiceActivity]);

  // Reset conversation & stop voice when user signs out or switches accounts
  useEffect(() => {
    if (!isRegisteredUser) {
      abortRef.current?.abort();
      stopAllVoiceActivity();
      setLoading(false);
      setExchanges([]);
      setShowVoiceDisclosure(false);
      setVoiceNotice(null);
      setPlaybackNoticeByExchangeId({});
    }
  }, [isRegisteredUser, authUser?.id, stopAllVoiceActivity]);

  // Reset conversation notice when town changes
  useEffect(() => {
    setStatusNotice(null);
  }, [activeTownId, locale]);

  const buildHistory = useCallback((items: ChatExchange[]): AiConversationTurn[] => {
    const turns: AiConversationTurn[] = [];
    for (const item of items.slice(-4)) {
      turns.push({ role: "user", content: item.userPrompt });
      if (item.response?.reply) {
        turns.push({ role: "assistant", content: item.response.reply });
      }
    }
    return turns;
  }, []);

  const submitPrompt = useCallback(
    async (rawPrompt: string, overrideBudget?: number | null) => {
      const prompt = redactCoordinateText(rawPrompt).trim();
      if (!prompt || loading || aiEnabled === false || !isRegisteredUser) return;

      stopAllVoiceActivity();
      setVoiceNotice(null);
      setShowVoiceDisclosure(false);

      const effectiveBudget =
        overrideBudget !== undefined ? overrideBudget : budgetMaxRm;
      const requestLocale: Locale = spokenLocale;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setExpanded(true);
      setStatusNotice(null);
      setLoading(true);
      setInput("");
      lastSubmittedRef.current = { prompt, budget: effectiveBudget };

      const exchangeId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const historySnapshot = buildHistory(exchanges);

      setExchanges((prev) => [
        ...prev.slice(-5),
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
          },
          signal: controller.signal,
          body: JSON.stringify({
            prompt,
            townId: activeTownId,
            locale: requestLocale,
            budgetMaxRm: effectiveBudget,
            history: historySnapshot,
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

        if (!res.ok || !data || !data.ok) {
          const errCode = data && !data.ok ? data.error?.code : undefined;
          if (errCode === "AI_DISABLED") {
            setAiEnabled(false);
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
          prev.map((item) =>
            item.id === exchangeId ? { ...item, response: data } : item
          )
        );
      } catch (err) {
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
        }
        setLoading(false);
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
      exchanges,
      isRegisteredUser,
      loading,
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
          return voiceCopy.errorLanguageNotSupported;
        case "cancelled":
          return voiceCopy.cancelledNotice;
        case "interrupted":
          return voiceCopy.errorInterrupted;
        default:
          return voiceCopy.errorGeneric;
      }
    },
    [voiceCopy]
  );

  const beginVoiceRecognition = useCallback(() => {
    const vAdapter = voiceAdapterRef.current;
    if (!vAdapter || !vAdapter.supported) {
      setVoiceNotice({ kind: "error", text: voiceCopy.unsupportedNotice });
      return;
    }
    if (loading || aiEnabled === false || !isRegisteredUser) return;

    // Never play TTS over an active microphone recording
    speechAdapterRef.current?.stop();
    setSpeakingExchangeId(null);

    preListenInputRef.current = input;
    latestTranscriptRef.current = "";
    setLiveTranscript("");
    setVoiceNotice(null);
    setShowVoiceDisclosure(false);
    setVoiceListening(true);

    vAdapter.startListening({
      locale: spokenLocale,
      onStart: () => {
        setVoiceListening(true);
      },
      onTranscript: (event) => {
        const cleanText = event.transcript;
        latestTranscriptRef.current = cleanText;
        setLiveTranscript(cleanText);
        if (cleanText) {
          setInput(cleanText);
        }
      },
      onError: (code) => {
        setVoiceListening(false);
        setLiveTranscript("");
        if (code === "cancelled") {
          setVoiceNotice({ kind: "info", text: voiceCopy.cancelledNotice });
        } else {
          setVoiceNotice({ kind: "error", text: mapVoiceErrorMessage(code) });
        }
      },
      onEnd: (reason) => {
        setVoiceListening(false);
        setLiveTranscript("");
        if (reason === "completed" && latestTranscriptRef.current.trim()) {
          setInput(latestTranscriptRef.current.trim());
          setVoiceNotice({ kind: "info", text: voiceCopy.reviewBeforeSendHint });
          window.setTimeout(() => {
            inputRef.current?.focus();
          }, 0);
        }
      },
    });
  }, [
    aiEnabled,
    input,
    isRegisteredUser,
    loading,
    mapVoiceErrorMessage,
    spokenLocale,
    voiceCopy.cancelledNotice,
    voiceCopy.reviewBeforeSendHint,
    voiceCopy.unsupportedNotice,
  ]);

  const handleMicToggle = () => {
    if (loading || aiEnabled === false || !isRegisteredUser) return;

    // Repeated tap while listening cleanly stops capture so user can review/edit transcript
    if (voiceListening) {
      voiceAdapterRef.current?.stopListening();
      return;
    }

    if (!voiceSupported) {
      setVoiceNotice({ kind: "info", text: voiceCopy.unsupportedNotice });
      return;
    }

    if (!voiceDisclosureAccepted) {
      setShowVoiceDisclosure(true);
      setVoiceNotice(null);
      return;
    }

    beginVoiceRecognition();
  };

  const handleAcceptVoiceDisclosureAndSpeak = () => {
    setVoiceDisclosureAccepted(true);
    setShowVoiceDisclosure(false);
    beginVoiceRecognition();
  };

  const handleCancelVoiceListening = () => {
    if (voiceAdapterRef.current?.cancelListening) {
      voiceAdapterRef.current.cancelListening();
    } else {
      voiceAdapterRef.current?.stopListening();
    }
    latestTranscriptRef.current = "";
    setVoiceListening(false);
    setLiveTranscript("");
    setInput(preListenInputRef.current);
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
    abortRef.current?.abort();
    stopAllVoiceActivity();
    setLoading(false);
    setExchanges([]);
    setStatusNotice(null);
    setVoiceNotice(null);
    setPlaybackNoticeByExchangeId({});
    setSpokenExchangeIds({});
    setInput("");
  };

  const handleRetryLast = () => {
    const last = lastSubmittedRef.current;
    if (!last) return;
    setExchanges((prev) => prev.slice(0, -1));
    void submitPrompt(last.prompt, last.budget);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const latestExchange = exchanges[exchanges.length - 1];

  return (
    <section
      aria-label={ai.title}
      data-testid="ask-hitown-ai"
      className="rounded-3xl bg-white border border-[#003D2B]/12 shadow-[0_8px_28px_rgba(0,61,43,0.06)] overflow-hidden"
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 bg-[#003D2B] px-4 py-3 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFC400] text-[#003D2B] shadow-xs">
            <Sparkles className="h-4 w-4" strokeWidth={2.5} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm font-extrabold leading-tight text-white">
                {ai.title}
              </h2>
              <span className="rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                {ai.badge}
              </span>
            </div>
            <p className="text-[11px] text-[#E8F3EC]/90 truncate">
              {ai.subtitle(activeTownName)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {exchanges.length > 0 && (
            <button
              type="button"
              onClick={handleResetChat}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-white/12 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">{ai.newChatCta}</span>
            </button>
          )}
          {variant === "explore" && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-[#FF6500] px-3 py-1 text-[11px] font-extrabold text-white hover:bg-[#e85c00] transition-colors"
            >
              <span>{expanded ? ai.exploreToggleClose : ai.exploreToggleOpen}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-3.5">
          {aiEnabled === false ? (
            <div
              data-testid="ask-hitown-ai-disabled"
              className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="h-4 w-4 text-[#FF6500] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#003D2B]">{ai.disabledTitle}</p>
                  <p className="mt-0.5 text-xs text-[#667085] leading-relaxed">
                    {ai.disabledBody}
                  </p>
                </div>
              </div>
              <Link
                href="/explore"
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#004e38] transition-colors"
              >
                <span>{ai.browseExploreCta}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#FFC400]" />
              </Link>
            </div>
          ) : !isRegisteredUser ? (
            <div
              data-testid="ask-hitown-ai-guest-gate"
              className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 p-3.5 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/10 text-[#FF6500]">
                  <Lock className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#003D2B]">
                    {ai.signInRequiredTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-[#667085] leading-relaxed">
                    {ai.signInRequiredBody}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/me#account"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
                >
                  <span>{ai.signInCta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/explore"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-white border border-[#003D2B]/15 px-3.5 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                >
                  <span>{ai.browseExploreCta}</span>
                </Link>
              </div>
            </div>
          ) : (
            <>
          {/* Prompt Input Form with Accessible Voice Input */}
          <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                ref={inputRef}
                type="text"
                name="ai_prompt"
                maxLength={500}
                value={input}
                disabled={loading}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (voiceNotice?.kind === "info") {
                    setVoiceNotice(null);
                  }
                }}
                placeholder={ai.inputPlaceholder}
                aria-label={ai.inputPlaceholder}
                data-testid="ask-hitown-ai-input"
                className="w-full min-h-[48px] rounded-2xl bg-[#FFF7E8]/75 border border-[#003D2B]/15 px-3.5 py-2.5 text-sm font-medium text-[#202520] placeholder:text-[#667085] focus:border-[#FF6500] focus:bg-white focus:ring-2 focus:ring-[#FF6500]/15 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!loading && (
                <button
                  type="button"
                  onClick={handleMicToggle}
                  disabled={!voiceAdapterReady}
                  aria-pressed={voiceListening}
                  aria-label={
                    voiceListening
                      ? voiceCopy.stopListeningCta
                      : `${voiceCopy.speakCta} (${voiceCopy.languageNames[spokenLocale]})`
                  }
                  data-testid="ask-hitown-ai-mic"
                  className={`inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border px-3.5 py-2.5 text-xs font-extrabold transition-all active:scale-95 disabled:opacity-50 ${
                    voiceListening
                      ? "bg-red-600 text-white border-red-600 shadow-sm"
                      : voiceSupported
                      ? "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15 hover:border-[#FF6500]"
                      : "bg-gray-100 text-[#667085] border-gray-200"
                  }`}
                >
                  {voiceListening ? (
                    <Square className="h-4 w-4 fill-current" />
                  ) : voiceSupported ? (
                    <Mic className="h-4 w-4 text-[#FF6500]" />
                  ) : (
                    <MicOff className="h-4 w-4" />
                  )}
                  <span>
                    {voiceListening ? voiceCopy.stopListeningCta : voiceCopy.speakCta}
                  </span>
                </button>
              )}

              {loading ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  data-testid="ask-hitown-ai-cancel"
                  className="inline-flex min-h-[48px] flex-1 sm:flex-initial shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-extrabold text-red-700 hover:bg-red-100 transition-colors"
                >
                  <X className="h-4 w-4" />
                  <span>{ai.cancelCta}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || voiceListening}
                  data-testid="ask-hitown-ai-submit"
                  className="inline-flex min-h-[48px] flex-1 sm:flex-initial shrink-0 items-center justify-center gap-1.5 rounded-2xl px-5 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{ai.sendCta}</span>
                </button>
              )}
            </div>
          </form>

          {/* Spoken Language Selector (EN / BM / 中文 — defaults to UI locale, switchable independently) */}
          {voiceSupported && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={voiceCopy.spokenLanguageLabel}
              data-testid="ask-hitown-ai-voice-lang"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#003D2B] mr-1">
                <Mic className="h-3 w-3 text-[#FF6500]" />
                {voiceCopy.spokenLanguageLabel}
              </span>
              {VOICE_LOCALES.map((langCode) => {
                const active = spokenLocale === langCode;
                return (
                  <button
                    key={langCode}
                    type="button"
                    disabled={voiceListening}
                    aria-pressed={active}
                    onClick={() => setSpokenLocale(langCode)}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-[11px] font-extrabold border transition-all disabled:opacity-60 ${
                      active
                        ? "bg-[#003D2B] text-white border-[#003D2B]"
                        : "bg-[#FFF7E8] text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
                    }`}
                  >
                    {voiceCopy.languageNames[langCode]}
                  </button>
                );
              })}
            </div>
          )}

          {/* Pre-First-Use Voice Privacy Disclosure (explicit opt-in before first microphone prompt) */}
          {showVoiceDisclosure && (
            <div
              role="region"
              aria-label={voiceCopy.disclosureTitle}
              data-testid="ask-hitown-ai-voice-disclosure"
              className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/30 p-3.5 space-y-2.5"
            >
              <p className="text-xs font-extrabold text-[#003D2B] flex items-center gap-1.5">
                <Mic className="h-3.5 w-3.5 text-[#FF6500]" />
                <span>{voiceCopy.disclosureTitle}</span>
              </p>
              <p className="text-xs text-[#667085] leading-relaxed">
                {voiceCopy.disclosureBody}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAcceptVoiceDisclosureAndSpeak}
                  data-testid="ask-hitown-ai-voice-disclosure-continue"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>{voiceCopy.disclosureContinueCta}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowVoiceDisclosure(false);
                    inputRef.current?.focus();
                  }}
                  className="inline-flex min-h-[42px] items-center rounded-xl bg-white border border-[#003D2B]/15 px-3.5 py-2 text-xs font-bold text-[#003D2B]"
                >
                  {voiceCopy.disclosureTypeInsteadCta}
                </button>
              </div>
            </div>
          )}

          {/* Active Listening Indicator + Live Interim/Final Transcript + Stop/Cancel */}
          {voiceListening && (
            <div
              role="status"
              aria-live="polite"
              data-testid="ask-hitown-ai-voice-listening"
              className="rounded-2xl bg-[#FFF7E8] border-2 border-[#FF6500] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-600 motion-safe:animate-ping" />
                  <span className="text-xs font-extrabold text-[#003D2B]">
                    {voiceCopy.listeningLabel(voiceCopy.languageNames[spokenLocale])}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => voiceAdapterRef.current?.stopListening()}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#003D2B] px-3 py-1.5 text-xs font-extrabold text-white"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>{voiceCopy.stopListeningCta}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelVoiceListening}
                    data-testid="ask-hitown-ai-voice-cancel"
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white border border-[#003D2B]/15 px-3 py-1.5 text-xs font-bold text-[#003D2B]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{voiceCopy.cancelListeningCta}</span>
                  </button>
                </div>
              </div>
              <p
                data-testid="ask-hitown-ai-voice-transcript"
                className="text-xs font-semibold text-[#202520] leading-relaxed"
              >
                {liveTranscript || voiceCopy.listeningHint}
              </p>
            </div>
          )}

          {/* Accessible Voice Status / Error Announcements (aria-live) */}
          {voiceNotice && !voiceListening && (
            <div
              role={voiceNotice.kind === "error" ? "alert" : "status"}
              aria-live="polite"
              data-testid="ask-hitown-ai-voice-status"
              className={`rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex items-start justify-between gap-2 ${
                voiceNotice.kind === "error"
                  ? "bg-amber-50 border border-amber-200 text-[#003D2B]"
                  : "bg-[#E8F3EC] border border-[#003D2B]/12 text-[#003D2B]"
              }`}
            >
              <span className="leading-relaxed">{voiceNotice.text}</span>
              <button
                type="button"
                onClick={() => setVoiceNotice(null)}
                aria-label="Dismiss"
                className="shrink-0 text-[#667085] hover:text-[#003D2B]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Budget Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ai.budgetLabel}>
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#003D2B] mr-1">
              <Wallet className="h-3.5 w-3.5 text-[#FF6500]" />
              {ai.budgetLabel}
            </span>
            <button
              type="button"
              aria-pressed={budgetMaxRm === null}
              onClick={() => setBudgetMaxRm(null)}
              className={`min-h-[32px] rounded-full px-3 py-1 text-[11px] font-extrabold border transition-all ${
                budgetMaxRm === null
                  ? "bg-[#003D2B] text-white border-[#003D2B]"
                  : "bg-[#FFF7E8] text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
              }`}
            >
              {ai.budgetAny}
            </button>
            {BUDGET_PRESETS.map((rm) => {
              const active = budgetMaxRm === rm;
              return (
                <button
                  key={rm}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBudgetMaxRm(active ? null : rm)}
                  className={`min-h-[32px] rounded-full px-3 py-1 text-[11px] font-extrabold border transition-all ${
                    active
                      ? "bg-[#FF6500] text-white border-[#FF6500]"
                      : "bg-[#FFF7E8] text-[#003D2B] border-[#003D2B]/12 hover:border-[#FF6500]"
                  }`}
                >
                  {ai.budgetUnderRm(rm)}
                </button>
              );
            })}
          </div>

          {/* Suggested Discovery Prompts (shown initially before first turn) */}
          {exchanges.length === 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold text-[#667085]">{ai.suggestedTitle}</p>
              <div className="flex flex-wrap gap-1.5">
                {[...copy.prompts, ...(eventsAvailable ? [copy.eventsPrompt] : [])].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={loading}
                    onClick={() => void submitPrompt(suggestion)}
                    className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 px-3 py-1.5 text-left text-xs font-bold text-[#003D2B] hover:border-[#FF6500] hover:bg-[#FFF7E8]/90 active:scale-[0.99] transition-all disabled:opacity-50"
                  >
                    {suggestion}
                  </button>
                ))}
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
            <div className="space-y-3 pt-1">
              {exchanges.map((item) => (
                <div key={item.id} className="space-y-2.5">
                  {/* Customer Prompt Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#003D2B] px-3.5 py-2 text-xs font-semibold text-white">
                      <span>{item.userPrompt}</span>
                      {item.budgetMaxRm ? (
                        <span className="ml-2 inline-block rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                          {ai.budgetUnderRm(item.budgetMaxRm)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Loading State for Active Turn */}
                  {!item.response && !item.error && loading && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center gap-2 rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 px-3.5 py-3 text-xs font-bold text-[#003D2B]"
                    >
                      <Loader2 className="h-4 w-4 animate-spin text-[#FF6500] shrink-0" />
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
                              ? ai.quotaReachedTitle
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
                    <div className="rounded-2xl bg-[#FFF7E8]/75 border border-[#003D2B]/10 p-3.5 space-y-3">
                      <p className="text-xs sm:text-sm text-[#202520] leading-relaxed whitespace-pre-line">
                        {item.response.reply}
                      </p>

                      {/* On-Demand Spoken Reply Playback (Play / Stop / Replay — never auto-plays) */}
                      {(() => {
                        void voicesVersion;
                        const isSpeaking = speakingExchangeId === item.id;
                        const hasSpokenOnce = Boolean(spokenExchangeIds[item.id]);
                        const hasMatchingVoice =
                          speechSupported &&
                          Boolean(speechAdapterRef.current?.hasVoiceForLocale(item.responseLocale));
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
                                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold border transition-all ${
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
                              <span role="status" className="text-[11px] font-semibold text-[#667085]">
                                {playbackNote}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      {/* Estimated Budget Summary (explicitly distinguished from merchant quote) */}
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
                          <span>{sessionCoordinates && [...item.response.merchants, ...item.response.products]
                            .some((pick) => pick.town_id === activeTownId && pick.outlet_coordinates)
                            ? copy.nearbyRanked : copy.nearbyTown}</span>
                          {!sessionCoordinates && (
                            <button type="button" onClick={requestSessionLocation}
                              disabled={sessionLocation.status === "locating"}
                              className="font-bold text-[#003D2B] underline">
                              {t.location.useMyLocation}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Grounded Merchant Cards */}
                      {item.response.merchants.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                            {ai.merchantsHeading}
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {rankNearbyRecommendations(item.response.merchants, activeTownId,
                              item.response.nearby ? sessionCoordinates : null).map(({ item: m, distance }) => (
                              <Link
                                key={`${m.merchant_id}::${m.outlet_id}`}
                                href={m.href}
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
                                      <span className="truncate">{m.operating_hours_text}</span>
                                    </p>
                                  )}
                                  {distance !== null && (
                                    <p className="text-[11px] text-[#667085]">{formatApproximateDistance(distance, locale)}</p>
                                  )}
                                  {m.evidence?.map((fact) => (
                                    <p key={fact} className="mt-1 text-[11px] text-[#003D2B]">{fact}</p>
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

                      {/* Grounded Product Cards */}
                      {item.response.products.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                            {ai.productsHeading}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {rankNearbyRecommendations(item.response.products, activeTownId,
                              item.response.nearby ? sessionCoordinates : null).map(({ item: p, distance }) => (
                              <Link
                                key={p.outlet_id + ":" + p.product_id}
                                href={p.href}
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
                                    <p key={fact} className="mt-1 text-[11px] text-[#003D2B]">{fact}</p>
                                  ))}
                                  {distance !== null && (
                                    <p className="text-[11px] text-[#667085]">{formatApproximateDistance(distance, locale)}</p>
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
                      {eventsAvailable && !!item.response.events?.length && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                            {copy.eventsHeading}
                          </p>
                          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                            {item.response.events.map((event) => (
                              <Link key={event.event_id} href={event.href}
                                className="flex items-start gap-2.5 rounded-2xl border border-[#003D2B]/10 bg-white p-2.5 hover:border-[#FF6500]">
                                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#E8F3EC]">
                                  <MerchantCoverImage coverImageUrl={event.cover_image_url ?? ""}
                                    alt={event.title} width={56} height={56} loading="lazy" compactPlaceholder />
                                </div>
                                <div className="min-w-0 space-y-0.5 text-[11px] text-[#667085]">
                                  <p className="text-xs font-extrabold text-[#003D2B]">{event.title}</p>
                                  <p>{formatEventDateTimeMYT(event.starts_at, event.ends_at, locale).compactLabel}</p>
                                  <p>{event.venue} · {event.organizer_name}</p>
                                  <p>{formatEventFeeDisplay(event.participation_fee_sen, {
                                    free: t.events.feeFree, unspecified: t.events.feeNotSpecified,
                                  }).label}</p>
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

              {/* Follow-up Prompt Chips from Latest Grounded Response */}
              {latestExchange?.response &&
                latestExchange.response.follow_up_suggestions.length > 0 &&
                !loading && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-extrabold text-[#667085]">
                      {ai.followUpTitle}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {latestExchange.response.follow_up_suggestions.map((followUp) => (
                        <button
                          key={followUp}
                          type="button"
                          onClick={() => void submitPrompt(followUp)}
                          className="rounded-full bg-[#E8F3EC] border border-[#003D2B]/12 px-3 py-1.5 text-xs font-bold text-[#003D2B] hover:border-[#FF6500] transition-colors"
                        >
                          {followUp}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}

          {/* Grounded Trust & Voice Privacy Footnote */}
          <div className="space-y-0.5">
            <p className="text-[10px] font-medium text-[#667085] leading-snug">
              {ai.groundedFootnote}
            </p>
            {voiceSupported && (
              <p className="text-[10px] font-medium text-[#667085] leading-snug">
                {voiceCopy.privacyFootnote}
              </p>
            )}
          </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
