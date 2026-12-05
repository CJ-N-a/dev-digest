import { IntentClassification, type LLMProvider, type Provider } from '@devdigest/shared';
import type { IntentClassifier } from '../domain-services/ports.js';

/** One structured call on the feature model; the result is re-parsed with Zod by the provider. */
export class LlmIntentClassifier implements IntentClassifier {
  constructor(private readonly getLlm: (p: Provider) => Promise<LLMProvider>) {}

  async classify(req: Parameters<IntentClassifier['classify']>[0]) {
    const llm = await this.getLlm(req.provider);
    const res = await llm.completeStructured<IntentClassification>({
      model: req.model,
      schema: IntentClassification,
      schemaName: 'IntentClassification',
      messages: req.messages,
      temperature: 0,
      maxTokens: 800,
      maxRetries: 1,
      requireParameters: true,
      sessionId: req.sessionId,
    });
    return { data: res.data, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd };
  }
}
