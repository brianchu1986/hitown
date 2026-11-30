import { SEED_TOWNS } from "@/data/batu-pahat-seed";
import { normalizeTownId } from "@/lib/pricing";
import type { Town } from "@/types/hitown";

export const DEFAULT_NIAGA_AI_REGISTER_BASE_URL = "https://niagaai.my/niaga_ai/register";

export const PUBLIC_MERCHANT_LISTING_URL_PATTERN = "/m/<merchant_id>?outlet=<outlet_id>";

const UTM_PARAMS = {
  utm_source: "hitown",
  utm_medium: "marketplace",
  utm_campaign: "merchant_onboarding",
} as const;

function parseSafeHttpUrl(raw?: string | null): URL {
  const candidate = (raw || "").trim();
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed;
      }
    } catch {
      // Fall back to default URL on invalid env value
    }
  }
  return new URL(DEFAULT_NIAGA_AI_REGISTER_BASE_URL);
}

/**
 * Builds the external Niaga AI merchant registration URL with clean UTM + town query parameters.
 * Configurable via `NEXT_PUBLIC_NIAGA_AI_REGISTER_URL`, defaulting to:
 * `https://niagaai.my/niaga_ai/register?utm_source=hitown&utm_medium=marketplace&utm_campaign=merchant_onboarding&town=batu_pahat`
 */
export function buildMerchantRegisterUrl(
  townId?: string | null,
  baseUrlOverride?: string | null
): string {
  const normalizedTown = normalizeTownId(townId || "batu_pahat");
  const url = parseSafeHttpUrl(
    baseUrlOverride !== undefined
      ? baseUrlOverride
      : process.env.NEXT_PUBLIC_NIAGA_AI_REGISTER_URL
  );

  url.searchParams.set("utm_source", UTM_PARAMS.utm_source);
  url.searchParams.set("utm_medium", UTM_PARAMS.utm_medium);
  url.searchParams.set("utm_campaign", UTM_PARAMS.utm_campaign);
  url.searchParams.set("town", normalizedTown);

  return url.toString();
}

/**
 * Builds the internal Hi!Town `/become-a-merchant` link preserving the selected town ID.
 */
export function buildBecomeMerchantHref(townId?: string | null): string {
  const normalizedTown = normalizeTownId(townId || "batu_pahat");
  return `/become-a-merchant?town=${encodeURIComponent(normalizedTown)}`;
}

/**
 * Builds a public Hi!Town merchant outlet listing URL (`/m/<merchant_id>?outlet=<outlet_id>`).
 */
export function buildPublicMerchantListingPath(merchantId: string, outletId: string): string {
  return `/m/${encodeURIComponent(merchantId)}?outlet=${encodeURIComponent(outletId)}`;
}

/**
 * Looks up a known Hi!Town town record from the town registry list, falling back to Batu Pahat.
 */
export function resolveKnownTown(townId?: string | null, towns: Town[] = SEED_TOWNS): Town {
  const normalized = normalizeTownId(townId || "batu_pahat");
  return towns.find((item) => normalizeTownId(item.id) === normalized) || towns[0];
}
