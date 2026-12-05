import { NotFoundError } from '../../../platform/errors.js';
import { isStale, type PrIntent } from '../domain-model/intent.js';
import type { IntentLog, PrIntentStore, PullSnapshotReader } from '../domain-services/ports.js';
import type { IntentContext } from './context.js';
import type { ClassifierCallMeta, DeriveIntent } from './derive-intent.js';

/**
 * Used by a review run: reuse the stored intent as is (no silent re-derive of a
 * stale one) or derive it when none exists. `call` is set only when this run
 * made the classifier call.
 */
export class EnsureIntentForReview {
  constructor(
    private readonly store: PrIntentStore,
    private readonly reader: PullSnapshotReader,
    private readonly derive: DeriveIntent,
  ) {}

  async execute(
    ctx: IntentContext,
    prId: string,
    log: IntentLog,
    rawDiff: string,
  ): Promise<{ intent: PrIntent; stale: boolean; call: ClassifierCallMeta | null }> {
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const stored = await this.store.get(ctx.workspaceId, prId);
    if (stored) {
      const stale = isStale(stored, pull.headSha);
      const at = (stored.headSha ?? 'unknown').slice(0, 7);
      log.info(
        `intent: using stored intent (derived at ${at})` +
          (stale ? ` — PR head moved to ${pull.headSha.slice(0, 7)}, stale; re-derive on the PR page` : ''),
      );
      return { intent: stored, stale, call: null };
    }
    const { intent, call } = await this.derive.execute(ctx, prId, log, { rawDiff });
    return { intent, stale: false, call };
  }
}
