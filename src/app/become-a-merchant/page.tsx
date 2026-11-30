import React, { Suspense } from "react";
import type { Metadata } from "next";
import { BecomeMerchantClient } from "@/components/BecomeMerchantClient";
import { BecomeMerchantSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Become a Merchant — Hi!Town",
  description:
    "Connect your local shop to Hi!Town with 0% Hi!Town marketplace transaction commission. Manage your catalog and receive inquiries directly in Niaga AI.",
};

export default function BecomeMerchantPage() {
  return (
    <Suspense fallback={<BecomeMerchantSkeleton />}>
      <BecomeMerchantClient />
    </Suspense>
  );
}
