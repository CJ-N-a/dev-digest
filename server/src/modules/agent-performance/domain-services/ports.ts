import type { AgentRef, FindingFact, RunFact } from '../domain-model/performance.js';
import type { Period } from '../domain-model/period.js';

/** A stored run before its cost is estimated. */
export type StoredRun = Omit<RunFact, 'costUsd'> & { tokensIn: number | null; tokensOut: number | null };

/** Read-only. Every method is workspace-scoped and runs one query. */
export interface PerformanceReader {
  agents(workspaceId: string): Promise<AgentRef[]>;
  agent(workspaceId: string, id: string): Promise<AgentRef | undefined>;
  /** Runs that started in the period, of one agent or of all. */
  runs(workspaceId: string, period: Period, agentId?: string): Promise<StoredRun[]>;
  /** Findings of those runs. */
  findings(workspaceId: string, period: Period, agentId?: string): Promise<FindingFact[]>;
}

/** Estimated cost of a run at today's price; null when it cannot be known. */
export interface RunPricing {
  /** Loads the price list if it is not there yet, so that the first answer is not a partial one. */
  ready(): Promise<void>;
  cost(run: StoredRun): number | null;
}
