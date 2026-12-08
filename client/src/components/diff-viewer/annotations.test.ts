import { describe, it, expect } from "vitest";
import { parsePatch } from "./helpers";
import { keysForLine } from "./comments";
import { annotationsForLine, partitionAnnotations, type DiffLineAnnotation } from "./annotations";

const ann = (id: string, line: number): DiffLineAnnotation => ({
  id,
  line,
  active: true,
  stripeColor: "red",
  marker: null,
  content: null,
});

const lines = parsePatch("@@ -1,2 +1,3 @@\n a\n+b\n-c\n d");
const renderedKeys = new Set(lines.flatMap((ln) => keysForLine(ln)));

describe("partitionAnnotations", () => {
  it("keys rendered RIGHT lines and sends the rest outside, keeping order", () => {
    const { byKey, outside } = partitionAnnotations([ann("a", 2), ann("b", 99)], renderedKeys);
    expect(byKey.get("RIGHT:2")?.map((a) => a.id)).toEqual(["a"]);
    expect(outside.map((a) => a.id)).toEqual(["b"]);
  });

  it("an annotation matching only an old-side (deleted) number goes outside", () => {
    // Old line 3 exists only as a deleted line ("-c"); no RIGHT:3 key is rendered.
    const sparse = new Set(["LEFT:3"]);
    const { byKey, outside } = partitionAnnotations([ann("d", 3)], sparse);
    expect(byKey.size).toBe(0);
    expect(outside).toHaveLength(1);
  });
});

describe("annotationsForLine", () => {
  it("returns annotations for add/ctx lines and [] for del/hunk lines", () => {
    const { byKey } = partitionAnnotations([ann("a", 2)], renderedKeys);
    const add = lines.find((l) => l.kind === "add")!;
    const del = lines.find((l) => l.kind === "del")!;
    const hunk = lines.find((l) => l.kind === "hunk")!;
    expect(annotationsForLine(add, byKey).map((a) => a.id)).toEqual(["a"]);
    expect(annotationsForLine(del, byKey)).toEqual([]);
    expect(annotationsForLine(hunk, byKey)).toEqual([]);
  });
});
