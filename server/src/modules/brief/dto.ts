import type { PrBriefRecord } from '@devdigest/shared';
import type { PrBriefEntity } from './domain-model/brief.js';

/** Domain brief → API record (snake_case, ISO dates). */
export function toPrBriefDto(brief: PrBriefEntity, stale: boolean): PrBriefRecord {
  return {
    pr_id: brief.prId,
    summary: brief.summary,
    risks: {
      risks: brief.risks.map((r) => ({
        kind: r.kind,
        title: r.title,
        explanation: r.explanation,
        severity: r.severity,
        file_refs: r.fileRefs,
      })),
    },
    review_focus: brief.reviewFocus,
    intent: brief.intent,
    blast: brief.blast,
    head_sha: brief.headSha,
    stale,
    model: brief.model,
    tokens_in: brief.tokensIn,
    tokens_out: brief.tokensOut,
    cost_usd: brief.costUsd,
    created_at: brief.createdAt.toISOString(),
    inputs: brief.inputs,
  };
}
