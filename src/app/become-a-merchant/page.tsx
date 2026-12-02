import React, { Suspense } from "react";
import type { Metadata } from "next";
import { BecomeMerchantClient } from "@/components/BecomeMerchantClient";
import { BecomeMerchantSkeleton } from "@/components/Skeletons";
import { getMarketplaceConfig } from "@/lib/marketplace-config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Become a Merchant — Hi!Town",
  description:
    "Your town. Your customers. Your business. Join Hi!Town and introduce your products to customers in your local community with 0% Hi!Town marketplace transaction commission.",
};

export default async function BecomeMerchantPage() {
  const config = await getMarketplaceConfig();

  return (
    <Suspense fallback={<BecomeMerchantSkeleton />}>
      <BecomeMerchantClient
        initialStates={config.states}
        initialTowns={config.towns}
        initialFreePlanOffer={config.free_plan_offer ?? null}
        initialCompatibility={config.compatibility ?? null}
      />
    </Suspense>
  );
}
