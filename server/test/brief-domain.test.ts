import { describe, it, expect } from 'vitest';
import { BriefModelOutput, PrBriefRecord, PrBrief } from '@devdigest/shared';
import { newSideRanges, nearestKnownLine, formatRange } from '../src/modules/brief/domain-model/ranges.js';
import { buildKnown, type KnownSets } from '../src/modules/brief/domain-model/known.js';
import { groundBrief } from '../src/modules/brief/domain-model/grounding.js';
import { BRIEF_LIMITS, isBriefStale } from '../src/modules/brief/domain-model/brief.js';
import type { BlastRadiusView } from '../src/modules/blast/domain-model/blast-radius.js';

type Out = ReturnType<typeof BriefModelOutput.parse>;

const risk = (over: Partial<Out['risks'][number]> = {}): Out['risks'][number] => ({
  kind: 'logic',
  title: 'A risk',
  explanation: 'Because.',
  severity: 'high',
  file_refs: ['src/a.ts'],
  ...over,
});
const focus = (file: string, line: number, reason = 'look here'): Out['review_focus'][number] => ({ file, line, reason });
const out = (over: Partial<Out> = {}): Out => ({ summary: 'S', risks: [], review_focus: [], ...over });

/** Known sets: src/a.ts has lines 10-12 and 20-22; docs/b.md is a known file without lines. */
const known = (): KnownSets => ({
  files: new Set(['src/a.ts', 'src/b.ts', 'docs/b.md']),
  lines: new Map([['src/a.ts', [{ start: 10, end: 12 }, { start: 20, end: 22 }]], ['src/b.ts', [{ start: 1, end: 3 }]]]),
});

describe('newSideRanges (A11, AC-58, AC-49)', () => {
  it('reads +start,count of each hunk header', () => {
    const patch = ['@@ -1,3 +10,5 @@ function x()', '+a', '@@ -40,2 +60,2 @@', ' c'].join('\n');
    expect(newSideRanges(patch, 20)).toEqual([
      { start: 10, end: 14 },
      { start: 60, end: 61 },
    ]);
  });

  it('+start,0 yields no range', () => {
    expect(newSideRanges('@@ -5,2 +7,0 @@', 20)).toEqual([]);
  });

  it('+start without a count means one line', () => {
    expect(newSideRanges('@@ -5 +7 @@', 20)).toEqual([{ start: 7, end: 7 }]);
  });

  it('returns at most max ranges, in file order', () => {
    const patch = [1, 2, 3, 4].map((n) => `@@ -1,1 +${n * 10},2 @@`).join('\n');
    expect(newSideRanges(patch, 2)).toEqual([
      { start: 10, end: 11 },
      { start: 20, end: 21 },
    ]);
  });

  it('null or empty patch has no ranges', () => {
    expect(newSideRanges(null, 20)).toEqual([]);
    expect(newSideRanges('', 20)).toEqual([]);
  });

  it('ignores content lines that look like hunk headers only when not at line start', () => {
    expect(newSideRanges('+@@ -1,1 +99,9 @@\n@@ -1,1 +5,1 @@', 20)).toEqual([{ start: 5, end: 5 }]);
  });
});

describe('formatRange (AC-49)', () => {
  it('prints path:N for one line and path:A-B for a run', () => {
    expect(formatRange('a.ts', { start: 7, end: 7 })).toBe('a.ts:7');
    expect(formatRange('a.ts', { start: 7, end: 9 })).toBe('a.ts:7-9');
  });
});

describe('nearestKnownLine (AC-74, A4)', () => {
  const ranges = [{ start: 10, end: 12 }, { start: 20, end: 22 }];
  it('snaps a line below, between and above the ranges', () => {
    expect(nearestKnownLine(ranges, 1)).toBe(10);
    expect(nearestKnownLine(ranges, 13)).toBe(12);
    expect(nearestKnownLine(ranges, 19)).toBe(20);
    expect(nearestKnownLine(ranges, 99)).toBe(22);
  });
  it('a tie goes to the lower line', () => {
    // 16 is 4 away from 12 and 4 away from 20
    expect(nearestKnownLine(ranges, 16)).toBe(12);
  });
  it('is undefined without ranges', () => {
    expect(nearestKnownLine([], 5)).toBeUndefined();
  });
});

