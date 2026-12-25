import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { metrics, NO_RUNS, report } from "@/test/fixtures/agent-performance";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/agent-performance",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: (p: { children: React.ReactNode }) => <main>{p.children}</main> }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));
import { AgentPerformanceView } from "./AgentPerformanceView";

afterEach(cleanup);
beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  nav.replace.mockReset();
  nav.search = "";
});

const open = async (data = report()) => {
  api.get.mockResolvedValue(data);
  renderWithProviders(<AgentPerformanceView />);
  await screen.findByRole("table");
};
const card = (label: string) => screen.getByRole("group", { name: label });
const rowOf = (name: string) => screen.getByText(name, { selector: "td span" }).closest("tr")!;
const order = () => ["Good", "Weak", "Lucky", "Idle", "Deleted agents"].sort(
  (a, b) => (rowOf(a).compareDocumentPosition(rowOf(b)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1),
);

describe("AgentPerformanceView", () => {
  it("shows the four cards with denominators, and says that cost is an estimate", async () => {
    await open();
    expect(api.get).toHaveBeenCalledWith("/agents/performance?period=30d");
    expect(card("Total runs")).toHaveTextContent("9All statuses, the last 30 days");
    expect(card("Total cost")).toHaveTextContent("$0.0500");
    expect(card("Total cost")).toHaveTextContent("Estimated by DevDigest");
    expect(card("Total cost")).toHaveTextContent("1 finished run without a known cost is not included");
    expect(card("Total cost")).toHaveTextContent("$0.0100 less than in the previous period");
    expect(card("Avg accept rate")).toHaveTextContent("61%");
    expect(card("Avg accept rate")).toHaveTextContent("22 of 36 decisions");
    expect(card("Most-active agent")).toHaveTextContent("Good");
    expect(card("Most-active agent")).toHaveTextContent("5 runs · 86% accept rate");
    expect(screen.getByText(/No billing data is connected/)).toBeInTheDocument();
  });

  it("marks a small sample, an agent without runs, and deleted agents", async () => {
    await open();
    expect(rowOf("Lucky")).toHaveTextContent("small sample2 of 2 decisions");
    expect(rowOf("Good")).not.toHaveTextContent("small sample");
    expect(rowOf("Idle")).toHaveTextContent("IdleNo runs in this period0————View");
    expect(rowOf("Deleted agents")).toHaveTextContent("0 decisions");
    expect(within(rowOf("Deleted agents")).queryByRole("link")).toBeNull();
  });

  it("opens sorted by accept rate and sorts by another column without a new request", async () => {
    await open();
    expect(order()).toEqual(["Good", "Weak", "Lucky", "Idle", "Deleted agents"]);
    expect(screen.getByRole("columnheader", { name: "Accept rate" })).toHaveAttribute("aria-sort", "descending");

    fireEvent.click(screen.getByRole("button", { name: "Agent" }));
    expect(screen.getByRole("columnheader", { name: "Agent" })).toHaveAttribute("aria-sort", "ascending");
    expect(order()).toEqual(["Good", "Idle", "Lucky", "Weak", "Deleted agents"]);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("shows details in an opened row; every control is a native button or link", async () => {
    await open();
    const toggle = screen.getByRole("button", { name: "Details of Good" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(card("Findings")).toHaveTextContent("Accepted18Dismissed3Undecided4");
    expect(card("Runs by status")).toHaveTextContent("done2");
    expect(card("Total cost (estimated)")).toHaveTextContent("$0.0200");
    expect(screen.queryByRole("button", { name: "Details of Idle" })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("opens Stats of the agent with the same period", async () => {
    nav.search = "from=2026-12-01&to=2026-12-24";
    await open();
    expect(screen.getByRole("link", { name: "View stats of Good" })).toHaveAttribute(
      "href",
      "/agents/id-Good?tab=stats&from=2026-12-01&to=2026-12-24",
    );
  });

  it("lists amounts by agent and by model next to their total", async () => {
    await open();
    expect(card("By agent")).toHaveTextContent("Good$0.0300Deleted agents$0.0200Total $0.0500");
    expect(card("By model")).toHaveTextContent("deepseek/deepseek-v4-flash$0.0500Total $0.0500");
  });

  it("keeps the period in the address and rejects a range that ends before it starts", async () => {
    nav.search = "from=2026-12-01&to=2026-12-24";
    await open();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The end date is before the start date");
    expect(nav.replace).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-10" } });
    expect(nav.replace).toHaveBeenCalledWith("/agent-performance?from=2026-12-01&to=2026-12-10", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "1 day" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/agent-performance?period=1d", { scroll: false });
  });

  it("shows no numbers while loading", () => {
    api.get.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<AgentPerformanceView />);
    const region = screen.getByRole("region", { name: "Loading agent performance" });
    expect(region.textContent).toBe("");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows an error without numbers, and loads again on Retry", async () => {
    api.get.mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByText("Could not load agent performance.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Total runs" })).toBeNull();
    api.get.mockResolvedValue(report());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
  });

  it("shows an empty state that names the period instead of zeros", async () => {
    nav.search = "period=1d";
    api.get.mockResolvedValue(report({ totals: NO_RUNS, most_active: null, cost_by_agent: [], cost_by_model: [] }));
    renderWithProviders(<AgentPerformanceView />);
    expect(await screen.findByText("No agent runs in the last 24 hours")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("group", { name: "Total cost" })).toBeNull();
  });

  it("shows a dash, not zero, when nothing was decided or priced", async () => {
    await open(report({ totals: metrics({ total_cost_usd: null }), cost_change_usd: null, cost_by_agent: [], cost_by_model: [] }));
    expect(card("Total cost")).toHaveTextContent("Total cost—");
    expect(card("Avg accept rate")).toHaveTextContent("Avg accept rate—0 decisions");
    expect(screen.getByText("No run in this period has a known cost.")).toBeInTheDocument();
  });
});
