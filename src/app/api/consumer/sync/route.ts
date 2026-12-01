import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";
import { BASELINE_MALAYSIA_TOWNS } from "@/data/malaysia-locations";
import {
  computeExplorerProgression,
  createDefaultConsumerProfile,
  MILESTONE_XP_AWARDS,
  sanitizeNotificationPreferences,
  type ConsumerCloudSnapshot,
  type ConsumerProfileState,
} from "@/lib/consumer-sync";
import {
  createEmptyPersonalizationState,
  MAX_FAVOURITE_MERCHANTS,
  MAX_FAVOURITE_PRODUCTS,
  MAX_RECENT_OUTLETS,
  MAX_RECENT_PRODUCTS,
  type DiscoveryMilestoneId,
  type PersonalizationStateV1,
  type TownExplorerRecord,
} from "@/lib/personalization";
import { normalizeTownId } from "@/lib/pricing";
import { checkSlidingWindowRateLimit } from "@/lib/rate-limit";
import { authenticateConsumerRequest } from "@/lib/supabase/server";
import type { Locale, RequestCart, RequestCartItem } from "@/types/hitown";

const KNOWN_TOWN_IDS = new Set(BASELINE_MALAYSIA_TOWNS.map((t) => normalizeTownId(t.id)));

function safeTownId(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "batu_pahat";
  const normalized = normalizeTownId(raw);
  return KNOWN_TOWN_IDS.has(normalized) ? normalized : "batu_pahat";
}

