"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { AiSettingsHistory, AiSettingsView } from "@/lib/ai/admin-settings";
import type { AiRuntimeSettings, AiSetting, RuntimeQuotas } from "@/lib/ai/runtime-settings-schema";
import { AdminTotp } from "./AdminTotp";
import type { AdminAiRequest } from "./use-admin-ai-overview";

const labels: Record<AiSetting, string> = {
  publicEnabled: "Public AI",
  controlledTesting: "Controlled testing",
  modelPaused: "Pause model execution",
  provider: "Provider",
  model: "Model",
  userDailyLimit: "Model admissions per account",
  globalDailyLimit: "Global model admissions",
  directUserDailyLimit: "Direct admissions per account",
  directGlobalDailyLimit: "Global direct admissions",
  globalDailyTokenLimit: "Global tokens",
  globalDailySpendCapUsd: "Global estimated spend (USD)",
};
const quotas: (keyof RuntimeQuotas)[] = [
  "userDailyLimit", "globalDailyLimit", "directUserDailyLimit", "directGlobalDailyLimit",
  "globalDailyTokenLimit", "globalDailySpendCapUsd",
];
const editableFlags = ["publicEnabled", "controlledTesting", "modelPaused"] as const;
const card = "space-y-4 rounded-2xl border border-[#003D2B]/10 bg-[#FFFEFA] p-4 shadow-sm sm:p-5";
const button = "min-h-10 rounded-xl border border-[#003D2B]/20 bg-white px-4 text-sm font-bold text-[#003D2B] hover:bg-[#EDF4ED] disabled:opacity-50";
const primary = "min-h-10 rounded-xl bg-[#003D2B] px-4 text-sm font-bold text-white hover:bg-[#075942] disabled:opacity-50";
const input = "min-h-10 w-full rounded-lg border border-[#003D2B]/20 bg-white px-3 tabular-nums";
const subtle = "text-sm text-[#43564B]";
const dtf = new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "medium" });
const number = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 });

const messages: Record<string, string> = {
  MFA_REQUIRED: "Verify a fresh authenticator code before saving.",
  STALE_REVISION: "The configuration changed in another session. Refresh and review the new values.",
  DEPLOYMENT_CEILING: "A proposed value exceeds a deployment-approved maximum.",
  PUBLIC_ACTIVATION_BLOCKED: "This deployment does not permit public AI activation.",
  UNSUPPORTED_MODEL: "Choose an approved provider and model.",
  PROVIDER_CREDENTIALS_MISSING: "The selected provider has no configured credentials.",
  MODEL_PRICING_UNAVAILABLE: "The selected model has no approved pricing.",
  NO_CHANGES: "Change at least one setting.",
  INVALID_SETTINGS: "Check the limits and enter a concise change reason without credentials.",
  RATE_LIMITED: "Too many attempts. Wait a minute before retrying.",
  UNKNOWN_REVISION: "This revision is unavailable for rollback.",
};
const pauseLabels = {
  deployment: "Paused by the deployment emergency stop",
  runtime: "Paused by the platform administrator",
  unavailable: "Paused because configuration is unavailable or invalid",
};

const changed = (old: AiRuntimeSettings | null, proposed: AiRuntimeSettings) =>
  (Object.keys(labels) as AiSetting[]).filter((key) => old?.[key] !== proposed[key]);

function viewValue(value: AiRuntimeSettings[AiSetting] | undefined, key: AiSetting) {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return key === "modelPaused" ? value ? "Paused" : "Running" : value ? "Enabled" : "Disabled";
  if (typeof value === "number") return number.format(value);
  return value;
}

function Changes({ old, proposed }: { old: AiRuntimeSettings | null; proposed: AiRuntimeSettings }) {
  const keys = changed(old, proposed);
  return keys.length ? (
    <dl className="grid gap-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
      {keys.map((key) => (
        <div key={key} className="min-w-0 rounded-lg bg-[#EDF4ED] p-2.5">
          <dt className="font-bold text-[#003D2B]">{labels[key]}</dt>
          <dd className="break-words">{viewValue(old?.[key], key)} → {viewValue(proposed[key], key)}</dd>
        </div>
      ))}
    </dl>
  ) : <p className={subtle}>These revisions contain the same settings.</p>;
}

