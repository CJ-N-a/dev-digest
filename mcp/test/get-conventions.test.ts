import { describe, it, expect } from 'vitest';
import { getConventions } from '../src/tools/get-conventions.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { CONVENTIONS, REPO, makeDeps } from './helpers/fixtures.js';

const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text;

function deps(conv: unknown) {
  const { fetch } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/conventions': () => ({ json: conv }),
  });
  return makeDeps(fetch);
}

describe('get_conventions', () => {
  it('returns accepted only with evidence', async () => {
    const r = await getConventions(deps(CONVENTIONS), { repo: 'acme/payments-api' });
    const sc = r.structuredContent as { total: number; conventions: { evidence: string }[] };
    expect(sc.total).toBe(1);
    expect(sc.conventions[0]!.evidence).toBe('src/a.ts:3-9');
  });
  it('never scanned -> isError mentioning Extract', async () => {
    const r = await getConventions(deps({ items: [], last_scan: null }), { repo: 'acme/payments-api' });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Extract');
  });
  it('only pending -> isError with count', async () => {
    const r = await getConventions(
      deps({ items: [CONVENTIONS.items[1]], last_scan: CONVENTIONS.last_scan }),
      { repo: 'acme/payments-api' },
    );
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('1 pending');
  });
  it('unknown repo -> isError with list', async () => {
    const r = await getConventions(deps(CONVENTIONS), { repo: 'x/y' });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('acme/payments-api');
  });
});
