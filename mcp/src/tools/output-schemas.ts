import { z } from 'zod';
import { SEVERITIES, VERDICTS } from '../constants.js';

export const CompactFindingSchema = z.object({
  severity: z.enum(SEVERITIES),
  title: z.string(),
  file: z.string(),
  line: z.number().int(),
  message: z.string(),
  suggestion: z.string().optional(),
});
export type CompactFinding = z.infer<typeof CompactFindingSchema>;

export const ReviewResultShape = {
  run_id: z.string().nullable(),
  status: z.enum(['done', 'running']),
  verdict: z.enum(VERDICTS).nullable(),
  summary: z.string().optional(),
  score: z.number().nullable().optional(),
  total_findings: z.number().int(),
  findings: z.array(CompactFindingSchema),
  truncated: z.boolean().optional(),
  hint: z.string().optional(),
};
export const ReviewResultSchema = z.object(ReviewResultShape);
export type ReviewResult = z.infer<typeof ReviewResultSchema>;

export const AgentsResultShape = {
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().optional(),
      model: z.string().optional(),
      enabled: z.boolean(),
    }),
  ),
};

export const ConventionsResultShape = {
  repo: z.string(),
  total: z.number().int(),
  conventions: z.array(
    z.object({
      rule: z.string(),
      category: z.string().nullable(),
      evidence: z.string().optional(),
    }),
  ),
  truncated: z.boolean().optional(),
};
export const ConventionsResultSchema = z.object(ConventionsResultShape);
export type ConventionsResult = z.infer<typeof ConventionsResultSchema>;
