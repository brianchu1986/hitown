import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";
import {
  computeSyncOperationPayloadHash,
  isMissingConsumerSchemaError,
  resolveAuthoritativeTown,
  verifyMarketplaceExplorationEvents,
  type SyncOpInput,
} from "@/lib/consumer-server";
import {
  createDefaultConsumerProfile,
  sanitizeNotificationPreferences,
  type ConsumerCloudSnapshot,
  type ConsumerEngagementProgress,
  type ConsumerProfileState,
  type ConsumerSyncBatchResponse,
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
import { checkSlidingWindowRateLimit, extractClientIp } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";
import type { Locale, RequestCart, RequestCartItem } from "@/types/hitown";

const VALID_MILESTONES = new Set<DiscoveryMilestoneId>([
  "first_spot",
  "curious_taster",
  "local_regular",
  "neighborhood_pro",
  "town_hopper",
  "favourite_curator",
]);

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
  fulfillment_modes: z
    .array(z.enum(["self_pickup", "merchant_delivery"]))
    .default(["self_pickup"]),
  delivery_fee_type: z
    .enum(["merchant_quote", "not_applicable"])
    .default("merchant_quote"),
  delivery_note: z
    .record(z.string(), z.string())
    .default({ en: "", bm: "", zh: "" }),
  contact_channels: z.record(z.string(), z.unknown()).default({}),
  items: z.array(cartItemSchema).min(1).max(40),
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
  operations: z.array(syncOperationSchema).max(120).default([]),
});

