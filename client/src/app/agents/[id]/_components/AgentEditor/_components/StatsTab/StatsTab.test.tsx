import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { metrics, NO_RUNS } from "@/test/fixtures/agent-performance";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/agents/a1",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));
import { StatsTab } from "./StatsTab";

afterEach(cleanup);
beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  nav.replace.mockReset();
  nav.search = "tab=stats&period=1d";
});

const answer = (m = metrics()) =>
  api.get.mockResolvedValue({ period: { from: "", to: "" }, agent_id: "a1", agent_name: "A", metrics: m });
const card = (label: string) => screen.findByRole("group", { name: label });

describe("StatsTab", () => {
  it("shows the numbers of the agent for the period in the address", async () => {
    answer(metrics({ accepted: 18, dismissed: 3, undecided: 4 }));
    renderWithProviders(<StatsTab agentId="a1" />);
    expect(await card("Runs")).toHaveTextContent("2All statuses, the last 24 hours");
    expect(api.get).toHaveBeenCalledWith("/agents/a1/stats?period=1d");
    expect(await card("Accept rate")).toHaveTextContent("86%18 of 21 decisions");
    expect(await card("Total cost")).toHaveTextContent("$0.0200Estimated by DevDigest");
    expect(await card("Avg cost")).toHaveTextContent("$0.01");
    expect(await card("Avg duration")).toHaveTextContent("12.3s");
    expect(await card("Findings")).toHaveTextContent("Accepted18Dismissed3Undecided4");
    expect(await card("Findings by severity")).toHaveTextContent("Critical1Warning2Suggestion3");
    expect(screen.getByText(/No billing data is connected/)).toBeInTheDocument();
  });

  it("marks a small sample", async () => {
    answer(metrics({ accepted: 1, dismissed: 1 }));
    renderWithProviders(<StatsTab agentId="a1" />);
    expect(await card("Accept rate")).toHaveTextContent("50%small sample1 of 2 decisions");
  });

  it("keeps the tab in the address when the period changes", async () => {
    answer();
    renderWithProviders(<StatsTab agentId="a1" />);
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    expect(nav.replace).toHaveBeenCalledWith("/agents/a1?tab=stats&period=30d", { scroll: false });
  });

  it("names the period when the agent has no runs", async () => {
    answer(NO_RUNS);
    renderWithProviders(<StatsTab agentId="a1" />);
    expect(await screen.findByText("No runs in the last 24 hours")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Runs" })).toBeNull();
  });

  it("shows no numbers while loading or after an error", async () => {
    let fail!: (e: Error) => void;
    api.get.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    renderWithProviders(<StatsTab agentId="a1" />);
    expect(screen.getByRole("region", { name: "Loading stats" }).textContent).toBe("");
    fail(new Error("down"));
    expect(await screen.findByText("Could not load the stats of this agent.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Runs" })).toBeNull();
  });
});
