import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Review, StructuredRequest } from '@devdigest/shared';
import { approxTokens } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import * as t from '../src/db/schema.js';
import { RunLogger } from '../src/platform/run-logger.js';
import {
  MockAuthProvider,
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
} from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[reviews-project-context] Docker not available — skipping integration tests.');
}

const MB2 = 2 * 1024 * 1024;
const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };
const INTENT = { summary: 's', in_scope: [], out_of_scope: [], confidence: 'medium', missing_context: [] };
const TWO_FILES =
  'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n x\n+a\n' +
  'diff --git a/src/b.ts b/src/b.ts\n--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1,1 +1,2 @@\n y\n+b';

/** Mock review model that records each request and lets a test act between two requests. */
class HookedLLM extends MockLLMProvider {
  afterReviewCall?: (n: number) => Promise<void>;
  async completeStructured<T>(req: StructuredRequest<T>) {
    const res = await super.completeStructured(req);
    if (req.schemaName === 'Review') await this.afterReviewCall?.(this.reviewRequests().length);
    return res;
  }
  reviewRequests() {
    return this.calls
      .filter((c) => c.method === 'completeStructured' && (c.req as { schemaName?: string }).schemaName === 'Review')
      .map((c) => c.req as StructuredRequest<unknown>);
  }
  /** User messages of the review requests sent so far. */
  userMessages() {
    return this.reviewRequests().map((r) => r.messages.find((m) => m.role === 'user')!.content);
  }
}

/** The `## Project context` section of a user message, or null when there is none. */
function contextSection(user: string): string | null {
  const heading = '## Project context\n';
  const start = user.indexOf(heading);
  if (start < 0) return null;
  const rest = user.slice(start + heading.length);
  const next = rest.indexOf('\n\n## ');
  return next < 0 ? rest : rest.slice(0, next);
}
const pathsIn = (section: string) => [...section.matchAll(/^Path: (.*)$/gm)].map((m) => m[1]);

