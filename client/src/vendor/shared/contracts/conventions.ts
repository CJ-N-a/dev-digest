/**
 * Conventions Extractor (M3) — see specs/M3-conventions-extractor.md.
 * Reuses ConventionCandidate from ./knowledge (not reshaped) and SkillInput
 * from ./skills.
 */
import { z } from 'zod';
import { ConventionCandidate } from './knowledge.js';
import { SkillInput } from './skills.js';

export const CONVENTION_LIMITS = {
  rule: 500,
  category: 40,
  snippet: 2_000,
  maxCandidates: 20,
} as const;

export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const ConventionItem = ConventionCandidate.extend({
  status: ConventionStatus,
  category: z.string().nullable(),
  evidence_line_start: z.number().int().nullable(),
  evidence_line_end: z.number().int().nullable(),
  /** Link to the evidence lines on GitHub (default branch of the analyzed repo). */
  evidence_url: z.string().nullable(),
});
export type ConventionItem = z.infer<typeof ConventionItem>;

export const ConventionScan = z.object({
  at: z.string(),
  status: z.enum(['done', 'failed']),
  sample_files: z.number().int(),
  proposed: z.number().int(),
  dropped: z.number().int(),
  error: z.string().nullable(),
});
export type ConventionScan = z.infer<typeof ConventionScan>;

export const ConventionList = z.object({
  items: z.array(ConventionItem),
  /** null = extraction never ran for this repo (empty state). */
  last_scan: ConventionScan.nullable(),
});
export type ConventionList = z.infer<typeof ConventionList>;

export const ConventionPatch = z
  .object({
    rule: z.string().trim().min(1).max(CONVENTION_LIMITS.rule).optional(),
    status: ConventionStatus.optional(),
  })
  .refine((p) => p.rule !== undefined || p.status !== undefined, {
    message: 'Provide rule or status',
  });
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** Structured LLM output — schemaName 'ConventionExtraction'. */
export const ConventionExtraction = z.object({
  candidates: z
    .array(
      z.object({
        rule: z.string(),
        category: z.string(),
        evidence_path: z.string(),
        evidence_snippet: z.string(),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(CONVENTION_LIMITS.maxCandidates),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;

export const ConventionSkillDraftRequest = z.object({
  /** Default: every accepted convention of the repo. */
  convention_ids: z.array(z.string().uuid()).optional(),
});
export type ConventionSkillDraftRequest = z.infer<typeof ConventionSkillDraftRequest>;

export const ConventionSkillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  enabled: z.boolean(),
  convention_ids: z.array(z.string()),
});
export type ConventionSkillDraft = z.infer<typeof ConventionSkillDraft>;

export const ConventionSkillCreate = SkillInput.pick({
  name: true,
  description: true,
  body: true,
  enabled: true,
}).extend({
  convention_ids: z.array(z.string().uuid()).min(1),
});
export type ConventionSkillCreate = z.infer<typeof ConventionSkillCreate>;
