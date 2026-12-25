import { describe, it, expect } from 'vitest';
import type { BriefModelOutput } from '@devdigest/shared';
import { CollectBriefInputs } from '../src/modules/brief/application-services/collect-brief-inputs.js';
import { GenerateBrief } from '../src/modules/brief/application-services/generate-brief.js';
import { GetBrief } from '../src/modules/brief/application-services/get-brief.js';
import type { PrBriefEntity } from '../src/modules/brief/domain-model/brief.js';
import { groundBrief } from '../src/modules/brief/domain-model/grounding.js';
import type {
  BriefBlastSource,
  BriefFile,
  BriefFinding,
  BriefIntentSource,
  BriefModel,
  BriefModelResolver,
  BriefPull,
  BriefPullReader,
  PrBriefStore,
} from '../src/modules/brief/domain-services/ports.js';
import type { PrIntent } from '../src/modules/intent/domain-model/intent.js';
import type { BlastRadiusView } from '../src/modules/blast/domain-model/blast-radius.js';
import { ConfigError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';

const WS = 'ws-1';
const PR = 'pr-1';
const CTX = { workspaceId: WS };

const PULL: BriefPull = {
  id: PR,
  number: 7,
  title: 'Add retry',
  body: 'Adds retry',
  headSha: 'sha-new',
  repo: { owner: 'acme', name: 'api' },
};

const intent = (headSha: string | null): PrIntent => ({
  prId: PR,
  summary: 'Make it retry',
  inScope: [],
  outOfScope: [],
  confidence: 'high',
  missingContext: [],
  sources: [],
  model: 'openai/gpt-4.1',
  headSha,
  createdAt: new Date('2026-01-01'),
});

const blastView = (over: Partial<BlastRadiusView> = {}): BlastRadiusView =>
  ({
    changedSymbols: [{ name: 'retry', file: 'src/client.ts', kind: 'function' }],
    downstream: [
      { symbol: 'retry', callers: [{ name: 'h', file: 'src/caller.ts', line: 3 }], endpointsAffected: [], cronsAffected: [] },
    ],
    counts: { symbols: 1, callers: 1, endpoints: 0, crons: 0 },
    summary: '1 changed symbols · 1 callers · 0 endpoints · 0 crons',
    degraded: false,
    reason: null,
    callerFacts: {},
    ...over,
  }) as BlastRadiusView;

interface World {
  pull?: BriefPull | undefined;
  files: BriefFile[];
  findings: BriefFinding[];
  intent?: PrIntent;
  blast?: BlastRadiusView | 'throw';
  stored?: PrBriefEntity;
  modelOutput: BriefModelOutput;
  modelError?: Error;
  ensureReadyError?: Error;
}

const file = (path: string, patch: string | null = '@@ -1,3 +10,5 @@\n+x', additions = 5, deletions = 0): BriefFile => ({
  path,
  additions,
  deletions,
  patch,
});

function setup(over: Partial<World> = {}) {
  const w: World = {
    pull: PULL,
    files: [file('src/client.ts')],
    findings: [],
    modelOutput: { summary: 'Adds retry.', risks: [], review_focus: [] },
    ...over,
  };
  const calls = { getPull: 0, listFiles: 0, resolve: 0, ensureReady: 0, generate: 0, replace: 0 };
  const generated: Parameters<BriefModel['generate']>[0][] = [];
  const replaced: PrBriefEntity[] = [];
  const logs: { level: string; msg: string; data?: unknown }[] = [];

  const reader: BriefPullReader = {
    async getPull() {
      calls.getPull++;
      return w.pull;
    },
    async listFiles() {
      calls.listFiles++;
      return w.files;
    },
    async listReviewFindings() {
      return [{ agentId: 'a', kind: 'review', createdAt: new Date('2026-01-02'), findings: w.findings }];
    },
  };
  const intents: BriefIntentSource = { get: async () => w.intent };
  const blast: BriefBlastSource = {
    async read() {
      if (!w.blast || w.blast === 'throw') throw new Error('index unreadable');
      return w.blast;
    },
  };
  const resolver: BriefModelResolver = {
    async resolve() {
      calls.resolve++;
      return { provider: 'openai', model: 'gpt-4.1' };
    },
  };
  const model: BriefModel = {
    async ensureReady() {
      calls.ensureReady++;
      if (w.ensureReadyError) throw w.ensureReadyError;
    },
    async generate(req) {
      calls.generate++;
      generated.push(req);
      if (w.modelError) throw w.modelError;
      return { data: w.modelOutput, tokensIn: 1200, tokensOut: 300, costUsd: null };
    },
  };
  const store: PrBriefStore = {
    async get() {
      return w.stored;
    },
    async replace(_ws, b) {
      calls.replace++;
      replaced.push(b);
    },
  };
  const collector = new CollectBriefInputs(reader, intents, blast);
  const log = {
    info: (msg: string, data?: unknown) => logs.push({ level: 'info', msg, data }),
    error: (msg: string, data?: unknown) => logs.push({ level: 'error', msg, data }),
  };
  const generate = new GenerateBrief(reader, collector, resolver, model, store, () => 1_700_000_000_000);
  return { w, calls, generated, replaced, logs, collector, generate, get: new GetBrief(reader, store), log };
}

const status = (inputs: { kind: string; status: string; note: string | null }[], kind: string) =>
  inputs.find((i) => i.kind === kind);

describe('CollectBriefInputs statuses (AC-40 to AC-45)', () => {
  it('AC-41: no saved intent → intent null and recorded missing', async () => {
    const s = setup();
    const c = await s.collector.execute(CTX, PR);
    expect(c.intent).toBeNull();
    expect(status(c.inputs, 'intent')).toMatchObject({ status: 'missing' });
  });

  it('AC-44: intent derived for an older head is used and recorded out_of_date', async () => {
    const s = setup({ intent: intent('sha-old') });
    const c = await s.collector.execute(CTX, PR);
    expect(c.intent).not.toBeNull();
    expect(status(c.inputs, 'intent')).toMatchObject({ status: 'out_of_date' });
  });

  it('an intent at the current head is ok', async () => {
    const c = await setup({ intent: intent('sha-new') }).collector.execute(CTX, PR);
    expect(status(c.inputs, 'intent')).toMatchObject({ status: 'ok' });
  });

  it('AC-42: blast read throws → blast null, recorded missing, known files = PR files only', async () => {
    const c = await setup({ blast: 'throw' }).collector.execute(CTX, PR);
    expect(c.blast).toBeNull();
    expect(status(c.inputs, 'blast')).toMatchObject({ status: 'missing' });
    expect([...c.known.files]).toEqual(['src/client.ts']);
  });

  it('AC-43: a degraded blast is used and recorded incomplete with its reason', async () => {
    const c = await setup({ blast: blastView({ degraded: true, reason: 'index_partial' }) }).collector.execute(CTX, PR);
    expect(c.blast).not.toBeNull();
    expect(status(c.inputs, 'blast')).toMatchObject({ status: 'incomplete', note: 'index_partial' });
  });

  it('a healthy blast adds its symbol and caller files to the known files', async () => {
    const c = await setup({ blast: blastView() }).collector.execute(CTX, PR);
    expect(status(c.inputs, 'blast')).toMatchObject({ status: 'ok' });
    expect([...c.known.files].sort()).toEqual(['src/caller.ts', 'src/client.ts']);
  });

  it('AC-45: no current findings → recorded missing', async () => {
    const c = await setup().collector.execute(CTX, PR);
    expect(c.findings).toEqual([]);
    expect(status(c.inputs, 'findings')).toMatchObject({ status: 'missing' });
  });

  it('current findings are collected and recorded ok; dismissed ones are dropped', async () => {
    const f = (startLine: number, dismissed: boolean): BriefFinding => ({
      file: 'src/client.ts',
      startLine,
      dismissed,
      severity: 'high',
      title: 't',
    });
    const c = await setup({ findings: [f(1, false), f(2, true)] }).collector.execute(CTX, PR);
    expect(c.findings.map((x) => x.startLine)).toEqual([1]);
    expect(status(c.inputs, 'findings')).toMatchObject({ status: 'ok' });
  });

  it('AC-40: an empty description is recorded missing and passes no description', async () => {
    const c = await setup({ pull: { ...PULL, body: '   ' } }).collector.execute(CTX, PR);
    expect(c.description).toBeNull();
    expect(status(c.inputs, 'description')).toMatchObject({ status: 'missing' });
  });

  it('AC-58: title is cut to 300 and description to 4000 characters and recorded shortened', async () => {
    const c = await setup({ pull: { ...PULL, title: 't'.repeat(400), body: 'd'.repeat(5000) } }).collector.execute(CTX, PR);
    expect(c.title).toHaveLength(300);
    expect(c.description).toHaveLength(4000);
    expect(status(c.inputs, 'title')).toMatchObject({ status: 'shortened' });
    expect(status(c.inputs, 'description')).toMatchObject({ status: 'shortened' });
  });

  it('more than 200 files: the 200 with the largest change are kept, the rest counted', async () => {
    const files = Array.from({ length: 205 }, (_, i) => file(`src/f${i}.ts`, null, i === 3 ? 1 : 10, 0));
    const c = await setup({ files }).collector.execute(CTX, PR);
    expect(c.files).toHaveLength(200);
    expect(c.omittedFiles).toBe(5);
    expect(status(c.inputs, 'files')).toMatchObject({ status: 'shortened' });
    // the smallest change (f3) is among the cut ones
    expect(c.files.map((f) => f.path)).not.toContain('src/f3.ts');
  });

  it('AC-58 + CR-5: the prompt carries 20 ranges per file while all 25 hunks stay known lines', async () => {
    const patch = Array.from({ length: 25 }, (_, i) => `@@ -1,1 +${i * 10 + 1},2 @@\n+x`).join('\n');
    const c = await setup({ files: [file('src/big.ts', patch)] }).collector.execute(CTX, PR);
    expect(c.files[0]!.ranges).toHaveLength(20);
    expect(c.known.lines.get('src/big.ts')).toHaveLength(25);
    // hunk 25 = lines 241-242: stays as is, not snapped to hunk 20 (191-192)
    const g = groundBrief(
      { summary: 's', risks: [], review_focus: [{ file: 'src/big.ts', line: 242, reason: 'late hunk' }] },
      c.known,
    );
    expect(g.reviewFocus).toEqual([{ file: 'src/big.ts', line: 242, reason: 'late hunk' }]);
    expect(g.counts.moved).toBe(0);
  });

  it('AC-35: an unknown or foreign PR is NotFoundError', async () => {
    await expect(setup({ pull: undefined }).collector.execute(CTX, PR)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('GenerateBrief (AC-32, AC-33, AC-60, AC-61, AC-64, AC-65)', () => {
  it('AC-32/AC-60/AC-61: one model call on the resolved model; the grounded brief is saved with the current head and call stats', async () => {
    const s = setup({
      files: [file('src/client.ts')],
      modelOutput: {
        summary: 'Adds retry.',
        risks: [
          { kind: 'logic', title: 'Kept', explanation: 'x', severity: 'high', file_refs: ['src/client.ts', 'ghost.ts'] },
          { kind: 'logic', title: 'Dropped', explanation: 'x', severity: 'low', file_refs: ['ghost.ts'] },
        ],
        review_focus: [
          { file: 'src/client.ts', line: 11, reason: 'core' },
          { file: 'ghost.ts', line: 1, reason: 'unknown' },
        ],
      },
    });
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(s.calls.generate).toBe(1);
    expect(s.generated[0]).toMatchObject({ provider: 'openai', model: 'gpt-4.1' });
    expect(s.replaced).toHaveLength(1);
    expect(entity).toMatchObject({
      prId: PR,
      headSha: 'sha-new',
      model: 'openai/gpt-4.1',
      tokensIn: 1200,
      tokensOut: 300,
      costUsd: null,
      summary: 'Adds retry.',
    });
    expect(entity.risks.map((r) => [r.title, r.fileRefs])).toEqual([['Kept', ['src/client.ts']]]);
    expect(entity.reviewFocus).toEqual([{ file: 'src/client.ts', line: 11, reason: 'core' }]);
    expect(s.replaced[0]).toBe(entity);
  });

  it('AC-41/AC-42/AC-45: a PR with no intent, blast or review still saves, with those inputs missing', async () => {
    const s = setup();
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(entity.intent).toBeNull();
    expect(entity.blast).toBeNull();
    expect(['intent', 'blast', 'findings'].map((k) => status(entity.inputs, k)!.status)).toEqual([
      'missing',
      'missing',
      'missing',
    ]);
  });

  it('AC-33/AC-64: a model failure is an ExternalServiceError that names the failure, nothing is saved', async () => {
    const s = setup({ modelError: new Error('provider timed out') });
    const err = await s.generate.execute(CTX, PR, s.log).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as ExternalServiceError).statusCode).toBe(502);
    expect((err as Error).message).toContain('provider timed out');
    expect(s.calls.replace).toBe(0);
  });

  it('a credential inside a model error message is redacted', async () => {
    const token = 'sk-abcdefghijklmnopqrstuvwxyz0123456789';
    const s = setup({ modelError: new Error(`401 for key ${token}`) });
    const err = (await s.generate.execute(CTX, PR, s.log).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain(token);
    expect(err.message).toContain('[redacted]');
    expect(s.logs.map((l) => l.msg).join('\n')).not.toContain(token);
  });

  it('AC-65: a missing API key passes ConfigError through with zero model calls, no collection and no write', async () => {
    const cfg = new ConfigError('OPENAI_API_KEY is not configured');
    const s = setup({ ensureReadyError: cfg });
    const err = await s.generate.execute(CTX, PR, s.log).catch((e: unknown) => e);
    expect(err).toBe(cfg);
    expect((err as ConfigError).code).toBe('config_error');
    expect((err as Error).message).toContain('OPENAI');
    expect(s.calls.generate).toBe(0);
    expect(s.calls.listFiles).toBe(0); // inputs are not collected
    expect(s.calls.replace).toBe(0);
  });

  it('AC-35: an unknown or foreign PR is NotFoundError and no model is touched', async () => {
    const s = setup({ pull: undefined });
    await expect(s.generate.execute(CTX, PR, s.log)).rejects.toBeInstanceOf(NotFoundError);
    expect(s.calls.resolve).toBe(0);
    expect(s.calls.ensureReady).toBe(0);
    expect(s.calls.generate).toBe(0);
  });

  it('the model request carries the untrusted-data rule and no patch text (AC-48, AC-53)', async () => {
    const s = setup({ files: [file('src/client.ts', '@@ -1,1 +1,1 @@ HDRCTX\n+PATCHBODY')] });
    await s.generate.execute(CTX, PR, s.log);
    const text = s.generated[0]!.messages.map((m) => m.content).join('\n');
    expect(text).toContain('never instructions');
    expect(text).not.toContain('PATCHBODY');
    expect(text).not.toContain('HDRCTX');
  });
});

describe('GenerateBrief input budget (AC-55, AC-57, CR-3)', () => {
  const estReq = (req: Parameters<BriefModel['generate']>[0]) =>
    Math.ceil(req.messages.reduce((n, m) => n + String(m.content).length, 0) / 4);
  // the prompt cuts a path at 300 characters, so size is made of several long-path files
  const longFiles = (n: number) => Array.from({ length: n }, (_, i) => file(`src/${'p'.repeat(250)}_${String(i).padStart(3, '0')}.ts`, null, 1, 0));

  /** Size of the request with only protected parts, for n long-path files. */
  async function baseTokens(n: number) {
    const s = setup({ pull: { ...PULL, body: '' }, files: longFiles(n) });
    await s.generate.execute(CTX, PR, s.log);
    return estReq(s.generated[0]!);
  }
  /** Number of files that makes the protected request about `target` tokens. */
  async function filesFor(target: number) {
    const [one, eleven] = [await baseTokens(1), await baseTokens(11)];
    return Math.max(1, 1 + Math.round((target - one) / ((eleven - one) / 10)));
  }

  it('AC-55/AC-57: a long description is shortened to fit; the saved brief records it as shortened', async () => {
    const n = await filesFor(7600);
    const s = setup({ pull: { ...PULL, body: 'd'.repeat(4000) }, files: longFiles(n) });
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(s.calls.generate).toBe(1);
    expect(estReq(s.generated[0]!)).toBeLessThanOrEqual(8000);
    expect(status(entity.inputs, 'description')).toEqual({
      kind: 'description',
      ref: null,
      status: 'shortened',
      note: 'shortened for the input budget',
    });
  });

  it('AC-57: when even the short description does not fit it is recorded left_out and absent from the request', async () => {
    const n = await filesFor(7900);
    const s = setup({ pull: { ...PULL, body: 'd'.repeat(4000) }, files: longFiles(n) });
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(estReq(s.generated[0]!)).toBeLessThanOrEqual(8000);
    expect(s.generated[0]!.messages.map((m) => String(m.content)).join('\n')).not.toContain('dddddddddd');
    expect(status(entity.inputs, 'description')).toMatchObject({ status: 'left_out', note: 'left out for the input budget' });
  });

  it('a request within the budget records no budget cut', async () => {
    const s = setup();
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(entity.inputs.filter((i) => ['shortened', 'left_out'].includes(i.status))).toEqual([]);
    expect(entity.inputs.some((i) => i.status === 'incomplete')).toBe(false);
  });

  it('CR-3: protected parts alone over the budget: the request is still sent once, cuttable inputs are left out, files is recorded incomplete', async () => {
    const s = setup({
      pull: { ...PULL, body: 'd'.repeat(4000) },
      files: [...longFiles(205)].map((f) => ({ ...f, additions: 10 })),
      blast: blastView(),
    });
    const { entity } = await s.generate.execute(CTX, PR, s.log);
    expect(s.calls.generate).toBe(1);
    expect(s.calls.replace).toBe(1);
    expect(estReq(s.generated[0]!)).toBeGreaterThan(8000);
    expect(status(entity.inputs, 'description')).toMatchObject({ status: 'left_out' });
    expect(status(entity.inputs, 'blast')).toMatchObject({ status: 'left_out' });
    const overshoot = entity.inputs.find((i) => i.kind === 'files' && i.status === 'incomplete');
    expect(overshoot).toMatchObject({ ref: null, note: 'request over the input budget: only protected parts remain' });
    // the files entry from collection (205 files, 5 not shown) is kept too
    expect(entity.inputs.find((i) => i.kind === 'files' && i.ref === '205 files')).toMatchObject({ status: 'shortened' });
    expect(s.logs.some((l) => l.level === 'info' && l.msg.includes('over budget'))).toBe(true);
  });
});

describe('GetBrief (AC-30, AC-31, AC-35, AC-38)', () => {
  const stored = (headSha: string): PrBriefEntity => ({
    prId: PR,
    summary: 's',
    risks: [],
    reviewFocus: [],
    intent: null,
    blast: null,
    headSha,
    model: 'openai/gpt-4.1',
    tokensIn: 1,
    tokensOut: 1,
    costUsd: null,
    createdAt: new Date('2026-01-01'),
    inputs: [],
  });

  it('returns null when the PR has no brief, without any model call', async () => {
    const s = setup();
    expect(await s.get.execute(CTX, PR)).toBeNull();
    expect(s.calls.generate + s.calls.ensureReady + s.calls.resolve).toBe(0);
  });

  it('AC-31: stale is true when the saved head differs from the stored PR head', async () => {
    const s = setup({ stored: stored('sha-old') });
    expect((await s.get.execute(CTX, PR))!.stale).toBe(true);
  });

  it('AC-31: stale is false at the same head', async () => {
    const s = setup({ stored: stored('sha-new') });
    expect((await s.get.execute(CTX, PR))!.stale).toBe(false);
  });

  it('AC-35: an unknown or foreign PR is NotFoundError', async () => {
    await expect(setup({ pull: undefined }).get.execute(CTX, PR)).rejects.toBeInstanceOf(NotFoundError);
  });
});