d('review runs with project context (Testcontainers pg, mock LLM)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let wsId: string;
  let base: string;
  let outside: string;
  let seq = 0;
  const llm = new HookedLLM('openai', { structured: REVIEW });
  const intentLlm = new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: INTENT } });

  const db = () => pg.handle.db;

  beforeAll(async () => {
    pg = await startPg();
    const [u] = await db().insert(t.users).values({ email: 'it@local', name: 'IT' }).returning();
    const [w] = await db().insert(t.workspaces).values({ name: 'reviews-pc' }).returning();
    wsId = w!.id;
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: TWO_FILES }),
        github: new MockGitHubClient(),
        llm: { openai: llm, openrouter: intentLlm },
        auth: new MockAuthProvider({ id: u!.id, email: 'it@local', name: 'IT' }, { id: wsId, name: 'ws' }),
      },
    });
    base = await mkdtemp(join(tmpdir(), 'dd-pc-run-'));
    outside = join(base, 'outside-secret.md');
    await writeFile(outside, 'OUTSIDE_SECRET_TEXT');
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
    await pg?.stop();
    if (base) await rm(base, { recursive: true, force: true });
  });

  // ----------------------------------------------------------------- helpers
  async function writeFiles(dir: string, files: Record<string, string | Buffer>) {
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, rel)), { recursive: true });
      await writeFile(join(dir, rel), content);
    }
  }

  /** A repository whose local copy is a fresh folder holding `files`. */
  async function mkRepo(files: Record<string, string | Buffer>, clonePath?: string | null) {
    const dir = join(base, `repo-${++seq}`);
    await mkdir(dir, { recursive: true });
    await writeFiles(dir, files);
    const name = `r${seq}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({
        workspaceId: wsId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: clonePath === undefined ? dir : clonePath,
      })
      .returning();
    return { repo: repo!, dir };
  }

  async function mkAgent(extra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `agent-${++seq}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.', ...extra },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  /** A skill with its documents for `repoId`, linked to `agentId` at `order`. */
  async function mkSkill(
    agentId: string,
    repoId: string,
    paths: string[],
    opts: { order: number; skillEnabled?: boolean; linkEnabled?: boolean },
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `skill-${++seq}`, description: 'd', type: 'rubric', body: `# Rubric ${seq}` },
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().id as string;
    const set = await app.inject({ method: 'PUT', url: `/skills/${id}/context`, payload: { repo_id: repoId, paths } });
    expect(set.statusCode).toBe(200);
    if (opts.skillEnabled === false) await db().update(t.skills).set({ enabled: false }).where(eq(t.skills.id, id));
    await db()
      .insert(t.agentSkills)
      .values({ agentId, skillId: id, order: opts.order, enabled: opts.linkEnabled !== false });
    return id;
  }

  async function attach(agentId: string, repoId: string, paths: string[]) {
    const res = await app.inject({ method: 'PUT', url: `/agents/${agentId}/context`, payload: { repo_id: repoId, paths } });
    expect(res.statusCode).toBe(200);
  }

  /** A new pull request of `repoId`, started by `agentId`; resolves when the run is terminal. */
  async function runReview(agentId: string, repoId: string) {
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId: wsId, repoId, number: ++seq, title: 'T', author: 'a', branch: 'f', base: 'main',
        headSha: 'abc', additions: 2, deletions: 0, filesCount: 2, status: 'needs_review',
      })
      .returning();
    await db().insert(t.prFiles).values([
      { prId: pr!.id, path: 'src/a.ts', additions: 1, deletions: 0, patch: '@@ -1,1 +1,2 @@\n x\n+a' },
      { prId: pr!.id, path: 'src/b.ts', additions: 1, deletions: 0, patch: '@@ -1,1 +1,2 @@\n y\n+b' },
    ]);
    const before = llm.reviewRequests().length;
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId } });
    expect(res.statusCode).toBe(200);
    const runId = res.json().runs[0].run_id as string;
    const [run] = await waitForPrRuns(db(), pr!.id, { expected: 1 });
    expect(run!.id).toBe(runId);
    const traceRes = await app.inject({ method: 'GET', url: `/runs/${runId}/trace` });
    return {
      runId,
      run: run!,
      trace: traceRes.statusCode === 200 ? (traceRes.json() as TraceJson) : undefined,
      users: llm.userMessages().slice(before),
    };
  }

  interface TraceJson {
    specs_read: string[];
    specs_skipped?: { path: string; reason: string }[];
    log: { msg: string }[];
    prompt_assembly: { specs: string | null; user: string };
  }

  // ------------------------------------------------------------ AC-55, 57, 58
  it('AC-55, AC-57, AC-58, AC-70: own and inherited documents of the PR repository go in full, in order, once each', async () => {
    const guide = 'GUIDE-START ' + 'g'.repeat(60_000) + ' GUIDE-END';
    const { repo } = await mkRepo({
      'docs/guide.md': guide,
      'specs/auth.md': 'AUTH requirement text',
      'insights/lesson.md': 'LESSON text',
      'docs/more.md': 'MORE text',
    });
    const other = await mkRepo({ 'specs/other.md': 'OTHER_REPO_TEXT' });
    const agent = await mkAgent();
    await attach(agent, repo.id, ['docs/guide.md', 'specs/auth.md']);
    await attach(agent, other.repo.id, ['specs/other.md']);
    // skill order 1 first; the second skill repeats specs/auth.md, which the agent already has
    await mkSkill(agent, repo.id, ['insights/lesson.md'], { order: 1 });
    await mkSkill(agent, repo.id, ['specs/auth.md', 'docs/more.md'], { order: 2 });

    const r = await runReview(agent, repo.id);
    expect(r.run.status).toBe('done');
    expect(r.users).toHaveLength(1);
    const section = contextSection(r.users[0]!)!;
    expect(section).not.toBeNull();

    expect(pathsIn(section)).toEqual(['docs/guide.md', 'specs/auth.md', 'insights/lesson.md', 'docs/more.md']);
    expect(section).toContain(guide); // full, uncut
    expect(section).toContain('AUTH requirement text');
    expect(section).toContain('LESSON text');
    expect(section).toContain('MORE text');
    expect(section.split('AUTH requirement text')).toHaveLength(2); // once
    expect(section).not.toContain('OTHER_REPO_TEXT');
    // AC-70: the trace lists the same paths in prompt order
    expect(r.trace!.specs_read).toEqual(['docs/guide.md', 'specs/auth.md', 'insights/lesson.md', 'docs/more.md']);
  });

  // ------------------------------------------------------------------ AC-59
  it('AC-59: documents of a skill disabled globally, or for the agent, stay out of the run', async () => {
    const { repo } = await mkRepo({
      'docs/own.md': 'OWN_TEXT',
      'docs/on.md': 'ON_SKILL_TEXT',
      'docs/off-global.md': 'OFF_GLOBAL_TEXT',
      'docs/off-link.md': 'OFF_LINK_TEXT',
    });
    const agent = await mkAgent();
    await attach(agent, repo.id, ['docs/own.md']);
    await mkSkill(agent, repo.id, ['docs/on.md'], { order: 1 });
    await mkSkill(agent, repo.id, ['docs/off-global.md'], { order: 2, skillEnabled: false });
    await mkSkill(agent, repo.id, ['docs/off-link.md'], { order: 3, linkEnabled: false });

    const r = await runReview(agent, repo.id);
    expect(r.run.status).toBe('done');
    const section = contextSection(r.users[0]!)!;
    expect(pathsIn(section)).toEqual(['docs/own.md', 'docs/on.md']);
    expect(section).not.toContain('OFF_GLOBAL_TEXT');
    expect(section).not.toContain('OFF_LINK_TEXT');
    expect(r.trace!.specs_read).toEqual(['docs/own.md', 'docs/on.md']);
  });

  // ---------------------------------------------------------- AC-60, 63, 75
  it('AC-60, AC-63: files are read at run start; a change while the run goes on does not reach later requests', async () => {
    const { repo, dir } = await mkRepo({ 'specs/live.md': 'ORIGINAL_TEXT_AT_START' });
    const agent = await mkAgent({ strategy: 'map-reduce' });
    await attach(agent, repo.id, ['specs/live.md']);
    // change the attached file between the first and the second per-file request
    llm.afterReviewCall = async (n) => {
      if (n === 1) await writeFile(join(dir, 'specs/live.md'), 'CHANGED_AFTER_START');
    };
    let r;
    try {
      r = await runReview(agent, repo.id);
    } finally {
      llm.afterReviewCall = undefined;
    }
    expect(r.run.status).toBe('done');
    expect(r.users).toHaveLength(2); // one request per file
    const sections = r.users.map((u) => contextSection(u));
    expect(sections[0]).toContain('ORIGINAL_TEXT_AT_START');
    expect(sections[1]).toBe(sections[0]); // AC-63: the same documents in every request
    expect(sections[1]).not.toContain('CHANGED_AFTER_START');
    expect(r.trace!.prompt_assembly.specs).toContain('ORIGINAL_TEXT_AT_START');
  });

  it('AC-60: a file edited before the run, after it was attached, is read as it is now', async () => {
    const { repo, dir } = await mkRepo({ 'docs/edited.md': 'TEXT_WHEN_ATTACHED' });
    const agent = await mkAgent();
    await attach(agent, repo.id, ['docs/edited.md']);
    await writeFile(join(dir, 'docs/edited.md'), 'TEXT_AT_RUN_START');
    const r = await runReview(agent, repo.id);
    const section = contextSection(r.users[0]!)!;
    expect(section).toContain('TEXT_AT_RUN_START');
    expect(section).not.toContain('TEXT_WHEN_ATTACHED');
  });

  // ------------------------------------------------- AC-64, 65, 66, 68, NFR-6
  describe('documents that cannot be used', () => {
    const files = {
      'ok.md': 'OK_DOC_TEXT', // 11 chars → 3 tokens
      'ws.md': '  \n\t\n',
      'big.md': Buffer.alloc(MB2 + 1, 'x'),
      'bin.md': Buffer.from('before\0after'),
      'bad.md': Buffer.from([0x61, 0xc3, 0x28]),
    };
    const attached = ['ok.md', 'gone.md', 'ws.md', 'big.md', 'bin.md', 'bad.md', 'escape.md'];
    const expectedSkipped = [
      { path: 'gone.md', reason: 'missing' },
      { path: 'ws.md', reason: 'empty' },
      { path: 'big.md', reason: 'too_large' },
      { path: 'bin.md', reason: 'unreadable' },
      { path: 'bad.md', reason: 'unreadable' },
      { path: 'escape.md', reason: 'unreadable' }, // symbolic link out of the local copy
    ];

    async function setup() {
      const { repo, dir } = await mkRepo(files);
      await symlink(outside, join(dir, 'escape.md'));
      const agent = await mkAgent();
      await attach(agent, repo.id, attached);
      return { repo, agent };
    }

    it('AC-64: the run completes with the readable document only; nothing outside the copy is sent (NFR-6)', async () => {
      const { repo, agent } = await setup();
      const r = await runReview(agent, repo.id);
      expect(r.run.status).toBe('done');
      expect(r.users).toHaveLength(1);
      const section = contextSection(r.users[0]!)!;
      expect(pathsIn(section)).toEqual(['ok.md']);
      expect(section).toContain('OK_DOC_TEXT');
      expect(r.users[0]).not.toContain('OUTSIDE_SECRET_TEXT');
      expect(JSON.stringify(r.trace)).not.toContain('OUTSIDE_SECRET_TEXT');
    });

    it('AC-65: the trace of the completed run lists the skipped paths with their reasons', async () => {
      const { repo, agent } = await setup();
      const r = await runReview(agent, repo.id);
      expect(r.trace!.specs_read).toEqual(['ok.md']);
      expect(r.trace!.specs_skipped).toEqual(expectedSkipped);
    });

    it('AC-66, AC-68: the run log has one line per skipped document and the included count and tokens, before the model call', async () => {
      const { repo, agent } = await setup();
      const r = await runReview(agent, repo.id);
      const msgs = r.trace!.log.map((l) => l.msg);
      expect(msgs).toContain('project context: 1 document(s) included · ~3 tokens · 6 skipped');
      for (const s of expectedSkipped) {
        expect(msgs).toContain(`project context: skipped ${s.path} (${s.reason})`);
      }
      const lastContextLine = Math.max(...msgs.map((m, i) => (m.startsWith('project context:') ? i : -1)));
      const promptLine = msgs.findIndex((m) => m.startsWith('prompt assembled · review'));
      expect(promptLine).toBeGreaterThan(-1);
      expect(lastContextLine).toBeLessThan(promptLine);
    });

    it('AC-67: when no document remains the section and the fixed sentence are left out', async () => {
      const { repo } = await mkRepo({}, join(base, 'local-copy-gone'));
      const agent = await mkAgent();
      await attach(agent, repo.id, ['specs/a.md', 'docs/b.md']);
      const r = await runReview(agent, repo.id);
      expect(r.run.status).toBe('done');
      expect(r.users[0]).not.toContain('## Project context');
      expect(r.users[0]).not.toMatch(/contradict/i);
      expect(r.trace!.prompt_assembly.specs).toBeNull();
      expect(r.trace!.specs_read).toEqual([]);
      expect(r.trace!.specs_skipped).toEqual([
        { path: 'specs/a.md', reason: 'missing' },
        { path: 'docs/b.md', reason: 'missing' },
      ]);
    });

    it('a repository with no local copy at all skips every document as missing and the run completes', async () => {
      const { repo } = await mkRepo({}, null);
      const agent = await mkAgent();
      await attach(agent, repo.id, ['specs/a.md']);
      const r = await runReview(agent, repo.id);
      expect(r.run.status).toBe('done');
      expect(r.trace!.specs_skipped).toEqual([{ path: 'specs/a.md', reason: 'missing' }]);
    });
  });

  // ------------------------------------------------------------- no set at all
  it('a run with no document set sends no section, records no skipped list, and logs zero documents', async () => {
    const { repo } = await mkRepo({ 'specs/a.md': 'NEVER_SENT' });
    const agent = await mkAgent();
    const r = await runReview(agent, repo.id);
    expect(r.run.status).toBe('done');
    expect(r.users[0]).not.toContain('## Project context');
    expect(r.users[0]).not.toContain('NEVER_SENT');
    expect(r.trace!.prompt_assembly.specs).toBeNull();
    expect(r.trace!.specs_read).toEqual([]);
    expect(r.trace!.specs_skipped).toBeUndefined();
    expect(r.trace!.log.map((l) => l.msg)).toContain('project context: 0 document(s) included · ~0 tokens · 0 skipped');
  });

  // -------------------------------------------------------------------- AC-69
  it('AC-69: when the document sets cannot be read the run fails with a message and no model call is made', async () => {
    const { repo } = await mkRepo({ 'specs/a.md': 'TEXT' });
    const agent = await mkAgent();
    await attach(agent, repo.id, ['specs/a.md']);
    const callsBefore = llm.reviewRequests().length;

    await db().execute(sql`ALTER TABLE agent_documents RENAME TO agent_documents_hidden`);
    let r;
    try {
      r = await runReview(agent, repo.id);
    } finally {
      await db().execute(sql`ALTER TABLE agent_documents_hidden RENAME TO agent_documents`);
    }
    expect(r.run.status).toBe('failed');
    expect(r.run.error).toMatch(/^Failed to read document sets: /);
    expect(llm.reviewRequests().length).toBe(callsBefore);
  });

  // ------------------------------------------------------- AC-73, AC-75, NFR-11
  describe('the trace keeps what was sent', () => {
    const word = 'QUOKKA_UNIQUE_WORD_5519';

    it('AC-73: the trace text is the fixed sentence and the documents exactly as sent in the prompt', async () => {
      const { repo } = await mkRepo({
        'specs/auth.md': `# Auth\n\n${word} must be rejected.\n`,
        'docs/guide.md': '# Guide\n\nSecond document.\n',
      });
      const agent = await mkAgent();
      await attach(agent, repo.id, ['specs/auth.md', 'docs/guide.md']);
      const r = await runReview(agent, repo.id);

      const traceText = r.trace!.prompt_assembly.specs!;
      expect(r.users[0]).toContain(`## Project context\n${traceText}`);
      expect(traceText).toContain(`${word} must be rejected.`);
      expect(traceText).toContain('Second document.');
      expect(traceText).toMatch(/contradict/i); // the fixed sentence is part of the traced text
      expect(traceText.trimStart().startsWith('##')).toBe(false); // the heading is not part of it
      // the saved user message of the trace is the one the model got
      expect(r.trace!.prompt_assembly.user).toBe(r.users[0]);
    });

    it('AC-75, NFR-11: after the file is deleted the trace still shows the text; deleting the run removes the text', async () => {
      const { repo, dir } = await mkRepo({ 'docs/gone-later.md': `${word} stays in the trace only.` });
      const agent = await mkAgent();
      await attach(agent, repo.id, ['docs/gone-later.md']);
      const r = await runReview(agent, repo.id);
      const before = r.trace!.prompt_assembly.specs!;
      expect(before).toContain(word);

      await rm(join(dir, 'docs/gone-later.md'));
      const again = (await app.inject({ method: 'GET', url: `/runs/${r.runId}/trace` })).json() as TraceJson;
      expect(again.prompt_assembly.specs).toBe(before);
      expect(again.specs_read).toEqual(['docs/gone-later.md']);

      // NFR-11: the text is stored only in run traces
      const tables = (await db().execute(
        sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      )) as unknown as { table_name: string }[];
      const holding: string[] = [];
      for (const { table_name } of tables) {
        const hit = (await db().execute(
          sql.raw(`SELECT count(*)::int AS n FROM "${table_name}" x WHERE x::text LIKE '%${word}%'`),
        )) as unknown as { n: number }[];
        if (hit[0]!.n > 0) holding.push(table_name);
      }
      expect(holding).toEqual(['run_traces']);

      const del = await app.inject({ method: 'DELETE', url: `/runs/${r.runId}` });
      expect(del.statusCode).toBeLessThan(300);
      const left = await db().select().from(t.runTraces).where(eq(t.runTraces.runId, r.runId));
      expect(left).toHaveLength(0);
      expect((await app.inject({ method: 'GET', url: `/runs/${r.runId}/trace` })).statusCode).toBe(404);
    });
  });

  // ------------------------------------------------------------------- NFR-10
  it('NFR-10: run and server log records carry paths, counts and tokens, never document text', async () => {
    const word = 'QUOKKA_LOG_WORD_8841';
    const { repo } = await mkRepo({ 'docs/log-check.md': `# Title\n\n${word}\n` });
    const agent = await mkAgent();
    // one readable document, plus one whose name carries a control character
    await attach(agent, repo.id, ['docs/log-check.md', 'docs/esc\u001b[31m.md']);

    const records: unknown[] = [];
    const origEvent = RunLogger.prototype.event;
    vi.spyOn(RunLogger.prototype, 'event').mockImplementation(function (this: RunLogger, kind, msg, data) {
      records.push({ kind, msg, data });
      return origEvent.call(this, kind, msg, data);
    });
    const origPrompt = RunLogger.prototype.promptAssembled;
    vi.spyOn(RunLogger.prototype, 'promptAssembled').mockImplementation(function (this: RunLogger, rec) {
      records.push(rec);
      return origPrompt.call(this, rec);
    });
    let r;
    try {
      r = await runReview(agent, repo.id);
    } finally {
      vi.restoreAllMocks();
    }
    expect(r.run.status).toBe('done');
    // the text did reach the model...
    expect(r.users[0]).toContain(word);
    // ...but no log record and no persisted log line has it
    expect(records.length).toBeGreaterThan(5);
    expect(JSON.stringify(records)).not.toContain(word);
    expect(JSON.stringify(r.trace!.log)).not.toContain(word);
    // the counts and paths are logged
    const msgs = r.trace!.log.map((l) => l.msg);
    expect(msgs).toContain(`project context: 1 document(s) included · ~${approxTokens(`# Title\n\n${word}\n`)} tokens · 1 skipped`);
    // control characters in a logged path are replaced
    const skippedLine = msgs.find((m) => m.startsWith('project context: skipped'))!;
    expect(skippedLine).toBe('project context: skipped docs/esc?[31m.md (missing)');
    expect(skippedLine).not.toContain('\u001b');
  });
});
