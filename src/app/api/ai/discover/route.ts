import { NextRequest } from "next/server";
import { handleAiDiscoverRequest, handleAiStatusRequest } from "@/lib/ai/discover-handler";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function POST(request: NextRequest) {
  return handleAiDiscoverRequest(request);
}

/**
 * Lightweight status probe so client UI can distinguish `HITOWN_AI_ENABLED=false`
 * (and server-enforced controlled test-account access) cleanly without calling
 * any paid AI provider or leaking allowlists/secrets.
 */
export async function GET(request: NextRequest) {
  return handleAiStatusRequest(request);
}
