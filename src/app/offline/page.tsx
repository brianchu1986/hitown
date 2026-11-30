"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Home, RefreshCw, WifiOff } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TopHeader } from "@/components/TopHeader";

export default function OfflineFallbackPage() {
  const { t } = useApp();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = () => {
    setRetrying(true);
    if (typeof window !== "undefined") {
      window.location.href = "/";
    }
  };

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="cream" />

      <div className="px-4 pt-10 pb-10">
        <section className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-xs space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#FFF7E8] border border-[#FF6500]/20 text-[#FF6500]">
            <WifiOff className="h-8 w-8" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-[#003D2B]">{t.pwa.offlinePageTitle}</h1>
            <p className="text-xs text-[#667085] leading-relaxed">{t.pwa.offlinePageBody}</p>
          </div>

          <div className="rounded-2xl bg-[#E8F3EC]/70 border border-[#003D2B]/10 p-3 text-[11px] font-semibold text-[#003D2B] leading-relaxed">
            {t.pwa.offlineFreshnessNote}
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} />
              {t.pwa.offlineRetryCta}
            </button>

            <Link
              href="/me"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-2.5 text-xs font-extrabold text-[#003D2B]"
            >
              <Home className="h-3.5 w-3.5 text-[#FF6500]" />
              {t.pwa.offlineGoMeCta}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
