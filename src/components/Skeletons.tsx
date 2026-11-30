"use client";

import React from "react";
import { TopHeader } from "@/components/TopHeader";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/**
 * Base Hi!Town content-shaped skeleton block.
 * Uses warm cream/neutral shimmer that respects `prefers-reduced-motion`.
 */
export function Skeleton({ className = "", ...rest }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`skeleton-shimmer rounded-xl ${className}`}
      {...rest}
    />
  );
}

/**
 * Matches `ShopCard` exact dimensions & hierarchy (no layout shift).
 */
export function MerchantCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex gap-3.5 rounded-3xl bg-white p-3 border border-[#003D2B]/8 shadow-[0_6px_20px_rgba(0,61,43,0.04)]"
    >
      <Skeleton className="h-24 w-24 shrink-0 rounded-2xl" />
      <div className="flex flex-1 min-w-0 flex-col justify-between py-0.5">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5 flex-1 min-w-0">
              <Skeleton className="h-4 w-3/4 rounded-lg" />
              <Skeleton className="h-3 w-1/2 rounded-lg" />
            </div>
            <Skeleton className="h-5 w-12 shrink-0 rounded-full" />
          </div>
          <Skeleton className="h-3 w-5/6 rounded-lg" />
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-4 w-16 rounded-full" />
            <Skeleton className="h-4 w-20 rounded-full" />
          </div>
          <Skeleton className="h-4 w-12 rounded-lg" />
        </div>

        <div className="mt-1.5 flex items-center gap-3">
          <Skeleton className="h-3 w-24 rounded-lg" />
          <Skeleton className="h-3 w-14 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

/**
 * Matches `ProductCard` exact dimensions (both `compact` shelf and 2-col grid).
 */
export function ProductCardSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`flex flex-col overflow-hidden rounded-3xl bg-white border border-[#003D2B]/8 shadow-[0_6px_20px_rgba(0,61,43,0.04)] ${
        compact ? "w-[216px] shrink-0" : "w-full"
      }`}
    >
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <div className="flex flex-1 flex-col p-3 space-y-2">
        <Skeleton className="h-3 w-2/3 rounded-md" />
        <Skeleton className="h-4 w-5/6 rounded-lg" />
        <div className="flex gap-1 pt-0.5">
          <Skeleton className="h-4 w-16 rounded-full" />
          <Skeleton className="h-4 w-14 rounded-full" />
        </div>
        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
          <div className="space-y-1">
            <Skeleton className="h-5 w-16 rounded-lg" />
            <Skeleton className="h-2.5 w-12 rounded-md" />
          </div>
          <Skeleton className="h-10 w-10 rounded-2xl shrink-0" />
        </div>
      </div>
    </div>
  );
}

/**
 * Matches `OutletCatalogClient` cover hero, outlet info card, and categorized menu rows.
 */
