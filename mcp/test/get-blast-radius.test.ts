import { describe, it, expect } from 'vitest';
import { getBlastRadius } from '../src/tools/get-blast-radius.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { makeDeps } from './helpers/fixtures.js';

describe('get_blast_radius', () => {
  it('always isError, no HTTP', async () => {
    const { fetch, calls } = createFakeFetch({});
    const r = await getBlastRadius(makeDeps(fetch), { repo: 'a/b', pr: 1 });
    expect(r.isError).toBe(true);
    expect((r.content[0] as { text: string }).text).toContain('L04');
    expect(calls).toHaveLength(0);
  });
});
