import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ConventionItem,
  ConventionList,
  ConventionPatch,
  ConventionSkillCreate,
  ConventionSkillDraft,
  ConventionSkillDraftRequest,
  Skill,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ConventionsService } from './service.js';

const ConventionParams = z.object({ id: z.string().uuid(), cid: z.string().uuid() });

/**
 * M3 — Conventions Extractor (specs/M3-conventions-extractor.md).
 *   GET   /repos/:id/conventions              → ConventionList (last_scan null = never run)
 *   POST  /repos/:id/conventions/extract      → sample → ONE LLM call → verify → ConventionList
 *   PATCH /repos/:id/conventions/:cid         → edit rule / accept / reject / undo
 *   POST  /repos/:id/conventions/skill-draft  → draft from accepted (writes nothing)
 *   POST  /repos/:id/conventions/skill        → create `convention` / `extracted` skill
 */
export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ConventionsService(app.container);

  app.get(
    '/repos/:id/conventions',
    { schema: { params: IdParams, response: { 200: ConventionList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.list(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/conventions/extract',
    { schema: { params: IdParams, response: { 200: ConventionList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.extract(workspaceId, req.params.id);
    },
  );

  app.patch(
    '/repos/:id/conventions/:cid',
    { schema: { params: ConventionParams, body: ConventionPatch, response: { 200: ConventionItem } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.patch(workspaceId, req.params.id, req.params.cid, req.body);
    },
  );

  app.post(
    '/repos/:id/conventions/skill-draft',
    {
      schema: {
        params: IdParams,
        body: ConventionSkillDraftRequest.optional(),
        response: { 200: ConventionSkillDraft },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.skillDraft(workspaceId, req.params.id, req.body?.convention_ids);
    },
  );

  app.post(
    '/repos/:id/conventions/skill',
    { schema: { params: IdParams, body: ConventionSkillCreate, response: { 201: Skill } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await service.createSkill(workspaceId, req.params.id, req.body);
      reply.status(201);
      return skill;
    },
  );
}