describe('buildKnown (Terms: known files / lines)', () => {
  const blast = {
    changedSymbols: [{ name: 'f', file: 'src/sym.ts', kind: 'function' }],
    downstream: [{ symbol: 'f', callers: [{ name: 'g', file: 'src/caller.ts', line: 9 }], endpointsAffected: [], cronsAffected: [] }],
  } as unknown as BlastRadiusView;

  it('known files = PR files + blast symbol and caller files + finding files', () => {
    const k = buildKnown([{ path: 'src/a.ts', ranges: [] }], blast, [{ file: 'src/find.ts' }]);
    expect([...k.files].sort()).toEqual(['src/a.ts', 'src/caller.ts', 'src/find.ts', 'src/sym.ts']);
  });

  it('without a blast radius only PR files and finding files are known', () => {
    const k = buildKnown([{ path: 'src/a.ts', ranges: [] }], null, []);
    expect([...k.files]).toEqual(['src/a.ts']);
  });

  it('known lines exist only for PR files that have ranges', () => {
    const k = buildKnown(
      [
        { path: 'src/a.ts', ranges: [{ start: 1, end: 2 }] },
        { path: 'bin.png', ranges: [] },
      ],
      blast,
      [],
    );
    expect(k.lines.get('src/a.ts')).toEqual([{ start: 1, end: 2 }]);
    expect(k.lines.has('bin.png')).toBe(false);
    expect(k.lines.has('src/sym.ts')).toBe(false);
  });

  it('known lines also hold blast caller lines and current-finding start lines (spec Terms)', () => {
    const k = buildKnown(
      [{ path: 'src/a.ts', ranges: [{ start: 20, end: 22 }] }],
      blast,
      [
        { file: 'src/a.ts', startLine: 5 },
        { file: 'src/find.ts', startLine: 40 },
      ],
    );
    expect(k.lines.get('src/caller.ts')).toEqual([{ start: 9, end: 9 }]);
    expect(k.lines.get('src/find.ts')).toEqual([{ start: 40, end: 40 }]);
    expect(k.lines.get('src/a.ts')).toEqual([
      { start: 5, end: 5 },
      { start: 20, end: 22 },
    ]);
  });

  it('a focus item on a blast caller file is kept on its caller line (AC-74, AC-75)', () => {
    const k = buildKnown([{ path: 'src/a.ts', ranges: [{ start: 1, end: 2 }] }], blast, []);
    const g = groundBrief(out({ review_focus: [focus('src/caller.ts', 9), focus('src/caller.ts', 30, 'moved')] }), k);
    expect(g.reviewFocus.map((f) => `${f.file}:${f.line}`)).toEqual(['src/caller.ts:9']);
  });
});

