import { and, eq, inArray } from 'drizzle-orm';
import { Severity } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { ReviewFindings } from '../../smart-diff/domain-model/smart-diff.js';
import type { BriefFile, BriefFinding, BriefPull, BriefPullReader } from '../domain-services/ports.js';

export class DrizzleBriefPullReader implements BriefPullReader {
  constructor(private readonly db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!row) return undefined;
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      body: row.body,
      headSha: row.headSha,
      repo: { owner: row.owner, name: row.name },
    };
  }

  async listFiles(workspaceId: string, prId: string): Promise<BriefFile[]> {
    // Workspace ownership first, then pr_files.
    const [owned] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!owned) return [];
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
  }

  async listReviewFindings(workspaceId: string, prId: string): Promise<ReviewFindings<BriefFinding>[]> {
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
        severity: t.findings.severity,
        title: t.findings.title,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .where(
        inArray(
          t.findings.reviewId,
          reviews.map((r) => r.id),
        ),
      );
    const byReview = new Map<string, BriefFinding[]>();
    for (const r of rows) {
      const severity = Severity.safeParse(r.severity);
      if (!severity.success) continue;
      const list = byReview.get(r.reviewId) ?? [];
      list.push({
        file: r.file,
        startLine: r.startLine,
        dismissed: r.dismissedAt != null,
        severity: severity.data,
        title: r.title,
      });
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
