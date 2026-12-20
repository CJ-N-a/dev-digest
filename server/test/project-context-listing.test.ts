import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { FsDocumentFiles } from '../src/modules/project-context/infrastructure/document.fs-reader.js';
import type { RepoSymlinks } from '../src/modules/project-context/domain-services/ports.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

/**
 * SPEC-01 AC-2 (exact list of listed documents), plan A5 (links are not listed)
 * and "listing still works when the git call fails". Hermetic: real temporary
 * folders and a real temporary git repository, no network.
 */

const REPO = { owner: 'acme', name: 'widgets' };
const noLinks: RepoSymlinks = { listSymlinks: async () => [] };

async function put(root: string, rel: string, text = '# doc\n') {
  await mkdir(dirname(join(root, rel)), { recursive: true });
  await writeFile(join(root, rel), text);
}

describe('FsDocumentFiles.list — AC-2', () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-list-'));
    root = join(base, 'repo');
    // listed
    await put(root, 'readme.md');
    await put(root, 'docs/guide.md');
    await put(root, 'upper/DOCS/Upper.MD'); // own parent: a case-insensitive disk must not merge it with docs/
    await put(root, 'specs/a/b/deep.md');
    await put(root, '.devdigest/specs/own.md');
    await put(root, 'notes/Mixed.Md');
    await put(root, 'vendor-like/x.md'); // only the exact folder names are excluded
    await put(root, 'upper/Vendor/case.md'); // excluded names are case-sensitive
    // not listed: wrong extension
    await put(root, 'notes.txt');
    await put(root, 'docs/readme.markdown');
    await put(root, 'docs/mdfile');
    // not listed: excluded folders (top level and nested)
    for (const dir of ['node_modules', 'vendor', 'dist', 'build', 'out', 'coverage']) {
      await put(root, `${dir}/x.md`);
      await put(root, `pkg/${dir}/y.md`);
    }
    await put(root, 'node_modules/pkg/docs/deep.md');
    // not listed: dot folders other than .devdigest
    await put(root, '.git/info.md');
    await put(root, '.github/pull_request_template.md');
    await put(root, '.hidden/z.md');
    await put(root, 'docs/.cache/w.md');
    // a folder named like a markdown file holds no document itself
    await mkdir(join(root, 'folder.md'));
    // a symbolic link on disk is not listed (A5), neither to a file nor out of the folder
    await writeFile(join(base, 'outside.md'), 'OUTSIDE');
    await symlink(join(base, 'outside.md'), join(root, 'escape.md'));
    await symlink('docs/guide.md', join(root, 'alias.md'));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('lists exactly the markdown files outside excluded folders', async () => {
    const res = await new FsDocumentFiles(noLinks).list(root, REPO);
    expect(res.rootExists).toBe(true);
    expect([...res.paths].sort()).toEqual(
      [
        '.devdigest/specs/own.md',
        'upper/DOCS/Upper.MD',
        'upper/Vendor/case.md',
        'docs/guide.md',
        'notes/Mixed.Md',
        'readme.md',
        'specs/a/b/deep.md',
        'vendor-like/x.md',
      ].sort(),
    );
  });

  it('a local copy that is not on disk is reported apart from an empty repository', async () => {
    const files = new FsDocumentFiles(noLinks);
    const gone = await files.list(join(base, 'does-not-exist'), REPO);
    expect(gone).toEqual({ rootExists: false, paths: [] });

    const empty = join(base, 'empty-repo');
    await mkdir(empty);
    expect(await files.list(empty, REPO)).toEqual({ rootExists: true, paths: [] });
  });

  it('listing still works when the call that finds committed links fails', async () => {
    const failing: RepoSymlinks = {
      listSymlinks: async () => {
        throw new Error('git exploded');
      },
    };
    const res = await new FsDocumentFiles(failing).list(root, REPO);
    expect(res.rootExists).toBe(true);
    expect(res.paths).toContain('docs/guide.md');
    expect(res.paths).toHaveLength(8);
  });

  it('listing still works when the folder is not a git repository (real git call fails)', async () => {
    const cloneDir = join(base, 'clones');
    const plain = join(cloneDir, REPO.owner, REPO.name);
    await put(plain, 'docs/a.md');
    await put(plain, 'b.md');
    const git = new SimpleGitClient(cloneDir);
    await expect(git.listSymlinks(REPO)).rejects.toBeDefined();

    const res = await new FsDocumentFiles(git).list(plain, REPO);
    expect([...res.paths].sort()).toEqual(['b.md', 'docs/a.md']);
  });
});

describe('FsDocumentFiles.list — committed git symbolic links (plan A5)', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
      .toString()
      .trim();

  let base: string;
  let cloneDir: string;
  let clonePath: string;
  let client: SimpleGitClient;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-list-git-'));
    const upstream = join(base, 'upstream');
    cloneDir = join(base, 'clones');
    await mkdir(upstream);
    git(upstream, 'init', '-q', '-b', 'main');
    git(upstream, 'config', 'user.email', 't@example.com');
    git(upstream, 'config', 'user.name', 't');
    await put(upstream, 'docs/real.md', '# real\n');
    await put(upstream, 'docs/b "quoted" é.md', '# regular file with an unusual name\n');
    // committed links (mode 120000): to a document, to a path outside, and with unusual names
    await symlink('real.md', join(upstream, 'docs/link.md'));
    await symlink('/etc/hosts', join(upstream, 'docs/abs-link.md'));
    await symlink('real.md', join(upstream, 'docs/a "quoted" é.md'));
    await symlink('real.md', join(upstream, 'docs/tab\there.md'));
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-q', '-m', 'init');
    // sanity: the fixture really holds mode 120000 entries
    expect(git(upstream, 'ls-files', '-s', 'docs/link.md')).toMatch(/^120000 /);

    client = new SimpleGitClient(cloneDir);
    const res = await client.clone(REPO, upstream);
    clonePath = res.path;
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('the clone keeps the links as plain files (core.symlinks=false), so the file system cannot tell', async () => {
    // fixture check: without the git list these would be listed as documents
    const res = await new FsDocumentFiles(noLinks).list(clonePath, REPO);
    expect(res.paths).toContain('docs/link.md');
    expect(res.paths).toContain('docs/abs-link.md');
  });

  it('leaves committed links out and keeps regular files, including unusual names', async () => {
    const res = await new FsDocumentFiles(client).list(clonePath, REPO);
    expect([...res.paths].sort()).toEqual(['docs/b "quoted" é.md', 'docs/real.md']);
  });
});
