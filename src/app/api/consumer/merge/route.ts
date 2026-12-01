import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isMissingConsumerSchemaError } from "@/lib/consumer-server";
import { checkSlidingWindowRateLimit, extractClientIp } from "@/lib/rate-limit";
import {
  authenticateConsumerRequest,
  createSupabaseServiceClient,
  createSupabaseUserServerClient,
} from "@/lib/supabase/server";

const mergeSchema = z.object({
  source_access_token: z.string().min(20),
});

/**
 * Atomically merges an anonymous guest Supabase account into a verified permanent account.
 * Security:
 * - Target account MUST be authenticated with a verified non-anonymous Bearer JWT.
 * - Source account MUST prove ownership via its own valid anonymous Supabase JWT.
 * - Executes the service_role-only `hitown_merge_consumer_account` RPC only after verifying both JWTs.
 * - Never returns false 200 success on expired source tokens, conflict, or DB errors.
 * - Idempotent across retries (`already_merged` -> 200; `already_merged_elsewhere` -> 409).
 */
export async function POST(request: NextRequest) {
  const targetAuth = await authenticateConsumerRequest(request);
  if (!targetAuth) {
    return NextResponse.json(
      { error: "Authentication required", code: "AUTH_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (targetAuth.user.is_anonymous) {
    return NextResponse.json(
      {
        error: "Target account must be a permanent verified account",
        code: "TARGET_MUST_BE_PERMANENT",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = extractClientIp(request);
  const ipRate = checkSlidingWindowRateLimit({
    key: `consumer_merge_ip:${clientIp}`,
    limit: 20,
    windowMs: 10 * 60_000,
  });
  const rate = checkSlidingWindowRateLimit({
    key: `consumer_merge:${targetAuth.user.id}`,
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!ipRate.allowed || !rate.allowed) {
    const retryAfter = Math.max(ipRate.retryAfterSeconds, rate.retryAfterSeconds, 1);
    return NextResponse.json(
      { error: "Too many merge attempts", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload", code: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = mergeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "source_access_token is required", code: "SOURCE_TOKEN_REQUIRED" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sourceClient = createSupabaseUserServerClient(parsed.data.source_access_token);
  if (!sourceClient) {
    return NextResponse.json(
      { error: "Supabase client not configured", code: "SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: sourceData, error: sourceErr } = await sourceClient.auth.getUser(
    parsed.data.source_access_token
  );
  if (sourceErr || !sourceData?.user?.id) {
    return NextResponse.json(
      {
        error: "Anonymous guest session has expired or is invalid",
        code: "SOURCE_SESSION_EXPIRED",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!sourceData.user.is_anonymous) {
    return NextResponse.json(
      {
        error: "Only anonymous guest sessions can be merged into a permanent account",
        code: "SOURCE_NOT_ANONYMOUS",
      },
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
      { error: "Server merge service unavailable", code: "SERVICE_UNAVAILABLE" },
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
    if (isMissingConsumerSchemaError(rpcError)) {
      return NextResponse.json(
        { error: "Consumer merge migration is not yet applied", code: "SCHEMA_NOT_READY" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Unable to merge guest account", code: "MERGE_FAILED" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const outcome =
    rpcResult && typeof rpcResult === "object" && "outcome" in rpcResult
      ? String((rpcResult as { outcome?: unknown }).outcome || "merged")
      : "merged";

  if (outcome === "already_merged_elsewhere") {
    return NextResponse.json(
      {
        error: "This guest session was already merged into another account",
        code: "SOURCE_ALREADY_MERGED_ELSEWHERE",
      },
      { status: 409, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Cleanly remove the now-merged anonymous Auth user so old JWT cannot be reused
  const { error: deleteErr } = await serviceClient.auth.admin.deleteUser(sourceData.user.id);
  const authCleanupPending = Boolean(
    deleteErr && !deleteErr.message?.toLowerCase().includes("not found")
  );

  return NextResponse.json(
    {
      outcome,
      details: rpcResult,
      ...(authCleanupPending ? { auth_cleanup_pending: true } : {}),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
