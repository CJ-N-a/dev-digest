import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { setupUser } from "@/test/user";
import { renderWithProviders } from "@/test/render-with-providers";
import {
  REPO_1,
  REPO_2,
  doc,
  installBackend,
  newBackend,
  settlePut,
  settleSetGet,
  type BackendState,
} from "@/test/context-backend";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

const repoState = vi.hoisted(() => ({ value: { activeRepo: null as unknown, repos: [] as unknown[] } }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => repoState.value }));

import { contextKeys } from "@/lib/hooks/context";
import { ContextTab } from "./ContextTab";

const AG1 = { kind: "agent", id: "ag1" } as const;
const AG2 = { kind: "agent", id: "ag2" } as const;
const SK1 = { kind: "skill", id: "sk1" } as const;

let st: BackendState;

const useRepo = (repo: typeof REPO_1 | null) => {
  repoState.value = { activeRepo: repo, repos: repo ? [REPO_1, REPO_2] : [] };
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  push.mockReset();
  st = newBackend();
  installBackend(api, st);
  useRepo(REPO_1);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const box = (path: string) => screen.getByRole("checkbox", { name: path });
const handle = (path: string) => screen.getByRole("button", { name: `Reorder ${path}` });
const rowOf = (path: string) => screen.getAllByTestId("context-row").find((r) => within(r).queryByRole("checkbox", { name: path }))!;
const rowOrder = () =>
  screen
    .getAllByTestId("context-row")
    .map((r) => within(r).getAllByRole("button")[0]!.getAttribute("aria-label")!.replace("Reorder ", ""));
const ticked = () =>
  screen
    .getAllByRole("checkbox")
    .filter((c) => c.getAttribute("aria-checked") === "true")
    .map((c) => c.closest("label")!.textContent!);
const ready = () => screen.findByRole("checkbox", { name: "docs/a.md" });
const saveError = /Couldn’t save the document set/;

/** Run timers to `ms` inside act so React state updates and query promises flush. */
const userEvent = { setup: setupUser };
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("ContextTab · list, header and counters", () => {
  it("lists attached documents first in saved order, then the rest in list order, with the repository name (AC-21, AC-23, AC-33, AC-82)", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    expect(rowOrder()).toEqual(["docs/a.md", "README.md", "docs/c.md", "specs/b.md", "big.md", "bin.md"]);
    expect(ticked()).toEqual(["docs/a.md", "README.md"]);
    expect(screen.getByText("2 of 6 attached")).toBeInTheDocument();
    expect(screen.getByText("acme/blog")).toBeInTheDocument();
    // every row shows its own estimate, ticked or not
    expect(within(rowOf("docs/a.md")).getByText("≈ 40 tokens")).toBeInTheDocument();
    expect(within(rowOf("docs/c.md")).getByText("≈ 20 tokens")).toBeInTheDocument();
    expect(within(rowOf("specs/b.md")).getByText("≈ 60 tokens")).toBeInTheDocument();
  });

  it("shows '1 attached' and the skill total for a skill (AC-22, AC-24, AC-34)", async () => {
    st.sets["skill:sk1:r1"] = ["specs/b.md"];
    renderWithProviders(<ContextTab owner={SK1} />);
    await screen.findByRole("checkbox", { name: "specs/b.md" });

    expect(rowOrder()[0]).toBe("specs/b.md");
    expect(screen.getByText("1 attached")).toBeInTheDocument();
    expect(screen.queryByText(/of 6 attached/)).not.toBeInTheDocument();
    expect(screen.getByText("Attached documents: ≈ 60 tokens.")).toBeInTheDocument();
  });

  it("filters by typed text in any letter case and says when nothing matches (AC-25, AC-26)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.type(screen.getByRole("textbox", { name: "Filter documents…" }), "DOCS/");
    expect(rowOrder()).toEqual(["docs/a.md", "docs/c.md"]);

    await user.clear(screen.getByRole("textbox", { name: "Filter documents…" }));
    await user.type(screen.getByRole("textbox", { name: "Filter documents…" }), "zzz");
    expect(screen.queryAllByTestId("context-row")).toHaveLength(0);
    expect(screen.getByText("No documents match the filter.")).toBeInTheDocument();
  });
});

