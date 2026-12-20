import { describe, it, expect } from "vitest";
import type { ContextDocument, InheritedDocument } from "@devdigest/shared";
import {
  buildRows,
  documentLookup,
  dropPath,
  filterRows,
  isTickBlocked,
  movePath,
  samePaths,
  togglePath,
  totals,
} from "./helpers";

const doc = (path: string, tokens: number | null, status: ContextDocument["status"] = "ok"): ContextDocument => ({
  path,
  label: null,
  tokens,
  status,
});

describe("buildRows (AC-21, AC-22, AC-42)", () => {
  const list = [doc("a.md", 1), doc("b.md", 2), doc("c.md", 3), doc("d.md", 4)];

  it("puts attached documents first in their saved order, then the others in list order", () => {
    const rows = buildRows(["c.md", "a.md"], list, documentLookup(list));
    expect(rows.map((r) => [r.path, r.attached])).toEqual([
      ["c.md", true],
      ["a.md", true],
      ["b.md", false],
      ["d.md", false],
    ]);
  });

  it("keeps an attached document that is not in the list as a missing row", () => {
    const rows = buildRows(["gone.md", "a.md"], list, documentLookup(list));
    expect(rows[0]).toMatchObject({ path: "gone.md", attached: true, status: "missing", tokens: null });
    expect(rows).toHaveLength(5);
  });
});

describe("filterRows (AC-25)", () => {
  const rows = [{ path: "docs/Readme.md" }, { path: "specs/a.md" }, { path: "DOCS/b.md" }];

  it("matches the typed text anywhere in the path in any letter case", () => {
    expect(filterRows(rows, "DoCs/").map((r) => r.path)).toEqual(["docs/Readme.md", "DOCS/b.md"]);
    expect(filterRows(rows, "a.md").map((r) => r.path)).toEqual(["specs/a.md"]);
  });

  it("returns every row for an empty filter and none for no match", () => {
    expect(filterRows(rows, "")).toHaveLength(3);
    expect(filterRows(rows, "zzz")).toEqual([]);
  });
});

describe("togglePath (AC-27, AC-28)", () => {
  it("adds an unticked path at the end of the whole set", () => {
    expect(togglePath(["a.md", "b.md"], "c.md")).toEqual(["a.md", "b.md", "c.md"]);
  });
  it("removes a ticked path and keeps the others in order", () => {
    expect(togglePath(["a.md", "b.md", "c.md"], "b.md")).toEqual(["a.md", "c.md"]);
  });
});

describe("movePath (AC-29)", () => {
  const set = ["a.md", "b.md", "c.md"];
  it("moves one position down and up in the whole set", () => {
    expect(movePath(set, "a.md", 1)).toEqual(["b.md", "a.md", "c.md"]);
    expect(movePath(set, "c.md", -1)).toEqual(["a.md", "c.md", "b.md"]);
  });
  it("does not move past either end", () => {
    expect(movePath(set, "a.md", -1)).toEqual(set);
    expect(movePath(set, "c.md", 1)).toEqual(set);
  });
  it("ignores a path that is not attached and does not mutate the input", () => {
    expect(movePath(set, "x.md", 1)).toEqual(set);
    movePath(set, "a.md", 1);
    expect(set).toEqual(["a.md", "b.md", "c.md"]);
  });
});

describe("dropPath (AC-29)", () => {
  it("puts the dragged path where the target is, in the whole set", () => {
    expect(dropPath(["a.md", "b.md", "c.md"], "a.md", "c.md")).toEqual(["b.md", "c.md", "a.md"]);
    expect(dropPath(["a.md", "b.md", "c.md"], "c.md", "a.md")).toEqual(["c.md", "a.md", "b.md"]);
  });
  it("leaves the set unchanged for an unknown target", () => {
    expect(dropPath(["a.md", "b.md"], "a.md", "x.md")).toEqual(["a.md", "b.md"]);
  });
});

describe("samePaths", () => {
  it("compares content and order", () => {
    expect(samePaths(["a", "b"], ["a", "b"])).toBe(true);
    expect(samePaths(["a", "b"], ["b", "a"])).toBe(false);
    expect(samePaths(["a"], ["a", "b"])).toBe(false);
  });
});

describe("totals (AC-35, AC-36, AC-37, AC-79)", () => {
  const list = [
    doc("a.md", 10),
    doc("b.md", 20),
    doc("c.md", 40),
    doc("big.md", null, "too_large"),
    doc("bin.md", null, "unreadable"),
  ];
  const lookup = documentLookup(list);
  const inh = (path: string): InheritedDocument => ({ ...doc(path, lookup.get(path)?.tokens ?? null), skills: ["s"] });

  it("sums own documents when nothing is inherited", () => {
    expect(totals(["a.md", "b.md"], lookup)).toEqual({ tokens: 30, inheritedOnlyCount: 0, inheritedOnlyTokens: 0 });
  });

  it("counts a document that is own and inherited once", () => {
    expect(totals(["a.md", "b.md"], lookup, [inh("b.md")])).toEqual({
      tokens: 30,
      inheritedOnlyCount: 0,
      inheritedOnlyTokens: 0,
    });
  });

  it("adds inherited-only documents to the total and reports their number and tokens", () => {
    expect(totals(["a.md"], lookup, [inh("b.md"), inh("c.md")])).toEqual({
      tokens: 70,
      inheritedOnlyCount: 2,
      inheritedOnlyTokens: 60,
    });
  });

  it("moves a document from the own set to the inherited number when unticked, total unchanged", () => {
    const before = totals(["a.md", "b.md"], lookup, [inh("b.md")]);
    const after = totals(["a.md"], lookup, [inh("b.md")]);
    expect(after.tokens).toBe(before.tokens);
    expect(after.inheritedOnlyCount).toBe(1);
    expect(after.inheritedOnlyTokens).toBe(20);
  });

  it("counts missing, too large and unreadable attached documents as 0 tokens", () => {
    expect(totals(["a.md", "big.md", "bin.md", "gone.md"], lookup).tokens).toBe(10);
  });

  it("counts an inherited document once even when listed twice", () => {
    expect(totals([], lookup, [inh("b.md"), inh("b.md")]).inheritedOnlyCount).toBe(1);
  });
});

describe("isTickBlocked (AC-78, AC-43)", () => {
  it("blocks unattached too large and unreadable documents", () => {
    expect(isTickBlocked({ attached: false, status: "too_large" })).toBe(true);
    expect(isTickBlocked({ attached: false, status: "unreadable" })).toBe(true);
  });
  it("allows ticking a readable document", () => {
    expect(isTickBlocked({ attached: false, status: "ok" })).toBe(false);
  });
  it("never blocks unticking an attached document in any state", () => {
    for (const status of ["ok", "missing", "too_large", "unreadable"] as const) {
      expect(isTickBlocked({ attached: true, status })).toBe(false);
    }
  });
});
