import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isMissingConsumerSchemaError } from "@/lib/consumer-server";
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
 * - Atomically runs `hitown_delete_consumer_account` via `service_role`, detaching
 *   merchant `inquiries` (`consumer_id = NULL`) and cascading all consumer rows.
 * - Removes the Supabase Auth user record via `service_role.auth.admin.deleteUser`.
 * - Explicitly checks every DB/Auth error and returns retryable 503 on partial failure
 *   so the user can safely retry without orphaned records.
 */
export async function DELETE(request: NextRequest) {
  const auth = await authenticateConsumerRequest(request);
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required", code: "AUTH_REQUIRED" },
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
      { error: "Too many account deletion requests", code: "RATE_LIMITED" },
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
      { error: "Explicit confirmation required", code: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = deleteBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Explicit confirm_delete: true is required", code: "CONFIRMATION_REQUIRED" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return NextResponse.json(
      {
        error: "Account deletion service is temporarily unavailable",
        code: "SERVICE_UNAVAILABLE",
        retryable: true,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Step 1: Atomically detach inquiries & delete all consumer rows in PostgreSQL
  const { data: rpcResult, error: rpcError } = await serviceClient.rpc(
    "hitown_delete_consumer_account",
    {
      p_consumer_id: auth.user.id,
    }
  );

  if (rpcError) {
    if (isMissingConsumerSchemaError(rpcError)) {
      // Migration 202612030001 not yet applied — fall back safely to explicit RLS delete
      // and check error explicitly before proceeding to Auth user deletion.
      const { error: fallbackDelErr } = await auth.userClient
        .from("consumer_profiles")
        .delete()
        .eq("id", auth.user.id);
      if (fallbackDelErr && !isMissingConsumerSchemaError(fallbackDelErr)) {
        return NextResponse.json(
          {
            error: "Unable to delete consumer profile data",
            code: "DATA_DELETE_FAILED",
            retryable: true,
          },
          { status: 503, headers: { "Cache-Control": "no-store" } }
        );
      }
    } else {
      return NextResponse.json(
        {
          error: "Unable to delete consumer data right now",
          code: "DATA_DELETE_FAILED",
          retryable: true,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  // Step 2: Remove Supabase Auth user via service role (treat already-deleted as idempotent)
  const { error: deleteUserErr } = await serviceClient.auth.admin.deleteUser(auth.user.id);
  if (deleteUserErr && !deleteUserErr.message?.toLowerCase().includes("not found")) {
    return NextResponse.json(
      {
        error: "Your saved profile data was removed, but account sign-in deletion needs a retry.",
        code: "AUTH_DELETE_RETRY_REQUIRED",
        retryable: true,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { deleted: true, details: rpcResult ?? null },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
