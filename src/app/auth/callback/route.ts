import { NextRequest, NextResponse } from "next/server";
import { resolveSafeAuthRedirect } from "@/lib/consumer-server";

/**
 * Auth redirect handler for verified email sign-up, magic links, and password recovery.
 * Enforces exact same-origin + explicit internal route allowlist via `resolveSafeAuthRedirect`
 * to prevent open-redirect vulnerabilities (including raw/encoded backslash, protocol-relative,
 * external origin, and `@` userinfo tricks).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const type = url.searchParams.get("type");
  const rawNext = url.searchParams.get("next");

  const target = resolveSafeAuthRedirect(rawNext, url.origin);
  if (code) {
    target.searchParams.set("code", code);
  }
  if (type === "recovery") {
    target.searchParams.set("auth", "recovery");
  } else {
    target.searchParams.set("auth", "confirmed");
  }

  return NextResponse.redirect(target, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
