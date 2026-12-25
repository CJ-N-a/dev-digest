import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { screen, cleanup, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { setupUser } from "@/test/user";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import { ApiError } from "@/lib/api";
import type { BriefInput, PrBriefRecord } from "@devdigest/shared";
import { useBriefBlock } from "../../useBriefBlock";
import { BriefSummary } from "./BriefSummary";

afterEach(cleanup);

const BRIEF: PrBriefRecord = {
  pr_id: "p1",
  summary: "Adds retry to the client.",
  risks: { risks: [] },
  review_focus: [],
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
const input = (kind: BriefInput["kind"], status: BriefInput["status"]): BriefInput => ({ kind, status, ref: null, note: null });

/** The real hook wired to the real block, as OverviewTab does it. */
function Block() {
  const block = useBriefBlock("p1");
  return <BriefSummary {...block} />;
}
const mount = () => renderWithProviders(<Block />);
const posts = () => api.post.mock.calls.filter(([u]) => u === "/pulls/p1/brief");

let saved: PrBriefRecord | null;
let getError: Error | null;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  saved = null;
  getError = null;
  api.get.mockImplementation(async (url: string) => {
    if (url !== "/pulls/p1/brief") throw new Error(`unexpected GET ${url}`);
    if (getError) throw getError;
    return saved;
  });
});

