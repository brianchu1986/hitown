import { handleAdminAiSettings } from "@/lib/ai/admin-settings";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export function POST(request: Request) {
  return handleAdminAiSettings(request, "rollback");
}
