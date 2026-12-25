import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentRef, FindingFact } from '../domain-model/performance.js';
import type { Period } from '../domain-model/period.js';
import type { PerformanceReader, StoredRun } from '../domain-services/ports.js';

export class DrizzlePerformanceReader implements PerformanceReader {
  constructor(private db: Db) {}

  agents(workspaceId: string): Promise<AgentRef[]> {
    return this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(asc(t.agents.name));
  }

  async agent(workspaceId: string, id: string): Promise<AgentRef | undefined> {
    const [row] = await this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, id)));
    return row;
  }

  runs(workspaceId: string, period: Period, agentId?: string): Promise<StoredRun[]> {
    return this.db
      .select({
        agentId: t.agentRuns.agentId,
        ranAt: t.agentRuns.ranAt,
        status: t.agentRuns.status,
        model: t.agentRuns.model,
        durationMs: t.agentRuns.durationMs,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
      })
      .from(t.agentRuns)
      .where(this.inPeriod(workspaceId, period, agentId));
  }

  /** Findings reach a run through `reviews.run_id`; findings without a run are left out. */
  findings(workspaceId: string, period: Period, agentId?: string): Promise<FindingFact[]> {
    return this.db
      .select({
        agentId: t.agentRuns.agentId,
        ranAt: t.agentRuns.ranAt,
        severity: t.findings.severity,
        accepted: sql<boolean>`${t.findings.acceptedAt} is not null`,
        dismissed: sql<boolean>`${t.findings.dismissedAt} is not null`,
      })
      .from(t.agentRuns)
      .innerJoin(t.reviews, and(eq(t.reviews.runId, t.agentRuns.id), eq(t.reviews.workspaceId, workspaceId)))
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .where(this.inPeriod(workspaceId, period, agentId));
  }

  private inPeriod(workspaceId: string, { from, to }: Period, agentId?: string) {
    return and(
      eq(t.agentRuns.workspaceId, workspaceId),
      gte(t.agentRuns.ranAt, from),
      lt(t.agentRuns.ranAt, to),
      agentId ? eq(t.agentRuns.agentId, agentId) : undefined,
    );
  }
}
