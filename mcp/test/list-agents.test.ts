import { describe, it, expect } from 'vitest';
import { listAgents } from '../src/tools/list-agents.js';
import { createFakeFetch, unreachableFetch } from './helpers/fake-fetch.js';
import { AGENTS, makeDeps } from './helpers/fixtures.js';

describe('list_agents', () => {
  it('returns agents without system_prompt', async () => {
    const { fetch } = createFakeFetch({ 'GET /agents': () => ({ json: AGENTS }) });
    const r = await listAgents(makeDeps(fetch));
    const sc = r.structuredContent as { agents: Record<string, unknown>[] };
    expect(sc.agents).toHaveLength(2);
    expect(JSON.stringify(sc)).not.toContain('system_prompt');
    expect((r.content[0] as { text: string }).text).toBe(JSON.stringify(sc));
  });
  it('API down -> isError with start hint', async () => {
    const r = await listAgents(makeDeps(unreachableFetch));
    expect(r.isError).toBe(true);
    expect((r.content[0] as { text: string }).text).toContain('./scripts/dev.sh');
  });
  it('500 -> isError without stack', async () => {
    const { fetch } = createFakeFetch({
      'GET /agents': () => ({ status: 500, json: { error: { code: 'internal', message: 'db down' } } }),
    });
    const r = await listAgents(makeDeps(fetch));
    expect(r.isError).toBe(true);
    expect((r.content[0] as { text: string }).text).not.toMatch(/\n\s+at /);
  });
});
