import { and, eq } from 'drizzle-orm';
import { PrBriefRecord } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import type { PrBriefEntity } from '../domain-model/brief.js';
import type { PrBriefStore } from '../domain-services/ports.js';

/** What `pr_brief.json` holds: the API record without the computed `stale`. */
const StoredBrief = PrBriefRecord.omit({ stale: true });
type StoredBrief = typeof StoredBrief._output;

const toJson = (b: PrBriefEntity): StoredBrief => ({
  pr_id: b.prId,
  summary: b.summary,
  risks: {
    risks: b.risks.map((r) => ({
      kind: r.kind,
      title: r.title,
      explanation: r.explanation,
      severity: r.severity,
      file_refs: r.fileRefs,
    })),
  },
  review_focus: b.reviewFocus,
  intent: b.intent,
  blast: b.blast,
  head_sha: b.headSha,
  model: b.model,
  tokens_in: b.tokensIn,
  tokens_out: b.tokensOut,
  cost_usd: b.costUsd,
  created_at: b.createdAt.toISOString(),
  inputs: b.inputs,
});

const toDomain = (j: StoredBrief): PrBriefEntity => ({
  prId: j.pr_id,
  summary: j.summary,
  risks: j.risks.risks.map((r) => ({
    kind: r.kind,
    title: r.title,
    explanation: r.explanation,
    severity: r.severity,
    fileRefs: r.file_refs,
  })),
  reviewFocus: j.review_focus,
  intent: j.intent,
  blast: j.blast,
  headSha: j.head_sha,
  model: j.model,
  tokensIn: j.tokens_in,
  tokensOut: j.tokens_out,
  costUsd: j.cost_usd,
  createdAt: new Date(j.created_at),
  inputs: j.inputs,
});

/** `pr_brief` has no workspace_id: tenancy goes through pull_requests.workspace_id. */
export class DrizzlePrBriefStore implements PrBriefStore {
  constructor(private readonly db: Db) {}

  async get(workspaceId: string, prId: string): Promise<PrBriefEntity | undefined> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .innerJoin(t.pullRequests, eq(t.prBrief.prId, t.pullRequests.id))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.prBrief.prId, prId)));
    if (!row) return undefined;
    const parsed = StoredBrief.safeParse(row.json);
    if (!parsed.success) throw new AppError('internal_error', 'Stored brief is invalid', 500);
    return toDomain(parsed.data);
  }

  async replace(workspaceId: string, brief: PrBriefEntity): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [pr] = await tx
        .select({ id: t.pullRequests.id })
        .from(t.pullRequests)
        .where(and(eq(t.pullRequests.id, brief.prId), eq(t.pullRequests.workspaceId, workspaceId)));
      if (!pr) throw new NotFoundError('Pull request not found');
      const json = toJson(brief);
      await tx
        .insert(t.prBrief)
        .values({ prId: brief.prId, json })
        .onConflictDoUpdate({ target: t.prBrief.prId, set: { json } });
    });
  }
}
