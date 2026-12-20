import { AppError, ExternalServiceError, NotFoundError } from '../../../platform/errors.js';
import { redactSecrets } from '../../../platform/redact.js';
import { toBriefBlast, toBriefIntent, type PrBriefEntity } from '../domain-model/brief.js';
import { mergeCuts } from '../domain-model/budget.js';
import { groundBrief } from '../domain-model/grounding.js';
import type {
  BriefLog,
  BriefModel,
  BriefModelResolver,
  BriefPullReader,
  Clock,
  PrBriefStore,
} from '../domain-services/ports.js';
import { buildBriefPrompt } from './brief-prompt.js';
import type { CollectBriefInputs } from './collect-brief-inputs.js';
import type { BriefContext } from './context.js';

/**
 * Generate (or regenerate) a PR's brief with one structured call and save it.
 * Any failure before the save leaves the stored brief untouched.
 */
export class GenerateBrief {
  constructor(
    private readonly reader: BriefPullReader,
    private readonly collector: CollectBriefInputs,
    private readonly resolver: BriefModelResolver,
    private readonly model: BriefModel,
    private readonly store: PrBriefStore,
    private readonly clock: Clock,
  ) {}

  async execute(ctx: BriefContext, prId: string, log: BriefLog): Promise<{ entity: PrBriefEntity }> {
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // No key → ConfigError before any input is collected or any write happens.
    const { provider, model } = await this.resolver.resolve(ctx.workspaceId);
    await this.model.ensureReady(provider);

    const collected = await this.collector.execute(ctx, prId);
    const { messages, cuts, overBudget } = buildBriefPrompt(collected);
    if (overBudget) log.info('brief input over budget with protected parts only');

    const t0 = this.clock();
    let res;
    try {
      res = await this.model.generate({
        provider,
        model,
        messages,
        sessionId: `${collected.pull.repo.owner}/${collected.pull.repo.name}#${collected.pull.number}:brief`,
      });
    } catch (err) {
      const msg = redactSecrets((err as Error).message).slice(0, 300);
      log.error(`brief model call failed: ${msg}`);
      if (err instanceof AppError) throw err;
      throw new ExternalServiceError(`Brief generation failed: ${msg}`);
    }
    log.info('brief model call done', {
      duration_ms: this.clock() - t0,
      tokens_in: res.tokensIn,
      tokens_out: res.tokensOut,
      cost_usd: res.costUsd,
      provider,
      model,
    });

    const grounded = groundBrief(res.data, collected.known);
    const entity: PrBriefEntity = {
      prId,
      summary: grounded.summary,
      risks: grounded.risks,
      reviewFocus: grounded.reviewFocus,
      intent: collected.intent ? toBriefIntent(collected.intent) : null,
      blast: collected.blast ? toBriefBlast(collected.blast) : null,
      headSha: collected.pull.headSha,
      model: `${provider}/${model}`,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      costUsd: res.costUsd,
      createdAt: new Date(this.clock()),
      inputs: mergeCuts(collected.inputs, cuts, overBudget),
    };
    await this.store.replace(ctx.workspaceId, entity);
    return { entity };
  }
}
