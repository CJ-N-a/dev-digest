import type { ContextDocumentList } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { compareDocuments, countAgentsByPath } from '../domain-model/document.js';
import type { DocumentFiles, DocumentSetStore } from '../domain-services/ports.js';
import type { ProjectContextContext } from './context.js';
import { describeDocuments } from './read-documents.js';

/** GET /repos/:id/context — every listed document with tokens, status and usage. */
export class ListDocuments {
  constructor(
    private store: DocumentSetStore,
    private files: DocumentFiles,
  ) {}

  async execute(ctx: ProjectContextContext, repoId: string): Promise<ContextDocumentList> {
    const repo = await this.store.findRepo(ctx.workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    const notCloned = () => new AppError('repo_not_cloned', 'Repository is not cloned yet', 409);
    if (!repo.clonePath) throw notCloned();

    const listing = await this.files.list(repo.clonePath, repo);
    if (!listing.rootExists) throw notCloned();

    const [docs, usage] = await Promise.all([
      describeDocuments(this.files, repo.clonePath, listing.paths),
      this.store.usageRows(ctx.workspaceId, repo.id),
    ]);
    const used = countAgentsByPath(usage);

    const documents = [...docs.values()]
      .map((doc) => ({ ...doc, used_by_agents: used.get(doc.path) ?? 0 }))
      .sort(compareDocuments);
    const total_tokens = documents.reduce((sum, d) => sum + (d.tokens ?? 0), 0);
    return { documents, total_tokens };
  }
}
