import { NextRequest, NextResponse } from "next/server";
import { getEventDetails } from "@/lib/events";
import { isValidEventId } from "@/lib/events-shared";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await context.params;
  if (!isValidEventId(eventId)) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_REQUEST",
          message: "Invalid event ID format.",
          retryable: false,
        },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const result = await getEventDetails({ eventId, forceRefresh });

  if (result.status === "disabled") {
    return NextResponse.json(
      {
        enabled: false,
        error: {
          code: "EVENTS_DISABLED",
          message: "Community events are not currently enabled.",
          retryable: false,
        },
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (result.status === "not_found" || !result.event) {
    return NextResponse.json(
      {
        enabled: true,
        error: {
          code: "EVENT_NOT_FOUND",
          message: "This community event is unavailable or could not be found.",
          retryable: false,
        },
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (result.status === "error") {
    return NextResponse.json(
      {
        enabled: true,
        error_kind: result.errorKind || "unavailable",
        error: {
          code: "TEMPORARILY_UNAVAILABLE",
          message: result.errorMessage || "Unable to load event details.",
          retryable: true,
        },
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const etag = result.etag || `"ev_${result.event.event_id}_r${result.event.publication_revision}"`;
  const ifNoneMatch = request.headers.get("If-None-Match");
  const normalizedEtag = etag.replace(/^W\//, "");
  const matchesEtag =
    ifNoneMatch &&
    ifNoneMatch
      .split(",")
      .map((tag) => tag.trim().replace(/^W\//, ""))
      .includes(normalizedEtag);

  if (!forceRefresh && matchesEtag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
      },
    });
  }

  return NextResponse.json(
    {
      enabled: true,
      preview_mode: result.previewMode,
      event: result.event,
      town: result.town,
      version: result.version,
      fetched_at_ms: result.fetchedAtMs,
    },
    {
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=0, must-revalidate, no-transform",
      },
    }
  );
}
