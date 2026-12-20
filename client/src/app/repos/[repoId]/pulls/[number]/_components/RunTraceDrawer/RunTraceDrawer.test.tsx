import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/runs.json"; // apps/web/messages/en/runs.json

// Mock the trace hooks so the drawer renders without a query client / SSE.
const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, findings: 2, grounding: "2/2 passed", cost_usd: 0.06 },
  prompt_assembly: { system: "You are a reviewer.", skills: "### skill", memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

const current = vi.hoisted(() => ({ trace: null as unknown }));
vi.mock("@/lib/hooks/trace", () => ({
  useRunTrace: () => ({ data: current.trace, isLoading: false }),
}));
vi.mock("@/lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: false }),
}));

import RunTraceDrawer from "./RunTraceDrawer";

beforeEach(() => {
  current.trace = TRACE;
});
afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <div data-theme="dark">{ui}</div>
    </NextIntlClientProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("shows the run cost in the Stats section", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("COST")).toBeInTheDocument();
    expect(screen.getByText("$0.06")).toBeInTheDocument();
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });
});

describe("Run trace · project context (SPEC-01)", () => {
  // 15 + 2 + 15 + 2 + 23 = 57 characters → ceil(57 / 4) = 15 tokens (AC-38, AC-84)
  const SPECS = "Intro sentence.\n\nPath: docs/a.md\n\n" + "z".repeat(23);
  const LABEL = "Project context — attached specs (untrusted)";
  const withTrace = (over: Partial<RunTrace>, specs: string | null = SPECS) => {
    current.trace = { ...TRACE, ...over, prompt_assembly: { ...TRACE.prompt_assembly, specs } };
  };
  const open = () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Prompt assembly")); // the section starts collapsed
  };

  it("shows the row with the exact label and '+N tokens' of the shown text (AC-72, AC-84)", () => {
    withTrace({ specs_read: ["docs/a.md"] });
    open();

    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(screen.getByText("+15 tokens")).toBeInTheDocument();
  });

  it("expands to the full text exactly as sent (AC-73)", () => {
    withTrace({ specs_read: ["docs/a.md"] });
    open();
    expect(screen.queryByText((_, el) => el?.tagName === "PRE" && el.textContent === SPECS)).toBeNull();

    fireEvent.click(screen.getByText(LABEL));

    expect(screen.getByText((_, el) => el?.tagName === "PRE" && el.textContent === SPECS)).toBeInTheDocument();
  });

  it("copies the same full text to the clipboard (AC-74)", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    withTrace({ specs_read: ["docs/a.md"] });
    open();

    const head = screen.getByText(LABEL).parentElement!;
    fireEvent.click(within(head).getByRole("button", { name: "Copy" }));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(SPECS);
  });

  it("lists skipped documents with their reasons under 'Specs read' (AC-71)", () => {
    withTrace({
      specs_read: ["docs/a.md"],
      specs_skipped: [
        { path: "gone.md", reason: "missing" },
        { path: "huge.md", reason: "too_large" },
        { path: "blank.md", reason: "empty" },
        { path: "bin.md", reason: "unreadable" },
      ],
    });
    open();

    const labels = screen.getAllByText(/^Specs (read|skipped)$/).map((e) => e.textContent);
    expect(labels).toEqual(["Specs read", "Specs skipped"]);
    const skippedRow = screen.getByText("Specs skipped").parentElement!;
    expect(skippedRow).toHaveTextContent("gone.md (missing)");
    expect(skippedRow).toHaveTextContent("huge.md (too large)");
    expect(skippedRow).toHaveTextContent("blank.md (empty)");
    expect(skippedRow).toHaveTextContent("bin.md (unreadable)");
  });

  it("shows no 'Specs skipped' line when nothing was skipped, with the field absent or empty (AC-71)", () => {
    withTrace({ specs_read: ["docs/a.md"], specs_skipped: [] });
    open();
    expect(screen.queryByText("Specs skipped")).toBeNull();
    cleanup();

    withTrace({ specs_read: ["docs/a.md"] });
    open();
    expect(screen.queryByText("Specs skipped")).toBeNull();
  });

  it("shows no project context row for a run without documents or a trace from before the feature (AC-76)", () => {
    withTrace({}, null); // an old trace: specs null, no specs_skipped
    open();
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.queryByText("Specs skipped")).toBeNull();
    expect(screen.getByText("System")).toBeInTheDocument(); // the section itself is open
    cleanup();

    withTrace({}, ""); // a run that included no documents
    open();
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.getByText("System")).toBeInTheDocument();
  });

  it("lists skipped paths even when no document was included and no project context row is shown (AC-71, AC-76)", () => {
    withTrace({ specs_read: [], specs_skipped: [{ path: "gone.md", reason: "missing" }] }, "");
    open();
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.getByText("Specs skipped").parentElement).toHaveTextContent("gone.md (missing)");
  });
});
