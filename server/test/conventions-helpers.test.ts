import { describe, it, expect } from 'vitest';
import {
  buildExtractionPrompt,
  buildSkillDraft,
  capFiles,
  configCandidatePaths,
  dedupeCandidates,
  evidenceUrl,
  findSnippet,
  normalizeRule,
  verifyCandidates,
  type ConventionRowLike,
  type SampledFile,
} from '../src/modules/conventions/helpers.js';
import { PROMPT_MAX_CHARS, SOURCE_MAX_CHARS } from '../src/modules/conventions/constants.js';

const SRC = [
  "import { ok } from './result';",
  '',
  'export async function load(id: string) {',
  '  const user = await db.users.find(id);',
  '',
  '  const posts = await db.posts.findMany({ userId: id });',
  '  return ok({ user, posts });',
  '}',
].join('\n');

const files: SampledFile[] = [
  { path: 'src/api/users.ts', content: SRC, kind: 'source' },
  { path: 'tsconfig.json', content: '{ "compilerOptions": { "strict": true } }', kind: 'config' },
];

const cand = (over: Partial<Parameters<typeof verifyCandidates>[0][number]> = {}) => ({
  rule: 'Use async/await, not .then() chains',
  category: 'Async',
  evidence_path: 'src/api/users.ts',
  evidence_snippet: 'const user = await db.users.find(id);\nconst posts = await db.posts.findMany({ userId: id });',
  confidence: 0.9,
  ...over,
});

describe('findSnippet', () => {
  it('matches ignoring indentation and blank lines, returns 1-based lines', () => {
    expect(findSnippet(SRC, '    const user = await db.users.find(id);\n  const posts = await db.posts.findMany({ userId: id });')).toEqual({
      start: 4,
      end: 6,
    });
  });

  it('strips a markdown fence around the snippet', () => {
    expect(findSnippet(SRC, '```ts\nreturn ok({ user, posts });\n```')).toEqual({ start: 7, end: 7 });
  });

  it('allows a long one-line substring but not a short one', () => {
    expect(findSnippet(SRC, 'db.posts.findMany')).toEqual({ start: 6, end: 6 });
    expect(findSnippet(SRC, 'ok(')).toBeNull();
  });

  it('returns null for an edited or invented snippet', () => {
    expect(findSnippet(SRC, 'const user = await db.users.findOne(id);')).toBeNull();
    expect(findSnippet(SRC, '   \n  ')).toBeNull();
  });
});

describe('verifyCandidates', () => {
  it('keeps grounded candidates with line numbers and normalized fields', () => {
    const { kept, dropped } = verifyCandidates([cand({ evidence_path: './src/api/users.ts' })], files);
    expect(dropped).toBe(0);
    expect(kept[0]).toMatchObject({ evidence_path: 'src/api/users.ts', category: 'async', lines: { start: 4, end: 6 } });
  });

  it('drops a candidate whose file was not sampled, does not exist, or lacks the snippet', () => {
    const { kept, dropped } = verifyCandidates(
      [
        cand({ evidence_path: 'src/other.ts' }),
        cand({ evidence_snippet: 'this line is not in the file at all' }),
        cand({ rule: '  ' }),
        cand(),
      ],
      files,
    );
    expect(dropped).toBe(3);
    expect(kept).toHaveLength(1);
  });
});

describe('dedupeCandidates', () => {
  it('drops rules equal to existing ones (punctuation/case-insensitive) and in-batch repeats', () => {
    const { kept, deduped } = dedupeCandidates(
      [{ rule: 'Use async/await!' }, { rule: 'New rule' }, { rule: 'new  rule.' }],
      ['use async await'],
    );
    expect(kept.map((c) => c.rule)).toEqual(['New rule']);
    expect(deduped).toBe(2);
    expect(normalizeRule(' Foo,  BAR ')).toBe('foo bar');
  });
});

describe('sampling helpers', () => {
  it('probes configs at the root and in each top-level folder of the samples', () => {
    const paths = configCandidatePaths(['server/src/a.ts', 'client/src/b.tsx', 'root.ts']);
    expect(paths).toContain('tsconfig.json');
    expect(paths).toContain('server/tsconfig.json');
    expect(paths).toContain('client/eslint.config.js');
  });

  it('caps each file and the total prompt size, configs first', () => {
    const big = 'x'.repeat(SOURCE_MAX_CHARS + 500);
    const many: SampledFile[] = Array.from({ length: 20 }, (_, i) => ({ path: `f${i}.ts`, content: big, kind: 'source' }));
    const out = capFiles([...many, { path: 'tsconfig.json', content: '{}', kind: 'config' }]);
    expect(out[0]!.path).toBe('tsconfig.json');
    expect(out[1]!.content).toContain('… (truncated)');
    expect(out.reduce((n, f) => n + f.content.length, 0)).toBeLessThanOrEqual(PROMPT_MAX_CHARS);
  });

  it('builds a system + user prompt that lists every file', () => {
    const msgs = buildExtractionPrompt('acme/api', files);
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user']);
    expect(msgs[1]!.content).toContain('### src/api/users.ts');
    expect(msgs[1]!.content).toContain('### tsconfig.json (config)');
  });
});

describe('evidenceUrl', () => {
  it('links to the lines on the default branch', () => {
    expect(evidenceUrl('acme/api', 'main', 'src/a b.ts', 3, 5)).toBe('https://github.com/acme/api/blob/main/src/a%20b.ts#L3-L5');
    expect(evidenceUrl('acme/api', 'main', 'src/a.ts', 3, 3)).toBe('https://github.com/acme/api/blob/main/src/a.ts#L3');
    expect(evidenceUrl('acme/api', 'main', null, null, null)).toBeNull();
  });
});

describe('buildSkillDraft', () => {
  const row = (over: Partial<ConventionRowLike>): ConventionRowLike => ({
    id: 'x',
    rule: 'Rule',
    category: 'error handling',
    evidencePath: 'src/a.ts',
    evidenceSnippet: 'a',
    evidenceLineStart: 25,
    evidenceLineEnd: 25,
    confidence: 0.6,
    status: 'accepted',
    ...over,
  });

  it('one section per convention, in order, headed by category, disabled by default', () => {
    const d = buildSkillDraft('repo-conventions', 'acme/api', [
      row({ rule: 'Errors go to toast' }),
      row({ rule: 'Use the axios instance', category: null, evidencePath: 'src/api/index.js', evidenceLineStart: 1, evidenceLineEnd: 1 }),
    ]);
    expect(d.enabled).toBe(false);
    expect(d.description).toBe('2 house conventions extracted from acme/api');
    expect(d.body.startsWith('# repo-conventions\n')).toBe(true);
    expect(d.body).toContain('## error handling\nErrors go to toast\nDetected in `src/a.ts:25-25`.');
    expect(d.body).toContain('## convention 2\nUse the axios instance');
    expect(d.body.indexOf('toast')).toBeLessThan(d.body.indexOf('axios'));
  });
});
