import type { PrIntentRecord } from '@devdigest/shared';
import type { PrIntent } from './domain-model/intent.js';

/** Domain intent → API record (snake_case, ISO dates). */
export function toPrIntentDto(intent: PrIntent, stale: boolean): PrIntentRecord {
  return {
    pr_id: intent.prId,
    summary: intent.summary,
    in_scope: intent.inScope,
    out_of_scope: intent.outOfScope,
    confidence: intent.confidence,
    missing_context: intent.missingContext,
    sources: intent.sources,
    model: intent.model,
    head_sha: intent.headSha,
    created_at: intent.createdAt.toISOString(),
    stale,
  };
}
