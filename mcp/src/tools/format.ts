import type { BlastRes, ConventionListRes, FindingRes, ReviewRes } from '../api/schemas.js';
import {
  MAX_CONVENTIONS,
  MAX_OUTPUT_CHARS,
  MESSAGE_MAX_CHARS,
  SEVERITIES,
  SUGGESTION_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TITLE_MAX_CHARS,
  type Severity,
} from '../constants.js';
import type { CompactFinding, ConventionsResult, ReviewResult } from './output-schemas.js';

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

export function toCompactFinding(f: FindingRes): CompactFinding {
  return {
    severity: f.severity,
    title: truncate(f.title, TITLE_MAX_CHARS),
    file: f.file,
    line: f.start_line,
    message: truncate(f.rationale, MESSAGE_MAX_CHARS),
    ...(f.suggestion ? { suggestion: truncate(f.suggestion, SUGGESTION_MAX_CHARS) } : {}),
  };
}

export interface SelectOpts {
  severityMin?: Severity | undefined;
  limit: number;
}

export function selectFindings(
  findings: FindingRes[],
  opts: SelectOpts,
): { findings: CompactFinding[]; total: number; truncated: boolean } {
  const maxRank = opts.severityMin ? SEVERITIES.indexOf(opts.severityMin) : SEVERITIES.length - 1;
  const sorted = findings
    .filter((f) => f.dismissed_at === null)
    .filter((f) => SEVERITIES.indexOf(f.severity) <= maxRank)
    .sort(
      (a, b) =>
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
        a.file.localeCompare(b.file) ||
        a.start_line - b.start_line,
    );
  const total = sorted.length;
  const out: CompactFinding[] = [];
  let used = 0;
  for (const f of sorted.slice(0, opts.limit)) {
    const item = toCompactFinding(f);
    const size = JSON.stringify(item).length;
    if (out.length > 0 && used + size > MAX_OUTPUT_CHARS) break;
    used += size;
    out.push(item);
  }
  return { findings: out, total, truncated: out.length < total };
}

export function toReviewResult(review: ReviewRes, opts: SelectOpts): ReviewResult {
  const sel = selectFindings(review.findings, opts);
  return {
    run_id: review.run_id,
    status: 'done',
    verdict: review.verdict,
    ...(review.summary ? { summary: truncate(review.summary, SUMMARY_MAX_CHARS) } : {}),
    score: review.score,
    total_findings: sel.total,
    findings: sel.findings,
    ...(sel.truncated
      ? {
          truncated: true,
          hint: `Showing ${sel.findings.length} of ${sel.total} findings — call get_findings with run_id=${review.run_id ?? '<run_id>'} and severity_min or a smaller limit to focus.`,
        }
      : {}),
  };
}

export function runningResult(runId: string): ReviewResult {
  return {
    run_id: runId,
    status: 'running',
    verdict: null,
    total_findings: 0,
    findings: [],
    hint: `Still running — call get_findings with run_id=${runId} in a minute.`,
  };
}

export function toCompactConventions(list: ConventionListRes, repoFullName: string): ConventionsResult {
  const accepted = list.items.filter((c) => c.status === 'accepted');
  const out: ConventionsResult['conventions'] = [];
  let used = 0;
  for (const c of accepted.slice(0, MAX_CONVENTIONS)) {
    const lines =
      c.evidence_line_start != null
        ? `:${c.evidence_line_start}${c.evidence_line_end != null ? `-${c.evidence_line_end}` : ''}`
        : '';
    const item = {
      rule: c.rule,
      category: c.category,
      ...(c.evidence_path ? { evidence: `${c.evidence_path}${lines}` } : {}),
    };
    const size = JSON.stringify(item).length;
    if (out.length > 0 && used + size > MAX_OUTPUT_CHARS) break;
    used += size;
    out.push(item);
  }
  return {
    repo: repoFullName,
    total: accepted.length,
    conventions: out,
    ...(out.length < accepted.length ? { truncated: true } : {}),
  };
}

/** Compact text for get_blast_radius: summary, degraded marker, one block per changed symbol. */
export function formatBlast(b: BlastRes, repoFullName: string, prNumber: number): string {
  const head: string[] = [`${repoFullName}#${prNumber} blast radius: ${b.summary}`];
  if (b.degraded) {
    head.push(
      `DEGRADED (${b.reason ?? 'unknown'}): index incomplete, callers are best-effort — re-sync the index from the PR Overview tab in DevDigest.`,
    );
  }
  const blocks = b.downstream.map((d) => {
    const lines = [`${d.symbol} (${d.callers.length} callers)`];
    for (const c of d.callers) lines.push(`  ${c.file}:${c.line} ${c.name}`);
    if (d.endpoints_affected.length > 0) lines.push(`  endpoints: ${d.endpoints_affected.join(', ')}`);
    if (d.crons_affected.length > 0) lines.push(`  crons: ${d.crons_affected.join(', ')}`);
    return lines.join('\n');
  });
  const withCallers = new Set(b.downstream.map((d) => d.symbol));
  const quiet = [...new Set(b.changed_symbols.map((s) => s.name))].filter((n) => !withCallers.has(n));
  const tail: string[] = [];
  if (quiet.length > 0) tail.push(`No downstream callers: ${quiet.join(', ')}`);
  if (b.downstream.length === 0 && b.changed_symbols.length === 0) {
    tail.push('No indexed symbols in the changed files.');
  }

  // Reserve room for the tail and the truncation marker so the result stays within budget.
  const tailText = truncate(tail.join('\n'), 1_000);
  const budget = MAX_OUTPUT_CHARS - (tailText ? tailText.length + 1 : 0) - 120;
  let text = head.join('\n');
  let skipped = 0;
  blocks.forEach((block, i) => {
    if (skipped > 0 || (i > 0 && text.length + block.length + 1 > budget)) {
      skipped++;
      return;
    }
    const room = budget - text.length - 1;
    text += `\n${i === 0 ? truncate(block, Math.max(room, 0)) : block}`;
  });
  if (tailText) text += `\n${tailText}`;
  if (skipped > 0) {
    text += `\n… ${skipped} more symbols truncated — open the PR Overview tab in DevDigest.`;
  }
  return text;
}
