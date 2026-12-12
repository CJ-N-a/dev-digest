import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { BlastPull, BlastPullReader } from '../domain-services/ports.js';

export class DrizzleBlastPullReader implements BlastPullReader {
  constructor(private readonly db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        repoId: t.pullRequests.repoId,
        headSha: t.pullRequests.headSha,
        fullName: t.repos.fullName,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id))
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!row) return undefined;
    const files = await this.db
      .select({ path: t.prFiles.path })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return {
      id: row.id,
      repoId: row.repoId,
      repoFullName: row.fullName,
      headSha: row.headSha,
      changedFiles: files.map((f) => f.path),
    };
  }
}
