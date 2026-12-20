import { approxTokens, type ContextDocument } from '@devdigest/shared';
import { labelFor } from '../domain-model/document.js';
import type { DocumentFiles, DocumentReadResult } from '../domain-services/ports.js';

/** Read concurrency for document files. */
export const READ_CONCURRENCY = 32;

/** `Promise.all(map)` with at most `limit` calls in flight; result order = input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Read every distinct path. `root === null` (no local copy) → all `missing`.
 * The map keeps the order of first occurrence.
 */
export async function readDocuments(
  files: DocumentFiles,
  root: string | null,
  paths: readonly string[],
): Promise<Map<string, DocumentReadResult>> {
  const unique = [...new Set(paths)];
  const results = await mapLimit<string, DocumentReadResult>(unique, READ_CONCURRENCY, (p) =>
    root === null ? Promise.resolve({ ok: false, reason: 'missing' }) : files.read(root, p),
  );
  return new Map(unique.map((p, i) => [p, results[i]!]));
}

/**
 * Like `readDocuments`, but each text is turned into its `ContextDocument`
 * inside the read callback, so it can be freed right after counting. Use it
 * where only tokens and status are needed.
 */
export async function describeDocuments(
  files: DocumentFiles,
  root: string | null,
  paths: readonly string[],
): Promise<Map<string, ContextDocument>> {
  const unique = [...new Set(paths)];
  const docs = await mapLimit<string, ContextDocument>(unique, READ_CONCURRENCY, async (p) =>
    toContextDocument(p, root === null ? { ok: false, reason: 'missing' } : await files.read(root, p)),
  );
  return new Map(unique.map((p, i) => [p, docs[i]!]));
}

/** Wire document from a read result: non-`ok` documents have `tokens: null` (they add 0 to totals). */
export function toContextDocument(path: string, result: DocumentReadResult): ContextDocument {
  return result.ok
    ? { path, label: labelFor(path), tokens: approxTokens(result.text), status: 'ok' }
    : { path, label: labelFor(path), tokens: null, status: result.reason };
}
