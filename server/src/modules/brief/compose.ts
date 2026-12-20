import type { Container } from '../../platform/container.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { composeBlast } from '../blast/compose.js';
import { DrizzlePrIntentStore } from '../intent/infrastructure/pr-intent.drizzle-store.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { CollectBriefInputs } from './application-services/collect-brief-inputs.js';
import { GenerateBrief } from './application-services/generate-brief.js';
import { GetBrief } from './application-services/get-brief.js';
import type { BriefBlastSource, BriefLog, BriefModelResolver } from './domain-services/ports.js';
import { DrizzleBriefPullReader } from './infrastructure/brief-pull.drizzle-reader.js';
import { LlmBriefModel } from './infrastructure/llm-brief-model.js';
import { DrizzlePrBriefStore } from './infrastructure/pr-brief.drizzle-store.js';

/** Composition root of the brief module: the only file that sees Container. */
export function composeBrief(c: Container) {
  const reader = new DrizzleBriefPullReader(c.db);
  const store = new DrizzlePrBriefStore(c.db);
  const blast = composeBlast(c);
  const blastSource: BriefBlastSource = {
    async read(workspaceId, prId) {
      const report = await blast.getBlastRadius.execute({ workspaceId }, prId, { info: () => {} });
      return report.view;
    },
  };
  const resolver: BriefModelResolver = {
    async resolve(workspaceId) {
      const choice = await resolveFeatureModel(c, workspaceId, 'risk_brief');
      return { provider: choice.provider, model: choice.model };
    },
  };
  const collector = new CollectBriefInputs(reader, new DrizzlePrIntentStore(c.db), blastSource);
  return {
    getBrief: new GetBrief(reader, store),
    generateBrief: new GenerateBrief(
      reader,
      collector,
      resolver,
      new LlmBriefModel((p) => c.llm(p)),
      store,
      () => Date.now(),
    ),
  };
}

/** Request-scoped log for the API path. */
export function briefLogFromPino(base: PinoLike): BriefLog {
  return {
    info: (msg, data) => base.info(data !== undefined ? { data } : {}, msg),
    error: (msg, data) => base.error(data !== undefined ? { data } : {}, msg),
  };
}
