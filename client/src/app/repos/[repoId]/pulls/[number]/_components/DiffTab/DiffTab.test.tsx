import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import type { PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import { DiffTab } from "./DiffTab";

afterEach(cleanup);

const LOCK = "pnpm-lock.yaml";
const file = (path: string, patch: string | null): PrFile => ({ path, additions: 3, deletions: 0, patch });
const P3 = (p: string) => `@@ -0,0 +1,3 @@\n+${p}-one\n+${p}-two\n+${p}-three`;
const FILES: PrFile[] = [
  file("src/b.ts", P3("b")),
  file("README.md", "@@ -0,0 +1,1 @@\n+readme text"),
  file(LOCK, "@@ -0,0 +1,1 @@\n+lock text"),
  file("src/a.ts", P3("a")),
  file("src/a.test.ts", "@@ -0,0 +1,1 @@\n+test text"),
  file("package.json", "@@ -0,0 +1,1 @@\n+wiring text"),
];

const sf = (path: string) => ({ path, additions: 3, deletions: 0, finding_lines: [] as number[] });
const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/b.ts"), sf("src/a.ts")] },
    { role: "tests", files: [sf("src/a.test.ts")] },
    { role: "wiring", files: [sf("package.json")] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [sf(LOCK)] },
  ],
  split_suggestion: { too_big: false, total_lines: 18, proposed_splits: [] },
};

const finding = (id: string, path: string, line: number, severity: string, title: string, dismissed = false) => ({
  id,
  review_id: "rv1",
  file: path,
  start_line: line,
  end_line: line,
  severity,
  category: "bug",
  title,
  rationale: `Rationale of ${title}`,
  suggestion: null,
  confidence: 0.9,
  accepted_at: null,
  dismissed_at: dismissed ? "2026-01-02T00:00:00Z" : null,
});
const review = (dismissCritical: boolean): ReviewRecord =>
  ({
    id: "rv1",
    pr_id: "p1",
    agent_id: "ag1",
    run_id: null,
    kind: "review",
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: "2026-01-01T00:00:00Z",
    findings: [
      finding("f1", "src/a.ts", 2, "CRITICAL", "Null deref", dismissCritical),
      finding("f2", "src/a.ts", 999, "WARNING", "Far away", true),
      finding("f3", "src/b.ts", 1, "SUGGESTION", "Nit", true),
    ],
  }) as unknown as ReviewRecord;

let reviews: ReviewRecord[];
let smartError = false;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  reviews = [review(false)];
  smartError = false;
  api.get.mockImplementation(async (url: string) => {
    if (url === "/pulls/p1/comments") return [];
    if (url === "/pulls/p1/reviews") return reviews;
    if (url === "/pulls/p1/smart-diff") {
      if (smartError) throw new Error("boom");
      return SMART;
    }
    throw new Error(`unexpected GET ${url}`);
  });
});

const mount = () =>
  renderWithProviders(
    <DiffTab prId="p1" filesCount={6} additions={18} deletions={0} files={FILES} canComment repoFullName="acme/x" headSha="abc" />,
  );

const groupHeaders = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-expanded"));
const card = (title: string) => screen.getByText(title).closest("[data-finding-id]") as HTMLElement;

