import type { AgentMetrics, AgentPerformanceReport, AgentStatsReport } from '@devdigest/shared';
import type { AgentRef, Metrics, Performance } from './domain-model/performance.js';
import type { Period } from './domain-model/period.js';

/** Domain → API DTO mappers (UI ring). */

const toPeriodDto = ({ from, to }: Period) => ({ from: from.toISOString(), to: to.toISOString() });

const toAgentDto = (agent: AgentRef | null) => ({ agent_id: agent?.id ?? null, agent_name: agent?.name ?? null });

const toMetricsDto = (m: Metrics): AgentMetrics => ({
  runs: m.runs,
  runs_by_status: m.runsByStatus,
  costed_runs: m.costedRuns,
  uncosted_runs: m.uncostedRuns,
  total_cost_usd: m.totalCostUsd,
  avg_cost_usd: m.avgCostUsd,
  avg_duration_ms: m.avgDurationMs,
  last_run_at: m.lastRunAt?.toISOString() ?? null,
  accepted: m.accepted,
  dismissed: m.dismissed,
  undecided: m.undecided,
  accept_rate: m.acceptRate,
  findings_by_severity: m.bySeverity,
});

export const toStatsDto = (period: Period, agent: AgentRef, metrics: Metrics): AgentStatsReport => ({
  period: toPeriodDto(period),
  agent_id: agent.id,
  agent_name: agent.name,
  metrics: toMetricsDto(metrics),
});

export const toPerformanceDto = (period: Period, p: Performance): AgentPerformanceReport => ({
  period: toPeriodDto(period),
  totals: toMetricsDto(p.totals),
  cost_change_usd: p.costChangeUsd,
  runs_trend: p.runsTrend,
  most_active: p.mostActive && {
    agent_id: p.mostActive.agent.id,
    agent_name: p.mostActive.agent.name,
    metrics: toMetricsDto(p.mostActive.metrics),
  },
  agents: p.rows.map((row) => ({
    ...toAgentDto(row.agent),
    metrics: toMetricsDto(row.metrics),
    accept_trend: row.trend,
  })),
  cost_by_agent: p.costByAgent.map(({ agent, costUsd }) => ({ ...toAgentDto(agent), cost_usd: costUsd })),
  cost_by_model: p.costByModel.map(({ model, costUsd }) => ({ model, cost_usd: costUsd })),
});
