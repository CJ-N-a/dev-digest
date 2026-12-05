import { INTENT_LIMITS, type ChangedFileOutline } from './intent.js';

/**
 * Pure text extraction for the intent sources: issue refs, external tracker
 * URLs, same-repo doc links, and hunk-header-only outlines of a diff. No I/O;
 * nothing here fetches a URL.
 */

export interface RepoIdent {
  owner: string;
  name: string;
}
export interface IssueRef extends RepoIdent {
  number: number;
}

const sameRepo = (a: RepoIdent, b: RepoIdent) =>
  a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase();

/** `#12`, `owner/repo#12`, `Fixes #12`, `https://github.com/o/r/issues/12`; deduped, first-seen order. */
export function extractIssueRefs(body: string, repo: RepoIdent): IssueRef[] {
  const re =
    /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)|(?<![\w/.-])([\w.-]+)\/([\w.-]+)#(\d+)|(?<![\w/&-])#(\d+)\b/g;
  const out: IssueRef[] = [];
  for (const m of body.matchAll(re)) {
    const ref: IssueRef = m[3]
      ? { owner: m[1]!, name: m[2]!, number: Number(m[3]) }
      : m[6]
        ? { owner: m[4]!, name: m[5]!, number: Number(m[6]) }
        : { owner: repo.owner, name: repo.name, number: Number(m[7]) };
    if (!out.some((r) => sameRepo(r, ref) && r.number === ref.number)) out.push(ref);
  }
  return out;
}

const EXTERNAL_HOSTS = (host: string): boolean =>
  host.endsWith('.atlassian.net') ||
  host === 'linear.app' ||
  host.endsWith('.linear.app') ||
  host === 'notion.so' ||
  host.endsWith('.notion.so') ||
  host === 'notion.site' ||
  host.endsWith('.notion.site');

const URL_RE = /https?:\/\/[^\s)>\]"'<]+/g;

/** Jira / Linear / Notion URLs found in the body (host allowlist). Never fetched. */
export function extractExternalTicketUrls(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(URL_RE)) {
    try {
      const u = new URL(m[0]);
      if (EXTERNAL_HOSTS(u.hostname.toLowerCase()) && !out.includes(m[0])) out.push(m[0]);
    } catch {
      /* not a URL */
    }
  }
  return out;
}

/** Repo-relative path, or null when it could escape the repo / is not a plain path. */
export function normalizeRepoPath(p: string): string | null {
  let s = p.trim();
  if (!s || s.includes('\\') || s.includes('\0') || /^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  for (;;) {
    if (s.startsWith('./')) s = s.slice(2);
    else if (s.startsWith('/')) s = s.slice(1);
    else break;
  }
  const segs = s.split('/').filter((x) => x.length > 0);
  if (segs.length === 0 || segs.some((x) => x === '..' || x === '.')) return null;
  return segs.join('/');
}

export type DocLink = { path: string } | { skipped: string; note: string };

const DOC_EXT = /\.mdx?$/i;

/**
 * Same-repo doc links: GitHub blob URLs of THIS repo, markdown links and bare
 * relative `.md`/`.mdx` paths. Blob URLs of other repos and unsafe paths come
 * back as `skipped`. Deduped by path.
 */
export function extractDocLinks(body: string, repo: RepoIdent): DocLink[] {
  const out: DocLink[] = [];
  const seen = new Set<string>();
  const addPath = (raw: string, ref: string) => {
    const path = normalizeRepoPath(raw);
    if (!path) {
      if (!seen.has(`!${ref}`)) {
        seen.add(`!${ref}`);
        out.push({ skipped: ref, note: 'invalid path' });
      }
      return;
    }
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ path });
  };

  for (const m of body.matchAll(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/blob\/[^\s/)]+\/([^\s)>\]"'#?]+)/g)) {
    if (!DOC_EXT.test(m[3]!)) continue;
    if (!sameRepo({ owner: m[1]!, name: m[2]! }, repo)) {
      out.push({ skipped: `${m[1]}/${m[2]}:${m[3]}`, note: 'other repository' });
      continue;
    }
    addPath(m[3]!, m[0]);
  }

  const text = body.replace(URL_RE, ' ');
  for (const m of text.matchAll(/(?<![\w/:.-])((?:[\w.-]+\/)*[\w.-]+\.mdx?)(?![\w/-])/gi)) {
    addPath(m[1]!, m[1]!);
  }
  return out;
}

const HUNK_RE = /^(@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)(.*)$/;

function headerOf(line: string): string | null {
  const m = HUNK_RE.exec(line);
  return m ? m[1]! + m[2]!.slice(0, INTENT_LIMITS.hunkContextChars) : null;
}

/** Hunk headers of one file's patch. Change bodies are never read into the result. */
export function outlineFromPatch(path: string, patch: string | null): ChangedFileOutline {
  const hunkHeaders: string[] = [];
  for (const line of (patch ?? '').split('\n')) {
    const h = headerOf(line);
    if (h) hunkHeaders.push(h);
    if (hunkHeaders.length >= INTENT_LIMITS.maxHeadersPerFile) break;
  }
  return { path, hunkHeaders };
}

/** Same outline from a raw multi-file unified diff (`diff --git` blocks). */
export function outlineFromRawDiff(raw: string): ChangedFileOutline[] {
  const files: ChangedFileOutline[] = [];
  let cur: ChangedFileOutline | null = null;
  for (const line of raw.split('\n')) {
    const g = /^diff --git a\/.+? b\/(.+)$/.exec(line);
    if (g) {
      if (files.length >= INTENT_LIMITS.maxFiles) break;
      cur = { path: g[1]!, hunkHeaders: [] };
      files.push(cur);
      continue;
    }
    if (!cur || cur.hunkHeaders.length >= INTENT_LIMITS.maxHeadersPerFile) continue;
    const h = headerOf(line);
    if (h) cur.hunkHeaders.push(h);
  }
  return files;
}
