import type { AgentPerformanceRow } from "@devdigest/shared";
import { decisionsOf, isSmallSample } from "@/components/agent-metrics";

export type SortKey = "agent" | "runs" | "avgCost" | "avgDuration" | "acceptRate" | "lastRun";
export interface Sort {
  key: SortKey;
  dir: "asc" | "desc";
}

export const DEFAULT_SORT: Sort = { key: "acceptRate", dir: "desc" };

const VALUE: Record<Exclude<SortKey, "agent">, (row: AgentPerformanceRow) => number | null> = {
  runs: ({ metrics }) => metrics.runs,
  avgCost: ({ metrics }) => metrics.avg_cost_usd,
  avgDuration: ({ metrics }) => metrics.avg_duration_ms,
  acceptRate: ({ metrics }) => metrics.accept_rate,
  lastRun: ({ metrics }) => (metrics.last_run_at ? Date.parse(metrics.last_run_at) : null),
};

/** Rows that must not compete for the first places: they stay behind the others in both directions. */
function group(row: AgentPerformanceRow, key: Exclude<SortKey, "agent">): number {
  if (VALUE[key](row) == null) return 2;
  return key === "acceptRate" && isSmallSample(row.metrics) ? 1 : 0;
}

export function sortRows(rows: AgentPerformanceRow[], { key, dir }: Sort): AgentPerformanceRow[] {
  const sign = dir === "asc" ? 1 : -1;
  // Deleted agents have no name; they come after the named ones.
  const byName = (a: AgentPerformanceRow, b: AgentPerformanceRow) =>
    a.agent_name == null || b.agent_name == null
      ? Number(a.agent_name == null) - Number(b.agent_name == null)
      : a.agent_name.localeCompare(b.agent_name);
  return [...rows].sort((a, b) => {
    if (key === "agent") return sign * byName(a, b);
    return (
      group(a, key) - group(b, key) ||
      sign * ((VALUE[key](a) ?? 0) - (VALUE[key](b) ?? 0)) ||
      decisionsOf(b.metrics) - decisionsOf(a.metrics) ||
      byName(a, b)
    );
  });
}

/** Names start from A, numbers from the highest; a second click turns the order around. */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "agent" ? "asc" : "desc" };
}
