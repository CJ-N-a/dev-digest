import type { ContextLabel } from '@devdigest/shared';

/** Project Context documents: pure rules over repository-relative paths. */

export const MAX_PATH_CHARS = 1024;
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

/** Folder names whose subtree is never listed (AC-2). Case-sensitive. */
const EXCLUDED_FOLDERS: ReadonlySet<string> = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  'out',
  'coverage',
]);

/** A folder is excluded by name, or when it is a dot folder other than `.devdigest` (AC-2). */
export function isExcludedFolder(name: string): boolean {
  if (EXCLUDED_FOLDERS.has(name)) return true;
  return name.startsWith('.') && name !== '.devdigest';
}

/**
 * AC-53: relative, `/` separators, no empty / `.` / `..` segment, no NUL, `.md`
 * in any letter case, no excluded folder, at most 1,024 characters.
 */
export function isDocumentPath(path: string): boolean {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_PATH_CHARS) return false;
  if (path.includes('\0') || path.includes('\\') || path.startsWith('/')) return false;
  const segments = path.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return false;
  }
  const folders = segments.slice(0, -1);
  if (folders.some(isExcludedFolder)) return false;
  return segments[segments.length - 1]!.toLowerCase().endsWith('.md');
}

const LABELS: readonly ContextLabel[] = ['specs', 'docs', 'insights'];

/** AC-3: the folder named specs/docs/insights (any case) closest to the file wins. */
export function labelFor(path: string): ContextLabel | null {
  const folders = path.split('/').slice(0, -1);
  for (let i = folders.length - 1; i >= 0; i--) {
    const name = folders[i]!.toLowerCase();
    const hit = LABELS.find((l) => l === name);
    if (hit) return hit;
  }
  return null;
}

const labelRank = (l: ContextLabel | null): number => (l === null ? LABELS.length : LABELS.indexOf(l));

/** AC-4: specs, docs, insights, unlabelled; alphabetical by path inside a group. */
export function compareDocuments(
  a: { path: string; label: ContextLabel | null },
  b: { path: string; label: ContextLabel | null },
): number {
  const byLabel = labelRank(a.label) - labelRank(b.label);
  if (byLabel !== 0) return byLabel;
  const al = a.path.toLowerCase();
  const bl = b.path.toLowerCase();
  if (al !== bl) return al < bl ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

export interface SkillDocumentPaths {
  skillName: string;
  paths: readonly string[];
}

/**
 * AC-57, AC-58: own documents first (saved order), then each skill's documents
 * in the given skill order; a path appears once, at its first position.
 */
export function mergeDocuments(own: readonly string[], inheritedBySkill: readonly SkillDocumentPaths[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (p: string) => {
    if (seen.has(p)) return;
    seen.add(p);
    out.push(p);
  };
  own.forEach(push);
  for (const s of inheritedBySkill) s.paths.forEach(push);
  return out;
}

/** Documents inherited through skills: each path once (first-skill order), with every skill name that carries it. */
export function groupInherited(
  inheritedBySkill: readonly SkillDocumentPaths[],
): { path: string; skills: string[] }[] {
  const byPath = new Map<string, string[]>();
  for (const s of inheritedBySkill) {
    for (const p of s.paths) {
      const skills = byPath.get(p);
      if (!skills) byPath.set(p, [s.skillName]);
      else if (!skills.includes(s.skillName)) skills.push(s.skillName);
    }
  }
  return [...byPath].map(([path, skills]) => ({ path, skills }));
}

/** AC-9: number of distinct agents per path. */
export function countAgentsByPath(rows: readonly { agentId: string; path: string }[]): Map<string, number> {
  const agents = new Map<string, Set<string>>();
  for (const r of rows) {
    let set = agents.get(r.path);
    if (!set) agents.set(r.path, (set = new Set()));
    set.add(r.agentId);
  }
  return new Map([...agents].map(([path, set]) => [path, set.size]));
}

/** Who owns a document set. */
export interface DocumentOwner {
  kind: 'agent' | 'skill';
  id: string;
}

export type DocumentReadFailure = 'missing' | 'too_large' | 'unreadable';
