import { BriefModelOutput, type LLMProvider, type Provider } from '@devdigest/shared';
import { BRIEF_LIMITS } from '../domain-model/brief.js';
import type { BriefModel } from '../domain-services/ports.js';

/** One structured call on the Risk Brief model; the result is re-parsed with Zod by the provider. */
export class LlmBriefModel implements BriefModel {
  constructor(private readonly getLlm: (p: Provider) => Promise<LLMProvider>) {}

  async ensureReady(provider: Provider): Promise<void> {
    await this.getLlm(provider);
  }

  async generate(req: Parameters<BriefModel['generate']>[0]) {
    const llm = await this.getLlm(req.provider);
    const res = await llm.completeStructured<BriefModelOutput>({
      model: req.model,
      schema: BriefModelOutput,
      schemaName: 'BriefModelOutput',
      messages: req.messages,
      temperature: 0,
      maxTokens: BRIEF_LIMITS.outputTokens,
      maxRetries: 1,
      requireParameters: true,
      sessionId: req.sessionId,
    });
    return { data: res.data, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd };
  }
}