export function MerchantPageSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8] pb-24" aria-busy="true">
      {/* Cover Hero Skeleton */}
      <div className="relative h-52 w-full bg-[#E8F3EC] overflow-hidden">
        <Skeleton className="h-full w-full rounded-none" />
        <div className="absolute bottom-4 left-4 right-4 space-y-2">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-7 w-2/3 rounded-xl" />
          <Skeleton className="h-3.5 w-1/3 rounded-lg" />
        </div>
      </div>

      {/* Outlet Info Card Skeleton */}
      <div className="px-4 -mt-3 relative z-10 space-y-4">
        <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-[0_8px_24px_rgba(0,61,43,0.06)] space-y-3">
          <Skeleton className="h-3.5 w-full rounded-lg" />
          <Skeleton className="h-3.5 w-4/5 rounded-lg" />

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-[#FFF7E8] p-2.5 space-y-1.5 border border-[#003D2B]/8">
              <Skeleton className="h-2.5 w-14 rounded-md" />
              <Skeleton className="h-4 w-24 rounded-lg" />
            </div>
            <div className="rounded-2xl bg-[#FFF7E8] p-2.5 space-y-1.5 border border-[#003D2B]/8">
              <Skeleton className="h-2.5 w-14 rounded-md" />
              <Skeleton className="h-4 w-20 rounded-lg" />
            </div>
          </div>

          <Skeleton className="h-3.5 w-3/4 rounded-lg" />

          <div className="flex gap-2">
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-6 w-32 rounded-full" />
          </div>
        </div>

        {/* Categorized Menu Skeleton */}
        <div className="space-y-4 pt-1">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-28 rounded-lg" />
            <Skeleton className="h-5 w-7 rounded-full" />
          </div>

          <div className="space-y-3">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex gap-3 rounded-3xl bg-white p-3 border border-[#003D2B]/8"
              >
                <div className="flex-1 min-w-0 flex flex-col justify-between space-y-2">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-3/4 rounded-lg" />
                    <Skeleton className="h-3 w-full rounded-md" />
                    <Skeleton className="h-3 w-2/3 rounded-md" />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Skeleton className="h-4 w-16 rounded-lg" />
                    <Skeleton className="h-9 w-9 rounded-2xl" />
                  </div>
                </div>
                <Skeleton className="h-24 w-24 shrink-0 rounded-2xl" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Matches guest inquiry history card in `src/app/requests/page.tsx`.
 */
export function InquiryCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-[0_6px_20px_rgba(0,61,43,0.04)] space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1.5 flex-1 min-w-0">
          <Skeleton className="h-3 w-28 rounded-md" />
          <Skeleton className="h-4 w-3/4 rounded-lg" />
          <Skeleton className="h-3 w-1/2 rounded-md" />
        </div>
        <Skeleton className="h-6 w-20 shrink-0 rounded-full" />
      </div>
      <div className="flex items-center justify-between pt-2.5 border-t border-[#003D2B]/8">
        <Skeleton className="h-3.5 w-36 rounded-lg" />
        <Skeleton className="h-4 w-4 rounded-full" />
      </div>
    </div>
  );
}

/**
 * Matches inquiry status banner, 4-step timeline, contact actions, and items snapshot
 * in `src/app/requests/[inquiryId]/page.tsx`.
 */
export function StatusTimelineSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      {/* Delivery State Banner Skeleton */}
      <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-4 w-44 rounded-lg" />
          <Skeleton className="h-5 w-10 rounded-full" />
        </div>
        <Skeleton className="h-3 w-5/6 rounded-md" />
      </div>

      {/* Merchant Status & 4-Step Timeline Skeleton */}
      <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-5 w-44 rounded-lg" />
            <Skeleton className="h-3 w-28 rounded-md" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>

        <div className="space-y-3 pt-1">
          {[0, 1, 2, 3].map((step) => (
            <div key={step} className="flex items-start gap-3">
              <div className="flex flex-col items-center">
                <Skeleton className="h-6 w-6 rounded-full" />
                {step < 3 && <Skeleton className="mt-1 h-5 w-0.5 rounded-full" />}
              </div>
              <div className="flex-1 space-y-1.5 pt-0.5">
                <Skeleton className="h-3.5 w-28 rounded-md" />
                <Skeleton className="h-3 w-4/5 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Direct Contact Card Skeleton */}
      <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 space-y-3">
        <Skeleton className="h-4 w-40 rounded-lg" />
        <div className="grid grid-cols-2 gap-2.5">
          <Skeleton className="h-11 w-full rounded-2xl" />
          <Skeleton className="h-11 w-full rounded-2xl" />
        </div>
      </div>

      {/* Items Snapshot Skeleton */}
      <div className="rounded-3xl bg-white p-4 border border-[#003D2B]/10 space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-32 rounded-lg" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <div className="space-y-2.5">
          <div className="flex justify-between">
            <Skeleton className="h-3.5 w-40 rounded-md" />
            <Skeleton className="h-3.5 w-14 rounded-md" />
          </div>
          <div className="flex justify-between">
            <Skeleton className="h-3.5 w-32 rounded-md" />
            <Skeleton className="h-3.5 w-14 rounded-md" />
          </div>
        </div>
        <Skeleton className="h-11 w-full rounded-2xl" />
      </div>
    </div>
  );
}

/**
 * Option group skeleton used inside `CustomizationModal` while options load.
 */
export function CustomizationOptionsSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      {[0, 1].map((grp) => (
        <div
          key={grp}
          className="rounded-2xl bg-white p-3.5 border border-[#003D2B]/8 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <Skeleton className="h-4 w-28 rounded-lg" />
              <Skeleton className="h-3 w-20 rounded-md" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-11 w-full rounded-xl" />
            <Skeleton className="h-11 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Route-level Home skeleton preserving TopHeader (BottomNav stays mounted in layout).
 */
export function HomePageSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8]" aria-busy="true">
      <TopHeader surface="cream" />
      <div className="px-4 pt-4 space-y-6 pb-8">
        <div className="space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div className="space-y-1.5">
              <Skeleton className="h-7 w-44 rounded-xl" />
              <Skeleton className="h-3.5 w-32 rounded-lg" />
            </div>
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
          <Skeleton className="h-12 w-full rounded-full" />
        </div>

        {/* Categories */}
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-32 rounded-lg" />
          <div className="grid grid-cols-5 gap-2">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="flex flex-col items-center gap-1.5">
                <Skeleton className="h-14 w-14 rounded-2xl" />
                <Skeleton className="h-3 w-12 rounded-md" />
              </div>
            ))}
          </div>
        </div>

        {/* Featured Products horizontal shelf */}
        <div className="space-y-2.5">
          <Skeleton className="h-5 w-40 rounded-lg" />
          <div className="-mx-4 flex gap-3 overflow-hidden px-4">
            <ProductCardSkeleton compact />
            <ProductCardSkeleton compact />
          </div>
        </div>

        {/* Shops list */}
        <div className="space-y-3">
          <Skeleton className="h-5 w-32 rounded-lg" />
          <MerchantCardSkeleton />
          <MerchantCardSkeleton />
        </div>
      </div>
    </div>
  );
}