function Quotas({ view, draft, onChange }: {
  view: AiSettingsView; draft: AiRuntimeSettings;
  onChange: (key: keyof RuntimeQuotas, value: number) => void;
}) {
  const used: Partial<RuntimeQuotas> = {
    globalDailyLimit: view.counts.model, directGlobalDailyLimit: view.counts.direct,
    globalDailyTokenLimit: view.budget.counted.tokens, globalDailySpendCapUsd: view.budget.counted.costUsd,
  };
  return (
    <section className={card}>
      <h3 className="font-bold text-[#003D2B]">Daily allowances</h3>
      <p className={subtle}>Usage for {view.quotaDay} UTC. The quota resets at 8:00 AM Malaysia time.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {quotas.map((key) => (
          <div key={key} className="min-w-0 space-y-2 rounded-xl bg-[#EDF4ED] p-3">
            <label className="grid gap-1.5 text-sm font-bold text-[#003D2B]">
              {labels[key]}
              <input type="number" className={input} min={key === "globalDailySpendCapUsd" ? 0.000001 : 1}
                max={view.policy.ceilings[key]} step={key === "globalDailySpendCapUsd" ? 0.000001 : 1}
                value={Number.isFinite(draft[key]) ? draft[key] : ""} required
                onChange={(event) => onChange(key, event.currentTarget.valueAsNumber)} />
            </label>
            <p className="text-xs">
              Effective {number.format(view.effective[key])} · Maximum {number.format(view.policy.ceilings[key])}
            </p>
            {used[key] !== undefined && (
              <p className="text-xs">
                Used {number.format(used[key])} · Remaining {number.format(Math.max(0,
                  key === "globalDailySpendCapUsd" ? view.budget.remaining.costUsd : view.effective[key] - used[key]))}
              </p>
            )}
            {used[key] !== undefined && used[key] > draft[key] && (
              <p className="text-xs font-semibold text-[#8B3400]">Counted usage exceeds this proposed limit. Further admissions are blocked by this limit until headroom is available.</p>
            )}
          </div>
        ))}
      </div>
      <p className={subtle}>Token and spend exposure include recorded reservations and retained holds. Lowering a cap preserves existing usage and reservations.</p>
    </section>
  );
}

function Review({ view, proposed, rollback, reason, setReason, onSubmit, onCancel, busy }: {
  view: AiSettingsView; proposed: AiRuntimeSettings; rollback: number | undefined;
  reason: string; setReason: (value: string) => void; onSubmit: () => void; onCancel: () => void; busy: boolean;
}) {
  if (!view.row) return null;
  const current = view.row.settings;
  const increasesAvailability = (!view.effective.publicEnabled && proposed.publicEnabled) ||
    (!current.controlledTesting && proposed.controlledTesting) ||
    (current.modelPaused && !proposed.modelPaused) || current.model !== proposed.model ||
    current.provider !== proposed.provider || quotas.some((key) => proposed[key] > current[key]);
  return (
    <form className={card} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <h3 className="font-bold text-[#003D2B]">{rollback ? `Review rollback to revision ${rollback}` : "Review settings change"}</h3>
      <p className={subtle}>Current revision {view.row.revision}. Each successful change creates a new audited revision.</p>
      <Changes old={current} proposed={proposed} />
      {increasesAvailability && (
        <p className="rounded-lg bg-[#FFF1DA] p-3 text-sm font-semibold text-[#843600]">
          This change may increase model availability or estimated spending exposure. Review the effective deployment limits before confirming.
        </p>
      )}
      <label className="grid gap-1.5 text-sm font-bold">
        Change reason
        <input className={input} required minLength={5} maxLength={160} value={reason}
          onChange={(event) => setReason(event.target.value)} placeholder="Why is this change needed?" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={primary} type="submit" disabled={busy || !view.canWrite}>{rollback ? "Confirm rollback" : "Confirm and save"}</button>
        <button className={button} type="button" disabled={busy} onClick={onCancel}>Back</button>
      </div>
    </form>
  );
}

