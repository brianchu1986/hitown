import React from "react";

export default function EventDetailLoading() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8] px-4 sm:px-5 lg:px-8 pt-6 pb-14">
      <div className="mx-auto w-full max-w-[1040px] space-y-5">
        <div className="h-9 w-28 rounded-full skeleton-shimmer" />
        <div className="rounded-3xl bg-white border border-[#003D2B]/10 overflow-hidden">
          <div className="h-64 skeleton-shimmer" />
          <div className="p-6 space-y-3">
            <div className="h-7 w-2/3 rounded-xl skeleton-shimmer" />
            <div className="h-4 w-1/3 rounded-lg skeleton-shimmer" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
              <div className="h-24 rounded-2xl skeleton-shimmer" />
              <div className="h-24 rounded-2xl skeleton-shimmer" />
              <div className="h-24 rounded-2xl skeleton-shimmer" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
