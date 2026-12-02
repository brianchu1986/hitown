import { NextRequest, NextResponse } from "next/server";
import { handleAiDiscoverRequest } from "@/lib/ai/discover-handler";
import { isAiFeatureEnabled } from "@/lib/ai/usage-controls";

export async function POST(request: NextRequest) {
  return handleAiDiscoverRequest(request);
}

/**
 * Lightweight status probe so client UI can distinguish `HITOWN_AI_ENABLED=false`
 * cleanly without calling any paid AI provider or leaking secrets.
 */
export async function GET() {
  const enabled = isAiFeatureEnabled(process.env);
  return NextResponse.json(
    { enabled },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
