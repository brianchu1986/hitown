"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Compass, MapPin, PauseCircle, Store } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { pickLocalized } from "@/lib/i18n";
import { buildBecomeMerchantHref } from "@/lib/merchant-onboarding";
import type { LocalizedText, Town } from "@/types/hitown";

export interface PostalParentNoticeContext {
  starterId: string;
  starterName: LocalizedText;
  postalParentId: string;
  postalParentTown: Town | null;
}

interface TownStatusCardProps {
  town: Town;
  postalParentContext?: PostalParentNoticeContext | null;
}

export function TownStatusCard({ town, postalParentContext }: TownStatusCardProps) {
  const { locale, t, openTownPicker, requestTownChange, towns } = useApp();

  if (postalParentContext) {
    const localityName = pickLocalized(postalParentContext.starterName, locale);
    const parentTown = postalParentContext.postalParentTown;
    const parentName = parentTown
      ? pickLocalized(parentTown.name, locale)
      : postalParentContext.postalParentId.replace(/_/g, " ");

    return (
      <section className="rounded-3xl bg-white p-6 text-center border border-[#FF6500]/20 shadow-[0_8px_24px_rgba(0,61,43,0.06)] space-y-4">
        <div className="flex flex-col items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFE7D6] text-[#D94E00]">
            <MapPin className="h-7 w-7" />
          </div>

          <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#FFE7D6] px-3 py-1 text-[11px] font-extrabold text-[#D94E00]">
            {t.nationwide.postalParentBadge} · {localityName}
          </span>

          <h2 className="mt-3 text-lg font-extrabold text-[#003D2B]">
            {t.nationwide.postalParentTitle(localityName)}
          </h2>

          <p className="mt-1.5 text-sm text-[#667085] leading-relaxed max-w-sm">
            {t.nationwide.postalParentBody(localityName, parentName)}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {parentTown && (
            <button
              type="button"
              onClick={() => requestTownChange(parentTown.id)}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange"
            >
              <MapPin className="h-4 w-4" />
              <span>{t.nationwide.postalParentSelectParentCta(parentName)}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openTownPicker}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-3 text-sm font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
          >
            <Compass className="h-4 w-4 text-[#FF6500]" />
            <span>{t.nationwide.switchTownCta}</span>
          </button>
        </div>
      </section>
    );
  }

  const townName = pickLocalized(town.name, locale);
  const isSuspended = town.status === "suspended";

  return (
    <section className="rounded-3xl bg-white p-6 text-center border border-[#003D2B]/10 shadow-[0_8px_24px_rgba(0,61,43,0.06)] space-y-4">
      <div className="flex flex-col items-center">
        <div
          className={`flex h-14 w-14 items-center justify-center rounded-2xl ${
            isSuspended
              ? "bg-amber-100 text-amber-800"
              : "bg-[#FFC400]/25 text-[#FF6500]"
          }`}
        >
          {isSuspended ? <PauseCircle className="h-7 w-7" /> : <Compass className="h-7 w-7" />}
        </div>

        <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-3 py-1 text-[11px] font-extrabold text-[#003D2B]">
          <MapPin className="h-3 w-3 text-[#FF6500]" />
          {townName} · {town.state}
        </span>

        <h2 className="mt-3 text-lg font-extrabold text-[#003D2B]">
          {isSuspended
            ? t.nationwide.suspendedTitle(townName)
            : t.nationwide.comingSoonTitle(townName)}
        </h2>

        <p className="mt-1.5 text-sm text-[#667085] leading-relaxed max-w-sm">
          {isSuspended
            ? t.nationwide.suspendedBody(townName, town.state)
            : t.nationwide.comingSoonBody(townName, town.state)}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <button
          type="button"
          onClick={openTownPicker}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold btn-tactile-orange"
        >
          <MapPin className="h-4 w-4" />
          <span>{t.nationwide.switchTownCta}</span>
        </button>

        <Link
          href={buildBecomeMerchantHref(town.id, town.state_slug, towns)}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-4 py-3 text-sm font-extrabold text-[#003D2B] hover:border-[#FF6500] transition-colors"
        >
          <Store className="h-4 w-4 text-[#FF6500]" />
          <span>{t.nationwide.becomeMerchantInTownCta}</span>
          <ArrowRight className="h-4 w-4 text-[#FF6500]" />
        </Link>
      </div>
    </section>
  );
}
