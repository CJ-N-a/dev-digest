import { describe, it, expect } from 'vitest';
import { approxTokens, type ContextLabel } from '@devdigest/shared';
import {
  compareDocuments,
  countAgentsByPath,
  groupInherited,
  isDocumentPath,
  labelFor,
  mergeDocuments,
} from '../src/modules/project-context/domain-model/document.js';

/**
 * SPEC-01 Project Context, domain rules. Expected values come from the spec's
 * acceptance criteria (AC-3, AC-4, AC-9, AC-38, AC-53 path rules, AC-57, AC-58).
 */

describe('labelFor (AC-3)', () => {
  it.each([
    ['specs/a.md', 'specs'],
    ['docs/a.md', 'docs'],
    ['insights/a.md', 'insights'],
    ['SPECS/a.md', 'specs'],
    ['Docs/a.md', 'docs'],
    ['InSights/a.md', 'insights'],
    ['a/b/specs/c/d.md', 'specs'],
  ] as const)('%s → %s', (path, label) => {
    expect(labelFor(path)).toBe(label);
  });

  it('the folder closest to the file wins when several carry a label', () => {
    expect(labelFor('docs/specs/a.md')).toBe('specs');
    expect(labelFor('specs/docs/a.md')).toBe('docs');
    expect(labelFor('insights/specs/docs/a.md')).toBe('docs');
  });

  it.each(['README.md', 'a/b/c.md', 'specification/a.md', 'myspecs/a.md'])(
    'no label for %s',
    (path) => {
      expect(labelFor(path)).toBeNull();
    },
  );

  it('only folders count: a file named like a label gets none', () => {
    expect(labelFor('specs.md')).toBeNull();
    expect(labelFor('a/docs.md')).toBeNull();
  });
});

describe('compareDocuments (AC-4)', () => {
  const doc = (path: string) => ({ path, label: labelFor(path) });

  it('orders by label (specs, docs, insights, unlabelled), then alphabetically by path', () => {
    const paths = [
      'zeta.md',
      'insights/b.md',
      'docs/b.md',
      'specs/b.md',
      'alpha.md',
      'insights/a.md',
      'docs/a/z.md',
      'specs/a/z.md',
      'docs/a.md',
      'specs/a.md',
    ];
    const sorted = paths.map(doc).sort(compareDocuments).map((d) => d.path);
    expect(sorted).toEqual([
      'specs/a.md',
      'specs/a/z.md',
      'specs/b.md',
      'docs/a.md',
      'docs/a/z.md',
      'docs/b.md',
      'insights/a.md',
      'insights/b.md',
      'alpha.md',
      'zeta.md',
    ]);
  });

  it('is independent of the input order', () => {
    const paths = ['b.md', 'specs/x.md', 'a.md', 'docs/y.md'];
    const a = paths.map(doc).sort(compareDocuments).map((d) => d.path);
    const b = [...paths].reverse().map(doc).sort(compareDocuments).map((d) => d.path);
    expect(a).toEqual(['specs/x.md', 'docs/y.md', 'a.md', 'b.md']);
    expect(b).toEqual(a);
  });

  it('keeps a labelled file ahead of an unlabelled one even when its path sorts later', () => {
    const a: { path: string; label: ContextLabel | null } = { path: 'zzz/insights/z.md', label: 'insights' };
    const b = { path: 'a.md', label: null };
    expect(compareDocuments(a, b)).toBeLessThan(0);
  });
});

describe('token estimate (AC-38)', () => {
  it.each([
    [0, 0],
    [4, 1],
    [5, 2],
    [8, 2],
    [9, 3],
  ])('%i characters → %i tokens', (len, tokens) => {
    expect(approxTokens('x'.repeat(len))).toBe(tokens);
  });
});

