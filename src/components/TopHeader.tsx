"use client";

import React from "react";
import Link from "next/link";
import { ChevronDown, MapPin } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { pickLocalized } from "@/lib/i18n";
import { resolveKnownTown } from "@/lib/merchant-onboarding";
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
  const { locale, setLocale, townId, towns: appTowns, openTownPicker, t } = useApp();
  const effectiveTowns = propTowns && propTowns.length > 0 ? propTowns : appTowns;
  const activeTown = resolveKnownTown(townId, effectiveTowns);

  return (
    <header
      className={`sticky top-0 z-30 px-4 pt-3 pb-2.5 border-b border-[#003D2B]/8 backdrop-blur-md ${
        surface === "white" ? "bg-white/95" : "bg-[#FFF7E8]/95"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        {/* Official Brand Logo Asset */}
        <Link href="/" className="flex items-center shrink-0 focus:outline-none">
          <img
            src="/images/logo.png"
            alt="Hi!Town"
            width={108}
            height={36}
            className="h-8 w-auto object-contain select-none"
          />
        </Link>

        <div className="flex items-center gap-1.5 min-w-0">
          {/* Nationwide Town Selector Pill */}
          <button
            type="button"
            onClick={openTownPicker}
            aria-label={t.common.selectTown}
            className="inline-flex items-center gap-1 rounded-full bg-white border border-[#003D2B]/12 px-2.5 py-1.5 text-xs font-bold text-[#003D2B] shadow-xs active:scale-95 transition-transform max-w-[138px]"
          >
            <MapPin className="h-3.5 w-3.5 text-[#FF6500] shrink-0" />
            <span className="truncate">{pickLocalized(activeTown.name, locale)}</span>
            <ChevronDown className="h-3 w-3 text-[#667085] shrink-0" />
          </button>

          {/* Instant EN | BM | 中文 Toggle */}
          <div
            className="inline-flex items-center rounded-full bg-[#E8F3EC] p-0.5 border border-[#003D2B]/10"
            role="group"
            aria-label="Language"
          >
            {LOCALES.map((item) => {
              const active = locale === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLocale(item.id)}
                  className={`rounded-full px-2 py-1 text-[11px] font-extrabold transition-all ${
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
