"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { isTurnstileConfigured } from "@/lib/turnstile";

type AuthTab = "signin" | "signup" | "magic";

export function AccountSyncSection() {
  const {
    t,
    authMode,
    authUser,
    consumerProfile,
    syncStatus,
    pendingSyncCount,
    isPasswordRecovery,
    updateConsumerProfile,
    syncNow,
    enableGuestCloudSync,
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
  const [guestSyncPanelOpen, setGuestSyncPanelOpen] = useState(false);
  const [authTab, setAuthTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayNameInput, setDisplayNameInput] = useState(consumerProfile.display_name || "");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [guestCaptchaToken, setGuestCaptchaToken] = useState<string | null>(null);
  const [guestTurnstileResetKey, setGuestTurnstileResetKey] = useState(0);
  const turnstileEnabled = isTurnstileConfigured();

  useEffect(() => {
    setDisplayNameInput(consumerProfile.display_name || "");
  }, [consumerProfile.display_name]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "confirmed") {
      setNotice(a.authConfirmedNotice);
    }
  }, [a.authConfirmedNotice]);

  const validateEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const handleEnableGuestCloudSync = async () => {
    setErrorMsg(null);
    setNotice(null);
    if (turnstileEnabled && !guestCaptchaToken) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await enableGuestCloudSync(guestCaptchaToken ?? undefined);
      if (res.ok) {
        setNotice(a.guestSyncSuccessNotice);
        setGuestSyncPanelOpen(false);
      } else {
        setErrorMsg(res.error || a.errorGeneric);
      }
    } finally {
      setBusy(false);
      if (turnstileEnabled) setGuestTurnstileResetKey((k) => k + 1);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!validateEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (password.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    if (turnstileEnabled && !captchaToken) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await signInWithEmail({
        email,
        password,
        captchaToken: captchaToken ?? undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else {
        setPassword("");
        setAuthPanelOpen(false);
      }
    } finally {
      setBusy(false);
      if (turnstileEnabled) setTurnstileResetKey((k) => k + 1);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!validateEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (password.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    if (turnstileEnabled && !captchaToken) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await signUpWithEmail({
        email,
        password,
        displayName: displayNameInput || undefined,
        captchaToken: captchaToken ?? undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.error || a.errorGeneric);
      } else if (res.needsEmailConfirm) {
        setNotice(res.upgraded ? a.upgradeConfirmSent : a.signUpConfirmSent);
        setPassword("");
      } else {
        setPassword("");
        setAuthPanelOpen(false);
      }
    } finally {
      setBusy(false);
      if (turnstileEnabled) setTurnstileResetKey((k) => k + 1);
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!validateEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (turnstileEnabled && !captchaToken) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await sendMagicLink(email, captchaToken ?? undefined);
      if (!res.ok) setErrorMsg(res.error || a.errorGeneric);
      else setNotice(a.magicLinkSent);
    } finally {
      setBusy(false);
      if (turnstileEnabled) setTurnstileResetKey((k) => k + 1);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setNotice(null);
    if (!validateEmail(email)) {
      setErrorMsg(a.errorInvalidEmail);
      return;
    }
    if (turnstileEnabled && !captchaToken) {
      setErrorMsg(a.errorCaptchaRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await sendPasswordReset(email, captchaToken ?? undefined);
      if (!res.ok) setErrorMsg(res.error || a.errorGeneric);
      else setNotice(a.resetPasswordSent);
    } finally {
      setBusy(false);
      if (turnstileEnabled) setTurnstileResetKey((k) => k + 1);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword.length < 8) {
      setErrorMsg(a.errorShortPassword);
      return;
    }
    setBusy(true);
    try {
      const res = await updateAccountPassword(newPassword);
      if (!res.ok) setErrorMsg(res.error || a.errorGeneric);
      else setNewPassword("");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateConsumerProfile({ displayName: displayNameInput });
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
    if (syncStatus === "syncing") {
      return {
        label: a.syncSyncing,
        cls: "bg-[#FFF7E8] text-[#003D2B] border-[#FF6500]/30",
        icon: <Loader2 className="h-3 w-3 animate-spin text-[#FF6500]" />,
      };
    }
    if (syncStatus === "synced") {
      return {
        label: a.syncSynced,
        cls: "bg-[#E8F3EC] text-[#003D2B] border-[#003D2B]/15",
        icon: <CheckCircle2 className="h-3 w-3 text-[#003D2B]" />,
      };
    }
    if (syncStatus === "offline") {
      return {
        label: a.syncOffline(pendingSyncCount),
        cls: "bg-[#FFC400]/35 text-[#003D2B] border-[#FFC400]",
        icon: <CloudOff className="h-3 w-3 text-[#003D2B]" />,
      };
    }
    if (syncStatus === "pending") {
      return {
        label: a.syncPending(pendingSyncCount),
        cls: "bg-[#FFF7E8] text-[#003D2B] border-[#FF6500]/25",
        icon: <Cloud className="h-3 w-3 text-[#FF6500]" />,
      };
    }
    if (syncStatus === "error") {
      return {
        label: a.syncError,
        cls: "bg-amber-50 text-amber-900 border-amber-200",
        icon: <CloudOff className="h-3 w-3 text-amber-700" />,
      };
    }
    return {
      label: a.syncLocalOnly,
      cls: "bg-[#FFF7E8] text-[#667085] border-[#003D2B]/12",
      icon: <Cloud className="h-3 w-3 text-[#667085]" />,
    };
  })();

  const accountBadgeLabel =
    authMode === "authenticated"
      ? a.signedInBadge
      : authMode === "guest_anonymous"
      ? a.guestSyncedBadge
      : a.guestBadge;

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
                : authMode === "guest_anonymous"
                ? a.guestSyncedSubtitle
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
          <form onSubmit={handleSaveProfile} className="space-y-2">
            <label
              htmlFor="consumer-display-name"
              className="block text-[11px] font-extrabold text-[#003D2B]"
            >
              {a.displayNameLabel}
            </label>
            <div className="flex gap-2">
              <input
                id="consumer-display-name"
                name="display_name"
                type="text"
                maxLength={80}
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder={a.displayNamePlaceholder}
                className="flex-1 min-w-0 rounded-xl bg-[#FFF7E8]/60 border border-[#003D2B]/15 px-3 py-2 text-xs font-medium text-[#202520] focus:border-[#FF6500] focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[40px] shrink-0 rounded-xl bg-[#003D2B] px-3.5 py-2 text-xs font-extrabold text-white active:scale-95 transition-transform"
              >
                {a.saveProfileCta}
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            {(pendingSyncCount > 0 || syncStatus === "error") && (
              <button
                type="button"
                onClick={() => void syncNow()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFF7E8] border border-[#FF6500]/25 px-3 py-2 text-xs font-extrabold text-[#003D2B]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#FF6500]" />
                {a.syncNowCta}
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
        /* Guest Actions: Friction-Free Optional Sign-In / Guest-to-Permanent Upgrade */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAuthPanelOpen((prev) => !prev);
                setGuestSyncPanelOpen(false);
                setErrorMsg(null);
                setNotice(null);
                if (authMode === "guest_anonymous") setAuthTab("signup");
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold btn-tactile-orange"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>
                {authPanelOpen
                  ? a.closeAuthCta
                  : authMode === "guest_anonymous"
                  ? a.upgradeGuestCta
                  : a.openAuthCta}
              </span>
            </button>

            {authMode === "guest_local" && (
              <button
                type="button"
                onClick={() => {
                  setGuestSyncPanelOpen((prev) => !prev);
                  setAuthPanelOpen(false);
                  setErrorMsg(null);
                  setNotice(null);
                  setGuestCaptchaToken(null);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#E8F3EC] px-3.5 py-2 text-xs font-extrabold text-[#003D2B] active:scale-95 transition-transform"
              >
                <Cloud className="h-3.5 w-3.5 text-[#003D2B]" />
                <span>{guestSyncPanelOpen ? a.closeAuthCta : a.enableGuestSyncCta}</span>
              </button>
            )}

            {authMode === "guest_anonymous" && pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={() => void syncNow()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#003D2B]/15 bg-[#FFF7E8] px-3.5 py-2 text-xs font-extrabold text-[#003D2B]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#FF6500]" />
                {a.syncNowCta}
              </button>
            )}
          </div>

          {authMode === "guest_anonymous" && (
            <p className="rounded-xl bg-[#FFF7E8] border border-[#FF6500]/20 px-3 py-2 text-[11px] font-medium text-[#667085] leading-relaxed">
              {a.guestRecoveryWarning}
            </p>
          )}

          {authMode === "guest_local" && guestSyncPanelOpen && (
            <div className="rounded-2xl bg-[#FFF7E8]/80 border border-[#003D2B]/12 p-3.5 space-y-2.5">
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-[#003D2B] flex items-center gap-1.5">
                  <Cloud className="h-3.5 w-3.5 text-[#FF6500]" />
                  {a.enableGuestSyncTitle}
                </p>
                <p className="text-[11px] text-[#667085] leading-relaxed">
                  {a.enableGuestSyncBody}
                </p>
              </div>
              <p className="rounded-xl bg-white/80 border border-[#003D2B]/10 px-2.5 py-2 text-[11px] font-medium text-[#667085] leading-relaxed">
                {a.guestRecoveryWarning}
              </p>
              <TurnstileWidget
                action="anon_signin"
                resetKey={guestTurnstileResetKey}
                onToken={setGuestCaptchaToken}
                expiredMessage={a.errorCaptchaExpired}
                errorMessage={a.errorCaptchaFailed}
                retryLabel={a.retryCaptchaCta}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEnableGuestCloudSync()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-forest disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Cloud className="h-3.5 w-3.5 text-[#FFC400]" />
                )}
                {a.enableGuestSyncConfirmCta}
              </button>
            </div>
          )}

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
                      maxLength={80}
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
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
                    {authMode === "guest_anonymous" ? a.upgradeAccountCta : a.signUpCta}
                  </button>
                </form>
              )}

              {authTab === "magic" && (
                <form onSubmit={handleMagicLink} className="space-y-2.5">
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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={a.emailPlaceholder}
                      className="w-full rounded-xl bg-white border border-[#003D2B]/15 px-3 py-2.5 text-xs text-[#202520] focus:border-[#FF6500] focus:outline-none"
                    />
                  </div>
                  <TurnstileWidget
                    action="magic_link"
                    resetKey={turnstileResetKey}
                    onToken={setCaptchaToken}
                    expiredMessage={a.errorCaptchaExpired}
                    errorMessage={a.errorCaptchaFailed}
                    retryLabel={a.retryCaptchaCta}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold btn-tactile-forest disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5 text-[#FFC400]" />}
                    {a.magicLinkCta}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