describe("ContextTab · token totals, strategy note and warning", () => {
  it("shows own plus inherited tokens once, and the inherited-only number separately (AC-35, AC-36)", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    st.inherited["agent:ag1:r1"] = [
      { ...doc("README.md", 100, "ok", "docs"), skills: ["s1"] },
      { ...doc("specs/b.md", 60, "ok", "specs"), skills: ["s1"] },
    ];
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    // own 40 + 100, inherited-only specs/b.md 60; README.md counted once
    expect(screen.getByText("A run on this repository gets ≈ 200 tokens of documents.")).toBeInTheDocument();
    expect(
      screen.getByText("1 document (≈ 60 tokens) come only from the agent’s skills."),
    ).toBeInTheDocument();
  });

  it("changes total and inherited number at once when a document that is also inherited is unticked, while the save is pending (AC-37)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    st.inherited["agent:ag1:r1"] = [{ ...doc("README.md", 100, "ok", "docs"), skills: ["s1"] }];
    st.holdPuts = true;
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();
    expect(screen.getByText(/gets ≈ 140 tokens/)).toBeInTheDocument();
    expect(screen.queryByText(/come only from the agent’s skills/)).not.toBeInTheDocument();

    await user.click(box("README.md"));
    // save not finished: total unchanged (still inherited), the document moved to the inherited number
    expect(st.puts).toHaveLength(1);
    expect(screen.getByText(/gets ≈ 140 tokens/)).toBeInTheDocument();
    expect(screen.getByText("1 document (≈ 100 tokens) come only from the agent’s skills.")).toBeInTheDocument();

    // a plain tick changes the total before the save finishes
    await user.click(box("docs/c.md"));
    expect(screen.getByText(/gets ≈ 160 tokens/)).toBeInTheDocument();
    await user.click(box("docs/c.md"));
    expect(screen.getByText(/gets ≈ 140 tokens/)).toBeInTheDocument();
  });

  it.each([
    ["map-reduce", true],
    ["auto", true],
    ["single-pass", false],
  ] as const)("strategy %s: note that documents are sent again with every request is shown=%s (AC-39)", async (strategy, shown) => {
    renderWithProviders(<ContextTab owner={AG1} strategy={strategy} />);
    await ready();
    const note = "With this review strategy the documents may be sent again with every request.";
    if (shown) expect(screen.getByText(note)).toBeInTheDocument();
    else expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  it("shows no strategy note for a skill (AC-39)", async () => {
    renderWithProviders(<ContextTab owner={SK1} />);
    await screen.findByRole("checkbox", { name: "docs/a.md" });
    expect(screen.queryByText(/sent again with every request/)).not.toBeInTheDocument();
  });

  it.each([
    [20000, false],
    [20001, true],
  ])("a total of %i tokens: warning shown=%s (AC-40)", async (tokens, warned) => {
    st.documents.r1 = [doc("huge.md", tokens)];
    st.sets["agent:ag1:r1"] = ["huge.md"];
    renderWithProviders(<ContextTab owner={AG1} />);
    await screen.findByRole("checkbox", { name: "huge.md" });
    const warning = "The documents are large. The prompt may become expensive or exceed the model’s limit.";
    if (warned) expect(screen.getByText(warning)).toBeInTheDocument();
    else expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });
});

describe("ContextTab · document states", () => {
  it("marks too large, unreadable and missing documents and refuses to tick unattached bad ones (AC-41, AC-42, AC-78)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["gone.md"];
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    expect(within(rowOf("big.md")).getByText(/too large/i)).toBeInTheDocument();
    expect(within(rowOf("bin.md")).getByText(/unreadable/i)).toBeInTheDocument();
    expect(within(rowOf("gone.md")).getByText(/missing/i)).toBeInTheDocument();
    expect(box("big.md")).toBeDisabled();
    expect(box("bin.md")).toBeDisabled();
    await user.click(box("big.md"));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("keeps attached missing, too large and unreadable documents at 0 tokens and lets the user untick each (AC-42, AC-43, AC-79)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md", "gone.md", "big.md", "bin.md"];
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    expect(ticked()).toEqual(["docs/a.md", "gone.md", "big.md", "bin.md"]);
    expect(screen.getByText("4 of 7 attached")).toBeInTheDocument(); // missing row counts in M
    expect(screen.getByText(/gets ≈ 40 tokens/)).toBeInTheDocument();
    for (const p of ["gone.md", "big.md", "bin.md"]) expect(box(p)).toBeEnabled();

    await user.click(box("gone.md"));
    await user.click(box("big.md"));
    await user.click(box("bin.md"));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3));
    expect(api.put).toHaveBeenLastCalledWith("/agents/ag1/context", { repo_id: "r1", paths: ["docs/a.md"] });
  });
});

