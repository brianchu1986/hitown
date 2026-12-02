import type { Dictionary } from "@/lib/i18n";

export type PrimaryNavId = "home" | "explore" | "deals" | "requests" | "me";

export interface PrimaryNavItemConfig {
  id: PrimaryNavId;
  href: string;
  getLabel: (t: Dictionary) => string;
  match: (pathname: string) => boolean;
}

export const PRIMARY_NAV_ITEMS: readonly PrimaryNavItemConfig[] = [
  {
    id: "home",
    href: "/",
    getLabel: (t) => t.nav.home,
    match: (p) => p === "/",
  },
  {
    id: "explore",
    href: "/explore",
    getLabel: (t) => t.nav.explore,
    match: (p) => p.startsWith("/explore") || p.startsWith("/m/"),
  },
  {
    id: "deals",
    href: "/deals",
    getLabel: (t) => t.nav.deals,
    match: (p) => p.startsWith("/deals"),
  },
  {
    id: "requests",
    href: "/requests",
    getLabel: (t) => t.nav.requests,
    match: (p) => p.startsWith("/requests"),
  },
  {
    id: "me",
    href: "/me",
    getLabel: (t) => t.nav.me,
    match: (p) => p.startsWith("/me"),
  },
] as const;

export function getRequestsNavBadge(guestInquiriesCount: number, cartItemCount: number): number {
  if (guestInquiriesCount > 0) return guestInquiriesCount;
  if (cartItemCount > 0) return cartItemCount;
  return 0;
}
