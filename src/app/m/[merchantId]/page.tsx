import React from "react";
import { notFound } from "next/navigation";
import { OutletCatalogClient } from "@/components/OutletCatalogClient";
import { getOutletCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function MerchantOutletPage({
  params,
  searchParams,
}: {
  params: Promise<{ merchantId: string }>;
  searchParams: Promise<{ outlet?: string }>;
}) {
  const { merchantId } = await params;
  const { outlet: outletId } = await searchParams;
  const data = await getOutletCatalog(merchantId, outletId);

  if (!data) {
    notFound();
  }

  return (
    <OutletCatalogClient
      merchant={data.merchant}
      outlet={data.outlet}
      products={data.products}
      category={data.category}
    />
  );
}
