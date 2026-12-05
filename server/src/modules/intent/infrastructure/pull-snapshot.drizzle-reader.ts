import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { ChangedFileOutline } from '../domain-model/intent.js';
import { outlineFromPatch } from '../domain-model/intent-refs.js';
import type { PullSnapshot, PullSnapshotReader } from '../domain-services/ports.js';

export class DrizzlePullSnapshotReader implements PullSnapshotReader {
  constructor(private readonly db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<PullSnapshot | undefined> {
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

  async listChangedFiles(workspaceId: string, prId: string): Promise<ChangedFileOutline[]> {
    // Workspace ownership first, then pr_files (patch bodies stay in this file).
    const [owned] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!owned) return [];
    const rows = await this.db
      .select({ path: t.prFiles.path, patch: t.prFiles.patch })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map((r) => outlineFromPatch(r.path, r.patch));
  }
}
