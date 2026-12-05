/* Pure helpers for the Files changed tab (no React). */
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffGroup, SmartDiffRole } from "@devdigest/shared";
import { SEVERITY_RANK } from "./constants";

/**
 * Current findings: `kind === "review"`, newest review per `agent_id` bucket
 * (null is its own bucket; first wins on ties), union of their findings.
 * Dismissed findings are kept (their cards still render, muted).
 */
export function currentFindings(reviews: ReviewRecord[]): FindingRecord[] {
  const newest = new Map<string, ReviewRecord>();
  for (const r of reviews) {
    if (r.kind !== "review") continue;
    const key = r.agent_id ?? "";
    const prev = newest.get(key);
    if (!prev || r.created_at > prev.created_at) newest.set(key, r);
  }
  return [...newest.values()].flatMap((r) => r.findings);
}

export function isActiveFinding(f: FindingRecord): boolean {
  return !f.dismissed_at;
}

/** Paths with at least one active (not dismissed) finding. */
export function flaggedPaths(findings: FindingRecord[]): Set<string> {
  return new Set(findings.filter(isActiveFinding).map((f) => f.file));
}

/** Findings per file, ordered by start line, then severity. */
export function findingsByPath(findings: FindingRecord[]): Map<string, FindingRecord[]> {
  const map = new Map<string, FindingRecord[]>();
  for (const f of findings) {
    const list = map.get(f.file) ?? [];
    list.push(f);
    map.set(f.file, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.start_line - b.start_line || SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  }
  return map;
}

export function hasCurrentReview(reviews: ReviewRecord[]): boolean {
  return reviews.some((r) => r.kind === "review");
}

export function groupFlaggedCount(files: PrFile[], flagged: Set<string>): number {
  return files.filter((f) => flagged.has(f.path)).length;
}

/**
 * Smart-diff groups -> renderable groups of `PrFile`s. Files inside a group
 * follow the GitHub order of `prFiles`; unknown paths are dropped; `prFiles`
 * missing from every group are appended to `core`; empty groups are dropped.
 */
export function buildGroupViews(
  groups: SmartDiffGroup[],
  prFiles: PrFile[],
): { role: SmartDiffRole; files: PrFile[] }[] {
  const index = new Map(prFiles.map((f, i) => [f.path, i] as const));
  const placed = new Set<string>();
  const views = groups.map((g) => {
    const files = g.files
      .filter((f) => index.has(f.path))
      .sort((a, b) => index.get(a.path)! - index.get(b.path)!)
      .map((f) => prFiles[index.get(f.path)!]!);
    for (const f of files) placed.add(f.path);
    return { role: g.role, files };
  });
  const orphans = prFiles.filter((f) => !placed.has(f.path));
  if (orphans.length > 0) {
    const core = views.find((v) => v.role === "core");
    if (core) core.files.push(...orphans);
    else views.unshift({ role: "core", files: orphans });
  }
  return views.filter((v) => v.files.length > 0);
}
