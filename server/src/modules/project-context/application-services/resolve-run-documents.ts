import { approxTokens, type DocumentSkipReason } from '@devdigest/shared';
import { mergeDocuments } from '../domain-model/document.js';
import type { DocumentFiles, DocumentSetStore } from '../domain-services/ports.js';
import { readDocuments } from './read-documents.js';

export interface ResolveRunDocumentsInput {
  workspaceId: string;
  agentId: string;
  repo: { id: string; clonePath: string | null };
}

export interface ResolvedRunDocuments {
  included: { path: string; text: string }[];
  skipped: { path: string; reason: DocumentSkipReason }[];
  tokens: number;
}

/**
 * The documents a run sends (AC-57/58 order, each path once): the agent's own
 * set, then the sets of its enabled skills. Files are read at run start.
 * A file problem lands in `skipped`; a database error is thrown.
 */
export class ResolveRunDocuments {
  constructor(
    private store: DocumentSetStore,
    private files: DocumentFiles,
  ) {}

  async execute(input: ResolveRunDocumentsInput): Promise<ResolvedRunDocuments> {
    const own = await this.store.getPaths({ kind: 'agent', id: input.agentId }, input.repo.id);
    const inherited = await this.store.inheritedPaths(input.workspaceId, input.agentId, input.repo.id);
    const paths = mergeDocuments(own, inherited);
    const results = await readDocuments(this.files, input.repo.clonePath, paths);

    const included: ResolvedRunDocuments['included'] = [];
    const skipped: ResolvedRunDocuments['skipped'] = [];
    let tokens = 0;
    for (const path of paths) {
      const r = results.get(path)!;
      if (!r.ok) skipped.push({ path, reason: r.reason });
      else if (r.text.trim().length === 0) skipped.push({ path, reason: 'empty' });
      else {
        included.push({ path, text: r.text });
        tokens += approxTokens(r.text);
      }
    }
    return { included, skipped, tokens };
  }
}
