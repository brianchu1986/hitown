const textEncoder = new TextEncoder();

export interface CanonicalSignatureInput {
  method: string;
  path: string;
  rawQueryString: string;
  timestamp: string;
  nonce: string;
  keyId: string;
  idempotencyKeyOrEventId: string;
  sha256RawBodyHex: string;
}

// Canonical 10-digit Unix seconds: no sign, leading zero, fraction, or whitespace
const CANONICAL_TIMESTAMP_RE = /^[1-9]\d{9}$/;
// Lowercase RFC 4122 UUIDv4
const LOWERCASE_UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// Key ID: 1-64 [A-Za-z0-9_-]
const KEY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// Signature header: sha256=<64 lowercase hex chars>
const SIGNATURE_HEADER_RE = /^sha256=([0-9a-f]{64})$/;

export function isValidCanonicalTimestamp(value: string | null): value is string {
  return value !== null && CANONICAL_TIMESTAMP_RE.test(value);
}

export function isValidLowercaseUuidV4(value: string | null): value is string {
  return value !== null && LOWERCASE_UUID_V4_RE.test(value);
}

export function isValidKeyId(value: string | null): value is string {
  return value !== null && KEY_ID_RE.test(value);
}

export function bytesToLowerHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Computes lowercase hex SHA-256 of the exact raw body bytes.
 */
export async function sha256Hex(rawBody: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", rawBody);
  return bytesToLowerHex(new Uint8Array(digest));
}

export type QueryValidationResult =
  | { ok: true; rawQueryString: string }
  | { ok: false; code: "INVALID_QUERY_STRING"; message: string };

/**
 * Extracts and strictly validates exact raw query string bytes without decoding/reserializing:
 * - Rejects bare `?` (empty query string when `?` is present)
 * - Rejects empty segments (`&a=1`, `a=1&`, `a=1&&b=2`)
 * - Rejects malformed percent-encoding
 * - Rejects duplicate decoded keys (e.g. `town=a&%74own=b`)
 * - Rejects unsupported query keys for the target route
 */
export function extractAndValidateRawQuery(
  rawUrl: string,
  allowedKeys: ReadonlySet<string>
): QueryValidationResult {
  const hashIdx = rawUrl.indexOf("#");
  const withoutHash = hashIdx === -1 ? rawUrl : rawUrl.slice(0, hashIdx);
  const qIdx = withoutHash.indexOf("?");
  if (qIdx === -1) {
    return { ok: true, rawQueryString: "" };
  }

  const rawQueryString = withoutHash.slice(qIdx + 1);
  if (rawQueryString.length === 0) {
    return {
      ok: false,
      code: "INVALID_QUERY_STRING",
      message: "Bare '?' query delimiter is not allowed.",
    };
  }

  const seenDecodedKeys = new Set<string>();
  const pairs = rawQueryString.split("&");
  for (const pair of pairs) {
    if (pair.length === 0) {
      return {
        ok: false,
        code: "INVALID_QUERY_STRING",
        message: "Empty query parameter segment is not allowed.",
      };
    }

    const eqIdx = pair.indexOf("=");
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);

    if (rawKey.length === 0) {
      return {
        ok: false,
        code: "INVALID_QUERY_STRING",
        message: "Query parameter key must not be empty.",
      };
    }

    let decodedKey: string;
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, " "));
      // Also validate percent-encoding in value without mutating rawQueryString
      decodeURIComponent(rawVal.replace(/\+/g, " "));
    } catch {
      return {
        ok: false,
        code: "INVALID_QUERY_STRING",
        message: "Malformed percent-encoding in query string.",
      };
    }

    if (!allowedKeys.has(decodedKey)) {
      return {
        ok: false,
        code: "INVALID_QUERY_STRING",
        message: `Unsupported query parameter '${decodedKey}'.`,
      };
    }

    if (seenDecodedKeys.has(decodedKey)) {
      return {
        ok: false,
        code: "INVALID_QUERY_STRING",
        message: `Duplicate query parameter '${decodedKey}' is not allowed.`,
      };
    }
    seenDecodedKeys.add(decodedKey);
  }

  return { ok: true, rawQueryString };
}

/**
 * Builds the Hi!Town × Niaga AI Integration API v1.1 canonical signing string.
 * Exact 8 fields joined by '\n' with NO trailing '\n':
 *   HTTP_METHOD
 *   REQUEST_PATH
 *   RAW_QUERY_STRING
 *   TIMESTAMP
 *   NONCE
 *   KEY_ID
 *   IDEMPOTENCY_KEY_OR_WEBHOOK_EVENT_ID
 *   SHA256_RAW_BODY
 */
export function buildCanonicalString(input: CanonicalSignatureInput): string {
  return [
    input.method.toUpperCase(),
    input.path,
    input.rawQueryString,
    input.timestamp,
    input.nonce,
    input.keyId,
    input.idempotencyKeyOrEventId,
    input.sha256RawBodyHex,
  ].join("\n");
}

async function importHmacKey(secret: string | Uint8Array, usages: Array<"sign" | "verify">): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    typeof secret === "string" ? textEncoder.encode(secret) : secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages
  );
}

/**
 * Computes lowercase hex HMAC-SHA256 using WebCrypto.
 */
export async function hmacSha256Hex(secret: string | Uint8Array, canonical: string): Promise<string> {
  const key = await importHmacKey(secret, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(canonical));
  return bytesToLowerHex(new Uint8Array(sig));
}

/**
 * Constant-time verification of `sha256=<64-lowercase-hex>` using WebCrypto `crypto.subtle.verify`.
 */
export async function verifyHmacSignatureHeader(
  secret: string,
  canonical: string,
  providedHeader: string | null
): Promise<boolean> {
  if (!providedHeader) return false;
  const match = SIGNATURE_HEADER_RE.exec(providedHeader);
  if (!match) return false;

  const providedBytes = hexToBytes(match[1]);
  if (!providedBytes || providedBytes.length !== 32) return false;

  const key = await importHmacKey(secret, ["verify"]);
  return crypto.subtle.verify("HMAC", key, providedBytes, textEncoder.encode(canonical));
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests + WebCrypto HMAC verify
 * (no length timing oracle, works identically across Cloudflare Workers & Node without node:crypto).
 */
export async function constantTimeEqualString(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(a)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(b)),
  ]);
  const aBytes = new Uint8Array(da);
  const bBytes = new Uint8Array(db);
  let diff = a.length ^ b.length;
  for (let i = 0; i < 32; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

/**
 * Validates canonical 10-digit Unix timestamp within +/- toleranceSeconds (default 300s).
 */
export function isTimestampWithinTolerance(
  timestampStr: string | null,
  toleranceSeconds: number,
  nowEpochSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!isValidCanonicalTimestamp(timestampStr)) {
    return false;
  }
  const ts = Number.parseInt(timestampStr, 10);
  return Math.abs(nowEpochSeconds - ts) <= toleranceSeconds;
}