describe("DiffTab", () => {
  it("opens in smart order with role groups, docs and boilerplate collapsed, sticky headers", async () => {
    mount();
    await screen.findByText("Business logic — read this first");
    const headers = groupHeaders();
    expect(headers.map((h) => h.textContent)).toEqual([
      expect.stringContaining("Core"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Wiring"),
      expect.stringContaining("Docs"),
      expect.stringContaining("Boilerplate"),
    ]);
    expect(within(headers[0]!).getByText("2 files")).toBeInTheDocument();
    expect(headers[0]!.style.position).toBe("sticky");
    expect(headers[3]).toHaveAttribute("aria-expanded", "false");
    expect(headers[4]).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(LOCK)).not.toBeInTheDocument();
    fireEvent.click(headers[4]!);
    expect(screen.getByText(LOCK)).toBeInTheDocument();
  });

  it("shows counters, file dot, stripe, pill, card and the outside-the-diff block", async () => {
    mount();
    expect(await screen.findByText("Null deref")).toBeInTheDocument();
    expect(screen.getByText("Rationale of Null deref")).toBeInTheDocument();
    // b.ts only has a dismissed finding -> 1 flagged file in Core.
    expect(screen.getByLabelText("1 files with findings")).toBeInTheDocument();
    const dots = screen.getAllByLabelText("Has review findings");
    expect(dots).toHaveLength(1);
    expect(dots[0]!.parentElement!.textContent).toContain("src/a.ts");
    expect(screen.getByText("blocker")).toBeInTheDocument();
    const row = screen.getByText("a-two").parentElement as HTMLElement;
    expect(row.style.boxShadow).toContain("var(--crit)");
    // dismissed findings: no pill; the out-of-patch one goes to the outside block (muted).
    expect(screen.queryByText("suggestion")).not.toBeInTheDocument();
    expect(screen.getByText("Findings outside the diff")).toBeInTheDocument();
    expect(screen.getByText("Far away")).toBeInTheDocument();
  });

  it("toggles to the flat original order and back", async () => {
    mount();
    await screen.findByText("Null deref");
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(groupHeaders()).toHaveLength(0);
    const text = document.body.textContent ?? "";
    const positions = FILES.map((f) => text.indexOf(f.path));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(screen.getByText("Null deref")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
    expect(groupHeaders()).toHaveLength(5);
  });

  it("falls back to the flat list when smart-diff fails", async () => {
    smartError = true;
    mount();
    expect(await screen.findByText("src/a.ts")).toBeInTheDocument();
    expect(groupHeaders()).toHaveLength(0);
  });

  it("Dismiss posts and the counter and dot drop after the refetch", async () => {
    api.post.mockImplementation(async () => {
      reviews = [review(true)];
      return { finding: {} };
    });
    mount();
    await screen.findByText("Null deref");
    fireEvent.click(within(card("Null deref")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/findings/f1/dismiss", undefined));
    await waitFor(() => expect(screen.queryByLabelText("1 files with findings")).not.toBeInTheDocument());
    expect(screen.queryByLabelText("Has review findings")).not.toBeInTheDocument();
    expect(within(card("Null deref")).getByText("dismissed")).toBeInTheDocument();
  });

  it("Hide/Show comments toggles finding cards but keeps the pill", async () => {
    mount();
    await screen.findByText("Null deref");
    fireEvent.click(screen.getByRole("button", { name: "Hide comments (3)" }));
    expect(screen.queryByText("Null deref")).not.toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show comments (3)" }));
    expect(screen.getByText("Null deref")).toBeInTheDocument();
  });

  it("without a review shows the hint and no counters", async () => {
    reviews = [];
    mount();
    expect(await screen.findByText("No review yet — run a review to see findings in the diff")).toBeInTheDocument();
    await screen.findByText("Business logic — read this first");
    expect(screen.queryByLabelText(/files with findings/)).not.toBeInTheDocument();
  });

  it("refetches smart-diff when the reviews query is invalidated", async () => {
    const { qc } = mount();
    await screen.findByText("Null deref");
    const calls = () => api.get.mock.calls.filter(([u]) => u === "/pulls/p1/smart-diff").length;
    expect(calls()).toBe(1);
    await qc.invalidateQueries({ queryKey: ["reviews", "p1"] });
    await waitFor(() => expect(calls()).toBe(2));
  });

  it("collapses a finding card to its header", async () => {
    mount();
    await screen.findByText("Null deref");
    expect(screen.getByText("Rationale of Null deref")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Null deref"));
    expect(screen.queryByText("Rationale of Null deref")).not.toBeInTheDocument();
  });
});

describe("DiffTab: jump from the PR Brief (AC-13, AC-16)", () => {
  const BIG = "src/big.ts";
  const bigPatch = `@@ -0,0 +1,3 @@\n+big-one\n+big-two\n+big-three`;
  const FOCUS_FILES: PrFile[] = [...FILES, { path: BIG, additions: 300, deletions: 0, patch: bigPatch }];
  const FOCUS_SMART: SmartDiff = {
    ...SMART,
    groups: [{ role: "core", files: [sf("src/b.ts"), sf("src/a.ts"), sf(BIG)] }, ...SMART.groups.slice(1)],
  };
  let scrolled: Element[];

  beforeEach(() => {
    scrolled = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    api.get.mockImplementation(async (url: string) => {
      if (url === "/pulls/p1/comments") return [];
      if (url === "/pulls/p1/reviews") return [];
      if (url === "/pulls/p1/smart-diff") return FOCUS_SMART;
      throw new Error(`unexpected GET ${url}`);
    });
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  const mountFocus = (focus: { file: string; line: number | null } | null) =>
    renderWithProviders(
      <DiffTab prId="p1" filesCount={7} additions={318} deletions={0} files={FOCUS_FILES} headSha="abc" focus={focus} />,
    );

  it("a file in the collapsed Docs group: the group opens, the card is open and scrolled into view", async () => {
    mountFocus({ file: "README.md", line: 1 });
    expect(await screen.findByText("readme text")).toBeInTheDocument();
    const docs = screen.getAllByRole("button").find((b) => b.textContent?.includes("Docs"))!;
    expect(docs).toHaveAttribute("aria-expanded", "true");
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toContainElement(screen.getByText("readme text"));
  });

  it("only the focused group opens; the Boilerplate group stays collapsed", async () => {
    mountFocus({ file: "README.md", line: null });
    await screen.findByText("readme text");
    const boiler = screen.getAllByRole("button").find((b) => b.textContent?.includes("Boilerplate"))!;
    expect(boiler).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("lock text")).not.toBeInTheDocument();
  });

  it("a file over 200 changed lines starts collapsed without a jump", async () => {
    mountFocus(null);
    await screen.findByText(BIG);
    expect(screen.queryByText("big-one")).not.toBeInTheDocument();
    expect(scrolled).toHaveLength(0);
  });

  it("a file over 200 changed lines opens and scrolls when it is the target", async () => {
    mountFocus({ file: BIG, line: 2 });
    expect(await screen.findByText("big-one")).toBeInTheDocument();
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toContainElement(screen.getByText("big-two"));
  });

  it("AC-16: a target file that is not in the diff shows the message with its path", async () => {
    mountFocus({ file: "src/caller-only.ts", line: null });
    await screen.findByText("Business logic — read this first");
    const msg = screen.getByText(/File not in this PR's diff/);
    expect(msg).toHaveTextContent("File not in this PR's diff: src/caller-only.ts");
    expect(scrolled).toHaveLength(0);
  });

  it("no message when the target file is in the diff", async () => {
    mountFocus({ file: "src/a.ts", line: 2 });
    await screen.findByText("Business logic — read this first");
    expect(screen.queryByText(/File not in this PR's diff/)).not.toBeInTheDocument();
  });
});

describe("DiffTab: scroll to the line of the focus item (AC-14, AC-17)", () => {
  const MIXED = "src/mixed.ts";
  // new side: ctx = 1, added = 2, tail = 3; the removed line has no new-side number
  const MIXED_PATCH = "@@ -1,3 +1,3 @@\n ctx-line\n-gone-line\n+added-line\n tail-line";
  const BIG = "src/huge.ts";
  const HUGE_PATCH = "@@ -0,0 +1,3 @@\n+huge-one\n+huge-two\n+huge-three";
  const FILES2: PrFile[] = [
    { path: MIXED, additions: 1, deletions: 1, patch: MIXED_PATCH },
    { path: BIG, additions: 300, deletions: 0, patch: HUGE_PATCH },
  ];
  const SMART2: SmartDiff = {
    groups: [{ role: "core", files: [sf(MIXED), sf(BIG)] }],
    split_suggestion: { too_big: false, total_lines: 301, proposed_splits: [] },
  };
  let calls: { el: Element; opts: ScrollIntoViewOptions | undefined }[];

  beforeEach(() => {
    calls = [];
    Element.prototype.scrollIntoView = function (this: Element, opts?: boolean | ScrollIntoViewOptions) {
      calls.push({ el: this, opts: typeof opts === "object" ? opts : undefined });
    };
    api.get.mockImplementation(async (url: string) => {
      if (url === "/pulls/p1/comments") return [];
      if (url === "/pulls/p1/reviews") return [];
      if (url === "/pulls/p1/smart-diff") return SMART2;
      throw new Error(`unexpected GET ${url}`);
    });
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  const mountAt = (focus: { file: string; line: number | null } | null) =>
    renderWithProviders(
      <DiffTab prId="p1" filesCount={2} additions={301} deletions={1} files={FILES2} headSha="abc" focus={focus} />,
    );
  const rowOf = (text: string) => screen.getByText(text).closest("[data-new-line]") as HTMLElement | null;

  it("rows with a new-side number carry data-new-line; a removed line has none", async () => {
    mountAt(null);
    await screen.findByText("ctx-line");
    expect(rowOf("ctx-line")).toHaveAttribute("data-new-line", "1");
    expect(rowOf("added-line")).toHaveAttribute("data-new-line", "2");
    expect(rowOf("tail-line")).toHaveAttribute("data-new-line", "3");
    expect(rowOf("gone-line")).toBeNull();
  });

  it("AC-14: the row of the focused line is scrolled into view, centred, not the card", async () => {
    mountAt({ file: MIXED, line: 3 });
    await screen.findByText("tail-line");
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.el).toBe(rowOf("tail-line"));
    expect(calls[0]!.el).toHaveAttribute("data-new-line", "3");
    expect(calls[0]!.opts).toEqual({ block: "center" });
  });

  it("AC-14: a different line picks a different row", async () => {
    mountAt({ file: MIXED, line: 1 });
    await screen.findByText("ctx-line");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.el).toBe(rowOf("ctx-line"));
  });

  it("AC-17: a line that is not shown scrolls to the top of the file card", async () => {
    mountAt({ file: MIXED, line: 99 });
    await screen.findByText("tail-line");
    await waitFor(() => expect(calls).toHaveLength(1));
    const el = calls[0]!.el;
    expect(el.hasAttribute("data-new-line")).toBe(false);
    expect(el).toContainElement(screen.getByText(MIXED));
    expect(el).toContainElement(screen.getByText("tail-line"));
    expect(calls[0]!.opts).toEqual({ block: "start" });
  });

  it("AC-17: a removed-only line number is not a shown new-side line, so the card top is used", async () => {
    // line 4 does not exist on the new side (the file has new lines 1-3)
    mountAt({ file: MIXED, line: 4 });
    await screen.findByText("tail-line");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.el.hasAttribute("data-new-line")).toBe(false);
  });

  it("a focus without a line scrolls to the top of the card", async () => {
    mountAt({ file: MIXED, line: null });
    await screen.findByText("tail-line");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.el.hasAttribute("data-new-line")).toBe(false);
    expect(calls[0]!.opts).toEqual({ block: "start" });
  });

  it("AC-14: a collapsed card (over 200 changed lines) opens, then scrolls to the focused row", async () => {
    mountAt({ file: BIG, line: 2 });
    expect(await screen.findByText("huge-two")).toBeInTheDocument();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.el).toBe(rowOf("huge-two"));
    expect(calls[0]!.el).toHaveAttribute("data-new-line", "2");
  });

  it("no focus: nothing scrolls", async () => {
    mountAt(null);
    await screen.findByText("tail-line");
    expect(calls).toHaveLength(0);
  });
});
