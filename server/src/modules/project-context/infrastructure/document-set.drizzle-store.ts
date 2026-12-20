import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { DocumentOwner, SkillDocumentPaths } from '../domain-model/document.js';
import type { DocumentRepo, DocumentSetStore } from '../domain-services/ports.js';

export class DrizzleDocumentSetStore implements DocumentSetStore {
  constructor(private db: Db) {}

  async findRepo(workspaceId: string, repoId: string): Promise<DocumentRepo | null> {
    const [row] = await this.db
      .select({ id: t.repos.id, owner: t.repos.owner, name: t.repos.name, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.id, repoId), eq(t.repos.workspaceId, workspaceId)));
    return row ?? null;
  }

  async ownerExists(workspaceId: string, owner: DocumentOwner): Promise<boolean> {
    const rows =
      owner.kind === 'agent'
        ? await this.db
            .select({ id: t.agents.id })
            .from(t.agents)
            .where(and(eq(t.agents.id, owner.id), eq(t.agents.workspaceId, workspaceId)))
        : await this.db
            .select({ id: t.skills.id })
            .from(t.skills)
            .where(and(eq(t.skills.id, owner.id), eq(t.skills.workspaceId, workspaceId)));
    return rows.length > 0;
  }

  async getPaths(owner: DocumentOwner, repoId: string): Promise<string[]> {
    const rows =
      owner.kind === 'agent'
        ? await this.db
            .select({ path: t.agentDocuments.path })
            .from(t.agentDocuments)
            .where(and(eq(t.agentDocuments.agentId, owner.id), eq(t.agentDocuments.repoId, repoId)))
            .orderBy(asc(t.agentDocuments.order))
        : await this.db
            .select({ path: t.skillDocuments.path })
            .from(t.skillDocuments)
            .where(and(eq(t.skillDocuments.skillId, owner.id), eq(t.skillDocuments.repoId, repoId)))
            .orderBy(asc(t.skillDocuments.order));
    return rows.map((r) => r.path);
  }

  async replacePaths(owner: DocumentOwner, repoId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Serialise concurrent saves of the same owner (two browser tabs, NFR-3).
      if (owner.kind === 'agent') {
        await tx.select({ id: t.agents.id }).from(t.agents).where(eq(t.agents.id, owner.id)).for('update');
        await tx
          .delete(t.agentDocuments)
          .where(and(eq(t.agentDocuments.agentId, owner.id), eq(t.agentDocuments.repoId, repoId)));
        if (paths.length > 0) {
          await tx
            .insert(t.agentDocuments)
            .values(paths.map((path, order) => ({ agentId: owner.id, repoId, path, order })));
        }
      } else {
        await tx.select({ id: t.skills.id }).from(t.skills).where(eq(t.skills.id, owner.id)).for('update');
        await tx
          .delete(t.skillDocuments)
          .where(and(eq(t.skillDocuments.skillId, owner.id), eq(t.skillDocuments.repoId, repoId)));
        if (paths.length > 0) {
          await tx
            .insert(t.skillDocuments)
            .values(paths.map((path, order) => ({ skillId: owner.id, repoId, path, order })));
        }
      }
    });
  }

  async inheritedPaths(workspaceId: string, agentId: string, repoId: string): Promise<SkillDocumentPaths[]> {
    const rows = await this.db
      .select({
        skillId: t.skills.id,
        skillName: t.skills.name,
        path: t.skillDocuments.path,
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .innerJoin(
        t.skillDocuments,
        and(eq(t.skillDocuments.skillId, t.skills.id), eq(t.skillDocuments.repoId, repoId)),
      )
      .where(
        and(
          eq(t.agentSkills.agentId, agentId),
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skills.enabled, true),
          eq(t.agentSkills.enabled, true),
        ),
      )
      .orderBy(asc(t.agentSkills.order), asc(t.skills.name), asc(t.skillDocuments.order));
    const out: (SkillDocumentPaths & { skillId: string; paths: string[] })[] = [];
    for (const r of rows) {
      let last = out[out.length - 1];
      if (!last || last.skillId !== r.skillId) {
        last = { skillId: r.skillId, skillName: r.skillName, paths: [] };
        out.push(last);
      }
      last.paths.push(r.path);
    }
    return out.map(({ skillName, paths }) => ({ skillName, paths }));
  }

  async usageRows(workspaceId: string, repoId: string): Promise<{ agentId: string; path: string }[]> {
    const own = await this.db
      .select({ agentId: t.agentDocuments.agentId, path: t.agentDocuments.path })
      .from(t.agentDocuments)
      .innerJoin(t.agents, eq(t.agents.id, t.agentDocuments.agentId))
      .where(and(eq(t.agentDocuments.repoId, repoId), eq(t.agents.workspaceId, workspaceId)));
    const viaSkills = await this.db
      .select({ agentId: t.agentSkills.agentId, path: t.skillDocuments.path })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .innerJoin(
        t.skillDocuments,
        and(eq(t.skillDocuments.skillId, t.skills.id), eq(t.skillDocuments.repoId, repoId)),
      )
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skills.enabled, true),
          eq(t.agentSkills.enabled, true),
        ),
      );
    return [...own, ...viaSkills];
  }
}
