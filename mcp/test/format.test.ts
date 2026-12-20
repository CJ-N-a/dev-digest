import { describe, it, expect } from 'vitest';
import { DEFAULT_LIMIT, MAX_LIMIT, MAX_OUTPUT_CHARS } from '../src/constants.js';
import { formatBlast, runningResult, selectFindings, toCompactConventions, toReviewResult, truncate } from '../src/tools/format.js';
import { BLAST, CONVENTIONS, REVIEW, makeFindings } from './helpers/fixtures.js';

describe('selectFindings', () => {
  it('sorts by severity then file then line and drops dismissed', () => {
    const r = selectFindings(REVIEW.findings, { limit: 20 });
    expect(r.findings.map((f) => f.title)).toEqual(['Secret leaked', 'Unchecked', 'Nit']);
    expect(r.total).toBe(3);
    expect(r.truncated).toBe(false);
  });
  it('severity_min filters', () => {
    const r = selectFindings(REVIEW.findings, { severityMin: 'WARNING', limit: 20 });
    expect(r.findings.map((f) => f.severity)).toEqual(['CRITICAL', 'WARNING']);
  });
  it('limit truncates and reports total', () => {
    const r = selectFindings(REVIEW.findings, { limit: 1 });
    expect(r.findings).toHaveLength(1);
    expect(r.total).toBe(3);
    expect(r.truncated).toBe(true);
  });
  it('AC4: 50 huge findings stay within the char budget', () => {
    const r = toReviewResult({ ...REVIEW, findings: makeFindings(50, { rationaleChars: 2000 }) }, { limit: MAX_LIMIT });
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS + 1000);
    expect(r.truncated).toBe(true);
    expect(r.total_findings).toBe(50);
  });
  it('AC4: default limit is under 5k tokens', () => {
    const r = toReviewResult({ ...REVIEW, findings: makeFindings(50, { rationaleChars: 2000 }) }, { limit: DEFAULT_LIMIT });
    expect(Math.ceil(JSON.stringify(r).length / 4)).toBeLessThan(5000);
  });
});

describe('helpers', () => {
  it('truncate', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
  });
  it('runningResult hint contains the run id', () => {
    expect(runningResult('run-9').hint).toContain('run-9');
  });
  it('toCompactConventions keeps accepted only with evidence', () => {
    const r = toCompactConventions(CONVENTIONS, 'acme/payments-api');
    expect(r.total).toBe(1);
    expect(r.conventions[0]).toEqual({ rule: 'Use named exports', category: 'style', evidence: 'src/a.ts:3-9' });
  });
});

describe('formatBlast', () => {
  it('lists quiet symbols and the empty-symbols line', () => {
    expect(formatBlast(BLAST as never, 'acme/x', 7)).toContain('No downstream callers: beta');
    const empty = { ...BLAST, changed_symbols: [], downstream: [] };
    expect(formatBlast(empty as never, 'acme/x', 7)).toContain('No indexed symbols in the changed files.');
  });
});
