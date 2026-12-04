"use client";

import { useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export function AdminTotp({ accountId, button }: { accountId: string; button: string }) {
  const [factor, setFactor] = useState<{ id: string; secret?: string } | null>(null);
  const [offerEnrollment, setOfferEnrollment] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inProgress = useRef(false);

  async function useMfa(action: "find" | "enroll" | "verify" | "cancel") {
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const session = await supabase?.auth.getSession();
      if (!supabase || session?.data.session?.user.id !== accountId) throw new Error("Session changed");
      const mfa = supabase.auth.mfa;
      if (action === "find") {
        const { data, error } = await mfa.listFactors();
        if (error) throw error;
        const verified = data.totp.find((item) => item.status === "verified");
        if (verified) setFactor({ id: verified.id });
        else setOfferEnrollment(true);
      } else if (action === "enroll") {
        const { data, error } = await mfa.enroll({ factorType: "totp", issuer: "Hi!Town" });
        if (error) throw error;
        setFactor({ id: data.id, secret: data.totp.secret });
        setOfferEnrollment(false);
      } else if (action === "verify" && factor) {
        const { error } = await mfa.challengeAndVerify({ factorId: factor.id, code });
        if (error) throw error;
        setFactor(null);
      } else if (action === "cancel" && factor?.secret) {
        const { error } = await mfa.unenroll({ factorId: factor.id });
        if (error) throw error;
        setFactor(null);
      }
    } catch {
      setError("Authenticator verification could not be completed. Check your session and try again.");
    } finally {
      if (action === "verify") setCode("");
      setBusy(false);
      inProgress.current = false;
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-[#003D2B]/15 bg-[#EDF4ED] p-4">
      <h3 className="font-bold text-[#003D2B]">Verify with an authenticator app to make changes</h3>
      <p className="text-sm">Write access requires a recent authenticator code from your Hi!Town account.</p>
      {!factor && <button type="button" className={button} disabled={busy}
        onClick={() => void useMfa(offerEnrollment ? "enroll" : "find")}>
        {offerEnrollment ? "Set up an authenticator" : "Verify administrator session"}
      </button>}
      {factor?.secret && (
        <div className="space-y-2">
          <p className="text-sm">Add a time-based entry for Hi!Town in your authenticator app with this setup key.</p>
          <code className="block break-all rounded bg-white px-3 py-2">{factor.secret}</code>
          <button type="button" className={button} disabled={busy} onClick={() => void useMfa("cancel")}>Cancel setup</button>
        </div>
      )}
      {factor && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault();
          void useMfa("verify");
        }}>
          <label className="grid gap-1 text-sm font-bold">
            Six-digit code
            <input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required
              className="min-h-10 w-36 rounded-lg border border-[#003D2B]/25 bg-white px-3 font-mono"
              value={code} onChange={(event) => setCode(event.target.value)} />
          </label>
          <button type="submit" className={button} disabled={busy}>Verify code</button>
        </form>
      )}
      {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
    </section>
  );
}
