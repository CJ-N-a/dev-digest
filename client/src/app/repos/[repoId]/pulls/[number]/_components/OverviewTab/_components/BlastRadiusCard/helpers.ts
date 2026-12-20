import type { BlastRadiusResponse, BlastDegradedReason } from "@devdigest/shared";

export interface BlastStatValues {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** Same counting rule as the server summary: unique file:line, unique endpoints / crons. */
export function blastStats(b: BlastRadiusResponse): BlastStatValues {
  const callers = new Set<string>();
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  for (const d of b.downstream) {
    d.callers.forEach((c) => callers.add(`${c.file}:${c.line}`));
    d.endpoints_affected.forEach((e) => endpoints.add(e));
    d.crons_affected.forEach((c) => crons.add(c));
  }
  return { symbols: b.changed_symbols.length, callers: callers.size, endpoints: endpoints.size, crons: crons.size };
}

/** Changed symbol names (unique, in order) that have no downstream entry. */
export function quietSymbols(b: BlastRadiusResponse): string[] {
  const withCallers = new Set(b.downstream.map((d) => d.symbol));
  return [...new Set(b.changed_symbols.map((s) => s.name))].filter((n) => !withCallers.has(n));
}

export function symbolKind(b: BlastRadiusResponse, symbol: string): string | undefined {
  return b.changed_symbols.find((s) => s.name === symbol)?.kind;
}

export function reasonKey(reason: BlastDegradedReason | null): string {
  return reason ?? "unknown";
}

export function isEmptyBlast(b: BlastRadiusResponse): boolean {
  return b.downstream.length === 0;
}
