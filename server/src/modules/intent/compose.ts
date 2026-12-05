import type { Container } from '../../platform/container.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { CollectIntentSources } from './application-services/collect-intent-sources.js';
import { DeriveIntent } from './application-services/derive-intent.js';
import { EnsureIntentForReview } from './application-services/ensure-intent.js';
import { GetIntent } from './application-services/get-intent.js';
import type { FeatureModelResolver, IntentLog } from './domain-services/ports.js';
import { GitHubIntentSourceFetcher } from './infrastructure/github-intent-source.js';
import { LlmIntentClassifier } from './infrastructure/llm-intent-classifier.js';
import { DrizzlePrIntentStore } from './infrastructure/pr-intent.drizzle-store.js';
import { DrizzlePullSnapshotReader } from './infrastructure/pull-snapshot.drizzle-reader.js';

/** Composition root of the intent module: the only file that sees Container. */
export function composeIntent(c: Container) {
  const store = new DrizzlePrIntentStore(c.db);
  const reader = new DrizzlePullSnapshotReader(c.db);
  const fetcher = new GitHubIntentSourceFetcher(() => c.github());
  const resolver: FeatureModelResolver = {
    async resolve(workspaceId) {
      const choice = await resolveFeatureModel(c, workspaceId, 'review_intent');
      return { provider: choice.provider, model: choice.model };
    },
  };
  const classifier = new LlmIntentClassifier((p) => c.llm(p));
  const collector = new CollectIntentSources(reader, fetcher);
  const deriveIntent = new DeriveIntent(collector, resolver, classifier, store, () => Date.now());
  return {
    getIntent: new GetIntent(reader, store),
    deriveIntent,
    ensureIntentForReview: new EnsureIntentForReview(store, reader, deriveIntent),
  };
}

/** Request-scoped log for the API path; `tool` maps to info so the call shows at the default level. */
export function intentLogFromPino(base: PinoLike): IntentLog {
  return {
    info: (msg, data) => base.info(data !== undefined ? { data } : {}, msg),
    tool: (msg, data) => base.info(data !== undefined ? { data } : {}, msg),
    result: (msg, data) => base.info(data !== undefined ? { data } : {}, msg),
    error: (msg, data) => base.error(data !== undefined ? { data } : {}, msg),
    promptAssembled: (record) => base.info(record, 'prompt.assembled'),
  };
}
