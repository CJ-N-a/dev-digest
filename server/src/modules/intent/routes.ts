import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrIntentRecord } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { composeIntent, intentLogFromPino } from './compose.js';
import { toPrIntentDto } from './dto.js';

/**
 * M4 — intent module.
 *   GET  /pulls/:id/intent → PrIntentRecord | null (stale = PR head moved since)
 *   POST /pulls/:id/intent → derive / re-derive with the review_intent model
 */
export default async function intentRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const uc = composeIntent(app.container);

  r.get(
    '/pulls/:id/intent',
    { schema: { params: IdParams, response: { 200: PrIntentRecord.nullable() } } },
    async (req) => {
      const ctx = await getContext(app.container, req);
      const res = await uc.getIntent.execute(ctx, req.params.id);
      return res ? toPrIntentDto(res.intent, res.stale) : null;
    },
  );

  r.post(
    '/pulls/:id/intent',
    {
      schema: { params: IdParams, response: { 200: PrIntentRecord } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const ctx = {
        ...(await getContext(app.container, req)),
        correlationId: req.id,
        promptLogVerbose: app.container.config.promptLogVerbose,
      };
      const { intent } = await uc.deriveIntent.execute(ctx, req.params.id, intentLogFromPino(req.log));
      return toPrIntentDto(intent, false);
    },
  );
}
