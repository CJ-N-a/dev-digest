import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { BlastRadiusResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import * as t from '../src/db/schema.js';
import { MockAuthProvider, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { BlastResult, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[blast] Docker not available — skipping integration tests.');
}

const RESULT: BlastResult = {
  changedSymbols: [
    { name: 'alpha', file: 'src/lib.ts', kind: 'function' },
    { name: 'beta', file: 'src/lib.ts', kind: 'function' },
  ],
  callers: [
    { file: 'src/api.ts', symbol: 'handler', viaSymbol: 'alpha', line: 23, rank: 0.9 },
    { file: 'src/lib.ts', symbol: 'self', viaSymbol: 'alpha', line: 5, rank: 0.5 },
  ],
  impactedEndpoints: ['GET /items'],
  factsByFile: { 'src/api.ts': { endpoints: ['GET /items'], crons: ['reset-buckets'] } },
  degraded: false,
};

/** M7 GET /pulls/:id/blast over a real Postgres; repo-intel is faked, no LLM may be called. */
d('blast module', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let repoId: string;
  let prId: string;
  const llmA = new MockLLMProvider('openai');
  const llmB = new MockLLMProvider('anthropic');
  const llmC = new MockLLMProvider('openai');
  const getBlastRadius = vi.fn(async (_repoId: string, _files: string[]) => RESULT);
  const repoIntel = { getBlastRadius } as unknown as RepoIntel;

  async function makeApp(userId: string, workspaceId: string) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        auth: new MockAuthProvider({ id: userId, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
        github: new MockGitHubClient(),
        git: new MockGitClient(),
        repoIntel,
        llm: { openai: llmA, anthropic: llmB, openrouter: llmC },
      },
    });
  }

  const get = (a: FastifyInstance, id: string) => a.inject({ method: 'GET', url: `/pulls/${id}/blast` });

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    const [u] = await db.insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    const [w1, w2] = await db.insert(t.workspaces).values([{ name: 'blast-it' }, { name: 'other' }]).returning();
    const ws = w1!.id;
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: 'api', fullName: 'acme/api', clonePath: '/tmp/none' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ workspaceId: ws, repoId: r!.id, number: 1, title: 'T', author: 'a', branch: 'f', base: 'main', headSha: 'abc123' })
      .returning();
    prId = pr!.id;
    repoId = r!.id;
    for (const path of ['src/lib.ts', 'README.md']) {
      await db.insert(t.prFiles).values({ prId, path, additions: 1, deletions: 0 });
    }
    app = await makeApp(u!.id, ws);
    otherApp = await makeApp(u!.id, w2!.id);
  });
  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await pg?.stop();
  });

  it('200: grouped map, own-file caller dropped, no LLM call', async () => {
    const res = await get(app, prId);
    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(body.repo_full_name).toBe('acme/api');
    expect(body.head_sha).toBe('abc123');
    expect(body.downstream).toHaveLength(1);
    expect(body.downstream[0]!.symbol).toBe('alpha');
    expect(body.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/api.ts']);
    expect(body.downstream[0]!.endpoints_affected).toEqual(['GET /items']);
    expect(Object.keys(body.caller_facts)).toEqual(['src/api.ts']);
    expect(body.summary).toBe('2 changed symbols · 1 callers · 1 endpoints · 1 crons');
    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith(repoId, expect.arrayContaining(['src/lib.ts', 'README.md']));
    expect(llmA.calls.length + llmB.calls.length + llmC.calls.length).toBe(0);
  });

  it('degraded result reaches the response', async () => {
    getBlastRadius.mockResolvedValueOnce({
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      degraded: true,
      reason: 'no_data',
    });
    const body = BlastRadiusResponse.parse((await get(app, prId)).json());
    expect(body.degraded).toBe(true);
    expect(body.reason).toBe('no_data');
    expect(body.downstream).toEqual([]);
    expect(body.caller_facts).toEqual({});
  });

  it('404 for a foreign workspace and for an unknown id', async () => {
    const foreign = await get(otherApp, prId);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error.code).toBe('not_found');
    expect((await get(app, randomUUID())).statusCode).toBe(404);
  });
});
