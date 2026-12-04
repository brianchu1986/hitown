export type PaidStatus = "reserved" | "completed" | "failed" | "timeout" | "aborted" | "abandoned";
export type DirectStatus = PaidStatus | "promoted";

export interface PaidDay {
  usage_date: string;
  requests_count: number;
  actual_tokens: number;
  actual_cost_usd: number;
  reserved_tokens: number;
  reserved_cost_usd: number;
  retained_tokens: number;
  retained_cost_usd: number;
  completed_count: number;
  failed_count: number;
  timeout_count: number;
  aborted_count: number;
  abandoned_count: number;
}

export interface DirectDay {
  usage_date: string;
  requests_count: number;
}

export interface DirectActivity {
  usage_date: string;
  created_at: string;
  expires_at: string;
  status: DirectStatus;
  tool_calls_count: number;
  latency_ms: number;
}

export interface PaidActivity extends Omit<DirectActivity, "status"> {
  status: PaidStatus;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
}

export const ADMIN_AI_ACTIVITY_PAGE_SIZE = 20;
export const ADMIN_AI_MAX_ACTIVITY_PAGES = 10;
export const ADMIN_AI_DETAIL_LIMIT = 500;
const MILLION = 1_000_000;

export function parseAdminAiFilters(url: string, now: Date) {
  const search = new URL(url).searchParams;
  const range = search.get("range") ?? "today";
  const page = search.get("page") ?? "1";
  if (
    (range !== "today" && range !== "7d" && range !== "30d") ||
    !/^(?:[1-9]|10)$/.test(page) ||
    [...search.keys()].some((key) => key !== "range" && key !== "page") ||
    search.getAll("range").length > 1 || search.getAll("page").length > 1
  ) return null;

  const days = range === "today" ? 1 : range === "7d" ? 7 : 30;
  const since = new Date(now);
  since.setUTCDate(since.getUTCDate() - days + 1);
  return {
    range,
    page: Number(page),
    from: since.toISOString().slice(0, 10),
    through: now.toISOString().slice(0, 10),
  } as const;
}

export function estimateBudget(
  paidDays: readonly PaidDay[],
  globalDailyTokenLimit: number,
  globalDailySpendCapUsd: number,
) {
  const sum = (column: keyof PaidDay & `${string}_tokens`) =>
    paidDays.reduce((total, day) => total + day[column], 0);
  const micros = (column: keyof PaidDay & `${string}_cost_usd`) =>
    paidDays.reduce((total, day) => total + Math.round(day[column] * MILLION), 0);
  const actual = { tokens: sum("actual_tokens"), cost: micros("actual_cost_usd") };
  const reserved = { tokens: sum("reserved_tokens"), cost: micros("reserved_cost_usd") };
  const retained = { tokens: sum("retained_tokens"), cost: micros("retained_cost_usd") };
  const countedTokens = actual.tokens + reserved.tokens + retained.tokens;
  const countedCost = actual.cost + reserved.cost + retained.cost;
  const asUsd = ({ tokens, cost }: typeof actual) => ({ tokens, costUsd: cost / MILLION });
  return {
    actual: asUsd(actual),
    reserved: asUsd(reserved),
    retained: asUsd(retained),
    counted: asUsd({ tokens: countedTokens, cost: countedCost }),
    remaining: asUsd({
      tokens: Math.max(0, globalDailyTokenLimit - countedTokens),
      cost: Math.max(0, Math.round(globalDailySpendCapUsd * MILLION) - countedCost),
    }),
  };
}

const average = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

function performance(completed: readonly DirectActivity[]) {
  const latencies = completed.map((row) => row.latency_ms).filter((ms) => ms > 0).sort((a, b) => a - b);
  const n = latencies.length;
  return {
    completedSample: completed.length,
    latencySample: n,
    meanMs: average(latencies),
    medianMs: n ? (latencies[Math.floor((n - 1) / 2)] + latencies[Math.floor(n / 2)]) / 2 : null,
    p95Ms: n ? latencies[Math.ceil(0.95 * n) - 1] : null,
    meanToolCalls: average(completed.map((row) => row.tool_calls_count)),
  };
}

export function summarizeDetails(
  paidDetail: readonly PaidActivity[],
  directDetail: readonly DirectActivity[],
  now: Date,
  page: number,
) {
  const paid = paidDetail.slice(0, ADMIN_AI_DETAIL_LIMIT);
  const direct = directDetail.slice(0, ADMIN_AI_DETAIL_LIMIT);
  const completedMetered = paid.filter((row) => row.status === "completed" && row.input_tokens + row.output_tokens > 0);
  const completedDirect = direct.filter((row) => row.status === "completed");
  const isActive = (row: DirectActivity) => row.status === "reserved" && Date.parse(row.expires_at) > now.getTime();
  const expiredReserved = (row: DirectActivity) => row.status === "reserved" && !isActive(row);
  const directCount = (status: DirectStatus) => direct.filter((row) => row.status === status).length;

  const activity = [
    ...paid.map((row) => ({
      at: row.created_at,
      ledger: "model" as const,
      status: row.status,
      leaseExpired: expiredReserved(row),
      provider: row.provider,
      model: row.model,
      tokens: row.input_tokens + row.output_tokens,
      costUsd: row.estimated_cost_usd,
      tools: row.tool_calls_count,
      latencyMs: row.latency_ms || null,
    })),
    ...direct.map((row) => ({
      at: row.created_at,
      ledger: "direct" as const,
      status: row.status,
      leaseExpired: expiredReserved(row),
      provider: null,
      model: null,
      tokens: null,
      costUsd: null,
      tools: row.tool_calls_count,
      latencyMs: row.latency_ms || null,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const visibleTotal = Math.min(activity.length, ADMIN_AI_ACTIVITY_PAGE_SIZE * ADMIN_AI_MAX_ACTIVITY_PAGES);
  const from = (page - 1) * ADMIN_AI_ACTIVITY_PAGE_SIZE;
  return {
    samples: {
      model: { rows: paid.length, truncated: paidDetail.length > paid.length },
      direct: { rows: direct.length, truncated: directDetail.length > direct.length },
    },
    leases: {
      modelActive: paid.filter(isActive).length,
      modelExpired: paid.filter(expiredReserved).length,
      directActive: direct.filter(isActive).length,
      directExpired: direct.filter(expiredReserved).length,
    },
    directStatus: {
      completed: directCount("completed"),
      failed: directCount("failed"),
      timeout: directCount("timeout"),
      aborted: directCount("aborted"),
      abandoned: directCount("abandoned"),
      promoted: directCount("promoted"),
    },
    performance: {
      model: {
        ...performance(completedMetered),
        meanInputTokens: average(completedMetered.map((row) => row.input_tokens)),
        meanOutputTokens: average(completedMetered.map((row) => row.output_tokens)),
      },
      direct: performance(completedDirect),
    },
    recent: {
      page,
      pageCount: Math.max(1, Math.ceil(visibleTotal / ADMIN_AI_ACTIVITY_PAGE_SIZE)),
      limited: activity.length > visibleTotal || paidDetail.length > paid.length || directDetail.length > direct.length,
      items: activity.slice(from, Math.min(from + ADMIN_AI_ACTIVITY_PAGE_SIZE, visibleTotal)),
    },
  };
}
