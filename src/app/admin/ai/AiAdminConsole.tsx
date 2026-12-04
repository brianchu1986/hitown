"use client";

import Link from "next/link";
import { Activity, ArrowLeft, ArrowRight, LockKeyhole, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AdminAiOverview } from "@/lib/ai/admin-overview";
import { useAdminAiOverview } from "./use-admin-ai-overview";
import { AiSettingsPanel } from "./AiSettingsPanel";

type Range = "today" | "7d" | "30d";
const ranges: { value: Range; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];
const integer = new Intl.NumberFormat("en-MY");
const decimal = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat("en-MY", {
  style: "currency", currency: "USD", currencyDisplay: "code", maximumFractionDigits: 6,
});
const malaysiaTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "medium",
});
const utcDay = new Intl.DateTimeFormat("en-MY", {
  timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
});

const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#003D2B]/15 bg-white px-3 text-sm font-bold text-[#003D2B] hover:bg-[#EFF7EE] disabled:opacity-45";
const row = "border-b border-[#003D2B]/10 last:border-b-0 [&>*]:px-3 [&>*]:py-2.5";
const unavailable = "—";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-2xl border border-[#003D2B]/10 bg-[#FFFEFA] p-4 shadow-sm sm:p-5">
      <h2 id={id} className="mb-4 text-base font-extrabold text-[#003D2B]">{title}</h2>
      {children}
    </section>
  );
}

