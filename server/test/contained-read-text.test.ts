import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readContainedText } from '../src/platform/contained-read.js';

/**
 * SPEC-01 AC-41 / AC-64 (reason of a refused read) and NFR-6 (nothing outside
 * the local copy is ever returned). Reasons per the plan's A4:
 * missing | too_large | unreadable.
 */
const MB2 = 2 * 1024 * 1024;

describe('readContainedText', () => {
  let base: string;
  let clone: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-read-text-'));
    clone = join(base, 'clone');
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(base, 'secret.md'), 'OUTSIDE_SECRET_TEXT');
    await writeFile(join(clone, 'docs', 'ok.md'), '# Title\n\nПривіт, світе ✓\n');
    await writeFile(join(clone, 'empty.md'), '');
    await writeFile(join(clone, 'exact.md'), 'a'.repeat(MB2));
    await writeFile(join(clone, 'big.md'), 'a'.repeat(MB2 + 1));
    await writeFile(join(clone, 'bom.md'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('with bom')]));
    await writeFile(join(clone, 'bad-utf8.md'), Buffer.from([0x61, 0xc3, 0x28, 0x62]));
    await writeFile(join(clone, 'nul.md'), Buffer.from('before\0after'));
    await mkdir(join(clone, 'folder.md'));
    await symlink(join(base, 'secret.md'), join(clone, 'escape.md'));
    await symlink('docs/ok.md', join(clone, 'inside.md'));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('reads a regular UTF-8 file with its exact text', async () => {
    expect(await readContainedText(clone, 'docs/ok.md')).toEqual({
      ok: true,
      text: '# Title\n\nПривіт, світе ✓\n',
    });
  });

  it('an empty file is readable and has an empty text', async () => {
    expect(await readContainedText(clone, 'empty.md')).toEqual({ ok: true, text: '' });
  });

  it('keeps a leading byte order mark in the text', async () => {
    const r = await readContainedText(clone, 'bom.md');
    expect(r).toEqual({ ok: true, text: '\uFEFFwith bom' });
  });

  it('AC-41: a file of exactly 2 MB is read, one byte more is too_large', async () => {
    const exact = await readContainedText(clone, 'exact.md');
    expect(exact.ok).toBe(true);
    expect(await readContainedText(clone, 'big.md')).toEqual({ ok: false, reason: 'too_large' });
  });

  it('AC-41: invalid UTF-8 is unreadable', async () => {
    expect(await readContainedText(clone, 'bad-utf8.md')).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('AC-41: a NUL byte makes the file unreadable', async () => {
    expect(await readContainedText(clone, 'nul.md')).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('AC-64: a file that does not exist is missing', async () => {
    expect(await readContainedText(clone, 'nope.md')).toEqual({ ok: false, reason: 'missing' });
    expect(await readContainedText(clone, 'docs/nope/deeper.md')).toEqual({ ok: false, reason: 'missing' });
  });

  it('AC-64: a path below a regular file is missing', async () => {
    expect(await readContainedText(clone, 'docs/ok.md/child.md')).toEqual({ ok: false, reason: 'missing' });
  });

  it('AC-64: no local copy at all is missing', async () => {
    expect(await readContainedText(join(base, 'no-such-clone'), 'docs/ok.md')).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('a directory is unreadable, not missing', async () => {
    expect(await readContainedText(clone, 'folder.md')).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('NFR-6: a ../ path is refused and never returns the outside file', async () => {
    const r = await readContainedText(clone, '../secret.md');
    expect(r).toEqual({ ok: false, reason: 'unreadable' });
    expect(JSON.stringify(r)).not.toContain('OUTSIDE_SECRET_TEXT');
  });

  it('NFR-6: a ../ path that ends inside the folder again is still read normally', async () => {
    const r = await readContainedText(clone, 'docs/../docs/ok.md');
    expect(r.ok).toBe(true);
  });

  it('NFR-6: an absolute path is refused', async () => {
    const r = await readContainedText(clone, join(base, 'secret.md'));
    expect(r).toEqual({ ok: false, reason: 'unreadable' });
    expect(JSON.stringify(r)).not.toContain('OUTSIDE_SECRET_TEXT');
  });

  it('NFR-6: a symbolic link out of the folder is refused', async () => {
    const r = await readContainedText(clone, 'escape.md');
    expect(r).toEqual({ ok: false, reason: 'unreadable' });
    expect(JSON.stringify(r)).not.toContain('OUTSIDE_SECRET_TEXT');
  });

  it('NFR-6: a symbolic link that stays inside the folder is read', async () => {
    const r = await readContainedText(clone, 'inside.md');
    expect(r).toEqual({ ok: true, text: '# Title\n\nПривіт, світе ✓\n' });
  });

  it('a path with a NUL byte is refused', async () => {
    expect(await readContainedText(clone, 'docs/ok.md\0.txt')).toEqual({ ok: false, reason: 'unreadable' });
  });
});
