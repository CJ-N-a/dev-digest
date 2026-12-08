import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { ChangedFile, FindingAnchor, ReviewFindings } from '../domain-model/smart-diff.js';
import type { SmartDiffReader } from '../domain-services/ports.js';

export class DrizzleSmartDiffReader implements SmartDiffReader {
  constructor(private readonly db: Db) {}

  async listPrFiles(workspaceId: string, prId: string): Promise<ChangedFile[] | undefined> {
    const [owned] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!owned) return undefined;
    // No orderBy: pr_files has no position column; this is the same stored order
    // GET /pulls/:id serves offline (the client re-sorts by pr.files).
    const rows = await this.db
      .select({ path: t.prFiles.path, additions: t.prFiles.additions, deletions: t.prFiles.deletions })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map((r) => ({ path: r.path, additions: r.additions, deletions: r.deletions }));
  }

  async listReviewFindings(workspaceId: string, prId: string): Promise<ReviewFindings[]> {
    const reviews = await this.db
      .select({ id: t.reviews.id, agentId: t.reviews.agentId, kind: t.reviews.kind, createdAt: t.reviews.createdAt })
      .from(t.reviews)
      .where(and(eq(t.reviews.prId, prId), eq(t.reviews.workspaceId, workspaceId)));
    if (reviews.length === 0) return [];
    const rows = await this.db
      .select({
        reviewId: t.findings.reviewId,
        file: t.findings.file,
        startLine: t.findings.startLine,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .where(
        inArray(
          t.findings.reviewId,
          reviews.map((r) => r.id),
        ),
      );
    const byReview = new Map<string, FindingAnchor[]>();
    for (const r of rows) {
      const list = byReview.get(r.reviewId) ?? [];
      list.push({ file: r.file, startLine: r.startLine, dismissed: r.dismissedAt != null });
      byReview.set(r.reviewId, list);
    }
    return reviews.map((r) => ({
      agentId: r.agentId,
      kind: r.kind as 'summary' | 'review',
      createdAt: r.createdAt,
      findings: byReview.get(r.id) ?? [],
    }));
  }
}
