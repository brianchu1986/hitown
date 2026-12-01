import { NextRequest, NextResponse } from "next/server";

/**
 * Auth redirect handler for verified email sign-up, magic links, and password recovery.
 * Safely forwards PKCE `code` or recovery parameters back to `/me` (origin-relative only,
 * preventing open-redirect vulnerabilities) where the browser Supabase client exchanges
 * the session cleanly.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const type = url.searchParams.get("type");
  const rawNext = url.searchParams.get("next") || "/me";

  // Strictly restrict redirect target to internal origin-relative paths
  const safePath =
    rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.includes("://")
      ? rawNext
      : "/me";

  const target = new URL(safePath, url.origin);
  if (code) {
    target.searchParams.set("code", code);
  }
  if (type === "recovery") {
    target.searchParams.set("auth", "recovery");
  } else {
    target.searchParams.set("auth", "confirmed");
  }

  return NextResponse.redirect(target, { status: 302 });
}
