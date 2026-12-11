import { describe, it, expect } from 'vitest';
import { getFindings } from '../src/tools/get-findings.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { PULL, REPO, REVIEW, RUN_DONE, RUN_FAILED, RUN_RUNNING, finding, makeDeps } from './helpers/fixtures.js';

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;
type Sc = { run_id: string | null; status: string; verdict: string; findings: { title: string }[]; total_findings: number; truncated?: boolean; hint?: string };

function deps(extra: Record<string, () => { status?: number; json: unknown }> = {}) {
  const { fetch, calls } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/pulls': () => ({ json: [PULL] }),
    'GET /agents': () => ({ json: [{ id: 'a1', name: 'General Reviewer', enabled: true }, { id: 'a2', name: 'Sec', enabled: true }] }),
    'GET /pulls/p1/reviews': () => ({ json: [REVIEW] }),
    ...extra,
  });
  return { d: makeDeps(fetch), calls };
}

describe('get_findings by run_id', () => {
  it('done run -> verdict and findings', async () => {
    const { d } = deps({ [`GET /runs/${RUN_ID}`]: () => ({ json: RUN_DONE }) });
    const r = await getFindings(d, { run_id: RUN_ID });
    const sc = r.structuredContent as Sc;
    expect(sc.verdict).toBe('request_changes');
    expect(sc.findings.map((f) => f.title)).toEqual(['Secret leaked', 'Unchecked', 'Nit']);
  });
  it('severity_min and limit', async () => {
    const { d } = deps({ [`GET /runs/${RUN_ID}`]: () => ({ json: RUN_DONE }) });
    const w = (await getFindings(d, { run_id: RUN_ID, severity_min: 'WARNING' })).structuredContent as Sc;
    expect(w.findings).toHaveLength(2);
    const l = (await getFindings(d, { run_id: RUN_ID, limit: 1 })).structuredContent as Sc;
    expect(l.findings).toHaveLength(1);
    expect(l.truncated).toBe(true);
    expect(l.hint).toBeDefined();
  });
  it('running -> status running, not an error', async () => {
    const { d } = deps({ [`GET /runs/${RUN_ID}`]: () => ({ json: RUN_RUNNING }) });
    const r = await getFindings(d, { run_id: RUN_ID });
    expect(r.isError).toBeUndefined();
    expect((r.structuredContent as Sc).status).toBe('running');
  });
  it('404 -> isError mentioning repo and pr', async () => {
    const { d } = deps({ [`GET /runs/${RUN_ID}`]: () => ({ status: 404, json: { error: { code: 'not_found', message: 'Run not found' } } }) });
    const r = await getFindings(d, { run_id: RUN_ID });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('repo and pr');
  });
  it('failed -> isError with the run error', async () => {
    const { d } = deps({ [`GET /runs/${RUN_ID}`]: () => ({ json: RUN_FAILED }) });
    const r = await getFindings(d, { run_id: RUN_ID });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('model exploded');
  });
});

describe('get_findings by repo + pr', () => {
  it('latest review; run_id nullable for seeded reviews', async () => {
    const { d } = deps({ 'GET /pulls/p1/reviews': () => ({ json: [{ ...REVIEW, run_id: null }] }) });
    const sc = (await getFindings(d, { repo: 'acme/payments-api', pr: 7 })).structuredContent as Sc;
    expect(sc.run_id).toBeNull();
    expect(sc.total_findings).toBe(3);
  });
  it('agent filter picks that agent review', async () => {
    const other = { ...REVIEW, id: 'rv2', agent_id: 'a2', findings: [finding({ title: 'Other' })] };
    const { d } = deps({ 'GET /pulls/p1/reviews': () => ({ json: [REVIEW, other] }) });
    const sc = (await getFindings(d, { repo: 'acme/payments-api', pr: 7, agent: 'Sec' })).structuredContent as Sc;
    expect(sc.findings.map((f) => f.title)).toEqual(['Other']);
  });
  it('no reviews -> isError mentioning run_agent_on_pr', async () => {
    const { d } = deps({ 'GET /pulls/p1/reviews': () => ({ json: [] }) });
    const r = await getFindings(d, { repo: 'acme/payments-api', pr: 7 });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('run_agent_on_pr');
  });
  it('no arguments -> isError', async () => {
    const { d } = deps();
    const r = await getFindings(d, {});
    expect(r.isError).toBe(true);
  });
  it('dismissed findings are never returned', async () => {
    const { d } = deps();
    const r = await getFindings(d, { repo: 'acme/payments-api', pr: 7 });
    expect(text(r)).not.toContain('Dismissed');
  });
});
