import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { PrBriefRecord } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import * as t from '../src/db/schema.js';
import {
  MockAuthProvider,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[brief] Docker not available — skipping integration tests.');
}

const MODEL_OUTPUT = {
  summary: 'Adds retry to the client.',
  risks: [
    {
      kind: 'logic',
      title: 'Unbounded retry',
      explanation: 'May loop.',
      severity: 'high',
      file_refs: ['src/client.ts', 'ghost.ts'],
    },
    { kind: 'logic', title: 'Phantom', explanation: 'x', severity: 'low', file_refs: ['ghost.ts'] },
  ],
  review_focus: [
    { file: 'src/client.ts', line: 99, reason: 'start here' },
    { file: 'README.md', line: 1, reason: 'no patch, no known lines' },
    { file: 'ghost.ts', line: 1, reason: 'unknown file' },
  ],
};

/** PR Brief GET/POST over a real Postgres. Repo-intel and the LLM are fakes. */
d('brief module', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let noKeyApp: FastifyInstance;
  let prId: string;
  let ws: string;
  const llm = new MockLLMProvider('openai', { structuredBySchema: { BriefModelOutput: MODEL_OUTPUT } });
  const noKeyGithub = new MockGitHubClient();
  const repoIntel = {
    getBlastRadius: vi.fn(async () => ({
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      degraded: true,
      reason: 'no_data' as const,
    })),
  } as unknown as RepoIntel;

  async function makeApp(userId: string, workspaceId: string, extra: Record<string, unknown> = {}) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        auth: new MockAuthProvider({ id: userId, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
        github: new MockGitHubClient(),
        git: new MockGitClient(),
        repoIntel,
        llm: { openai: llm, anthropic: new MockLLMProvider('anthropic'), openrouter: new MockLLMProvider('openai') },
        ...extra,
      },
    });
  }

  const get = (a: FastifyInstance, id: string) => a.inject({ method: 'GET', url: `/pulls/${id}/brief` });
  const post = (a: FastifyInstance, id: string) => a.inject({ method: 'POST', url: `/pulls/${id}/brief` });
  const storedJson = async () =>
    (await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)))[0]?.json;
  const structuredCalls = () => llm.calls.filter((c) => c.method === 'completeStructured');

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    const [u] = await db.insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    const [w1, w2] = await db.insert(t.workspaces).values([{ name: 'brief-it' }, { name: 'other' }]).returning();
    ws = w1!.id;
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: 'api', fullName: 'acme/api', clonePath: '/tmp/none' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: r!.id,
        number: 1,
        title: 'Add retry',
        author: 'a',
        branch: 'f',
        base: 'main',
        headSha: 'sha-1',
        body: 'Adds retry',
      })
      .returning();
    prId = pr!.id;
    await db.insert(t.prFiles).values([
      { prId, path: 'src/client.ts', additions: 5, deletions: 0, patch: '@@ -1,3 +10,5 @@\n+x' },
      { prId, path: 'README.md', additions: 1, deletions: 0, patch: null },
    ]);
    app = await makeApp(u!.id, ws);
    otherApp = await makeApp(u!.id, w2!.id);
    noKeyApp = await makeApp(u!.id, ws, { secrets: new MockSecretsProvider({}), llm: undefined, github: noKeyGithub });
  });
  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await noKeyApp?.close();
    await pg?.stop();
  });

  it('AC-30: GET without a brief answers 200 null and makes no model call', async () => {
    const res = await get(app, prId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toBeNull();
    expect(llm.calls).toHaveLength(0);
  });

  it('AC-35: GET and POST answer 404 not_found for a foreign workspace and for an unknown id', async () => {
    for (const res of [
      await get(otherApp, prId),
      await post(otherApp, prId),
      await get(app, randomUUID()),
      await post(app, randomUUID()),
    ]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    expect(llm.calls).toHaveLength(0);
    expect(await storedJson()).toBeUndefined();
  });

  it('AC-65: no API key for the Risk Brief provider → 500 config_error naming the provider, no model or GitHub call, no write', async () => {
    const res = await post(noKeyApp, prId);
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('config_error');
    expect(res.json().error.message).toContain('OPENAI_API_KEY');
    expect(llm.calls).toHaveLength(0);
    expect(await storedJson()).toBeUndefined();
  });

  it('AC-32/AC-36/AC-60/AC-61/AC-86: POST saves one grounded brief; the body parses with PrBriefRecord', async () => {
    // intent at an older head (AC-44) and a current review finding (AC-45 counterpart)
    const db = pg.handle.db;
    await db.insert(t.prIntent).values({ prId, summary: 'Why', headSha: 'sha-0' });
    const [rev] = await db.insert(t.reviews).values({ workspaceId: ws, prId, kind: 'review', agentId: randomUUID() }).returning();
    await db.insert(t.findings).values({
      reviewId: rev!.id,
      file: 'src/client.ts',
      startLine: 12,
      endLine: 12,
      severity: 'CRITICAL',
      category: 'bug',
      title: 'Retry loop',
      rationale: 'RATIONALE_SECRET_MARK',
      confidence: 0.9,
    });

    const res = await post(app, prId);
    expect(res.statusCode).toBe(200);
    const body = PrBriefRecord.parse(res.json());

    expect(body.summary).toBe('Adds retry to the client.');
    expect(body.pr_id).toBe(prId);
    expect(body.head_sha).toBe('sha-1');
    expect(body.stale).toBe(false);
    expect(body.model).toBe('openai/gpt-4.1');
    expect(body.tokens_in).toBe(100);
    expect(body.tokens_out).toBe(50);
    // grounding: unknown ref removed, phantom risk dropped
    expect(body.risks.risks.map((r) => [r.title, r.file_refs])).toEqual([['Unbounded retry', ['src/client.ts']]]);
    // line 99 → nearest known line (range 10-14 → 14); README (no lines) and ghost dropped
    expect(body.review_focus).toEqual([{ file: 'src/client.ts', line: 14, reason: 'start here' }]);
    // inputs
    const st = Object.fromEntries(body.inputs.map((i) => [i.kind, i.status]));
    expect(st).toMatchObject({ title: 'ok', description: 'ok', intent: 'out_of_date', blast: 'incomplete', files: 'ok', findings: 'ok' });
    expect(body.intent).toMatchObject({ summary: 'Why' });

    // one structured call with the spec's limits; the finding rationale never leaves
    expect(structuredCalls()).toHaveLength(1);
    const req = structuredCalls()[0]!.req as Record<string, unknown> & { messages: { content: string }[] };
    expect(req).toMatchObject({ schemaName: 'BriefModelOutput', maxTokens: 2500, maxRetries: 1, model: 'gpt-4.1' });
    expect(JSON.stringify(req.messages)).not.toContain('RATIONALE_SECRET_MARK');
  });

  it('AC-30: GET returns the saved brief, unchanged, without a model call', async () => {
    const before = structuredCalls().length;
    const res = await get(app, prId);
    const body = PrBriefRecord.parse(res.json());
    expect(body.summary).toBe('Adds retry to the client.');
    expect(body.stale).toBe(false);
    expect(structuredCalls()).toHaveLength(before);
  });

  it('AC-31/AC-38: a new head marks the brief stale and starts no generation', async () => {
    const before = structuredCalls().length;
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-2' }).where(eq(t.pullRequests.id, prId));
    const body = PrBriefRecord.parse((await get(app, prId)).json());
    expect(body.stale).toBe(true);
    expect(body.head_sha).toBe('sha-1');
    expect(structuredCalls()).toHaveLength(before);
  });

  it('AC-32: generating again replaces the brief and saves the new head; one row per PR', async () => {
    const res = await post(app, prId);
    expect(res.statusCode).toBe(200);
    const body = PrBriefRecord.parse(res.json());
    expect(body.head_sha).toBe('sha-2');
    expect(body.stale).toBe(false);
    expect(PrBriefRecord.parse((await get(app, prId)).json()).head_sha).toBe('sha-2');
    expect(await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId))).toHaveLength(1);
  });

  it('AC-33/AC-64: a failing model answers 502 external_service_error and the saved brief stays byte-identical', async () => {
    const before = JSON.stringify(await storedJson());
    const spy = vi.spyOn(llm, 'completeStructured').mockRejectedValueOnce(new Error('provider timed out'));
    const res = await post(app, prId);
    spy.mockRestore();
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('external_service_error');
    expect(res.json().error.message).toContain('provider timed out');
    expect(JSON.stringify(await storedJson())).toBe(before);
  });

  it('AC-64: model output that does not match the schema is a 502 too', async () => {
    const before = JSON.stringify(await storedJson());
    const bad = new MockLLMProvider('openai', { structuredBySchema: { BriefModelOutput: { nope: true } } });
    const badApp = await makeApp((await pg.handle.db.select().from(t.users))[0]!.id, ws, { llm: { openai: bad } });
    try {
      const res = await post(badApp, prId);
      expect(res.statusCode).toBe(502);
      expect(JSON.stringify(await storedJson())).toBe(before);
    } finally {
      await badApp.close();
    }
  });

  it('AC-36: a stored brief with an old shape is a 500, not a partial answer', async () => {
    const before = await storedJson();
    await pg.handle.db.update(t.prBrief).set({ json: { summary: 'old shape' } }).where(eq(t.prBrief.prId, prId));
    try {
      expect((await get(app, prId)).statusCode).toBe(500);
    } finally {
      await pg.handle.db.update(t.prBrief).set({ json: before }).where(eq(t.prBrief.prId, prId));
    }
  });
});
