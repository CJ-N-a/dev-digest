import type { ChangedFile, ReviewFindings } from '../domain-model/smart-diff.js';

export interface SmartDiffReader {
  /**
   * Stored `pr_files` in stored (GitHub) order; `undefined` when the PR is not
   * in the workspace.
   */
  listPrFiles(workspaceId: string, prId: string): Promise<ChangedFile[] | undefined>;
  /** Every review of the PR, any kind, with finding anchors. */
  listReviewFindings(workspaceId: string, prId: string): Promise<ReviewFindings[]>;
}
