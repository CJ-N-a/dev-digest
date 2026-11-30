import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import * as t from '../src/db/schema.js';
import {
  MockAuthProvider,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
} from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import type { LLMProvider } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions] Docker not available — skipping integration tests.');
}

const USERS_TS = [
  'export async function load(id: string) {',
  '  const user = await db.users.find(id);',
  '  return ok(user);',
  '}',
].join('\n');
const REDIS_TS = 'export const redis = new Redis(config.redisUrl);\n';

const GOOD_A = {
  rule: 'Always use async/await instead of .then() chains',
  category: 'async',
  evidence_path: 'src/api/users.ts',
  evidence_snippet: 'const user = await db.users.find(id);',
  confidence: 0.91,
};
const GOOD_B = {
  rule: 'Redis access goes through the src/lib/redis.ts singleton',
  category: 'data access',
  evidence_path: 'src/lib/redis.ts',
  evidence_snippet: 'export const redis = new Redis(config.redisUrl);',
  confidence: 0.85,
};
const GOOD_C = {
  rule: 'Handlers return ok(...) results',
  category: 'api layer',
  evidence_path: 'src/api/users.ts',
  evidence_snippet: 'return ok(user);',
  confidence: 0.6,
};
const NO_FILE = { ...GOOD_A, rule: 'Invented', evidence_path: 'src/nope.ts' };
const NO_SNIPPET = { ...GOOD_A, rule: 'Hallucinated', evidence_snippet: 'const user = db.users.get(id).then(x => x);' };

/**
 * M3 Conventions Extractor over a real Postgres, a fixture clone on disk, a
 * stub repo-intel (sampling) and MockLLMProvider (structuredBySchema).
 */
