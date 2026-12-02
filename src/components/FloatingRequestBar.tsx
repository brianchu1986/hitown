"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, ShoppingBag } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { formatMYR } from "@/lib/i18n";

interface FloatingRequestBarProps {
  aboveBottomNav?: boolean;
}

export function FloatingRequestBar({ aboveBottomNav = true }: FloatingRequestBarProps) {
  const { cart, cartItemCount, cartSubtotalSen, t } = useApp();

  if (!cart || cartItemCount === 0) return null;

  return (
    <div
      className={`fixed inset-x-0 lg:left-[236px] xl:left-[248px] z-40 px-4 pointer-events-none ${
        aboveBottomNav ? "bottom-[76px] lg:bottom-5" : "bottom-4"
      }`}
    >
      <div className="mx-auto w-full max-w-xl">
        <Link
          href="/request/new"
          className="pointer-events-auto flex items-center justify-between gap-3 rounded-2xl bg-[#003D2B] px-4 py-3.5 text-white shadow-[0_10px_28px_rgba(0,61,43,0.35)] border border-white/10 active:scale-[0.99] transition-transform"
        >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFC400] text-sm font-extrabold text-[#003D2B]">
            {cartItemCount}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-[#E8F3EC] flex items-center gap-1">
              <ShoppingBag className="h-3 w-3 shrink-0" />
              <span className="truncate">{cart.merchant_name}</span>
            </p>
            <p className="text-sm font-extrabold text-white">
              {formatMYR(cartSubtotalSen)}
            </p>
          </div>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#FF6500] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs">
          {t.outlet.reviewRequest}
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </Link>
      </div>
    </div>
  );
}
