"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Bike, ChevronRight, Lock, ReceiptText, ShoppingBag } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { InquiryCardSkeleton } from "@/components/Skeletons";
import { TopHeader } from "@/components/TopHeader";
import { formatMYR } from "@/lib/i18n";
import type { MerchantInquiryStatus } from "@/types/hitown";

const STATUS_BADGE_STYLES: Record<MerchantInquiryStatus, string> = {
  submitted: "bg-[#FFC400]/30 text-[#003D2B]",
  contacted: "bg-sky-100 text-sky-900",
  confirmed: "bg-[#E8F3EC] text-[#003D2B]",
  completed: "bg-[#003D2B] text-white",
  cancelled: "bg-red-100 text-red-800",
  expired: "bg-gray-100 text-[#667085]",
};

export default function RequestsListPage() {
  const { hydrated, t, guestInquiries, cart, cartItemCount, cartSubtotalSen } = useApp();

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-5 lg:px-8 pt-4 lg:pt-6 space-y-4 pb-10">
        <div>
          <h1 className="text-xl lg:text-2xl font-extrabold text-[#003D2B]">{t.requests.title}</h1>
          <p className="text-xs sm:text-sm text-[#667085]">{t.requests.subtitle}</p>
        </div>

        {/* Active unsent draft reminder */}
        {cart && cartItemCount > 0 && (
          <Link
            href="/request/new"
            className="flex items-center justify-between gap-3 rounded-3xl bg-[#003D2B] p-4 text-white shadow-md"
          >
            <div className="min-w-0">
              <span className="inline-block rounded-full bg-[#FFC400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                {cartItemCount} {cartItemCount === 1 ? t.common.item : t.common.items}
              </span>
              <p className="mt-1 truncate text-sm font-extrabold">{cart.merchant_name}</p>
              <p className="text-xs text-[#E8F3EC]">{formatMYR(cartSubtotalSen)}</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#FF6500] px-3.5 py-2 text-xs font-extrabold text-white">
              {t.outlet.reviewRequest}
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        )}

        {!hydrated ? (
          <div className="space-y-3" aria-busy="true">
            <InquiryCardSkeleton />
            <InquiryCardSkeleton />
          </div>
        ) : guestInquiries.length === 0 ? (
          <div className="rounded-3xl bg-white p-8 text-center border border-[#003D2B]/10 shadow-xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F3EC] text-[#003D2B]">
              <ReceiptText className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-base font-extrabold text-[#003D2B]">
              {t.requests.emptyTitle}
            </h2>
            <p className="mt-1.5 text-xs text-[#667085] leading-relaxed">
              {t.requests.emptyBody}
            </p>
            <Link
              href="/explore"
              className="mt-5 inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-xs font-extrabold btn-tactile-orange"
            >
              {t.requests.discoverButton}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {guestInquiries.map((inq) => (
              <Link
                key={inq.hitown_inquiry_id}
                href={`/requests/${encodeURIComponent(inq.hitown_inquiry_id)}`}
                className="block rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-[0_6px_20px_rgba(0,61,43,0.05)] active:scale-[0.99] transition-transform"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#667085]">
                      {inq.hitown_inquiry_id}
                    </p>
                    <h2 className="truncate text-sm font-extrabold text-[#003D2B]">
                      {inq.merchant_name}
                    </h2>
                    <p className="truncate text-xs text-[#667085]">{inq.outlet_name}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                      STATUS_BADGE_STYLES[inq.merchant_status]
                    }`}
                  >
                    {t.merchantStatuses[inq.merchant_status].label}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between pt-2.5 border-t border-[#003D2B]/8 text-xs">
                  <div className="flex items-center gap-2 text-[#667085] font-semibold">
                    {inq.fulfillment_mode === "self_pickup" ? (
                      <ShoppingBag className="h-3.5 w-3.5 text-[#003D2B]" />
                    ) : (
                      <Bike className="h-3.5 w-3.5 text-[#FF6500]" />
                    )}
                    <span>
                      {inq.item_count} {inq.item_count === 1 ? t.common.item : t.common.items} ·{" "}
                      <strong className="text-[#003D2B]">
                        {formatMYR(inq.estimated_subtotal_sen)}
                      </strong>
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[#FF6500]" />
                </div>
              </Link>
              ))}
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#667085] pt-2">
              <Lock className="h-3 w-3 text-[#003D2B]" />
              {t.requests.localHistoryNote}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
