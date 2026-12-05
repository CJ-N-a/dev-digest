import { describe, it, expect } from 'vitest';
import type { PromptSectionMeta } from '@devdigest/shared';
import { assemblePrompt } from '@devdigest/reviewer-core';
import { buildPromptLogRecord, promptLogLine, sha256_12 } from '../src/platform/prompt-log.js';
import { buildIntentPrompt } from '../src/modules/intent/application-services/intent-prompt.js';
import { intentVerboseExtras } from '../src/modules/intent/application-services/intent-log-lines.js';
import type { CollectedIntentSources } from '../src/modules/intent/application-services/collect-intent-sources.js';

const FAKE_KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef0123';
const LEAK_DESC = 'LEAK_DESC_7f3';
const LEAK_SPEC = 'LEAK_SPEC_91a';
const LEAK_DIFF = 'LEAK_DIFF_c42';
const LEAK_ISSUE = 'LEAK_ISSUE_5d8';
const DOC_PATH = 'specs/secret-design-doc.md';
const ISSUE_REF = '#4711';
const MARKERS = [LEAK_DESC, LEAK_SPEC, LEAK_DIFF, LEAK_ISSUE, FAKE_KEY, 'sk-or-v1'];

const IDS = { correlationId: 'corr-1', prId: 'pr-1', stage: 'review' as const };
const MODEL = { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' };

const META: PromptSectionMeta[] = [
  { name: 'system', source: 'static', chars: 100, tokens: 25 },
  { name: 'diff', source: 'git_diff', chars: 400, tokens: 100 },
  { name: 'project_context', source: 'repo_file', chars: 70, tokens: 18, count: 2 },
];

describe('buildPromptLogRecord — default record (AC2)', () => {
  it('has the AC2 fields, computed totals and token method for review', () => {
    const r = buildPromptLogRecord(META, { ...IDS, runId: 'run-9', chunk: 3 }, MODEL);
    expect(r).toEqual({
      event: 'prompt.assembled',
      correlation_id: 'corr-1',
      run_id: 'run-9',
      pr_id: 'pr-1',
      stage: 'review',
      chunk: 3,
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      sections: META,
      total_chars: 570,
      total_tokens: 143,
      token_method: 'chars/4',
      verbose: false,
    });
  });

  it('intent_classifier uses chars/3.5; run_id and chunk are omitted when absent', () => {
    const r = buildPromptLogRecord(META, { ...IDS, stage: 'intent_classifier' }, MODEL);
    expect(r.token_method).toBe('chars/3.5');
    expect('run_id' in r).toBe(false);
    expect('chunk' in r).toBe(false);
  });

  it('drops extra (text) properties smuggled onto a section object', () => {
    const sneaky = [{ ...META[1]!, text: LEAK_DIFF, content: LEAK_DESC }] as unknown as PromptSectionMeta[];
    const json = JSON.stringify(buildPromptLogRecord(sneaky, IDS, MODEL));
    expect(json).not.toContain(LEAK_DIFF);
    expect(json).not.toContain(LEAK_DESC);
  });

  it('promptLogLine is a compact one-liner with stage, model and tokens', () => {
    const line = promptLogLine(buildPromptLogRecord(META, { ...IDS, chunk: 2 }, MODEL));
    expect(line).toBe(
      'prompt assembled · review#2 — openrouter/deepseek/deepseek-v4-flash, ~143 tokens (system=25, diff=100, project_context×2=18)',
    );
  });
});

describe('buildPromptLogRecord — verbose extras', () => {
  const long = 'x'.repeat(500);

  it('adds refs, hashes, chunk file and diff stats; flags verbose', () => {
    const r = buildPromptLogRecord(META, IDS, MODEL, {
      refs: { issues: ['#12'], docs: ['specs/a.md'] },
      sha256_12: { diff: 'abcdef012345' },
      chunk_file: 'src/a.ts',
      diff_stats: [{ path: 'src/a.ts', additions: 3, deletions: 1, hunks: 2 }],
    });
    expect(r.verbose).toBe(true);
    expect(r.refs).toEqual({ issues: ['#12'], docs: ['specs/a.md'] });
    expect(r.sha256_12).toEqual({ diff: 'abcdef012345' });
    expect(r.chunk_file).toBe('src/a.ts');
    expect(r.diff_stats).toEqual([{ path: 'src/a.ts', additions: 3, deletions: 1, hunks: 2 }]);
  });

  it('preview is clipped to 160 chars', () => {
    const r = buildPromptLogRecord(META, IDS, MODEL, { preview: { system: long } });
    expect(r.preview!.system).toHaveLength(160);
  });

  it('preview is redacted before clipping (key never survives, even cut at the boundary)', () => {
    const text = `${'a'.repeat(150)} ${FAKE_KEY}`;
    const r = buildPromptLogRecord(META, IDS, MODEL, { preview: { task: text } });
    expect(r.preview!.task).not.toContain('sk-');
    expect(r.preview!.task!.length).toBeLessThanOrEqual(160);
  });

  it('preview keeps only system/task/pr_intent', () => {
    const r = buildPromptLogRecord(META, IDS, MODEL, {
      preview: { system: 's', task: 't', pr_intent: 'i', diff: LEAK_DIFF, pr_description: LEAK_DESC } as never,
    });
    expect(Object.keys(r.preview!).sort()).toEqual(['pr_intent', 'system', 'task']);
    expect(JSON.stringify(r)).not.toContain(LEAK_DIFF);
  });

  it('sha256_12 is the first 12 hex chars of sha-256', () => {
    // sha256("abc") = ba7816bf8f01cfea414140de5dae2223...
    expect(sha256_12('abc')).toBe('ba7816bf8f01');
  });
});

/** AC3 / AC4 — the leak test, on the real intent prompt builder and the real reviewer-core assembler. */
describe('prompt.assembled never carries content (AC3, AC4)', () => {
  const collected: CollectedIntentSources = {
    pull: { id: 'pr-1', number: 7, title: 'Add auth', body: `${LEAK_DESC} ${FAKE_KEY}`, headSha: 'abc', repo: { owner: 'o', name: 'r' } },
    sources: [],
    texts: [
      { kind: 'title', ref: null, text: 'Add auth' },
      { kind: 'description', ref: null, text: `Adds auth. ${LEAK_DESC} key ${FAKE_KEY}` },
      { kind: 'issue', ref: ISSUE_REF, title: 'Issue title', text: `${LEAK_ISSUE} body` },
      { kind: 'spec', ref: DOC_PATH, text: `${LEAK_SPEC} spec body` },
    ],
    files: [{ path: 'src/auth.ts', hunkHeaders: ['@@ -1,2 +1,3 @@'] }],
    unavailable: [{ kind: 'issue', ref: '#999', status: 'unavailable', chars: 0, note: 'not found' }],
  };

  function intentRecord(verbose: boolean) {
    const built = buildIntentPrompt(collected);
    return buildPromptLogRecord(
      built.sections,
      { correlationId: 'c', prId: 'pr-1', stage: 'intent_classifier' },
      MODEL,
      verbose ? intentVerboseExtras(built) : null,
    );
  }

  function reviewRecord(verbose: boolean) {
    const { sections } = assemblePrompt({
      system: 'You are a reviewer.',
      task: 'Review PR #7',
      prDescription: `${LEAK_DESC} ${FAKE_KEY}`,
      specs: [`${LEAK_SPEC} spec`],
      diff: `+ const k = "${LEAK_DIFF}"; // ${FAKE_KEY}`,
    });
    return buildPromptLogRecord(
      sections,
      IDS,
      MODEL,
      verbose
        ? {
            sha256_12: { diff: sha256_12(LEAK_DIFF) },
            diff_stats: [{ path: 'src/auth.ts', additions: 1, deletions: 0, hunks: 1 }],
            preview: { system: 'You are a reviewer.' },
          }
        : null,
    );
  }

  it('intent default: no marker, key, doc path, issue ref or file path anywhere', () => {
    const json = JSON.stringify(intentRecord(false));
    for (const m of [...MARKERS, DOC_PATH, ISSUE_REF, '#999', 'src/auth.ts', 'Issue title']) {
      expect(json).not.toContain(m);
    }
    expect(JSON.parse(json).sections.map((s: PromptSectionMeta) => s.name)).toEqual([
      'system', 'pr_title', 'pr_description', 'issues', 'linked_docs', 'changed_files', 'unavailable_sources',
    ]);
  });

  it('intent default: issues and docs are single sections with count', () => {
    const r = intentRecord(false);
    expect(r.sections.find((s) => s.name === 'issues')!.count).toBe(1);
    expect(r.sections.find((s) => s.name === 'linked_docs')!.count).toBe(1);
    expect(r.refs).toBeUndefined();
  });

  it('intent verbose: adds refs and hashes, but no content marker or key', () => {
    const r = intentRecord(true);
    const json = JSON.stringify(r);
    expect(r.verbose).toBe(true);
    expect(r.refs).toEqual({ issues: [ISSUE_REF], docs: [DOC_PATH] });
    expect(r.sha256_12!.issues).toMatch(/^[0-9a-f]{12}$/);
    expect(r.sha256_12!.linked_docs).toMatch(/^[0-9a-f]{12}$/);
    for (const m of MARKERS) expect(json).not.toContain(m);
  });

  it('intent verbose: preview exists only for system/task/pr_intent', () => {
    const r = intentRecord(true);
    for (const k of Object.keys(r.preview ?? {})) expect(['system', 'task', 'pr_intent']).toContain(k);
    expect(r.preview!.system!.length).toBeLessThanOrEqual(160);
  });

  it('review default: no marker or key', () => {
    const json = JSON.stringify(reviewRecord(false));
    for (const m of MARKERS) expect(json).not.toContain(m);
  });

  it('review verbose: diff stats + hashes present, no marker or key', () => {
    const r = reviewRecord(true);
    const json = JSON.stringify(r);
    expect(r.diff_stats).toHaveLength(1);
    expect(r.sha256_12!.diff).toHaveLength(12);
    for (const m of MARKERS) expect(json).not.toContain(m);
  });
});
