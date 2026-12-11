import type { ConventionListRes, FindingRes, ReviewRes } from '../api/schemas.js';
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
