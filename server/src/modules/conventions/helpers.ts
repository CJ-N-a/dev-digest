/** Pure helpers of the conventions module (no I/O) — unit-tested. */
import type { ChatMessage, ConventionItem } from '@devdigest/shared';
import {
  CONFIG_FILE_NAMES,
  CONFIG_MAX_CHARS,
  EXTRACTION_SYSTEM_PROMPT,
  MAX_CONFIG_FILES,
  MIN_PARTIAL_SNIPPET_CHARS,
  PROMPT_MAX_CHARS,
  SOURCE_MAX_CHARS,
} from './constants.js';

export interface SampledFile {
  path: string;
  content: string;
  kind: 'config' | 'source';
}

export interface LineRange {
  start: number;
  end: number;
}

/** Strip `./` and leading slashes so model paths compare with repo paths. */
export function normalizePath(p: string): string {
  return p.trim().replace(/^\.\/+/, '').replace(/^\/+/, '');
}

/** Lowercase, drop punctuation, collapse spaces — the re-scan dedupe key. */
export function normalizeRule(rule: string): string {
  return rule
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove a surrounding ```lang … ``` fence the model may add despite the prompt. */
function stripFence(snippet: string): string {
  const m = snippet.trim().match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  return m ? m[1]! : snippet;
}

/**
 * Find `snippet` in `content` ignoring indentation and blank lines.
 * Returns 1-based line numbers of the first match, or null (= no evidence).
 * A single-line snippet may also be a substring of one line (min length guard).
 */
export function findSnippet(content: string, snippet: string): LineRange | null {
  const wanted = stripFence(snippet)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (wanted.length === 0) return null;

  const lines = content
    .split('\n')
    .map((l, i) => ({ text: l.trim(), no: i + 1 }))
    .filter((l) => l.text.length > 0);

  for (let i = 0; i + wanted.length <= lines.length; i++) {
    let ok = true;
    for (let k = 0; k < wanted.length; k++) {
      if (lines[i + k]!.text !== wanted[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return { start: lines[i]!.no, end: lines[i + wanted.length - 1]!.no };
  }

  if (wanted.length === 1 && wanted[0]!.length >= MIN_PARTIAL_SNIPPET_CHARS) {
    const hit = lines.find((l) => l.text.includes(wanted[0]!));
    if (hit) return { start: hit.no, end: hit.no };
  }
  return null;
}

export interface RawCandidate {
  rule: string;
  category: string;
  evidence_path: string;
  evidence_snippet: string;
  confidence: number;
}

export interface VerifiedCandidate extends RawCandidate {
  lines: LineRange;
}

/**
 * Evidence gate (code, no model): the path must be one of the sampled files and
 * the snippet must be found in it. Everything else is dropped.
 */
export function verifyCandidates(
  candidates: RawCandidate[],
  files: SampledFile[],
): { kept: VerifiedCandidate[]; dropped: number } {
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const kept: VerifiedCandidate[] = [];
  let dropped = 0;
  for (const c of candidates) {
    const path = normalizePath(c.evidence_path);
    const content = byPath.get(path);
    const lines = content !== undefined && c.rule.trim() ? findSnippet(content, c.evidence_snippet) : null;
    if (!lines) {
      dropped++;
      continue;
    }
    kept.push({
      ...c,
      rule: c.rule.trim(),
      category: c.category.trim().toLowerCase(),
      evidence_path: path,
      evidence_snippet: stripFence(c.evidence_snippet).replace(/\s+$/, ''),
      lines,
    });
  }
  return { kept, dropped };
}

/** Drop candidates whose rule matches an existing (accepted/rejected) one or repeats in the batch. */
export function dedupeCandidates<T extends { rule: string }>(
  candidates: T[],
  existingRules: string[],
): { kept: T[]; deduped: number } {
  const seen = new Set(existingRules.map(normalizeRule));
  const kept: T[] = [];
  for (const c of candidates) {
    const key = normalizeRule(c.rule);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push(c);
  }
  return { kept, deduped: candidates.length - kept.length };
}

/** Config paths to probe: root + every top-level folder that holds a sampled file. */
export function configCandidatePaths(samplePaths: string[]): string[] {
  const dirs = new Set<string>(['']);
  for (const p of samplePaths) {
    const i = p.indexOf('/');
    if (i > 0) dirs.add(p.slice(0, i));
  }
  const out: string[] = [];
  for (const d of dirs) for (const n of CONFIG_FILE_NAMES) out.push(d ? `${d}/${n}` : n);
  return out;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n… (truncated)`;
}

/** Cap every file and the whole set; configs first, then sources in rank order. */
export function capFiles(files: SampledFile[]): SampledFile[] {
  const configs = files.filter((f) => f.kind === 'config').slice(0, MAX_CONFIG_FILES);
  const sources = files.filter((f) => f.kind === 'source');
  const out: SampledFile[] = [];
  let total = 0;
  for (const f of [...configs, ...sources]) {
    const content = clip(f.content, f.kind === 'config' ? CONFIG_MAX_CHARS : SOURCE_MAX_CHARS);
    if (total + content.length > PROMPT_MAX_CHARS) break;
    total += content.length;
    out.push({ ...f, content });
  }
  return out;
}

/** The single extraction call: system rules + every sampled file. */
export function buildExtractionPrompt(repoFullName: string, files: SampledFile[]): ChatMessage[] {
  const body = files
    .map((f) => `### ${f.path}${f.kind === 'config' ? ' (config)' : ''}\n\`\`\`\n${f.content}\n\`\`\``)
    .join('\n\n');
  return [
    { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Repository: ${repoFullName}\nFiles (configs first, then the highest-ranked source files):\n\n${body}`,
    },
  ];
}

/** GitHub blob link to the evidence lines (default branch of the analyzed repo). */
export function evidenceUrl(
  fullName: string,
  branch: string,
  path: string | null,
  start: number | null,
  end: number | null,
): string | null {
  if (!path) return null;
  const encPath = path.split('/').map(encodeURIComponent).join('/');
  const anchor = start ? (end && end !== start ? `#L${start}-L${end}` : `#L${start}`) : '';
  return `https://github.com/${fullName}/blob/${encodeURIComponent(branch)}/${encPath}${anchor}`;
}

export interface ConventionRowLike {
  id: string;
  rule: string;
  category: string | null;
  evidencePath: string | null;
  evidenceSnippet: string | null;
  evidenceLineStart: number | null;
  evidenceLineEnd: number | null;
  confidence: number | null;
  status: 'pending' | 'accepted' | 'rejected';
}

export function toConventionItemDto(
  r: ConventionRowLike,
  repo: { fullName: string; defaultBranch: string },
): ConventionItem {
  return {
    id: r.id,
    rule: r.rule,
    category: r.category,
    evidence_path: r.evidencePath ?? '',
    evidence_snippet: r.evidenceSnippet ?? '',
    evidence_line_start: r.evidenceLineStart,
    evidence_line_end: r.evidenceLineEnd,
    evidence_url: evidenceUrl(repo.fullName, repo.defaultBranch, r.evidencePath, r.evidenceLineStart, r.evidenceLineEnd),
    confidence: Math.min(1, Math.max(0, r.confidence ?? 0)),
    accepted: r.status === 'accepted',
    status: r.status,
  };
}

/** Lowercase slug that satisfies SKILL_NAME_RE. */
export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'repo'
  );
}

/**
 * The skill draft shown in the "Create skill from conventions" modal.
 * One section per convention, headed by its category; no snippets (keeps it small).
 */
export function buildSkillDraft(
  name: string,
  repoFullName: string,
  items: ConventionRowLike[],
): { name: string; description: string; body: string; enabled: boolean } {
  const n = items.length;
  const sections = items.map((c, i) => {
    const heading = c.category?.trim() || `convention ${i + 1}`;
    const where = c.evidencePath
      ? `\nDetected in \`${c.evidencePath}${c.evidenceLineStart ? `:${c.evidenceLineStart}-${c.evidenceLineEnd ?? c.evidenceLineStart}` : ''}\`.`
      : '';
    return `## ${heading}\n${c.rule}${where}`;
  });
  const body = [
    `# ${name}`,
    '',
    'House conventions detected in this repo. Flag changes that violate any rule below and cite the offending `file:line`.',
    '',
    sections.join('\n\n'),
  ].join('\n');
  return {
    name,
    description: `${n} house convention${n === 1 ? '' : 's'} extracted from ${repoFullName}`,
    body,
    enabled: false,
  };
}
