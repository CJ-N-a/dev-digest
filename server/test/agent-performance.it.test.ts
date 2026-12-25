import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AgentPerformanceReport, AgentStatsReport } from '@devdigest/shared';
import { dockerAvailable, startPg, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { Container } from '../src/platform/container.js';
import * as t from '../src/db/schema.js';
import { MockAuthProvider, MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

const DAY = 24 * 60 * 60 * 1000;
const PRICED = 'deepseek/deepseek-v4-flash';

/** SPEC-03 over a real Postgres. */
d('agent performance', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let ids: { security: string; performance: string; idle: string; foreign: string };

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    const [user] = await db.insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    const [ws, other] = await db.insert(t.workspaces).values([{ name: 'perf' }, { name: 'other' }]).returning();
    const makeApp = (workspaceId: string) =>
      buildApp({
        config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
        db,
        overrides: {
          git: new MockGitClient(),
          github: new MockGitHubClient(),
          secrets: new MockSecretsProvider({}),
          auth: new MockAuthProvider({ id: user!.id, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
        },
      });
    app = await makeApp(ws!.id);
    otherApp = await makeApp(other!.id);

    const agent = async (workspaceId: string, name: string) => {
      const [row] = await db
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openrouter', model: PRICED, systemPrompt: 'Review.' })
        .returning();
      return row!.id;
    };
    const gone = await agent(ws!.id, 'Gone');
    ids = {
      security: await agent(ws!.id, 'Security'),
      performance: await agent(ws!.id, 'Performance'),
      idle: await agent(ws!.id, 'Idle'),
      foreign: await agent(other!.id, 'Foreign'),
    };

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'o', name: 'r', fullName: 'o/r', defaultBranch: 'main' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id, repoId: repo!.id, number: 1, title: 'PR', author: 'a', branch: 'b', base: 'main',
        headSha: 'x', status: 'open',
      })
      .returning();

    const run = async (
      agentId: string,
      over: Partial<typeof t.agentRuns.$inferInsert> = {},
      marks: ('accepted' | 'dismissed' | 'open')[] = [],
      workspaceId = ws!.id,
    ) => {
      const [row] = await db
        .insert(t.agentRuns)
        .values({
          workspaceId, agentId, status: 'done', provider: 'openrouter', model: PRICED, durationMs: 2000,
          tokensIn: 100_000, tokensOut: 10_000, ranAt: new Date(Date.now() - DAY / 2), ...over,
        })
        .returning();
      if (!marks.length) return;
      const [review] = await db
        .insert(t.reviews)
        .values({ workspaceId, prId: pr!.id, agentId, runId: row!.id, kind: 'review' })
        .returning();
      await db.insert(t.findings).values(
        marks.map((mark, i) => ({
          reviewId: review!.id, file: 'a.ts', startLine: i + 1, endLine: i + 1, severity: 'WARNING', category: 'bug',
          title: 'T', rationale: 'R', confidence: 0.9,
          ...(mark === 'accepted' ? { acceptedAt: new Date() } : {}),
          ...(mark === 'dismissed' ? { dismissedAt: new Date() } : {}),
        })),
      );
    };
    await run(ids.security, {}, ['accepted', 'accepted', 'accepted', 'accepted', 'dismissed', 'open']);
    await run(ids.security, { ranAt: new Date(Date.now() - 5 * DAY), durationMs: 4000, model: 'gpt-4.1' }, ['dismissed']);
    await run(ids.security, { status: 'failed', tokensIn: 0, tokensOut: 0, durationMs: 50 });
    await run(ids.performance, { model: 'unknown/model' }, ['accepted']);
    await run(ids.performance, { ranAt: new Date(Date.now() - 45 * DAY) }, ['accepted']);
    await run(gone, {}, ['dismissed']);
    await run(ids.foreign, {}, [], other!.id);
    await db.delete(t.agents).where((await import('drizzle-orm')).eq(t.agents.id, gone));
  });

  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await pg?.stop();
  });

  const get = async <T>(url: string, on = app) => {
    const res = await on.inject({ url });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as T;
  };
  const range = (fromDays: number, toDays: number) =>
    `from=${new Date(Date.now() - fromDays * DAY).toISOString()}&to=${new Date(Date.now() - toDays * DAY).toISOString()}`;

  it.each(['period=1d', 'period=30d', range(60, 1)])('shows the same numbers as Stats for every agent (%s)', async (query) => {
    const report = await get<AgentPerformanceReport>(`/agents/performance?${query}`);
    for (const row of report.agents.filter((r) => r.agent_id)) {
      const stats = await get<AgentStatsReport>(`/agents/${row.agent_id}/stats?${query}`);
      expect(stats.metrics, row.agent_name!).toEqual(row.metrics);
    }
  });

  it('adds up: runs, cost by agent and cost by model equal the totals', async () => {
    const r = await get<AgentPerformanceReport>('/agents/performance');
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(r.totals.total_cost_usd).toBeGreaterThan(0);
    expect(sum(r.agents.map((a) => a.metrics.runs))).toBe(r.totals.runs);
    expect(sum(r.runs_trend)).toBe(r.totals.runs);
    expect(sum(r.cost_by_agent.map((c) => c.cost_usd))).toBeCloseTo(r.totals.total_cost_usd!, 10);
    expect(sum(r.cost_by_model.map((c) => c.cost_usd))).toBeCloseTo(r.totals.total_cost_usd!, 10);
    expect(r.cost_by_model.map((c) => c.model).sort()).toEqual([PRICED, 'gpt-4.1']);
  });

  it('reports the runs, decisions and unknown prices of the last 30 days', async () => {
    const r = await get<AgentPerformanceReport>('/agents/performance?period=30d');
    const row = (name: string | null) => r.agents.find((a) => a.agent_name === name)!.metrics;
    expect(row('Security')).toMatchObject({
      runs: 3, accepted: 4, dismissed: 2, undecided: 1, accept_rate: 4 / 6, avg_duration_ms: 3000, costed_runs: 2,
    });
    expect(row('Performance')).toMatchObject({ runs: 1, uncosted_runs: 1, total_cost_usd: null, accept_rate: 1 });
    expect(row('Idle')).toMatchObject({ runs: 0, total_cost_usd: null, accept_rate: null, last_run_at: null });
    expect(row(null)).toMatchObject({ runs: 1, dismissed: 1 });
    expect(r.totals).toMatchObject({ runs: 5, accepted: 5, dismissed: 3, accept_rate: 5 / 8 });
    expect(r.most_active?.agent_name).toBe('Security');
  });

  it('keeps workspaces apart', async () => {
    const other = await get<AgentPerformanceReport>('/agents/performance', otherApp);
    expect(other.agents.map((a) => a.agent_name)).toEqual(['Foreign']);
    expect((await otherApp.inject({ url: `/agents/${ids.security}/stats` })).statusCode).toBe(404);
  });

  it('rejects invalid periods', async () => {
    const queries = ['period=7d', 'from=2026-12-01T00:00:00Z', 'from=x&to=y', range(1, 2), range(400, 1), `period=1d&${range(2, 1)}`];
    for (const query of queries) {
      const { statusCode } = await app.inject({ url: `/agents/performance?${query}` });
      expect(statusCode, query).toBeGreaterThanOrEqual(400);
      expect(statusCode, query).toBeLessThan(500);
    }
  });

  it('starts no run and asks for no model', async () => {
    const llm = vi.spyOn(Container.prototype, 'llm');
    const count = async () => (await pg.handle.db.select().from(t.agentRuns)).length;
    const before = await count();
    await get('/agents/performance');
    await get(`/agents/${ids.security}/stats`);
    expect(llm).not.toHaveBeenCalled();
    expect(await count()).toBe(before);
    llm.mockRestore();
  });
});
