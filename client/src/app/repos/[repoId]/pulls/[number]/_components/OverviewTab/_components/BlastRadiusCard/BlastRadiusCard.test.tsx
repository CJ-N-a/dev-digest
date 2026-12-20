import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import type { BlastRadiusResponse } from "@devdigest/shared";
import { BlastRadiusCard } from "./BlastRadiusCard";

afterEach(cleanup);

const BLAST: BlastRadiusResponse = {
  changed_symbols: [
    { name: "alpha", file: "src/lib.ts", kind: "function" },
    { name: "formatLine", file: "src/lib.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "alpha",
      callers: [
        { name: "publicRouter", file: "src/api/public/index.ts", line: 23 },
        { name: "other", file: "src/b.ts", line: 4 },
      ],
      endpoints_affected: ["GET /api/public/items"],
      crons_affected: ["reset-buckets"],
    },
  ],
  summary: "s",
  degraded: false,
  reason: null,
  repo_full_name: "acme/api",
  head_sha: "abc123",
  caller_facts: { "src/api/public/index.ts": { endpoints: ["GET /api/public/items"], crons: ["reset-buckets"] } },
};

function serve(blast: BlastRadiusResponse | Error | Promise<never>) {
  api.get.mockImplementation((url: string) => {
    if (url !== "/pulls/p1/blast") return Promise.reject(new Error(`unexpected ${url}`));
    return blast instanceof Error ? Promise.reject(blast) : Promise.resolve(blast);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ status: "queued" });
});

describe("BlastRadiusCard", () => {
  it("renders stats, callers with GitHub links, chips, quiet symbols; collapses; switches to graph", async () => {
    serve(BLAST);
    renderWithProviders(<BlastRadiusCard prId="p1" repoId="r1" />);
    const header = await screen.findByRole("button", { name: /alpha/ });
    // stat row: 2 symbols · 2 callers · 1 endpoint · 1 cron
    for (const [n, label] of [["2", "symbols"], ["2", "callers"], ["1", "endpoints"], ["1", "cron/jobs"]]) {
      expect(screen.getAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === `${n}${label}`).length).toBeGreaterThan(0);
    }
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(header).toHaveTextContent("function");
    expect(header).toHaveTextContent("2 callers");
    const link = screen.getByRole("link", { name: "src/api/public/index.ts:23" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/blob/abc123/src/api/public/index.ts#L23");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(within(screen.getByRole("group", { name: "Endpoints affected" })).getByText("GET /api/public/items")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Cron / jobs affected" })).getByText("reset-buckets")).toBeInTheDocument();
    expect(screen.getByText("No downstream callers: formatLine")).toBeInTheDocument();

    fireEvent.click(header);
    expect(screen.queryByRole("link", { name: /index.ts:23/ })).not.toBeInTheDocument();

    const graphBtn = screen.getByRole("button", { name: "graph" });
    fireEvent.click(graphBtn);
    expect(graphBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.getByText("endpoints affected")).toBeInTheDocument();
  });

  it("shows the empty text without a degraded banner (and graph.empty in graph view)", async () => {
    serve({ ...BLAST, downstream: [], caller_facts: {} });
    renderWithProviders(<BlastRadiusCard prId="p1" repoId="r1" />);
    expect(await screen.findByText("2 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByText(/Index incomplete/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
  });

  it("degraded: shows the reason, Re-sync posts and refetches", async () => {
    serve({ ...BLAST, degraded: true, reason: "no_data" });
    renderWithProviders(<BlastRadiusCard prId="p1" repoId="r1" />);
    expect(await screen.findByText("Index incomplete — no index yet, callers come from a text search")).toBeInTheDocument();
    const before = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /Re-sync index/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/repos/r1/resync"));
    expect(await screen.findByText(/Re-sync started/)).toBeInTheDocument();
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(before));
  });

  it("shows an error state", async () => {
    serve(new Error("boom"));
    renderWithProviders(<BlastRadiusCard prId="p1" repoId="r1" />);
    expect(await screen.findByText("Couldn't load the blast radius")).toBeInTheDocument();
  });

  it("shows no toggle while loading", () => {
    api.get.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<BlastRadiusCard prId="p1" repoId="r1" />);
    expect(screen.queryByRole("group", { name: "Blast radius view" })).not.toBeInTheDocument();
    expect(screen.queryByText("symbols")).not.toBeInTheDocument();
  });
});
