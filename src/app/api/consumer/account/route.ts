import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkSlidingWindowRateLimit } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";

const deleteBodySchema = z.object({
  confirm_delete: z.literal(true),
});

/**
 * Authenticated consumer self-service account & cloud data deletion.
 * - Requires verified Bearer JWT and explicit `{ confirm_delete: true }`.
 * - Deletes the user's `consumer_profiles` row (cascading all consumer favourites,
 *   recents, cart, town passport, achievements, and sync operations).
 * - Preserves merchant-side `inquiries` records with `consumer_id = NULL` (`ON DELETE SET NULL`)
 *   so active merchant fulfillment & guest tracking tokens remain intact.
 * - Removes the Supabase Auth user record via `service_role`.
 */
export async function DELETE(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rate = checkSlidingWindowRateLimit({
    key: `consumer_delete:${auth.user.id}`,
    limit: 5,
    windowMs: 10 * 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many account deletion requests" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Explicit confirmation required" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = deleteBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Explicit confirm_delete: true is required" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Delete consumer profile via user-scoped RLS client first (cascades child consumer tables)
  await auth.userClient.from("consumer_profiles").delete().eq("id", auth.user.id);

  // Remove Supabase Auth user via server-side service role
  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return NextResponse.json(
      { error: "Account deletion service is temporarily unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { error: deleteUserErr } = await serviceClient.auth.admin.deleteUser(auth.user.id);
  if (deleteUserErr) {
    return NextResponse.json(
      { error: "Unable to delete account right now" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { deleted: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
