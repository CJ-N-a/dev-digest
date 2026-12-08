import { describe, it, expect } from 'vitest';
import { NotFoundError } from '../src/platform/errors.js';
import { GetSmartDiff } from '../src/modules/smart-diff/application-services/get-smart-diff.js';
import type { SmartDiffReader } from '../src/modules/smart-diff/domain-services/ports.js';
import type { ChangedFile, ReviewFindings } from '../src/modules/smart-diff/domain-model/smart-diff.js';

class InMemorySmartDiffReader implements SmartDiffReader {
  calls: string[] = [];
  constructor(
    private files: ChangedFile[] | undefined,
    private reviews: ReviewFindings[] = [],
  ) {}
  async listPrFiles() {
    this.calls.push('listPrFiles');
    return this.files;
  }
  async listReviewFindings() {
    this.calls.push('listReviewFindings');
    return this.reviews;
  }
}

const files: ChangedFile[] = [
  { path: 'src/a.ts', additions: 2, deletions: 1 },
  { path: 'src/b.ts', additions: 1, deletions: 0 },
];

describe('GetSmartDiff', () => {
  it('unknown PR -> NotFoundError', async () => {
    const uc = new GetSmartDiff(new InMemorySmartDiffReader(undefined));
    await expect(uc.execute({ workspaceId: 'w' }, 'p')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('files without reviews -> empty findingLines', async () => {
    const reader = new InMemorySmartDiffReader(files);
    const v = await new GetSmartDiff(reader).execute({ workspaceId: 'w' }, 'p');
    expect(v.groups).toHaveLength(1);
    expect(v.groups[0]!.files.every((f) => f.findingLines.length === 0)).toBe(true);
    expect(reader.calls).toEqual(['listPrFiles', 'listReviewFindings']);
  });

  it('uses the newest review per agent', async () => {
    const reader = new InMemorySmartDiffReader(files, [
      {
        agentId: 'X',
        kind: 'review',
        createdAt: new Date('2026-01-01'),
        findings: [{ file: 'src/a.ts', startLine: 10, dismissed: false }],
      },
      {
        agentId: 'X',
        kind: 'review',
        createdAt: new Date('2026-01-02'),
        findings: [{ file: 'src/a.ts', startLine: 3, dismissed: false }],
      },
      {
        agentId: 'Y',
        kind: 'review',
        createdAt: new Date('2026-01-01'),
        findings: [{ file: 'src/b.ts', startLine: 7, dismissed: false }],
      },
    ]);
    const v = await new GetSmartDiff(reader).execute({ workspaceId: 'w' }, 'p');
    const lines = Object.fromEntries(v.groups[0]!.files.map((f) => [f.path, f.findingLines]));
    expect(lines).toEqual({ 'src/a.ts': [3], 'src/b.ts': [7] });
  });
});
