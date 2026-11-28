import {
  SEED_CATEGORIES,
  SEED_EDITORIAL_COLLECTIONS,
  SEED_MERCHANTS,
  SEED_OUTLETS,
  SEED_PRODUCTS,
  SEED_TOWNS,
} from "@/data/batu-pahat-seed";
import { createSupabaseAnonServerClient } from "@/lib/supabase/server";
import type {
  Category,
  ContactChannels,
  DeliveryFeeType,
  EditorialCollection,
  FulfillmentMode,
  Merchant,
  MerchantOutletCard,
  Outlet,
  Product,
  ProductOption,
  ProductOptionGroup,
  ProductWithOutlet,
  Town,
} from "@/types/hitown";

interface CatalogSnapshot {
  towns: Town[];
  categories: Category[];
  merchants: Merchant[];
  outlets: Outlet[];
  products: Product[];
  collections: EditorialCollection[];
  source: "supabase" | "seed";
}

async function loadCatalogSnapshot(): Promise<CatalogSnapshot> {
  const supabase = createSupabaseAnonServerClient();
  if (!supabase) {
    return {
      towns: SEED_TOWNS,
      categories: SEED_CATEGORIES,
      merchants: SEED_MERCHANTS,
      outlets: SEED_OUTLETS,
      products: SEED_PRODUCTS,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "seed",
    };
  }

  try {
    const [townsRes, catsRes, merchantsRes, outletsRes, productsRes, groupsRes, optionsRes] =
      await Promise.all([
        supabase.from("towns").select("*").eq("is_active", true).order("sort_order"),
        supabase.from("categories").select("*").eq("is_active", true).order("sort_order"),
        supabase.from("merchants").select("*").eq("is_active", true),
        supabase.from("outlets").select("*").eq("is_active", true),
        supabase.from("products").select("*").order("sort_order"),
        supabase.from("product_option_groups").select("*").order("sort_order"),
        supabase.from("product_options").select("*").order("sort_order"),
      ]);

    if (
      townsRes.error ||
      !townsRes.data?.length ||
      merchantsRes.error ||
      !merchantsRes.data?.length
    ) {
      throw new Error("Supabase catalog cache empty or unreachable; using Batu Pahat seed.");
    }

    const towns: Town[] = townsRes.data.map((r) => ({
      id: r.id,
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      state: r.state,
      is_active: r.is_active,
      is_coming_soon: r.is_coming_soon,
      sort_order: r.sort_order,
    }));

    const categories: Category[] = (catsRes.data || []).map((r) => ({
      id: r.id,
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      icon_key: r.icon_key,
      accent_color: r.accent_color,
      sort_order: r.sort_order,
    }));

    const merchants: Merchant[] = merchantsRes.data.map((r) => ({
      id: r.id,
      slug: r.slug,
      merchant_name: r.merchant_name,
      tagline: { en: r.tagline_en || "", bm: r.tagline_bm || "", zh: r.tagline_zh || "" },
      description: {
        en: r.description_en || "",
        bm: r.description_bm || "",
        zh: r.description_zh || "",
      },
      category_id: r.category_id,
      logo_url: r.logo_url,
      cover_image_url: r.cover_image_url || "/images/demo/roti-bakar-shop.jpg",
      is_featured: r.is_featured,
      is_active: r.is_active,
    }));

    const outlets: Outlet[] = (outletsRes.data || []).map((r) => ({
      id: r.id,
      merchant_id: r.merchant_id,
      town_id: r.town_id,
      outlet_name: r.outlet_name,
      address_line: r.address_line,
      area_label: r.area_label,
      is_open: r.is_open,
      accepting_inquiries: r.accepting_inquiries,
      fulfillment_modes: (r.fulfillment_modes || ["self_pickup"]) as FulfillmentMode[],
      delivery_fee_type: (r.delivery_fee_type || "merchant_quote") as DeliveryFeeType,
      delivery_note: {
        en: r.delivery_note_en || "",
        bm: r.delivery_note_bm || "",
        zh: r.delivery_note_zh || "",
      },
      operating_hours_text: r.operating_hours_text || "",
      prep_time_label: r.prep_time_label || "15 mins",
      contact_channels: (r.contact_channels || {}) as ContactChannels,
      is_active: r.is_active,
    }));

    const outletTownMap = new Map(outlets.map((o) => [o.id, o.town_id]));

    const optionsByGroup = new Map<string, ProductOption[]>();
    for (const r of optionsRes.data || []) {
      const list = optionsByGroup.get(r.option_group_id) || [];
      list.push({
        id: r.id,
        option_id: r.option_id,
        name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
        price_delta_sen: r.price_delta_sen,
        is_available: r.is_available,
        sort_order: r.sort_order,
      });
      optionsByGroup.set(r.option_group_id, list);
    }

    const groupsByProduct = new Map<string, ProductOptionGroup[]>();
    for (const r of groupsRes.data || []) {
      const list = groupsByProduct.get(r.product_id) || [];
      list.push({
        id: r.id,
        group_id: r.group_id,
        name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
        min_selections: r.min_selections,
        max_selections: r.max_selections,
        is_available: r.is_available,
        sort_order: r.sort_order,
        options: optionsByGroup.get(r.id) || [],
      });
      groupsByProduct.set(r.product_id, list);
    }

    const products: Product[] = (productsRes.data || []).map((r) => ({
      id: r.id,
      merchant_id: r.merchant_id,
      outlet_id: r.outlet_id,
      town_id: outletTownMap.get(r.outlet_id) || "batu-pahat",
      category_id: r.category_id,
      catalog_section: r.catalog_section || "Menu",
      name: { en: r.name_en, bm: r.name_bm, zh: r.name_zh },
      description: {
        en: r.description_en || "",
        bm: r.description_bm || "",
        zh: r.description_zh || "",
      },
      price_sen: r.price_sen,
      image_url: r.image_url || "/images/demo/morning-rituals.jpg",
      badge_label: r.badge_label_en
        ? { en: r.badge_label_en, bm: r.badge_label_bm || r.badge_label_en, zh: r.badge_label_zh || r.badge_label_en }
        : null,
      is_popular: r.is_popular,
      is_deal: r.is_deal,
      deal_highlight: r.deal_highlight_en
        ? {
            en: r.deal_highlight_en,
            bm: r.deal_highlight_bm || r.deal_highlight_en,
            zh: r.deal_highlight_zh || r.deal_highlight_en,
          }
        : null,
      is_available: r.is_available,
      sort_order: r.sort_order,
      option_groups: groupsByProduct.get(r.id) || [],
    }));

    return {
      towns,
      categories,
      merchants,
      outlets,
      products,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "supabase",
    };
  } catch {
    return {
      towns: SEED_TOWNS,
      categories: SEED_CATEGORIES,
      merchants: SEED_MERCHANTS,
      outlets: SEED_OUTLETS,
      products: SEED_PRODUCTS,
      collections: SEED_EDITORIAL_COLLECTIONS,
      source: "seed",
    };
  }
}

