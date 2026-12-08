import { describe, it, expect } from 'vitest';
import {
  buildSmartDiff,
  selectCurrentFindings,
  type FindingAnchor,
  type ReviewFindings,
} from '../src/modules/smart-diff/domain-model/smart-diff.js';

const a = (file: string, startLine: number, dismissed = false): FindingAnchor => ({ file, startLine, dismissed });
const rev = (
  agentId: string | null,
  createdAt: string,
  findings: FindingAnchor[],
  kind: 'summary' | 'review' = 'review',
): ReviewFindings => ({ agentId, kind, createdAt: new Date(createdAt), findings });

describe('selectCurrentFindings', () => {
  it('keeps the newest review per agent and drops dismissed', () => {
    const out = selectCurrentFindings([
      rev('A', '2026-01-01', [a('x.ts', 10)]),
      rev('A', '2026-01-02', [a('x.ts', 12), a('x.ts', 5), a('x.ts', 12), a('x.ts', 30, true)]),
      rev('B', '2026-01-01', [a('y.ts', 1)]),
    ]);
    expect(out.map((f) => `${f.file}:${f.startLine}`)).toEqual(['x.ts:12', 'x.ts:5', 'x.ts:12', 'y.ts:1']);
  });

  it('excludes summary reviews', () => {
    expect(selectCurrentFindings([rev('A', '2026-01-01', [a('x.ts', 1)], 'summary')])).toEqual([]);
  });

  it('treats agentId null as one bucket (newest wins)', () => {
    const out = selectCurrentFindings([
      rev(null, '2026-01-01', [a('old.ts', 1)]),
      rev(null, '2026-01-03', [a('new.ts', 2)]),
    ]);
    expect(out).toEqual([a('new.ts', 2)]);
  });

  it('first review wins on equal createdAt', () => {
    const out = selectCurrentFindings([
      rev('A', '2026-01-01', [a('first.ts', 1)]),
      rev('A', '2026-01-01', [a('second.ts', 1)]),
    ]);
    expect(out).toEqual([a('first.ts', 1)]);
  });
});

describe('buildSmartDiff', () => {
  const f = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });

  it('groups by role in display order, keeps input order inside a bucket, skips empty groups', () => {
    const v = buildSmartDiff(
      [f('src/b.ts'), f('README.md'), f('pnpm-lock.yaml'), f('src/a.ts'), f('src/a.test.ts')],
      [],
    );
    expect(v.groups.map((g) => g.role)).toEqual(['core', 'tests', 'docs', 'boilerplate']);
    expect(v.groups[0]!.files.map((x) => x.path)).toEqual(['src/b.ts', 'src/a.ts']);
  });

  it('findingLines are sorted, unique and ignore unknown paths', () => {
    const v = buildSmartDiff([f('src/a.ts')], [a('src/a.ts', 12), a('src/a.ts', 5), a('src/a.ts', 12), a('nope.ts', 1)]);
    expect(v.groups[0]!.files[0]!.findingLines).toEqual([5, 12]);
    expect(v.groups).toHaveLength(1);
  });

  it('totalLines is the sum of additions and deletions', () => {
    expect(buildSmartDiff([f('a.ts', 3, 2), f('b.ts', 4, 1)], []).totalLines).toBe(10);
  });

  it('zero files', () => {
    expect(buildSmartDiff([], [])).toEqual({ groups: [], totalLines: 0 });
  });
});
