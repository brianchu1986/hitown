"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Globe, MapPin, ShieldCheck, Store, Trash2, Heart } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TopHeader } from "@/components/TopHeader";
import { SEED_TOWNS } from "@/data/batu-pahat-seed";
import { pickLocalized, PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import { buildBecomeMerchantHref } from "@/lib/merchant-onboarding";
import type { Locale } from "@/types/hitown";

const LOCALE_OPTIONS: Array<{ id: Locale; title: string; subtitle: string }> = [
  { id: "en", title: "English", subtitle: "Shop Local. Live Local." },
  { id: "bm", title: "Bahasa Melayu", subtitle: "Beli Lokal. Sokong Lokal." },
  { id: "zh", title: "简体中文", subtitle: "好东西，就在身边。" },
];

export default function MePage() {
  const { locale, setLocale, townId, setTownId, guestInquiries, clearGuestInquiries, t } =
    useApp();
  const [cleared, setCleared] = useState(false);

  const handleClear = () => {
    clearGuestInquiries();
    setCleared(true);
    setTimeout(() => setCleared(false), 2500);
  };

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" />

      <div className="px-4 pt-4 space-y-4 pb-10">
        <div>
          <h1 className="text-xl font-extrabold text-[#003D2B]">{t.me.title}</h1>
          <p className="text-xs text-[#667085]">{t.me.subtitle}</p>
        </div>

        {/* Town Preference */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#FF6500]" />
            {t.me.townPrefTitle}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {SEED_TOWNS.map((town) => {
              const selected = town.id === townId;
              return (
                <button
                  key={town.id}
                  type="button"
                  onClick={() => setTownId(town.id)}
                  className={`rounded-2xl p-3 border text-left transition-all ${
                    selected
                      ? "bg-[#FFF7E8] border-[#FF6500] ring-1 ring-[#FF6500]"
                      : "bg-white border-[#003D2B]/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-[#003D2B]">
                      {pickLocalized(town.name, locale)}
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 text-[#FF6500]" />}
                  </div>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      town.is_coming_soon
                        ? "bg-[#E8F3EC] text-[#003D2B]"
                        : "bg-[#FFC400] text-[#003D2B]"
                    }`}
                  >
                    {town.is_coming_soon ? t.common.comingSoon : t.common.liveNow}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Language Switcher */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#003D2B]" />
            {t.me.languageTitle}
          </h2>
          <div className="space-y-2">
            {LOCALE_OPTIONS.map((opt) => {
              const active = locale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocale(opt.id)}
                  className={`w-full flex items-center justify-between rounded-2xl p-3 border text-left transition-all ${
                    active
                      ? "bg-[#E8F3EC] border-[#003D2B]"
                      : "bg-[#FFF7E8]/50 border-[#003D2B]/10"
                  }`}
                >
                  <div>
                    <p className="text-xs font-extrabold text-[#003D2B]">{opt.title}</p>
                    <p className="text-[11px] text-[#667085]">{opt.subtitle}</p>
                  </div>
                  {active && (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#003D2B] text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Local Guest Session History */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <h2 className="text-sm font-extrabold text-[#003D2B]">{t.me.guestSessionTitle}</h2>
          <p className="text-xs text-[#667085] leading-relaxed">{t.me.guestSessionDesc}</p>
          <div className="flex items-center justify-between rounded-2xl bg-[#FFF7E8] px-3.5 py-2.5">
            <span className="text-xs font-bold text-[#003D2B]">
              {t.me.savedRequestsCount(guestInquiries.length)}
            </span>
          </div>
          {guestInquiries.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-2.5 text-xs font-extrabold text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.me.clearHistoryCta}
            </button>
          )}
          {cleared && (
            <p className="text-xs font-bold text-[#003D2B] text-center">{t.me.clearHistoryDone}</p>
          )}
        </section>

        {/* Become a Merchant */}
        <section className="rounded-3xl bg-white p-4 border border-[#FF6500]/25 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF7E8] text-[#FF6500] border border-[#FF6500]/20">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <span className="inline-block rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                  {t.merchant.meCardBadge}
                </span>
                <h2 className="mt-0.5 text-sm font-extrabold text-[#003D2B]">
                  {t.merchant.meCardTitle}
                </h2>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#667085] leading-relaxed">{t.merchant.meCardDesc}</p>
          <Link
            href={buildBecomeMerchantHref(townId)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold btn-tactile-orange"
          >
            <span>{t.merchant.meCardCta}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* Privacy Policy & PDPA */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#003D2B]" />
              {t.me.privacyTitle}
            </h2>
            <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-bold text-[#003D2B]">
              {PRIVACY_NOTICE_VERSION}
            </span>
          </div>
          <p className="text-xs text-[#667085] leading-relaxed">{t.me.privacyBody}</p>
        </section>

        {/* About Hi!Town */}
        <section className="rounded-3xl bg-[#003D2B] p-5 text-white space-y-2.5">
          <img
            src="/images/logo.png"
            alt="Hi!Town"
            className="h-8 w-auto rounded-xl bg-[#FFF7E8] px-2.5 py-1 object-contain"
          />
          <h2 className="text-sm font-extrabold flex items-center gap-1.5">
            <Heart className="h-4 w-4 text-[#FFC400]" />
            {t.me.aboutTitle}
          </h2>
          <p className="text-xs text-[#E8F3EC] leading-relaxed">{t.me.aboutBody}</p>
        </section>
      </div>
    </div>
  );
}
