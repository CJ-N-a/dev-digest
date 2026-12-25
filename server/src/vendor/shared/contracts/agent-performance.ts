import { z } from 'zod';

/**
 * Agent Performance dashboard and per-agent Stats (SPEC-03).
 *   GET /agents/performance  → AgentPerformanceReport
 *   GET /agents/:id/stats    → AgentStatsReport
 * Both use the same `AgentMetrics`, calculated by one function on the server.
 *
 * Every cost is an estimate (tokens × current price), never a billed amount.
 * `null` means "cannot be calculated" and is shown as "—", not as 0.
 */

/** Accept rates based on fewer decisions are marked as a small sample. */
export const MIN_ACCEPT_DECISIONS = 5;
export const MAX_PERIOD_DAYS = 366;

export const AgentMetrics = z.object({
  /** Runs started in the period, with any status. */
  runs: z.number().int(),
  runs_by_status: z.array(z.object({ status: z.string(), count: z.number().int() })),
  /** `done` runs with a known cost: the denominator of `avg_cost_usd`. */
  costed_runs: z.number().int(),
  /** `done` runs left out of the cost because their price or tokens are unknown. */
  uncosted_runs: z.number().int(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_duration_ms: z.number().nullable(),
  last_run_at: z.string().nullable(),
  accepted: z.number().int(),
  dismissed: z.number().int(),
  undecided: z.number().int(),
  /** accepted / (accepted + dismissed), 0..1. */
  accept_rate: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
});
export type AgentMetrics = z.infer<typeof AgentMetrics>;

/** `from` is included, `to` is not. */
export const PerformancePeriod = z.object({ from: z.string(), to: z.string() });
export type PerformancePeriod = z.infer<typeof PerformancePeriod>;

export const AgentStatsReport = z.object({
  period: PerformancePeriod,
  agent_id: z.string(),
  agent_name: z.string(),
  metrics: AgentMetrics,
});
export type AgentStatsReport = z.infer<typeof AgentStatsReport>;

export const AcceptTrend = z.enum(['up', 'down', 'flat']);
export type AcceptTrend = z.infer<typeof AcceptTrend>;

export const AgentPerformanceRow = z.object({
  /** null: all runs of deleted agents together. */
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  metrics: AgentMetrics,
  /** Against the previous period; null when either period has a small sample. */
  accept_trend: AcceptTrend.nullable(),
});
export type AgentPerformanceRow = z.infer<typeof AgentPerformanceRow>;

export const AgentPerformanceReport = z.object({
  period: PerformancePeriod,
  totals: AgentMetrics,
  /** Total cost minus that of the previous period; null when either is unknown. */
  cost_change_usd: z.number().nullable(),
  /** Runs per equal slice of the period, oldest first. */
  runs_trend: z.array(z.number().int()),
  /** Agent with the most runs; never the "deleted agents" row. */
  most_active: z.object({ agent_id: z.string(), agent_name: z.string(), metrics: AgentMetrics }).nullable(),
  agents: z.array(AgentPerformanceRow),
  cost_by_agent: z.array(
    z.object({ agent_id: z.string().nullable(), agent_name: z.string().nullable(), cost_usd: z.number() }),
  ),
  cost_by_model: z.array(z.object({ model: z.string(), cost_usd: z.number() })),
});
export type AgentPerformanceReport = z.infer<typeof AgentPerformanceReport>;