function Table({ label, compact = false, children }: { label: string; compact?: boolean; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto rounded-xl border border-[#003D2B]/10 focus-visible:outline-[#003D2B]">
      <table aria-label={label} className={`w-full text-left text-sm tabular-nums ${compact ? "" : "min-w-[35rem]"}`}>
        {children}
      </table>
    </div>
  );
}

function Allowance({ title, used, cap, remaining, money = false }: {
  title: string; used: number; cap: number; remaining: number; money?: boolean;
}) {
  const format = (value: number) => money ? usd.format(value) : integer.format(value);
  return (
    <div className="min-w-0 rounded-xl bg-[#EDF4ED] p-3 sm:p-4">
      <p className="text-sm font-bold text-[#003D2B]">{title}</p>
      <p className="my-2 break-words font-extrabold tabular-nums text-[#003D2B]">
        {format(used)} <span className="text-xs font-medium text-[#43564B]">/ {format(cap)}</span>
      </p>
      <meter className="h-3 w-full accent-[#003D2B]" min={0} max={cap} value={Math.min(used, cap)} aria-label={title} />
      <p className="mt-1 text-xs font-semibold text-[#43564B]">{format(remaining)} remaining</p>
    </div>
  );
}

function SystemStatus({ data }: { data: AdminAiOverview }) {
  const config = data.configuration;
  const labels = {
    configured: "Configured",
    pricing_unavailable: "Model pricing unavailable",
    credentials_missing: "Provider credentials missing",
    invalid: "Unavailable",
  };
  const facts = [
    ["Provider", config.provider ?? unavailable],
    ["Model", config.model ?? unavailable],
    ["Public AI", config.publicEnabled ? "Enabled" : "Disabled"],
    ["Controlled testing", config.controlledTesting ? "Enabled" : "Disabled"],
    ["Provider configuration", labels[config.availability]],
    ["Model execution", config.pauseReason === "deployment" ? "Deployment stop"
      : config.pauseReason === "runtime" ? "Runtime pause"
      : config.pauseReason === "unavailable" ? "Configuration unavailable" : "Available"],
    ["Last refreshed (MYT)", malaysiaTime.format(new Date(data.refreshedAt))],
  ];
  return (
    <Section id="system-status" title="System status">
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 xl:grid-cols-6">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-semibold text-[#43564B]">{label}</dt>
            <dd className="mt-1 break-words font-extrabold text-[#003D2B]">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Today({ data }: { data: AdminAiOverview }) {
  const { today, configuration: { limits } } = data;
  const financial = [
    ["Actual reported usage", today.budget.actual],
    ["Reserved budget", today.budget.reserved],
    ["Retained holds", today.budget.retained],
    ["Counted exposure", today.budget.counted],
  ] as const;
  return (
    <>
      <Section id="allowances" title="Today’s global allowances">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Allowance title="Model-ledger admissions" {...today.model} />
          <Allowance title="Direct admissions" {...today.direct} />
          <Allowance title="Counted tokens" used={today.budget.counted.tokens} cap={limits.globalDailyTokenLimit} remaining={today.budget.remaining.tokens} />
          <Allowance title="Counted estimated spend" used={today.budget.counted.costUsd} cap={limits.globalDailySpendCapUsd} remaining={today.budget.remaining.costUsd} money />
        </div>
        <p className="mt-3 text-xs text-[#43564B]">
          Quotas reset at 00:00 UTC (8:00 AM Malaysia time). Daily per-account caps are {integer.format(limits.userDailyLimit)} model-ledger admissions and {integer.format(limits.directUserDailyLimit)} direct admissions.
        </p>
      </Section>
      <Section id="budget" title="Today’s financial breakdown">
        <Table label="Financial breakdown for the current UTC quota day" compact>
          <thead className="bg-[#EDF4ED] text-[#003D2B]">
            <tr className={row}><th scope="col">Accounting</th><th scope="col">Tokens</th><th scope="col">Estimated cost</th></tr>
          </thead>
          <tbody>
            {financial.map(([label, metric]) => (
              <tr key={label} className={row}>
                <th scope="row" className="font-semibold">{label}</th>
                <td>{integer.format(metric.tokens)}</td><td>{usd.format(metric.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-3 text-xs text-[#43564B]">
          Retained charges are conservative holds for unknown usage. Provider costs are estimates. Recorded reservations can include expired leases awaiting reconciliation.
        </p>
      </Section>
    </>
  );
}

function Requests({ data }: { data: AdminAiOverview }) {
  const model = data.totals.modelStatus;
  const direct = data.directStatus;
  const statusRows = [
    ["Admitted", data.totals.modelAdmissions, data.totals.directAdmissions],
    ["Completed", model.completed, direct.completed],
    ["Failed", model.failed, direct.failed],
    ["Timeout", model.timeout, direct.timeout],
    ["Aborted", model.aborted, direct.aborted],
    ["Abandoned", model.abandoned, direct.abandoned],
    ["Active reservations observed", data.leases.modelActive, data.leases.directActive],
    ["Expired reservations still open", data.leases.modelExpired, data.leases.directExpired],
    ["Promoted to model", null, direct.promoted],
  ] as const;
  return (
    <Section id="requests" title="Request accounting">
      <Table label="Request accounting by ledger" compact>
        <thead className="bg-[#EDF4ED] text-[#003D2B]">
          <tr className={row}><th scope="col">Status</th><th scope="col">Model ledger</th><th scope="col">Direct ledger</th></tr>
        </thead>
        <tbody>
          {statusRows.map(([label, paid, direct]) => (
            <tr key={label} className={row}>
              <th scope="row" className="font-semibold">{label}</th>
              <td>{paid === null ? unavailable : integer.format(paid)}</td><td>{integer.format(direct)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-3 text-xs leading-relaxed text-[#43564B]">
        Admissions and model terminal counts come from daily aggregates. Promotion counts as an admission in each ledger. The historical model ledger includes some earlier deterministic actions.
      </p>
      <p className="mt-2 text-xs leading-relaxed text-[#43564B]">
        Direct status and observed reservations use surviving detail. Sampled {integer.format(data.samples.model.rows)} model and {integer.format(data.samples.direct.rows)} direct rows
        {data.samples.model.truncated || data.samples.direct.truncated ? " (up to the latest 500 per ledger)." : "."}
        {" "}Deleted personal rows are excluded from those samples.
      </p>
    </Section>
  );
}

function Performance({ data }: { data: AdminAiOverview }) {
  const { model, direct } = data.performance;
  const metrics = [
    ["Completed sample", model.completedSample, direct.completedSample, ""],
    ["Latency sample", model.latencySample, direct.latencySample, ""],
    ["Mean latency", model.meanMs, direct.meanMs, " ms"],
    ["Median latency", model.medianMs, direct.medianMs, " ms"],
    ["P95 latency", model.p95Ms, direct.p95Ms, " ms"],
    ["Mean input tokens", model.meanInputTokens, null, ""],
    ["Mean output tokens", model.meanOutputTokens, null, ""],
    ["Mean tool calls", model.meanToolCalls, direct.meanToolCalls, ""],
  ] as const;
  const format = (value: number | null, suffix: string) => value === null ? unavailable : decimal.format(value) + suffix;
  return (
    <Section id="performance" title="Completed request performance">
      <Table label="Performance across sampled completed requests" compact>
        <thead className="bg-[#EDF4ED] text-[#003D2B]">
          <tr className={row}><th scope="col">Metric</th><th scope="col">Metered model</th><th scope="col">Direct actions</th></tr>
        </thead>
        <tbody>
          {metrics.map(([label, model, direct, suffix]) => (
            <tr key={label} className={row}>
              <th scope="row" className="font-semibold">{label}</th><td>{format(model, suffix)}</td><td>{format(direct, suffix)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-3 text-xs leading-relaxed text-[#43564B]">
        Model metrics use completed rows with reported tokens. Latency uses recorded measurements. P95 describes the sample and can vary widely with small samples.
      </p>
    </Section>
  );
}

function History({ data }: { data: AdminAiOverview }) {
  return (
    <Section id="history" title="Daily history">
      {data.daily.length === 0 ? <p className="text-sm text-[#43564B]">No ledger activity in this period.</p> : (
        <Table label="Historical daily accounting">
          <thead className="bg-[#EDF4ED] text-[#003D2B]">
            <tr className={row}>
              <th scope="col">UTC day</th><th scope="col">Model ledger</th><th scope="col">Direct admissions</th>
              <th scope="col">Reported tokens</th><th scope="col">Estimated cost</th>
            </tr>
          </thead>
          <tbody>
            {data.daily.map((day) => (
              <tr key={day.day} className={row}>
                <th scope="row" className="font-semibold">{utcDay.format(new Date(day.day))}</th>
                <td>{integer.format(day.modelAdmissions)}</td><td>{integer.format(day.directAdmissions)}</td>
                <td>{integer.format(day.reportedTokens)}</td><td>{usd.format(day.estimatedCostUsd)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

function Recent({ data, busy, setPage }: {
  data: AdminAiOverview; busy: boolean; setPage: (page: number) => void;
}) {
  const { items, page, pageCount, limited } = data.recent;
  return (
    <Section id="recent" title="Recent operational activity">
      {items.length === 0 ? <p className="text-sm text-[#43564B]">No detailed records on this page.</p> : (
        <Table label="Recent discovery activity">
          <thead className="bg-[#EDF4ED] text-[#003D2B]">
            <tr className={row}>
              <th scope="col">Time (MYT)</th><th scope="col">Ledger</th><th scope="col">Status</th>
              <th scope="col">Provider / model</th><th scope="col">Tokens</th><th scope="col">Estimated cost</th>
              <th scope="col">Tools</th><th scope="col">Latency</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={`${item.at}-${item.ledger}-${index}`} className={row}>
                <td className="whitespace-nowrap">{malaysiaTime.format(new Date(item.at))}</td>
                <td>{item.ledger === "model" ? "Model" : "Direct"}</td>
                <td className="capitalize">{item.leaseExpired ? "Expired reservation" : item.status}</td>
                <td>{item.provider && item.model ? `${item.provider} / ${item.model}` : unavailable}</td>
                <td>{item.tokens === null ? unavailable : integer.format(item.tokens)}</td>
                <td>{item.costUsd === null ? unavailable : usd.format(item.costUsd)}</td>
                <td>{integer.format(item.tools)}</td>
                <td className="whitespace-nowrap">{item.latencyMs === null ? unavailable : `${integer.format(item.latencyMs)} ms`}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#43564B]">{limited ? "Showing up to the 200 newest records." : `Page ${page} of ${pageCount}`}</p>
        {(page > 1 || pageCount > 1) && (
          <div aria-label="Recent activity pages" className="flex gap-2">
            <button className={button} type="button" onClick={() => setPage(page - 1)} disabled={busy || page <= 1}>
              <ArrowLeft size={15} aria-hidden /> Previous
            </button>
            <button className={button} type="button" onClick={() => setPage(page + 1)} disabled={busy || page >= pageCount}>
              Next <ArrowRight size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </Section>
  );
}

export function AiAdminConsole() {
  const [tab, setTab] = useState<"overview" | "settings" | "history">("overview");
  const [range, setRange] = useState<Range>("today");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const result = useAdminAiOverview(range, page, refresh);
  const reload = () => setRefresh((version) => version + 1);
  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-4 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex items-center gap-3 rounded-2xl bg-[#003D2B] px-5 py-5 text-[#FFF7E8] sm:px-7">
        <Activity size={26} aria-hidden className="shrink-0 text-[#FF853B]" />
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">AI operations</h1>
      </header>

      {result.state !== "ready" ? (
        <Section id="admin-access" title={result.state === "checking" ? "Checking access" :
          result.state === "unavailable" ? "Telemetry unavailable" : "Administrator access required"}>
          <div className="flex flex-wrap items-center gap-3 text-sm text-[#43564B]" role="status">
            <LockKeyhole size={17} aria-hidden />
            {result.state === "checking" && <span>Verifying your Hi!Town account.</span>}
            {result.state === "signed_out" && <Link className="font-bold text-[#003D2B] underline" href="/me#account">Sign in to Hi!Town</Link>}
            {result.state === "denied" && <span>This Hi!Town account does not have platform administrator access.</span>}
            {result.state === "unavailable" && <button type="button" className={button} onClick={reload}>Retry</button>}
          </div>
        </Section>
      ) : (
        <div className="space-y-4" aria-busy={result.busy}>
          <div role="group" aria-label="AI operations views" className="flex flex-wrap gap-2 rounded-xl border border-[#003D2B]/10 bg-[#FFFEFA] p-2">
            {([["overview", "Overview"], ["settings", "AI Settings"], ["history", "History"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}
                className={`${button} aria-pressed:border-[#003D2B] aria-pressed:bg-[#003D2B] aria-pressed:text-white`}>
                {label}
              </button>
            ))}
          </div>
          {tab !== "overview" ? (
            <AiSettingsPanel key={`${result.accountId}:${tab}`} request={result.request} tab={tab} accountId={result.accountId} onApplied={reload} />
          ) : (
          <>
          <SystemStatus data={result.data} />
          {result.data.configuration.settingsAvailable ? <Today data={result.data} /> :
            <Section id="allowances" title="Effective allowances unavailable">
              <p className="text-sm">Headroom is unavailable until the authoritative configuration can be read.</p>
            </Section>}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#003D2B]/10 bg-[#FFF1DA] px-4 py-3">
            <div>
              <label htmlFor="ai-quota-range" className="mr-3 text-sm font-bold text-[#003D2B]">Reporting period</label>
              <select id="ai-quota-range" className={button} value={range} onChange={(event) => {
                setRange(event.currentTarget.value as Range);
                setPage(1);
              }}>
                {ranges.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <p className="mt-1.5 text-xs text-[#43564B]" aria-live="polite">
                {utcDay.format(new Date(result.data.filters.from))} – {utcDay.format(new Date(result.data.filters.through))} UTC
              </p>
            </div>
            <button type="button" className={button} disabled={result.busy} onClick={reload}>
              <RefreshCw size={16} aria-hidden /> Refresh
            </button>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Requests data={result.data} />
            <Performance data={result.data} />
          </div>
          <History data={result.data} />
          <Recent data={result.data} busy={result.busy} setPage={setPage} />
          </>
          )}
        </div>
      )}
    </div>
  );
}
