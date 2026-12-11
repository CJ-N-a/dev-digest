import { describe, it, expect } from 'vitest';
import { DevDigestApi } from '../src/api/client.js';
import { resolveAgent, resolvePull, resolveRepo } from '../src/tools/resolve.js';
import { ToolError } from '../src/tools/errors.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { AGENTS, PULL, REPO } from './helpers/fixtures.js';

function api(agents: unknown[] = AGENTS) {
  const { fetch } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/pulls': () => ({ json: [PULL] }),
    'GET /agents': () => ({ json: agents }),
  });
  return new DevDigestApi({ baseUrl: 'http://x', fetch });
}

describe('resolve', () => {
  it('repo is case-insensitive', async () => {
    expect((await resolveRepo(api(), 'Acme/Payments-API')).id).toBe('r1');
  });
  it('unknown repo lists imported ones', async () => {
    await expect(resolveRepo(api(), 'x/y')).rejects.toThrow(/Imported: acme\/payments-api/);
    await expect(resolveRepo(api(), 'x/y')).rejects.toBeInstanceOf(ToolError);
  });
  it('PR by number / unknown', async () => {
    expect((await resolvePull(api(), REPO, 7)).id).toBe('p1');
    await expect(resolvePull(api(), REPO, 99)).rejects.toThrow(/#7/);
  });
  it('agent by id, by name in any case, unknown, ambiguous', async () => {
    expect((await resolveAgent(api(), 'a2')).name).toBe('Security Reviewer');
    expect((await resolveAgent(api(), ' general reviewer ')).id).toBe('a1');
    await expect(resolveAgent(api(), 'nope')).rejects.toThrow(/list_agents/);
    const dup = [AGENTS[0], { ...AGENTS[1], id: 'a3', name: 'general reviewer' }];
    await expect(resolveAgent(api(dup), 'GENERAL REVIEWER')).rejects.toThrow(/ambiguous.*a1 \(General Reviewer\), a3/);
  });
});