async function loadCloudSnapshot(
  userClient: SupabaseClient,
  serviceClient: SupabaseClient | null,
  user: User
): Promise<{
  snapshot: ConsumerCloudSnapshot | null;
  schemaReady: boolean;
  mergedAccount?: boolean;
  errorMessage?: string;
}> {
  const userId = user.id;
  const isAnonymous = Boolean(user.is_anonymous);
  const userEmail = user.email ? user.email.toLowerCase() : null;
  const nowIso = new Date().toISOString();

  const { data: existingProfile, error: profSelectErr } = await userClient
    .from("consumer_profiles")
    .select(
      "id, display_name, email, preferred_town_id, preferred_locale, recent_town_ids, notification_preferences, is_anonymous, explorer_xp, explorer_level, cart_revision, last_synced_at"
    )
    .eq("id", userId)
    .maybeSingle();

  if (profSelectErr) {
    if (isMissingConsumerSchemaError(profSelectErr)) {
      return { snapshot: null, schemaReady: false };
    }
    return { snapshot: null, schemaReady: true, errorMessage: profSelectErr.message };
  }

  let profileRow = existingProfile;
  if (!profileRow) {
    if (!serviceClient) {
      return {
        snapshot: null,
        schemaReady: true,
        errorMessage: "Consumer sync service temporarily unavailable",
      };
    }
    const defaultMetaName =
      typeof user.user_metadata?.display_name === "string" &&
      user.user_metadata.display_name.trim()
        ? user.user_metadata.display_name.trim().slice(0, 80)
        : null;

    // Bootstrap profile strictly via service_role-only RPC (direct authenticated INSERT is revoked in HT-M10C)
    const { data: ensured, error: ensureErr } = await serviceClient.rpc(
      "hitown_ensure_consumer_profile",
      {
        p_consumer_id: userId,
        p_is_anonymous: isAnonymous,
        p_email: userEmail,
        p_display_name: defaultMetaName,
      }
    );

    if (ensureErr) {
      if (isMissingConsumerSchemaError(ensureErr)) {
        return { snapshot: null, schemaReady: false };
      }
      if ((ensureErr.message || "").includes("consumer_account_merged")) {
        return { snapshot: null, schemaReady: true, mergedAccount: true };
      }
      return { snapshot: null, schemaReady: true, errorMessage: ensureErr.message };
    }
    if (!ensured || typeof ensured !== "object") {
      return {
        snapshot: null,
        schemaReady: true,
        errorMessage: "Unable to initialize consumer profile",
      };
    }
    profileRow = ensured as NonNullable<typeof existingProfile>;
  }
  if (!profileRow) {
    return {
      snapshot: null,
      schemaReady: true,
      errorMessage: "Unable to load consumer profile",
    };
  }

  const [
    favMerchantsRes,
    favProductsRes,
    recentOutletsRes,
    recentProductsRes,
    townExplorerRes,
    achievementsRes,
    engagementRes,
    cartRes,
    cartItemsRes,
  ] = await Promise.all([
    userClient
      .from("consumer_favourite_merchants")
      .select("merchant_id, outlet_id, town_id, label_hint, saved_at")
      .eq("consumer_id", userId)
      .is("deleted_at", null)
      .order("saved_at", { ascending: false })
      .limit(MAX_FAVOURITE_MERCHANTS),
    userClient
      .from("consumer_favourite_products")
      .select("item_id, merchant_id, outlet_id, town_id, label_hint, saved_at")
      .eq("consumer_id", userId)
      .is("deleted_at", null)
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
      .from("consumer_engagement_progress")
      .select("track_type, track_key, town_id, progress_value, target_value, completed_at, metadata")
      .eq("consumer_id", userId),
    userClient
      .from("consumer_carts")
      .select(
        "merchant_id, merchant_name, outlet_id, outlet_name, town_id, catalog_version, fulfillment_modes, delivery_fee_type, delivery_note, contact_channels, revision"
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
    engagementRes.error,
    cartRes.error,
    cartItemsRes.error,
  ].filter(Boolean);

  if (errors.some((e) => isMissingConsumerSchemaError(e))) {
    return { snapshot: null, schemaReady: false };
  }

  if (errors.length > 0) {
    return {
      snapshot: null,
      schemaReady: true,
      errorMessage: errors[0]?.message || "Unable to load consumer cloud state",
    };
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

  // Strictly read server-authoritative achievements from DB (never recompute from untrusted client arrays)
  personalization.unlocked_milestones = (achievementsRes.data || [])
    .map((r) => String(r.milestone_id))
    .filter((id): id is DiscoveryMilestoneId => VALID_MILESTONES.has(id as DiscoveryMilestoneId));

  const engagementProgress: ConsumerEngagementProgress[] = (engagementRes.data || []).map((r) => ({
    track_type: String(r.track_type) as ConsumerEngagementProgress["track_type"],
    track_key: String(r.track_key),
    town_id: r.town_id ? normalizeTownId(String(r.town_id)) : null,
    progress_value: Number(r.progress_value || 0),
    target_value: Number(r.target_value || 1),
    completed_at: r.completed_at ? String(r.completed_at) : null,
    metadata: (r.metadata && typeof r.metadata === "object"
      ? r.metadata
      : {}) as Record<string, unknown>,
  }));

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
  const preferredTown = normalizeTownId(String(profileRow.preferred_town_id || "batu_pahat"));

  const profile: ConsumerProfileState = {
    ...createDefaultConsumerProfile(preferredTown, preferredLocale),
    display_name: profileRow.display_name ? String(profileRow.display_name) : null,
    email: userEmail || (profileRow.email ? String(profileRow.email) : null),
    preferred_town_id: preferredTown,
    preferred_locale: preferredLocale,
    recent_town_ids: Array.isArray(profileRow.recent_town_ids)
      ? profileRow.recent_town_ids
          .map((id: unknown) => normalizeTownId(String(id || "")))
          .filter(Boolean)
          .slice(0, 5)
      : [preferredTown],
    notification_preferences: sanitizeNotificationPreferences(profileRow.notification_preferences),
    is_anonymous: isAnonymous,
    explorer_xp: Math.max(0, Number(profileRow.explorer_xp || 0)),
    explorer_level: Math.max(1, Number(profileRow.explorer_level || 1)),
    cart_revision: Math.max(0, Number(profileRow.cart_revision || 0)),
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
      engagement_progress: engagementProgress,
      synced_at: nowIso,
    },
  };
}

export async function GET(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required", code: "AUTH_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = extractClientIp(request);
  const ipRate = checkSlidingWindowRateLimit({
    key: `consumer_sync_get_ip:${clientIp}`,
    limit: 120,
    windowMs: 60_000,
  });
  const rate = checkSlidingWindowRateLimit({
    key: `consumer_sync_get:${auth.user.id}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!ipRate.allowed || !rate.allowed) {
    const retryAfter = Math.max(ipRate.retryAfterSeconds, rate.retryAfterSeconds, 1);
    return NextResponse.json(
      { error: "Too many sync requests", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  // Block stale merged anonymous sessions early on GET as well
  const serviceClient = createSupabaseServiceClient();
  if (serviceClient && auth.user.is_anonymous) {
    const { data: mergedRow, error: mergedErr } = await serviceClient
      .from("consumer_merged_accounts")
      .select("source_consumer_id")
      .eq("source_consumer_id", auth.user.id)
      .maybeSingle();
    if (mergedErr && isMissingConsumerSchemaError(mergedErr)) {
      return NextResponse.json(
        { schema_ready: false, message: "Consumer sync migration not yet applied." },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (mergedRow) {
      return NextResponse.json(
        {
          error: "This anonymous session was already merged into a permanent account",
          code: "CONSUMER_ACCOUNT_MERGED",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const loaded = await loadCloudSnapshot(auth.userClient, serviceClient, auth.user);
  if (!loaded.schemaReady) {
    return NextResponse.json(
      { schema_ready: false, message: "Consumer sync migration not yet applied." },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (loaded.mergedAccount) {
    return NextResponse.json(
      {
        error: "This anonymous session was already merged into a permanent account",
        code: "CONSUMER_ACCOUNT_MERGED",
      },
      { status: 409, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!loaded.snapshot) {
    return NextResponse.json(
      { error: loaded.errorMessage || "Unable to load consumer state", code: "SYNC_LOAD_FAILED" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(loaded.snapshot, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Atomic, idempotent, operation-based consumer sync endpoint.
 * - Rejects destructive whole-table overwrites: every mutation MUST be an explicit operation.
 * - Dynamically validates every referenced `town_id` against authoritative marketplace config
 *   and `public.towns` (rejecting unknown towns with 422 instead of silently remapping).
 * - Verifies exploration & favourite events against real marketplace catalog entities before
 *   passing `p_verified_events` into the service_role-only `hitown_apply_consumer_sync_batch` RPC.
 * - Fails closed on every DB/RPC error without acknowledging operations so client retains queue.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required", code: "AUTH_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = extractClientIp(request);
  const ipRate = checkSlidingWindowRateLimit({
    key: `consumer_sync_post_ip:${clientIp}`,
    limit: 90,
    windowMs: 60_000,
  });
  const rate = checkSlidingWindowRateLimit({
    key: `consumer_sync_post:${auth.user.id}`,
    limit: 45,
    windowMs: 60_000,
  });
  if (!ipRate.allowed || !rate.allowed) {
    const retryAfter = Math.max(ipRate.retryAfterSeconds, rate.retryAfterSeconds, 1);
    return NextResponse.json(
      { error: "Too many sync updates", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload", code: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = syncPostBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid operation-based sync payload", code: "INVALID_SYNC_PAYLOAD" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return NextResponse.json(
      { error: "Consumer sync service temporarily unavailable", code: "SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const nowIso = new Date().toISOString();
  const townCache = new Map<string, { valid: boolean; townId: string | null; error?: string }>();

  const validateTown = async (rawTown: unknown) => {
    const key = typeof rawTown === "string" ? normalizeTownId(rawTown) : "";
    if (key && townCache.has(key)) {
      return townCache.get(key)!;
    }
    const res = await resolveAuthoritativeTown(rawTown, { serviceClient });
    if (key) {
      townCache.set(key, res);
    }
    return res;
  };

  // Validate and normalize every operation before entering the PostgreSQL transaction
  const normalizedOps: Array<{
    operation_id: string;
    op_type: string;
    client_timestamp: string;
    payload: Record<string, unknown>;
    payload_hash: string;
  }> = [];

  for (const op of parsed.data.operations) {
    const rawPayload = (op.payload || {}) as Record<string, unknown>;
    const cleanTs =
      op.client_timestamp && Number.isFinite(Date.parse(op.client_timestamp))
        ? op.client_timestamp
        : nowIso;
    let normalizedPayload: Record<string, unknown> = {};

    if (op.op_type === "profile_update") {
      if (rawPayload.display_name !== undefined) {
        normalizedPayload.display_name =
          typeof rawPayload.display_name === "string" && rawPayload.display_name.trim()
            ? rawPayload.display_name.trim().slice(0, 80)
            : null;
      }
      if (rawPayload.preferred_town_id !== undefined) {
        const tv = await validateTown(rawPayload.preferred_town_id);
        if (!tv.valid || !tv.townId) {
          return NextResponse.json(
            { error: tv.error || "Invalid preferred_town_id", code: "INVALID_TOWN" },
            { status: 422, headers: { "Cache-Control": "no-store" } }
          );
        }
        normalizedPayload.preferred_town_id = tv.townId;
      }
      if (rawPayload.preferred_locale !== undefined) {
        const loc = rawPayload.preferred_locale;
        if (loc !== "en" && loc !== "bm" && loc !== "zh") {
          return NextResponse.json(
            { error: "Invalid preferred_locale", code: "INVALID_OPERATION" },
            { status: 400, headers: { "Cache-Control": "no-store" } }
          );
        }
        normalizedPayload.preferred_locale = loc;
      }
      if (Array.isArray(rawPayload.recent_town_ids)) {
        const validRecents: string[] = [];
        for (const rawTid of rawPayload.recent_town_ids.slice(0, 5)) {
          const tv = await validateTown(rawTid);
          if (!tv.valid || !tv.townId) {
            return NextResponse.json(
              { error: tv.error || "Invalid recent_town_ids entry", code: "INVALID_TOWN" },
              { status: 422, headers: { "Cache-Control": "no-store" } }
            );
          }
          if (!validRecents.includes(tv.townId)) {
            validRecents.push(tv.townId);
          }
        }
        normalizedPayload.recent_town_ids = validRecents;
      }
    } else if (op.op_type === "notification_prefs_update") {
      const sanitized = sanitizeNotificationPreferences(rawPayload);
      normalizedPayload = { ...sanitized };
    } else if (op.op_type === "fav_merchant_add" || op.op_type === "fav_merchant_remove") {
      const merchantId = typeof rawPayload.merchant_id === "string" ? rawPayload.merchant_id.trim() : "";
      const outletId = typeof rawPayload.outlet_id === "string" ? rawPayload.outlet_id.trim() : "";
      if (!merchantId || !outletId || merchantId.length > 100 || outletId.length > 100) {
        return NextResponse.json(
          { error: `${op.op_type} requires valid merchant_id and outlet_id`, code: "INVALID_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const tv = await validateTown(rawPayload.town_id);
      if (!tv.valid || !tv.townId) {
        return NextResponse.json(
          { error: tv.error || "Invalid town_id", code: "INVALID_TOWN" },
          { status: 422, headers: { "Cache-Control": "no-store" } }
        );
      }
      normalizedPayload = {
        merchant_id: merchantId,
        outlet_id: outletId,
        town_id: tv.townId,
        ...(rawPayload.from_guest_import === true ? { from_guest_import: true } : {}),
        ...(typeof rawPayload.label_hint === "string" && rawPayload.label_hint.trim()
          ? { label_hint: rawPayload.label_hint.trim().slice(0, 180) }
          : {}),
      };
    } else if (op.op_type === "fav_product_add" || op.op_type === "fav_product_remove") {
      const itemId = typeof rawPayload.item_id === "string" ? rawPayload.item_id.trim() : "";
      const outletId = typeof rawPayload.outlet_id === "string" ? rawPayload.outlet_id.trim() : "";
      const merchantId =
        typeof rawPayload.merchant_id === "string" && rawPayload.merchant_id.trim()
          ? rawPayload.merchant_id.trim()
          : outletId;
      if (!itemId || !outletId || itemId.length > 100 || outletId.length > 100 || merchantId.length > 100) {
        return NextResponse.json(
          { error: `${op.op_type} requires valid item_id and outlet_id`, code: "INVALID_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const tv = await validateTown(rawPayload.town_id);
      if (!tv.valid || !tv.townId) {
        return NextResponse.json(
          { error: tv.error || "Invalid town_id", code: "INVALID_TOWN" },
          { status: 422, headers: { "Cache-Control": "no-store" } }
        );
      }
      normalizedPayload = {
        item_id: itemId,
        merchant_id: merchantId,
        outlet_id: outletId,
        town_id: tv.townId,
        ...(rawPayload.from_guest_import === true ? { from_guest_import: true } : {}),
        ...(typeof rawPayload.label_hint === "string" && rawPayload.label_hint.trim()
          ? { label_hint: rawPayload.label_hint.trim().slice(0, 180) }
          : {}),
      };
    } else if (op.op_type === "recent_outlet_add") {
      const outletId = typeof rawPayload.outlet_id === "string" ? rawPayload.outlet_id.trim() : "";
      const merchantId =
        typeof rawPayload.merchant_id === "string" && rawPayload.merchant_id.trim()
          ? rawPayload.merchant_id.trim()
          : outletId;
      if (!outletId || outletId.length > 100 || merchantId.length > 100) {
        return NextResponse.json(
          { error: "recent_outlet_add requires valid outlet_id", code: "INVALID_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const tv = await validateTown(rawPayload.town_id);
      if (!tv.valid || !tv.townId) {
        return NextResponse.json(
          { error: tv.error || "Invalid town_id", code: "INVALID_TOWN" },
          { status: 422, headers: { "Cache-Control": "no-store" } }
        );
      }
      normalizedPayload = {
        merchant_id: merchantId,
        outlet_id: outletId,
        town_id: tv.townId,
        ...(typeof rawPayload.category_id === "string" && rawPayload.category_id.trim()
          ? { category_id: rawPayload.category_id.trim().slice(0, 80) }
          : {}),
      };
    } else if (op.op_type === "recent_product_add") {
      const itemId = typeof rawPayload.item_id === "string" ? rawPayload.item_id.trim() : "";
      const outletId = typeof rawPayload.outlet_id === "string" ? rawPayload.outlet_id.trim() : "";
      const merchantId =
        typeof rawPayload.merchant_id === "string" && rawPayload.merchant_id.trim()
          ? rawPayload.merchant_id.trim()
          : outletId;
      if (!itemId || !outletId || itemId.length > 100 || outletId.length > 100 || merchantId.length > 100) {
        return NextResponse.json(
          { error: "recent_product_add requires valid item_id and outlet_id", code: "INVALID_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const tv = await validateTown(rawPayload.town_id);
      if (!tv.valid || !tv.townId) {
        return NextResponse.json(
          { error: tv.error || "Invalid town_id", code: "INVALID_TOWN" },
          { status: 422, headers: { "Cache-Control": "no-store" } }
        );
      }
      normalizedPayload = {
        item_id: itemId,
        merchant_id: merchantId,
        outlet_id: outletId,
        town_id: tv.townId,
        ...(typeof rawPayload.category_id === "string" && rawPayload.category_id.trim()
          ? { category_id: rawPayload.category_id.trim().slice(0, 80) }
          : {}),
      };
    } else if (op.op_type === "clear_history" || op.op_type === "clear_personalization") {
      normalizedPayload = {};
    } else if (op.op_type === "cart_upsert") {
      const cartCheck = cartSchema.safeParse(rawPayload.cart);
      if (!cartCheck.success) {
        return NextResponse.json(
          { error: "cart_upsert requires a valid cart payload", code: "INVALID_OPERATION" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const tv = await validateTown(cartCheck.data.town_id);
      if (!tv.valid || !tv.townId) {
        return NextResponse.json(
          { error: tv.error || "Invalid cart town_id", code: "INVALID_TOWN" },
          { status: 422, headers: { "Cache-Control": "no-store" } }
        );
      }
      const expectedRev =
        typeof rawPayload.expected_revision === "number" &&
        Number.isInteger(rawPayload.expected_revision) &&
        rawPayload.expected_revision >= 0
          ? rawPayload.expected_revision
          : undefined;
      normalizedPayload = {
        cart: { ...cartCheck.data, town_id: tv.townId },
        ...(expectedRev !== undefined ? { expected_revision: expectedRev } : {}),
      };
    } else if (op.op_type === "cart_clear") {
      const expectedRev =
        typeof rawPayload.expected_revision === "number" &&
        Number.isInteger(rawPayload.expected_revision) &&
        rawPayload.expected_revision >= 0
          ? rawPayload.expected_revision
          : undefined;
      normalizedPayload = {
        ...(expectedRev !== undefined ? { expected_revision: expectedRev } : {}),
      };
    }

    normalizedOps.push({
      operation_id: op.operation_id,
      op_type: op.op_type,
      client_timestamp: cleanTs,
      payload: normalizedPayload,
      payload_hash: computeSyncOperationPayloadHash(op.op_type, normalizedPayload),
    });
  }

  // Server-authoritative entity verification: ONLY real marketplace entities earn progression
  const verifiedEvents = await verifyMarketplaceExplorationEvents(
    normalizedOps as SyncOpInput[]
  );

  const userEmail = auth.user.email ? auth.user.email.toLowerCase() : null;
  const isAnonymous = Boolean(auth.user.is_anonymous);

  // Execute atomic PostgreSQL transaction via service_role-only RPC
  const { data: rpcData, error: rpcError } = await serviceClient.rpc(
    "hitown_apply_consumer_sync_batch",
    {
      p_consumer_id: auth.user.id,
      p_is_anonymous: isAnonymous,
      p_email: userEmail,
      p_operations: normalizedOps,
      p_verified_events: verifiedEvents,
    }
  );

  if (rpcError) {
    if (isMissingConsumerSchemaError(rpcError)) {
      return NextResponse.json(
        { schema_ready: false, message: "Consumer sync hardening migration not yet applied." },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const msg = rpcError.message || "";
    if (msg.includes("operation_id_conflict")) {
      return NextResponse.json(
        {
          error: "Sync operation ID was reused with conflicting payload",
          code: "OPERATION_ID_CONFLICT",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (msg.includes("cart_revision_conflict:")) {
      const parts = msg.split("cart_revision_conflict:")[1]?.split(":") || [];
      const currentRev = Number.parseInt(parts[1] || "0", 10);
      return NextResponse.json(
        {
          error: "Cart was updated from another device; refresh required",
          code: "CART_REVISION_CONFLICT",
          current_cart_revision: Number.isFinite(currentRev) ? currentRev : 0,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (msg.includes("consumer_account_merged")) {
      return NextResponse.json(
        {
          error: "This anonymous session was already merged into a permanent account",
          code: "CONSUMER_ACCOUNT_MERGED",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Fail closed: do NOT acknowledge sync on any database failure
    return NextResponse.json(
      { error: "Unable to persist consumer sync batch", code: "SYNC_PERSIST_FAILED" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const refreshed = await loadCloudSnapshot(auth.userClient, serviceClient, auth.user);
  if (!refreshed.schemaReady) {
    return NextResponse.json(
      { schema_ready: false, message: "Consumer sync migration not yet applied." },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!refreshed.snapshot) {
    return NextResponse.json(
      { error: refreshed.errorMessage || "Unable to refresh synced state", code: "SYNC_LOAD_FAILED" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rpcObj = (rpcData && typeof rpcData === "object" ? rpcData : {}) as Record<string, unknown>;
  const response: ConsumerSyncBatchResponse = {
    ...refreshed.snapshot,
    applied_op_ids: Array.isArray(rpcObj.applied_op_ids)
      ? rpcObj.applied_op_ids.map(String)
      : [],
    duplicate_op_ids: Array.isArray(rpcObj.duplicate_op_ids)
      ? rpcObj.duplicate_op_ids.map(String)
      : [],
    stale_op_ids: Array.isArray(rpcObj.stale_op_ids) ? rpcObj.stale_op_ids.map(String) : [],
  };

  return NextResponse.json(response, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