/**
 * Route-level Explore skeleton preserving TopHeader.
 */
export function ExplorePageSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8]" aria-busy="true">
      <TopHeader surface="white" />
      <div className="px-4 pt-4 space-y-4 pb-10">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-36 rounded-xl" />
          <Skeleton className="h-3.5 w-56 rounded-lg" />
        </div>
        <Skeleton className="h-11 w-full rounded-2xl" />
        <Skeleton className="h-11 w-full rounded-2xl" />
        <div className="flex gap-2 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-20 shrink-0 rounded-full" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <ProductCardSkeleton />
          <ProductCardSkeleton />
          <ProductCardSkeleton />
          <ProductCardSkeleton />
        </div>
      </div>
    </div>
  );
}

/**
 * Route-level Deals skeleton preserving TopHeader.
 */
export function DealsPageSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8]" aria-busy="true">
      <TopHeader surface="cream" />
      <div className="px-4 pt-4 space-y-5 pb-10">
        <Skeleton className="h-32 w-full rounded-3xl" />
        <Skeleton className="h-5 w-44 rounded-lg" />
        <div className="space-y-3.5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-3xl bg-white border border-[#003D2B]/8"
            >
              <Skeleton className="h-44 w-full rounded-none" />
              <div className="p-4 space-y-2.5">
                <Skeleton className="h-3.5 w-40 rounded-md" />
                <Skeleton className="h-5 w-3/4 rounded-lg" />
                <Skeleton className="h-3.5 w-full rounded-md" />
                <div className="pt-2 flex items-center justify-between">
                  <Skeleton className="h-6 w-20 rounded-lg" />
                  <Skeleton className="h-10 w-32 rounded-2xl" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Route-level Requests history skeleton preserving TopHeader.
 */
export function RequestsPageSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8]" aria-busy="true">
      <TopHeader surface="white" />
      <div className="px-4 pt-4 space-y-4 pb-10">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-36 rounded-xl" />
          <Skeleton className="h-3.5 w-52 rounded-lg" />
        </div>
        <div className="space-y-3">
          <InquiryCardSkeleton />
          <InquiryCardSkeleton />
        </div>
      </div>
    </div>
  );
}

/**
 * Route-level `/become-a-merchant` skeleton preserving TopHeader.
 */
export function BecomeMerchantSkeleton() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8]" aria-busy="true">
      <TopHeader surface="cream" />
      <div className="px-4 pt-3 pb-10 space-y-5">
        <Skeleton className="h-8 w-20 rounded-full" />
        <Skeleton className="h-56 w-full rounded-3xl" />
        <Skeleton className="h-44 w-full rounded-3xl" />
        <div className="space-y-2.5">
          <Skeleton className="h-24 w-full rounded-3xl" />
          <Skeleton className="h-24 w-full rounded-3xl" />
        </div>
      </div>
    </div>
  );
}
