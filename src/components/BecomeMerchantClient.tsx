"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BadgePercent,
  CheckCircle2,
  ChevronDown,
  Compass,
  ExternalLink,
  Handshake,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TopHeader } from "@/components/TopHeader";
import { SEED_TOWNS } from "@/data/batu-pahat-seed";
import { pickLocalized } from "@/lib/i18n";
import {
  buildMerchantRegisterUrl,
  PUBLIC_MERCHANT_LISTING_URL_PATTERN,
  resolveKnownTown,
} from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";

const BENEFIT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "zero-commission": BadgePercent,
  "local-discovery": Compass,
  "single-catalog": Layers,
  "cashier-inquiries": MessageSquareText,
  "direct-arrangement": Handshake,
};

export function BecomeMerchantClient() {
  const searchParams = useSearchParams();
  const { locale, townId, setTownId, t } = useApp();
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const queryTown = searchParams.get("town");

  useEffect(() => {
    if (queryTown) {
      setTownId(normalizeTownId(queryTown));
    }
  }, [queryTown, setTownId]);

  const activeTown = resolveKnownTown(townId, SEED_TOWNS);
  const activeTownName = pickLocalized(activeTown.name, locale);
  const registerUrl = buildMerchantRegisterUrl(activeTown.id);
  const m = t.merchant;

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="cream" towns={SEED_TOWNS} />

      <div className="px-4 pt-3 pb-10 space-y-5">
        {/* Subtle Back Link */}
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-[#003D2B] border border-[#003D2B]/10 shadow-xs active:scale-95 transition-transform"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#FF6500]" />
            {t.common.back}
          </Link>
        </div>

        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-3xl bg-[#003D2B] p-5 text-white shadow-[0_12px_30px_rgba(0,61,43,0.22)]">
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#FFC400]/18" />
          <div className="pointer-events-none absolute -bottom-10 -left-8 h-28 w-28 rounded-full bg-[#FF6500]/18" />

          <div className="relative space-y-3.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFC400] px-3 py-1 text-[11px] font-extrabold text-[#003D2B]">
              <Store className="h-3.5 w-3.5" />
              {m.pageBadge}
            </span>

            <h1 className="text-2xl font-extrabold tracking-tight leading-tight text-white">
              {m.heroTitle}
            </h1>

            <p className="text-xs sm:text-sm text-[#E8F3EC] leading-relaxed">{m.heroSubtitle}</p>

            <div className="pt-1 flex flex-col gap-2.5">
              <a
                href={registerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-extrabold btn-tactile-orange"
              >
                <span>{m.heroPrimaryCta}</span>
                <ExternalLink className="h-4 w-4 shrink-0" />
              </a>

              <a
                href="#existing-niaga-ai"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-xs font-extrabold text-white hover:bg-white/15 transition-colors"
              >
                <span>{m.heroSecondaryCta}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </section>

        {/* Town-Aware Recruitment Selector */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#FF6500]" />
              {m.townSectionTitle}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                activeTown.is_coming_soon
                  ? "bg-[#E8F3EC] text-[#003D2B]"
                  : "bg-[#FFC400] text-[#003D2B]"
              }`}
            >
              {activeTown.is_coming_soon ? t.common.comingSoon : t.common.liveNow}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {SEED_TOWNS.map((town) => {
              const selected = town.id === activeTown.id;
              return (
                <button
                  key={town.id}
                  type="button"
                  onClick={() => setTownId(town.id)}
                  className={`rounded-2xl p-2.5 border text-left transition-all ${
                    selected
                      ? "bg-[#FFF7E8] border-[#FF6500] ring-1 ring-[#FF6500]"
                      : "bg-white border-[#003D2B]/10 hover:bg-[#FFF7E8]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-[#003D2B] truncate">
                      {pickLocalized(town.name, locale)}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                        town.is_coming_soon
                          ? "bg-[#E8F3EC] text-[#003D2B]"
                          : "bg-[#FFC400] text-[#003D2B]"
                      }`}
                    >
                      {town.is_coming_soon ? t.common.comingSoon : t.common.liveNow}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#667085]">{town.state}</p>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/15 p-3 space-y-1">
            <p className="text-xs font-semibold text-[#003D2B] leading-relaxed">
              {activeTown.is_coming_soon
                ? m.townComingSoonNotice(activeTownName)
                : m.townLiveNotice(activeTownName)}
            </p>
            <p className="text-[11px] text-[#667085]">{m.townPickerHint}</p>
          </div>
        </section>

        {/* Core Benefits */}
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold text-[#003D2B]">{m.benefitsTitle}</h2>
            <p className="text-xs text-[#667085]">{m.benefitsSubtitle}</p>
          </div>

          <div className="space-y-2.5">
            {m.benefits.map((benefit, idx) => {
              const Icon = BENEFIT_ICONS[benefit.id] || Sparkles;
              const isHighlight = idx === 0;
              return (
                <div
                  key={benefit.id}
                  className={`rounded-3xl p-4 border shadow-xs flex items-start gap-3 ${
                    isHighlight
                      ? "bg-white border-[#FF6500]/25 ring-1 ring-[#FF6500]/10"
                      : "bg-white border-[#003D2B]/10"
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                      isHighlight
                        ? "bg-[#FF6500]/12 text-[#FF6500]"
                        : "bg-[#E8F3EC] text-[#003D2B]"
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[#003D2B] leading-snug">
                      {benefit.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                      {benefit.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Transparent Terms & Eligibility Note */}
          <div className="rounded-2xl bg-[#E8F3EC]/75 border border-[#003D2B]/12 p-3.5 flex items-start gap-2.5">
            <Info className="h-4 w-4 text-[#003D2B] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs font-extrabold text-[#003D2B]">{m.termsNoteTitle}</p>
              <p className="text-[11px] text-[#003D2B]/85 leading-relaxed">{m.termsNoteBody}</p>
            </div>
          </div>
        </section>

        {/* Two Onboarding Paths */}
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold text-[#003D2B]">{m.pathsTitle}</h2>
            <p className="text-xs text-[#667085]">{m.pathsSubtitle}</p>
          </div>

          {/* Path 1: New Merchant */}
          <div className="rounded-3xl bg-white p-5 border border-[#FF6500]/25 shadow-xs space-y-3">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFE7D6] px-2.5 py-1 text-[11px] font-extrabold text-[#D94E00]">
              <Sparkles className="h-3 w-3" />
              {m.newMerchantBadge}
            </span>
            <h3 className="text-base font-extrabold text-[#003D2B]">{m.newMerchantTitle}</h3>
            <p className="text-xs text-[#667085] leading-relaxed">{m.newMerchantDesc}</p>

            <a
              href={registerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange"
            >
              <span>{m.newMerchantCta}</span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </a>

            <div className="space-y-1 pt-0.5">
              <p className="text-[11px] font-bold text-[#003D2B] text-center">
                {m.newMerchantExternalHint(activeTownName)}
              </p>
              <p className="text-[11px] text-[#667085] leading-relaxed text-center">
                {m.newMerchantConfirmNote}
              </p>
            </div>
          </div>

          {/* Path 2: Existing Niaga AI Merchant */}
          <div
            id="existing-niaga-ai"
            className="scroll-mt-20 rounded-3xl bg-white p-5 border border-[#003D2B]/12 shadow-xs space-y-3.5"
          >
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-2.5 py-1 text-[11px] font-extrabold text-[#003D2B]">
              <CheckCircle2 className="h-3 w-3 text-[#003D2B]" />
              {m.existingMerchantBadge}
            </span>

            <div>
              <h3 className="text-base font-extrabold text-[#003D2B]">
                {m.existingMerchantTitle}
              </h3>
              <p className="mt-1 text-xs text-[#667085] leading-relaxed">
                {m.existingMerchantDesc}
              </p>
            </div>

            <ol className="space-y-2.5">
              {m.existingMerchantSteps.map((step, index) => (
                <li key={index} className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#003D2B] text-[11px] font-extrabold text-[#FFC400]">
                    {index + 1}
                  </span>
                  <span className="text-xs font-medium text-[#202520] leading-relaxed pt-0.5">
                    {step}
                  </span>
                </li>
              ))}
            </ol>

            <div className="rounded-2xl bg-[#E8F3EC]/70 border border-[#003D2B]/12 p-3 space-y-1.5">
              <p className="text-[11px] font-extrabold text-[#003D2B]">{m.publicListingLabel}</p>
              <p className="text-[11px] text-[#003D2B]/85 leading-relaxed">{m.publicListingHint}</p>
              <code className="block rounded-xl bg-white px-3 py-2 text-[11px] font-bold text-[#003D2B] border border-[#003D2B]/10 break-all">
                {PUBLIC_MERCHANT_LISTING_URL_PATTERN}
              </code>
            </div>

            <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-[#003D2B] shrink-0 mt-0.5" />
              <p className="text-[11px] text-[#003D2B]/85 leading-relaxed">
                {m.existingMerchantSecurityNote}
              </p>
            </div>
          </div>
        </section>

        {/* How It Works (3 Steps) */}
        <section className="rounded-3xl bg-white p-5 border border-[#003D2B]/10 shadow-xs space-y-4">
          <div>
            <h2 className="text-base font-extrabold text-[#003D2B]">{m.howItWorksTitle}</h2>
            <p className="text-xs text-[#667085]">{m.howItWorksSubtitle}</p>
          </div>

          <ol className="space-y-3.5">
            {m.howItWorksSteps.map((step, index) => (
              <li key={index} className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl bg-[#FFC400] text-sm font-extrabold text-[#003D2B] shadow-xs">
                  {index + 1}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-[#003D2B] leading-snug">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-xs text-[#667085] leading-relaxed">{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Concise FAQ Accordion */}
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold text-[#003D2B] flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-[#FF6500]" />
              {m.faqTitle}
            </h2>
            <p className="text-xs text-[#667085]">{m.faqSubtitle}</p>
          </div>

          <div className="space-y-2">
            {m.faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={idx}
                  className="overflow-hidden rounded-2xl bg-white border border-[#003D2B]/10 shadow-xs"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`merchant-faq-panel-${idx}`}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left"
                  >
                    <span className="text-xs font-extrabold text-[#003D2B] leading-snug">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#FF6500] transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div
                      id={`merchant-faq-panel-${idx}`}
                      className="px-4 pb-4 pt-0 text-xs text-[#667085] leading-relaxed border-t border-[#003D2B]/6"
                    >
                      <p className="pt-2.5">{faq.answer}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom CTA Card */}
        <section className="rounded-3xl bg-[#003D2B] p-5 text-white text-center space-y-3 shadow-[0_10px_28px_rgba(0,61,43,0.18)]">
          <h2 className="text-base font-extrabold text-white">{m.bottomCtaTitle}</h2>
          <p className="text-xs text-[#E8F3EC] leading-relaxed">{m.bottomCtaSubtitle}</p>
          <a
            href={registerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange"
          >
            <span>{m.newMerchantCta}</span>
            <ExternalLink className="h-4 w-4 shrink-0" />
          </a>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#FFC400] hover:underline pt-1"
          >
            {m.bottomBackHome}
          </Link>
        </section>
      </div>
    </div>
  );
}
