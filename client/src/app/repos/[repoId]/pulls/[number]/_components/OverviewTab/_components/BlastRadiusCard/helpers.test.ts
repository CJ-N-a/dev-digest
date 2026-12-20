import { describe, it, expect } from "vitest";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { blastStats, quietSymbols, reasonKey, symbolKind } from "./helpers";

const B: BlastRadiusResponse = {
  changed_symbols: [
    { name: "alpha", file: "a.ts", kind: "function" },
    { name: "beta", file: "a.ts", kind: "class" },
    { name: "beta", file: "b.ts", kind: "class" },
  ],
  downstream: [
    { symbol: "alpha", callers: [{ name: "x", file: "c.ts", line: 1 }, { name: "y", file: "d.ts", line: 2 }], endpoints_affected: ["GET /a"], crons_affected: ["job"] },
    { symbol: "gamma", callers: [{ name: "x", file: "c.ts", line: 1 }], endpoints_affected: ["GET /a", "GET /b"], crons_affected: [] },
  ],
  summary: "",
  degraded: false,
  reason: null,
  repo_full_name: "acme/api",
  head_sha: "abc",
  caller_facts: {},
};

describe("blast helpers", () => {
  it("counts unique callers and endpoints", () => {
    expect(blastStats(B)).toEqual({ symbols: 3, callers: 2, endpoints: 2, crons: 1 });
  });
  it("lists quiet symbols once", () => {
    expect(quietSymbols(B)).toEqual(["beta"]);
  });
  it("finds the kind of the first declaration", () => {
    expect(symbolKind(B, "beta")).toBe("class");
    expect(symbolKind(B, "zzz")).toBeUndefined();
  });
  it("maps a null reason to unknown", () => {
    expect(reasonKey(null)).toBe("unknown");
    expect(reasonKey("no_data")).toBe("no_data");
  });
});