describe('groundBrief files (AC-70 to AC-73)', () => {
  it('AC-70: drops focus items on unknown files', () => {
    const g = groundBrief(out({ review_focus: [focus('nope.ts', 1), focus('src/a.ts', 11)] }), known());
    expect(g.reviewFocus.map((f) => `${f.file}:${f.line}`)).toEqual(['src/a.ts:11']);
    expect(g.counts.droppedFocus).toBe(1);
  });

  it('AC-71: removes unknown file refs from a risk and keeps the known ones', () => {
    const g = groundBrief(out({ risks: [risk({ file_refs: ['ghost.ts', 'src/b.ts'] })] }), known());
    expect(g.risks).toHaveLength(1);
    expect(g.risks[0]!.fileRefs).toEqual(['src/b.ts']);
  });

  it('AC-72: drops a risk with no known file ref left', () => {
    const g = groundBrief(out({ risks: [risk({ file_refs: ['ghost.ts'] }), risk({ title: 'kept' })] }), known());
    expect(g.risks.map((r) => r.title)).toEqual(['kept']);
    expect(g.counts.droppedRisks).toBe(1);
  });

  it('AC-72: a risk with an empty file_refs list is dropped', () => {
    expect(groundBrief(out({ risks: [risk({ file_refs: [] })] }), known()).risks).toEqual([]);
  });

  it('AC-73: drops a risk with an empty (whitespace) title', () => {
    expect(groundBrief(out({ risks: [risk({ title: '   ' })] }), known()).risks).toEqual([]);
  });

  it('AC-73: drops a focus item with an empty reason', () => {
    expect(groundBrief(out({ review_focus: [focus('src/a.ts', 11, '  ')] }), known()).reviewFocus).toEqual([]);
  });

  it('a risk may stay on a known file that has no lines (spec: risks on it kept)', () => {
    const g = groundBrief(out({ risks: [risk({ file_refs: ['docs/b.md'] })] }), known());
    expect(g.risks[0]!.fileRefs).toEqual(['docs/b.md']);
  });
});

describe('groundBrief lines (AC-74, AC-75, AC-76, AC-77)', () => {
  it('AC-74: a line outside the known lines moves to the nearest known line', () => {
    const g = groundBrief(out({ review_focus: [focus('src/a.ts', 15)] }), known());
    // 15 is 3 from 12 and 5 from 20
    expect(g.reviewFocus[0]!.line).toBe(12);
    expect(g.counts.moved).toBe(1);
  });

  it('AC-74: a line inside a known range is kept, not counted as moved', () => {
    const g = groundBrief(out({ review_focus: [focus('src/a.ts', 21)] }), known());
    expect(g.reviewFocus[0]!.line).toBe(21);
    expect(g.counts.moved).toBe(0);
  });

  it('AC-74 tie: lower line wins', () => {
    expect(groundBrief(out({ review_focus: [focus('src/a.ts', 16)] }), known()).reviewFocus[0]!.line).toBe(12);
  });

  it('AC-75: a known file without known lines drops the focus item', () => {
    const g = groundBrief(out({ review_focus: [focus('docs/b.md', 1)] }), known());
    expect(g.reviewFocus).toEqual([]);
    expect(g.counts.droppedFocus).toBe(1);
  });

  it('AC-76: keeps the model order', () => {
    const g = groundBrief(
      out({ review_focus: [focus('src/b.ts', 2, 'one'), focus('src/a.ts', 11, 'two'), focus('src/a.ts', 21, 'three')] }),
      known(),
    );
    expect(g.reviewFocus.map((f) => f.reason)).toEqual(['one', 'two', 'three']);
  });

  it('AC-77: same file and line twice keeps only the first', () => {
    const g = groundBrief(out({ review_focus: [focus('src/a.ts', 11, 'first'), focus('src/a.ts', 11, 'second')] }), known());
    expect(g.reviewFocus.map((f) => f.reason)).toEqual(['first']);
  });

  it('AC-77: two items that land on the same line after moving keep only the first', () => {
    const g = groundBrief(out({ review_focus: [focus('src/a.ts', 12, 'first'), focus('src/a.ts', 13, 'second')] }), known());
    expect(g.reviewFocus.map((f) => f.reason)).toEqual(['first']);
  });

  it('a line in the 25th hunk stays when the known ranges hold all 25 hunks (CR-5)', () => {
    const lines = new Map([['big.ts', Array.from({ length: 25 }, (_, i) => ({ start: i * 10 + 1, end: i * 10 + 2 }))]]);
    const k: KnownSets = { files: new Set(['big.ts']), lines };
    // hunk 25 = lines 241-242
    const g = groundBrief(out({ review_focus: [focus('big.ts', 241)] }), k);
    expect(g.reviewFocus[0]!.line).toBe(241);
    expect(g.counts.moved).toBe(0);
  });
});