describe('isDocumentPath (AC-53 path rules)', () => {
  it.each([
    'README.md',
    'docs/a.md',
    'A.MD',
    'notes/Upper.Md',
    'a/b/c/d.md',
    '.devdigest/specs/a.md',
    'Node_Modules/a.md',
    'a'.repeat(1021) + '.md',
  ])('accepts %s', (path) => {
    expect(path.length).toBeLessThanOrEqual(1024);
    expect(isDocumentPath(path)).toBe(true);
  });

  it.each([
    ['absolute', '/etc/readme.md'],
    ['leaves the repository', '../outside.md'],
    ['leaves in the middle', 'a/../../b.md'],
    ['dot segment', './a.md'],
    ['dot segment inside', 'a/./b.md'],
    ['empty segment', 'a//b.md'],
    ['trailing slash', 'a.md/'],
    ['empty', ''],
    ['not markdown', 'a.txt'],
    ['no extension', 'README'],
    ['md only in a folder name', 'a.md/b.txt'],
    ['NUL byte', 'a\0.md'],
    ['backslash separator', 'a\\b.md'],
    ['node_modules', 'node_modules/a.md'],
    ['nested vendor', 'a/vendor/b.md'],
    ['dist', 'dist/a.md'],
    ['build', 'x/build/a.md'],
    ['out', 'out/a.md'],
    ['coverage', 'coverage/a.md'],
    ['dot folder', '.git/a.md'],
    ['dot folder nested', 'a/.hidden/b.md'],
    ['too long', 'a'.repeat(1022) + '.md'],
  ])('rejects: %s', (_why, path) => {
    expect(isDocumentPath(path)).toBe(false);
  });
});

describe('mergeDocuments (AC-57, AC-58)', () => {
  it('own documents first in their saved order, then each skill in the given order', () => {
    const merged = mergeDocuments(
      ['z.md', 'y.md'],
      [
        { skillName: 'second-skill', paths: ['s2b.md', 's2a.md'] },
        { skillName: 'first-skill', paths: ['s1.md'] },
      ],
    );
    expect(merged).toEqual(['z.md', 'y.md', 's2b.md', 's2a.md', 's1.md']);
  });

  it('a document reaching the run more than once is included once, at its first position', () => {
    const merged = mergeDocuments(
      ['a.md', 'b.md'],
      [
        { skillName: 's1', paths: ['b.md', 'c.md'] },
        { skillName: 's2', paths: ['c.md', 'd.md', 'a.md'] },
      ],
    );
    expect(merged).toEqual(['a.md', 'b.md', 'c.md', 'd.md']);
  });

  it('a document inherited twice with no own copy keeps the first skill position', () => {
    const merged = mergeDocuments([], [
      { skillName: 's1', paths: ['x.md', 'shared.md'] },
      { skillName: 's2', paths: ['shared.md', 'y.md'] },
    ]);
    expect(merged).toEqual(['x.md', 'shared.md', 'y.md']);
  });

  it('with nothing attached there is nothing to send', () => {
    expect(mergeDocuments([], [])).toEqual([]);
    expect(mergeDocuments([], [{ skillName: 's', paths: [] }])).toEqual([]);
  });
});

describe('groupInherited (AC-35, AC-36)', () => {
  it('lists each inherited path once with every skill that carries it', () => {
    const grouped = groupInherited([
      { skillName: 's1', paths: ['a.md', 'b.md'] },
      { skillName: 's2', paths: ['b.md', 'c.md'] },
    ]);
    expect(grouped).toEqual([
      { path: 'a.md', skills: ['s1'] },
      { path: 'b.md', skills: ['s1', 's2'] },
      { path: 'c.md', skills: ['s2'] },
    ]);
  });
});

describe('countAgentsByPath (AC-9)', () => {
  it('counts each agent once per path, however it reaches the document', () => {
    const counts = countAgentsByPath([
      { agentId: 'a1', path: 'x.md' },
      { agentId: 'a1', path: 'x.md' }, // same agent, directly and through a skill
      { agentId: 'a2', path: 'x.md' },
      { agentId: 'a2', path: 'y.md' },
    ]);
    expect(counts.get('x.md')).toBe(2);
    expect(counts.get('y.md')).toBe(1);
    expect(counts.get('z.md')).toBeUndefined();
  });
});