describe("ContextTab · ticking, ordering and preview", () => {
  it("ticking appends the document to the end of the set and saves; unticking removes it (AC-27, AC-28)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("specs/b.md"));
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith("/agents/ag1/context", {
        repo_id: "r1",
        paths: ["docs/a.md", "README.md", "specs/b.md"],
      }),
    );
    await user.click(box("docs/a.md"));
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith("/agents/ag1/context", {
        repo_id: "r1",
        paths: ["README.md", "specs/b.md"],
      }),
    );
  });

  it("saves the dragged order of the whole set, including rows hidden by the filter (AC-29)", async () => {
    const user = userEvent.setup();
    st.sets["skill:sk1:r1"] = ["docs/a.md", "README.md", "docs/c.md"];
    renderWithProviders(<ContextTab owner={SK1} />);
    await ready();

    await user.type(screen.getByRole("textbox", { name: "Filter documents…" }), "docs/");
    expect(rowOrder()).toEqual(["docs/a.md", "docs/c.md"]);
    fireEvent.dragStart(handle("docs/a.md"));
    fireEvent.drop(rowOf("docs/c.md"));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/skills/sk1/context", {
        repo_id: "r1",
        paths: ["README.md", "docs/c.md", "docs/a.md"],
      }),
    );
  });

  it("Preview opens the rendered text in a dialog and sends no save (AC-32)", async () => {
    const user = userEvent.setup();
    st.texts["docs/a.md"] = "# Alpha heading\n\nAlpha body text";
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("heading", { name: "Alpha heading" })).toBeInTheDocument();
    expect(within(dialog).getByText("Alpha body text")).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Preview big.md" })).toBeDisabled();
  });

  it("the preview takes keyboard focus and gives it back when Escape closes it (NFR-8)", async () => {
    const user = userEvent.setup();
    st.texts["docs/a.md"] = "# Alpha heading";
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    const opener = screen.getByRole("button", { name: "Preview docs/a.md" });
    opener.focus();
    await user.click(opener);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe("ContextTab · keyboard reorder", () => {
  const load = async (paths: string[], filter?: string) => {
    st.sets["agent:ag1:r1"] = paths;
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();
    if (filter) await setupUser().type(screen.getByRole("textbox", { name: "Filter documents…" }), filter);
    vi.useFakeTimers();
  };

  it("shows the new order at once but sends one PUT with the final order 300 ms after the last key (AC-29)", async () => {
    await load(["docs/a.md", "README.md", "docs/c.md"]);

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    expect(rowOrder().slice(0, 3)).toEqual(["README.md", "docs/a.md", "docs/c.md"]);
    await advance(200);
    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    expect(rowOrder().slice(0, 3)).toEqual(["README.md", "docs/c.md", "docs/a.md"]);

    await advance(299);
    expect(api.put).not.toHaveBeenCalled();
    await advance(1);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", {
      repo_id: "r1",
      paths: ["README.md", "docs/c.md", "docs/a.md"],
    });
  });

  it("moves relative to the whole set under a filter and saves the hidden rows too (AC-29)", async () => {
    await load(["docs/a.md", "README.md", "docs/c.md"], "docs/");
    vi.useFakeTimers();
    expect(rowOrder()).toEqual(["docs/a.md", "docs/c.md"]);

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    await advance(300);
    expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", {
      repo_id: "r1",
      paths: ["README.md", "docs/a.md", "docs/c.md"],
    });
  });

  it("sends nothing for Up on the first and Down on the last attached document", async () => {
    await load(["docs/a.md", "README.md"]);

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowUp" });
    fireEvent.keyDown(handle("README.md"), { key: "ArrowDown" });
    await advance(1000);
    expect(api.put).not.toHaveBeenCalled();
    expect(rowOrder().slice(0, 2)).toEqual(["docs/a.md", "README.md"]);
  });

  it("keeps focus on the moved handle, but does not pull focus back after the user moved on", async () => {
    await load(["docs/a.md", "README.md"]);
    st.holdPuts = true;

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    expect(handle("docs/a.md")).toHaveFocus();

    const filter = screen.getByRole("textbox", { name: "Filter documents…" });
    act(() => filter.focus());
    await advance(300);
    expect(api.put).toHaveBeenCalledTimes(1);
    await act(async () => settlePut(st, 0, "ok"));
    await advance(50);
    expect(filter).toHaveFocus();
  });

  it("saves a pending reorder to the old agent when the user switches agent before the pause ends", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    st.sets["agent:ag2:r1"] = ["specs/b.md"];
    const view = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();
    vi.useFakeTimers();

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    expect(api.put).not.toHaveBeenCalled();
    view.rerender(<ContextTab owner={AG2} />);
    await advance(0);

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", {
      repo_id: "r1",
      paths: ["README.md", "docs/a.md"],
    });
  });

  it("saves a pending reorder to the old repository when the user switches repository", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md", "README.md"];
    const view = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();
    vi.useFakeTimers();

    fireEvent.keyDown(handle("docs/a.md"), { key: "ArrowDown" });
    useRepo(REPO_2);
    view.rerender(<ContextTab owner={AG1} />);
    await advance(0);

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith("/agents/ag1/context", {
      repo_id: "r1",
      paths: ["README.md", "docs/a.md"],
    });
  });
});

