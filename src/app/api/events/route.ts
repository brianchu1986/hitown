import { NextRequest, NextResponse } from "next/server";
import { computeEventsResponseEtag, searchEvents } from "@/lib/events";
import {
  EVENT_ISO_DATE_PATTERN,
  isValidEventCategory,
} from "@/lib/events-shared";
import { normalizeTownId } from "@/lib/pricing";
import type { EventCategory, EventTimeframeFilter } from "@/types/hitown";

const VALID_TIMEFRAMES = new Set<EventTimeframeFilter>([
  "all",
  "now",
  "today",
  "tomorrow",
  "weekend",
  "week",
]);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const townId = normalizeTownId(
    searchParams.get("town") || searchParams.get("town_id") || "batu_pahat"
  );

  const rawCategory = searchParams.get("category");
  let category: EventCategory | null = null;
  if (rawCategory && rawCategory !== "all") {
    if (!isValidEventCategory(rawCategory)) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: "Unsupported event category.",
            retryable: false,
          },
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    category = rawCategory;
  }

  const rawTimeframe = (searchParams.get("timeframe") || "all").trim().toLowerCase();
  const timeframe: EventTimeframeFilter = VALID_TIMEFRAMES.has(rawTimeframe as EventTimeframeFilter)
    ? (rawTimeframe as EventTimeframeFilter)
    : "all";

  const from = searchParams.get("from")?.trim() || null;
  const to = searchParams.get("to")?.trim() || null;
  if ((from && !EVENT_ISO_DATE_PATTERN.test(from)) || (to && !EVENT_ISO_DATE_PATTERN.test(to))) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_REQUEST",
          message: "Date parameters 'from' and 'to' must use YYYY-MM-DD format.",
          retryable: false,
        },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const q = searchParams.get("q")?.trim().slice(0, 80) || null;
  const cursor = searchParams.get("cursor")?.trim() || null;
  const forceRefresh = searchParams.get("refresh") === "1";
  const sweepAll = searchParams.get("sweep") === "1";
  const upcomingParam = searchParams.get("upcoming");
  const upcoming = upcomingParam === "false" ? false : true;
  const limitRaw = searchParams.get("limit");
  const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;
  const limit =
    typeof parsedLimit === "number" && Number.isFinite(parsedLimit) ? parsedLimit : undefined;

  const result = await searchEvents({
    townId,
    category,
    timeframe,
    from,
    to,
    upcoming,
    q,
    limit,
    cursor,
    forceRefresh,
    sweepAll,
  });

  // Block direct event API calls from exposing listings when `events_activities` is disabled
  if (!result.enabled) {
    return NextResponse.json(
      {
        enabled: false,
        town_id: result.townId,
        town_status: result.townStatus,
        events: [],
        next_cursor: null,
        error: {
          code: "EVENTS_DISABLED",
          message: "Community events are not currently enabled.",
          retryable: false,
        },
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (result.errorKind) {
    const status = result.errorKind === "invalid_cursor" ? 400 : 503;
    return NextResponse.json(
      {
        enabled: true,
        town_id: result.townId,
        town_status: result.townStatus,
        events: [],
        next_cursor: null,
        error_kind: result.errorKind,
        error: {
          code: result.errorKind === "invalid_cursor" ? "INVALID_REQUEST" : "TEMPORARILY_UNAVAILABLE",
          message: result.errorMessage || "Unable to load community events.",
          retryable: status !== 400,
        },
      },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const etag =
    result.etag ||
    computeEventsResponseEtag({
      townId: result.townId,
      events: result.events,
      nextCursor: result.nextCursor,
      version: result.version,
    });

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
      town_id: result.townId,
      town_status: result.townStatus,
      events: result.events,
      next_cursor: result.nextCursor,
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
