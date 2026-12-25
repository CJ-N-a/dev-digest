import { describe, expect, it } from "vitest";
import { NO_RUNS, row } from "@/test/fixtures/agent-performance";
import { DEFAULT_SORT, nextSort, sortRows, type Sort } from "./helpers";

const rows = [
  { ...row("Idle"), metrics: NO_RUNS },
  row("Lucky", { accepted: 4, dismissed: 0 }),
  row("Unlucky", { accepted: 0, dismissed: 1 }),
  row("Weak", { accepted: 1, dismissed: 4, runs: 7 }),
  row("Good", { accepted: 4, dismissed: 1, runs: 5 }),
];
const names = (sort: Sort) => sortRows(rows, sort).map((r) => r.agent_name);

describe("sortRows", () => {
  it("keeps small samples after the others and agents without decisions last, in both directions", () => {
    expect(names(DEFAULT_SORT)).toEqual(["Good", "Weak", "Lucky", "Unlucky", "Idle"]);
    expect(names({ key: "acceptRate", dir: "asc" })).toEqual(["Weak", "Good", "Unlucky", "Lucky", "Idle"]);
  });

  it("keeps unknown values last in both directions", () => {
    expect(names({ key: "avgCost", dir: "asc" }).at(-1)).toBe("Idle");
    expect(names({ key: "lastRun", dir: "desc" }).at(-1)).toBe("Idle");
  });

  it("sorts by number and by name", () => {
    expect(names({ key: "runs", dir: "desc" }).slice(0, 2)).toEqual(["Weak", "Good"]);
    expect(names({ key: "agent", dir: "asc" })).toEqual(["Good", "Idle", "Lucky", "Unlucky", "Weak"]);
  });

  it("turns the direction around on the second click", () => {
    expect(nextSort(DEFAULT_SORT, "runs")).toEqual({ key: "runs", dir: "desc" });
    expect(nextSort(DEFAULT_SORT, "acceptRate")).toEqual({ key: "acceptRate", dir: "asc" });
    expect(nextSort(DEFAULT_SORT, "agent")).toEqual({ key: "agent", dir: "asc" });
  });
});
