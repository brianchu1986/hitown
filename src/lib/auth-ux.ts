// ============================================================================
// Hi!Town HT-M11.1 Authentication UX & Profile Editing Pure State Helpers
// Deterministic client UX helpers complementing (never replacing) server-side
// Supabase Auth + Cloudflare Turnstile CAPTCHA enforcement.
// ============================================================================

export type TurnstileLifecycleStatus =
  | "idle"
  | "loading"
  | "ready"
  | "verified"
  | "expired"
  | "error";

export type MagicLinkDisabledReason =
  | "submitting"
  | "invalid_email"
  | "captcha_expired"
  | "captcha_error"
  | "captcha_pending"
  | null;

export interface MagicLinkSubmitState {
  hasValidEmail: boolean;
  isTurnstileVerified: boolean;
  canSubmit: boolean;
  disabledReason: MagicLinkDisabledReason;
}

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidAuthEmail(rawEmail: string): boolean {
  const trimmed = rawEmail.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return SIMPLE_EMAIL_REGEX.test(trimmed);
}

/**
 * Evaluates whether the Magic Link submit button may be enabled.
 * Strictly requires ALL three conditions:
 *   1. Valid email address entered.
 *   2. Cloudflare Turnstile has returned a valid, unconsumed token (`verified`)
 *      when Turnstile is enabled.
 *   3. No authentication request is currently in progress.
 */
export function evaluateMagicLinkSubmitState(params: {
  email: string;
  turnstileEnabled: boolean;
  captchaToken: string | null;
  captchaStatus: TurnstileLifecycleStatus;
  submitting: boolean;
}): MagicLinkSubmitState {
  const hasValidEmail = isValidAuthEmail(params.email);
  const hasNonEmptyToken =
    typeof params.captchaToken === "string" && params.captchaToken.trim().length > 0;
  const isTurnstileVerified = params.turnstileEnabled
    ? params.captchaStatus === "verified" && hasNonEmptyToken
    : true;

  if (params.submitting) {
    return {
      hasValidEmail,
      isTurnstileVerified,
      canSubmit: false,
      disabledReason: "submitting",
    };
  }

  if (!hasValidEmail) {
    return {
      hasValidEmail: false,
      isTurnstileVerified,
      canSubmit: false,
      disabledReason: "invalid_email",
    };
  }

  if (params.turnstileEnabled && !isTurnstileVerified) {
    const reason: MagicLinkDisabledReason =
      params.captchaStatus === "expired"
        ? "captcha_expired"
        : params.captchaStatus === "error"
        ? "captcha_error"
        : "captcha_pending";
    return {
      hasValidEmail,
      isTurnstileVerified: false,
      canSubmit: false,
      disabledReason: reason,
    };
  }

  return {
    hasValidEmail: true,
    isTurnstileVerified: true,
    canSubmit: true,
    disabledReason: null,
  };
}

// ============================================================================
// Display Name Read-Only / Edit Mode State Helpers
// ============================================================================

export const MAX_DISPLAY_NAME_LENGTH = 80;

export type DisplayNameValidationReason = "empty" | "too_long" | null;

export interface DisplayNameValidationResult {
  valid: boolean;
  normalized: string;
  reason: DisplayNameValidationReason;
}

export function validateDisplayNameDraft(raw: string): DisplayNameValidationResult {
  const normalized = raw.trim();
  if (!normalized) {
    return { valid: false, normalized: "", reason: "empty" };
  }
  if (normalized.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      normalized: normalized.slice(0, MAX_DISPLAY_NAME_LENGTH),
      reason: "too_long",
    };
  }
  return { valid: true, normalized, reason: null };
}

export type ProfileDisplayNameMode = "view" | "edit";

export interface ProfileDisplayNameState {
  mode: ProfileDisplayNameMode;
  draft: string;
  saving: boolean;
  error: string | null;
}

export function createInitialDisplayNameState(
  savedDisplayName: string | null | undefined
): ProfileDisplayNameState {
  const confirmed = typeof savedDisplayName === "string" ? savedDisplayName.trim() : "";
  return {
    mode: confirmed.length > 0 ? "view" : "edit",
    draft: confirmed,
    saving: false,
    error: null,
  };
}

export function canSaveDisplayNameDraft(params: {
  savedDisplayName: string | null | undefined;
  draft: string;
  saving: boolean;
}): boolean {
  if (params.saving) return false;
  const validation = validateDisplayNameDraft(params.draft);
  if (!validation.valid) return false;
  const confirmed = typeof params.savedDisplayName === "string" ? params.savedDisplayName.trim() : "";
  return validation.normalized !== confirmed;
}

export function cancelDisplayNameEdit(
  savedDisplayName: string | null | undefined
): ProfileDisplayNameState {
  return createInitialDisplayNameState(savedDisplayName);
}

export function applyDisplayNameSaveResult(
  current: ProfileDisplayNameState,
  result: { ok: boolean; savedName?: string | null; error?: string }
): ProfileDisplayNameState {
  if (result.ok) {
    const nextConfirmed =
      typeof result.savedName === "string" && result.savedName.trim()
        ? result.savedName.trim()
        : current.draft.trim();
    return {
      mode: nextConfirmed.length > 0 ? "view" : "edit",
      draft: nextConfirmed,
      saving: false,
      error: null,
    };
  }
  // On failure: preserve user's draft, stay in editing mode, and surface localized error
  return {
    mode: "edit",
    draft: current.draft,
    saving: false,
    error: result.error || "Unable to save display name",
  };
}
