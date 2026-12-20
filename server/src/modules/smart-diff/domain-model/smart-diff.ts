import type { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from './classify.js';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface FindingAnchor {
  file: string;
  startLine: number;
  dismissed: boolean;
}

export interface ReviewFindings<F extends FindingAnchor = FindingAnchor> {
  agentId: string | null;
  kind: 'summary' | 'review';
  createdAt: Date;
  findings: F[];
}

export interface SmartDiffFileView {
  path: string;
  additions: number;
  deletions: number;
  findingLines: number[];
}

export interface SmartDiffGroupView {
  role: SmartDiffRole;
  files: SmartDiffFileView[];
}

export interface SmartDiffView {
  groups: SmartDiffGroupView[];
  totalLines: number;
}

/**
 * Current findings: `kind === 'review'` only; per agent bucket (`null` is its
 * own bucket) the newest review (first on ties); union of their findings
 * without the dismissed ones.
 */
export function selectCurrentFindings<F extends FindingAnchor = FindingAnchor>(
  reviews: ReviewFindings<F>[],
): F[] {
  const newest = new Map<string, ReviewFindings<F>>();
  for (const r of reviews) {
    if (r.kind !== 'review') continue;
    const key = r.agentId ?? '';
    const prev = newest.get(key);
    if (!prev || r.createdAt.getTime() > prev.createdAt.getTime()) newest.set(key, r);
  }
  return [...newest.values()].flatMap((r) => r.findings).filter((f) => !f.dismissed);
}

export function buildSmartDiff(files: ChangedFile[], current: FindingAnchor[]): SmartDiffView {
  const linesByPath = new Map<string, Set<number>>();
  for (const a of current) {
    const set = linesByPath.get(a.file) ?? new Set<number>();
    set.add(a.startLine);
    linesByPath.set(a.file, set);
  }
  const buckets = new Map<SmartDiffRole, SmartDiffFileView[]>();
  let totalLines = 0;
  for (const f of files) {
    totalLines += f.additions + f.deletions;
    const role = classifyFile(f.path);
    const list = buckets.get(role) ?? [];
    list.push({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      findingLines: [...(linesByPath.get(f.path) ?? [])].sort((a, b) => a - b),
    });
    buckets.set(role, list);
  }
  const groups: SmartDiffGroupView[] = [];
  for (const role of SMART_DIFF_ROLE_ORDER) {
    const list = buckets.get(role);
    if (list && list.length > 0) groups.push({ role, files: list });
  }
  return { groups, totalLines };
}
