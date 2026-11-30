"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Download,
  Globe,
  Heart,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { usePwa } from "@/components/PwaProvider";
import { TopHeader } from "@/components/TopHeader";
import { pickLocalized, PRIVACY_NOTICE_VERSION } from "@/lib/i18n";
import { buildBecomeMerchantHref, resolveKnownTown } from "@/lib/merchant-onboarding";
import { normalizeTownId } from "@/lib/pricing";
import type { Locale, Town } from "@/types/hitown";

const LOCALE_OPTIONS: Array<{ id: Locale; title: string; subtitle: string }> = [
  { id: "en", title: "English", subtitle: "Shop Local. Live Local." },
  { id: "bm", title: "Bahasa Melayu", subtitle: "Beli Lokal. Sokong Lokal." },
  { id: "zh", title: "简体中文", subtitle: "好东西，就在身边。" },
];

export default function MePage() {
  const {
    locale,
    setLocale,
    townId,
    requestTownChange,
    recentTownIds,
    towns,
    openTownPicker,
    guestInquiries,
    clearGuestInquiries,
    t,
  } = useApp();
  const activeTown = resolveKnownTown(townId, towns);
  const recentTowns = recentTownIds
    .map((id) => towns.find((item) => normalizeTownId(item.id) === normalizeTownId(id)))
    .filter((item): item is Town => Boolean(item));
  const {
    appVersion,
    swVersion,
    isOnline,
    isStandalone,
    canInstallNative,
    iosInfo,
    updateAvailable,
    checkingUpdates,
    triggerInstall,
    checkForUpdates,
    applyAppUpdate,
  } = usePwa();

  const [cleared, setCleared] = useState(false);
  const [updateCheckNote, setUpdateCheckNote] = useState<string | null>(null);

  const handleClear = () => {
    clearGuestInquiries();
    setCleared(true);
    setTimeout(() => setCleared(false), 2500);
  };

  const handleCheckUpdates = async () => {
    setUpdateCheckNote(null);
    const result = await checkForUpdates();
    if (result === "update_found") {
      setUpdateCheckNote(t.pwa.updateReadyTitle);
    } else if (result === "up_to_date") {
      setUpdateCheckNote(t.pwa.upToDateNote);
    } else {
      setUpdateCheckNote(t.pwa.updateCheckUnavailable);
    }
  };

  const canTriggerInstallAction = !isStandalone && (canInstallNative || iosInfo.isIos);

  return (
    <div className="min-h-dvh bg-[#FFF7E8]">
      <TopHeader surface="white" />

      <div className="px-4 pt-4 space-y-4 pb-10">
        <div>
          <h1 className="text-xl font-extrabold text-[#003D2B]">{t.me.title}</h1>
          <p className="text-xs text-[#667085]">{t.me.subtitle}</p>
        </div>

        {/* Nationwide Town Preference */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#FF6500]" />
              {t.me.townPrefTitle}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                activeTown.status === "active"
                  ? "bg-[#FFC400] text-[#003D2B]"
                  : activeTown.status === "suspended"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-[#E8F3EC] text-[#003D2B]"
              }`}
            >
              {activeTown.status === "active"
                ? t.nationwide.activeBadge
                : activeTown.status === "suspended"
                ? t.nationwide.suspendedBadge
                : t.nationwide.comingSoonBadge}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3.5">
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[#003D2B] truncate">
                {pickLocalized(activeTown.name, locale)}
              </p>
              <p className="text-xs font-semibold text-[#667085]">{activeTown.state}</p>
            </div>
            <button
              type="button"
              onClick={openTownPicker}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white active:scale-95 transition-transform"
            >
              <MapPin className="h-3.5 w-3.5 text-[#FFC400]" />
              {t.nationwide.changeTownCta}
            </button>
          </div>

          {recentTowns.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
                {t.nationwide.recentTownsTitle}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recentTowns.map((town) => {
                  const selected = normalizeTownId(town.id) === normalizeTownId(townId);
                  return (
                    <button
                      key={town.id}
                      type="button"
                      onClick={() => requestTownChange(town.id)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold border transition-all ${
                        selected
                          ? "bg-[#FF6500] text-white border-[#FF6500]"
                          : "bg-white text-[#003D2B] border-[#003D2B]/12"
                      }`}
                    >
                      <span>{pickLocalized(town.name, locale)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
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

        {/* App Experience Hub (Install Hi!Town, Connection & Version, Notifications Status) */}
        <section className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#003D2B] flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#FF6500]" />
              {t.pwa.meAppExperienceTitle}
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                isOnline ? "bg-[#E8F3EC] text-[#003D2B]" : "bg-[#FFC400]/40 text-[#003D2B]"
              }`}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3 text-[#FF6500]" />}
              {isOnline ? t.pwa.statusOnline : t.pwa.statusOffline}
            </span>
          </div>

          {/* 1. Install Hi!Town permanent entry / Installed status */}
          <div className="rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/10 p-3.5 space-y-2.5">
            <div className="flex items-center gap-3">
              <img
                src="/icons/icon-192x192.png"
                alt="Hi!Town"
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-xl border border-[#003D2B]/10 object-cover"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#003D2B]">{t.pwa.installTitle}</p>
                  {isStandalone && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#003D2B] px-2 py-0.5 text-[10px] font-extrabold text-[#FFC400]">
                      <CheckCircle2 className="h-3 w-3" />
                      {t.pwa.installedBadge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-[#667085] leading-relaxed">
                  {isStandalone ? t.pwa.installedDesc : t.pwa.meInstallDesc}
                </p>
              </div>
            </div>

            {!isStandalone &&
              (canTriggerInstallAction ? (
                <button
                  type="button"
                  onClick={() => void triggerInstall()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold btn-tactile-orange"
                >
                  <Download className="h-4 w-4" />
                  <span>{t.pwa.installCta}</span>
                </button>
              ) : (
                <p className="rounded-xl bg-white px-3 py-2 text-[11px] font-semibold text-[#003D2B]/85 border border-[#003D2B]/8 leading-relaxed">
                  {t.pwa.meInstallBrowserHint}
                </p>
              ))}
          </div>

          {/* 2. Connection, App Version & Safe Update Check */}
          <div className="rounded-2xl bg-[#E8F3EC]/55 border border-[#003D2B]/10 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-[#003D2B]">{t.pwa.versionTitle}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#667085]">
                  v{appVersion} · {swVersion}
                </p>
              </div>
              {updateAvailable ? (
                <button
                  type="button"
                  onClick={applyAppUpdate}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-extrabold btn-tactile-orange"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t.pwa.updateNowCta}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingUpdates || !isOnline}
                  onClick={() => void handleCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2 text-[11px] font-extrabold text-[#003D2B] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#FF6500] ${checkingUpdates ? "animate-spin" : ""}`} />
                  {t.pwa.checkUpdateCta}
                </button>
              )}
            </div>
            {updateCheckNote && (
              <p className="text-[11px] font-bold text-[#003D2B]">{updateCheckNote}</p>
            )}
          </div>

          {/* 3. Notifications Status Note (Phase 2 roadmap — no fake toggle) */}
          <div className="rounded-2xl bg-white border border-[#003D2B]/10 p-3.5 flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF7E8] text-[#003D2B] border border-[#003D2B]/10">
              <Bell className="h-4 w-4 text-[#FF6500]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-[#003D2B]">{t.pwa.notificationsTitle}</p>
                <span className="rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[10px] font-extrabold text-[#003D2B]">
                  {t.common.comingSoon}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#667085] leading-relaxed">
                {t.pwa.notificationsComingSoonDesc}
              </p>
            </div>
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
            href={buildBecomeMerchantHref(activeTown.id, activeTown.state_slug, towns)}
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
