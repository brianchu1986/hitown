import {
  DurablePersistenceError,
  finalizeInquiryDelivery,
  generateGuestAccessToken,
  reserveInquiryBeforeSubmission,
  toPublicInquiryStatus,
} from "@/lib/inquiry-store";
import {
  fetchGatewayInquiryStatus,
  INQUIRY_RETRY_WINDOW_MS,
  isLiveMode,
  niagaSubmitInquiry,
  type NiagaInquiryStatus,
  type NiagaInquirySubmission,
  type NiagaSubmitInquiryResult,
} from "@/lib/niaga-client";
import type {
  ContactChannels,
  DeliveryState,
  InquiryRecord,
  Merchant,
  NiagaErrorCode,
  Outlet,
  PublicInquiryStatus,
  V11ErrorDetail,
} from "@/types/hitown";

export interface InquirySubmissionUpstreamDeps {
  submitInquiry?: (
    submission: NiagaInquirySubmission,
    idempotencyKey: string,
    rawBodyBytes: Uint8Array
  ) => Promise<NiagaSubmitInquiryResult>;
  checkStatus?: (
    hitownInquiryId: string
  ) => Promise<
    | { kind: "found"; status: NiagaInquiryStatus }
    | { kind: "not_found" }
    | { kind: "error"; status?: number; code?: NiagaErrorCode }
  >;
  nowMs?: () => number;
}

export type ExecuteInquirySubmissionResult =
  | {
      ok: true;
      httpStatus: 200 | 201 | 202;
      inquiry: PublicInquiryStatus;
      guest_access_token: string | null;
      idempotent_replay?: boolean;
    }
  | {
      ok: false;
      httpStatus: number;
      code: NiagaErrorCode;
      message: string;
      retryable: boolean;
      deliveryState?: DeliveryState;
      retryAfterSeconds?: number;
      details?: V11ErrorDetail[];
    };

function mergeContactChannels(
  base: ContactChannels,
  remote?: { whatsapp: string | null; phone: string | null }
): ContactChannels {
  if (!remote) return base;
  return {
    whatsapp_e164: remote.whatsapp ? `+${remote.whatsapp}` : base.whatsapp_e164,
    phone_e164: remote.phone || base.phone_e164,
    preferred: base.preferred,
  };
}

/**
 * Durable Inquiry Submission & Recovery Coordinator:
 * 1. Atomically reserves the inquiry + immutable submission snapshot in Supabase BEFORE
 *    calling Niaga AI (in live mode, DB outage fails fast with 503 and 0 upstream calls).
 * 2. Detects concurrent duplicates and exact idempotent replays (`200`) vs conflicts (`409`).
 * 3. On exact replay of a `pending_delivery` or `delivery_uncertain` row, reconciles against
 *    signed Niaga AI status FIRST before deciding whether to safely resubmit exact stored bytes
 *    within the 5-minute `issued_at` retry window.
 * 4. Atomically finalizes delivery outcome in Supabase; NEVER returns `200`/`201`/`202` if
 *    durable persistence fails after upstream acceptance.
 */
