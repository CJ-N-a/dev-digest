import type { SmartDiff } from '@devdigest/shared';
import type { SmartDiffView } from './domain-model/smart-diff.js';

export function toSmartDiffDto(view: SmartDiffView): SmartDiff {
  return {
    groups: view.groups.map((g) => ({
      role: g.role,
      files: g.files.map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        finding_lines: f.findingLines,
      })),
    })),
    split_suggestion: { too_big: false, total_lines: view.totalLines, proposed_splits: [] },
  };
}
