import {
  BASELINE_MALAYSIA_TOWNS,
  findStateByCodeOrSlug,
  MALAYSIA_STATES,
} from "@/data/malaysia-locations";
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
 * Resolves a normalized state slug for a town or explicit state param.
 */
export function resolveStateSlugForTown(
  townId?: string | null,
  explicitState?: string | null,
  towns: Town[] = BASELINE_MALAYSIA_TOWNS
): string {
  if (explicitState && explicitState.trim()) {
    const matched = findStateByCodeOrSlug(explicitState, MALAYSIA_STATES);
    if (matched) return matched.slug;
    return normalizeTownId(explicitState);
  }
  const known = resolveKnownTown(townId, towns);
  return known.state_slug || "johor";
}

export interface MerchantRegisterUrlOptions {
  state?: string | null;
  baseUrlOverride?: string | null;
  towns?: Town[];
}

/**
 * Builds the external Niaga AI merchant registration URL with clean UTM + state + town query parameters.
 * Configurable via `NEXT_PUBLIC_NIAGA_AI_REGISTER_URL`, defaulting to:
 * `https://niagaai.my/niaga_ai/register?utm_source=hitown&utm_medium=marketplace&utm_campaign=merchant_onboarding&state=johor&town=batu_pahat`
 */
export function buildMerchantRegisterUrl(
  townId?: string | null,
  baseUrlOrOptions?: string | null | MerchantRegisterUrlOptions
): string {
  const normalizedTown = normalizeTownId(townId || "batu_pahat");
  const opts: MerchantRegisterUrlOptions =
    typeof baseUrlOrOptions === "string" || baseUrlOrOptions === null
      ? { baseUrlOverride: baseUrlOrOptions }
      : baseUrlOrOptions || {};

  const stateSlug = resolveStateSlugForTown(normalizedTown, opts.state, opts.towns);
  const url = parseSafeHttpUrl(
    opts.baseUrlOverride !== undefined
      ? opts.baseUrlOverride
      : process.env.NEXT_PUBLIC_NIAGA_AI_REGISTER_URL
  );

  url.searchParams.set("utm_source", UTM_PARAMS.utm_source);
  url.searchParams.set("utm_medium", UTM_PARAMS.utm_medium);
  url.searchParams.set("utm_campaign", UTM_PARAMS.utm_campaign);
  url.searchParams.set("state", stateSlug);
  url.searchParams.set("town", normalizedTown);

  return url.toString();
}

/**
 * Builds the internal Hi!Town `/become-a-merchant` link preserving both state and town params.
 */
export function buildBecomeMerchantHref(
  townId?: string | null,
  state?: string | null,
  towns: Town[] = BASELINE_MALAYSIA_TOWNS
): string {
  const normalizedTown = normalizeTownId(townId || "batu_pahat");
  const stateSlug = resolveStateSlugForTown(normalizedTown, state, towns);
  return `/become-a-merchant?state=${encodeURIComponent(stateSlug)}&town=${encodeURIComponent(normalizedTown)}`;
}

/**
 * Builds a public Hi!Town merchant outlet listing URL (`/m/<merchant_id>?outlet=<outlet_id>`).
 */
export function buildPublicMerchantListingPath(merchantId: string, outletId: string): string {
  return `/m/${encodeURIComponent(merchantId)}?outlet=${encodeURIComponent(outletId)}`;
}

/**
 * Looks up a known Hi!Town town record from the nationwide town registry, falling back to Batu Pahat.
 */
export function resolveKnownTown(
  townId?: string | null,
  towns: Town[] = BASELINE_MALAYSIA_TOWNS
): Town {
  const normalized = normalizeTownId(townId || "batu_pahat");
  return (
    towns.find((item) => normalizeTownId(item.id) === normalized) ||
    BASELINE_MALAYSIA_TOWNS.find((item) => normalizeTownId(item.id) === normalized) ||
    towns[0] ||
    BASELINE_MALAYSIA_TOWNS[0]
  );
}