function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || "";
  const msg = (error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

const notificationPrefsSchema = z.object({
  inquiry_updates: z.boolean().optional(),
  local_deals: z.boolean().optional(),
  town_launches: z.boolean().optional(),
  push_enabled: z.boolean().optional(),
});

const savedMerchantSchema = z.object({
  merchant_id: z.string().trim().min(1).max(100),
  outlet_id: z.string().trim().min(1).max(100),
  town_id: z.string().trim().min(1).max(60),
  saved_at: z.string().optional(),
  label_hint: z.string().max(180).optional(),
});

const savedProductSchema = z.object({
  item_id: z.string().trim().min(1).max(100),
  merchant_id: z.string().trim().min(1).max(100),
  outlet_id: z.string().trim().min(1).max(100),
  town_id: z.string().trim().min(1).max(60),
  saved_at: z.string().optional(),
  label_hint: z.string().max(180).optional(),
});

const recentOutletSchema = z.object({
  merchant_id: z.string().trim().min(1).max(100),
  outlet_id: z.string().trim().min(1).max(100),
  town_id: z.string().trim().min(1).max(60),
  category_id: z.string().max(80).optional(),
  viewed_at: z.string().optional(),
});

const recentProductSchema = z.object({
  item_id: z.string().trim().min(1).max(100),
  merchant_id: z.string().trim().min(1).max(100),
  outlet_id: z.string().trim().min(1).max(100),
  town_id: z.string().trim().min(1).max(60),
  category_id: z.string().max(80).optional(),
  viewed_at: z.string().optional(),
});

const townExplorerSchema = z.object({
  town_id: z.string().trim().min(1).max(60),
  visited_outlet_ids: z.array(z.string().trim().min(1).max(100)).max(200),
  viewed_item_ids: z.array(z.string().trim().min(1).max(100)).max(200),
  first_explored_at: z.string().optional(),
  last_explored_at: z.string().optional(),
});

const cartItemSchema = z.object({
  cart_line_id: z.string().trim().min(1).max(240),
  product_id: z.string().trim().min(1).max(100),
  product_name: z.record(z.string(), z.string()),
  image_url: z.string().max(600).default(""),
  unit_price_sen: z.number().int().min(0),
  extra_choice_surcharge_sen: z.number().int().min(0).default(0),
  quantity: z.number().int().min(1).max(99),
  selected_options: z.array(z.record(z.string(), z.unknown())).default([]),
  item_note: z.string().max(240).optional(),
});

const cartSchema = z.object({
  merchant_id: z.string().trim().min(1).max(100),
  merchant_name: z.string().trim().min(1).max(180),
  outlet_id: z.string().trim().min(1).max(100),
  outlet_name: z.string().trim().min(1).max(180),
  town_id: z.string().trim().min(1).max(60),
  catalog_version: z.string().max(100).default(""),
  fulfillment_modes: z.array(z.enum(["self_pickup", "merchant_delivery"])).default(["self_pickup"]),
  delivery_fee_type: z.enum(["merchant_quote", "not_applicable"]).default("merchant_quote"),
  delivery_note: z.record(z.string(), z.string()).default({ en: "", bm: "", zh: "" }),
  contact_channels: z.record(z.string(), z.unknown()).default({}),
  items: z.array(cartItemSchema).max(40),
});

const syncOperationSchema = z.object({
  operation_id: z.string().trim().min(1).max(100),
  op_type: z.enum([
    "profile_update",
    "notification_prefs_update",
    "fav_merchant_add",
    "fav_merchant_remove",
    "fav_product_add",
    "fav_product_remove",
    "recent_outlet_add",
    "recent_product_add",
    "clear_history",
    "clear_personalization",
    "cart_upsert",
    "cart_clear",
  ]),
  client_timestamp: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

const syncPostBodySchema = z.object({
  mode: z.enum(["upsert", "merge"]).default("upsert"),
  operations: z.array(syncOperationSchema).max(120).default([]),
  profile: z
    .object({
      display_name: z.string().trim().max(80).nullable().optional(),
      preferred_town_id: z.string().trim().min(1).max(60).optional(),
      preferred_locale: z.enum(["en", "bm", "zh"]).optional(),
      recent_town_ids: z.array(z.string().trim().min(1).max(60)).max(5).optional(),
      notification_preferences: notificationPrefsSchema.optional(),
    })
    .optional(),
  personalization: z
    .object({
      favourite_merchants: z.array(savedMerchantSchema).max(MAX_FAVOURITE_MERCHANTS).optional(),
      favourite_products: z.array(savedProductSchema).max(MAX_FAVOURITE_PRODUCTS).optional(),
      recent_outlets: z.array(recentOutletSchema).max(MAX_RECENT_OUTLETS).optional(),
      recent_products: z.array(recentProductSchema).max(MAX_RECENT_PRODUCTS).optional(),
      explorer_by_town: z.record(z.string(), townExplorerSchema).optional(),
      unlocked_milestones: z.array(z.string()).max(20).optional(),
    })
    .optional(),
  cart: cartSchema.nullable().optional(),
});

async function loadCloudSnapshot(
  userClient: SupabaseClient,
  user: User
): Promise<{ snapshot: ConsumerCloudSnapshot | null; schemaReady: boolean; errorMessage?: string }> {
  const userId = user.id;
  const isAnonymous = Boolean(user.is_anonymous);
  const userEmail = user.email ? user.email.toLowerCase() : null;
  const nowIso = new Date().toISOString();

  // Ensure profile exists (upsert idempotently under RLS auth.uid() = id)
  const { data: existingProfile, error: profSelectErr } = await userClient
    .from("consumer_profiles")
    .select(
      "id, display_name, email, preferred_town_id, preferred_locale, recent_town_ids, notification_preferences, is_anonymous, explorer_xp, explorer_level, last_synced_at"
    )
    .eq("id", userId)
    .maybeSingle();

  if (profSelectErr) {
    if (isMissingSchemaError(profSelectErr)) {
      return { snapshot: null, schemaReady: false };
    }
    return { snapshot: null, schemaReady: true, errorMessage: profSelectErr.message };
  }

  let profileRow = existingProfile;
  if (!profileRow) {
    const defaultMetaName =
      typeof user.user_metadata?.display_name === "string" && user.user_metadata.display_name.trim()
        ? user.user_metadata.display_name.trim().slice(0, 80)
        : null;
    const { data: inserted, error: insertErr } = await userClient
      .from("consumer_profiles")
      .upsert(
        {
          id: userId,
          display_name: defaultMetaName,
          email: userEmail,
          preferred_town_id: "batu_pahat",
          preferred_locale: "en",
          recent_town_ids: ["batu_pahat"],
          is_anonymous: isAnonymous,
          last_synced_at: nowIso,
        },
        { onConflict: "id" }
      )
      .select(
        "id, display_name, email, preferred_town_id, preferred_locale, recent_town_ids, notification_preferences, is_anonymous, explorer_xp, explorer_level, last_synced_at"
      )
      .single();

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        return { snapshot: null, schemaReady: false };
      }
      return { snapshot: null, schemaReady: true, errorMessage: insertErr.message };
    }
    profileRow = inserted;
  }

  const [
    favMerchantsRes,
    favProductsRes,
    recentOutletsRes,
    recentProductsRes,
    townExplorerRes,
    achievementsRes,
    cartRes,
    cartItemsRes,
  ] = await Promise.all([
    userClient
      .from("consumer_favourite_merchants")
      .select("merchant_id, outlet_id, town_id, label_hint, saved_at")
      .eq("consumer_id", userId)
      .order("saved_at", { ascending: false })
      .limit(MAX_FAVOURITE_MERCHANTS),
    userClient
      .from("consumer_favourite_products")
      .select("item_id, merchant_id, outlet_id, town_id, label_hint, saved_at")
      .eq("consumer_id", userId)
      .order("saved_at", { ascending: false })
      .limit(MAX_FAVOURITE_PRODUCTS),
    userClient
      .from("consumer_recent_outlets")
      .select("merchant_id, outlet_id, town_id, category_id, viewed_at")
      .eq("consumer_id", userId)
      .order("viewed_at", { ascending: false })
      .limit(MAX_RECENT_OUTLETS),
    userClient
      .from("consumer_recent_products")
      .select("item_id, merchant_id, outlet_id, town_id, category_id, viewed_at")
      .eq("consumer_id", userId)
      .order("viewed_at", { ascending: false })
      .limit(MAX_RECENT_PRODUCTS),
    userClient
      .from("consumer_town_explorer")
      .select("town_id, visited_outlet_ids, viewed_item_ids, first_explored_at, last_explored_at")
      .eq("consumer_id", userId),
    userClient
      .from("consumer_achievements")
      .select("milestone_id, xp_awarded, unlocked_at")
      .eq("consumer_id", userId),
    userClient
      .from("consumer_carts")
      .select(
        "merchant_id, merchant_name, outlet_id, outlet_name, town_id, catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels"
      )
      .eq("consumer_id", userId)
      .maybeSingle(),
    userClient
      .from("consumer_cart_items")
      .select(
        "cart_line_id, product_id, product_name, image_url, unit_price_sen, extra_choice_surcharge_sen, quantity, selected_options, item_note"
      )
      .eq("consumer_id", userId),
  ]);

  const errors = [
    favMerchantsRes.error,
    favProductsRes.error,
    recentOutletsRes.error,
    recentProductsRes.error,
    townExplorerRes.error,
    achievementsRes.error,
    cartRes.error,
    cartItemsRes.error,
  ].filter(Boolean);

  if (errors.some((e) => isMissingSchemaError(e))) {
    return { snapshot: null, schemaReady: false };
  }

  const personalization: PersonalizationStateV1 = createEmptyPersonalizationState();
  personalization.favourite_merchants = (favMerchantsRes.data || []).map((row) => ({
    merchant_id: String(row.merchant_id),
    outlet_id: String(row.outlet_id),
    town_id: normalizeTownId(String(row.town_id)),
    saved_at: String(row.saved_at || nowIso),
    label_hint: row.label_hint ? String(row.label_hint) : undefined,
  }));

  personalization.favourite_products = (favProductsRes.data || []).map((row) => ({
    item_id: String(row.item_id),
    merchant_id: String(row.merchant_id),
    outlet_id: String(row.outlet_id),
    town_id: normalizeTownId(String(row.town_id)),
    saved_at: String(row.saved_at || nowIso),
    label_hint: row.label_hint ? String(row.label_hint) : undefined,
  }));

  personalization.recent_outlets = (recentOutletsRes.data || []).map((row) => ({
    merchant_id: String(row.merchant_id),
    outlet_id: String(row.outlet_id),
    town_id: normalizeTownId(String(row.town_id)),
    category_id: row.category_id ? String(row.category_id) : undefined,
    viewed_at: String(row.viewed_at || nowIso),
  }));

  personalization.recent_products = (recentProductsRes.data || []).map((row) => ({
    item_id: String(row.item_id),
    merchant_id: String(row.merchant_id),
    outlet_id: String(row.outlet_id),
    town_id: normalizeTownId(String(row.town_id)),
    category_id: row.category_id ? String(row.category_id) : undefined,
    viewed_at: String(row.viewed_at || nowIso),
  }));

  const explorerMap: Record<string, TownExplorerRecord> = {};
  for (const row of townExplorerRes.data || []) {
    const tid = normalizeTownId(String(row.town_id));
    explorerMap[tid] = {
      town_id: tid,
      visited_outlet_ids: Array.isArray(row.visited_outlet_ids)
        ? row.visited_outlet_ids.map(String)
        : [],
      viewed_item_ids: Array.isArray(row.viewed_item_ids)
        ? row.viewed_item_ids.map(String)
        : [],
      first_explored_at: String(row.first_explored_at || nowIso),
      last_explored_at: String(row.last_explored_at || nowIso),
    };
  }
  personalization.explorer_by_town = explorerMap;

  const validMilestones = new Set<DiscoveryMilestoneId>([
    "first_spot",
    "curious_taster",
    "local_regular",
    "neighborhood_pro",
    "town_hopper",
    "favourite_curator",
  ]);
  personalization.unlocked_milestones = (achievementsRes.data || [])
    .map((r) => String(r.milestone_id))
    .filter((id): id is DiscoveryMilestoneId => validMilestones.has(id as DiscoveryMilestoneId));

  const progression = computeExplorerProgression(personalization);
  personalization.unlocked_milestones = progression.unlockedMilestones;

  let cart: RequestCart | null = null;
  if (cartRes.data && Array.isArray(cartItemsRes.data) && cartItemsRes.data.length > 0) {
    const items: RequestCartItem[] = cartItemsRes.data.map((row) => ({
      cart_line_id: String(row.cart_line_id),
      product_id: String(row.product_id),
      product_name: (row.product_name || { en: "", bm: "", zh: "" }) as RequestCartItem["product_name"],
      image_url: String(row.image_url || ""),
      unit_price_sen: Number(row.unit_price_sen || 0),
      extra_choice_surcharge_sen: Number(row.extra_choice_surcharge_sen || 0),
      quantity: Number(row.quantity || 1),
      selected_options: Array.isArray(row.selected_options)
        ? (row.selected_options as RequestCartItem["selected_options"])
        : [],
      item_note: row.item_note ? String(row.item_note) : undefined,
    }));
    cart = {
      merchant_id: String(cartRes.data.merchant_id),
      merchant_name: String(cartRes.data.merchant_name),
      outlet_id: String(cartRes.data.outlet_id),
      outlet_name: String(cartRes.data.outlet_name),
      town_id: normalizeTownId(String(cartRes.data.town_id)),
      catalog_version: String(cartRes.data.catalog_version || ""),
      fulfillment_modes: Array.isArray(cartRes.data.fulfillment_modes)
        ? (cartRes.data.fulfillment_modes as RequestCart["fulfillment_modes"])
        : ["self_pickup"],
      delivery_fee_type:
        cartRes.data.delivery_fee_type === "not_applicable" ? "not_applicable" : "merchant_quote",
      delivery_note: (cartRes.data.delivery_note || { en: "", bm: "", zh: "" }) as RequestCart["delivery_note"],
      contact_channels: (cartRes.data.contact_channels || {}) as RequestCart["contact_channels"],
      items,
    };
  }

  const localeRaw = profileRow.preferred_locale;
  const preferredLocale: Locale =
    localeRaw === "bm" || localeRaw === "zh" ? localeRaw : "en";
  const preferredTown = safeTownId(profileRow.preferred_town_id);
  const profile: ConsumerProfileState = {
    ...createDefaultConsumerProfile(preferredTown, preferredLocale),
    display_name: profileRow.display_name ? String(profileRow.display_name) : null,
    email: userEmail || (profileRow.email ? String(profileRow.email) : null),
    preferred_town_id: preferredTown,
    preferred_locale: preferredLocale,
    recent_town_ids: Array.isArray(profileRow.recent_town_ids)
      ? profileRow.recent_town_ids.map((id: unknown) => safeTownId(id)).slice(0, 5)
      : [preferredTown],
    notification_preferences: sanitizeNotificationPreferences(profileRow.notification_preferences),
    is_anonymous: isAnonymous,
    explorer_xp: progression.xp,
    explorer_level: progression.level,
    last_synced_at: profileRow.last_synced_at ? String(profileRow.last_synced_at) : nowIso,
  };

  return {
    schemaReady: true,
    snapshot: {
      schema_ready: true,
      user_id: userId,
      is_anonymous: isAnonymous,
      email: userEmail,
      profile,
      personalization,
      cart,
      synced_at: nowIso,
    },
  };
}

export async function GET(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rate = checkSlidingWindowRateLimit({
    key: `consumer_sync_get:${auth.user.id}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many sync requests" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  const loaded = await loadCloudSnapshot(auth.userClient, auth.user);
  if (!loaded.schemaReady) {
    return NextResponse.json(
      { schema_ready: false, message: "Consumer sync migration not yet applied." },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!loaded.snapshot) {
    return NextResponse.json(
      { error: loaded.errorMessage || "Unable to load consumer state" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(loaded.snapshot, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rate = checkSlidingWindowRateLimit({
    key: `consumer_sync_post:${auth.user.id}`,
    limit: 45,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many sync updates" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = syncPostBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sync payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = parsed.data;
  const userId = auth.user.id;
  const userEmail = auth.user.email ? auth.user.email.toLowerCase() : null;
  const isAnonymous = Boolean(auth.user.is_anonymous);
  const nowIso = new Date().toISOString();

  // Verify schema readiness and ensure profile row exists
  const initialCheck = await loadCloudSnapshot(auth.userClient, auth.user);
  if (!initialCheck.schemaReady) {
    return NextResponse.json(
      { schema_ready: false, message: "Consumer sync migration not yet applied." },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Record deduplicated sync operation IDs (best-effort audit & idempotency tracking)
  if (body.operations.length > 0) {
    await auth.userClient.from("consumer_sync_operations").upsert(
      body.operations.map((op) => ({
        consumer_id: userId,
        operation_id: op.operation_id,
        op_type: op.op_type,
        client_timestamp: op.client_timestamp || nowIso,
      })),
      { onConflict: "consumer_id,operation_id", ignoreDuplicates: true }
    );
  }

  // 1. Update consumer profile & stored notification preferences
  const profilePatch: Record<string, unknown> = {
    id: userId,
    is_anonymous: isAnonymous,
    email: userEmail,
    last_synced_at: nowIso,
  };
  if (body.profile) {
    if (body.profile.display_name !== undefined) {
      profilePatch.display_name = body.profile.display_name
        ? body.profile.display_name.trim().slice(0, 80)
        : null;
    }
    if (body.profile.preferred_town_id) {
      profilePatch.preferred_town_id = safeTownId(body.profile.preferred_town_id);
    }
    if (body.profile.preferred_locale) {
      profilePatch.preferred_locale = body.profile.preferred_locale;
    }
    if (body.profile.recent_town_ids && body.profile.recent_town_ids.length > 0) {
      profilePatch.recent_town_ids = Array.from(
        new Set(body.profile.recent_town_ids.map((id) => safeTownId(id)))
      ).slice(0, 5);
    }
    if (body.profile.notification_preferences) {
      profilePatch.notification_preferences = sanitizeNotificationPreferences(
        body.profile.notification_preferences
      );
    }
  }

  const { error: profileUpsertErr } = await auth.userClient
    .from("consumer_profiles")
    .upsert(profilePatch, { onConflict: "id" });

  if (profileUpsertErr) {
    if (isMissingSchemaError(profileUpsertErr)) {
      return NextResponse.json(
        { schema_ready: false, message: "Consumer sync migration not yet applied." },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to persist consumer profile" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 2. Sync personalization tables (upsert mode replaces removed entries; merge mode unions cleanly)
  if (body.personalization) {
    const p = body.personalization;
    const isUpsertMode = body.mode === "upsert";

    if (p.favourite_merchants) {
      if (isUpsertMode) {
        await auth.userClient
          .from("consumer_favourite_merchants")
          .delete()
          .eq("consumer_id", userId);
      }
      if (p.favourite_merchants.length > 0) {
        await auth.userClient.from("consumer_favourite_merchants").upsert(
          p.favourite_merchants.map((m) => ({
            consumer_id: userId,
            merchant_id: m.merchant_id,
            outlet_id: m.outlet_id,
            town_id: safeTownId(m.town_id),
            label_hint: m.label_hint ?? null,
            saved_at: m.saved_at || nowIso,
          })),
          { onConflict: "consumer_id,merchant_id,outlet_id" }
        );
      }
    }

    if (p.favourite_products) {
      if (isUpsertMode) {
        await auth.userClient
          .from("consumer_favourite_products")
          .delete()
          .eq("consumer_id", userId);
      }
      if (p.favourite_products.length > 0) {
        await auth.userClient.from("consumer_favourite_products").upsert(
          p.favourite_products.map((item) => ({
            consumer_id: userId,
            item_id: item.item_id,
            merchant_id: item.merchant_id,
            outlet_id: item.outlet_id,
            town_id: safeTownId(item.town_id),
            label_hint: item.label_hint ?? null,
            saved_at: item.saved_at || nowIso,
          })),
          { onConflict: "consumer_id,outlet_id,item_id" }
        );
      }
    }

    if (p.recent_outlets) {
      if (isUpsertMode) {
        await auth.userClient
          .from("consumer_recent_outlets")
          .delete()
          .eq("consumer_id", userId);
      }
      if (p.recent_outlets.length > 0) {
        await auth.userClient.from("consumer_recent_outlets").upsert(
          p.recent_outlets.map((o) => ({
            consumer_id: userId,
            merchant_id: o.merchant_id,
            outlet_id: o.outlet_id,
            town_id: safeTownId(o.town_id),
            category_id: o.category_id ?? null,
            viewed_at: o.viewed_at || nowIso,
          })),
          { onConflict: "consumer_id,outlet_id" }
        );
      }
    }

    if (p.recent_products) {
      if (isUpsertMode) {
        await auth.userClient
          .from("consumer_recent_products")
          .delete()
          .eq("consumer_id", userId);
      }
      if (p.recent_products.length > 0) {
        await auth.userClient.from("consumer_recent_products").upsert(
          p.recent_products.map((item) => ({
            consumer_id: userId,
            item_id: item.item_id,
            merchant_id: item.merchant_id,
            outlet_id: item.outlet_id,
            town_id: safeTownId(item.town_id),
            category_id: item.category_id ?? null,
            viewed_at: item.viewed_at || nowIso,
          })),
          { onConflict: "consumer_id,outlet_id,item_id" }
        );
      }
    }

    if (p.explorer_by_town) {
      const entries = Object.values(p.explorer_by_town).filter(
        (rec) => rec.visited_outlet_ids.length > 0 || rec.viewed_item_ids.length > 0
      );
      if (isUpsertMode && entries.length === 0) {
        await auth.userClient
          .from("consumer_town_explorer")
          .delete()
          .eq("consumer_id", userId);
      } else if (entries.length > 0) {
        const existingMap = initialCheck.snapshot?.personalization.explorer_by_town || {};
        await auth.userClient.from("consumer_town_explorer").upsert(
          entries.map((rec) => {
            const tid = safeTownId(rec.town_id);
            const prev = !isUpsertMode ? existingMap[tid] : undefined;
            return {
              consumer_id: userId,
              town_id: tid,
              visited_outlet_ids: Array.from(
                new Set([...(prev?.visited_outlet_ids || []), ...rec.visited_outlet_ids])
              ).slice(0, 200),
              viewed_item_ids: Array.from(
                new Set([...(prev?.viewed_item_ids || []), ...rec.viewed_item_ids])
              ).slice(0, 200),
              first_explored_at: rec.first_explored_at || prev?.first_explored_at || nowIso,
              last_explored_at: rec.last_explored_at || nowIso,
            };
          }),
          { onConflict: "consumer_id,town_id" }
        );
      }
    }
  }

  // 3. Sync single-outlet shopping cart
  if (body.cart !== undefined) {
    if (body.cart === null || body.cart.items.length === 0) {
      if (body.mode === "upsert") {
        await auth.userClient.from("consumer_carts").delete().eq("consumer_id", userId);
      }
    } else {
      const shouldWriteCart =
        body.mode === "upsert" || !initialCheck.snapshot?.cart;
      if (shouldWriteCart) {
        await auth.userClient.from("consumer_carts").upsert(
          {
            consumer_id: userId,
            merchant_id: body.cart.merchant_id,
            merchant_name: body.cart.merchant_name,
            outlet_id: body.cart.outlet_id,
            outlet_name: body.cart.outlet_name,
            town_id: safeTownId(body.cart.town_id),
            catalog_version: body.cart.catalog_version,
            fulfillment_modes: body.cart.fulfillment_modes,
            delivery_fee_type: body.cart.delivery_fee_type,
            delivery_note: body.cart.delivery_note,
            contact_channels: body.cart.contact_channels,
          },
          { onConflict: "consumer_id" }
        );
        await auth.userClient.from("consumer_cart_items").delete().eq("consumer_id", userId);
        await auth.userClient.from("consumer_cart_items").insert(
          body.cart.items.map((item) => ({
            consumer_id: userId,
            cart_line_id: item.cart_line_id,
            product_id: item.product_id,
            product_name: item.product_name,
            image_url: item.image_url,
            unit_price_sen: item.unit_price_sen,
            extra_choice_surcharge_sen: item.extra_choice_surcharge_sen,
            quantity: item.quantity,
            selected_options: item.selected_options,
            item_note: item.item_note ?? null,
          }))
        );
      }
    }
  }

  // 4. Recompute authoritative Explorer XP, level, and unlocked achievements
  const refreshed = await loadCloudSnapshot(auth.userClient, auth.user);
  if (!refreshed.snapshot) {
    return NextResponse.json(
      { error: refreshed.errorMessage || "Unable to refresh synced state" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const progression = computeExplorerProgression(refreshed.snapshot.personalization);
  if (
    body.mode === "upsert" &&
    body.operations.some((op) => op.op_type === "clear_personalization")
  ) {
    await auth.userClient
      .from("consumer_achievements")
      .delete()
      .eq("consumer_id", userId);
  }
  if (progression.unlockedMilestones.length > 0) {
    await auth.userClient.from("consumer_achievements").upsert(
      progression.unlockedMilestones.map((milestoneId) => ({
        consumer_id: userId,
        milestone_id: milestoneId,
        xp_awarded: MILESTONE_XP_AWARDS[milestoneId] ?? 0,
      })),
      { onConflict: "consumer_id,milestone_id", ignoreDuplicates: true }
    );
  }

  await auth.userClient
    .from("consumer_profiles")
    .update({
      explorer_xp: progression.xp,
      explorer_level: progression.level,
      last_synced_at: nowIso,
    })
    .eq("id", userId);

  return NextResponse.json(
    {
      ...refreshed.snapshot,
      profile: {
        ...refreshed.snapshot.profile,
        explorer_xp: progression.xp,
        explorer_level: progression.level,
        last_synced_at: nowIso,
      },
      synced_at: nowIso,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
