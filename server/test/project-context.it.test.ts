import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { approxTokens } from '@devdigest/shared';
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

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[project-context] Docker not available — skipping integration tests.');
}

/**
 * SPEC-01 Project Context over a real Postgres: the document list, document
 * text, the per-owner per-repository document sets, workspace scoping, cascade
 * deletes, path validation, atomic saves, and "no LLM calls" (NFR-4).
 * Expected values come from the spec's acceptance criteria and the fixture files.
 */

const MB2 = 2 * 1024 * 1024;
const BODY = (n: number, ch: string) => ch.repeat(n);

// fixture documents: text length decides the expected token count (AC-38 = ceil(len / 4))
const AUTH = BODY(40, 'a'); // 10 tokens
const GUIDE = BODY(41, 'b'); // 11 tokens
const LESSON = BODY(8, 'c'); // 2 tokens
const OWN = BODY(4, 'e'); // 1 token
const UPPER = BODY(12, 'u'); // 3 tokens
const README = BODY(4, 'd'); // 1 token

class CountingEmbedder {
  readonly dims = 1536;
  calls = 0;
  async embed(texts: string[]): Promise<number[][]> {
    this.calls++;
    return texts.map(() => new Array(1536).fill(0));
  }
}

d('project context (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let otherApp: FastifyInstance;
  let wsId: string;
  let otherWsId: string;
  let userId: string;
  let base: string;
  let dirA: string; // the documents fixture
  let dirB: string; // a second repository
  let outside: string; // a file outside every local copy
  const llms = [new MockLLMProvider('openai'), new MockLLMProvider('anthropic'), new MockLLMProvider('openai')];
  const embedder = new CountingEmbedder();
  let seq = 0;

  const db = () => pg.handle.db;

  async function makeApp(workspaceId: string) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        embedder: embedder as never,
        llm: { openai: llms[0]!, anthropic: llms[1]!, openrouter: llms[2]! },
        auth: new MockAuthProvider({ id: userId, email: 'it@local', name: 'IT' }, { id: workspaceId, name: 'ws' }),
      },
    });
  }

  async function put(root: string, rel: string, content: string | Buffer) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), content);
  }

  async function mkRepo(workspaceId: string, clonePath: string | null) {
    const name = `repo-${++seq}`;
    const [r] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
      .returning();
    return r!;
  }

  async function mkAgent(a = app, extra: Record<string, unknown> = {}) {
    const res = await a.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `agent-${++seq}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.', ...extra },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function mkSkill(a = app) {
    const res = await a.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `skill-${++seq}`, description: 'd', type: 'rubric', body: '# Rubric' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; name: string; version: number };
  }

  const putSet = (a: FastifyInstance, kind: 'agents' | 'skills', id: string, repoId: string, paths: string[]) =>
    a.inject({ method: 'PUT', url: `/${kind}/${id}/context`, payload: { repo_id: repoId, paths } });
  const getSet = (a: FastifyInstance, kind: 'agents' | 'skills', id: string, repoId: string) =>
    a.inject({ method: 'GET', url: `/${kind}/${id}/context?repo_id=${repoId}` });
  const getList = (a: FastifyInstance, repoId: string) => a.inject({ method: 'GET', url: `/repos/${repoId}/context` });
  const getDoc = (a: FastifyInstance, repoId: string, path: string) =>
    a.inject({ method: 'GET', url: `/repos/${repoId}/context/document?path=${encodeURIComponent(path)}` });

  /** Saved order straight from the table. */
  async function storedAgentPaths(agentId: string, repoId: string) {
    const rows = await db()
      .select()
      .from(t.agentDocuments)
      .where(and(eq(t.agentDocuments.agentId, agentId), eq(t.agentDocuments.repoId, repoId)))
      .orderBy(asc(t.agentDocuments.order));
    return rows.map((r) => r.path);
  }
  async function storedSkillPaths(skillId: string, repoId: string) {
    const rows = await db()
      .select()
      .from(t.skillDocuments)
      .where(and(eq(t.skillDocuments.skillId, skillId), eq(t.skillDocuments.repoId, repoId)))
      .orderBy(asc(t.skillDocuments.order));
    return rows.map((r) => r.path);
  }

  beforeAll(async () => {
    pg = await startPg();
    const [u] = await db().insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    userId = u!.id;
    const [w1, w2] = await db().insert(t.workspaces).values([{ name: 'pc-it' }, { name: 'pc-other' }]).returning();
    wsId = w1!.id;
    otherWsId = w2!.id;
    app = await makeApp(wsId);
    otherApp = await makeApp(otherWsId);

    base = await mkdtemp(join(tmpdir(), 'dd-pc-it-'));
    outside = join(base, 'outside-secret.md');
    await writeFile(outside, 'OUTSIDE_SECRET_TEXT');

    dirA = join(base, 'repo-a');
    // listed
    await put(dirA, 'specs/auth.md', AUTH);
    await put(dirA, 'docs/guide.md', GUIDE);
    await put(dirA, 'insights/lesson.md', LESSON);
    await put(dirA, '.devdigest/specs/dd.md', OWN);
    await put(dirA, 'notes/Upper.MD', UPPER);
    await put(dirA, 'readme.md', README);
    await put(dirA, 'empty.md', '');
    await put(dirA, 'big.md', BODY(MB2 + 1, 'x'));
    await put(dirA, 'binary.md', Buffer.from('text\0binary'));
    await put(dirA, 'badutf8.md', Buffer.from([0x61, 0xc3, 0x28]));
    // not listed
    await put(dirA, 'notes.txt', 'not markdown');
    for (const dir of ['node_modules/x', 'vendor', 'dist', 'build', 'out', 'coverage', '.github', '.hidden']) {
      await put(dirA, `${dir}/hidden.md`, 'EXCLUDED_TEXT');
    }
    await symlink(outside, join(dirA, 'escape.md'));

    dirB = join(base, 'repo-b');
    await put(dirB, 'specs/auth.md', BODY(80, 'z')); // same path, other repository, 20 tokens
    await put(dirB, 'docs/only-b.md', BODY(16, 'y')); // 4 tokens
  });

  afterAll(async () => {
    await app?.close();
    await otherApp?.close();
    await pg?.stop();
    if (base) await rm(base, { recursive: true, force: true });
  });

  // ------------------------------------------------------------------ list
  describe('GET /repos/:id/context', () => {
    it('AC-2, AC-4: lists exactly the documents of the fixture, in label then path order', async () => {
      const repo = await mkRepo(wsId, dirA);
      const res = await getList(app, repo.id);
      expect(res.statusCode).toBe(200);
      expect(res.json().documents.map((x: { path: string }) => x.path)).toEqual([
        '.devdigest/specs/dd.md',
        'specs/auth.md',
        'docs/guide.md',
        'insights/lesson.md',
        'badutf8.md',
        'big.md',
        'binary.md',
        'empty.md',
        'notes/Upper.MD',
        'readme.md',
      ]);
    });

    it('AC-3, AC-38, AC-41: every document has its label, token estimate and status', async () => {
      const repo = await mkRepo(wsId, dirA);
      const docs = (await getList(app, repo.id)).json().documents as {
        path: string;
        label: string | null;
        tokens: number | null;
        status: string;
      }[];
      const byPath = Object.fromEntries(docs.map((x) => [x.path, x]));
      expect(byPath['specs/auth.md']).toMatchObject({ label: 'specs', tokens: 10, status: 'ok' });
      expect(byPath['.devdigest/specs/dd.md']).toMatchObject({ label: 'specs', tokens: 1, status: 'ok' });
      expect(byPath['docs/guide.md']).toMatchObject({ label: 'docs', tokens: 11, status: 'ok' });
      expect(byPath['insights/lesson.md']).toMatchObject({ label: 'insights', tokens: 2, status: 'ok' });
      expect(byPath['notes/Upper.MD']).toMatchObject({ label: null, tokens: 3, status: 'ok' });
      expect(byPath['empty.md']).toMatchObject({ label: null, tokens: 0, status: 'ok' });
      expect(byPath['big.md']).toMatchObject({ tokens: null, status: 'too_large' });
      expect(byPath['binary.md']).toMatchObject({ tokens: null, status: 'unreadable' });
      expect(byPath['badutf8.md']).toMatchObject({ tokens: null, status: 'unreadable' });
    });

    it('AC-80, AC-81: the total is the sum of the estimates; too large and unreadable add 0', async () => {
      const repo = await mkRepo(wsId, dirA);
      const body = (await getList(app, repo.id)).json();
      // 1 (.devdigest) + 10 + 11 + 2 + 3 + 1 (readme) + 0 (empty) = 28
      expect(body.total_tokens).toBe(28);
      expect(body.total_tokens).toBe(
        body.documents.reduce((n: number, x: { tokens: number | null }) => n + (x.tokens ?? 0), 0),
      );
    });

    it('AC-17: a repository without a local copy answers 409 repo_not_cloned', async () => {
      const noPath = await mkRepo(wsId, null);
      const res = await getList(app, noPath.id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('repo_not_cloned');
    });

    it('AC-17: a local copy that is gone from disk also answers 409 repo_not_cloned', async () => {
      const gone = await mkRepo(wsId, join(base, 'not-there'));
      const res = await getList(app, gone.id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('repo_not_cloned');
    });

    it('an empty local copy gives an empty list, not an error', async () => {
      const emptyDir = join(base, 'empty-repo');
      await mkdir(emptyDir, { recursive: true });
      const repo = await mkRepo(wsId, emptyDir);
      const res = await getList(app, repo.id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ documents: [], total_tokens: 0 });
    });

    it('NFR-6: a symbolic link out of the local copy is not listed and its content never returned', async () => {
      const repo = await mkRepo(wsId, dirA);
      const res = await getList(app, repo.id);
      expect(res.json().documents.map((x: { path: string }) => x.path)).not.toContain('escape.md');
      expect(res.body).not.toContain('OUTSIDE_SECRET_TEXT');
    });
  });

  // ------------------------------------------------------------ usage (AC-9)
  describe('AC-9 used_by_agents', () => {
    it('counts agents (enabled or not) that get the document directly or through an enabled skill, once each', async () => {
      const repo = await mkRepo(wsId, dirA);
      const other = await mkRepo(wsId, dirA);

      const s1 = await mkSkill(); // enabled
      const s2 = await mkSkill(); // disabled globally
      const s3 = await mkSkill(); // enabled, but its link to A5 is off
      await putSet(app, 'skills', s1.id, repo.id, ['docs/guide.md', 'specs/auth.md']);
      await putSet(app, 'skills', s2.id, repo.id, ['insights/lesson.md']);
      await putSet(app, 'skills', s3.id, repo.id, ['insights/lesson.md']);
      await db().update(t.skills).set({ enabled: false }).where(eq(t.skills.id, s2.id));

      const a1 = await mkAgent();
      const a2 = await mkAgent(app, { enabled: false }); // a disabled agent still counts
      const a3 = await mkAgent();
      const a4 = await mkAgent();
      const a5 = await mkAgent();
      const a6 = await mkAgent();
      await putSet(app, 'agents', a1, repo.id, ['specs/auth.md']);
      await putSet(app, 'agents', a2, repo.id, ['specs/auth.md']);
      await putSet(app, 'agents', a3, repo.id, ['docs/guide.md']); // directly AND through s1
      await putSet(app, 'agents', a6, repo.id, ['specs/auth.md']); // directly AND through s1
      await putSet(app, 'agents', a1, other.id, ['docs/guide.md']); // another repository: not counted here
      await db().insert(t.agentSkills).values([
        { agentId: a3, skillId: s1.id, order: 0 },
        { agentId: a4, skillId: s2.id, order: 0 },
        { agentId: a5, skillId: s3.id, order: 0, enabled: false },
        { agentId: a6, skillId: s1.id, order: 0 },
      ]);

      const docs = (await getList(app, repo.id)).json().documents as { path: string; used_by_agents: number }[];
      const used = Object.fromEntries(docs.map((x) => [x.path, x.used_by_agents]));
      // specs/auth.md: a1, a2 (disabled agent), a6 (directly + via s1), a3 (via s1) = 4
      expect(used['specs/auth.md']).toBe(4);
      // docs/guide.md: a3 (directly + via s1) and a6 (via s1) = 2
      expect(used['docs/guide.md']).toBe(2);
      // lesson: only reachable through a skill disabled globally / a link switched off = 0
      expect(used['insights/lesson.md']).toBe(0);
      expect(used['readme.md']).toBe(0);
    });
  });

  // ---------------------------------------------------------------- document
  describe('GET /repos/:id/context/document', () => {
    it('returns the full text of a document', async () => {
      const repo = await mkRepo(wsId, dirA);
      const res = await getDoc(app, repo.id, 'specs/auth.md');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ path: 'specs/auth.md', text: AUTH });
    });

    it('AC-41: a too large document answers 422', async () => {
      const repo = await mkRepo(wsId, dirA);
      expect((await getDoc(app, repo.id, 'big.md')).statusCode).toBe(422);
    });

    it('AC-41: a binary or non-UTF-8 document answers 422', async () => {
      const repo = await mkRepo(wsId, dirA);
      expect((await getDoc(app, repo.id, 'binary.md')).statusCode).toBe(422);
      expect((await getDoc(app, repo.id, 'badutf8.md')).statusCode).toBe(422);
    });

    it('a document that does not exist answers 404', async () => {
      const repo = await mkRepo(wsId, dirA);
      expect((await getDoc(app, repo.id, 'docs/nope.md')).statusCode).toBe(404);
    });

    it('NFR-6: a ../ path, an absolute path and a symbolic link out of the copy are refused', async () => {
      const repo = await mkRepo(wsId, dirA);
      for (const path of ['../outside-secret.md', outside, 'a/../../outside-secret.md']) {
        const res = await getDoc(app, repo.id, path);
        expect(res.statusCode).toBe(422);
        expect(res.body).not.toContain('OUTSIDE_SECRET_TEXT');
      }
      const viaLink = await getDoc(app, repo.id, 'escape.md');
      expect(viaLink.statusCode).toBe(422);
      expect(viaLink.body).not.toContain('OUTSIDE_SECRET_TEXT');
    });

    it('a path in an excluded folder is refused', async () => {
      const repo = await mkRepo(wsId, dirA);
      expect((await getDoc(app, repo.id, 'node_modules/x/hidden.md')).statusCode).toBe(422);
      expect((await getDoc(app, repo.id, 'notes.txt')).statusCode).toBe(422);
    });

    it('AC-54: another workspace\'s repository answers 404', async () => {
      const repo = await mkRepo(wsId, dirA);
      expect((await getDoc(otherApp, repo.id, 'specs/auth.md')).statusCode).toBe(404);
    });
  });

  // ------------------------------------------------------ sets: tokens (AC-34..)
  describe('document sets', () => {
    it('AC-34: a skill set returns its items in saved order and the sum of their estimates', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      const res = await putSet(app, 'skills', skill.id, repo.id, ['docs/guide.md', 'specs/auth.md']);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.items.map((x: { path: string }) => x.path)).toEqual(['docs/guide.md', 'specs/auth.md']);
      expect(body.total_tokens).toBe(11 + 10);
      expect(body.inherited).toBeUndefined();
      expect((await getSet(app, 'skills', skill.id, repo.id)).json()).toEqual(body);
    });

    it('AC-79: missing, too large and unreadable attached documents count as 0 tokens', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      const paths = ['specs/auth.md', 'big.md', 'binary.md', 'gone/never-existed.md'];
      const res = await putSet(app, 'skills', skill.id, repo.id, paths);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.items.map((x: { path: string; status: string }) => [x.path, x.status])).toEqual([
        ['specs/auth.md', 'ok'],
        ['big.md', 'too_large'],
        ['binary.md', 'unreadable'],
        ['gone/never-existed.md', 'missing'],
      ]);
      expect(body.items.slice(1).every((x: { tokens: number | null }) => x.tokens === null)).toBe(true);
      expect(body.total_tokens).toBe(10);
    });

    it('AC-42: an attached document whose file is deleted stays in the set, marked missing', async () => {
      const dir = join(base, `volatile-${++seq}`);
      await put(dir, 'docs/temp.md', 'temporary text!'); // 15 chars → 4 tokens
      const repo = await mkRepo(wsId, dir);
      const agent = await mkAgent();
      const saved = await putSet(app, 'agents', agent, repo.id, ['docs/temp.md']);
      expect(saved.json().items[0]).toMatchObject({ path: 'docs/temp.md', status: 'ok', tokens: 4 });

      await rm(join(dir, 'docs/temp.md'));
      const after = await getSet(app, 'agents', agent, repo.id);
      expect(after.statusCode).toBe(200);
      expect(after.json().items).toEqual([{ path: 'docs/temp.md', label: 'docs', tokens: null, status: 'missing' }]);
      expect(after.json().total_tokens).toBe(0);
    });

    it('a set on a repository without a local copy answers 200 with every item missing', async () => {
      const repo = await mkRepo(wsId, null);
      const skill = await mkSkill();
      const res = await putSet(app, 'skills', skill.id, repo.id, ['specs/auth.md']);
      expect(res.statusCode).toBe(200);
      expect(res.json().items[0]).toMatchObject({ path: 'specs/auth.md', status: 'missing', tokens: null });
      expect(res.json().total_tokens).toBe(0);
    });

    it('AC-35, AC-36: an agent total counts own and inherited documents once; inherited lists skills in order', async () => {
      const repo = await mkRepo(wsId, dirA);
      const sFirst = await mkSkill();
      const sSecond = await mkSkill();
      const sOff = await mkSkill();
      const sLinkOff = await mkSkill();
      await putSet(app, 'skills', sFirst.id, repo.id, ['docs/guide.md', 'specs/auth.md']);
      await putSet(app, 'skills', sSecond.id, repo.id, ['insights/lesson.md', 'docs/guide.md']);
      await putSet(app, 'skills', sOff.id, repo.id, ['readme.md']);
      await putSet(app, 'skills', sLinkOff.id, repo.id, ['notes/Upper.MD']);
      await db().update(t.skills).set({ enabled: false }).where(eq(t.skills.id, sOff.id));

      const agent = await mkAgent();
      await db().insert(t.agentSkills).values([
        { agentId: agent, skillId: sSecond.id, order: 2 },
        { agentId: agent, skillId: sFirst.id, order: 1 },
        { agentId: agent, skillId: sOff.id, order: 3 },
        { agentId: agent, skillId: sLinkOff.id, order: 4, enabled: false },
      ]);
      const res = await putSet(app, 'agents', agent, repo.id, ['specs/auth.md', 'readme.md']);
      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.items.map((x: { path: string }) => x.path)).toEqual(['specs/auth.md', 'readme.md']);
      // inherited: each once, skill order (agent_skills.order), also the one that is in `items`
      expect(body.inherited.map((x: { path: string; skills: string[] }) => [x.path, x.skills])).toEqual([
        ['docs/guide.md', [sFirst.name, sSecond.name]],
        ['specs/auth.md', [sFirst.name]],
        ['insights/lesson.md', [sSecond.name]],
      ]);
      // distinct documents: auth 10 + readme 1 + guide 11 + lesson 2 = 24 (auth counted once)
      expect(body.total_tokens).toBe(10 + 1 + 11 + 2);
    });

    it('AC-48: a repository has its own set for the same agent; changing one leaves the other', async () => {
      const repoA = await mkRepo(wsId, dirA);
      const repoB = await mkRepo(wsId, dirB);
      const agent = await mkAgent();
      await putSet(app, 'agents', agent, repoA.id, ['specs/auth.md']);
      await putSet(app, 'agents', agent, repoB.id, ['docs/only-b.md', 'specs/auth.md']);

      expect((await getSet(app, 'agents', agent, repoA.id)).json().items.map((x: { path: string }) => x.path)).toEqual([
        'specs/auth.md',
      ]);
      const b = (await getSet(app, 'agents', agent, repoB.id)).json();
      expect(b.items.map((x: { path: string }) => x.path)).toEqual(['docs/only-b.md', 'specs/auth.md']);
      // the same path reads the other repository's file: 4 + 20 tokens
      expect(b.total_tokens).toBe(4 + 20);

      await putSet(app, 'agents', agent, repoB.id, []);
      expect(await storedAgentPaths(agent, repoA.id)).toEqual(['specs/auth.md']);
      expect(await storedAgentPaths(agent, repoB.id)).toEqual([]);
    });

    it('a new set replaces the whole old one, order included', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      await putSet(app, 'agents', agent, repo.id, ['specs/auth.md', 'docs/guide.md', 'readme.md']);
      await putSet(app, 'agents', agent, repo.id, ['readme.md', 'specs/auth.md']);
      expect(await storedAgentPaths(agent, repo.id)).toEqual(['readme.md', 'specs/auth.md']);
    });

    it('a set of exactly 100 paths is accepted', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      const paths = Array.from({ length: 100 }, (_, i) => `docs/n${i}.md`);
      const res = await putSet(app, 'skills', skill.id, repo.id, paths);
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toHaveLength(100);
    });
  });

  // ----------------------------------------------------- versions (AC-49..51)
  describe('versions', () => {
    it('AC-49: changing a skill\'s set keeps its version number and adds no version', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      await putSet(app, 'skills', skill.id, repo.id, ['specs/auth.md']);
      await putSet(app, 'skills', skill.id, repo.id, ['docs/guide.md', 'specs/auth.md']);
      expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).json().version).toBe(1);
      const versions = (await app.inject({ method: 'GET', url: `/skills/${skill.id}/versions` })).json();
      expect(versions).toHaveLength(1);
    });

    it('AC-50: changing an agent\'s set keeps its version number and adds no version', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      await putSet(app, 'agents', agent, repo.id, ['specs/auth.md']);
      await putSet(app, 'agents', agent, repo.id, []);
      expect((await app.inject({ method: 'GET', url: `/agents/${agent}` })).json().version).toBe(1);
      const versions = (await app.inject({ method: 'GET', url: `/agents/${agent}/versions` })).json();
      expect(versions).toHaveLength(1);
    });

    it('AC-51: restoring an older version of a skill leaves its document sets unchanged', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      const patched = await app.inject({ method: 'PATCH', url: `/skills/${skill.id}`, payload: { body: '# Rubric v2' } });
      expect(patched.json().version).toBe(2);
      await putSet(app, 'skills', skill.id, repo.id, ['insights/lesson.md', 'specs/auth.md']);

      const restored = await app.inject({ method: 'POST', url: `/skills/${skill.id}/versions/1/restore` });
      expect(restored.statusCode).toBe(200);
      expect(restored.json().body).toBe('# Rubric');

      expect(await storedSkillPaths(skill.id, repo.id)).toEqual(['insights/lesson.md', 'specs/auth.md']);
      expect((await getSet(app, 'skills', skill.id, repo.id)).json().items.map((x: { path: string }) => x.path)).toEqual([
        'insights/lesson.md',
        'specs/auth.md',
      ]);
    });
  });

  // ------------------------------------------------------------ cascade (AC-52)
  describe('AC-52 deleting an owner removes its sets', () => {
    const countRows = async () => ({
      agent: (await db().select().from(t.agentDocuments)).length,
      skill: (await db().select().from(t.skillDocuments)).length,
    });

    it('deleting an agent removes its sets and keeps the others', async () => {
      const repo = await mkRepo(wsId, dirA);
      const gone = await mkAgent();
      const kept = await mkAgent();
      await putSet(app, 'agents', gone, repo.id, ['specs/auth.md']);
      await putSet(app, 'agents', kept, repo.id, ['specs/auth.md']);
      expect((await app.inject({ method: 'DELETE', url: `/agents/${gone}` })).statusCode).toBe(200);
      expect(await storedAgentPaths(gone, repo.id)).toEqual([]);
      expect(await storedAgentPaths(kept, repo.id)).toEqual(['specs/auth.md']);
    });

    it('deleting a skill removes its sets', async () => {
      const repo = await mkRepo(wsId, dirA);
      const skill = await mkSkill();
      await putSet(app, 'skills', skill.id, repo.id, ['specs/auth.md']);
      expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(204);
      expect(await storedSkillPaths(skill.id, repo.id)).toEqual([]);
    });

    it('deleting a repository removes the sets of every agent and skill for it', async () => {
      const repo = await mkRepo(wsId, dirA);
      const keepRepo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const skill = await mkSkill();
      await putSet(app, 'agents', agent, repo.id, ['specs/auth.md']);
      await putSet(app, 'skills', skill.id, repo.id, ['specs/auth.md']);
      await putSet(app, 'agents', agent, keepRepo.id, ['docs/guide.md']);
      const before = await countRows();
      expect(before.agent).toBeGreaterThan(0);

      expect((await app.inject({ method: 'DELETE', url: `/repos/${repo.id}` })).statusCode).toBeLessThan(300);
      expect(await storedAgentPaths(agent, repo.id)).toEqual([]);
      expect(await storedSkillPaths(skill.id, repo.id)).toEqual([]);
      expect(await storedAgentPaths(agent, keepRepo.id)).toEqual(['docs/guide.md']);
    });
  });

  // ------------------------------------------------------ validation (AC-53)
  describe('AC-53 invalid sets are rejected and the saved set stays', () => {
    it.each([
      ['absolute path', ['/etc/readme.md']],
      ['path that leaves the repository', ['../outside.md']],
      ['dot segment', ['docs/./a.md']],
      ['not .md', ['docs/a.txt']],
      ['no extension', ['README']],
      ['node_modules folder', ['node_modules/x/hidden.md']],
      ['vendor folder', ['pkg/vendor/a.md']],
      ['dot folder', ['.git/readme.md']],
      ['backslash', ['docs\\a.md']],
      ['path twice', ['docs/guide.md', 'docs/guide.md']],
      ['a path above 1,024 characters', ['a'.repeat(1022) + '.md']],
      ['more than 100 paths', Array.from({ length: 101 }, (_, i) => `docs/n${i}.md`)],
      ['one bad path among good ones', ['specs/auth.md', '../x.md']],
    ])('%s → 422 validation_error and the old set is kept', async (_why, bad) => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const skill = await mkSkill();
      await putSet(app, 'agents', agent, repo.id, ['specs/auth.md']);
      await putSet(app, 'skills', skill.id, repo.id, ['docs/guide.md']);

      for (const [kind, id, kept] of [
        ['agents', agent, ['specs/auth.md']],
        ['skills', skill.id, ['docs/guide.md']],
      ] as const) {
        const res = await putSet(app, kind, id, repo.id, bad);
        expect(res.statusCode).toBe(422);
        expect(res.json().error.code).toBe('validation_error');
        const items = (await getSet(app, kind, id, repo.id)).json().items.map((x: { path: string }) => x.path);
        expect(items).toEqual(kept);
      }
    });

    it('A7: a valid path of a file that does not exist is saved (and shows as missing)', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const res = await putSet(app, 'agents', agent, repo.id, ['docs/not-yet-written.md']);
      expect(res.statusCode).toBe(200);
      expect(res.json().items[0].status).toBe('missing');
    });

    it('a body without repo_id or with a non-uuid repo_id is rejected', async () => {
      const agent = await mkAgent();
      const noRepo = await app.inject({ method: 'PUT', url: `/agents/${agent}/context`, payload: { paths: [] } });
      expect(noRepo.statusCode).toBe(422);
      const badRepo = await app.inject({
        method: 'PUT',
        url: `/agents/${agent}/context`,
        payload: { repo_id: 'not-a-uuid', paths: [] },
      });
      expect(badRepo.statusCode).toBe(422);
    });
  });

  // -------------------------------------------------------- tenancy (AC-54)
  describe('AC-54 workspace scoping', () => {
    it('ids from another workspace answer 404 on every route', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const skill = await mkSkill();
      const foreignRepo = await mkRepo(otherWsId, dirA);
      const foreignAgent = await mkAgent(otherApp);
      const foreignSkill = await mkSkill(otherApp);

      // foreign repository, own agent / skill
      expect((await getList(app, foreignRepo.id)).statusCode).toBe(404);
      expect((await getDoc(app, foreignRepo.id, 'specs/auth.md')).statusCode).toBe(404);
      expect((await getSet(app, 'agents', agent, foreignRepo.id)).statusCode).toBe(404);
      expect((await putSet(app, 'agents', agent, foreignRepo.id, [])).statusCode).toBe(404);
      expect((await getSet(app, 'skills', skill.id, foreignRepo.id)).statusCode).toBe(404);
      expect((await putSet(app, 'skills', skill.id, foreignRepo.id, [])).statusCode).toBe(404);
      // foreign agent / skill, own repository
      expect((await getSet(app, 'agents', foreignAgent, repo.id)).statusCode).toBe(404);
      expect((await putSet(app, 'agents', foreignAgent, repo.id, ['specs/auth.md'])).statusCode).toBe(404);
      expect((await getSet(app, 'skills', foreignSkill.id, repo.id)).statusCode).toBe(404);
      expect((await putSet(app, 'skills', foreignSkill.id, repo.id, ['specs/auth.md'])).statusCode).toBe(404);
      // both foreign: the other workspace can use them, we cannot
      expect((await putSet(otherApp, 'agents', foreignAgent, foreignRepo.id, ['specs/auth.md'])).statusCode).toBe(200);
      expect((await getSet(app, 'agents', foreignAgent, foreignRepo.id)).statusCode).toBe(404);
      // nothing was written for the foreign owners by the refused calls
      expect(await storedAgentPaths(foreignAgent, repo.id)).toEqual([]);
      expect(await storedSkillPaths(foreignSkill.id, repo.id)).toEqual([]);
    });

    it('an unknown id answers 404', async () => {
      const repo = await mkRepo(wsId, dirA);
      const unknown = '00000000-0000-4000-8000-000000000000';
      expect((await getSet(app, 'agents', unknown, repo.id)).statusCode).toBe(404);
      expect((await putSet(app, 'skills', unknown, repo.id, [])).statusCode).toBe(404);
      expect((await getList(app, unknown)).statusCode).toBe(404);
    });
  });

  // ------------------------------------------------------------- NFR-3
  describe('NFR-3 atomic, repeatable saves', () => {
    it('saving the same set twice gives the same set and the same stored rows', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const paths = ['insights/lesson.md', 'specs/auth.md', 'docs/guide.md'];
      const first = await putSet(app, 'agents', agent, repo.id, paths);
      const rowsFirst = await storedAgentPaths(agent, repo.id);
      const second = await putSet(app, 'agents', agent, repo.id, paths);
      expect(second.statusCode).toBe(200);
      expect(second.json()).toEqual(first.json());
      expect(await storedAgentPaths(agent, repo.id)).toEqual(rowsFirst);
      expect(rowsFirst).toEqual(paths);
    });

    it('two concurrent saves leave exactly one complete set, never a mix', async () => {
      const repo = await mkRepo(wsId, dirA);
      const setX = ['specs/auth.md', 'docs/guide.md', 'readme.md'];
      const setY = ['insights/lesson.md', 'notes/Upper.MD'];
      for (const kind of ['agents', 'skills'] as const) {
        const id = kind === 'agents' ? await mkAgent() : (await mkSkill()).id;
        for (let i = 0; i < 8; i++) {
          const [rx, ry] = await Promise.all([
            putSet(app, kind, id, repo.id, setX),
            putSet(app, kind, id, repo.id, setY),
          ]);
          expect([rx.statusCode, ry.statusCode]).toEqual([200, 200]);
          const stored = kind === 'agents' ? await storedAgentPaths(id, repo.id) : await storedSkillPaths(id, repo.id);
          expect([setX, setY]).toContainEqual(stored);
          const read = (await getSet(app, kind, id, repo.id)).json().items.map((x: { path: string }) => x.path);
          expect(read).toEqual(stored);
        }
      }
    });

    describe('a failed save leaves no partly saved set', () => {
      beforeAll(async () => {
        await db().execute(sql`
          CREATE FUNCTION pc_it_boom() RETURNS trigger AS $$
          BEGIN
            IF NEW.path = 'boom.md' THEN RAISE EXCEPTION 'boom'; END IF;
            RETURN NEW;
          END $$ LANGUAGE plpgsql`);
        await db().execute(
          sql`CREATE TRIGGER pc_it_boom_a BEFORE INSERT ON agent_documents FOR EACH ROW EXECUTE FUNCTION pc_it_boom()`,
        );
        await db().execute(
          sql`CREATE TRIGGER pc_it_boom_s BEFORE INSERT ON skill_documents FOR EACH ROW EXECUTE FUNCTION pc_it_boom()`,
        );
      });
      afterAll(async () => {
        await db().execute(sql`DROP TRIGGER pc_it_boom_a ON agent_documents`);
        await db().execute(sql`DROP TRIGGER pc_it_boom_s ON skill_documents`);
        await db().execute(sql`DROP FUNCTION pc_it_boom()`);
      });

      it('an insert that fails after the delete restores the old agent set', async () => {
        const repo = await mkRepo(wsId, dirA);
        const agent = await mkAgent();
        await putSet(app, 'agents', agent, repo.id, ['specs/auth.md', 'docs/guide.md']);
        const res = await putSet(app, 'agents', agent, repo.id, ['readme.md', 'boom.md']);
        expect(res.statusCode).toBeGreaterThanOrEqual(500);
        expect(await storedAgentPaths(agent, repo.id)).toEqual(['specs/auth.md', 'docs/guide.md']);
      });

      it('an insert that fails after the delete restores the old skill set', async () => {
        const repo = await mkRepo(wsId, dirA);
        const skill = await mkSkill();
        await putSet(app, 'skills', skill.id, repo.id, ['insights/lesson.md']);
        const res = await putSet(app, 'skills', skill.id, repo.id, ['readme.md', 'boom.md']);
        expect(res.statusCode).toBeGreaterThanOrEqual(500);
        expect(await storedSkillPaths(skill.id, repo.id)).toEqual(['insights/lesson.md']);
      });
    });
  });

  // ------------------------------------------------------- NFR-4 / NFR-11
  describe('no model calls, no stored text', () => {
    it('NFR-4: listing, previewing, attaching and counting tokens make no LLM or embedding call', async () => {
      const repo = await mkRepo(wsId, dirA);
      const agent = await mkAgent();
      const skill = await mkSkill();
      const calls = () => llms.reduce((n, l) => n + l.calls.length, 0) + embedder.calls;
      const before = calls();

      expect((await getList(app, repo.id)).statusCode).toBe(200);
      expect((await getDoc(app, repo.id, 'specs/auth.md')).statusCode).toBe(200);
      expect((await putSet(app, 'agents', agent, repo.id, ['specs/auth.md'])).statusCode).toBe(200);
      expect((await putSet(app, 'skills', skill.id, repo.id, ['docs/guide.md'])).statusCode).toBe(200);
      expect((await getSet(app, 'agents', agent, repo.id)).json().total_tokens).toBe(10);
      expect((await getSet(app, 'skills', skill.id, repo.id)).json().total_tokens).toBe(11);

      expect(calls()).toBe(before);
    });

    it('NFR-11: after attaching and listing, no table holds document text; sets store paths only', async () => {
      const dir = join(base, `unique-${++seq}`);
      const word = 'QUOKKA_UNIQUE_WORD_7731';
      await put(dir, 'docs/unique.md', `# Title\n\n${word} is stored nowhere.\n`);
      const repo = await mkRepo(wsId, dir);
      const agent = await mkAgent();
      await putSet(app, 'agents', agent, repo.id, ['docs/unique.md']);
      expect((await getList(app, repo.id)).statusCode).toBe(200);
      expect((await getDoc(app, repo.id, 'docs/unique.md')).json().text).toContain(word);

      const tables = (await db().execute(
        sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      )) as unknown as { table_name: string }[];
      expect(tables.length).toBeGreaterThan(10);
      for (const { table_name } of tables) {
        const hit = (await db().execute(
          sql.raw(`SELECT count(*)::int AS n FROM "${table_name}" x WHERE x::text LIKE '%${word}%'`),
        )) as unknown as { n: number }[];
        expect({ table: table_name, rows: hit[0]!.n }).toEqual({ table: table_name, rows: 0 });
      }
      expect(await storedAgentPaths(agent, repo.id)).toEqual(['docs/unique.md']);
    });
  });

  // ---- sanity of the helper: approxTokens is the spec formula (guards the fixtures)
  it('fixture sizes match the spec formula', () => {
    expect([AUTH, GUIDE, LESSON, OWN, UPPER, README].map(approxTokens)).toEqual([10, 11, 2, 1, 3, 1]);
  });
});