export async function executeInquirySubmission(params: {
  initialRecord: InquiryRecord;
  submission: NiagaInquirySubmission;
  submissionBodyRaw?: string;
  requestBodyHash: string;
  merchant: Merchant;
  outlet: Outlet;
  deps?: InquirySubmissionUpstreamDeps;
}): Promise<ExecuteInquirySubmissionResult> {
  const submitFn = params.deps?.submitInquiry ?? niagaSubmitInquiry;
  const checkStatusFn =
    params.deps?.checkStatus ??
    (async (hitownInquiryId: string) => {
      if (!isLiveMode()) return { kind: "not_found" as const };
      return fetchGatewayInquiryStatus(hitownInquiryId);
    });
  const nowFn = params.deps?.nowMs ?? (() => Date.now());

  const freshGuestToken = generateGuestAccessToken();
  const submissionObject = params.submission as unknown as Record<string, unknown>;
  // Serialize exact upstream bytes ONCE before atomic reservation and first submission
  const submissionBodyRaw = params.submissionBodyRaw ?? JSON.stringify(params.submission);

  // Step 1: Durably reserve inquiry + exact serialized bytes BEFORE any upstream Niaga AI call
  let reserved;
  try {
    reserved = await reserveInquiryBeforeSubmission({
      record: {
        ...params.initialRecord,
        delivery_state: "pending_delivery",
        submission_body_raw: submissionBodyRaw,
      },
      guestAccessToken: freshGuestToken,
      requestBodyHash: params.requestBodyHash,
      submissionBodyRaw,
      submissionPayload: submissionObject,
      merchant: params.merchant,
      outlet: params.outlet,
    });
  } catch (err) {
    if (err instanceof DurablePersistenceError) {
      return {
        ok: false,
        httpStatus: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "Unable to save your request right now. Please try again shortly.",
        retryable: true,
        deliveryState: "delivery_failed",
      };
    }
    throw err;
  }

  if (reserved.outcome === "idempotency_conflict") {
    return {
      ok: false,
      httpStatus: 409,
      code: "IDEMPOTENCY_CONFLICT",
      message: "Idempotency-Key or inquiry reference already used with a different request payload.",
      retryable: false,
      deliveryState: "delivery_failed",
    };
  }

  // Step 2: Handle exact idempotent replay (including cold-start recovery)
  if (reserved.outcome === "idempotent_replay") {
    const existing = reserved.inquiry;

    // Already delivered -> return 200 idempotent replay immediately without touching Niaga AI
    if (existing.delivery_state === "delivered") {
      return {
        ok: true,
        httpStatus: 200,
        inquiry: toPublicInquiryStatus(existing),
        guest_access_token: reserved.guest_access_token,
        idempotent_replay: true,
      };
    }

    // Previously permanently failed -> return stored error without duplicate upstream POST
    if (existing.delivery_state === "delivery_failed") {
      return {
        ok: false,
        httpStatus: existing.last_error_code === "INQUIRY_STALE" ? 422 : 409,
        code: existing.last_error_code || "IDEMPOTENCY_CONFLICT",
        message: "This inquiry previously failed permanently. Please start a fresh request.",
        retryable: false,
        deliveryState: "delivery_failed",
      };
    }

    // `pending_delivery` or `delivery_uncertain` -> reconcile signed upstream status FIRST
    const statusCheck = await checkStatusFn(existing.hitown_inquiry_id);
    if (statusCheck.kind === "found") {
      try {
        const finalized = await finalizeInquiryDelivery({
          hitownInquiryId: existing.hitown_inquiry_id,
          deliveryState: "delivered",
          niagaInquiryId: statusCheck.status.niaga_inquiry_id,
          merchantStatus: statusCheck.status.status,
          statusVersion: statusCheck.status.status_version,
          customerVisibleNote: statusCheck.status.customer_visible_note,
          lastErrorCode: null,
          lastHttpStatus: 200,
          source: "system_recovery",
        });
        return {
          ok: true,
          httpStatus: 200,
          inquiry: toPublicInquiryStatus(finalized),
          guest_access_token: reserved.guest_access_token,
          idempotent_replay: true,
        };
      } catch (err) {
        if (err instanceof DurablePersistenceError) {
          return {
            ok: false,
            httpStatus: 503,
            code: "TEMPORARILY_UNAVAILABLE",
            message: "Unable to save recovered inquiry status right now. Please retry shortly.",
            retryable: true,
            deliveryState: "delivery_uncertain",
          };
        }
        throw err;
      }
    }

    if (statusCheck.kind === "error") {
      return {
        ok: true,
        httpStatus: 202,
        inquiry: toPublicInquiryStatus(existing),
        guest_access_token: reserved.guest_access_token,
        idempotent_replay: true,
      };
    }

    // Upstream confirmed 404 (not created). Enforce 5-minute issued_at retry window using stored snapshot.
    const storedIssuedAtMs = Date.parse(existing.issued_at) || nowFn();
    if (nowFn() - storedIssuedAtMs > INQUIRY_RETRY_WINDOW_MS) {
      try {
        await finalizeInquiryDelivery({
          hitownInquiryId: existing.hitown_inquiry_id,
          deliveryState: "delivery_failed",
          lastErrorCode: "INQUIRY_STALE",
          lastHttpStatus: 422,
          source: "system_recovery",
        });
      } catch {
        // Return stale error even if best-effort failure update fails
      }
      return {
        ok: false,
        httpStatus: 422,
        code: "INQUIRY_STALE",
        message: "Inquiry exceeded the 5-minute retry window. Please submit a new request.",
        retryable: false,
        deliveryState: "delivery_failed",
      };
    }

    // Safely submit the EXACT stored serialized bytes (NEVER re-serializing JSONB!)
    if (!existing.submission_body_raw) {
      return {
        ok: false,
        httpStatus: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message: "Stored immutable request bytes are unavailable for safe retry.",
        retryable: true,
        deliveryState: "delivery_uncertain",
      };
    }

    const storedSubmission =
      (existing.submission_payload as unknown as NiagaInquirySubmission | null) ||
      (JSON.parse(existing.submission_body_raw) as NiagaInquirySubmission);
    const storedBytes = new TextEncoder().encode(existing.submission_body_raw);
    const retryResult = await submitFn(storedSubmission, existing.idempotency_key, storedBytes);
    return finalizeUpstreamOutcome({
      hitownInquiryId: existing.hitown_inquiry_id,
      baseContactChannels: existing.contact_channels,
      guestAccessToken: reserved.guest_access_token,
      upstream: retryResult,
      isReplay: true,
    });
  }

  // Step 3: Fresh reservation created -> submit exact preserved serialized bytes to Niaga AI
  const niagaBytes = new TextEncoder().encode(submissionBodyRaw);
  const niagaResult = await submitFn(
    params.submission,
    params.initialRecord.idempotency_key,
    niagaBytes
  );

  return finalizeUpstreamOutcome({
    hitownInquiryId: params.initialRecord.hitown_inquiry_id,
    baseContactChannels: params.initialRecord.contact_channels,
    guestAccessToken: reserved.guest_access_token,
    upstream: niagaResult,
    isReplay: false,
  });
}

