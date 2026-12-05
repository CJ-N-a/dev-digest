import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffGroup } from "@devdigest/shared";
import {
  buildGroupViews,
  currentFindings,
  findingsByPath,
  flaggedPaths,
  groupFlaggedCount,
  hasCurrentReview,
  isActiveFinding,
} from "./helpers";

const finding = (id: string, file: string, line: number, over: Partial<FindingRecord> = {}): FindingRecord =>
  ({
    id,
    review_id: "r",
    file,
    start_line: line,
    end_line: line,
    severity: "WARNING",
    category: "bug",
    title: id,
    rationale: "r",
    suggestion: null,
    confidence: 0.5,
    accepted_at: null,
    dismissed_at: null,
    ...over,
  }) as FindingRecord;

const review = (
  agent: string | null,
  at: string,
  findings: FindingRecord[],
  kind: "review" | "summary" = "review",
): ReviewRecord => ({ id: `${agent}-${at}`, agent_id: agent, kind, created_at: at, findings }) as ReviewRecord;

describe("currentFindings", () => {
  it("newest review per agent, summaries excluded", () => {
    const out = currentFindings([
      review("A", "2026-01-01", [finding("old", "a.ts", 1)]),
      review("A", "2026-01-02", [finding("new", "a.ts", 2)]),
      review("B", "2026-01-01", [finding("b", "b.ts", 1)]),
      review("C", "2026-01-05", [finding("sum", "c.ts", 1)], "summary"),
    ]);
    expect(out.map((f) => f.id)).toEqual(["new", "b"]);
  });

  it("null agents share one bucket and ties keep the first", () => {
    const out = currentFindings([
      review(null, "2026-01-01", [finding("first", "a.ts", 1)]),
      review(null, "2026-01-01", [finding("second", "a.ts", 1)]),
    ]);
    expect(out.map((f) => f.id)).toEqual(["first"]);
  });

  it("keeps dismissed findings but flaggedPaths ignores them", () => {
    const out = currentFindings([
      review("A", "2026-01-01", [finding("d", "a.ts", 1, { dismissed_at: "x" }), finding("k", "b.ts", 1)]),
    ]);
    expect(out).toHaveLength(2);
    expect(isActiveFinding(out[0]!)).toBe(false);
    expect([...flaggedPaths(out)]).toEqual(["b.ts"]);
  });
});

describe("findingsByPath / hasCurrentReview / groupFlaggedCount", () => {
  it("sorts by line then severity", () => {
    const map = findingsByPath([
      finding("w5", "a.ts", 5),
      finding("c5", "a.ts", 5, { severity: "CRITICAL" }),
      finding("s1", "a.ts", 1, { severity: "SUGGESTION" }),
    ]);
    expect(map.get("a.ts")!.map((f) => f.id)).toEqual(["s1", "c5", "w5"]);
  });

  it("hasCurrentReview", () => {
    expect(hasCurrentReview([])).toBe(false);
    expect(hasCurrentReview([review("A", "1", [], "summary")])).toBe(false);
    expect(hasCurrentReview([review("A", "1", [])])).toBe(true);
  });

  it("groupFlaggedCount counts flagged files", () => {
    const files = [{ path: "a.ts" }, { path: "b.ts" }] as PrFile[];
    expect(groupFlaggedCount(files, new Set(["a.ts", "z.ts"]))).toBe(1);
  });
});

describe("buildGroupViews", () => {
  const pr = (path: string) => ({ path, additions: 1, deletions: 0, patch: null }) as PrFile;
  const sf = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] });

  it("re-sorts each group by the PR file order and drops unknown paths", () => {
    const groups: SmartDiffGroup[] = [{ role: "core", files: [sf("b.ts"), sf("a.ts"), sf("gone.ts")] }];
    const out = buildGroupViews(groups, [pr("a.ts"), pr("b.ts")]);
    expect(out).toEqual([{ role: "core", files: [pr("a.ts"), pr("b.ts")] }]);
  });

  it("appends files missing from every group to core (creating it first)", () => {
    const groups: SmartDiffGroup[] = [{ role: "docs", files: [sf("README.md")] }];
    const out = buildGroupViews(groups, [pr("README.md"), pr("new.ts")]);
    expect(out.map((g) => g.role)).toEqual(["core", "docs"]);
    expect(out[0]!.files.map((f) => f.path)).toEqual(["new.ts"]);
  });

  it("appends to an existing core group", () => {
    const out = buildGroupViews([{ role: "core", files: [sf("a.ts")] }], [pr("a.ts"), pr("new.ts")]);
    expect(out[0]!.files.map((f) => f.path)).toEqual(["a.ts", "new.ts"]);
  });

  it("drops empty groups", () => {
    expect(buildGroupViews([{ role: "tests", files: [sf("x.test.ts")] }], [])).toEqual([]);
  });
});
