import type { DocumentOwner, DocumentReadFailure, SkillDocumentPaths } from '../domain-model/document.js';

export type DocumentReadResult = { ok: true; text: string } | { ok: false; reason: DocumentReadFailure };

/** Markdown files of a local copy. */
export interface DocumentFiles {
  /**
   * Every listed `.md` path (AC-2), `/`-separated, unordered. `rootExists:false`
   * = the local copy is not on disk (not the same as an empty repository).
   */
  list(root: string, repo: DocumentRepoRef): Promise<{ rootExists: boolean; paths: string[] }>;
  /** Read one file safely contained in `root` (never follows a link out of it). */
  read(root: string, path: string): Promise<DocumentReadResult>;
}

export interface DocumentRepoRef {
  owner: string;
  name: string;
}

export interface DocumentRepo extends DocumentRepoRef {
  id: string;
  clonePath: string | null;
}

/** Committed symbolic links of a repository (checked out as plain files, so the file system cannot tell). */
export interface RepoSymlinks {
  /** Repository-relative `/`-separated paths. */
  listSymlinks(repo: DocumentRepoRef): Promise<string[]>;
}

/** Persistence of the per-owner, per-repository document sets. All reads filter by workspace. */
export interface DocumentSetStore {
  findRepo(workspaceId: string, repoId: string): Promise<DocumentRepo | null>;
  ownerExists(workspaceId: string, owner: DocumentOwner): Promise<boolean>;
  /** Saved order. */
  getPaths(owner: DocumentOwner, repoId: string): Promise<string[]>;
  /** One transaction: lock the owner row, delete, insert in order. Never touches version tables. */
  replacePaths(owner: DocumentOwner, repoId: string, paths: string[]): Promise<void>;
  /**
   * Document paths of the agent's enabled skills (skill enabled and link enabled),
   * in skill order (`agent_skills.order`, then name).
   */
  inheritedPaths(workspaceId: string, agentId: string, repoId: string): Promise<SkillDocumentPaths[]>;
  /** (agent, path) pairs that reach agents of the workspace on this repo, own or via enabled skills. */
  usageRows(workspaceId: string, repoId: string): Promise<{ agentId: string; path: string }[]>;
}
