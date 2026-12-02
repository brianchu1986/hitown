"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  Compass,
  Flame,
  Home,
  MapPin,
  ReceiptText,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
import {
  getRequestsNavBadge,
  PRIMARY_NAV_ITEMS,
  type PrimaryNavId,
} from "@/lib/nav-items";
import type { Locale } from "@/types/hitown";

const NAV_ICONS: Record<PrimaryNavId, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  home: Home,
  explore: Compass,
  deals: Flame,
  requests: ReceiptText,
  me: UserRound,
};

const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: "en", label: "EN" },
  { id: "bm", label: "BM" },
  { id: "zh", label: "中文" },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  const {
    locale,
    setLocale,
    t,
    townId,
    towns,
    openTownPicker,
    guestInquiries,
    cartItemCount,
    authMode,
    authUser,
    consumerProfile,
  } = useApp();

  const activeTown = resolveKnownTown(townId, towns);
  const requestsBadge = getRequestsNavBadge(guestInquiries.length, cartItemCount);
  const displayAccountLabel =
    authMode === "authenticated"
      ? consumerProfile.display_name?.trim() || authUser?.email || t.account.signedInBadge
      : t.account.guestBadge;

  return (
    <aside
      aria-label="Desktop Navigation"
      data-testid="desktop-sidebar"
      className="hidden lg:flex lg:flex-col lg:w-[236px] xl:w-[248px] lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh bg-white border-r border-[#003D2B]/10 shadow-[2px_0_24px_rgba(0,61,43,0.04)] z-30"
    >
      {/* Brand Header */}
      <div className="px-5 pt-5 pb-4 border-b border-[#003D2B]/8">
        <Link
          href="/"
          className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500]"
        >
          <img
            src="/images/logo.png"
            alt="Hi!Town"
            width={114}
            height={38}
            className="h-8 w-auto object-contain select-none"
          />
        </Link>
        <p className="mt-2 text-[11px] font-bold text-[#667085] leading-snug">
          {t.tagline}
        </p>

        {/* Active Town Quick-Selector */}
        <button
          type="button"
          onClick={openTownPicker}
          aria-label={t.common.selectTown}
          className="mt-3.5 w-full inline-flex min-h-[40px] items-center justify-between gap-2 rounded-2xl bg-[#FFF7E8] border border-[#003D2B]/12 px-3 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <MapPin className="h-3.5 w-3.5 text-[#FF6500] shrink-0" />
            <span className="truncate">{pickLocalized(activeTown.name, locale)}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[#667085] shrink-0" />
        </button>
      </div>

      {/* Primary 5 Navigation Items */}
      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {PRIMARY_NAV_ITEMS.map((item) => {
          const Icon = NAV_ICONS[item.id];
          const active = item.match(pathname);
          const badge = item.id === "requests" ? requestsBadge : 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`group flex min-h-[44px] items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] ${
                active
                  ? "bg-[#FF6500]/12 text-[#FF6500] font-extrabold shadow-2xs"
                  : "text-[#003D2B]/80 font-semibold hover:bg-[#FFF7E8] hover:text-[#003D2B]"
              }`}
            >
              <span className="inline-flex items-center gap-3 min-w-0">
                <Icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.5 : 2} />
                <span className="truncate">{item.getLabel(t)}</span>
              </span>
              {badge > 0 ? (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF6500] px-1.5 text-[10px] font-extrabold text-white">
                  {badge > 9 ? "9+" : badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Utility Strip: Account Status + Language Switcher */}
      <div className="px-4 py-4 border-t border-[#003D2B]/8 space-y-3 bg-[#FFF7E8]/45">
        <Link
          href="/me#account"
          className="flex items-center gap-2.5 rounded-2xl bg-white border border-[#003D2B]/10 px-3 py-2 hover:border-[#FF6500]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] transition-colors"
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              authMode === "authenticated"
                ? "bg-[#E8F3EC] text-[#003D2B]"
                : "bg-[#FFF7E8] text-[#FF6500]"
            }`}
          >
            {authMode === "authenticated" ? (
              <UserCheck className="h-4 w-4" />
            ) : (
              <UserRound className="h-4 w-4" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-extrabold text-[#003D2B]">
              {displayAccountLabel}
            </span>
            <span className="block text-[10px] font-semibold text-[#667085]">
              {authMode === "authenticated" ? t.account.signedInBadge : t.nav.me}
            </span>
          </span>
        </Link>

        <div
          className="grid grid-cols-3 gap-1 rounded-full bg-[#E8F3EC] p-1 border border-[#003D2B]/10"
          role="group"
          aria-label="Language"
        >
          {LOCALES.map((item) => {
            const active = locale === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setLocale(item.id)}
                className={`min-h-[32px] whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-extrabold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] ${
                  active
                    ? "bg-[#003D2B] text-white shadow-xs"
                    : "text-[#003D2B]/75 hover:text-[#003D2B]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
