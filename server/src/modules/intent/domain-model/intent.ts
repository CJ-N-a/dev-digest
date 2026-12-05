import type {
  IntentConfidence,
  IntentSourceKind,
  IntentSourceStatus,
} from '@devdigest/shared';

/**
 * M4 — Intent layer domain model (pure: no Zod schemas, no Drizzle, no I/O).
 * An intent says why a PR exists; it is derived once per PR and stored.
 */

/** One input the intent was (or could not be) derived from. */
export interface IntentSource {
  kind: IntentSourceKind;
  ref: string | null;
  status: IntentSourceStatus;
  chars: number;
  note: string | null;
}

export interface PrIntent {
  prId: string;
  summary: string;
  inScope: string[];
  outOfScope: string[];
  confidence: IntentConfidence;
  missingContext: string[];
  sources: IntentSource[];
  /** `provider/model` the intent was derived with. */
  model: string;
  /** Head SHA the intent was derived from (null if unknown). */
  headSha: string | null;
  createdAt: Date;
}

/** Changed file reduced to its path + hunk headers (never change bodies). */
export interface ChangedFileOutline {
  path: string;
  hunkHeaders: string[];
}

/** The classifier's answer as the domain sees it (shape of the LLM output). */
export interface RawClassification {
  summary: string;
  in_scope: string[];
  out_of_scope: string[];
  confidence: IntentConfidence;
  missing_context: string[];
}

export const INTENT_LIMITS = {
  titleChars: 300,
  descriptionChars: 4000,
  maxIssues: 3,
  issueChars: 4000,
  maxExternalTickets: 3,
  maxDocs: 3,
  docChars: 12000,
  maxFiles: 200,
  maxHeadersPerFile: 20,
  hunkContextChars: 120,
  maxScopeItems: 10,
  maxScopeItemChars: 200,
  maxSummaryChars: 600,
} as const;

/** Rough token estimate: ceil(chars / 3.5). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/** An intent is stale once the PR head moved past the SHA it was derived from. */
export function isStale(intent: Pick<PrIntent, 'headSha'>, currentHeadSha: string): boolean {
  return intent.headSha !== currentHeadSha;
}

const RANK: Record<IntentConfidence, number> = { low: 0, medium: 1, high: 2 };
const min = (a: IntentConfidence, b: IntentConfidence): IntentConfidence =>
  RANK[a] <= RANK[b] ? a : b;

/**
 * Lower (never raise) the model's confidence by how well-grounded the sources are:
 * blank description and no usable issue/spec → low; any declared issue/spec that
 * was unreachable → at most medium.
 */
export function capConfidence(
  model: IntentConfidence,
  sources: IntentSource[],
  hasDescription: boolean,
): IntentConfidence {
  const linked = sources.filter((s) => s.kind === 'issue' || s.kind === 'spec');
  let out = model;
  if (!hasDescription && !linked.some((s) => s.status === 'ok')) out = min(out, 'low');
  if (linked.some((s) => s.status === 'unavailable')) out = min(out, 'medium');
  return out;
}

/** Deduped union of the model's missing_context and every unavailable source. */
export function mergeMissingContext(modelList: string[], sources: IntentSource[]): string[] {
  const out: string[] = [];
  const add = (v: string) => {
    const t = v.trim();
    if (t && !out.includes(t)) out.push(t);
  };
  modelList.forEach(add);
  for (const s of sources) if (s.status === 'unavailable') add(s.ref ?? s.kind);
  return out;
}

/** Trim strings and cap list sizes / lengths to INTENT_LIMITS. */
export function clampIntentText(c: RawClassification): RawClassification {
  const list = (xs: string[]) =>
    xs
      .map((x) => x.trim().slice(0, INTENT_LIMITS.maxScopeItemChars))
      .filter((x) => x.length > 0)
      .slice(0, INTENT_LIMITS.maxScopeItems);
  return {
    summary: c.summary.trim().slice(0, INTENT_LIMITS.maxSummaryChars),
    in_scope: list(c.in_scope),
    out_of_scope: list(c.out_of_scope),
    confidence: c.confidence,
    missing_context: list(c.missing_context),
  };
}
