import { NotFoundError } from '../../../platform/errors.js';
import { toBlastRadius, type BlastRadiusView } from '../domain-model/blast-radius.js';
import type { BlastIndex, BlastLog, BlastPullReader } from '../domain-services/ports.js';
import type { BlastContext } from './context.js';

export interface BlastRadiusReport {
  view: BlastRadiusView;
  repoFullName: string;
  headSha: string;
}

/** Read the prebuilt repo-intel index for a PR's changed files. No LLM, no re-parse. */
export class GetBlastRadius {
  constructor(
    private readonly pulls: BlastPullReader,
    private readonly index: BlastIndex,
    private readonly maxCallersPerSymbol: number,
  ) {}

  async execute(ctx: BlastContext, prId: string, log: BlastLog): Promise<BlastRadiusReport> {
    const pull = await this.pulls.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const result = await this.index.getBlastRadius(pull.repoId, pull.changedFiles);
    const view = toBlastRadius(result, this.maxCallersPerSymbol);
    log.info('blast: read index', {
      prId,
      repoId: pull.repoId,
      changedFiles: pull.changedFiles.length,
      degraded: view.degraded,
      reason: view.reason,
      symbols: view.counts.symbols,
      callers: view.counts.callers,
      endpoints: view.counts.endpoints,
      crons: view.counts.crons,
    });
    return { view, repoFullName: pull.repoFullName, headSha: pull.headSha };
  }
}
