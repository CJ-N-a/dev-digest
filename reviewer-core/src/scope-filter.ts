import type { Finding } from '@devdigest/shared';

/**
 * Scope post-filter (M4). Runs AFTER citation grounding.
 *
 * Findings not tagged `out_of_scope` are always kept. Among the out-of-scope
 * ones exactly one survives: the CRITICAL with the highest confidence (first on
 * ties). All other out-of-scope findings (non-CRITICAL, extra CRITICALs) are
 * dropped. Original order is preserved.
 */
export function applyScopeFilter(findings: Finding[]): { kept: Finding[]; dropped: Finding[] } {
  let best: Finding | undefined;
  for (const f of findings) {
    if (f.out_of_scope !== true || f.severity !== 'CRITICAL') continue;
    if (!best || f.confidence > best.confidence) best = f;
  }
  const kept: Finding[] = [];
  const dropped: Finding[] = [];
  for (const f of findings) {
    if (f.out_of_scope !== true || f === best) kept.push(f);
    else dropped.push(f);
  }
  return { kept, dropped };
}
