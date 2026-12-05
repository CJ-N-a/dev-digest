/**
 * M4.1 — assemblePrompt returns `sections`: per-section metadata (name, source,
 * chars, tokens, count?) and nothing else (no text). Source: specs/M4.1 scope 3.
 */
import { describe, it, expect } from 'vitest';
import { assemblePrompt } from '../src/prompt.js';

const FULL = {
  system: 'SYS-PROMPT',
  task: 'Review PR #1',
  prDescription: 'DESC_TEXT_UNIQUE',
  skills: ['skill-a', 'skill-b'],
  memory: ['mem-1', 'mem-2', 'mem-3'],
  repoMap: 'REPOMAP_UNIQUE',
  specs: ['SPEC_ONE_UNIQUE', 'SPEC_TWO_UNIQUE'],
  callers: 'CALLERS_UNIQUE',
  diff: 'DIFF_LINE_UNIQUE',
};

describe('assemblePrompt — sections metadata (M4.1)', () => {
  it('lists sections in prompt order with closed-enum names and sources', () => {
    const { sections } = assemblePrompt(FULL);
    expect(sections.map((s) => [s.name, s.source])).toEqual([
      ['system', 'static'],
      ['task', 'pull_request'],
      ['pr_description', 'pull_request'],
      ['skills', 'skills_db'],
      ['memory', 'memory_db'],
      ['repo_map', 'repo_intel'],
      ['project_context', 'repo_file'],
      ['callers', 'repo_intel'],
      ['diff', 'git_diff'],
    ]);
  });

  it('system chars equal the assembled system message length; tokens are chars/4 rounded up', () => {
    const { sections, messages } = assemblePrompt(FULL);
    const sys = sections.find((s) => s.name === 'system')!;
    expect(sys.chars).toBe(messages[0]!.content.length);
    expect(sys.tokens).toBe(Math.ceil(messages[0]!.content.length / 4));
  });

  it('user-section chars add up to the user message (sections joined by a blank line)', () => {
    const { sections, messages } = assemblePrompt(FULL);
    const userSections = sections.filter((s) => s.name !== 'system');
    const sum = userSections.reduce((n, s) => n + s.chars, 0);
    expect(sum + 2 * (userSections.length - 1)).toBe(messages[1]!.content.length);
  });

  it('multi-item sections carry count (skills 2, memory 3, project_context 2); others have none', () => {
    const { sections } = assemblePrompt(FULL);
    const count = Object.fromEntries(sections.map((s) => [s.name, s.count]));
    expect(count.skills).toBe(2);
    expect(count.memory).toBe(3);
    expect(count.project_context).toBe(2);
    expect(count.diff).toBeUndefined();
    expect(count.system).toBeUndefined();
  });

  it('omits sections for absent inputs (only system + diff)', () => {
    const { sections } = assemblePrompt({ system: 's', diff: 'd' });
    expect(sections.map((s) => s.name)).toEqual(['system', 'diff']);
  });

  it('metadata only: each section has just name/source/chars/tokens(/count) and no content leaks', () => {
    const { sections } = assemblePrompt(FULL);
    for (const s of sections) {
      expect(Object.keys(s).every((k) => ['name', 'source', 'chars', 'tokens', 'count'].includes(k))).toBe(true);
    }
    const json = JSON.stringify(sections);
    for (const marker of ['DESC_TEXT_UNIQUE', 'REPOMAP_UNIQUE', 'SPEC_ONE_UNIQUE', 'CALLERS_UNIQUE', 'DIFF_LINE_UNIQUE', 'mem-1', 'skill-a']) {
      expect(json).not.toContain(marker);
    }
  });

  it('the returned `sections` equal assembly.sections', () => {
    const r = assemblePrompt(FULL);
    expect(r.assembly.sections).toEqual(r.sections);
  });
});
