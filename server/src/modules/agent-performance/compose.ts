import { MIN_ACCEPT_DECISIONS } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { runCostUsd } from '../../platform/run-cost.js';
import { GetAgentStats, GetPerformance, LoadRuns } from './application-services/performance.js';
import type { RunPricing } from './domain-services/ports.js';
import { DrizzlePerformanceReader } from './infrastructure/performance.drizzle-reader.js';

/** Composition root of the module: the only file that sees Container. */
export function composeAgentPerformance(c: Container) {
  const reader = new DrizzlePerformanceReader(c.db);
  const pricing: RunPricing = {
    ready: () => c.priceBook.ensureLoaded(),
    cost: (run) => runCostUsd(c.priceBook, run.model, run.tokensIn, run.tokensOut),
  };
  const load = new LoadRuns(reader, pricing);
  return {
    getPerformance: new GetPerformance(reader, load, MIN_ACCEPT_DECISIONS),
    getAgentStats: new GetAgentStats(reader, load),
  };
}
