import { NotFoundError } from '../../../platform/errors.js';
import { isStale, type PrIntent } from '../domain-model/intent.js';
import type { PrIntentStore, PullSnapshotReader } from '../domain-services/ports.js';
import type { IntentContext } from './context.js';

/** The stored intent of a PR (or null) plus whether the PR head moved since. */
export class GetIntent {
  constructor(
    private readonly reader: PullSnapshotReader,
    private readonly store: PrIntentStore,
  ) {}

  async execute(ctx: IntentContext, prId: string): Promise<{ intent: PrIntent; stale: boolean } | null> {
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const intent = await this.store.get(ctx.workspaceId, prId);
    return intent ? { intent, stale: isStale(intent, pull.headSha) } : null;
  }
}
