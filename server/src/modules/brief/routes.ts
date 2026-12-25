import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefRecord } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { briefLogFromPino, composeBrief } from './compose.js';
import { toPrBriefDto } from './dto.js';

/**
 * PR Brief module.
 *   GET  /pulls/:id/brief → PrBriefRecord | null (stale = PR head moved since)
 *   POST /pulls/:id/brief → generate / regenerate with the risk_brief model
 */
export default async function briefRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const uc = composeBrief(app.container);

  r.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: PrBriefRecord.nullable() } } },
    async (req) => {
      const ctx = await getContext(app.container, req);
      const res = await uc.getBrief.execute(ctx, req.params.id);
      return res ? toPrBriefDto(res.entity, res.stale) : null;
    },
  );

  r.post(
    '/pulls/:id/brief',
    {
      schema: { params: IdParams, response: { 200: PrBriefRecord } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const ctx = { ...(await getContext(app.container, req)), correlationId: req.id };
      const { entity } = await uc.generateBrief.execute(ctx, req.params.id, briefLogFromPino(req.log));
      return toPrBriefDto(entity, false);
    },
  );
}