describe("ContextTab · saving: order and failures", () => {
  it("two quick ticks where the first save finishes late: the final set equals the last visible state (AC-27, AC-37)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.holdPuts = true;
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("docs/c.md"));
    await user.click(box("README.md"));
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md", "README.md"]);
    expect(st.puts).toHaveLength(1); // the second save waits for the first
    expect(st.puts[0]!.body.paths).toEqual(["docs/a.md", "docs/c.md"]);

    await act(async () => settlePut(st, 0, "ok"));
    await waitFor(() => expect(st.puts).toHaveLength(2));
    // the late first answer must not bring back the state without README.md
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md", "README.md"]);
    expect(st.puts[1]!.body.paths).toEqual(["docs/a.md", "docs/c.md", "README.md"]);

    await act(async () => settlePut(st, 1, "ok"));
    await waitFor(() => expect(screen.getByText("3 of 6 attached")).toBeInTheDocument());
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md", "README.md"]);
    expect(screen.getByText(/gets ≈ 160 tokens/)).toBeInTheDocument();
    expect(screen.queryByText(saveError)).not.toBeInTheDocument();
  });

  it("a failed save followed by a successful queued save ends in the last visible state without an error", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.holdPuts = true;
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("docs/c.md"));
    await user.click(box("README.md"));
    await act(async () => settlePut(st, 0, "fail"));
    await waitFor(() => expect(st.puts).toHaveLength(2));
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md", "README.md"]);
    expect(screen.queryByText(saveError)).not.toBeInTheDocument();

    await act(async () => settlePut(st, 1, "ok"));
    await waitFor(() => expect(screen.getByText("3 of 6 attached")).toBeInTheDocument());
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md", "README.md"]);
    expect(screen.queryByText(saveError)).not.toBeInTheDocument();
  });

  it("when the latest save fails, ticks, order and totals return to the last saved set and the error shows (AC-30, AC-31)", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.holdPuts = true;
    renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("docs/c.md"));
    await user.click(box("README.md"));
    await act(async () => settlePut(st, 0, "ok")); // saved: [a, c]
    await waitFor(() => expect(st.puts).toHaveLength(2));
    await act(async () => settlePut(st, 1, "fail"));

    expect(await screen.findByText(saveError)).toBeInTheDocument();
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md"]);
    expect(rowOrder().slice(0, 2)).toEqual(["docs/a.md", "docs/c.md"]);
    expect(screen.getByText("2 of 6 attached")).toBeInTheDocument();
    expect(screen.getByText(/gets ≈ 60 tokens/)).toBeInTheDocument();
  });

  it("a single failed save returns the ticks and the total to the saved set and shows the error (AC-30, AC-31)", async () => {
    const user = userEvent.setup();
    st.sets["skill:sk1:r1"] = ["docs/a.md"];
    st.holdPuts = true;
    renderWithProviders(<ContextTab owner={SK1} />);
    await ready();

    await user.click(box("specs/b.md"));
    expect(screen.getByText("Attached documents: ≈ 100 tokens.")).toBeInTheDocument();
    await act(async () => settlePut(st, 0, "fail"));

    expect(await screen.findByText(saveError)).toBeInTheDocument();
    expect(ticked()).toEqual(["docs/a.md"]);
    expect(screen.getByText("Attached documents: ≈ 40 tokens.")).toBeInTheDocument();
    expect(screen.getByText("1 attached")).toBeInTheDocument();
  });
});