describe("BriefSummary: no saved brief", () => {
  it("AC-2: shows the explanation and a Generate brief button", async () => {
    mount();
    expect(await screen.findByText(/No brief yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate brief" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
  });

  it("AC-3: activating Generate brief requests a generation, and the answer is shown", async () => {
    api.post.mockResolvedValue({ ...BRIEF, summary: "Fresh summary." });
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Generate brief" }));
    expect(api.post).toHaveBeenCalledWith("/pulls/p1/brief");
    expect(await screen.findByText("Fresh summary.")).toBeInTheDocument();
    expect(screen.queryByText(/No brief yet/)).not.toBeInTheDocument();
  });

  it("AC-5: while a generation runs the button is disabled and a second click sends nothing", async () => {
    api.post.mockReturnValue(new Promise(() => {}));
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Generate brief" }));
    const busy = await screen.findByRole("button", { name: /Generating/ });
    expect(busy).toBeDisabled();
    await setupUser().click(busy);
    expect(posts()).toHaveLength(1);
  });

  it("AC-25: a failed generation shows the API message and a Retry button that tries again", async () => {
    api.post.mockRejectedValueOnce(new ApiError("OPENAI_API_KEY is not configured", 500, "config_error"));
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Generate brief" }));
    expect(await screen.findByText("OPENAI_API_KEY is not configured")).toBeInTheDocument();
    api.post.mockResolvedValueOnce({ ...BRIEF, summary: "Second try." });
    await setupUser().click(screen.getByRole("button", { name: "Retry" }));
    expect(posts()).toHaveLength(2);
    expect(await screen.findByText("Second try.")).toBeInTheDocument();
  });
});

describe("BriefSummary: saved brief", () => {
  it("AC-23/AC-6/AC-21: a reload shows the saved summary and a refresh button without any POST", async () => {
    saved = BRIEF;
    mount();
    expect(await screen.findByText("Adds retry to the client.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("AC-22: activating refresh requests a new generation and replaces the summary", async () => {
    saved = BRIEF;
    api.post.mockResolvedValue({ ...BRIEF, summary: "Regenerated." });
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Refresh" }));
    expect(api.post).toHaveBeenCalledWith("/pulls/p1/brief");
    expect(await screen.findByText("Regenerated.")).toBeInTheDocument();
    expect(screen.queryByText("Adds retry to the client.")).not.toBeInTheDocument();
  });

  it("AC-5: while a regeneration runs the refresh button is disabled", async () => {
    saved = BRIEF;
    api.post.mockReturnValue(new Promise(() => {}));
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("button", { name: /Generating/ })).toBeDisabled();
  });

  it("AC-26: a failed regeneration keeps the old summary next to the error", async () => {
    saved = BRIEF;
    api.post.mockRejectedValue(new ApiError("Brief generation failed: provider timed out", 502, "external_service_error"));
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Brief generation failed: provider timed out")).toBeInTheDocument();
    expect(screen.getByText("Adds retry to the client.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("AC-24: a stale brief shows the update note", async () => {
    saved = { ...BRIEF, stale: true };
    mount();
    expect(await screen.findByText("PR updated — refresh the brief")).toBeInTheDocument();
  });

  it("AC-24: a current brief shows no update note", async () => {
    saved = BRIEF;
    mount();
    await screen.findByText("Adds retry to the client.");
    expect(screen.queryByText("PR updated — refresh the brief")).not.toBeInTheDocument();
  });

  it("AC-9: names every missing input in a Missing data line", async () => {
    saved = { ...BRIEF, inputs: [input("title", "ok"), input("intent", "missing"), input("findings", "missing")] };
    mount();
    const line = (await screen.findByText("Missing data:")).parentElement!;
    expect(line).toHaveTextContent("Intent not derived");
    expect(line).toHaveTextContent("No review findings yet");
  });

  it("AC-10: names shortened, out of date and incomplete inputs with their status", async () => {
    saved = {
      ...BRIEF,
      inputs: [input("description", "shortened"), input("intent", "out_of_date"), input("blast", "incomplete")],
    };
    mount();
    const line = (await screen.findByText("Missing data:")).parentElement!;
    expect(line).toHaveTextContent("PR description shortened");
    expect(line).toHaveTextContent("Intent out of date");
    expect(line).toHaveTextContent("Blast radius incomplete");
  });

  it("an input pair without a message uses the fallback text", async () => {
    saved = { ...BRIEF, inputs: [input("title", "shortened")] };
    mount();
    expect(await screen.findByText(/title: shortened/)).toBeInTheDocument();
  });

  it("no Missing data line when every input is ok", async () => {
    saved = { ...BRIEF, inputs: [input("title", "ok"), input("files", "ok")] };
    mount();
    await screen.findByText("Adds retry to the client.");
    expect(screen.queryByText("Missing data:")).not.toBeInTheDocument();
  });

  it("AC-28: the block renders messages, not raw keys", async () => {
    saved = { ...BRIEF, stale: true, inputs: [input("intent", "missing")] };
    mount();
    await screen.findByText("Adds retry to the client.");
    expect(document.body.textContent).not.toMatch(/brief\.|inputs\.|\bmissingData\b/);
  });
});

describe("BriefSummary: load failure", () => {
  it("AC-27: shows an error and a Retry that reads again", async () => {
    getError = new Error("network down");
    mount();
    expect(await screen.findByText("Couldn't load the PR brief")).toBeInTheDocument();
    getError = null;
    saved = BRIEF;
    await setupUser().click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("Adds retry to the client.")).toBeInTheDocument();
    await waitFor(() => expect(api.get.mock.calls.filter(([u]) => u === "/pulls/p1/brief").length).toBe(2));
  });

  it("a failed read with no brief offers Retry and Generate brief together", async () => {
    getError = new Error("stored shape is old");
    mount();
    expect(await screen.findByText("Couldn't load the PR brief")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Generate brief" })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("Generate brief in the error state sends POST and shows the new brief", async () => {
    getError = new Error("stored shape is old");
    api.post.mockResolvedValue({ ...BRIEF, summary: "Replaced brief." });
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Generate brief" }));
    expect(api.post).toHaveBeenCalledWith("/pulls/p1/brief");
    expect(await screen.findByText("Replaced brief.")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the PR brief")).not.toBeInTheDocument();
  });

  it("a failed generation from the error state shows the API message", async () => {
    getError = new Error("stored shape is old");
    api.post.mockRejectedValue(new ApiError("OPENAI_API_KEY is not configured", 500, "config_error"));
    mount();
    await setupUser().click(await screen.findByRole("button", { name: "Generate brief" }));
    expect(await screen.findByText("OPENAI_API_KEY is not configured")).toBeInTheDocument();
  });
});
