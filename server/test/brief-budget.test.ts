import { describe, it, expect } from 'vitest';
import type { BriefInput, BriefInputKind } from '@devdigest/shared';
import {
  BRIEF_BUDGET_TOKENS,
  OVER_BUDGET_NOTE,
  fitBudget,
  mergeCuts,
  type BudgetPart,
} from '../src/modules/brief/domain-model/budget.js';

/** Independent estimate from the spec: (system + user chars) / 4 rounded up, parts joined by a 2-char separator. */
const tokens = (systemChars: number, parts: { text: string }[]) =>
  Math.ceil((systemChars + parts.reduce((n, p) => n + p.text.length, 0) + 2 * Math.max(0, parts.length - 1)) / 4);

const part = (kind: BriefInputKind, cutRank: number | null, chars = 400, extra: Partial<BudgetPart> = {}): BudgetPart => ({
  name: kind,
  kind,
  ref: null,
  text: 'x'.repeat(chars),
  cutRank,
  ...extra,
});

/** AC-56 order: documents, issues, description, blast callers, findings; files are protected. */
const chain = (): BudgetPart[] => [
  part('document', 1),
  part('issue', 2),
  part('description', 3),
  part('blast', 4),
  part('findings', 5),
  part('files', null),
];

describe('fitBudget (AC-55, AC-56, AC-57)', () => {
  it('the budget constant is 8,000 tokens (AC-55)', () => {
    expect(BRIEF_BUDGET_TOKENS).toBe(8000);
  });

  it('inputs that already fit are returned untouched with no cuts', () => {
    const r = fitBudget(0, chain(), 700);
    expect(r.cuts).toEqual([]);
    expect(r.parts).toHaveLength(6);
    expect(r.overBudget).toBe(false);
    expect(r.tokens).toBe(603); // 6 x 400 chars + 5 separators of 2 = 2410 chars
  });

  // k parts removed leave 400*(6-k) + 2*(5-k) chars: 2008, 1606, 1204, 802, 400 -> 502, 402, 301, 201, 100 tokens
  const steps: [number, number][] = [
    [502, 1],
    [402, 2],
    [301, 3],
    [201, 4],
    [100, 5],
  ];
  for (const [limit, k] of steps) {
    it(`limit ${limit}: exactly the first ${k} cut positions are left out, in AC-56 order, and the request fits`, () => {
      const r = fitBudget(0, chain(), limit);
      expect(r.cuts.map((c) => c.kind)).toEqual(['document', 'issue', 'description', 'blast', 'findings'].slice(0, k));
      expect(r.cuts.every((c) => c.status === 'left_out')).toBe(true);
      expect(r.tokens).toBeLessThanOrEqual(limit);
      expect(tokens(0, r.parts)).toBe(r.tokens);
      expect(r.overBudget).toBe(false);
      expect(r.parts.map((p) => p.kind)).toContain('files');
    });
  }

  it('cuts by rank, not by position in the array', () => {
    const shuffled = [part('findings', 5), part('files', null), part('document', 1), part('blast', 4)];
    // 4 x 400 + 6 = 1606 -> 402 tokens; one cut (-> 301 tokens) is enough at limit 350
    const r = fitBudget(0, shuffled, 350);
    expect(r.cuts.map((c) => c.kind)).toEqual(['document']);
  });

  it('with equal rank the later part is cut first (last document first)', () => {
    const docs = [part('document', 1, 400, { ref: 'a.md' }), part('document', 1, 400, { ref: 'b.md' }), part('files', null)];
    const r = fitBudget(0, docs, 230); // 1204 chars -> 301 tokens; one cut -> 802 chars -> 201
    expect(r.cuts).toEqual([{ kind: 'document', ref: 'b.md', status: 'left_out' }]);
    expect(r.parts.map((p) => p.ref)).toEqual(['a.md', null]);
  });

  it('a part is shortened first and only left out when the shortest version still does not fit (AC-57)', () => {
    const mk = () => [part('description', 3, 400, { levels: ['y'.repeat(100)] }), part('files', null, 100)];
    // full: 400 + 100 + 2 = 502 chars -> 126 tokens; shortened: 202 chars -> 51 tokens
    const shortened = fitBudget(0, mk(), 60);
    expect(shortened.cuts).toEqual([{ kind: 'description', ref: null, status: 'shortened' }]);
    expect(shortened.parts[0]!.text).toBe('y'.repeat(100));
    expect(shortened.overBudget).toBe(false);

    const gone = fitBudget(0, mk(), 30); // 100 chars of the protected part alone = 25 tokens
    expect(gone.cuts).toEqual([{ kind: 'description', ref: null, status: 'left_out' }]); // one entry, final status
    expect(gone.parts.map((p) => p.kind)).toEqual(['files']);
    expect(gone.overBudget).toBe(false);
  });

  it('walks through every level in order before leaving a part out', () => {
    const p = [part('blast', 4, 400, { levels: ['a'.repeat(200), 'b'.repeat(40)] }), part('files', null, 100)];
    const r = fitBudget(0, p, 40); // 40 + 100 + 2 = 142 chars -> 36 tokens fits only at the last level
    expect(r.parts[0]!.text).toBe('b'.repeat(40));
    expect(r.cuts).toEqual([{ kind: 'blast', ref: null, status: 'shortened' }]);
  });

  it('the system message counts toward the limit (AC-55)', () => {
    const parts = () => [part('description', 3, 100), part('files', null, 100)]; // 202 chars
    expect(fitBudget(0, parts(), 51).cuts).toEqual([]);
    const withSystem = fitBudget(400, parts(), 151); // 602 chars -> 151 tokens: fits
    expect(withSystem.cuts).toEqual([]);
    expect(fitBudget(400, parts(), 150).cuts.map((c) => c.kind)).toEqual(['description']); // 151 > 150
  });

  it('protected parts are never cut: only protected parts left means overBudget (CR-3)', () => {
    const r = fitBudget(0, chain(), 50);
    expect(r.cuts.map((c) => c.kind)).toEqual(['document', 'issue', 'description', 'blast', 'findings']);
    expect(r.parts.map((p) => p.kind)).toEqual(['files']);
    expect(r.parts[0]!.text).toBe('x'.repeat(400));
    expect(r.tokens).toBe(100);
    expect(r.overBudget).toBe(true);
  });

  it('terminates with many large protected parts and nothing cuttable (CR-3)', () => {
    const many = Array.from({ length: 200 }, (_, i) => part('files', null, 300, { ref: `f${i}` }));
    const r = fitBudget(1000, many, 8000);
    expect(r.parts).toHaveLength(200);
    expect(r.cuts).toEqual([]);
    expect(r.overBudget).toBe(true);
    expect(r.tokens).toBeGreaterThan(8000);
  });

  it('does not mutate the input parts', () => {
    const input = chain();
    const copy = JSON.parse(JSON.stringify(input));
    fitBudget(0, input, 100);
    expect(JSON.parse(JSON.stringify(input))).toEqual(copy);
  });
});

