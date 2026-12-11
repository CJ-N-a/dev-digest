import { describe, it, expect, vi } from 'vitest';
import { runAgentOnPr } from '../src/tools/run-agent-on-pr.js';
import { createFakeFetch, unreachableFetch, type FakeRoute } from './helpers/fake-fetch.js';
import { AGENTS, PULL, PULL_DETAIL, REPO, REVIEW, RUN_DONE, RUN_FAILED, RUN_RUNNING, makeDeps } from './helpers/fixtures.js';

const ARGS = { repo: 'acme/payments-api', pr: 7, agent: 'General Reviewer' };
const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;
type Sc = { status: string; verdict: string | null; hint?: string; findings: unknown[] };

function setup(runs: FakeRoute, over: Record<string, FakeRoute> = {}) {
  const { fetch, calls } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/pulls': () => ({ json: [PULL] }),
    'GET /agents': () => ({ json: AGENTS }),
    'GET /pulls/p1': () => ({ json: PULL_DETAIL }),
    'POST /pulls/p1/review': () => ({ json: { runs: [{ run_id: 'run-1', agent_id: 'a1', agent_name: 'General Reviewer' }] } }),
    'GET /runs/run-1': runs,
    'GET /pulls/p1/reviews': () => ({ json: [REVIEW] }),
    ...over,
  });
  return { fetch, calls };
}

describe('run_agent_on_pr', () => {
  it('success: call order, polling, compact result', async () => {
    let n = 0;
    const { fetch, calls } = setup(() => ({ json: ++n < 2 ? RUN_RUNNING : RUN_DONE }));
    const r = await runAgentOnPr(makeDeps(fetch), ARGS);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /repos',
      'GET /repos/r1/pulls',
      'GET /agents',
      'GET /pulls/p1',
      'POST /pulls/p1/review',
      'GET /runs/run-1',
      'GET /runs/run-1',
      'GET /pulls/p1/reviews',
    ]);
    expect(calls[4]!.body).toEqual({ agentId: 'a1' });
    const sc = r.structuredContent as Sc;
    expect(sc.status).toBe('done');
    expect(sc.verdict).toBe('request_changes');
    expect(sc.findings).toHaveLength(3);
  });

  it('unknown repo / PR / agent -> isError and no POST', async () => {
    for (const args of [{ ...ARGS, repo: 'x/y' }, { ...ARGS, pr: 99 }, { ...ARGS, agent: 'nobody' }]) {
      const { fetch, calls } = setup(() => ({ json: RUN_DONE }));
      const r = await runAgentOnPr(makeDeps(fetch), args);
      expect(r.isError).toBe(true);
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    }
  });

  it('empty diff run -> isError mentioning the empty diff', async () => {
    const { fetch } = setup(() => ({
      json: { ...RUN_FAILED, error: 'PR diff is empty — no changed files to review. Sync the PR' },
    }));
    const r = await runAgentOnPr(makeDeps(fetch), ARGS);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('diff is empty');
    expect(text(r)).toContain('run_agent_on_pr again');
  });

  it('POST 429 -> rate limit message', async () => {
    const { fetch } = setup(() => ({ json: RUN_DONE }), {
      'POST /pulls/p1/review': () => ({ status: 429, json: { error: { code: 'rate_limited', message: 'slow down' } } }),
    });
    const r = await runAgentOnPr(makeDeps(fetch), ARGS);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('rate limit');
  });

  it('failed run -> isError with run error', async () => {
    const { fetch } = setup(() => ({ json: RUN_FAILED }));
    const r = await runAgentOnPr(makeDeps(fetch), ARGS);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('model exploded');
  });

  it('timeout -> status running with hint, bounded polling', async () => {
    const { fetch, calls } = setup(() => ({ json: RUN_RUNNING }));
    const deps = makeDeps(fetch);
    const r = await runAgentOnPr(deps, ARGS);
    expect(r.isError).toBeUndefined();
    const sc = r.structuredContent as Sc;
    expect(sc.status).toBe('running');
    expect(sc.hint).toContain('get_findings');
    expect(sc.hint).toContain('run-1');
    const polls = calls.filter((c) => c.path === '/runs/run-1').length;
    expect(polls).toBeLessThanOrEqual(deps.config.runTimeoutMs / deps.config.pollIntervalMs + 1);
  });

  it('reports progress with total = runTimeoutMs', async () => {
    const { fetch } = setup(() => ({ json: RUN_RUNNING }));
    const deps = makeDeps(fetch);
    const progress = vi.fn(async (_p: { progress: number; total?: number; message: string }) => {});
    await runAgentOnPr(deps, ARGS, { progress });
    expect(progress).toHaveBeenCalled();
    expect(progress.mock.calls[0]![0]).toMatchObject({ total: deps.config.runTimeoutMs });
  });

  it('abort -> status running', async () => {
    let n = 0;
    const ac = new AbortController();
    const { fetch } = setup(() => {
      if (++n === 2) ac.abort();
      return { json: RUN_RUNNING };
    });
    const r = await runAgentOnPr(makeDeps(fetch), ARGS, { signal: ac.signal });
    expect((r.structuredContent as Sc).status).toBe('running');
  });

  it('API down -> isError with start hint', async () => {
    const r = await runAgentOnPr(makeDeps(unreachableFetch), ARGS);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('./scripts/dev.sh');
  });
});
