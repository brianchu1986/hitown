import { handleAdminAiSettings } from "@/lib/ai/admin-settings";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export function GET(request: Request) {
  return handleAdminAiSettings(request, "read");
}

export function PATCH(request: Request) {
  return handleAdminAiSettings(request, "update");
}
