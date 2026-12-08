import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { SmartDiffResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { composeSmartDiff } from './compose.js';
import { toSmartDiffDto } from './dto.js';

/**
 * M5 — smart-diff module.
 *   GET /pulls/:id/smart-diff → SmartDiffResponse (files grouped by role)
 * No LLM call. Reads stored pr_files — the PR detail (`GET /pulls/:id`) syncs
 * them, so a freshly imported PR returns `groups: []` until it has been opened.
 */
export default async function smartDiffRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const uc = composeSmartDiff(app.container);

  r.get(
    '/pulls/:id/smart-diff',
    { schema: { params: IdParams, response: { 200: SmartDiffResponse } } },
    async (req) => toSmartDiffDto(await uc.getSmartDiff.execute(await getContext(app.container, req), req.params.id)),
  );
}
