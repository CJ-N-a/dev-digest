import { z } from 'zod';
import { Intent } from './brief.js';

/** M4 — Intent layer: why a PR exists, derived before the main review. */

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentSourceKind = z.enum(['title', 'description', 'issue', 'spec', 'files']);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceStatus = z.enum(['ok', 'unavailable', 'skipped']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

/** One input the intent was (or could not be) derived from. */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string().nullable(),
  status: IntentSourceStatus,
  chars: z.number().int().nonnegative(),
  note: z.string().nullable(),
});
export type IntentSource = z.infer<typeof IntentSource>;

/** LLM output of the intent classifier (strict JSON schema: no optional fields). */
export const IntentClassification = z.object({
  summary: z.string().describe('One or two sentences: why this PR exists, grounded only in the given sources.'),
  in_scope: z.array(z.string()).describe('Areas, behaviours or files this PR is meant to change.'),
  out_of_scope: z.array(z.string()).describe('Things this PR explicitly does not aim to change.'),
  confidence: IntentConfidence.describe(
    'high only with a clear description or a linked issue/doc; low when the purpose is guessed.',
  ),
  missing_context: z
    .array(z.string())
    .describe('Sources or facts that would be needed but were not available.'),
});
export type IntentClassification = z.infer<typeof IntentClassification>;

/** Stored + returned intent of a PR (GET/POST /pulls/:id/intent). */
export const PrIntentRecord = Intent.extend({
  pr_id: z.string(),
  confidence: IntentConfidence,
  missing_context: z.array(z.string()),
  sources: z.array(IntentSource),
  model: z.string(),
  head_sha: z.string().nullable(),
  created_at: z.string(),
  stale: z.boolean(),
});
export type PrIntentRecord = z.infer<typeof PrIntentRecord>;
