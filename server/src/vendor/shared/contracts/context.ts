import { z } from 'zod';

/**
 * Project Context — markdown documents of a repository attached, in order and
 * per repository, to agents and skills. Sent in full under `## Project context`.
 */

/** Hard cap on the documents in one agent/skill document set. */
export const MAX_DOCUMENTS_PER_SET = 100;

export const ContextLabel = z.enum(['specs', 'docs', 'insights']);
export type ContextLabel = z.infer<typeof ContextLabel>;

export const DocumentStatus = z.enum(['ok', 'missing', 'too_large', 'unreadable']);
export type DocumentStatus = z.infer<typeof DocumentStatus>;

/** Why a document was left out of a run. */
export const DocumentSkipReason = z.enum(['missing', 'too_large', 'empty', 'unreadable']);
export type DocumentSkipReason = z.infer<typeof DocumentSkipReason>;

export const ContextDocument = z.object({
  path: z.string(),
  label: ContextLabel.nullable(),
  tokens: z.number().int().nullable(),
  status: DocumentStatus,
});
export type ContextDocument = z.infer<typeof ContextDocument>;

export const ContextDocumentList = z.object({
  documents: z.array(ContextDocument.extend({ used_by_agents: z.number().int() })),
  total_tokens: z.number().int(),
});
export type ContextDocumentList = z.infer<typeof ContextDocumentList>;

export const ContextDocumentText = z.object({
  path: z.string(),
  text: z.string(),
});
export type ContextDocumentText = z.infer<typeof ContextDocumentText>;

/** A document an agent gets through one or more of its skills. */
export const InheritedDocument = ContextDocument.extend({
  skills: z.array(z.string()),
});
export type InheritedDocument = z.infer<typeof InheritedDocument>;

export const DocumentSet = z.object({
  items: z.array(ContextDocument),
  /** Present for agents only. */
  inherited: z.array(InheritedDocument).optional(),
  total_tokens: z.number().int(),
});
export type DocumentSet = z.infer<typeof DocumentSet>;

export const SetDocumentSet = z.object({
  repo_id: z.string().uuid(),
  paths: z.array(z.string()).max(MAX_DOCUMENTS_PER_SET),
});
export type SetDocumentSet = z.infer<typeof SetDocumentSet>;
