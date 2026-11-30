"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronDown, MapPin, Check, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { SEED_TOWNS } from "@/data/batu-pahat-seed";
import { pickLocalized } from "@/lib/i18n";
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

export function TopHeader({ surface = "cream", towns = SEED_TOWNS }: TopHeaderProps) {
  const { locale, setLocale, townId, setTownId, t } = useApp();
  const [townOpen, setTownOpen] = useState(false);

  const activeTown = towns.find((item) => item.id === townId) || towns[0];

  return (
    <>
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
            {/* Town Selector Pill */}
            <button
              type="button"
              onClick={() => setTownOpen(true)}
              aria-label={t.common.selectTown}
              className="inline-flex items-center gap-1 rounded-full bg-white border border-[#003D2B]/12 px-2.5 py-1.5 text-xs font-bold text-[#003D2B] shadow-xs active:scale-95 transition-transform max-w-[126px]"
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

      {/* Town Picker Bottom Sheet */}
      {townOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-hitown-modal="open"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setTownOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-[#FFF7E8] p-5 pb-8 shadow-2xl border-t border-[#003D2B]/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#003D2B]/15" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#003D2B]">{t.common.selectTown}</h2>
                <p className="mt-0.5 text-xs text-[#667085]">{t.common.selectTownSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setTownOpen(false)}
                className="rounded-full bg-white p-2 text-[#003D2B] border border-[#003D2B]/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {towns.map((town) => {
                const selected = town.id === townId;
                return (
                  <button
                    key={town.id}
                    type="button"
                    onClick={() => {
                      setTownId(town.id);
                      setTownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between rounded-2xl p-3.5 border text-left transition-all ${
                      selected
                        ? "bg-white border-[#FF6500] ring-2 ring-[#FF6500]/20"
                        : "bg-white/85 border-[#003D2B]/10 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                          town.is_coming_soon
                            ? "bg-[#E8F3EC] text-[#003D2B]"
                            : "bg-[#FF6500]/12 text-[#FF6500]"
                        }`}
                      >
                        <MapPin className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-sm text-[#202520]">
                            {pickLocalized(town.name, locale)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              town.is_coming_soon
                                ? "bg-[#E8F3EC] text-[#003D2B]"
                                : "bg-[#FFC400] text-[#003D2B]"
                            }`}
                          >
                            {town.is_coming_soon ? t.common.comingSoon : t.common.liveNow}
                          </span>
                        </div>
                        <p className="text-xs text-[#667085]">{town.state}</p>
                      </div>
                    </div>
                    {selected && (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FF6500] text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
