import { contains, previousPeriod, type Period } from './period.js';

/**
 * Formulas of SPEC-03 ("Shared rules"). Pure. The dashboard and the Stats tab
 * both get their numbers from `measure`, so they cannot disagree.
 */

const DONE = 'done';
const TREND_SLICES = 12;

/** One stored run. `agentId` is null when the agent was deleted. */
export interface RunFact {
  agentId: string | null;
  ranAt: Date;
  status: string | null;
  model: string | null;
  durationMs: number | null;
  /** Estimated cost; null when tokens or price are unknown. */
  costUsd: number | null;
}

/** One finding, with the agent and start time of its run. */
export interface FindingFact {
  agentId: string | null;
  ranAt: Date;
  severity: string;
  accepted: boolean;
  dismissed: boolean;
}

export interface Metrics {
  runs: number;
  runsByStatus: { status: string; count: number }[];
  costedRuns: number;
  uncostedRuns: number;
  totalCostUsd: number | null;
  avgCostUsd: number | null;
  avgDurationMs: number | null;
  lastRunAt: Date | null;
  accepted: number;
  dismissed: number;
  undecided: number;
  acceptRate: number | null;
  bySeverity: { CRITICAL: number; WARNING: number; SUGGESTION: number };
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]): number | null => (values.length ? sum(values) / values.length : null);

function countBy<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return out;
}

export function measure(runs: RunFact[], findings: FindingFact[]): Metrics {
  const done = runs.filter((r) => r.status === DONE);
  const costs = done.flatMap((r) => (r.costUsd == null ? [] : [r.costUsd]));
  const severity = countBy(findings, (f) => f.severity);
  // A finding with both marks counts as accepted, as in skill stats.
  const accepted = findings.filter((f) => f.accepted).length;
  const dismissed = findings.filter((f) => f.dismissed && !f.accepted).length;
  const decisions = accepted + dismissed;
  return {
    runs: runs.length,
    runsByStatus: [...countBy(runs, (r) => r.status ?? 'unknown')]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status)),
    costedRuns: costs.length,
    uncostedRuns: done.length - costs.length,
    totalCostUsd: costs.length ? sum(costs) : null,
    avgCostUsd: mean(costs),
    avgDurationMs: mean(done.flatMap((r) => (r.durationMs == null ? [] : [r.durationMs]))),
    lastRunAt: runs.reduce<Date | null>((last, r) => (!last || r.ranAt > last ? r.ranAt : last), null),
    accepted,
    dismissed,
    undecided: findings.length - decisions,
    acceptRate: decisions ? accepted / decisions : null,
    bySeverity: {
      CRITICAL: severity.get('CRITICAL') ?? 0,
      WARNING: severity.get('WARNING') ?? 0,
      SUGGESTION: severity.get('SUGGESTION') ?? 0,
    },
  };
}

export type AcceptTrend = 'up' | 'down' | 'flat';

/** null when either period has fewer than `minDecisions` decisions. */
export function acceptTrend(now: Metrics, before: Metrics, minDecisions: number): AcceptTrend | null {
  const enough = (m: Metrics) => m.accepted + m.dismissed >= minDecisions;
  if (!enough(now) || !enough(before)) return null;
  const change = now.acceptRate! - before.acceptRate!;
  return change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
}

export interface AgentRef {
  id: string;
  name: string;
}

export interface PerformanceRow {
  /** null: all runs of deleted agents together. */
  agent: AgentRef | null;
  metrics: Metrics;
  trend: AcceptTrend | null;
}

export interface Performance {
  totals: Metrics;
  costChangeUsd: number | null;
  runsTrend: number[];
  mostActive: { agent: AgentRef; metrics: Metrics } | null;
  rows: PerformanceRow[];
  costByAgent: { agent: AgentRef | null; costUsd: number }[];
  costByModel: { model: string; costUsd: number }[];
}

/** `runs` and `findings` must cover the period and the previous one. */
export function comparePerformance(
  agents: AgentRef[],
  runs: RunFact[],
  findings: FindingFact[],
  period: Period,
  minDecisions: number,
): Performance {
  const before = previousPeriod(period);
  const during = <T extends { ranAt: Date }>(items: T[], p: Period) => items.filter((i) => contains(p, i.ranAt));
  const current = { runs: during(runs, period), findings: during(findings, period) };
  const previous = { runs: during(runs, before), findings: during(findings, before) };
  const known = new Set(agents.map((a) => a.id));
  const of = (facts: typeof current, id: string | null) => {
    const mine = (f: { agentId: string | null }) => (id ? f.agentId === id : !f.agentId || !known.has(f.agentId));
    return measure(facts.runs.filter(mine), facts.findings.filter(mine));
  };
  const row = (agent: AgentRef | null): PerformanceRow => {
    const metrics = of(current, agent?.id ?? null);
    return { agent, metrics, trend: acceptTrend(metrics, of(previous, agent?.id ?? null), minDecisions) };
  };

  const deleted = row(null);
  const rows = [...agents.map(row), ...(deleted.metrics.runs ? [deleted] : [])];
  const totals = measure(current.runs, current.findings);
  const totalBefore = measure(previous.runs, previous.findings).totalCostUsd;

  const costByModel = new Map<string, number>();
  for (const r of current.runs) {
    if (r.status !== DONE || r.costUsd == null || !r.model) continue;
    costByModel.set(r.model, (costByModel.get(r.model) ?? 0) + r.costUsd);
  }

  return {
    totals,
    costChangeUsd: totals.totalCostUsd == null || totalBefore == null ? null : totals.totalCostUsd - totalBefore,
    runsTrend: runsTrend(current.runs, period),
    mostActive: mostActive(rows),
    rows,
    costByAgent: rows
      .flatMap(({ agent, metrics }) => (metrics.totalCostUsd == null ? [] : [{ agent, costUsd: metrics.totalCostUsd }]))
      .sort((a, b) => b.costUsd - a.costUsd),
    costByModel: [...costByModel]
      .map(([model, costUsd]) => ({ model, costUsd }))
      .sort((a, b) => b.costUsd - a.costUsd),
  };
}

function mostActive(rows: PerformanceRow[]): Performance['mostActive'] {
  let best: Performance['mostActive'] = null;
  for (const { agent, metrics } of rows) {
    if (!agent || !metrics.runs) continue;
    const more = metrics.runs - (best?.metrics.runs ?? 0);
    if (more > 0 || (more === 0 && metrics.lastRunAt! > best!.metrics.lastRunAt!)) best = { agent, metrics };
  }
  return best;
}

function runsTrend(runs: RunFact[], { from, to }: Period): number[] {
  const slices = new Array<number>(TREND_SLICES).fill(0);
  const length = (to.getTime() - from.getTime()) / TREND_SLICES;
  for (const r of runs) {
    const i = Math.min(TREND_SLICES - 1, Math.floor((r.ranAt.getTime() - from.getTime()) / length));
    slices[i] = slices[i]! + 1;
  }
  return slices;
}
