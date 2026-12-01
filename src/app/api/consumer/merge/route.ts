import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkSlidingWindowRateLimit } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
  createSupabaseUserServerClient,
} from "@/lib/supabase/server";

const mergeSchema = z.object({
  source_access_token: z.string().min(20).optional(),
});

/**
 * Atomically merges an anonymous guest Supabase account into a verified permanent account.
 * Security:
 * - Target account MUST be authenticated with a verified non-anonymous Bearer JWT.
 * - Source account MUST prove ownership via its own valid anonymous Supabase JWT (`source_access_token`).
 * - Executes the service_role-only `hitown_merge_consumer_account` RPC only after verifying both JWTs.
 */
export async function POST(request: NextRequest) {
  const targetAuth = await authenticateConsumerRequest(request);
  if (!targetAuth) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (targetAuth.user.is_anonymous) {
    return NextResponse.json(
      { error: "Target account must be a permanent verified account" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rate = checkSlidingWindowRateLimit({
    key: `consumer_merge:${targetAuth.user.id}`,
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many merge attempts" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = mergeSchema.safeParse(body);
  if (!parsed.success || !parsed.data.source_access_token) {
    return NextResponse.json(
      { outcome: "noop_no_source" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sourceClient = createSupabaseUserServerClient(parsed.data.source_access_token);
  if (!sourceClient) {
    return NextResponse.json(
      { error: "Supabase client not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: sourceData, error: sourceErr } = await sourceClient.auth.getUser(
    parsed.data.source_access_token
  );
  if (sourceErr || !sourceData?.user?.id) {
    return NextResponse.json(
      { outcome: "source_session_expired" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!sourceData.user.is_anonymous) {
    return NextResponse.json(
      { error: "Only anonymous guest sessions can be merged into a permanent account" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (sourceData.user.id === targetAuth.user.id) {
    return NextResponse.json(
      { outcome: "noop_same_account" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return NextResponse.json(
      { error: "Server merge service unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: rpcResult, error: rpcError } = await serviceClient.rpc(
    "hitown_merge_consumer_account",
    {
      p_source_consumer_id: sourceData.user.id,
      p_target_consumer_id: targetAuth.user.id,
    }
  );

  if (rpcError) {
    // Gracefully surface if migration has not yet been applied
    if (rpcError.code === "PGRST202" || rpcError.message?.includes("does not exist")) {
      return NextResponse.json(
        { outcome: "schema_not_ready" },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to merge guest account" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Cleanly remove the now-merged anonymous auth user so no orphan auth record remains
  await serviceClient.auth.admin.deleteUser(sourceData.user.id).catch(() => {
    // Non-fatal: consumer_profiles & child data were already merged & removed
  });

  return NextResponse.json(
    { outcome: "merged", details: rpcResult },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
