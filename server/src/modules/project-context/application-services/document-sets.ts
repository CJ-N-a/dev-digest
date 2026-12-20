import { MAX_DOCUMENTS_PER_SET, type DocumentSet } from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../../platform/errors.js';
import {
  groupInherited,
  isDocumentPath,
  type DocumentOwner,
  type SkillDocumentPaths,
} from '../domain-model/document.js';
import type { DocumentFiles, DocumentRepo, DocumentSetStore } from '../domain-services/ports.js';
import type { ProjectContextContext } from './context.js';
import { describeDocuments } from './read-documents.js';

async function requireRepoAndOwner(
  store: DocumentSetStore,
  ctx: ProjectContextContext,
  owner: DocumentOwner,
  repoId: string,
): Promise<DocumentRepo> {
  const [repo, ownerOk] = await Promise.all([
    store.findRepo(ctx.workspaceId, repoId),
    store.ownerExists(ctx.workspaceId, owner),
  ]);
  if (!ownerOk) throw new NotFoundError(owner.kind === 'agent' ? 'Agent not found' : 'Skill not found');
  if (!repo) throw new NotFoundError('Repository not found');
  return repo;
}

async function buildSet(
  store: DocumentSetStore,
  files: DocumentFiles,
  ctx: ProjectContextContext,
  owner: DocumentOwner,
  repo: DocumentRepo,
): Promise<DocumentSet> {
  const own = await store.getPaths(owner, repo.id);
  const skills: SkillDocumentPaths[] =
    owner.kind === 'agent' ? await store.inheritedPaths(ctx.workspaceId, owner.id, repo.id) : [];
  const inheritedGroups = groupInherited(skills);

  const docs = await describeDocuments(files, repo.clonePath, [...own, ...inheritedGroups.map((g) => g.path)]);
  const doc = (path: string) => docs.get(path)!;

  // Own plus inherited, each path once; non-ok documents add 0.
  const total_tokens = [...docs.values()].reduce((sum, d) => sum + (d.tokens ?? 0), 0);
  const set: DocumentSet = { items: own.map(doc), total_tokens };
  if (owner.kind === 'agent') {
    set.inherited = inheritedGroups.map((g) => ({ ...doc(g.path), skills: g.skills }));
  }
  return set;
}

/** GET /agents/:id/context, GET /skills/:id/context */
export class GetDocumentSet {
  constructor(
    private store: DocumentSetStore,
    private files: DocumentFiles,
  ) {}

  async execute(ctx: ProjectContextContext, owner: DocumentOwner, repoId: string): Promise<DocumentSet> {
    const repo = await requireRepoAndOwner(this.store, ctx, owner, repoId);
    return buildSet(this.store, this.files, ctx, owner, repo);
  }
}

/** PUT /agents/:id/context, PUT /skills/:id/context — replaces the whole set. */
export class SetDocumentSet {
  constructor(
    private store: DocumentSetStore,
    private files: DocumentFiles,
  ) {}

  async execute(
    ctx: ProjectContextContext,
    owner: DocumentOwner,
    repoId: string,
    paths: string[],
  ): Promise<DocumentSet> {
    const repo = await requireRepoAndOwner(this.store, ctx, owner, repoId);
    if (paths.length > MAX_DOCUMENTS_PER_SET) {
      throw new ValidationError(`A document set has at most ${MAX_DOCUMENTS_PER_SET} documents`);
    }
    const bad = paths.find((p) => !isDocumentPath(p));
    if (bad !== undefined) throw new ValidationError('Invalid document path');
    if (new Set(paths).size !== paths.length) throw new ValidationError('A document is listed twice');

    await this.store.replacePaths(owner, repo.id, paths);
    return buildSet(this.store, this.files, ctx, owner, repo);
  }
}
