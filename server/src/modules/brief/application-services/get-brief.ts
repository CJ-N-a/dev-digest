import { NotFoundError } from '../../../platform/errors.js';
import { isBriefStale, type PrBriefEntity } from '../domain-model/brief.js';
import type { BriefPullReader, PrBriefStore } from '../domain-services/ports.js';
import type { BriefContext } from './context.js';

/** The saved brief of a PR (or null) plus whether the PR head moved since. */
export class GetBrief {
  constructor(
    private readonly reader: BriefPullReader,
    private readonly store: PrBriefStore,
  ) {}

  async execute(ctx: BriefContext, prId: string): Promise<{ entity: PrBriefEntity; stale: boolean } | null> {
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const entity = await this.store.get(ctx.workspaceId, prId);
    return entity ? { entity, stale: isBriefStale(entity, pull.headSha) } : null;
  }
}