export function AiSettingsPanel({ request, accountId, tab, onApplied }: {
  request: AdminAiRequest; accountId: string; tab: "settings" | "history"; onApplied: () => void;
}) {
  const [view, setView] = useState<AiSettingsView | null>(null);
  const [draft, setDraft] = useState<AiRuntimeSettings | null>(null);
  const [history, setHistory] = useState<AiSettingsHistory | null>(null);
  const [cursors, setCursors] = useState<number[]>([]);
  const [reload, setReload] = useState(0);
  const [review, setReview] = useState<{ settings: AiRuntimeSettings; rollback?: number } | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const before = cursors.at(-1);

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const response = await request("settings", { signal: abort.signal });
        if (!response.ok) throw new Error("Settings unavailable");
        const result: AiSettingsView = await response.json();
        if (!abort.signal.aborted) {
          setView(result);
          setDraft(result.row?.settings ?? null);
        }
      } catch {
        if (!abort.signal.aborted) setError("Settings are unavailable. Refresh to try again.");
      }
    })();
    return () => abort.abort();
  }, [request, reload]);

  useEffect(() => {
    if (tab !== "history") return;
    const abort = new AbortController();
    void (async () => {
      try {
        const response = await request(`settings/history${before === undefined ? "" : `?before=${before}`}`, { signal: abort.signal });
        if (!response.ok) throw new Error("History unavailable");
        const result: AiSettingsHistory = await response.json();
        if (!abort.signal.aborted) setHistory(result);
      } catch {
        if (!abort.signal.aborted) setError("History is unavailable. Refresh to try again.");
      }
    })();
    return () => abort.abort();
  }, [request, tab, before, reload]);

  const refresh = () => {
    setReview(null);
    setReason("");
    setError("");
    setReload((value) => value + 1);
  };

  async function save() {
    if (!view?.row || !review || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await request(review.rollback ? "settings/rollback" : "settings", {
        method: review.rollback ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: view.row.revision, reason,
          ...(review.rollback ? { restoreRevision: review.rollback } : { settings: review.settings }),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(messages[result.error] || "The settings request could not be completed.");
        if (result.error === "MFA_REQUIRED") setView({ ...view, canWrite: false });
        return;
      }
      setMessage(`Saved revision ${result.revision}.`);
      setCursors([]);
      refresh();
      onApplied();
    } catch {
      setError("The result could not be confirmed. Refresh to check the active revision before retrying.");
    } finally {
      setSaving(false);
    }
  }

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-extrabold text-[#003D2B]">{tab === "settings" ? "AI settings" : "Settings history"}</h2>
      <button className={button} type="button" onClick={refresh} disabled={saving}>Refresh</button>
    </div>
  );
  let panel: ReactNode = <p className={subtle}>Loading settings…</p>;
  if (view && !view.policy.runtimeEnabled) panel = <p>Runtime settings are disabled by this deployment.</p>;
  if (view?.policy.runtimeEnabled && !view.row) panel = <p>Runtime configuration is unavailable. Model execution is paused.</p>;
  if (view?.row && draft) {
    const { policy, effective, models } = view;
    const selected = models.find((model) => model.provider === draft.provider && model.model === draft.model);
    panel = (
      <>
        <section className={card}>
          <h3 className="font-bold text-[#003D2B]">Active revision {view.row.revision}</h3>
          <p className={subtle}>Updated {dtf.format(new Date(view.row.updated_at))} MYT</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <span>Public AI {effective.publicEnabled ? "enabled" : "disabled"}</span>
            <span>Controlled testing {effective.controlledTesting ? "enabled" : "disabled"}</span>
            <span>{effective.pauseReason ? pauseLabels[effective.pauseReason] : "Model execution available"}</span>
          </div>
          {!policy.publicAllowed && <p className={subtle}>Deployment policy blocks public activation.</p>}
          <p className={subtle}>Effective provider and model {effective.provider ?? "—"} / {effective.model ?? "—"}</p>
        </section>
        {!view.canWrite && <AdminTotp accountId={accountId} button={button} />}
        {review ? (
          <Review view={view} proposed={review.settings} rollback={review.rollback} reason={reason} setReason={setReason}
            onSubmit={() => void save()} onCancel={() => { setReview(null); setReason(""); }} busy={saving} />
        ) : tab === "settings" ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); setReview({ settings: draft }); }}>
            <fieldset disabled={!view.canWrite} className="space-y-4 disabled:opacity-70">
              <section className={card}>
                <h3 className="font-bold text-[#003D2B]">Access and activation</h3>
                <div className="grid gap-3 sm:grid-cols-3">
                  {editableFlags.map((key) => (
                    <label key={key} className={`flex min-h-12 items-center gap-2 rounded-xl p-3 text-sm font-bold ${
                      key === "modelPaused" ? "border border-[#FF6500]/35 bg-[#FFF1DA]" : "bg-[#EDF4ED]"
                    }`}>
                      <input type="checkbox" className="h-4 w-4 accent-[#003D2B]" checked={draft[key]}
                        disabled={key === "publicEnabled" && !policy.publicAllowed && !draft.publicEnabled}
                        onChange={(event) => setDraft({ ...draft, [key]: event.currentTarget.checked })} />
                      {labels[key]}
                    </label>
                  ))}
                </div>
                <p className={subtle}>Pausing blocks new model work and promotion. A provider call already dispatched can finish and reconcile. Eligible direct catalog actions remain available.</p>
              </section>
              <section className={card}>
                <h3 className="font-bold text-[#003D2B]">Provider configuration</h3>
                <label className="grid max-w-md gap-1.5 text-sm font-bold">
                  Approved provider and model
                  <select className={input} value={`${draft.provider}:${draft.model}`} onChange={(event) => {
                    const choice = models.find((option) => `${option.provider}:${option.model}` === event.target.value);
                    if (choice?.configured) setDraft({ ...draft, provider: choice.provider, model: choice.model });
                  }}>
                    {models.map((option) => (
                      <option key={option.provider} value={`${option.provider}:${option.model}`} disabled={!option.configured}>
                        {option.provider} / {option.model}
                      </option>
                    ))}
                  </select>
                </label>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#43564B]">
                  {models.map((option) => <li key={option.provider}>
                    {option.provider === "deepseek" ? "DeepSeek" : "OpenAI"} credentials {option.configured ? "configured" : "missing"}
                  </li>)}
                </ul>
                {selected && <p className={subtle}>Estimated per million tokens · USD {selected.pricing.input} input · USD {selected.pricing.output} output. Connectivity is checked during provider requests.</p>}
              </section>
              <Quotas view={view} draft={draft} onChange={(key, value) => setDraft({ ...draft, [key]: value })} />
              <button className={primary} type="submit" disabled={!changed(view.row.settings, draft).length}>Review change</button>
            </fieldset>
          </form>
        ) : (
          <section className={card}>
            {!history ? <p className={subtle}>Loading history…</p> : history.entries.map((entry) => (
              <details key={entry.revision} className="space-y-3 rounded-xl border border-[#003D2B]/10 p-3">
                <summary className="cursor-pointer font-bold text-[#003D2B]">
                  Revision {entry.revision} · {entry.operation} · {dtf.format(new Date(entry.updated_at))} MYT
                </summary>
                <p className={subtle}>{entry.reason}{entry.restored_revision ? ` · Restored revision ${entry.restored_revision}` : ""}</p>
                <Changes old={entry.previous_settings} proposed={entry.settings} />
                {entry.revision < view.row!.revision && (
                  <button className={button} type="button" disabled={!view.canWrite}
                    onClick={() => setReview({ settings: entry.settings, rollback: entry.revision })}>Review rollback</button>
                )}
              </details>
            ))}
            {history && history.entries.length === 0 && <p className={subtle}>No revisions in this page.</p>}
            <div className="flex gap-2">
              <button className={button} type="button" disabled={!cursors.length}
                onClick={() => { setHistory(null); setCursors((pages) => pages.slice(0, -1)); }}>Newer</button>
              <button className={button} type="button" disabled={!history?.nextBefore}
                onClick={() => { if (history?.nextBefore) { setHistory(null); setCursors([...cursors, history.nextBefore]); } }}>Older</button>
            </div>
          </section>
        )}
      </>
    );
  }
  return (
    <div className="space-y-4">
      {heading}
      {message && <p role="status" className={subtle}>{message}</p>}
      {error && <p role="alert" className="rounded-xl bg-[#FFF1DA] p-3 text-sm font-semibold text-[#842F00]">{error}</p>}
      {panel}
    </div>
  );
}
