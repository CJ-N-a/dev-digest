import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { SmartDiff } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import * as t from '../src/db/schema.js';
import { MockAuthProvider, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[smart-diff] Docker not available — skipping integration tests.');
}

/** M5 GET /pulls/:id/smart-diff over a real Postgres; no LLM call may happen. */
d('smart-diff module', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let prId: string;
  const llmA = new MockLLMProvider('openai');
  const llmB = new MockLLMProvider('anthropic');
  const llmC = new MockLLMProvider('openai');

  const PATHS = ['src/api/users.ts', 'server/test/users.test.ts', 'pnpm-lock.yaml', 'package.json', 'README.md', 'src/b.ts'];

  async function makeApp(userId: string, workspaceId: string) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        auth: new MockAuthProvider({ id: userId, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
        github: new MockGitHubClient(),
        git: new MockGitClient(),
        llm: { openai: llmA, anthropic: llmB, openrouter: llmC },
      },
    });
  }

  const get = (a: FastifyInstance, id: string) => a.inject({ method: 'GET', url: `/pulls/${id}/smart-diff` });
  const llmCalls = () => llmA.calls.length + llmB.calls.length + llmC.calls.length;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    const [u] = await db.insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    const [w1, w2] = await db.insert(t.workspaces).values([{ name: 'sd-it' }, { name: 'other' }]).returning();
    const ws = w1!.id;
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
        title: 'T',
        author: 'a',
        branch: 'f',
        base: 'main',
        headSha: 'abc',
      })
      .returning();
    prId = pr!.id;
    for (const path of PATHS) {
      await db.insert(t.prFiles).values({ prId, path, additions: 2, deletions: 1 });
    }
    app = await makeApp(u!.id, ws);
    otherApp = await makeApp(u!.id, w2!.id);
  });
  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await pg?.stop();
  });

  it('groups files by role with no reviews and makes no LLM call', async () => {
    const res = await get(app, prId);
    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const byRole = Object.fromEntries(body.groups.map((g) => [g.role, g.files.map((f) => f.path)]));
    expect(byRole.core!.slice().sort()).toEqual(['src/api/users.ts', 'src/b.ts']);
    expect(byRole.boilerplate).toEqual(['pnpm-lock.yaml']);
    expect(body.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
    expect(body.split_suggestion).toEqual({ too_big: false, total_lines: 18, proposed_splits: [] });
    expect(body.groups.flatMap((g) => g.files).some((f) => 'pseudocode_summary' in f)).toBe(false);
    expect(llmCalls()).toBe(0);
  });

  it('finding_lines come from the newest review per agent, without dismissed and summary findings', async () => {
    const db = pg.handle.db;
    const [{ workspaceId }] = await db.select({ workspaceId: t.pullRequests.workspaceId }).from(t.pullRequests);
    const agentX = randomUUID();
    const agentY = randomUUID();
    const mk = async (agentId: string, kind: 'review' | 'summary', createdAt: string) => {
      const [row] = await db
        .insert(t.reviews)
        .values({ workspaceId: workspaceId!, prId, agentId, kind, createdAt: new Date(createdAt) })
        .returning();
      return row!.id;
    };
    const finding = (reviewId: string, file: string, startLine: number, dismissed = false) => ({
      reviewId,
      file,
      startLine,
      endLine: startLine,
      severity: 'WARNING',
      category: 'c',
      title: 't',
      rationale: 'r',
      confidence: 0.5,
      ...(dismissed ? { dismissedAt: new Date() } : {}),
    });
    const oldX = await mk(agentX, 'review', '2026-01-01T00:00:00Z');
    const newX = await mk(agentX, 'review', '2026-01-02T00:00:00Z');
    const reviewY = await mk(agentY, 'review', '2026-01-01T00:00:00Z');
    const summary = await mk(agentY, 'summary', '2026-01-03T00:00:00Z');
    await db.insert(t.findings).values([
      finding(oldX, 'src/api/users.ts', 10),
      finding(newX, 'src/api/users.ts', 12),
      finding(newX, 'src/api/users.ts', 5),
      finding(newX, 'src/api/users.ts', 12),
      finding(newX, 'src/api/users.ts', 30, true),
      finding(reviewY, 'src/b.ts', 3),
      finding(summary, 'src/b.ts', 99),
    ]);

    const body = SmartDiff.parse((await get(app, prId)).json());
    const lines = Object.fromEntries(body.groups.flatMap((g) => g.files).map((f) => [f.path, f.finding_lines]));
    expect(lines['src/api/users.ts']).toEqual([5, 12]);
    expect(lines['src/b.ts']).toEqual([3]);
    expect(llmCalls()).toBe(0);
  });

  it('tenancy: foreign PR, unknown id and malformed id', async () => {
    const foreign = await get(otherApp, prId);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error.code).toBe('not_found');
    expect((await get(app, randomUUID())).statusCode).toBe(404);
    const bad = await get(app, 'not-a-uuid');
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    expect(bad.statusCode).toBeLessThan(500);
  });
});
