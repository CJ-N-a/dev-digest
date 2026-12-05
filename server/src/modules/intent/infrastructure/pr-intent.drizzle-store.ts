import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { NotFoundError } from '../../../platform/errors.js';
import type { PrIntent } from '../domain-model/intent.js';
import type { PrIntentStore } from '../domain-services/ports.js';

type PrIntentRow = typeof t.prIntent.$inferSelect;

const toDomain = (r: PrIntentRow): PrIntent => ({
  prId: r.prId,
  summary: r.summary,
  inScope: r.inScope,
  outOfScope: r.outOfScope,
  confidence: r.confidence,
  missingContext: r.missingContext,
  sources: r.sources,
  model: r.model,
  headSha: r.headSha,
  createdAt: r.createdAt,
});

/** `pr_intent` has no workspace_id: tenancy goes through pull_requests.workspace_id. */
export class DrizzlePrIntentStore implements PrIntentStore {
  constructor(private readonly db: Db) {}

  async get(workspaceId: string, prId: string): Promise<PrIntent | undefined> {
    const [row] = await this.db
      .select({ intent: t.prIntent })
      .from(t.prIntent)
      .innerJoin(t.pullRequests, eq(t.prIntent.prId, t.pullRequests.id))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prIntent.prId, prId)));
    return row ? toDomain(row.intent) : undefined;
  }

  async upsert(workspaceId: string, intent: Omit<PrIntent, 'createdAt'>): Promise<PrIntent> {
    return this.db.transaction(async (tx) => {
      const [pr] = await tx
        .select({ id: t.pullRequests.id })
        .from(t.pullRequests)
        .where(and(eq(t.pullRequests.id, intent.prId), eq(t.pullRequests.workspaceId, workspaceId)));
      if (!pr) throw new NotFoundError('Pull request not found');
      const values = {
        summary: intent.summary,
        inScope: intent.inScope,
        outOfScope: intent.outOfScope,
        confidence: intent.confidence,
        missingContext: intent.missingContext,
        sources: intent.sources,
        model: intent.model,
        headSha: intent.headSha,
      };
      const [row] = await tx
        .insert(t.prIntent)
        .values({ prId: intent.prId, ...values })
        .onConflictDoUpdate({ target: t.prIntent.prId, set: { ...values, createdAt: sql`now()` } })
        .returning();
      return toDomain(row!);
    });
  }
}
