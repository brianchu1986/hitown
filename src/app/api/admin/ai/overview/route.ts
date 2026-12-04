import { handleAdminAiOverview } from "@/lib/ai/admin-overview";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export function GET(request: Request) {
  return handleAdminAiOverview(request);
}