describe("ContextTab · refetches", () => {
  const owner = { kind: "agent" as const, id: "ag1" };

  it("a background refetch that finishes during a pending save does not overwrite the draft", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.holdPuts = true;
    const { qc } = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("docs/c.md"));
    void qc.invalidateQueries({ queryKey: contextKeys.set(owner, "r1") }); // answers with the old set
    await waitFor(() => expect(api.get.mock.calls.filter(([u]) => String(u).startsWith("/agents/ag1/context")).length).toBe(2));
    await act(async () => void (await Promise.resolve()));

    expect(ticked()).toEqual(["docs/a.md", "docs/c.md"]);
    await act(async () => settlePut(st, 0, "ok"));
    await waitFor(() => expect(qc.getQueryData<{ items: { path: string }[] }>(contextKeys.set(owner, "r1"))!.items.map((i) => i.path)).toEqual(["docs/a.md", "docs/c.md"]));
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md"]);
  });

  it("an old refetch result that arrives after the save succeeded does not overwrite the saved set", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    const { qc } = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();
    st.holdPuts = true;
    st.holdSetGets = true;

    await user.click(box("docs/c.md"));
    void qc.invalidateQueries({ queryKey: contextKeys.set(owner, "r1") });
    await waitFor(() => expect(st.setGets).toHaveLength(1));

    await act(async () => settlePut(st, 0, "ok"));
    await waitFor(() => expect(qc.getQueryData<{ items: { path: string }[] }>(contextKeys.set(owner, "r1"))!.items.map((i) => i.path)).toEqual(["docs/a.md", "docs/c.md"]));
    // the refetch started before the save now answers with the set from before it
    await act(async () => settleSetGet(st, 0, "r1", ["docs/a.md"]));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));

    expect(qc.getQueryData<{ items: { path: string }[] }>(contextKeys.set(owner, "r1"))!.items.map((i) => i.path)).toEqual(["docs/a.md", "docs/c.md"]);
    expect(ticked()).toEqual(["docs/a.md", "docs/c.md"]);
  });

  it("a failed background refetch keeps the loaded content and shows no error", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    const { qc } = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    st.failGet["/repos/r1/context"] = new Error("boom");
    st.failGet["/agents/ag1/context"] = new Error("boom");
    await act(async () => {
      await qc.invalidateQueries({ queryKey: contextKeys.all });
    });
    await waitFor(() => expect(api.get.mock.calls.filter(([u]) => String(u) === "/repos/r1/context").length).toBe(2));

    expect(rowOrder()).toHaveLength(6);
    expect(ticked()).toEqual(["docs/a.md"]);
    expect(screen.queryByText("Couldn’t load the documents or the document set.")).not.toBeInTheDocument();
  });
});

