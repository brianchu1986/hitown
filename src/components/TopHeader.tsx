"use client";

import React from "react";
import Link from "next/link";
import { ChevronDown, MapPin } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
import { resolveTownSelection } from "@/lib/town-compatibility";
import type { Locale, Town } from "@/types/hitown";

interface TopHeaderProps {
  surface?: "cream" | "white";
  towns?: Town[];
}

const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: "en", label: "EN" },
  { id: "bm", label: "BM" },
  { id: "zh", label: "中文" },
];

export function TopHeader({ surface = "cream", towns: propTowns }: TopHeaderProps) {
  const { locale, setLocale, townId, towns: appTowns, compatibility, openTownPicker, t } = useApp();
  const effectiveTowns = propTowns && propTowns.length > 0 ? propTowns : appTowns;
  const townSelection = resolveTownSelection(townId, effectiveTowns, compatibility);
  const displayTownName =
    townSelection.kind === "postal_parent"
      ? pickLocalized(townSelection.starterName, locale)
      : pickLocalized(
          townSelection.kind === "canonical"
            ? townSelection.town.name
            : resolveKnownTown(townId, effectiveTowns).name,
          locale
        );

  return (
    <header
      className={`sticky top-0 z-30 px-3.5 sm:px-5 lg:px-8 pt-2.5 pb-2 border-b border-[#003D2B]/8 backdrop-blur-md ${
        surface === "white" ? "bg-white/95" : "bg-[#FFF7E8]/95"
      }`}
    >
      <div className="mx-auto w-full max-w-[1440px] flex items-center justify-between gap-2">
        {/* Official Brand Logo Asset (shown on mobile/tablet; DesktopSidebar carries brand on lg+) */}
        <Link
          href="/"
          className="flex lg:hidden min-h-[40px] items-center shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500]"
        >
          <img
            src="/images/logo.png"
            alt="Hi!Town"
            width={96}
            height={32}
            className="h-7 sm:h-8 w-auto object-contain select-none"
          />
        </Link>

        {/* Subtle desktop context strip */}
        <div className="hidden lg:flex items-center gap-2 min-w-0">
          <span className="inline-flex h-2 w-2 rounded-full bg-[#FF6500] shrink-0" />
          <span className="truncate text-xs font-extrabold text-[#003D2B]">
            {displayTownName}
          </span>
          <span className="text-xs font-medium text-[#667085] truncate">
            · {t.tagline}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
          {/* Nationwide Town Selector Pill (never wraps language toggle on 360px screens) */}
          <button
            type="button"
            onClick={openTownPicker}
            aria-label={t.common.selectTown}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-white border border-[#003D2B]/12 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-[#003D2B] shadow-xs hover:border-[#FF6500]/50 active:scale-95 transition-all max-w-[116px] min-[390px]:max-w-[140px] sm:max-w-[220px] min-w-0"
          >
            <MapPin className="h-3.5 w-3.5 text-[#FF6500] shrink-0" />
            <span className="truncate">{displayTownName}</span>
            <ChevronDown className="h-3 w-3 text-[#667085] shrink-0" />
          </button>

          {/* Instant EN | BM | 中文 Toggle (strict single-line nowrap, >=36px tap height) */}
          <div
            className="inline-flex shrink-0 items-center rounded-full bg-[#E8F3EC] p-0.5 border border-[#003D2B]/10"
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
                  className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-full px-2 sm:px-2.5 py-1 text-[11px] font-extrabold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] ${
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
      </div>
    </header>
  );
}
