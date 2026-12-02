import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ConventionStatus } from '@devdigest/shared';

/**
 * Conventions data access. The only place that touches `conventions` and
 * `convention_scans`. Every query is scoped by `workspaceId`.
 */

export type ConventionRow = typeof t.conventions.$inferSelect;
export type ConventionScanRow = typeof t.conventionScans.$inferSelect;

export interface RepoRef {
  id: string;
  fullName: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

export interface NewConvention {
  rule: string;
  category: string;
  evidencePath: string;
  evidenceSnippet: string;
  evidenceLineStart: number;
  evidenceLineEnd: number;
  confidence: number;
}

export interface NewScan {
  status: 'done' | 'failed';
  sampleFiles: number;
  proposed: number;
  dropped: number;
  error?: string | null;
}

export class ConventionsRepository {
  constructor(private db: Db) {}

  /** The repo, only if it belongs to the workspace (tenancy check before any repo-intel call). */
  async getRepo(workspaceId: string, repoId: string): Promise<RepoRef | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        fullName: t.repos.fullName,
        name: t.repos.name,
        defaultBranch: t.repos.defaultBranch,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionRow[]> {
    return this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)))
      .orderBy(asc(t.conventions.createdAt), asc(t.conventions.id));
  }

  async getMany(workspaceId: string, repoId: string, ids: string[]): Promise<ConventionRow[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(t.conventions)
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          inArray(t.conventions.id, ids),
        ),
      )
      .orderBy(asc(t.conventions.createdAt), asc(t.conventions.id));
  }

  async update(
    workspaceId: string,
    repoId: string,
    id: string,
    fields: { rule?: string; status?: ConventionStatus },
  ): Promise<ConventionRow | undefined> {
    const set: Partial<typeof t.conventions.$inferInsert> = {};
    if (fields.rule !== undefined) set.rule = fields.rule;
    if (fields.status !== undefined) {
      set.status = fields.status;
      set.accepted = fields.status === 'accepted';
    }
    const [row] = await this.db
      .update(t.conventions)
      .set(set)
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          eq(t.conventions.id, id),
        ),
      )
      .returning();
    return row;
  }

  async lastScan(workspaceId: string, repoId: string): Promise<ConventionScanRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.conventionScans)
      .where(and(eq(t.conventionScans.workspaceId, workspaceId), eq(t.conventionScans.repoId, repoId)))
      .orderBy(desc(t.conventionScans.createdAt))
      .limit(1);
    return row;
  }

  async insertScan(workspaceId: string, repoId: string, scan: NewScan): Promise<void> {
    await this.db.insert(t.conventionScans).values({ workspaceId, repoId, ...scan, error: scan.error ?? null });
  }

  /**
   * Re-scan write, in one transaction: drop the old PENDING candidates, insert
   * the new ones and record the scan. Accepted/rejected rows are kept.
   */
  async replacePending(
    workspaceId: string,
    repoId: string,
    items: NewConvention[],
    scan: NewScan,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.conventions)
        .where(
          and(
            eq(t.conventions.workspaceId, workspaceId),
            eq(t.conventions.repoId, repoId),
            eq(t.conventions.status, 'pending'),
          ),
        );
      if (items.length > 0) {
        // One ms apart so the list keeps the model's order (strongest first).
        const base = Date.now();
        await tx.insert(t.conventions).values(
          items.map((c, i) => ({
            workspaceId,
            repoId,
            ...c,
            status: 'pending' as const,
            accepted: false,
            createdAt: new Date(base + i),
          })),
        );
      }
      await tx.insert(t.conventionScans).values({ workspaceId, repoId, ...scan, error: scan.error ?? null });
    });
  }

  async skillNameTaken(workspaceId: string, name: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, name)))
      .limit(1);
    return !!row;
  }
}
