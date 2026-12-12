import { describe, it, expect } from "vitest";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { buildBlastGraph, truncateLabel } from "./helpers";
import { GRAPH_NODE_HEIGHT, GRAPH_ROW_GAP } from "./constants";

const B: BlastRadiusResponse = {
  changed_symbols: [],
  downstream: [
    { symbol: "alpha", callers: [{ name: "h", file: "a.ts", line: 1 }, { name: "k", file: "b.ts", line: 2 }], endpoints_affected: [], crons_affected: [] },
    { symbol: "beta", callers: [{ name: "h", file: "a.ts", line: 1 }], endpoints_affected: [], crons_affected: [] },
  ],
  summary: "",
  degraded: false,
  reason: null,
  repo_full_name: "acme/api",
  head_sha: "x",
  caller_facts: { "a.ts": { endpoints: ["GET /x"], crons: [] } },
};

describe("buildBlastGraph", () => {
  it("builds columns, shares a caller node, adds endpoint edges only for files with facts", () => {
    const g = buildBlastGraph(B);
    const count = (c: number) => g.nodes.filter((n) => n.column === c).length;
    expect([count(0), count(1), count(2)]).toEqual([2, 2, 1]);
    expect(g.edges.filter((e) => e.to === "c:a.ts#h")).toHaveLength(2);
    expect(g.edges.filter((e) => e.to.startsWith("e:"))).toHaveLength(1);
    expect(g.height).toBe(2 * GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP);
  });
  it("truncates with an ellipsis", () => {
    expect(truncateLabel("abcdef", 4)).toBe("abc…");
    expect(truncateLabel("abc", 4)).toBe("abc");
  });
});