d('conventions module', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let llm: MockLLMProvider;
  let failingLlm = false;
  let clone: string;
  let wsId: string;
  let otherWsId: string;
  let userId: string;
  let repoId: string;

  const repoIntel = {
    getConventionSamples: async () => ['src/api/users.ts', 'src/lib/redis.ts'],
  } as unknown as RepoIntel;

  let fixture: unknown = { candidates: [] };
  const llmProxy: LLMProvider = {
    id: 'openai',
    listModels: async () => [],
    complete: async () => {
      throw new Error('not used');
    },
    embed: async () => [],
    completeStructured: async (req) => {
      if (failingLlm) throw new Error('model exploded');
      llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: fixture } });
      calls.push(req.schemaName);
      return llm.completeStructured(req);
    },
  };
  const calls: string[] = [];

  async function makeApp(workspaceId: string) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        repoIntel,
        llm: { openai: llmProxy, openrouter: llmProxy, anthropic: llmProxy },
        auth: new MockAuthProvider({ id: userId, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
      },
    });
  }

  beforeAll(async () => {
    clone = await mkdtemp(join(tmpdir(), 'conv-it-'));
    await mkdir(join(clone, 'src/api'), { recursive: true });
    await mkdir(join(clone, 'src/lib'), { recursive: true });
    await writeFile(join(clone, 'src/api/users.ts'), USERS_TS);
    await writeFile(join(clone, 'src/lib/redis.ts'), REDIS_TS);
    await writeFile(join(clone, 'tsconfig.json'), '{ "compilerOptions": { "strict": true } }');

    pg = await startPg();
    const db = pg.handle.db;
    const [u] = await db.insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    userId = u!.id;
    const [w1, w2] = await db.insert(t.workspaces).values([{ name: 'conv-it' }, { name: 'other' }]).returning();
    wsId = w1!.id;
    otherWsId = w2!.id;
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId: wsId, owner: 'acme', name: 'payments-api', fullName: 'acme/payments-api', clonePath: clone })
      .returning();
    repoId = r!.id;
    app = await makeApp(wsId);
    otherApp = await makeApp(otherWsId);
  });
  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await pg?.stop();
    await rm(clone, { recursive: true, force: true });
  });
  beforeEach(() => {
    calls.length = 0;
    failingLlm = false;
  });

  const list = async () => (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json();
  const patch = (cid: string, payload: object) =>
    app.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/${cid}`, payload });

  it('empty state before the first run', async () => {
    expect(await list()).toEqual({ items: [], last_scan: null });
  });

  it('extract: one model call, keeps only candidates with evidence, records the scan', async () => {
    fixture = { candidates: [GOOD_A, NO_FILE, GOOD_B, NO_SNIPPET, GOOD_C] };
    const res = await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(res.statusCode).toBe(200);
    expect(calls).toEqual(['ConventionExtraction']);

    const body = res.json();
    expect(body.items.map((i: { rule: string }) => i.rule)).toEqual([GOOD_A.rule, GOOD_B.rule, GOOD_C.rule]);
    expect(body.items[0]).toMatchObject({
      status: 'pending',
      accepted: false,
      category: 'async',
      evidence_line_start: 2,
      evidence_line_end: 2,
      evidence_url: 'https://github.com/acme/payments-api/blob/main/src/api/users.ts#L2',
    });
    expect(body.last_scan).toMatchObject({ status: 'done', sample_files: 2, proposed: 5, dropped: 2, error: null });

    // the prompt carried the sampled files and the config
    const req = llm.calls[0]!.req as { messages: { content: string }[] };
    expect(req.messages[1]!.content).toContain('### src/lib/redis.ts');
    expect(req.messages[1]!.content).toContain('### tsconfig.json (config)');
  });

  it('accept / reject / edit / undo via PATCH', async () => {
    const [a, b, c] = (await list()).items;
    expect((await patch(a.id, { status: 'accepted' })).json()).toMatchObject({ status: 'accepted', accepted: true });
    expect((await patch(b.id, { status: 'accepted', rule: 'Redis only via the singleton' })).json()).toMatchObject({
      rule: 'Redis only via the singleton',
    });
    expect((await patch(c.id, { status: 'rejected' })).json()).toMatchObject({ status: 'rejected', accepted: false });

    expect((await patch(a.id, {})).statusCode).toBe(422);
    expect((await patch('00000000-0000-0000-0000-000000000000', { status: 'accepted' })).statusCode).toBe(404);

    const row = await pg.handle.db.select().from(t.conventions).where(eq(t.conventions.id, a.id));
    expect(row[0]!.accepted).toBe(true);
  });

  it('re-scan keeps accepted/rejected and does not duplicate them', async () => {
    fixture = { candidates: [GOOD_A, GOOD_C, { ...GOOD_B, rule: 'A brand new rule about redis' }] };
    const body = (await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json();
    const rules = body.items.map((i: { rule: string; status: string }) => `${i.status}:${i.rule}`);
    expect(rules).toEqual([
      `accepted:${GOOD_A.rule}`,
      'accepted:Redis only via the singleton',
      `rejected:${GOOD_C.rule}`,
      'pending:A brand new rule about redis',
    ]);
  });

  it('a failed model call records a failed scan and returns 502', async () => {
    failingLlm = true;
    const res = await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('extraction_failed');
    const body = await list();
    expect(body.last_scan).toMatchObject({ status: 'failed', error: 'model exploded' });
    expect(body.items).toHaveLength(4); // nothing lost
  });

  it('skill draft + create: only accepted conventions, convention/extracted, disabled', async () => {
    const items = (await list()).items as { id: string; status: string; rule: string }[];
    const accepted = items.filter((i) => i.status === 'accepted');
    const rejected = items.find((i) => i.status === 'rejected')!;

    const draft = (await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/skill-draft`, payload: {} })).json();
    expect(draft).toMatchObject({ name: 'repo-conventions', enabled: false, description: '2 house conventions extracted from acme/payments-api' });
    expect(draft.convention_ids.sort()).toEqual(accepted.map((i) => i.id).sort());
    expect(draft.body).toContain(GOOD_A.rule);
    expect(draft.body).not.toContain(rejected.rule);

    const bad = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: { name: 'x-conv', description: 'd', body: 'b', convention_ids: [rejected.id] },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('convention_not_accepted');

    const res = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: { name: draft.name, description: draft.description, body: draft.body, enabled: false, convention_ids: draft.convention_ids },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'repo-conventions', type: 'convention', source: 'extracted', enabled: false, version: 1 });
    expect(res.json().evidence_files.sort()).toEqual(['src/api/users.ts', 'src/lib/redis.ts']);

    // name taken → next draft proposes a repo-specific name; creating the same name → 409
    const again = (await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/skill-draft`, payload: {} })).json();
    expect(again.name).toBe('payments-api-conventions');
    const dup = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: { name: 'repo-conventions', description: 'd', body: 'b', convention_ids: draft.convention_ids },
    });
    expect(dup.statusCode).toBe(409);

    const [skill] = await pg.handle.db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, wsId), eq(t.skills.name, 'repo-conventions')));
    expect(skill).toMatchObject({ type: 'convention', source: 'extracted' });
  });

  it('is workspace-scoped', async () => {
    const res = await otherApp.inject({ method: 'GET', url: `/repos/${repoId}/conventions` });
    expect(res.statusCode).toBe(404);
    const ext = await otherApp.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(ext.statusCode).toBe(404);
  });
});
