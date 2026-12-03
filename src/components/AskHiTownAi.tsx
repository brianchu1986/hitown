"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Store,
  Wallet,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MerchantCoverImage, ProductImage } from "@/components/OptimizedProductImage";
import type {
  AiConversationTurn,
  AiDiscoveryResponse,
  AiDiscoverySuccessResponse,
  AiVoiceSearchAdapter,
} from "@/lib/ai/types";
import { formatMYR } from "@/lib/i18n";

interface AskHiTownAiProps {
  activeTownId: string;
  activeTownName: string;
  variant?: "home" | "explore";
  /**
   * Forward-compatible HT-AI02 voice search adapter hook.
   * No microphone button is rendered in HT-AI01.
   */
  voiceAdapter?: AiVoiceSearchAdapter;
}

interface ChatExchange {
  id: string;
  userPrompt: string;
  budgetMaxRm: number | null;
  response?: AiDiscoverySuccessResponse;
  error?: { code?: string; message: string; retryable: boolean };
}

const BUDGET_PRESETS = [15, 30, 50] as const;

export function AskHiTownAi({
  activeTownId,
  activeTownName,
  variant = "home",
  // Reserved for HT-AI02 voice integration (intentionally unused in HT-AI01 UI)
  voiceAdapter: _voiceAdapter,
}: AskHiTownAiProps) {
  const { locale, t, personalization, authMode, authUser } = useApp();
  const ai = t.aiDiscovery;
  const isRegisteredUser = authMode === "authenticated" && Boolean(authUser && !authUser.isAnonymous);

  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(variant === "home");
  const [input, setInput] = useState("");
  const [budgetMaxRm, setBudgetMaxRm] = useState<number | null>(null);
  const [exchanges, setExchanges] = useState<ChatExchange[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastSubmittedRef = useRef<{ prompt: string; budget: number | null } | null>(null);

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

  // Clean up any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Reset conversation when user signs out or switches accounts
  useEffect(() => {
    if (!isRegisteredUser) {
      abortRef.current?.abort();
      setLoading(false);
      setExchanges([]);
    }
  }, [isRegisteredUser, authUser?.id]);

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
      const prompt = rawPrompt.trim();
      if (!prompt || loading || aiEnabled === false || !isRegisteredUser) return;

      const effectiveBudget =
        overrideBudget !== undefined ? overrideBudget : budgetMaxRm;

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
        { id: exchangeId, userPrompt: prompt, budgetMaxRm: effectiveBudget },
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
            locale,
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
      locale,
      personalization.favourite_merchants,
      personalization.favourite_products,
      personalization.recent_outlets,
    ]
  );

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleResetChat = () => {
    abortRef.current?.abort();
    setLoading(false);
    setExchanges([]);
    setStatusNotice(null);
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
          {/* Prompt Input Form */}
          <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                type="text"
                name="ai_prompt"
                maxLength={500}
                value={input}
                disabled={loading}
                onChange={(e) => setInput(e.target.value)}
                placeholder={ai.inputPlaceholder}
                aria-label={ai.inputPlaceholder}
                data-testid="ask-hitown-ai-input"
                className="w-full min-h-[44px] rounded-2xl bg-[#FFF7E8]/75 border border-[#003D2B]/15 px-3.5 py-2.5 text-sm font-medium text-[#202520] placeholder:text-[#667085] focus:border-[#FF6500] focus:bg-white focus:ring-2 focus:ring-[#FF6500]/15 focus:outline-none disabled:opacity-60"
              />
            </div>

            {loading ? (
              <button
                type="button"
                onClick={handleCancel}
                data-testid="ask-hitown-ai-cancel"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-extrabold text-red-700 hover:bg-red-100 transition-colors"
              >
                <X className="h-4 w-4" />
                <span>{ai.cancelCta}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                data-testid="ask-hitown-ai-submit"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-2xl px-5 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{ai.sendCta}</span>
              </button>
            )}
          </form>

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
                {ai.suggestedPrompts.map((suggestion) => (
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

                      {/* Grounded Merchant Cards */}
                      {item.response.merchants.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                            {ai.merchantsHeading}
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {item.response.merchants.map((m) => (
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
                            {item.response.products.map((p) => (
                              <Link
                                key={p.product_id}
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

          {/* Grounded Trust Footnote */}
          <p className="text-[10px] font-medium text-[#667085] leading-snug">
            {ai.groundedFootnote}
          </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
