/**
 * M7 — blast radius domain model: groups the repo-intel facade rows by changed
 * symbol. Pure; no I/O, no LLM; the cap is injected (limit lives in
 * repo-intel/constants.ts).
 */
import type { BlastResult, DegradedReason } from '../../repo-intel/types.js';

export interface BlastSymbolView {
  name: string;
  file: string;
  kind: string;
}
export interface BlastCallerView {
  name: string;
  file: string;
  line: number;
}
export interface BlastFacts {
  endpoints: string[];
  crons: string[];
}
export interface BlastImpactView {
  symbol: string;
  callers: BlastCallerView[];
  endpointsAffected: string[];
  cronsAffected: string[];
}
export interface BlastCounts {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}
export interface BlastRadiusView {
  changedSymbols: BlastSymbolView[];
  downstream: BlastImpactView[];
  counts: BlastCounts;
  summary: string;
  degraded: boolean;
  reason: DegradedReason | null;
  callerFacts: Record<string, BlastFacts>;
}

export function blastSummary(c: BlastCounts): string {
  return `${c.symbols} changed symbols · ${c.callers} callers · ${c.endpoints} endpoints · ${c.crons} crons`;
}

type CallerRow = BlastResult['callers'][number];

function uniqSorted(values: string[]): string[] {
  return [...new Set(values)].sort();
}

export function toBlastRadius(result: BlastResult, maxCallersPerSymbol: number): BlastRadiusView {
  const changedSymbols: BlastSymbolView[] = result.changedSymbols.map((s) => ({
    name: s.name,
    file: s.file,
    kind: s.kind,
  }));

  const declFiles = new Map<string, Set<string>>();
  for (const s of changedSymbols) {
    const set = declFiles.get(s.name) ?? new Set<string>();
    set.add(s.file);
    declFiles.set(s.name, set);
  }

  const groups = new Map<string, CallerRow[]>();
  for (const row of result.callers) {
    const decl = declFiles.get(row.viaSymbol);
    if (!decl || decl.has(row.file)) continue;
    const arr = groups.get(row.viaSymbol);
    if (arr) arr.push(row);
    else groups.set(row.viaSymbol, [row]);
  }

  const facts = result.factsByFile;
  const ranked: Array<{ impact: BlastImpactView; topRank: number }> = [];
  const keptCallerKeys = new Set<string>();
  const keptFiles = new Set<string>();
  const endpointsAll = new Set<string>();
  const cronsAll = new Set<string>();

  for (const [symbol, rows] of groups) {
    const sorted = rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => b.r.rank - a.r.rank || a.i - b.i)
      .map((x) => x.r);
    const seen = new Set<string>();
    const kept: CallerRow[] = [];
    for (const r of sorted) {
      const key = `${r.file}:${r.line}:${r.symbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(r);
    }
    const capped = kept.slice(0, maxCallersPerSymbol);
    const first = capped[0];
    if (!first) continue;
    const files = capped.map((r) => r.file);
    const endpoints = uniqSorted(files.flatMap((f) => facts?.[f]?.endpoints ?? []));
    const crons = uniqSorted(files.flatMap((f) => facts?.[f]?.crons ?? []));
    for (const r of capped) {
      keptCallerKeys.add(`${r.file}:${r.line}`);
      keptFiles.add(r.file);
    }
    endpoints.forEach((e) => endpointsAll.add(e));
    crons.forEach((c) => cronsAll.add(c));
    ranked.push({
      topRank: first.rank,
      impact: {
        symbol,
        callers: capped.map((r) => ({ name: r.symbol, file: r.file, line: r.line })),
        endpointsAffected: endpoints,
        cronsAffected: crons,
      },
    });
  }

  ranked.sort((a, b) => b.topRank - a.topRank || a.impact.symbol.localeCompare(b.impact.symbol));

  const callerFacts: Record<string, BlastFacts> = {};
  for (const f of keptFiles) {
    const entry = facts?.[f];
    if (entry) callerFacts[f] = { endpoints: [...entry.endpoints], crons: [...entry.crons] };
  }

  const counts: BlastCounts = {
    symbols: changedSymbols.length,
    callers: keptCallerKeys.size,
    endpoints: endpointsAll.size,
    crons: cronsAll.size,
  };

  return {
    changedSymbols,
    downstream: ranked.map((x) => x.impact),
    counts,
    summary: blastSummary(counts),
    degraded: result.degraded === true,
    reason: result.reason ?? null,
    callerFacts,
  };
}
