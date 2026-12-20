import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadiusResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { blastLogFromPino, composeBlast } from './compose.js';
import { toBlastRadiusDto } from './dto.js';

/**
 * M7 — blast module. GET /pulls/:id/blast → BlastRadiusResponse.
 * Pure read of the repo-intel index (no LLM, no re-parse). Reads stored
 * pr_files — `GET /pulls/:id` syncs them.
 */
export default async function blastRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const uc = composeBlast(app.container);

  r.get(
    '/pulls/:id/blast',
    { schema: { params: IdParams, response: { 200: BlastRadiusResponse } } },
    async (req) => {
      const ctx = await getContext(app.container, req);
      const report = await uc.getBlastRadius.execute(ctx, req.params.id, blastLogFromPino(req.log));
      return toBlastRadiusDto(report);
    },
  );
}
