import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDevDigestServer } from '../src/server.js';
import { createFakeFetch } from './helpers/fake-fetch.js';
import { AGENTS, BLAST, PULL, PULL_DETAIL, REPO, REVIEW, RUN_DONE, RUN_RUNNING, makeDeps } from './helpers/fixtures.js';

let client: Client;
let runPolls = 0;

beforeAll(async () => {
  const { fetch } = createFakeFetch({
    'GET /repos': () => ({ json: [REPO] }),
    'GET /repos/r1/pulls': () => ({ json: [PULL] }),
    'GET /agents': () => ({ json: AGENTS }),
    'GET /pulls/p1': () => ({ json: PULL_DETAIL }),
    'GET /pulls/p1/blast': () => ({ json: BLAST }),
    'POST /pulls/p1/review': () => ({ json: { runs: [{ run_id: 'run-1', agent_id: 'a1', agent_name: 'General Reviewer' }] } }),
    'GET /runs/run-1': () => ({ json: ++runPolls < 3 ? RUN_RUNNING : RUN_DONE }),
    'GET /pulls/p1/reviews': () => ({ json: [REVIEW] }),
  });
  const server = createDevDigestServer(makeDeps(fetch));
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
});

describe('devdigest MCP server', () => {
  it('lists exactly five tools with titles and short descriptions', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );
    for (const t of tools) {
      expect(t.title ?? t.annotations?.title).toBeTruthy();
      const d = t.description ?? '';
      expect(d.length).toBeLessThanOrEqual(300);
      expect((d.match(/[.!?](\s|$)/g) ?? []).length).toBeLessThanOrEqual(2);
    }
  });

  it('input schemas are flat scalars', async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      const props = (t.inputSchema.properties ?? {}) as Record<string, { type?: string }>;
      for (const p of Object.values(props)) {
        expect(['string', 'number', 'integer', 'boolean']).toContain(p.type);
      }
    }
  });

  it('outputSchema everywhere except get_blast_radius; annotations', async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      if (t.name === 'get_blast_radius') expect(t.outputSchema).toBeUndefined();
      else expect(t.outputSchema).toBeDefined();
      if (t.name === 'run_agent_on_pr') {
        expect(t.annotations?.readOnlyHint).toBe(false);
        expect(t.annotations?.openWorldHint).toBe(true);
      } else {
        expect(t.annotations?.readOnlyHint).toBe(true);
      }
    }
  });

  it('instructions are at most 4 lines', () => {
    expect((client.getInstructions() ?? '').split('\n').length).toBeLessThanOrEqual(4);
  });

  it('list_agents passes SDK output validation', async () => {
    const r = await client.callTool({ name: 'list_agents', arguments: {} });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as { agents: unknown[] }).agents).toHaveLength(2);
  });

  it('get_blast_radius on an unknown repo is a plain isError, not a protocol error', async () => {
    const r = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'a/b', pr: 1 } });
    expect(r.isError).toBe(true);
  });

  it('get_blast_radius returns the map as text', async () => {
    const r = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 7 } });
    expect(r.isError).toBeFalsy();
    expect((r.content as { text: string }[])[0]!.text).toContain('blast radius:');
  });

  it('invalid input (limit 999) is rejected', async () => {
    const outcome = await client.callTool({ name: 'get_findings', arguments: { limit: 999 } }).then(
      (r) => ({ isError: r.isError }),
      () => ({ isError: true, protocol: true }),
    );
    expect(outcome.isError).toBe(true);
  });

  it('run_agent_on_pr emits progress notifications', async () => {
    runPolls = 0;
    const seen: number[] = [];
    const r = await client.callTool(
      { name: 'run_agent_on_pr', arguments: { repo: 'acme/payments-api', pr: 7, agent: 'General Reviewer' } },
      undefined,
      { onprogress: (p) => seen.push(p.progress) },
    );
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as { status: string }).status).toBe('done');
    expect(seen.length).toBeGreaterThanOrEqual(1);
  });
});
