import { AppError, ExternalServiceError } from '../../../platform/errors.js';
import {
  capConfidence,
  clampIntentText,
  mergeMissingContext,
  type PrIntent,
} from '../domain-model/intent.js';
import type {
  Clock,
  FeatureModelResolver,
  IntentClassifier,
  IntentLog,
  PrIntentStore,
} from '../domain-services/ports.js';
import type { CollectIntentSources } from './collect-intent-sources.js';
import type { IntentContext } from './context.js';
import { buildPromptLogRecord } from '../../../platform/prompt-log.js';
import { redactSecrets } from '../../../platform/redact.js';
import { intentVerboseExtras, sourcesLogData } from './intent-log-lines.js';
import { buildIntentPrompt } from './intent-prompt.js';

/** Facts about the classifier call, for the run trace. */
export interface ClassifierCallMeta {
  provider: string;
  model: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

/** Derive (or re-derive) a PR's intent with the cheap classifier and store it. */
export class DeriveIntent {
  constructor(
    private readonly collector: CollectIntentSources,
    private readonly resolver: FeatureModelResolver,
    private readonly classifier: IntentClassifier,
    private readonly store: PrIntentStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    ctx: IntentContext,
    prId: string,
    log: IntentLog,
    opts: { rawDiff?: string } = {},
  ): Promise<{ intent: PrIntent; call: ClassifierCallMeta }> {
    const collected = await this.collector.execute(ctx, prId, opts);
    const verbose = ctx.promptLogVerbose === true;
    log.info('intent: sources collected', sourcesLogData(collected, verbose));

    const { provider, model } = await this.resolver.resolve(ctx.workspaceId);
    const built = buildIntentPrompt(collected);
    const { messages } = built;
    const record = buildPromptLogRecord(
      built.sections,
      { correlationId: ctx.correlationId ?? 'none', prId, stage: 'intent_classifier' },
      { provider, model },
      verbose ? intentVerboseExtras(built) : null,
    );
    if (log.promptAssembled) log.promptAssembled(record);
    else log.info('prompt.assembled', record);

    log.tool(`LLM call · intent classifier — ${provider}/${model}`);
    const t0 = this.clock();
    let res;
    try {
      res = await this.classifier.classify({
        provider,
        model,
        messages,
        sessionId: `${collected.pull.repo.owner}/${collected.pull.repo.name}#${collected.pull.number}:intent`,
      });
    } catch (err) {
      const msg = redactSecrets((err as Error).message).slice(0, 300);
      log.error(`intent classifier failed: ${msg}`);
      if (err instanceof AppError) throw err;
      throw new ExternalServiceError(`Intent classifier failed: ${msg}`);
    }
    const durationMs = this.clock() - t0;
    const cost = res.costUsd == null ? 'unknown' : `$${res.costUsd.toFixed(6)}`;
    const clamped = clampIntentText(res.data);
    const hasDescription = collected.sources.some((s) => s.kind === 'description' && s.status === 'ok');
    const confidence = capConfidence(clamped.confidence, collected.sources, hasDescription);
    log.result(
      `intent classifier done (${durationMs}ms) — ${res.tokensIn}/${res.tokensOut} tokens, cost ${cost}, confidence ${confidence}`,
      {
        duration_ms: durationMs,
        tokens_in: res.tokensIn,
        tokens_out: res.tokensOut,
        cost_usd: res.costUsd,
        provider,
        model,
      },
    );

    const intent = await this.store.upsert(ctx.workspaceId, {
      prId,
      summary: clamped.summary,
      inScope: clamped.in_scope,
      outOfScope: clamped.out_of_scope,
      confidence,
      missingContext: mergeMissingContext(clamped.missing_context, collected.sources),
      sources: collected.sources,
      model: `${provider}/${model}`,
      headSha: collected.pull.headSha,
    });
    return {
      intent,
      call: { provider, model, durationMs, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd },
    };
  }
}
