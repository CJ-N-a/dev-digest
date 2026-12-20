import type { ContextDocumentText } from '@devdigest/shared';
import { AppError, NotFoundError, ValidationError } from '../../../platform/errors.js';
import { isDocumentPath } from '../domain-model/document.js';
import type { DocumentFiles, DocumentSetStore } from '../domain-services/ports.js';
import type { ProjectContextContext } from './context.js';

/** GET /repos/:id/context/document — the full text of one document. */
export class GetDocument {
  constructor(
    private store: DocumentSetStore,
    private files: DocumentFiles,
  ) {}

  async execute(ctx: ProjectContextContext, repoId: string, path: string): Promise<ContextDocumentText> {
    const repo = await this.store.findRepo(ctx.workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    if (!isDocumentPath(path)) throw new ValidationError('Invalid document path');
    if (!repo.clonePath) throw new NotFoundError('Document not found');

    const result = await this.files.read(repo.clonePath, path);
    if (result.ok) return { path, text: result.text };
    if (result.reason === 'missing') throw new NotFoundError('Document not found');
    if (result.reason === 'too_large') {
      throw new AppError('document_too_large', 'Document is larger than 2 MB', 422);
    }
    throw new AppError('document_unreadable', 'Document is not readable as text', 422);
  }
}