describe('mergeCuts (AC-57, CR-3)', () => {
  const ok = (kind: BriefInputKind, ref: string | null = null): BriefInput => ({ kind, ref, status: 'ok', note: null });

  it('a shortened cut replaces the ok entry of the same kind and ref', () => {
    const out = mergeCuts([ok('title'), ok('description')], [{ kind: 'description', ref: null, status: 'shortened' }], false);
    expect(out).toEqual([
      ok('title'),
      { kind: 'description', ref: null, status: 'shortened', note: 'shortened for the input budget' },
    ]);
  });

  it('a left_out cut records left_out with a fixed note', () => {
    const out = mergeCuts([ok('findings', '3 findings')], [{ kind: 'findings', ref: '3 findings', status: 'left_out' }], false);
    expect(out).toEqual([{ kind: 'findings', ref: '3 findings', status: 'left_out', note: 'left out for the input budget' }]);
  });

  it('an earlier incomplete status survives: the cut is appended instead of replacing it', () => {
    const incomplete: BriefInput = { kind: 'blast', ref: null, status: 'incomplete', note: 'index_partial' };
    const out = mergeCuts([incomplete], [{ kind: 'blast', ref: null, status: 'shortened' }], false);
    expect(out[0]).toEqual(incomplete);
    expect(out[1]).toMatchObject({ kind: 'blast', status: 'shortened' });
    expect(out).toHaveLength(2);
  });

  it('over budget adds one files entry with status incomplete and the fixed note (CR-3)', () => {
    const out = mergeCuts([ok('files', '205 files')], [], true);
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({ kind: 'files', ref: null, status: 'incomplete', note: OVER_BUDGET_NOTE });
  });

  it('no cuts and within budget returns the same entries and does not mutate the input', () => {
    const input = [ok('title'), ok('files', '1 files')];
    const out = mergeCuts(input, [], false);
    expect(out).toEqual(input);
    expect(input).toHaveLength(2);
  });
});
