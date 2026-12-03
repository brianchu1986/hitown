// ============================================================================
// HT-IMG02 Product & Merchant Image Normalization & Fallback State Helpers
//
// Strict Contract Guardrails:
// - Treat `image_url` and optional `detail_image_url` as authoritative upstream
//   values: NEVER synthesize detail URLs by rewriting filenames or query params.
// - Never substitute `/images/demo/` stock food imagery for real merchant items.
// - Enforce deterministic, loop-free fallback order for expanded product detail:
//   1) Valid `detail_image_url`
//   2) Valid `image_url` (when `detail_image_url` is absent, invalid, or fails)
//   3) Neutral branded placeholder (when neither valid image exists or both fail)
// - Keep browsing/listing surfaces strictly on `image_url` (never `detail_image_url`).
// ============================================================================

const MAX_IMAGE_URL_LENGTH = 2048;

/**
 * Returns true if the URL points to local demo stock imagery (`/images/demo/...`).
 * Demo stock photos are isolated to non-live seed data and must NEVER be injected
 * as fallbacks for real merchant listings.
 */
export function isDemoStockImageUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return raw.trim().toLowerCase().startsWith("/images/demo/");
}

/**
 * Validates an authoritative upstream HTTPS image URL (OpenAPI 1.3 `^https://`, 1..2048 chars).
 * Returns the trimmed URL when valid, or `null` when absent/invalid.
 * NEVER rewrites filenames, paths, or query parameters.
 */
export function normalizeUpstreamImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) return null;
  if (!trimmed.startsWith("https://")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) return null;
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Validates whether a URL can be rendered safely in browser `<img>` tags:
 * - Any valid `https://` URL (up to 2048 chars), OR
 * - Safe same-origin `/images/` paths (for local non-live seed fixtures & tests)
 * Rejects empty strings, `http://`, `javascript:`, `data:`, and malformed URLs.
 */
export function isRenderableImageUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) return false;
  if (trimmed.startsWith("/images/") && !trimmed.includes("..")) {
    return true;
  }
  return normalizeUpstreamImageUrl(trimmed) !== null;
}

/**
 * Builds the exact ordered candidate list for lightweight listing/browsing cards.
 * STRICT INVARIANT: Uses ONLY `image_url`, NEVER `detail_image_url`.
 */
export function buildListingImageCandidates(imageUrl?: string | null): string[] {
  if (!isRenderableImageUrl(imageUrl)) return [];
  return [imageUrl.trim()];
}

export type ProductImageCandidateStage = "detail" | "listing";

export interface ProductImageCandidate {
  url: string;
  stage: ProductImageCandidateStage;
}

/**
 * Builds the exact ordered, deduplicated fallback chain for expanded product detail views:
 * 1. Valid `detail_image_url` (when provided and valid)
 * 2. Valid `image_url` (when distinct from candidate #1)
 * 3. Empty list -> caller renders neutral branded placeholder
 *
 * Deduplication prevents redundant fetches or duplicate `onError` retries when
 * `detail_image_url` equals `image_url`.
 */
export function buildDetailImageCandidates(product: {
  image_url?: string | null;
  detail_image_url?: string | null;
}): ProductImageCandidate[] {
  const candidates: ProductImageCandidate[] = [];
  const seen = new Set<string>();

  if (isRenderableImageUrl(product.detail_image_url)) {
    const detailUrl = product.detail_image_url.trim();
    seen.add(detailUrl);
    candidates.push({ url: detailUrl, stage: "detail" });
  }

  if (isRenderableImageUrl(product.image_url)) {
    const listingUrl = product.image_url.trim();
    if (!seen.has(listingUrl)) {
      seen.add(listingUrl);
      candidates.push({ url: listingUrl, stage: "listing" });
    }
  }

  return candidates;
}

/**
 * Strictly monotonic fallback progression for `onError` handlers.
 * Advances to the next candidate index once, or returns `null` when exhausted
 * (transitioning cleanly to the neutral branded placeholder with zero infinite loops).
 */
export function advanceImageCandidateIndex(
  currentIndex: number | null,
  candidatesLength: number
): number | null {
  if (currentIndex === null || candidatesLength <= 0) return null;
  const next = currentIndex + 1;
  return next < candidatesLength ? next : null;
}
