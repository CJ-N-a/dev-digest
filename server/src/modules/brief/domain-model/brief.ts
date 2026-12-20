import type { BlastRadius, BriefInput, Intent, RiskSeverity } from '@devdigest/shared';
import type { BlastRadiusView } from '../../blast/domain-model/blast-radius.js';
import type { PrIntent } from '../../intent/domain-model/intent.js';

/**
 * PR Brief domain model (pure: no Zod schemas, no Drizzle, no I/O).
 * A brief says what a PR does and why, which areas are risky and where to read first.
 */

export interface BriefRisk {
  kind: string;
  title: string;
  explanation: string;
  severity: RiskSeverity;
  /** Known file paths, at least one. */
  fileRefs: string[];
}

/** One place in the diff to read first. `line` is a new-side line. */
export interface ReviewFocus {
  file: string;
  line: number;
  reason: string;
}

/** The saved brief (record minus `stale`, which is computed on read). */
export interface PrBriefEntity {
  prId: string;
  summary: string;
  risks: BriefRisk[];
  reviewFocus: ReviewFocus[];
  intent: Intent | null;
  blast: BlastRadius | null;
  /** Head commit the brief was generated for. */
  headSha: string;
  /** `provider/model` of the call. */
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  createdAt: Date;
  inputs: BriefInput[];
}

/** Numbers of AC-55, AC-56, AC-58, AC-67 and AC-86. */
export const BRIEF_LIMITS = {
  /** Input caps applied before the budget (AC-58). */
  titleChars: 300,
  descriptionChars: 4000,
  maxIssues: 3,
  issueChars: 4000,
  maxRangesPerFile: 20,
  maxFiles: 200,
  /** Request budget, system + user message at chars / 4 (AC-55). */
  inputTokens: 8000,
  /** Output caps (AC-67, AC-86). */
  summaryChars: 600,
  maxRisks: 8,
  maxFocus: 10,
  reasonChars: 200,
  riskTitleChars: 200,
  explanationChars: 300,
  outputTokens: 1500,
} as const;

/** A brief is out of date once the PR head moved past the commit it was generated for. */
export function isBriefStale(brief: Pick<PrBriefEntity, 'headSha'>, currentHeadSha: string): boolean {
  return brief.headSha !== currentHeadSha;
}

/** The intent as the brief stores it (summary and scope only). */
export function toBriefIntent(intent: PrIntent): Intent {
  return { summary: intent.summary, in_scope: intent.inScope, out_of_scope: intent.outOfScope };
}

/** The blast radius as the brief stores it. */
export function toBriefBlast(view: BlastRadiusView): BlastRadius {
  return {
    changed_symbols: view.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    downstream: view.downstream.map((d) => ({
      symbol: d.symbol,
      callers: d.callers.map((c) => ({ name: c.name, file: c.file, line: c.line })),
      endpoints_affected: d.endpointsAffected,
      crons_affected: d.cronsAffected,
    })),
    summary: view.summary,
  };
}
