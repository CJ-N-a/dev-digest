import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { RunLogger } from '../src/platform/run-logger.js';
import type { PromptLogRecord } from '../src/platform/prompt-log.js';
import * as t from '../src/db/schema.js';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "LEAK_DIFF_c42",
   redisUrl: x,`;

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };
const INTENT = { summary: 's', in_scope: [], out_of_scope: [], confidence: 'medium', missing_context: [] };

/**
 * AC1 (M4.1). Pino stdout cannot be captured through `buildApp` (no stream
 * option), so the structured records are observed by wrapping (call-through)
 * `RunLogger.promptAssembled`, which is exactly what feeds pino; the Live Log
 * lines are read from the persisted trace.
 */
d('M4.1 correlation id across a review run (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await pg?.stop();
  });

  it('intent + review records share the starting request x-request-id', async () => {
    const records: PromptLogRecord[] = [];
    const orig = RunLogger.prototype.promptAssembled;
    vi.spyOn(RunLogger.prototype, 'promptAssembled').mockImplementation(function (this: RunLogger, r) {
      records.push(r);
      return orig.call(this, r);
    });

    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        llm: {
          openai: new MockLLMProvider('openai', { structured: REVIEW }),
          openrouter: new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: INTENT } }),
        },
      },
    });
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'corr', fullName: 'acme/corr' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 1, title: 'T', author: 'a', branch: 'f', base: 'main',
        headSha: 'abc', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'LEAK_DESC_7f3',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({
      prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "LEAK_DIFF_c42",\n   redisUrl: x,',
    });
    const agent = (
      await app.inject({
        method: 'POST', url: '/agents',
        payload: { name: 'A', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sys' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr!.id}/review`,
      headers: { 'x-request-id': 'corr-test-123' },
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-request-id']).toBe('corr-test-123');
    const runId = res.json().runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr!.id, { expected: 1 });

    const stages = records.map((r) => r.stage);
    expect(stages).toContain('intent_classifier');
    expect(stages.some((s) => s === 'review' || s === 'review_chunk')).toBe(true);
    expect(records.length).toBeGreaterThanOrEqual(2);
    expect(new Set(records.map((r) => r.correlation_id))).toEqual(new Set(['corr-test-123']));
    expect(records.every((r) => r.pr_id === pr!.id && typeof r.model === 'string' && r.total_tokens > 0)).toBe(true);
    const json = JSON.stringify(records);
    expect(json).not.toContain('LEAK_DESC_7f3');
    expect(json).not.toContain('LEAK_DIFF_c42');

    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    const msgs: string[] = trace.log.map((l: { msg: string }) => l.msg);
    expect(msgs.some((m) => m.startsWith('prompt assembled · intent_classifier'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('prompt assembled · review'))).toBe(true);
    expect(JSON.stringify(msgs)).not.toContain('LEAK_DIFF_c42');
    expect(trace.prompt_assembly.sections.map((s: { name: string }) => s.name)).toContain('diff');

    await app.close();
  });
});
