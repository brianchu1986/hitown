/**
 * Cloudflare Turnstile CAPTCHA configuration & canonical fail-closed Siteverify helpers.
 *
 * - Client-side Auth flows pass `captchaToken` directly to Supabase Auth (`options: { captchaToken }`)
 *   when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is configured and Cloudflare Turnstile is enabled in
 *   Supabase Dashboard -> Authentication -> Attack Protection.
 * - Server-side Siteverify helper (`verifyTurnstileTokenServer`) enforces `success === true`,
 *   exact `action`, and approved deployment `hostname` (fail-closed on network/upstream error).
 */

export type TurnstileAuthAction =
  | "signup"
  | "signin"
  | "magic_link"
  | "password_reset"
  | "anon_signin";

export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function getTurnstileSiteKey(): string | null {
  const raw = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
  if (!raw || raw.includes("your-turnstile")) {
    return null;
  }
  return raw;
}

export function isTurnstileConfigured(): boolean {
  return getTurnstileSiteKey() !== null;
}

export interface TurnstileSiteverifyResult {
  ok: boolean;
  reason?:
    | "missing_token"
    | "not_configured"
    | "upstream_error"
    | "verification_failed"
    | "action_mismatch"
    | "hostname_mismatch";
  errorCodes?: string[];
}

/**
 * Canonical fail-closed Cloudflare Turnstile Siteverify check for server routes.
 * Never call this from browser code — `TURNSTILE_SECRET_KEY` is strictly server-side.
 */
export async function verifyTurnstileTokenServer(params: {
  token: string | null | undefined;
  expectedAction: TurnstileAuthAction;
  clientIp?: string | null;
  secretKey?: string;
  allowedHostnames?: string[];
  fetchFn?: typeof fetch;
}): Promise<TurnstileSiteverifyResult> {
  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token || token.length > 2048) {
    return { ok: false, reason: "missing_token" };
  }

  const secret = (params.secretKey ?? process.env.TURNSTILE_SECRET_KEY ?? "").trim();
  const hostnames = new Set(
    (
      params.allowedHostnames ??
      (process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? "").split(",")
    )
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );

  if (!secret || hostnames.size === 0) {
    return { ok: false, reason: "not_configured" };
  }

  const body = new URLSearchParams({
    secret,
    response: token,
  });
  if (params.clientIp && params.clientIp !== "unknown") {
    body.set("remoteip", params.clientIp);
  }

  const fetchImpl = params.fetchFn ?? fetch;
  let data: {
    success?: boolean;
    action?: string;
    hostname?: string;
    "error-codes"?: string[];
  };

  try {
    const res = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body,
    });
    if (!res.ok) {
      return { ok: false, reason: "upstream_error" };
    }
    data = (await res.json()) as typeof data;
  } catch {
    return { ok: false, reason: "upstream_error" };
  }

  if (!data || data.success !== true) {
    return {
      ok: false,
      reason: "verification_failed",
      errorCodes: Array.isArray(data?.["error-codes"]) ? data["error-codes"] : [],
    };
  }

  if (data.action !== params.expectedAction) {
    return { ok: false, reason: "action_mismatch" };
  }

  const verifiedHost = typeof data.hostname === "string" ? data.hostname.trim().toLowerCase() : "";
  if (!verifiedHost || !hostnames.has(verifiedHost)) {
    return { ok: false, reason: "hostname_mismatch" };
  }

  return { ok: true };
}
