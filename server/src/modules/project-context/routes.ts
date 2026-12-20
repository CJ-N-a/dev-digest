import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ContextDocumentList, ContextDocumentText, DocumentSet, SetDocumentSet } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { composeProjectContext } from './compose.js';

const DocumentQuery = z.object({ path: z.string().min(1).max(1024) });
const OwnerQuery = z.object({ repo_id: z.string().uuid() });

/**
 * Project Context — markdown documents of a repository, and the ordered
 * document sets attached to agents and skills (per repository). No LLM calls.
 */
export default async function projectContextRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const uc = composeProjectContext(app.container);

  r.get(
    '/repos/:id/context',
    { schema: { params: IdParams, response: { 200: ContextDocumentList } } },
    async (req) => {
      const ctx = await getContext(app.container, req);
      return uc.listDocuments.execute(ctx, req.params.id);
    },
  );

  r.get(
    '/repos/:id/context/document',
    { schema: { params: IdParams, querystring: DocumentQuery, response: { 200: ContextDocumentText } } },
    async (req) => {
      const ctx = await getContext(app.container, req);
      return uc.getDocument.execute(ctx, req.params.id, req.query.path);
    },
  );

  for (const kind of ['agent', 'skill'] as const) {
    const base = kind === 'agent' ? '/agents/:id/context' : '/skills/:id/context';

    r.get(
      base,
      { schema: { params: IdParams, querystring: OwnerQuery, response: { 200: DocumentSet } } },
      async (req) => {
        const ctx = await getContext(app.container, req);
        return uc.getDocumentSet.execute(ctx, { kind, id: req.params.id }, req.query.repo_id);
      },
    );

    r.put(
      base,
      { schema: { params: IdParams, body: SetDocumentSet, response: { 200: DocumentSet } } },
      async (req) => {
        const ctx = await getContext(app.container, req);
        return uc.setDocumentSet.execute(ctx, { kind, id: req.params.id }, req.body.repo_id, req.body.paths);
      },
    );
  }
}