async function finalizeUpstreamOutcome(params: {
  hitownInquiryId: string;
  baseContactChannels: ContactChannels;
  guestAccessToken: string | null;
  upstream: NiagaSubmitInquiryResult;
  isReplay: boolean;
}): Promise<ExecuteInquirySubmissionResult> {
  const { hitownInquiryId, baseContactChannels, guestAccessToken, upstream, isReplay } = params;

  if (!upstream.ok) {
    if (upstream.delivery_state === "delivery_uncertain") {
      try {
        const persisted = await finalizeInquiryDelivery({
          hitownInquiryId,
          deliveryState: "delivery_uncertain",
          lastErrorCode: upstream.error_code,
          lastHttpStatus: upstream.http_status,
          source: "consumer_submit",
        });
        return {
          ok: true,
          httpStatus: 202,
          inquiry: toPublicInquiryStatus(persisted),
          guest_access_token: guestAccessToken,
          ...(isReplay ? { idempotent_replay: true } : {}),
        };
      } catch (err) {
        if (err instanceof DurablePersistenceError) {
          return {
            ok: false,
            httpStatus: 503,
            code: "TEMPORARILY_UNAVAILABLE",
            message: "Unable to record uncertain inquiry state right now. Please retry shortly.",
            retryable: true,
            deliveryState: "delivery_uncertain",
          };
        }
        throw err;
      }
    }

    // Permanent upstream rejection (e.g., 4xx PRICE_CHANGED / ITEM_UNAVAILABLE / OUTLET_CLOSED)
    try {
      await finalizeInquiryDelivery({
        hitownInquiryId,
        deliveryState: "delivery_failed",
        lastErrorCode: upstream.error_code,
        lastHttpStatus: upstream.http_status,
        source: "consumer_submit",
      });
    } catch {
      // Do not mask upstream 4xx validation/business error
    }

    return {
      ok: false,
      httpStatus: upstream.http_status,
      code: upstream.error_code,
      message: upstream.message,
      retryable: upstream.retryable,
      deliveryState: upstream.delivery_state,
      retryAfterSeconds: upstream.retry_after_seconds,
      details: upstream.details,
    };
  }

  // Upstream accepted (200/201) -> MUST durably finalize in Supabase before returning success!
  try {
    const mergedContacts = mergeContactChannels(baseContactChannels, upstream.merchant_contact);
    const finalized = await finalizeInquiryDelivery({
      hitownInquiryId,
      deliveryState: upstream.delivery_state,
      niagaInquiryId: upstream.niaga_inquiry_id,
      merchantStatus: upstream.merchant_status,
      statusVersion: upstream.status_version,
      estimatedSubtotalSen: upstream.estimated_subtotal_sen,
      contactChannels: mergedContacts,
      customerVisibleNote: upstream.customer_visible_note,
      lastErrorCode: null,
      lastHttpStatus: upstream.http_status,
      source: upstream.recovered_via_status ? "system_recovery" : "consumer_submit",
    });

    return {
      ok: true,
      httpStatus: isReplay ? 200 : upstream.http_status,
      inquiry: toPublicInquiryStatus(finalized),
      guest_access_token: guestAccessToken,
      ...(isReplay ? { idempotent_replay: true } : {}),
    };
  } catch (err) {
    if (err instanceof DurablePersistenceError) {
      // NEVER return 200/201 success when database persistence fails after upstream acceptance!
      return {
        ok: false,
        httpStatus: 503,
        code: "TEMPORARILY_UNAVAILABLE",
        message:
          "Your request was sent, but saving the tracking record failed temporarily. Please retry in a moment.",
        retryable: true,
        deliveryState: "delivery_uncertain",
      };
    }
    throw err;
  }
}
