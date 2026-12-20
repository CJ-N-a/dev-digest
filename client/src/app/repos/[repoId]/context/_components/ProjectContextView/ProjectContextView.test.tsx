import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { contextKeys } from "@/lib/hooks/context";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import { ApiError } from "@/lib/api";
import { ProjectContextView } from "./ProjectContextView";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});
beforeEach(() => Object.values(api).forEach((fn) => fn.mockReset()));

type Doc = { path: string; label: "specs" | "docs" | "insights" | null; tokens: number | null; status: "ok" | "missing" | "too_large" | "unreadable"; used_by_agents: number };
const d = (path: string, tokens: number | null, over: Partial<Doc> = {}): Doc => ({
  path,
  label: null,
  tokens,
  status: "ok",
  used_by_agents: 0,
  ...over,
});

const DOCS = [
  d("a/README.md", 100, { label: "docs", used_by_agents: 3 }),
  d("b/README.md", 50, { label: "specs", used_by_agents: 1 }),
  d("notes.md", 150),
];
const LIST = { documents: DOCS, total_tokens: 300 };
const TEXTS: Record<string, string> = {
  "a/README.md": "# Alpha title\n\nalpha text",
  "b/README.md": "# Beta title\n\nbeta text",
  "notes.md": "# Notes title\n\nnotes text",
};

/** Answer the list and text endpoints; per-call overrides go through `over`. */
function serve(list: unknown = LIST, over: (url: string) => unknown = () => undefined) {
  api.get.mockImplementation(async (url: string) => {
    const o = over(url);
    if (o !== undefined) {
      if (o instanceof Error) throw o;
      return o;
    }
    const m = url.match(/^\/repos\/r1\/context\/document\?path=(.*)$/);
    if (m) {
      const path = decodeURIComponent(m[1]!);
      return { path, text: TEXTS[path] ?? "" };
    }
    if (url === "/repos/r1/context") {
      if (list instanceof Error) throw list;
      return list;
    }
    throw new Error(`unexpected GET ${url}`);
  });
}
const render = () => renderWithProviders(<ProjectContextView repoId="r1" repoName="acme/blog" />);
const listCalls = () => api.get.mock.calls.filter(([u]) => u === "/repos/r1/context").length;
const pane = (path: string) => screen.getByRole("region", { name: path });

describe("ProjectContextView · reading documents", () => {
  it("lists every document with name and folder, selects the first and shows its text, tokens, usage and the totals (AC-5 to AC-10, AC-80)", async () => {
    serve();
    render();

    const list = await screen.findByRole("list", { name: "Documents" });
    // two README.md files are told apart by their folder
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(within(buttons[0]!).getByText("README.md")).toBeInTheDocument();
    expect(within(buttons[0]!).getByText("a")).toBeInTheDocument();
    expect(within(buttons[1]!).getByText("README.md")).toBeInTheDocument();
    expect(within(buttons[1]!).getByText("b")).toBeInTheDocument();

    // first document selected
    expect(buttons[0]).toHaveAttribute("aria-current", "true");
    expect(buttons[1]).not.toHaveAttribute("aria-current");
    const first = pane("a/README.md");
    expect(await within(first).findByRole("heading", { name: "Alpha title" })).toBeInTheDocument();
    expect(within(first).getByText("≈ 100 tokens")).toBeInTheDocument();
    expect(within(first).getByText("Used by 3 agents")).toBeInTheDocument();

    // summary under the list: the exact form
    expect(screen.getByText("3 files · ≈ 300 tokens total")).toBeInTheDocument();
  });

  it("shows the name and the rendered text of the document the user selects, requesting it by encoded path (AC-7)", async () => {
    serve();
    render();
    await screen.findByRole("list", { name: "Documents" });

    fireEvent.click(within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button")[1]!);

    const second = await screen.findByRole("region", { name: "b/README.md" });
    expect(within(second).getByRole("heading", { level: 2, name: "README.md" })).toBeInTheDocument();
    expect(await within(second).findByRole("heading", { name: "Beta title" })).toBeInTheDocument();
    expect(within(second).getByText("Used by 1 agent")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(`/repos/r1/context/document?path=${encodeURIComponent("b/README.md")}`);
  });

  it("offers no control that creates, uploads, moves, deletes or changes a document (AC-11)", async () => {
    serve();
    render();
    await screen.findByRole("heading", { name: "Alpha title" });

    const names = screen.getAllByRole("button").map((b) => b.textContent?.trim());
    // only the resync button and the three selectable rows
    expect(names).toHaveLength(4);
    expect(names.filter((n) => /Resync/.test(n!))).toHaveLength(1);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /delete|upload|create|add|edit|rename|save/i })).toBeNull();
  });

  it("shows a markdown image as text and loads no image (AC-20)", async () => {
    TEXTS["notes.md"] = "before ![diagram](https://evil.example/x.png) after";
    serve({ documents: [d("notes.md", 12)], total_tokens: 12 });
    render();

    expect(await screen.findByText(/\[image: diagram\]/)).toHaveTextContent("[image: diagram] (https://evil.example/x.png)");
    expect(screen.queryByRole("img")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    TEXTS["notes.md"] = "# Notes title\n\nnotes text";
  });

  it("shows the status instead of the text for a document that is not ok, without a text request (plan step 11)", async () => {
    serve({
      documents: [d("big.md", null, { status: "too_large" }), d("ok.md", 4)],
      total_tokens: 4,
    });
    render();

    const big = await screen.findByRole("region", { name: "big.md" });
    expect(within(big).getByText("This file is larger than 2 MB and cannot be shown or sent to a run.")).toBeInTheDocument();
    expect(api.get.mock.calls.some(([u]) => String(u).includes("/context/document"))).toBe(false);
  });
});

