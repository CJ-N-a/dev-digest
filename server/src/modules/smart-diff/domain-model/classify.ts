// pure; reused by L08 as a prompt pre-filter — no HTTP/DB imports
import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES, DEFAULT_ROLE } from './constants.js';

/** `\` → `/`, leading `./` stripped (repeatable). */
export function normalizeRepoPath(path: string): string {
  let p = path.replace(/\\/g, '/');
  while (p.startsWith('./')) p = p.slice(2);
  return p;
}

/** Role of a changed file by path patterns only (no content, no model). */
export function classifyFile(path: string): SmartDiffRole {
  const p = normalizeRepoPath(path);
  for (const rule of CLASSIFY_RULES) {
    if (rule.patterns.some((re) => re.test(p))) return rule.role;
  }
  return DEFAULT_ROLE;
}
