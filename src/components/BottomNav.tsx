"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Flame, Home, ReceiptText, UserRound } from "lucide-react";
import { useApp } from "@/components/AppProvider";

export function BottomNav() {
  const pathname = usePathname();
  const { t, guestInquiries, cartItemCount } = useApp();

  // Hide bottom tab bar on focused checkout / outlet pages where sticky CTA sits at bottom?
  // Keep persistent on the 5 main tabs and also allow easy navigation everywhere except /request/new
  if (pathname === "/request/new") {
    return null;
  }

  const tabs = [
    { href: "/", label: t.nav.home, icon: Home, match: (p: string) => p === "/" },
    {
      href: "/explore",
      label: t.nav.explore,
      icon: Compass,
      match: (p: string) => p.startsWith("/explore") || p.startsWith("/m/"),
    },
    {
      href: "/deals",
      label: t.nav.deals,
      icon: Flame,
      match: (p: string) => p.startsWith("/deals"),
    },
    {
      href: "/requests",
      label: t.nav.requests,
      icon: ReceiptText,
      match: (p: string) => p.startsWith("/requests"),
      badge: guestInquiries.length > 0 ? guestInquiries.length : cartItemCount > 0 ? cartItemCount : 0,
    },
    {
      href: "/me",
      label: t.nav.me,
      icon: UserRound,
      match: (p: string) => p.startsWith("/me"),
    },
  ];

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-md md:max-w-2xl lg:max-w-4xl bg-white/95 backdrop-blur-md border-t border-[#003D2B]/10 px-2 pt-2 pb-safe shadow-[0_-4px_20px_rgba(0,61,43,0.06)]"
    >
      <div className="grid grid-cols-5 gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-2xl py-1.5 transition-all active:scale-95 ${
                active ? "text-[#FF6500]" : "text-[#667085] hover:text-[#003D2B]"
              }`}
            >
              <div
                className={`relative flex h-8 w-12 items-center justify-center rounded-2xl transition-colors ${
                  active ? "bg-[#FF6500]/12" : ""
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.5 : 2} />
                {tab.badge ? (
                  <span className="absolute -top-0.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6500] px-1 text-[10px] font-extrabold text-white">
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                ) : null}
              </div>
              <span
                className={`mt-0.5 text-[11px] leading-tight ${
                  active ? "font-extrabold text-[#FF6500]" : "font-semibold"
                }`}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
