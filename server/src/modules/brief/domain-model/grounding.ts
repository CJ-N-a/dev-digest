import type { BriefModelOutput } from '@devdigest/shared';
import { BRIEF_LIMITS, type BriefRisk, type ReviewFocus } from './brief.js';
import type { KnownSets } from './known.js';
import { nearestKnownLine } from './ranges.js';

export interface GroundingCounts {
  droppedRisks: number;
  droppedFocus: number;
  moved: number;
}

export interface GroundedBrief {
  summary: string;
  risks: BriefRisk[];
  reviewFocus: ReviewFocus[];
  counts: GroundingCounts;
}

/**
 * Pure: keep only what the PR backs up (AC-67, AC-70 to AC-77).
 * Everything is processed in the order the model returned it.
 */
export function groundBrief(output: BriefModelOutput, known: KnownSets): GroundedBrief {
  const L = BRIEF_LIMITS;
  const counts: GroundingCounts = { droppedRisks: 0, droppedFocus: 0, moved: 0 };

  const risks: BriefRisk[] = [];
  for (const r of output.risks) {
    const title = r.title.trim();
    const fileRefs = [...new Set(r.file_refs.filter((f) => known.files.has(f)))];
    if (title.length === 0 || fileRefs.length === 0 || risks.length >= L.maxRisks) {
      counts.droppedRisks++;
      continue;
    }
    risks.push({
      kind: r.kind,
      title: title.slice(0, L.riskTitleChars),
      explanation: r.explanation.trim().slice(0, L.explanationChars),
      severity: r.severity,
      fileRefs,
    });
  }

  const reviewFocus: ReviewFocus[] = [];
  const seen = new Set<string>();
  for (const item of output.review_focus) {
    const reason = item.reason.trim();
    const ranges = known.lines.get(item.file);
    if (reason.length === 0 || !known.files.has(item.file) || !ranges || ranges.length === 0) {
      counts.droppedFocus++;
      continue;
    }
    const inRange = ranges.some((r) => item.line >= r.start && item.line <= r.end);
    const line = inRange ? item.line : nearestKnownLine(ranges, item.line);
    const key = `${item.file}:${line}`;
    if (line === undefined || seen.has(key) || reviewFocus.length >= L.maxFocus) {
      counts.droppedFocus++;
      continue;
    }
    seen.add(key);
    if (!inRange) counts.moved++;
    reviewFocus.push({ file: item.file, line, reason: reason.slice(0, L.reasonChars) });
  }

  return { summary: output.summary.trim().slice(0, L.summaryChars), risks, reviewFocus, counts };
}
