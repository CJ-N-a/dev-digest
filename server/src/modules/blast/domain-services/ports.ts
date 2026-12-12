import type { BlastResult } from '../../repo-intel/types.js';

export interface BlastPull {
  id: string;
  repoId: string;
  repoFullName: string;
  headSha: string;
  changedFiles: string[];
}

export interface BlastPullReader {
  /** Stored pr_files paths; `undefined` when the PR is not in the workspace. */
  getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined>;
}

export interface BlastIndex {
  /** Satisfied by the repo-intel facade; reads the prebuilt index, never throws. */
  getBlastRadius(repoId: string, changedFiles: string[]): Promise<BlastResult>;
}

export interface BlastLog {
  info(msg: string, data: Record<string, unknown>): void;
}