describe("ProjectContextView · states", () => {
  it("shows placeholder rows while the list loads (AC-15)", () => {
    api.get.mockImplementation(() => new Promise(() => {}));
    const { container } = render();

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole("list", { name: "Documents" })).toBeNull();
    expect(screen.queryByText("No documents found")).toBeNull();
  });

  it("names the listed files in the empty state (AC-16)", async () => {
    serve({ documents: [], total_tokens: 0 });
    render();

    expect(await screen.findByText("No documents found")).toBeInTheDocument();
    expect(screen.getByText(/Every Markdown file \(\.md\) in the local copy is listed, except files inside node_modules/)).toBeInTheDocument();
  });

  it("says the repository is not cloned yet, by error code, and Retry reloads the list (AC-17)", async () => {
    serve(new ApiError("Repository has no local copy", 409, "repo_not_cloned"));
    render();

    expect(await screen.findByText("Repository not cloned yet")).toBeInTheDocument();
    serve();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Documents" })).toBeInTheDocument();
    expect(screen.queryByText("Repository not cloned yet")).toBeNull();
  });

  it("does not treat another error as 'not cloned' even when its message says so (AC-17, AC-18)", async () => {
    serve(new ApiError("repo_not_cloned: not cloned yet", 500, "internal"));
    render();

    expect(await screen.findByText("Couldn’t load documents")).toBeInTheDocument();
    expect(screen.queryByText("Repository not cloned yet")).toBeNull();
  });

  it("shows an error with Retry when the list cannot be loaded (AC-18)", async () => {
    serve(new ApiError("Database is down", 500, "internal"));
    render();

    expect(await screen.findByText("Couldn’t load documents")).toBeInTheDocument();
    expect(screen.getByText("Database is down")).toBeInTheDocument();
    serve();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Documents" })).toBeInTheDocument();
  });

  it("shows a text error with Retry in the pane and keeps the list usable (AC-19)", async () => {
    let failA = true;
    serve(LIST, (url) =>
      failA && url.includes(encodeURIComponent("a/README.md")) ? new ApiError("cannot read file", 422, "unreadable") : undefined,
    );
    render();

    const first = await screen.findByRole("region", { name: "a/README.md" });
    expect(await within(first).findByText("Couldn’t load the document")).toBeInTheDocument();
    expect(within(first).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    // the list still works
    fireEvent.click(within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button")[2]!);
    expect(await screen.findByRole("heading", { name: "Notes title" })).toBeInTheDocument();
    // and Retry works once the file can be read
    fireEvent.click(within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button")[0]!);
    failA = false;
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Alpha title" })).toBeInTheDocument();
  });

  it("keeps the loaded list and text when a background re-read fails (plan step 12)", async () => {
    serve();
    const { qc } = render();
    await screen.findByRole("heading", { name: "Alpha title" });

    serve(new ApiError("down", 500, "internal"), () => new ApiError("down", 500, "internal"));
    await act(async () => {
      await qc.invalidateQueries({ queryKey: contextKeys.all });
    });
    await waitFor(() => expect(listCalls()).toBeGreaterThan(1));

    expect(screen.getByRole("list", { name: "Documents" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Alpha title" })).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load documents")).toBeNull();
    expect(screen.queryByText("Couldn’t load the document")).toBeNull();
  });

  it("selects the first document when the selected one is gone after a re-read (plan step 11)", async () => {
    serve();
    const { qc } = render();
    await screen.findByRole("list", { name: "Documents" });
    fireEvent.click(within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button")[2]!);
    await screen.findByRole("region", { name: "notes.md" });

    serve({ documents: DOCS.slice(0, 2), total_tokens: 150 });
    await act(async () => {
      await qc.invalidateQueries({ queryKey: contextKeys.list("r1") });
    });

    expect(await screen.findByRole("region", { name: "a/README.md" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "notes.md" })).toBeNull();
  });
});

describe("ProjectContextView · resync", () => {
  it("requests a resync and shows that it started (AC-12, AC-77)", async () => {
    serve();
    api.post.mockResolvedValue({ status: "queued" });
    render();
    await screen.findByRole("list", { name: "Documents" });

    fireEvent.click(screen.getByRole("button", { name: "Resync" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/repos/r1/resync"));
    expect(await screen.findByText(/Resync started/)).toBeInTheDocument();
    expect(screen.queryByText(/Resync failed/)).toBeNull();
  });

  it("re-reads the list every 5 seconds, 12 times in 60 seconds, then never again (AC-13)", async () => {
    serve();
    api.post.mockResolvedValue({ status: "queued" });
    render();
    await screen.findByRole("list", { name: "Documents" });
    const before = listCalls();

    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resync" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listCalls()).toBe(before);

    await act(async () => void (await vi.advanceTimersByTimeAsync(4999)));
    expect(listCalls()).toBe(before);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(listCalls()).toBe(before + 1);

    await act(async () => void (await vi.advanceTimersByTimeAsync(55_000)));
    expect(listCalls()).toBe(before + 12);
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(listCalls()).toBe(before + 12);
  });

  it("shows an error and keeps the list when the resync request fails (AC-14)", async () => {
    serve();
    api.post.mockRejectedValue(new ApiError("boom", 500, "internal"));
    render();
    await screen.findByRole("list", { name: "Documents" });

    fireEvent.click(screen.getByRole("button", { name: "Resync" }));

    expect(await screen.findByText(/Resync failed/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Documents" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByText(/Resync started/)).toBeNull();
  });

  it("treats an accepted answer with degraded: true as a failure and does not poll (A2, AC-14)", async () => {
    serve();
    api.post.mockResolvedValue({ status: "queued", degraded: true });
    render();
    await screen.findByRole("list", { name: "Documents" });
    const before = listCalls();

    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resync" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(/Resync failed/)).toBeInTheDocument();
    expect(screen.queryByText(/Resync started/)).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(65_000)));
    expect(listCalls()).toBe(before);
    expect(screen.getByRole("list", { name: "Documents" })).toBeInTheDocument();
  });

  it("a second click restarts the count and unmounting stops the re-reads", async () => {
    serve();
    api.post.mockResolvedValue({ status: "queued" });
    const view = render();
    await screen.findByRole("list", { name: "Documents" });
    const before = listCalls();

    vi.useFakeTimers();
    const click = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Resync" }));
        await vi.advanceTimersByTimeAsync(0);
      });
    await click();
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000))); // 6 re-reads
    await click(); // restart: 12 more
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(listCalls()).toBe(before + 6 + 12);

    await click();
    view.unmount();
    const afterUnmount = listCalls();
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(listCalls()).toBe(afterUnmount);
  });
});
