import type { BlastRadiusResponse } from '@devdigest/shared';
import type { BlastRadiusReport } from './application-services/get-blast-radius.js';

/** Domain report → wire shape (snake_case). */
export function toBlastRadiusDto(r: BlastRadiusReport): BlastRadiusResponse {
  const v = r.view;
  return {
    changed_symbols: v.changedSymbols,
    downstream: v.downstream.map((d) => ({
      symbol: d.symbol,
      callers: d.callers,
      endpoints_affected: d.endpointsAffected,
      crons_affected: d.cronsAffected,
    })),
    summary: v.summary,
    degraded: v.degraded,
    reason: v.reason,
    repo_full_name: r.repoFullName,
    head_sha: r.headSha,
    caller_facts: v.callerFacts,
  };
}
