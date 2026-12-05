import { createHash } from 'node:crypto';
import type { PromptSectionMeta, SectionName } from '@devdigest/shared';
import { redactSecrets } from './redact.js';

/**
 * M4.1 — builds the one structured `prompt.assembled` record per LLM call.
 *
 * The default record is metadata only BY CONSTRUCTION: its input is a list of
 * `PromptSectionMeta` (enums + numbers), ids and the model — there is no
 * parameter that could carry prompt text. Free-form fields (refs, previews,
 * paths) exist only in the verbose extras, which the caller passes only when
 * `AppConfig.promptLogVerbose` is on (local dev).
 */

export type PromptStage = 'intent_classifier' | 'review' | 'review_chunk';

export interface PromptLogIds {
  correlationId: string;
  runId?: string;
  prId: string;
  stage: PromptStage;
  /** Chunk index (map-reduce), never a path. */
  chunk?: number;
}

export interface PromptLogModel {
  provider: string;
  model: string;
}

/** Local-only detail. Content bodies (diff lines, PR/issue/doc text) never go in here. */
export interface PromptLogVerbose {
  /** Issue numbers and repo-relative doc paths. */
  refs?: { issues?: string[]; docs?: string[] };
  sha256_12?: Partial<Record<SectionName, string>>;
  chunk_file?: string;
  diff_stats?: { path: string; additions: number; deletions: number; hunks: number }[];
  /** Only `system`, `task`, `pr_intent`; clipped + secret-scrubbed by the builder. */
  preview?: Partial<Record<'system' | 'task' | 'pr_intent', string>>;
}

export interface PromptLogRecord {
  event: 'prompt.assembled';
  correlation_id: string;
  run_id?: string;
  pr_id: string;
  stage: PromptStage;
  chunk?: number;
  provider: string;
  model: string;
  sections: PromptSectionMeta[];
  total_chars: number;
  total_tokens: number;
  token_method: 'chars/3.5' | 'chars/4';
  verbose: boolean;
  refs?: PromptLogVerbose['refs'];
  sha256_12?: PromptLogVerbose['sha256_12'];
  chunk_file?: string;
  diff_stats?: PromptLogVerbose['diff_stats'];
  preview?: PromptLogVerbose['preview'];
}

const PREVIEW_CHARS = 160;
const PREVIEW_KEYS = ['system', 'task', 'pr_intent'] as const;

/** First 12 hex chars of the SHA-256 of `text` (verbose logs only). */
export function sha256_12(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

export function buildPromptLogRecord(
  sections: readonly PromptSectionMeta[],
  ids: PromptLogIds,
  model: PromptLogModel,
  verbose: PromptLogVerbose | null = null,
): PromptLogRecord {
  // Re-pick the known fields so an object with extra (text) properties can't leak through.
  const clean = sections.map((s) => ({
    name: s.name,
    source: s.source,
    chars: s.chars,
    tokens: s.tokens,
    ...(s.count !== undefined ? { count: s.count } : {}),
  }));
  const record: PromptLogRecord = {
    event: 'prompt.assembled',
    correlation_id: ids.correlationId,
    ...(ids.runId !== undefined ? { run_id: ids.runId } : {}),
    pr_id: ids.prId,
    stage: ids.stage,
    ...(ids.chunk !== undefined ? { chunk: ids.chunk } : {}),
    provider: model.provider,
    model: model.model,
    sections: clean,
    total_chars: clean.reduce((n, s) => n + s.chars, 0),
    total_tokens: clean.reduce((n, s) => n + s.tokens, 0),
    token_method: ids.stage === 'intent_classifier' ? 'chars/3.5' : 'chars/4',
    verbose: verbose !== null,
  };
  if (!verbose) return record;

  if (verbose.refs) {
    record.refs = {
      ...(verbose.refs.issues ? { issues: verbose.refs.issues.map((r) => redactSecrets(r)) } : {}),
      ...(verbose.refs.docs ? { docs: verbose.refs.docs.map((r) => redactSecrets(r)) } : {}),
    };
  }
  if (verbose.sha256_12) record.sha256_12 = verbose.sha256_12;
  if (verbose.chunk_file !== undefined) record.chunk_file = redactSecrets(verbose.chunk_file);
  if (verbose.diff_stats) record.diff_stats = verbose.diff_stats;
  if (verbose.preview) {
    const preview: NonNullable<PromptLogVerbose['preview']> = {};
    for (const key of PREVIEW_KEYS) {
      const text = verbose.preview[key];
      if (text !== undefined) preview[key] = redactSecrets(text).slice(0, PREVIEW_CHARS);
    }
    record.preview = preview;
  }
  return record;
}

/** Compact one-liner for the run Live Log. */
export function promptLogLine(r: PromptLogRecord): string {
  const where = r.chunk !== undefined ? `${r.stage}#${r.chunk}` : r.stage;
  const parts = r.sections.map((s) => `${s.name}${s.count !== undefined ? `×${s.count}` : ''}=${s.tokens}`);
  return `prompt assembled · ${where} — ${r.provider}/${r.model}, ~${r.total_tokens} tokens (${parts.join(', ')})`;
}
