import { describe, it, expect } from 'vitest';
import { DeriveIntent } from '../src/modules/intent/application-services/derive-intent.js';
import type { CollectIntentSources, CollectedIntentSources } from '../src/modules/intent/application-services/collect-intent-sources.js';
import type { IntentLog, PrIntentStore, IntentClassifier } from '../src/modules/intent/domain-services/ports.js';
import type { PromptLogRecord } from '../src/platform/prompt-log.js';

const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef0123';

const collected: CollectedIntentSources = {
  pull: { id: 'pr-1', number: 7, title: 'T', body: 'LEAK_DESC_7f3', headSha: 'h1', repo: { owner: 'o', name: 'r' } },
  sources: [
    { kind: 'description', ref: null, status: 'ok', chars: 13, note: null },
    { kind: 'issue', ref: '#4711', status: 'ok', chars: 10, note: null },
  ],
  texts: [
    { kind: 'description', ref: null, text: `LEAK_DESC_7f3 ${KEY}` },
    { kind: 'issue', ref: '#4711', text: 'LEAK_ISSUE_5d8' },
  ],
  files: [],
  unavailable: [],
};

function setup(opts: { classifierThrows?: Error } = {}) {
  const records: PromptLogRecord[] = [];
  const lines: { msg: string; data?: unknown }[] = [];
  const log: IntentLog = {
    info: (msg, data) => void lines.push({ msg, data }),
    tool: (msg, data) => void lines.push({ msg, data }),
    result: (msg, data) => void lines.push({ msg, data }),
    error: (msg, data) => void lines.push({ msg, data }),
    promptAssembled: (r) => void records.push(r),
  };
  const classifier: IntentClassifier = {
    classify: async () => {
      if (opts.classifierThrows) throw opts.classifierThrows;
      return {
        data: { summary: 's', in_scope: [], out_of_scope: [], confidence: 'medium', missing_context: [] },
        tokensIn: 1, tokensOut: 1, costUsd: null,
      };
    },
  };
  const store: PrIntentStore = {
    get: async () => undefined,
    upsert: async (_ws, i) => ({ ...i, createdAt: new Date(0).toISOString() }) as never,
  };
  const uc = new DeriveIntent(
    { execute: async () => collected } as unknown as CollectIntentSources,
    { resolve: async () => ({ provider: 'openrouter', model: 'm-1' }) },
    classifier,
    store,
    () => 0,
  );
  return { uc, records, lines, log };
}

describe('DeriveIntent — prompt.assembled', () => {
  it('emits exactly one record carrying the context correlation id, stage and model', async () => {
    const { uc, records, log } = setup();
    await uc.execute({ workspaceId: 'w', correlationId: 'req-abc' }, 'pr-1', log);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      event: 'prompt.assembled',
      correlation_id: 'req-abc',
      pr_id: 'pr-1',
      stage: 'intent_classifier',
      provider: 'openrouter',
      model: 'm-1',
      verbose: false,
      token_method: 'chars/3.5',
    });
    expect(records[0]!.sections.map((s) => s.name)).toEqual(['system', 'pr_description', 'issues']);
  });

  it('default mode: nothing logged by the use case contains content, refs or the key', async () => {
    const { uc, records, lines, log } = setup();
    await uc.execute({ workspaceId: 'w', correlationId: 'c' }, 'pr-1', log);
    const json = JSON.stringify({ records, lines });
    for (const m of ['LEAK_DESC_7f3', 'LEAK_ISSUE_5d8', KEY, '#4711']) expect(json).not.toContain(m);
  });

  it('verbose mode: record has refs, still no content or key anywhere in the logs', async () => {
    const { uc, records, lines, log } = setup();
    await uc.execute({ workspaceId: 'w', correlationId: 'c', promptLogVerbose: true }, 'pr-1', log);
    expect(records[0]!.verbose).toBe(true);
    expect(records[0]!.refs).toEqual({ issues: ['#4711'], docs: [] });
    const json = JSON.stringify({ records, lines });
    for (const m of ['LEAK_DESC_7f3', 'LEAK_ISSUE_5d8', KEY]) expect(json).not.toContain(m);
  });

  it('falls back to log.info("prompt.assembled", record) when the log has no promptAssembled', async () => {
    const { uc, lines, log } = setup();
    delete log.promptAssembled;
    await uc.execute({ workspaceId: 'w', correlationId: 'c' }, 'pr-1', log);
    const hits = lines.filter((l) => l.msg === 'prompt.assembled');
    expect(hits).toHaveLength(1);
    expect((hits[0]!.data as PromptLogRecord).correlation_id).toBe('c');
  });

  it('redacts a secret in a classifier error message before logging it', async () => {
    const { uc, lines, log } = setup({ classifierThrows: new Error(`401 for key ${KEY}`) });
    await expect(uc.execute({ workspaceId: 'w', correlationId: 'c' }, 'pr-1', log)).rejects.toThrow();
    const errs = lines.filter((l) => l.msg.startsWith('intent classifier failed'));
    expect(errs).toHaveLength(1);
    expect(errs[0]!.msg).not.toContain(KEY);
    expect(errs[0]!.msg).toContain('[redacted]');
  });
});
