import { comparePerformance, measure, type AgentRef, type Metrics, type Performance } from '../domain-model/performance.js';
import { previousPeriod, type Period } from '../domain-model/period.js';
import type { PerformanceReader, RunPricing } from '../domain-services/ports.js';

export class LoadRuns {
  constructor(private reader: PerformanceReader, private pricing: RunPricing) {}

  async execute(workspaceId: string, period: Period, agentId?: string) {
    const [runs, findings] = await Promise.all([
      this.reader.runs(workspaceId, period, agentId),
      this.reader.findings(workspaceId, period, agentId),
      this.pricing.ready(),
    ]);
    return { runs: runs.map((run) => ({ ...run, costUsd: this.pricing.cost(run) })), findings };
  }
}

/** Dashboard: all agents of the workspace, compared with the previous period. */
export class GetPerformance {
  constructor(private reader: PerformanceReader, private load: LoadRuns, private minDecisions: number) {}

  async execute(workspaceId: string, period: Period): Promise<Performance> {
    const both = { from: previousPeriod(period).from, to: period.to };
    const [agents, { runs, findings }] = await Promise.all([
      this.reader.agents(workspaceId),
      this.load.execute(workspaceId, both),
    ]);
    return comparePerformance(agents, runs, findings, period, this.minDecisions);
  }
}

/** Stats tab: one agent. Returns undefined when the workspace has no such agent. */
export class GetAgentStats {
  constructor(private reader: PerformanceReader, private load: LoadRuns) {}

  async execute(
    workspaceId: string,
    agentId: string,
    period: Period,
  ): Promise<{ agent: AgentRef; metrics: Metrics } | undefined> {
    const agent = await this.reader.agent(workspaceId, agentId);
    if (!agent) return undefined;
    const { runs, findings } = await this.load.execute(workspaceId, period, agentId);
    return { agent, metrics: measure(runs, findings) };
  }
}
