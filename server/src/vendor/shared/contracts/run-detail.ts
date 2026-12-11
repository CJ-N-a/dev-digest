import { z } from 'zod';
import { RunSummary } from './trace.js';

/**
 * One run (any status) + the PR it belongs to — `GET /runs/:id` (M6 devdigest-mcp).
 * `pr_id` is nullable because `agent_runs.pr_id` is `onDelete: 'set null'`.
 */
export const RunDetail = RunSummary.extend({ pr_id: z.string().nullable() });
export type RunDetail = z.infer<typeof RunDetail>;
