import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readContainedText } from '../../../platform/contained-read.js';
import { isExcludedFolder } from '../domain-model/document.js';
import type {
  DocumentFiles,
  DocumentReadResult,
  DocumentRepoRef,
  RepoSymlinks,
} from '../domain-services/ports.js';

/**
 * Lists and reads markdown files of a local copy. Symbolic links are neither
 * listed nor followed while walking (A5): real links on disk are skipped by
 * `isFile()`, committed links (checked out as plain files under
 * `core.symlinks=false`) are found through git; reads go through `readContainedText`.
 */
export class FsDocumentFiles implements DocumentFiles {
  constructor(private symlinks: RepoSymlinks) {}

  async list(root: string, repo: DocumentRepoRef): Promise<{ rootExists: boolean; paths: string[] }> {
    try {
      await readdir(root);
    } catch {
      return { rootExists: false, paths: [] };
    }
    // Not a git repository or git failing: treat as "no links", the list must still work.
    const links = new Set(await this.symlinks.listSymlinks(repo).catch(() => [] as string[]));
    const paths: string[] = [];
    const walk = async (abs: string, rel: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(abs, { withFileTypes: true });
      } catch {
        return; // an unreadable folder is skipped, not fatal
      }
      const subdirs: Promise<void>[] = [];
      for (const e of entries) {
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!isExcludedFolder(e.name)) subdirs.push(walk(join(abs, e.name), childRel));
        } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
          if (!links.has(childRel)) paths.push(childRel);
        }
      }
      await Promise.all(subdirs);
    };
    await walk(root, '');
    return { rootExists: true, paths };
  }

  read(root: string, path: string): Promise<DocumentReadResult> {
    return readContainedText(root, path);
  }
}