describe('groundBrief output caps (AC-67)', () => {
  it('cuts the summary to 600 characters', () => {
    expect(groundBrief(out({ summary: 'x'.repeat(900) }), known()).summary).toHaveLength(600);
  });

  it('keeps at most 8 risks', () => {
    const risks = Array.from({ length: 12 }, (_, i) => risk({ title: `r${i}` }));
    const g = groundBrief(out({ risks }), known());
    expect(g.risks.map((r) => r.title)).toEqual(risks.slice(0, 8).map((r) => r.title));
  });

  it('keeps at most 10 focus items', () => {
    const file = new Map([['f.ts', Array.from({ length: 14 }, (_, i) => ({ start: i + 1, end: i + 1 }))]]);
    const k: KnownSets = { files: new Set(['f.ts']), lines: file };
    const items = Array.from({ length: 14 }, (_, i) => focus('f.ts', i + 1, `u${i}`));
    const g = groundBrief(out({ review_focus: items }), k);
    expect(g.reviewFocus).toHaveLength(10);
    expect(g.reviewFocus[9]!.reason).toBe('u9');
  });

  it('cuts reason and risk title to 200 characters', () => {
    const g = groundBrief(
      out({ risks: [risk({ title: 't'.repeat(300) })], review_focus: [focus('src/a.ts', 11, 'r'.repeat(300))] }),
      known(),
    );
    expect(g.risks[0]!.title).toHaveLength(200);
    expect(g.reviewFocus[0]!.reason).toHaveLength(200);
  });

  it('cuts the risk explanation to 300 characters (CR-4)', () => {
    const g = groundBrief(out({ risks: [risk({ explanation: 'e'.repeat(500) })] }), known());
    expect(g.risks[0]!.explanation).toHaveLength(300);
  });

  it('BRIEF_LIMITS carry the spec numbers', () => {
    expect(BRIEF_LIMITS).toMatchObject({
      titleChars: 300,
      descriptionChars: 4000,
      maxRangesPerFile: 20,
      maxFiles: 200,
      inputTokens: 8000,
      summaryChars: 600,
      maxRisks: 8,
      maxFocus: 10,
      reasonChars: 200,
      riskTitleChars: 200,
      outputTokens: 2500,
    });
  });
});

describe('contracts (AC-36, AC-66)', () => {
  it('BriefModelOutput rejects output without review_focus', () => {
    expect(BriefModelOutput.safeParse({ summary: 's', risks: [] }).success).toBe(false);
  });

  it('BriefModelOutput accepts summary, risks and review focus', () => {
    expect(BriefModelOutput.safeParse(out({ risks: [risk()], review_focus: [focus('a.ts', 1)] })).success).toBe(true);
  });

  it('PrBrief requires summary and review_focus', () => {
    expect(PrBrief.safeParse({ risks: { risks: [] }, intent: null, blast: null }).success).toBe(false);
  });

  it('PrBriefRecord rejects a focus line below 1', () => {
    const rec = {
      pr_id: 'p',
      summary: 's',
      risks: { risks: [] },
      review_focus: [{ file: 'a.ts', line: 0, reason: 'r' }],
      intent: null,
      blast: null,
      head_sha: 'h',
      stale: false,
      model: 'openai/gpt-4.1',
      tokens_in: 1,
      tokens_out: 1,
      cost_usd: null,
      created_at: '2026-01-01T00:00:00.000Z',
      inputs: [],
    };
    expect(PrBriefRecord.safeParse(rec).success).toBe(false);
    expect(PrBriefRecord.safeParse({ ...rec, review_focus: [{ file: 'a.ts', line: 1, reason: 'r' }] }).success).toBe(true);
  });
});

describe('isBriefStale (AC-31)', () => {
  it('is stale when the stored head differs from the brief head', () => {
    expect(isBriefStale({ headSha: 'a' }, 'b')).toBe(true);
    expect(isBriefStale({ headSha: 'a' }, 'a')).toBe(false);
  });
});
