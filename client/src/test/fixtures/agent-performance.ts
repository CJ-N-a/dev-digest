import type { AgentMetrics, AgentPerformanceReport, AgentPerformanceRow } from "@devdigest/shared";

export const metrics = (over: Partial<AgentMetrics> = {}): AgentMetrics => {
  const { accepted = 0, dismissed = 0 } = over;
  return {
    runs: 2,
    runs_by_status: [{ status: "done", count: 2 }],
    costed_runs: 2,
    uncosted_runs: 0,
    total_cost_usd: 0.02,
    avg_cost_usd: 0.01,
    avg_duration_ms: 12_300,
    last_run_at: "2026-12-20T10:00:00.000Z",
    accepted,
    dismissed,
    undecided: 0,
    accept_rate: accepted + dismissed ? accepted / (accepted + dismissed) : null,
    findings_by_severity: { CRITICAL: 1, WARNING: 2, SUGGESTION: 3 },
    ...over,
  };
};

export const NO_RUNS = metrics({
  runs: 0,
  runs_by_status: [],
  costed_runs: 0,
  total_cost_usd: null,
  avg_cost_usd: null,
  avg_duration_ms: null,
  last_run_at: null,
  findings_by_severity: { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 },
});

export const row = (name: string | null, over: Partial<AgentMetrics> = {}): AgentPerformanceRow => ({
  agent_id: name && `id-${name}`,
  agent_name: name,
  metrics: metrics(over),
  accept_trend: null,
});

export const report = (over: Partial<AgentPerformanceReport> = {}): AgentPerformanceReport => ({
  period: { from: "2026-11-25T12:00:00.000Z", to: "2026-12-25T12:00:00.000Z" },
  totals: metrics({ runs: 9, accepted: 22, dismissed: 14, total_cost_usd: 0.05, uncosted_runs: 1 }),
  cost_change_usd: -0.01,
  runs_trend: [0, 1, 0, 2, 0, 0, 1, 0, 2, 0, 1, 2],
  most_active: { agent_id: "id-Good", agent_name: "Good", metrics: metrics({ runs: 5, accepted: 18, dismissed: 3 }) },
  agents: [
    row("Good", { runs: 5, accepted: 18, dismissed: 3, undecided: 4 }),
    row("Weak", { runs: 2, accepted: 2, dismissed: 11 }),
    row("Lucky", { runs: 1, accepted: 2, dismissed: 0, avg_cost_usd: null, total_cost_usd: null }),
    { ...row("Idle"), metrics: NO_RUNS },
    row(null, { runs: 1 }),
  ],
  cost_by_agent: [
    { agent_id: "id-Good", agent_name: "Good", cost_usd: 0.03 },
    { agent_id: null, agent_name: null, cost_usd: 0.02 },
  ],
  cost_by_model: [{ model: "deepseek/deepseek-v4-flash", cost_usd: 0.05 }],
  ...over,
});
