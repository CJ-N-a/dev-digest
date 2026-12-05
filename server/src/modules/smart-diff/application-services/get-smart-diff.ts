import { NotFoundError } from '../../../platform/errors.js';
import { buildSmartDiff, selectCurrentFindings, type SmartDiffView } from '../domain-model/smart-diff.js';
import type { SmartDiffReader } from '../domain-services/ports.js';
import type { SmartDiffContext } from './context.js';

/** Groups the PR's stored files by role. No LLM call. */
export class GetSmartDiff {
  constructor(private readonly reader: SmartDiffReader) {}

  async execute(ctx: SmartDiffContext, prId: string): Promise<SmartDiffView> {
    const files = await this.reader.listPrFiles(ctx.workspaceId, prId);
    if (!files) throw new NotFoundError('Pull request not found');
    const reviews = await this.reader.listReviewFindings(ctx.workspaceId, prId);
    return buildSmartDiff(files, selectCurrentFindings(reviews));
  }
}
