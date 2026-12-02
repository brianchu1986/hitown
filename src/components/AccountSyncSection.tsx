"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import {
  applyDisplayNameSaveResult,
  cancelDisplayNameEdit,
  canSaveDisplayNameDraft,
  createInitialDisplayNameState,
  evaluateMagicLinkSubmitState,
  isValidAuthEmail,
  MAX_DISPLAY_NAME_LENGTH,
  type ProfileDisplayNameState,
  type TurnstileLifecycleStatus,
} from "@/lib/auth-ux";
import { isTurnstileConfigured } from "@/lib/turnstile";

type AuthTab = "signin" | "signup" | "magic";

export function AccountSyncSection() {
  const {
    locale,
    t,
    authMode,
    authUser,
    consumerProfile,
    syncStatus,
    pendingSyncCount,
    isPasswordRecovery,
    saveDisplayName,
    syncNow,
    signUpWithEmail,
    signInWithEmail,
    sendMagicLink,
    sendPasswordReset,
    updateAccountPassword,
    signOutAccount,
    deleteAccountAndData,
  } = useApp();

  const a = t.account;
  const [authPanelOpen, setAuthPanelOpen] = useState(false);
  const [authTab, setAuthTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signUpDisplayName, setSignUpDisplayName] = useState("");
  const [profileState, setProfileState] = useState<ProfileDisplayNameState>(() =>
    createInitialDisplayNameState(consumerProfile.display_name)
  );
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaStatus, setCaptchaStatus] = useState<TurnstileLifecycleStatus>("idle");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const submitInFlightRef = useRef(false);
  const lastAuthUserIdRef = useRef<string | null>(authUser?.id ?? null);
  const displayNameInputRef = useRef<HTMLInputElement | null>(null);
  const turnstileEnabled = isTurnstileConfigured();

  // Keep signed-in display name isolated per user & synchronized with authoritative profile
  useEffect(() => {
    const currentUserId = authUser?.id ?? null;
    if (lastAuthUserIdRef.current !== currentUserId) {
      lastAuthUserIdRef.current = currentUserId;
      setProfileState(createInitialDisplayNameState(consumerProfile.display_name));
      setDeleteConfirmOpen(false);
      return;
    }
    setProfileState((prev) => {
      if (prev.saving) return prev;
      const confirmed = consumerProfile.display_name?.trim() || "";
      // Preserve in-progress user edits/errors unless transitioning from empty -> confirmed on hydrate
      if (prev.mode === "edit" && (prev.draft.trim().length > 0 || prev.error !== null)) {
        return prev;
      }
      return createInitialDisplayNameState(confirmed);
    });
  }, [authUser?.id, consumerProfile.display_name]);

  useEffect(() => {
    setErrorMsg(null);
    setNotice(null);
    setProfileState((prev) => (prev.error ? { ...prev, error: null } : prev));
  }, [locale]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "confirmed") {
      setNotice(a.authConfirmedNotice);
    }
  }, [a.authConfirmedNotice]);

  const consumeCaptchaToken = (): string | undefined => {
    const token = captchaToken;
    setCaptchaToken(null);
    setCaptchaStatus("ready");
    return token ?? undefined;
  };

  const resetCaptchaState = () => {
    setCaptchaToken(null);
    setCaptchaStatus("idle");
    if (turnstileEnabled) {
      setTurnstileResetKey((k) => k + 1);
    }
  };

  const magicLinkState = evaluateMagicLinkSubmitState({
    email,
    turnstileEnabled,
    captchaToken,
    captchaStatus,
    submitting: busy,
  });

  const magicLinkHelperText = (() => {
    switch (magicLinkState.disabledReason) {
      case "invalid_email":
        return a.magicLinkHintInvalidEmail;
      case "captcha_expired":
        return a.magicLinkHintCaptchaExpired;
      case "captcha_error":
        return a.magicLinkHintCaptchaError;
      case "captcha_pending":
        return a.magicLinkHintCaptchaPending;
      default:
        return null;
    }
  })();

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlightRef.current || busy) return;
    setErrorMsg(null);
    setNotice(null);
    if (!isValidAuthEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (password.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    if (turnstileEnabled && (!captchaToken || captchaStatus !== "verified")) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    submitInFlightRef.current = true;
    setBusy(true);
    const tokenToSend = consumeCaptchaToken();
    try {
      const res = await signInWithEmail({
        email,
        password,
        captchaToken: tokenToSend,
      });
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else {
        setPassword("");
        setAuthPanelOpen(false);
      }
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
      resetCaptchaState();
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlightRef.current || busy) return;
    setErrorMsg(null);
    setNotice(null);
    if (!isValidAuthEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (password.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    if (turnstileEnabled && (!captchaToken || captchaStatus !== "verified")) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    submitInFlightRef.current = true;
    setBusy(true);
    const tokenToSend = consumeCaptchaToken();
    try {
      const res = await signUpWithEmail({
        email,
        password,
        displayName: signUpDisplayName.trim() || undefined,
        captchaToken: tokenToSend,
      });
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else if (res.needsEmailConfirm) {
        setNotice(a.signUpConfirmSent);
        setPassword("");
      } else {
        setPassword("");
        setSignUpDisplayName("");
        setAuthPanelOpen(false);
      }
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
      resetCaptchaState();
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlightRef.current || busy) return;
    setErrorMsg(null);
    setNotice(null);
    const currentSubmitState = evaluateMagicLinkSubmitState({
      email,
      turnstileEnabled,
      captchaToken,
      captchaStatus,
      submitting: busy,
    });
    if (!currentSubmitState.canSubmit) {
      if (currentSubmitState.disabledReason === "invalid_email") {
        setErrorMsg(a.errorInvalidEmail);
      } else if (currentSubmitState.disabledReason === "captcha_expired") {
        setErrorMsg(a.errorCaptchaExpired);
      } else if (currentSubmitState.disabledReason === "captcha_error") {
        setErrorMsg(a.errorCaptchaFailed);
      } else if (currentSubmitState.disabledReason === "captcha_pending") {
        setErrorMsg(a.errorCaptchaRequired);
      }
      return;
    }
    submitInFlightRef.current = true;
    setBusy(true);
    const tokenToSend = consumeCaptchaToken();
    try {
      const res = await sendMagicLink(email, tokenToSend);
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else {
        setNotice(a.magicLinkSent);
      }
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
      resetCaptchaState();
    }
  };

  const handleForgotPassword = async () => {
    if (submitInFlightRef.current || busy) return;
    setErrorMsg(null);
    setNotice(null);
    if (!isValidAuthEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (turnstileEnabled && (!captchaToken || captchaStatus !== "verified")) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    submitInFlightRef.current = true;
    setBusy(true);
    const tokenToSend = consumeCaptchaToken();
    try {
      const res = await sendPasswordReset(email, tokenToSend);
      if (!res.ok) setErrorMsg(res.error || a.errorGeneric);
      else setNotice(a.resetPasswordSent);
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
      resetCaptchaState();
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlightRef.current || busy) return;
    setErrorMsg(null);
    if (newPassword.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    submitInFlightRef.current = true;
    setBusy(true);
    try {
      const res = await updateAccountPassword(newPassword);
      if (!res.ok) setErrorMsg(res.error || a.errorGeneric);
      else setNewPassword("");
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
    }
  };

  const confirmedDisplayName = consumerProfile.display_name?.trim() || "";
  const hasSavedDisplayName = confirmedDisplayName.length > 0;
  const canSaveProfile = canSaveDisplayNameDraft({
    savedDisplayName: confirmedDisplayName,
    draft: profileState.draft,
    saving: profileState.saving,
  });

  const handleStartEditProfile = () => {
    setProfileState({
      mode: "edit",
      draft: confirmedDisplayName,
      saving: false,
      error: null,
    });
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        displayNameInputRef.current?.focus();
      });
    }
  };

  const handleCancelEditProfile = () => {
    if (profileState.saving) return;
    setProfileState(cancelDisplayNameEdit(confirmedDisplayName));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveProfile) return;
    setProfileState((prev) => ({ ...prev, saving: true, error: null }));
    const res = await saveDisplayName(profileState.draft);
    setProfileState((prev) => applyDisplayNameSaveResult(prev, res));
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await deleteAccountAndData();
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else {
        setDeleteConfirmOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const syncBadge = (() => {
    if (authMode !== "authenticated") {
      return {
        label: a.guestLocalPill,
        cls: "bg-[#FFF7E8] text-[#667085] border-[#003D2B]/12",
        icon: <Cloud className="h-3 w-3 text-[#667085]" />,
      };
    }
    if (syncStatus === "syncing" || syncStatus === "pending") {
      return {
        label: a.syncSaving,
        cls: "bg-[#FFF7E8] text-[#003D2B] border-[#FF6500]/30",
        icon: <Loader2 className="h-3 w-3 animate-spin text-[#FF6500]" />,
      };
    }
    if (syncStatus === "offline") {
      return {
        label: a.syncOffline(pendingSyncCount),
        cls: "bg-[#FFC400]/35 text-[#003D2B] border-[#FFC400]",
        icon: <CloudOff className="h-3 w-3 text-[#003D2B]" />,
      };
    }
    if (syncStatus === "error") {
      return {
        label: a.syncRetryRequired,
        cls: "bg-amber-50 text-amber-900 border-amber-200",
        icon: <CloudOff className="h-3 w-3 text-amber-700" />,
      };
    }
    return {
      label: a.syncSaved,
      cls: "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15",
      icon: <CheckCircle2 className="h-3 w-3 text-[#003D2B]" />,
    };
  })();

  const accountBadgeLabel =
    authMode === "authenticated" ? a.signedInBadge : a.guestBadge;

  return (
    <section
      id="account"
      className="scroll-mt-20 rounded-3xl bg-white p-4 border border-[#003D2B]/10 shadow-xs space-y-3"
    >
      {/* Header Row: Account Status + Live Sync Status Pill */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
              authMode === "authenticated"
                ? "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15"
                : "bg-[#FFF7E8] text-[#FF6500] border-[#FF6500]/20"
            }`}
          >
            {authMode === "authenticated" ? (
              <UserCheck className="h-5 w-5" />
            ) : (
              <UserRound className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-sm font-extrabold text-[#003D2B]">{a.cardTitle}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                  authMode === "authenticated"
                    ? "bg-[#003D2B] text-[#FFC400]"
                    : "bg-[#E8F3EC] text-[#003D2B]"
                }`}
              >
                {accountBadgeLabel}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#667085] leading-snug line-clamp-2">
              {authMode === "authenticated" && authUser?.email
                ? a.signedInSubtitle(authUser.email)
                : a.guestSubtitle}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-extrabold whitespace-nowrap ${syncBadge.cls}`}
        >
          {syncBadge.icon}
          <span>{syncBadge.label}</span>
        </span>
      </div>

      {/* Password Recovery Banner when arriving from reset link */}
      {isPasswordRecovery && (
        <form
          onSubmit={handleUpdatePassword}
          className="rounded-2xl bg-[#FFF7E8] border border-[#FF6500]/30 p-3 space-y-2.5"
        >
          <p className="text-xs font-extrabold text-[#003D2B] flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-[#FF6500]" />
            {a.recoveryPromptTitle}
          </p>
          <input
            id="account-new-password"
            name="new_password"
            type="password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={a.passwordPlaceholder}
            aria-label={a.newPasswordLabel}
            className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[40px] rounded-xl px-3 py-2 text-xs font-extrabold btn-tactile-orange disabled:opacity-50"
          >
            {a.updatePasswordCta}
          </button>
        </form>
      )}

      {notice && (
        <div className="rounded-2xl bg-[#E8F3EC] border border-[#003D2B]/15 px-3 py-2 text-xs font-bold text-[#003D2B]">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Signed-In Customer Profile & Account Controls */}
      {authMode === "authenticated" ? (
        <div className="space-y-3 pt-1">
          {profileState.mode === "view" && hasSavedDisplayName ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold text-[#003D2B]">
                {a.displayNameLabel}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FFF7E8]/65 border border-[#003D2B]/12 px-3.5 py-2.5">
                <p
                  data-testid="consumer-display-name-readonly"
                  className="min-w-0 flex-1 truncate text-sm font-extrabold text-[#003D2B]"
                >
                  {confirmedDisplayName}
                </p>
                <button
                  type="button"
                  onClick={handleStartEditProfile}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-white border border-[#003D2B]/15 px-3 py-1.5 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6500] active:scale-95 transition-all"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#FF6500]" />
                  <span>{a.editProfileCta}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-2">
              <label
                htmlFor="consumer-display-name"
                className="block text-[11px] font-extrabold text-[#003D2B]"
              >
                {a.displayNameLabel}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={displayNameInputRef}
                  id="consumer-display-name"
                  name="display_name"
                  type="text"
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  value={profileState.draft}
                  disabled={profileState.saving}
                  onChange={(e) =>
                    setProfileState((prev) => ({
                      ...prev,
                      draft: e.target.value,
                      error: null,
                    }))
                  }
                  placeholder={a.displayNamePlaceholder}
                  aria-invalid={profileState.error ? "true" : "false"}
                  className="flex-1 min-w-0 rounded-xl bg-[#FFF7E8]/60 border border-[#003D2B]/15 px-3 py-2.5 text-xs font-medium text-[#202520] focus:border-[#FF6500] focus:outline-none disabled:opacity-60"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    disabled={!canSaveProfile}
                    className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
                  >
                    {profileState.saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{profileState.saving ? a.savingProfileCta : a.saveProfileCta}</span>
                  </button>
                  {hasSavedDisplayName && (
                    <button
                      type="button"
                      disabled={profileState.saving}
                      onClick={handleCancelEditProfile}
                      className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-white border border-[#003D2B]/15 px-3.5 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500] disabled:opacity-50"
                    >
                      {a.cancelEditCta}
                    </button>
                  )}
                </div>
              </div>
              {profileState.error && (
                <p
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] font-bold text-red-700"
                >
                  {profileState.error}
                </p>
              )}
            </form>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {syncStatus === "error" && (
              <button
                type="button"
                onClick={() => void syncNow()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-extrabold text-amber-900"
              >
                <RefreshCw className="h-3.5 w-3.5 text-amber-700" />
                {a.syncRetryCta}
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOutAccount()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white border border-[#003D2B]/15 px-3.5 py-2 text-xs font-extrabold text-[#003D2B] hover:border-[#FF6500]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#FF6500]" />
              {a.signOutCta}
            </button>
          </div>

          <p className="text-[11px] text-[#667085] leading-relaxed">{a.switchAccountHint}</p>

          {/* Account Deletion with Explicit Confirmation */}
          <div className="pt-2 border-t border-[#003D2B]/8">
            {!deleteConfirmOpen ? (
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-extrabold text-red-700 hover:underline"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {a.deleteAccountCta}
              </button>
            ) : (
              <div className="rounded-2xl bg-red-50 border border-red-200 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-red-800 flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  {a.deleteAccountConfirmTitle}
                </p>
                <p className="text-[11px] text-red-700/90 leading-relaxed">
                  {a.deleteAccountConfirmBody}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDeleteConfirmOpen(false)}
                    className="flex-1 min-h-[40px] rounded-xl bg-white border border-red-200 px-3 py-2 text-xs font-extrabold text-[#003D2B]"
                  >
                    {t.personalization.clearPersonalizationCancelCta}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteAccount()}
                    className="flex-1 min-h-[40px] rounded-xl bg-red-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                  >
                    {a.deleteAccountConfirmCta}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Guest Actions: Simple Sign In / Create Account to unlock automatic cloud sync & rewards */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAuthPanelOpen((prev) => !prev);
                setErrorMsg(null);
                setNotice(null);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>{authPanelOpen ? a.closeAuthCta : a.openAuthCta}</span>
            </button>
          </div>

          {authPanelOpen && (
            <div className="rounded-2xl bg-[#FFF7E8]/80 border border-[#003D2B]/12 p-3.5 space-y-3">
              {/* 3 Clean Auth Tabs: Sign In | Create Account | Magic Link */}
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#E8F3EC] p-1">
                {(
                  [
                    { id: "signin", label: a.tabSignIn },
                    { id: "signup", label: a.tabSignUp },
                    { id: "magic", label: a.tabMagicLink },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setAuthTab(tab.id);
                      setErrorMsg(null);
                      setNotice(null);
                      setCaptchaToken(null);
                      setCaptchaStatus("idle");
                    }}
                    className={`min-h-[36px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-all ${
                      authTab === tab.id
                        ? "bg-white text-[#003D2B] shadow-xs"
                        : "text-[#003D2B]/70"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {authTab === "signin" && (
                <form onSubmit={handleSignIn} className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="auth-signin-email"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.emailLabel}
                    </label>
                    <input
                      id="auth-signin-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={a.emailPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-signin-password"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.passwordLabel}
                    </label>
                    <input
                      id="auth-signin-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={a.passwordPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <TurnstileWidget
                    action="signin"
                    resetKey={turnstileResetKey}
                    onToken={setCaptchaToken}
                    onStatusChange={setCaptchaStatus}
                    expiredMessage={a.errorCaptchaExpired}
                    errorMessage={a.errorCaptchaFailed}
                    retryLabel={a.retryCaptchaCta}
                  />
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForgotPassword()}
                      className="text-[11px] font-extrabold text-[#FF6500] hover:underline"
                    >
                      {a.forgotPasswordCta}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-forest disabled:opacity-50"
                    >
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {a.signInCta}
                    </button>
                  </div>
                </form>
              )}

              {authTab === "signup" && (
                <form onSubmit={handleSignUp} className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="auth-signup-name"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.displayNameLabel}
                    </label>
                    <input
                      id="auth-signup-name"
                      name="display_name"
                      type="text"
                      maxLength={MAX_DISPLAY_NAME_LENGTH}
                      value={signUpDisplayName}
                      onChange={(e) => setSignUpDisplayName(e.target.value)}
                      placeholder={a.displayNamePlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-signup-email"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.emailLabel}
                    </label>
                    <input
                      id="auth-signup-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={a.emailPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-signup-password"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.passwordLabel}
                    </label>
                    <input
                      id="auth-signup-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={a.passwordPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <TurnstileWidget
                    action="signup"
                    resetKey={turnstileResetKey}
                    onToken={setCaptchaToken}
                    onStatusChange={setCaptchaStatus}
                    expiredMessage={a.errorCaptchaExpired}
                    errorMessage={a.errorCaptchaFailed}
                    retryLabel={a.retryCaptchaCta}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-orange disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {a.signUpCta}
                  </button>
                </form>
              )}

              {authTab === "magic" && (
                <form onSubmit={handleMagicLink} noValidate className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="auth-magic-email"
                      className="block text-[11px] font-extrabold text-[#003D2B] mb-1"
                    >
                      {a.emailLabel}
                    </label>
                    <input
                      id="auth-magic-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={busy}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder={a.emailPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none disabled:opacity-60"
                    />
                  </div>
                  <TurnstileWidget
                    action="magic_link"
                    resetKey={turnstileResetKey}
                    onToken={setCaptchaToken}
                    onStatusChange={setCaptchaStatus}
                    expiredMessage={a.errorCaptchaExpired}
                    errorMessage={a.errorCaptchaFailed}
                    retryLabel={a.retryCaptchaCta}
                  />
                  <button
                    type="submit"
                    disabled={!magicLinkState.canSubmit}
                    aria-disabled={!magicLinkState.canSubmit}
                    aria-describedby={magicLinkHelperText ? "magic-link-submit-hint" : undefined}
                    data-testid="send-magic-link-btn"
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-forest disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Mail className="h-3.5 w-3.5 text-[#FFC400]" />
                    )}
                    <span>{busy ? a.magicLinkSendingCta : a.magicLinkCta}</span>
                  </button>
                  {magicLinkHelperText && (
                    <p
                      id="magic-link-submit-hint"
                      aria-live="polite"
                      className="text-[11px] font-semibold text-[#667085] leading-snug"
                    >
                      {magicLinkHelperText}
                    </p>
                  )}
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
