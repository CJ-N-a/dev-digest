import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AgentPerformanceReport, AgentStatsReport, MAX_PERIOD_DAYS } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { composeAgentPerformance } from './compose.js';
import { DAY_MS, lastDays, type Period } from './domain-model/period.js';
import { toPerformanceDto, toStatsDto } from './dto.js';

/** Whole days in the user's time zone can be an hour longer when the clocks change. */
const MAX_PERIOD_MS = MAX_PERIOD_DAYS * DAY_MS + 60 * 60 * 1000;

const time = z.string().datetime({ offset: true });

/** `?period=1d|30d` (default 30d), or `?from=…&to=…`. */
const PeriodQuery = z
  .object({ period: z.enum(['1d', '30d']).optional(), from: time.optional(), to: time.optional() })
  .refine((q) => !q.from === !q.to && !(q.period && q.from), {
    message: 'Provide either period, or both from and to',
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) < Date.parse(q.to), {
    message: 'from must be before to',
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.to) - Date.parse(q.from) <= MAX_PERIOD_MS, {
    message: `The period must not be longer than ${MAX_PERIOD_DAYS} days`,
  });

function toPeriod(q: z.infer<typeof PeriodQuery>): Period {
  if (q.from && q.to) return { from: new Date(q.from), to: new Date(q.to) };
  return lastDays(q.period === '1d' ? 1 : 30, new Date());
}

/**
 * SPEC-03 — read-only reports over stored runs and findings. No model calls.
 *   GET /agents/performance  → all agents of the workspace
 *   GET /agents/:id/stats    → one agent, same rules
 */
export default async function agentPerformanceRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const uc = composeAgentPerformance(app.container);

  app.get(
    '/agents/performance',
    { schema: { querystring: PeriodQuery, response: { 200: AgentPerformanceReport } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const period = toPeriod(req.query);
      return toPerformanceDto(period, await uc.getPerformance.execute(workspaceId, period));
    },
  );

  app.get(
    '/agents/:id/stats',
    { schema: { params: IdParams, querystring: PeriodQuery, response: { 200: AgentStatsReport } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const period = toPeriod(req.query);
      const stats = await uc.getAgentStats.execute(workspaceId, req.params.id, period);
      if (!stats) throw new NotFoundError('Agent not found');
      return toStatsDto(period, stats.agent, stats.metrics);
    },
  );
}
