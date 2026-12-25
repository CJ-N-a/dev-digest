import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { setupUser } from "@/test/user";
import type { PrBriefRecord } from "@devdigest/shared";
import { BriefLists } from "./BriefLists";

afterEach(cleanup);

const BRIEF: PrBriefRecord = {
  pr_id: "p1",
  summary: "Adds retry.",
  risks: {
    risks: [
      { kind: "logic", title: "Unbounded retry", explanation: "May loop.", severity: "high", file_refs: ["src/client.ts"] },
      { kind: "perf", title: "Extra query", explanation: "N+1.", severity: "low", file_refs: ["src/db.ts", "src/repo.ts"] },
    ],
  },
  review_focus: [
    { file: "src/client.ts", line: 14, reason: "start here" },
    { file: "src/db.ts", line: 3, reason: "query added" },
    { file: "README.md", line: 1, reason: "docs touched" },
  ],
  intent: null,
  blast: null,
  head_sha: "sha-1",
  stale: false,
  model: "openai/gpt-4.1",
  tokens_in: 1,
  tokens_out: 1,
  cost_usd: null,
  created_at: "2026-01-01T00:00:00Z",
  inputs: [],
};

describe("BriefLists", () => {
  it("AC-7: shows title and file path of every risk", () => {
    renderWithProviders(<BriefLists brief={BRIEF} onOpenFile={vi.fn()} />);
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    for (const text of ["Unbounded retry", "Extra query", "src/db.ts", "src/repo.ts"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    // the client file is also a focus item, so it is found at least once as plain text
    expect(screen.getAllByText("src/client.ts").length).toBeGreaterThan(0);
  });

  it("AC-8 + NFR-9: focus items are buttons named file:line — reason, in the saved order", () => {
    renderWithProviders(<BriefLists brief={BRIEF} onOpenFile={vi.fn()} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "src/client.ts:14 — start here",
      "src/db.ts:3 — query added",
      "README.md:1 — docs touched",
    ]);
    expect(screen.getByRole("button", { name: "src/db.ts:3 — query added" })).toBeInTheDocument();
  });

  it("AC-13: activating a focus item opens its file at its line", async () => {
    const onOpenFile = vi.fn();
    renderWithProviders(<BriefLists brief={BRIEF} onOpenFile={onOpenFile} />);
    await setupUser().click(screen.getByRole("button", { name: /src\/db\.ts:3/ }));
    expect(onOpenFile).toHaveBeenCalledTimes(1);
    expect(onOpenFile).toHaveBeenCalledWith("src/db.ts", 3);
  });

  it("AC-11: no risks shows the exact empty text", () => {
    renderWithProviders(<BriefLists brief={{ ...BRIEF, risks: { risks: [] } }} onOpenFile={vi.fn()} />);
    expect(screen.getByText("No risks tied to files in this PR")).toBeInTheDocument();
    expect(screen.queryByText("Unbounded retry")).not.toBeInTheDocument();
  });

  it("AC-12: no focus items shows the exact empty text and no buttons", () => {
    renderWithProviders(<BriefLists brief={{ ...BRIEF, review_focus: [] }} onOpenFile={vi.fn()} />);
    expect(screen.getByText("No review focus items tied to lines in this PR")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("renders model text as plain text, never as markup", () => {
    const evil: PrBriefRecord = {
      ...BRIEF,
      risks: {
        risks: [{ kind: "x", title: "<img src=x onerror=alert(1)>", explanation: "e", severity: "high", file_refs: ["a.ts"] }],
      },
      review_focus: [{ file: "a.ts", line: 1, reason: "<b>bold</b>" }],
    };
    const { container } = renderWithProviders(<BriefLists brief={evil} onOpenFile={vi.fn()} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "a.ts:1 — <b>bold</b>" })).toBeInTheDocument();
  });
});
