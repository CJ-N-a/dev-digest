import { z } from 'zod';
import { DocumentSkipReason } from './context.js';

/**
 * Run trace. The ENTIRE trace of one run is persisted as a SINGLE
 * jsonb document in `run_traces` (not per-row). Live events stream via SSE
 * during the run; the full log is written once on completion.
 */

export const RunEventKind = z.enum(['info', 'tool', 'result', 'error']);
export type RunEventKind = z.infer<typeof RunEventKind>;

/** A single live-log line. `t` = elapsed timestamp string (e.g. "00.31"). */
export const RunLogLine = z.object({
  t: z.string(),
  kind: RunEventKind,
  msg: z.string(),
});
export type RunLogLine = z.infer<typeof RunLogLine>;

/** SSE payload streamed on `/runs/:id/events`. */
export const RunEvent = z.object({
  runId: z.string(),
  seq: z.number().int(),
  kind: RunEventKind,
  msg: z.string(),
  t: z.string(),
  data: z.unknown().optional(),
});
export type RunEvent = z.infer<typeof RunEvent>;

export const ToolCall = z.object({
  tool: z.string(),
  args: z.string(),
  meta: z.string().nullish(),
  ms: z.number().int(),
});
export type ToolCall = z.infer<typeof ToolCall>;

/** M4.1 — closed set of prompt section names (no refs, paths or free text). */
export const SectionName = z.enum([
  'system',
  'task',
  'pr_title',
  'pr_description',
  'issues',
  'linked_docs',
  'changed_files',
  'unavailable_sources',
  'pr_intent',
  'skills',
  'memory',
  'repo_map',
  'project_context',
  'callers',
  'diff',
  'findings',
  'diff_stats',
]);
export type SectionName = z.infer<typeof SectionName>;

/** M4.1 — where a prompt section's content came from. */
export const SourceKind = z.enum([
  'static',
  'pull_request',
  'github_issue',
  'repo_file',
  'pr_files',
  'intent_store',
  'skills_db',
  'memory_db',
  'repo_intel',
  'git_diff',
]);
export type SourceKind = z.infer<typeof SourceKind>;

/** M4.1 — size metadata of one prompt section: numbers + enums only, never content. */
export const PromptSectionMeta = z.object({
  name: SectionName,
  source: SourceKind,
  chars: z.number().int(),
  tokens: z.number().int(),
  /** How many items were merged into the section (issues, docs). */
  count: z.number().int().optional(),
});
export type PromptSectionMeta = z.infer<typeof PromptSectionMeta>;

export const PromptAssembly = z.object({
  system: z.string(),
  skills: z.string().nullish(),
  memory: z.string().nullish(),
  specs: z.string().nullish(),
  /** Callers-of-changed-symbols digest (T1.3); null when absent. */
  callers: z.string().nullish(),
  /** Repo skeleton / map (T3); null when absent. Enables per-slot token
      attribution in the run trace. */
  repo_map: z.string().nullish(),
  /** PR author's description/body (truncated); null when absent. */
  pr_description: z.string().nullish(),
  /** Rendered `## PR intent` section (scope rule + untrusted intent); null when absent. */
  intent: z.string().nullish(),
  user: z.string(),
  /** M2 — estimated tokens the skills block added; null when no skills. */
  skills_tokens: z.number().int().nullish(),
  /** M2 — skills that went into the prompt, in order. */
  skills_used: z
    .array(z.object({ name: z.string(), version: z.number().int(), tokens: z.number().int() }))
    .nullish(),
  /** M4.1 — per-section size metadata (no content). */
  sections: z.array(PromptSectionMeta).nullish(),
});
export type PromptAssembly = z.infer<typeof PromptAssembly>;

export const MemoryPulled = z.object({
  pr: z.number().int().nullish(),
  text: z.string(),
});
export type MemoryPulled = z.infer<typeof MemoryPulled>;

export const RunStats = z.object({
  duration_ms: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  findings: z.number().int(),
  grounding: z.string(),
  // Estimated USD cost (tokens × current price), filled on read by GET /runs/:id/trace; null = unknown.
  cost_usd: z.number().nullish(),
  /** Out-of-scope findings dropped by the scope post-filter. */
  out_of_scope_dropped: z.number().int().nullish(),
});
export type RunStats = z.infer<typeof RunStats>;

/** The single-document trace stored in `run_traces.trace`. */
export const RunTrace = z.object({
  config: z.object({
    agent: z.string(),
    version: z.string().nullish(),
    provider: z.string().nullish(),
    model: z.string(),
    pr: z.number().int().nullish(),
    source: z.enum(['local', 'ci']).default('local'),
  }),
  stats: RunStats,
  prompt_assembly: PromptAssembly,
  tool_calls: z.array(ToolCall),
  raw_output: z.string(),
  memory_pulled: z.array(MemoryPulled),
  specs_read: z.array(z.string()),
  /** Project-context documents left out of the run, with the reason. */
  specs_skipped: z.array(z.object({ path: z.string(), reason: DocumentSkipReason })).optional(),
  log: z.array(RunLogLine),
});
export type RunTrace = z.infer<typeof RunTrace>;

/**
 * One row of a PR's run history (every agent_runs row, any status). Surfaced on
 * the PR page so runs — including FAILED ones with their error — survive reload.
 */
export const RunSummary = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.string().nullable(), // running | done | failed | cancelled
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  findings_count: z.number().int().nullable(),
  grounding: z.string().nullable(),
  ran_at: z.string().nullable(),
  // Review outcome, denormalized onto the run row at completion (the timeline
  // has no FK to the review). score = the review's 0-100 score; blockers =
  // findings that trip the agent's gate. Null on failed/cancelled runs.
  score: z.number().int().nullable(),
  blockers: z.number().int().nullable(),
  // Estimated USD cost (tokens × current price), computed on read; null = unknown/failed.
  cost_usd: z.number().nullish(),
});
export type RunSummary = z.infer<typeof RunSummary>;