export async function getCatalogData(filters?: {
  townId?: string;
  categoryId?: string;
  fulfillmentMode?: FulfillmentMode;
  query?: string;
  onlyDeals?: boolean;
}) {
  const snapshot = await loadCatalogSnapshot();
  const townId = filters?.townId || "batu-pahat";
  const categoryId = filters?.categoryId && filters.categoryId !== "all" ? filters.categoryId : undefined;
  const fulfillmentMode = filters?.fulfillmentMode;
  const q = filters?.query?.trim().toLowerCase();

  const merchantMap = new Map(snapshot.merchants.map((m) => [m.id, m]));
  const outletMap = new Map(snapshot.outlets.map((o) => [o.id, o]));

  const filteredOutlets = snapshot.outlets.filter((o) => {
    if (o.town_id !== townId) return false;
    const merchant = merchantMap.get(o.merchant_id);
    if (!merchant) return false;
    if (categoryId && merchant.category_id !== categoryId) return false;
    if (fulfillmentMode && !o.fulfillment_modes.includes(fulfillmentMode)) return false;
    if (q) {
      const hay = [
        merchant.merchant_name,
        merchant.tagline.en,
        merchant.tagline.bm,
        merchant.tagline.zh,
        o.outlet_name,
        o.area_label,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const merchantCards: MerchantOutletCard[] = filteredOutlets.map((outlet) => {
    const merchant = merchantMap.get(outlet.merchant_id)!;
    const outletProducts = snapshot.products.filter((p) => p.outlet_id === outlet.id && p.is_available);
    const minPrice = outletProducts.length
      ? Math.min(...outletProducts.map((p) => p.price_sen))
      : 0;
    return {
      merchant,
      outlet,
      product_count: outletProducts.length,
      highlight_price_sen: minPrice,
    };
  });

  const products: ProductWithOutlet[] = snapshot.products
    .filter((p) => {
      const outlet = outletMap.get(p.outlet_id);
      const merchant = merchantMap.get(p.merchant_id);
      if (!outlet || !merchant) return false;
      if (outlet.town_id !== townId) return false;
      if (categoryId && p.category_id !== categoryId) return false;
      if (fulfillmentMode && !outlet.fulfillment_modes.includes(fulfillmentMode)) return false;
      if (filters?.onlyDeals && !p.is_deal) return false;
      if (q) {
        const hay = [
          p.name.en,
          p.name.bm,
          p.name.zh,
          p.description.en,
          p.description.bm,
          p.description.zh,
          merchant.merchant_name,
          outlet.outlet_name,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => {
      const outlet = outletMap.get(p.outlet_id)!;
      const merchant = merchantMap.get(p.merchant_id)!;
      return {
        ...p,
        merchant_name: merchant.merchant_name,
        outlet_name: outlet.outlet_name,
        area_label: outlet.area_label,
        fulfillment_modes: outlet.fulfillment_modes,
        is_open: outlet.is_open,
        accepting_inquiries: outlet.accepting_inquiries,
      };
    });

  return {
    towns: snapshot.towns,
    categories: snapshot.categories,
    collections: snapshot.collections.filter((c) => c.town_id === townId),
    merchantCards,
    products,
    source: snapshot.source,
  };
}

export async function getOutletCatalog(merchantId: string, outletId?: string) {
  const snapshot = await loadCatalogSnapshot();
  const merchant = snapshot.merchants.find((m) => m.id === merchantId || m.slug === merchantId);
  if (!merchant) return null;

  const merchantOutlets = snapshot.outlets.filter((o) => o.merchant_id === merchant.id);
  const outlet =
    (outletId ? merchantOutlets.find((o) => o.id === outletId) : undefined) || merchantOutlets[0];
  if (!outlet) return null;

  const products = snapshot.products
    .filter((p) => p.outlet_id === outlet.id)
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    merchant,
    outlet,
    outlets: merchantOutlets,
    products,
    towns: snapshot.towns,
    source: snapshot.source,
  };
}
