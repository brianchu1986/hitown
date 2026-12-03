import React from "react";

export default function EventsLoading() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8] px-4 sm:px-5 lg:px-8 pt-6 pb-12">
      <div className="mx-auto w-full max-w-[1440px] space-y-5">
        <div className="h-8 w-56 rounded-2xl skeleton-shimmer" />
        <div className="h-28 rounded-3xl bg-white border border-[#003D2B]/10 p-4 space-y-3">
          <div className="h-10 rounded-2xl skeleton-shimmer" />
          <div className="flex gap-2">
            <div className="h-7 w-20 rounded-full skeleton-shimmer" />
            <div className="h-7 w-24 rounded-full skeleton-shimmer" />
            <div className="h-7 w-24 rounded-full skeleton-shimmer" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-72 rounded-3xl bg-white border border-[#003D2B]/10 overflow-hidden"
            >
              <div className="h-36 skeleton-shimmer" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-3/4 rounded-lg skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded-lg skeleton-shimmer" />
                <div className="h-3 w-2/3 rounded-lg skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
