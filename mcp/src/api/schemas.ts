import { z } from 'zod';
import { SEVERITIES, VERDICTS } from '../constants.js';

// Minimal response schemas: only the fields mcp/ reads (zod strips the rest).
// Deliberately NOT imported from @devdigest/shared (see mcp/AGENTS.md).

export const RepoRes = z.object({ id: z.string(), full_name: z.string() });
export const RepoListRes = z.array(RepoRes);

export const PullRes = z.object({ id: z.string(), number: z.number().int(), title: z.string() });
export const PullListRes = z.array(PullRes);

export const PullDetailRes = z.object({
  id: z.string(),
  number: z.number().int(),
  files: z.array(z.object({ path: z.string() })),
});

export const AgentRes = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  model: z.string().nullish(),
  enabled: z.boolean(),
});
export const AgentListRes = z.array(AgentRes);

export const ReviewStartRes = z.object({
  runs: z.array(
    z.object({ run_id: z.string(), agent_id: z.string(), agent_name: z.string() }),
  ),
});

export const RunRes = z.object({
  run_id: z.string(),
  pr_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.string().nullable(),
  error: z.string().nullable(),
  findings_count: z.number().int().nullable(),
});

export const FindingRes = z.object({
  severity: z.enum(SEVERITIES),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  rationale: z.string(),
  suggestion: z.string().nullish(),
  dismissed_at: z.string().nullable(),
});

export const ReviewRes = z.object({
  id: z.string(),
  run_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.string(),
  verdict: z.enum(VERDICTS).nullable(),
  summary: z.string().nullable(),
  score: z.number().nullable(),
  created_at: z.string(),
  findings: z.array(FindingRes),
});
export const ReviewListRes = z.array(ReviewRes);

export const ConventionListRes = z.object({
  items: z.array(
    z.object({
      rule: z.string(),
      status: z.string(),
      category: z.string().nullable(),
      evidence_path: z.string(),
      evidence_line_start: z.number().int().nullable(),
      evidence_line_end: z.number().int().nullable(),
    }),
  ),
  last_scan: z.object({ at: z.string() }).nullable(),
});

/** GET /pulls/:id/blast — only the fields get_blast_radius reads. */
export const BlastRes = z.object({
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int() })),
      endpoints_affected: z.array(z.string()),
      crons_affected: z.array(z.string()),
    }),
  ),
  summary: z.string(),
  degraded: z.boolean(),
  reason: z.string().nullable(),
});

export const ApiErrorRes = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export type RepoRes = z.infer<typeof RepoRes>;
export type PullRes = z.infer<typeof PullRes>;
export type PullDetailRes = z.infer<typeof PullDetailRes>;
export type AgentRes = z.infer<typeof AgentRes>;
export type ReviewStartRes = z.infer<typeof ReviewStartRes>;
export type RunRes = z.infer<typeof RunRes>;
export type FindingRes = z.infer<typeof FindingRes>;
export type ReviewRes = z.infer<typeof ReviewRes>;
export type ConventionListRes = z.infer<typeof ConventionListRes>;
export type BlastRes = z.infer<typeof BlastRes>;
