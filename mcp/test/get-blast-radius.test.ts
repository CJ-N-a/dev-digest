import { describe, it, expect } from 'vitest';
import { MAX_OUTPUT_CHARS } from '../src/constants.js';
import { getBlastRadius } from '../src/tools/get-blast-radius.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { BLAST, PULL, PULL_DETAIL, REPO, makeDeps } from './helpers/fixtures.js';

const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;

function deps(blast: unknown = BLAST) {
  const { fetch, calls } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/pulls': () => ({ json: [PULL] }),
    'GET /pulls/p1': () => ({ json: PULL_DETAIL }),
    'GET /pulls/p1/blast': () => ({ json: blast }),
  });
  return { d: makeDeps(fetch), calls };
}

describe('get_blast_radius', () => {
  it('returns the map as compact text, syncing the PR first', async () => {
    const { d, calls } = deps();
    const r = await getBlastRadius(d, { repo: 'acme/payments-api', pr: 7 });
    expect(r.isError).toBeFalsy();
    const t = text(r);
    expect(t).toContain('acme/payments-api#7 blast radius:');
    expect(t).toContain('src/x.ts:12');
    expect(t).toContain('endpoints: GET /items');
    expect(t).toContain('crons: reset-buckets');
    expect(t).toContain('No downstream callers: beta');
    expect(calls.map((c) => c.path)).toEqual(['/repos', '/repos/r1/pulls', '/pulls/p1', '/pulls/p1/blast']);
  });

  it('unknown PR -> isError with known PRs, no blast call', async () => {
    const { d, calls } = deps();
    const r = await getBlastRadius(d, { repo: 'acme/payments-api', pr: 99 });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Known PRs: #7');
    expect(calls.some((c) => c.path.endsWith('/blast'))).toBe(false);
  });

  it('unknown repo -> isError listing known repos', async () => {
    const { d } = deps();
    const r = await getBlastRadius(d, { repo: 'a/b', pr: 7 });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('acme/payments-api');
  });

  it('degraded -> DEGRADED marker with re-sync hint', async () => {
    const { d } = deps({ ...BLAST, degraded: true, reason: 'no_data' });
    const t = text(await getBlastRadius(d, { repo: 'acme/payments-api', pr: 7 }));
    expect(t).toContain('DEGRADED (no_data)');
    expect(t).toContain('re-sync');
  });

  it('stays within the output budget', async () => {
    const downstream = Array.from({ length: 400 }, (_, i) => ({
      symbol: `sym${i}`,
      callers: Array.from({ length: 20 }, (_, j) => ({ name: `fn${j}`, file: `src/file${i}_${j}.ts`, line: j + 1 })),
      endpoints_affected: [],
      crons_affected: [],
    }));
    const { d } = deps({ ...BLAST, downstream });
    const t = text(await getBlastRadius(d, { repo: 'acme/payments-api', pr: 7 }));
    expect(t.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS + 200);
    expect(t).toContain('more symbols truncated');
  });
});
