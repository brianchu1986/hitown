import React from "react";
import { StatusTimelineSkeleton } from "@/components/Skeletons";

export default function InquiryDetailLoading() {
  return (
    <div className="min-h-dvh bg-[#FFF7E8] pb-10">
      <div className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-[#003D2B]/10 px-4 flex items-center" />
      <div className="px-4 pt-4">
        <StatusTimelineSkeleton />
      </div>
    </div>
  );
}