describe("ContextTab · switching agent or repository", () => {
  it("shows the documents and the set of the new repository (AC-44)", async () => {
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.sets["agent:ag1:r2"] = ["guide/setup.md"];
    const view = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    useRepo(REPO_2);
    view.rerender(<ContextTab owner={AG1} />);
    await screen.findByRole("checkbox", { name: "guide/setup.md" });

    expect(rowOrder()).toEqual(["guide/setup.md", "only-in-shop.md"]);
    expect(ticked()).toEqual(["guide/setup.md"]);
    expect(screen.getByText("acme/shop")).toBeInTheDocument();
    expect(screen.queryByText("docs/a.md")).not.toBeInTheDocument();
  });

  it("carries no filter, draft or pending save from one agent to the next", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.sets["agent:ag2:r1"] = ["README.md"];
    st.holdPuts = true;
    const view = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.type(screen.getByRole("textbox", { name: "Filter documents…" }), "docs");
    await user.click(box("docs/c.md")); // pending save of agent 1
    view.rerender(<ContextTab owner={AG2} />);
    await screen.findByRole("checkbox", { name: "README.md" });

    expect(screen.getByRole("textbox", { name: "Filter documents…" })).toHaveValue("");
    expect(rowOrder()).toHaveLength(6);
    expect(ticked()).toEqual(["README.md"]);
    expect(screen.getByText("1 of 6 attached")).toBeInTheDocument();

    await act(async () => settlePut(st, 0, "ok")); // agent 1's save finishes late
    expect(ticked()).toEqual(["README.md"]);
    expect(screen.getByText("1 of 6 attached")).toBeInTheDocument();
  });

  it("shows no save error of the previous agent, whether it failed before or after the switch", async () => {
    const user = userEvent.setup();
    st.sets["agent:ag1:r1"] = ["docs/a.md"];
    st.sets["agent:ag2:r1"] = ["README.md"];
    st.holdPuts = true;
    const view = renderWithProviders(<ContextTab owner={AG1} />);
    await ready();

    await user.click(box("docs/c.md"));
    await act(async () => settlePut(st, 0, "fail"));
    expect(await screen.findByText(saveError)).toBeInTheDocument();

    view.rerender(<ContextTab owner={AG2} />);
    await screen.findByRole("checkbox", { name: "README.md" });
    expect(screen.queryByText(saveError)).not.toBeInTheDocument();

    // agent 2 saves, then goes back to agent 1 whose later save fails after the switch
    view.rerender(<ContextTab owner={AG1} />);
    await ready();
    await user.click(box("docs/c.md"));
    view.rerender(<ContextTab owner={AG2} />);
    await screen.findByRole("checkbox", { name: "README.md" });
    await act(async () => settlePut(st, 1, "fail"));
    await advance0();
    expect(screen.queryByText(saveError)).not.toBeInTheDocument();
    expect(ticked()).toEqual(["README.md"]);
  });
});

const advance0 = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));

describe("ContextTab · loading and failures of the data (AC-45, AC-46)", () => {
  it.each([
    ["the document list", "/repos/r1/context"],
    ["the document set", "/agents/ag1/context"],
  ])("shows an error with Retry when %s cannot be loaded, and recovers on Retry", async (_name, prefix) => {
    const user = userEvent.setup();
    st.failGet[prefix] = new Error("down");
    renderWithProviders(<ContextTab owner={AG1} />);

    expect(await screen.findByText("Couldn’t load the documents or the document set.")).toBeInTheDocument();
    expect(screen.queryAllByTestId("context-row")).toHaveLength(0);

    delete st.failGet[prefix];
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await ready();
    expect(screen.queryByText("Couldn’t load the documents or the document set.")).not.toBeInTheDocument();
  });

  it("tells apart repositories still loading, failed to load, and loaded but empty", async () => {
    const user = userEvent.setup();
    useRepo(null);
    const noRepo = "No repository yet";
    const failed = "Couldn’t load the repositories.";

    // pending
    api.get.mockImplementation(() => new Promise(() => {}));
    const pending = renderWithProviders(<ContextTab owner={AG1} />);
    expect(pending.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(noRepo)).not.toBeInTheDocument();
    expect(screen.queryByText(failed)).not.toBeInTheDocument();
    pending.unmount();

    // failed
    api.get.mockReset();
    api.get.mockRejectedValue(new Error("down"));
    const bad = renderWithProviders(<ContextTab owner={AG1} />);
    expect(await screen.findByText(failed)).toBeInTheDocument();
    expect(screen.queryByText(noRepo)).not.toBeInTheDocument();
    expect(bad.container.querySelector('[aria-busy="true"]')).toBeNull();
    const before = api.get.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(before));
    bad.unmount();

    // loaded, no repositories
    api.get.mockReset();
    installBackend(api, st);
    st.repos = [];
    renderWithProviders(<ContextTab owner={AG1} />);
    expect(await screen.findByText(noRepo)).toBeInTheDocument();
    expect(screen.queryByText(failed)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add a repository" }));
    expect(push).toHaveBeenCalledWith("/");
  });
});
