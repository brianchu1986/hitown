"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Flame, Home, ReceiptText, UserRound } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  getRequestsNavBadge,
  PRIMARY_NAV_ITEMS,
  type PrimaryNavId,
} from "@/lib/nav-items";

const NAV_ICONS: Record<PrimaryNavId, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  home: Home,
  explore: Compass,
  deals: Flame,
  requests: ReceiptText,
  me: UserRound,
};

export function BottomNav() {
  const pathname = usePathname();
  const { t, guestInquiries, cartItemCount } = useApp();

  // Keep persistent on mobile & tablet (<1024px) across main tabs except focused /request/new checkout
  if (pathname === "/request/new") {
    return null;
  }

  const requestsBadge = getRequestsNavBadge(guestInquiries.length, cartItemCount);

  return (
    <nav
      aria-label="Primary Navigation"
      data-testid="mobile-bottom-nav"
      className="fixed inset-x-0 bottom-0 z-40 w-full lg:hidden bg-white/95 backdrop-blur-md border-t border-[#003D2B]/10 px-2 pt-2 pb-safe shadow-[0_-4px_20px_rgba(0,61,43,0.06)]"
    >
      <div className="mx-auto max-w-2xl grid grid-cols-5 gap-1">
        {PRIMARY_NAV_ITEMS.map((tab) => {
          const Icon = NAV_ICONS[tab.id];
          const active = tab.match(pathname);
          const badge = tab.id === "requests" ? requestsBadge : 0;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-2xl py-1.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] ${
                active ? "text-[#FF6500]" : "text-[#667085] hover:text-[#003D2B]"
              }`}
            >
              <div
                className={`relative flex h-8 w-12 items-center justify-center rounded-2xl transition-colors ${
                  active ? "bg-[#FF6500]/12" : ""
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.5 : 2} />
                {badge ? (
                  <span className="absolute -top-0.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6500] px-1 text-[10px] font-extrabold text-white">
                    {badge > 9 ? "9+" : badge}
                  </span>
                ) : null}
              </div>
              <span
                className={`mt-0.5 text-[11px] leading-tight ${
                  active ? "font-extrabold text-[#FF6500]" : "font-semibold"
                }`}
              >
                {tab.getLabel(t)}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
