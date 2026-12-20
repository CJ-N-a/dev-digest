import type { ContextDocument, DocumentSet, InheritedDocument } from "@devdigest/shared";

/** One row of the Context tab. */
export interface ContextRow extends ContextDocument {
  attached: boolean;
}

export interface DocumentTotals {
  /** Estimated tokens of everything a run would get: own and inherited, each path once. */
  tokens: number;
  /** Documents the agent gets only through its skills (not in its own set). */
  inheritedOnlyCount: number;
  inheritedOnlyTokens: number;
}

/** path → document. The repository list wins; set items and inherited cover paths the list lacks. */
export function documentLookup(
  documents: readonly ContextDocument[],
  set?: Pick<DocumentSet, "items" | "inherited">,
): Map<string, ContextDocument> {
  const map = new Map<string, ContextDocument>();
  for (const d of documents) map.set(d.path, d);
  for (const d of set?.items ?? []) if (!map.has(d.path)) map.set(d.path, d);
  for (const d of set?.inherited ?? []) if (!map.has(d.path)) map.set(d.path, d);
  return map;
}

function missingDocument(path: string): ContextDocument {
  return { path, label: null, tokens: null, status: "missing" };
}

/** Attached documents first in their saved order (a vanished one stays as "missing"), then the rest in list order. */
export function buildRows(paths: readonly string[], documents: readonly ContextDocument[], lookup: ReadonlyMap<string, ContextDocument>): ContextRow[] {
  const attached = new Set(paths);
  return [
    ...paths.map((p) => ({ ...(lookup.get(p) ?? missingDocument(p)), attached: true })),
    ...documents.filter((d) => !attached.has(d.path)).map((d) => ({ ...d, attached: false })),
  ];
}

/** Case-insensitive match on the path. */
export function filterRows<T extends { path: string }>(rows: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => r.path.toLowerCase().includes(q)) : [...rows];
}

/** Same paths in the same order. */
export function samePaths(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}

/** Tick adds at the end of the whole set, untick removes. */
export function togglePath(paths: readonly string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

/** Move an attached path by `delta` positions in the whole set (clamped). */
export function movePath(paths: readonly string[], path: string, delta: number): string[] {
  const from = paths.indexOf(path);
  if (from === -1) return [...paths];
  const to = Math.max(0, Math.min(paths.length - 1, from + delta));
  if (to === from) return [...paths];
  const next = [...paths];
  next.splice(from, 1);
  next.splice(to, 0, path);
  return next;
}

/** Drag-and-drop: put `dragPath` where `targetPath` is, in the whole set. */
export function dropPath(paths: readonly string[], dragPath: string, targetPath: string): string[] {
  const to = paths.indexOf(targetPath);
  return to === -1 ? [...paths] : movePath(paths, dragPath, to - paths.indexOf(dragPath));
}

/** Estimated tokens of one document; anything a run cannot read counts 0 (AC-79). */
export function tokensOf(doc: ContextDocument | undefined): number {
  return doc && doc.status === "ok" ? (doc.tokens ?? 0) : 0;
}

/** Totals for the visible paths. Both numbers come from one pass, so they change together (AC-37). */
export function totals(
  paths: readonly string[],
  lookup: ReadonlyMap<string, ContextDocument>,
  inherited: readonly InheritedDocument[] = [],
): DocumentTotals {
  const own = new Set(paths);
  let tokens = 0;
  for (const p of own) tokens += tokensOf(lookup.get(p));
  const seen = new Set<string>();
  let inheritedOnlyCount = 0;
  let inheritedOnlyTokens = 0;
  for (const d of inherited) {
    if (own.has(d.path) || seen.has(d.path)) continue;
    seen.add(d.path);
    inheritedOnlyCount += 1;
    inheritedOnlyTokens += tokensOf(lookup.get(d.path) ?? d);
  }
  return { tokens: tokens + inheritedOnlyTokens, inheritedOnlyCount, inheritedOnlyTokens };
}

/** A document that is not attached and cannot be read may not be ticked (AC-78). */
export function isTickBlocked(row: Pick<ContextRow, "attached" | "status">): boolean {
  return !row.attached && (row.status === "too_large" || row.status === "unreadable" || row.status === "missing");
}
