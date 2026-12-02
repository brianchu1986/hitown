"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { StatusTimelineSkeleton } from "@/components/Skeletons";
import { formatMYR } from "@/lib/i18n";
import type { MerchantInquiryStatus, NiagaErrorCode, PublicInquiryStatus } from "@/types/hitown";

const POSITIVE_STEPS: MerchantInquiryStatus[] = [
  "submitted",
  "contacted",
  "confirmed",
  "completed",
];

/**
 * Strictly user-initiated WhatsApp link using normalized phone digits only —
 * NO prefilled private text or inquiry details.
 */
function buildWhatsAppUrl(phoneE164: string): string {
  const digits = phoneE164.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}`;
}

function buildTelHref(phoneE164: string): string {
  const normalized = phoneE164.replace(/[^\d+]/g, "");
  return `tel:${normalized}`;
}

export default function InquiryDetailPage() {
  const params = useParams<{ inquiryId: string }>();
  const searchParams = useSearchParams();
  const { t, getTokenForInquiry, updateGuestInquiryStatus, saveGuestInquiry } = useApp();

  const inquiryId = decodeURIComponent(params.inquiryId || "");
  const queryToken = searchParams.get("token");

  const accessToken = useMemo(
    () => queryToken || getTokenForInquiry(inquiryId) || "",
    [queryToken, getTokenForInquiry, inquiryId]
  );

  const [inquiry, setInquiry] = useState<PublicInquiryStatus | null>(null);
  const [apiMode, setApiMode] = useState<"live" | "mock">("live");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorCode, setErrorCode] = useState<NiagaErrorCode | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchInquiry = useCallback(
    async (opts?: { demoAdvance?: boolean; silent?: boolean }) => {
      if (!accessToken) {
        setLoading(false);
        setIsNetworkError(false);
        setErrorCode("UNAUTHORIZED_TOKEN");
        return;
      }

      if (!opts?.silent) {
        if (inquiry) setRefreshing(true);
        else setLoading(true);
      }

      try {
        const qs = opts?.demoAdvance ? "?demo_advance=1" : "";
        const res = await fetch(`/api/inquiries/${encodeURIComponent(inquiryId)}${qs}`, {
          headers: {
            "x-guest-access-token": accessToken,
          },
          cache: "no-store",
        });
        const data = await res.json();

        if (!res.ok) {
          setIsNetworkError(false);
          setErrorCode(
            (data.error?.code as NiagaErrorCode) ||
              (data.error_code as NiagaErrorCode) ||
              "INTERNAL_ERROR"
          );
          return;
        }

        const loaded: PublicInquiryStatus = data.inquiry;
        setInquiry(loaded);
        if (data.mode === "mock" || data.mode === "live") {
          setApiMode(data.mode);
        }
        setErrorCode(null);
        setIsNetworkError(false);

        // Ensure private token & latest status are synced into local guest history
        const existingLocal = getTokenForInquiry(loaded.hitown_inquiry_id);
        if (existingLocal) {
          updateGuestInquiryStatus(loaded.hitown_inquiry_id, {
            delivery_state: loaded.delivery_state,
            merchant_status: loaded.merchant_status,
            status_version: loaded.status_version,
            updated_at: loaded.updated_at,
          });
        } else {
          saveGuestInquiry({
            hitown_inquiry_id: loaded.hitown_inquiry_id,
            guest_access_token: accessToken,
            merchant_name: loaded.merchant_name,
            outlet_name: loaded.outlet_name,
            estimated_subtotal_sen: loaded.estimated_subtotal_sen,
            item_count: loaded.items.reduce((s, i) => s + i.quantity, 0),
            fulfillment_mode: loaded.fulfillment_mode,
            delivery_state: loaded.delivery_state,
            merchant_status: loaded.merchant_status,
            status_version: loaded.status_version,
            created_at: loaded.created_at,
            updated_at: loaded.updated_at,
          });
        }
      } catch {
        setIsNetworkError(true);
        setErrorCode("TEMPORARILY_UNAVAILABLE");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [accessToken, inquiryId, inquiry, getTokenForInquiry, updateGuestInquiryStatus, saveGuestInquiry]
  );

  useEffect(() => {
    fetchInquiry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inquiryId, accessToken]);

  // Automatic status polling every 15s while inquiry is non-terminal (webhooks disabled)
  useEffect(() => {
    if (!accessToken || !inquiry) return;
    const isTerminal =
      inquiry.merchant_status === "completed" ||
      inquiry.merchant_status === "cancelled" ||
      inquiry.merchant_status === "expired";
    if (isTerminal) return;

    const interval = setInterval(() => {
      fetchInquiry({ silent: true });
    }, 15_000);
    return () => clearInterval(interval);
  }, [accessToken, inquiry, fetchInquiry]);

  const handleCopySecureLink = async () => {
    if (!accessToken) return;
    const url = `${window.location.origin}/requests/${encodeURIComponent(inquiryId)}?token=${encodeURIComponent(accessToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="min-h-dvh bg-[#FFF7E8] pb-10">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#003D2B]/10 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/requests"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF7E8] text-[#003D2B] border border-[#003D2B]/10"
          >
            <ArrowLeft className="h-4.5 w-4.5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-[#003D2B] truncate">
              {t.requests.detailTitle}
            </h1>
            <p className="text-[11px] font-bold text-[#667085] truncate">{inquiryId}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchInquiry()}
          disabled={refreshing || !accessToken}
          className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-3 py-1.5 text-xs font-extrabold text-[#003D2B] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {t.common.refresh}
        </button>
      </header>

      <div className="mx-auto w-full max-w-3xl px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-4">
        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <p className="text-xs font-bold text-[#667085]">{t.states.loadingInquiry}</p>
            <StatusTimelineSkeleton />
          </div>
        ) : (errorCode || !inquiry) && !inquiry ? (
          <div className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500]">
              {errorCode === "UNAUTHORIZED_TOKEN" ? (
                <Lock className="h-6 w-6" />
              ) : isNetworkError ? (
                <WifiOff className="h-6 w-6" />
              ) : (
                <AlertCircle className="h-6 w-6" />
              )}
            </div>
            <h2 className="text-base font-extrabold text-[#003D2B]">
              {errorCode === "UNAUTHORIZED_TOKEN"
                ? t.requests.missingTokenTitle
                : isNetworkError
                ? t.states.networkErrorTitle
                : t.requests.detailTitle}
            </h2>
            <p className="text-xs text-[#667085] leading-relaxed">
              {isNetworkError
                ? t.states.networkErrorBody
                : errorCode
                ? t.errors[errorCode]
                : t.requests.missingTokenBody}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {errorCode !== "UNAUTHORIZED_TOKEN" && accessToken && (
                <button
                  type="button"
                  onClick={() => fetchInquiry()}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  {t.states.retryCta}
                </button>
              )}
              <Link
                href="/requests"
                className="inline-flex rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
              >
                {t.requests.title}
              </Link>
            </div>
          </div>
        ) : inquiry ? (
          <>
            {refreshing && (
              <div className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#E8F3EC] px-3 py-2 text-[11px] font-extrabold text-[#003D2B]">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                {t.states.backgroundRefreshing}
              </div>
            )}
            {errorCode && (
              <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#003D2B]">
                <span className="font-semibold">
                  {isNetworkError ? t.states.networkErrorTitle : t.errors[errorCode]}
                </span>
                <button
                  type="button"
                  onClick={() => fetchInquiry()}
                  className="shrink-0 font-extrabold text-[#FF6500] hover:underline"
                >
                  {t.states.retryCta}
                </button>
              </div>
            )}
            {/* Internal Delivery State Card */}
            <section
              className={`rounded-3xl p-4 border ${
                inquiry.delivery_state === "delivered"
                  ? "bg-[#E8F3EC] border-[#003D2B]/15 text-[#003D2B]"
                  : inquiry.delivery_state === "delivery_failed"
                  ? "bg-red-50 border-red-200 text-red-900"
                  : "bg-[#FFC400]/25 border-[#FFC400] text-[#003D2B]"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {inquiry.delivery_state === "delivered" ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-[#003D2B]" />
                ) : inquiry.delivery_state === "delivery_failed" ? (
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-600" />
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-extrabold">
                      {t.deliveryStates[inquiry.delivery_state].label}
                    </p>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                      v{inquiry.status_version}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs opacity-90">
                    {t.deliveryStates[inquiry.delivery_state].description}
                  </p>
                </div>
              </div>
            </section>

            {/* Merchant Status Timeline */}
            <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-[#003D2B]">
                    {inquiry.merchant_name}
                  </h2>
                  <p className="text-xs text-[#667085]">{inquiry.outlet_name}</p>
                </div>
                <span className="rounded-full bg-[#FFC400] px-3 py-1 text-xs font-extrabold text-[#003D2B]">
                  {t.merchantStatuses[inquiry.merchant_status].label}
                </span>
              </div>

              {/* Status Timeline */}
              {inquiry.merchant_status === "cancelled" || inquiry.merchant_status === "expired" ? (
                <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-xs text-red-900">
                  <p className="font-extrabold">
                    {t.merchantStatuses[inquiry.merchant_status].label}
                  </p>
                  <p className="mt-0.5">
                    {t.merchantStatuses[inquiry.merchant_status].description}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  {POSITIVE_STEPS.map((step, idx) => {
                    const currentIdx = POSITIVE_STEPS.indexOf(inquiry.merchant_status);
                    const done = idx <= currentIdx;
                    const isCurrent = idx === currentIdx;
                    return (
                      <div key={step} className="flex items-start gap-3">
                        <div className="flex flex-col items-center">
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                              done
                                ? "bg-[#003D2B] text-white"
                                : "bg-[#FFF7E8] border border-[#003D2B]/20 text-[#667085]"
                            }`}
                          >
                            {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : idx + 1}
                          </span>
                          {idx < POSITIVE_STEPS.length - 1 && (
                            <span
                              className={`mt-1 h-5 w-0.5 rounded-full ${
                                idx < currentIdx ? "bg-[#003D2B]" : "bg-[#003D2B]/15"
                              }`}
                            />
                          )}
                        </div>
                        <div className="pt-0.5">
                          <p
                            className={`text-xs font-extrabold ${
                              isCurrent
                                ? "text-[#FF6500]"
                                : done
                                ? "text-[#003D2B]"
                                : "text-[#667085]"
                            }`}
                          >
                            {t.merchantStatuses[step].label}
                          </p>
                          <p className="text-[11px] text-[#667085]">
                            {t.merchantStatuses[step].description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Merchant Visible Note */}
              {inquiry.customer_visible_note && (
                <div className="rounded-2xl bg-[#FFF7E8] border border-[#FFC400]/60 p-3.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D2B]">
                    {t.requests.merchantNoteTitle}
                  </p>
                  <p className="mt-1 text-xs font-medium text-[#202520] leading-relaxed">
                    {inquiry.customer_visible_note}
                  </p>
                </div>
              )}

              {/* Mock-mode-only demo helper (never rendered in live mode) */}
              {apiMode === "mock" &&
                inquiry.merchant_status !== "completed" &&
                inquiry.merchant_status !== "cancelled" &&
                inquiry.merchant_status !== "expired" && (
                  <button
                    type="button"
                    onClick={() => fetchInquiry({ demoAdvance: true })}
                    disabled={refreshing}
                    className="w-full flex items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#003D2B]/25 bg-[#E8F3EC]/50 py-2.5 text-xs font-bold text-[#003D2B] hover:bg-[#E8F3EC]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#FF6500]" />
                    {t.requests.simulateProgressDev}
                  </button>
                )}
            </section>

            {/* Dual Direct Contact Actions (WhatsApp + Call — does NOT mutate status; NO self-cancel button) */}
            <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#003D2B]">
                  {t.requests.directContactTitle}
                </h2>
                <p className="mt-0.5 text-[11px] text-[#667085]">
                  {t.requests.directContactHint}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {inquiry.contact_channels.whatsapp_e164 && (
                  <a
                    href={buildWhatsAppUrl(inquiry.contact_channels.whatsapp_e164)}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-4 py-3 text-xs font-extrabold text-white shadow-xs active:scale-95 transition-transform"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {t.requests.whatsappCta}
                  </a>
                )}

                {inquiry.contact_channels.phone_e164 && (
                  <a
                    href={buildTelHref(inquiry.contact_channels.phone_e164)}
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold btn-tactile-forest"
                  >
                    <Phone className="h-4 w-4" />
                    {t.requests.callCta}
                  </a>
                )}
              </div>

              {/* Explicit cancellation coordination note (no self-cancel button in MVP) */}
              <p className="rounded-2xl bg-[#FFF7E8] p-3 text-[11px] text-[#667085] leading-relaxed">
                {t.requests.cancelPolicyNote}
              </p>
            </section>

            {/* Requested Items Snapshot */}
            <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#003D2B]">
                  {t.requests.itemsRequested}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                  {inquiry.fulfillment_mode === "self_pickup" ? (
                    <>
                      <ShoppingBag className="h-3 w-3" /> {t.common.selfPickup}
                    </>
                  ) : (
                    <>
                      <Bike className="h-3 w-3 text-[#FF6500]" /> {t.common.merchantDelivery}
                    </>
                  )}
                </span>
              </div>

              <div className="divide-y divide-[#003D2B]/8">
                {inquiry.items.map((item, idx) => (
                  <div key={`${item.product_id}-${idx}`} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <span className="font-bold text-[#202520]">
                        {item.quantity}× {item.product_name_snapshot}
                      </span>
                      <span className="font-extrabold text-[#003D2B] shrink-0">
                        {formatMYR(item.line_subtotal_sen)}
                      </span>
                    </div>
                    {item.selected_options.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-[#667085]">
                        {item.selected_options.map((o) => o.option_name).join(" · ")}
                      </p>
                    )}
                    {item.item_note && (
                      <p className="mt-0.5 text-[11px] italic text-[#003D2B]">
                        &ldquo;{item.item_note}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded-2xl bg-[#FFF7E8] p-3 flex items-center justify-between">
                <span className="text-xs font-bold text-[#667085]">
                  {t.common.estimatedSubtotal}
                </span>
                <span className="text-base font-extrabold text-[#003D2B]">
                  {formatMYR(inquiry.estimated_subtotal_sen)}
                </span>
              </div>

              {/* Copy Secure Guest Link */}
              <button
                type="button"
                onClick={handleCopySecureLink}
                className="w-full flex items-center justify-center gap-2 rounded-2xl border border-[#003D2B]/15 bg-white py-2.5 text-xs font-extrabold text-[#003D2B] hover:bg-[#FFF7E8]"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-[#003D2B]" />
                    {t.requests.copiedSecureLink}
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    {t.requests.copySecureLink}
                  </>
                )}
              </button>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
