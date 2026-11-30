import React, { Suspense } from "react";
import type { Metadata } from "next";
import { BecomeMerchantClient } from "@/components/BecomeMerchantClient";

export const metadata: Metadata = {
  title: "Become a Merchant — Hi!Town",
  description:
    "Connect your local shop to Hi!Town with 0% Hi!Town marketplace transaction commission. Manage your catalog and receive inquiries directly in Niaga AI.",
};

export default function BecomeMerchantPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-[#FFF7E8] p-6">
          <div className="h-44 rounded-3xl bg-white/70 animate-pulse" />
        </div>
      }
    >
      <BecomeMerchantClient />
    </Suspense>
  );
}
