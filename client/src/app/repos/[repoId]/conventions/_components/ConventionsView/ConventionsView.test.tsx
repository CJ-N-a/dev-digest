import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import { ApiError } from "@/lib/api";
import { ConventionsView } from "./ConventionsView";
import { timeAgo } from "@/lib/time-ago";

afterEach(cleanup);
beforeEach(() => Object.values(api).forEach((fn) => fn.mockReset()));

const item = (id: string, status: "pending" | "accepted" | "rejected") => ({
  id,
  rule: `Rule ${id}`,
  category: "naming",
  evidence_path: "src/a.ts",
  evidence_snippet: "const a = 1;",
  evidence_line_start: 1,
  evidence_line_end: 1,
  evidence_url: null,
  confidence: 0.7,
  accepted: status === "accepted",
  status,
});
const SCAN = { at: new Date().toISOString(), status: "done", sample_files: 12, proposed: 4, dropped: 1, error: null };

describe("ConventionsView", () => {
  it("shows the empty state before the first run and runs extraction", async () => {
    api.get.mockResolvedValue({ items: [], last_scan: null });
    api.post.mockResolvedValue({ items: [item("c1", "pending")], last_scan: SCAN });
    renderWithProviders(<ConventionsView repoId="r1" repoName="acme/blog" />);

    expect(await screen.findByText("No conventions extracted yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Run extraction/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/repos/r1/conventions/extract"));
    expect(await screen.findByText("Rule c1")).toBeInTheDocument();
    expect(screen.getByText(/Detected from 12 sample files/)).toBeInTheDocument();
  });

  it("header counts accepted and enables Create skill only when something is accepted", async () => {
    api.get.mockResolvedValue({ items: [item("c1", "pending"), item("c2", "rejected")], last_scan: SCAN });
    api.patch.mockResolvedValue(item("c1", "accepted"));
    renderWithProviders(<ConventionsView repoId="r1" repoName="acme/blog" />);

    expect(await screen.findByTestId("accepted-count")).toHaveTextContent("0 of 2 accepted");
    expect(screen.getByRole("button", { name: /Create skill/ })).toBeDisabled();

    fireEvent.click(screen.getAllByRole("button", { name: "Accept" })[0]!);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/repos/r1/conventions/c1", { status: "accepted" }));
    await waitFor(() => expect(screen.getByTestId("accepted-count")).toHaveTextContent("1 of 2 accepted"));
    expect(screen.getByRole("button", { name: /Create skill/ })).toBeEnabled();
  });

  it("builds a skill from a selected subset of accepted conventions (several skills per repo)", async () => {
    api.get.mockResolvedValue({ items: [item("c1", "accepted"), item("c2", "accepted"), item("c3", "rejected")], last_scan: SCAN });
    api.post.mockResolvedValue({ name: "repo-conventions", description: "d", body: "b", enabled: false, convention_ids: ["c2"] });
    renderWithProviders(<ConventionsView repoId="r1" repoName="acme/blog" />);

    const boxes = await screen.findAllByRole("checkbox", { name: "Include in skill" });
    expect(boxes).toHaveLength(2); // only accepted cards are selectable
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByRole("button", { name: /Create skill \(1 selected\)/ }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/repos/r1/conventions/skill-draft", { convention_ids: ["c2"] }),
    );
  });

  it("shows a clear error when extraction fails", async () => {
    api.get.mockResolvedValue({ items: [], last_scan: null });
    api.post.mockRejectedValue(new ApiError("repo", 409, "repo_not_indexed"));
    renderWithProviders(<ConventionsView repoId="r1" repoName="acme/blog" />);
    fireEvent.click(await screen.findByRole("button", { name: /Run extraction/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Extraction failed.*not cloned or indexed yet/);
  });

  it("shows a failed last scan after a reload", async () => {
    api.get.mockResolvedValue({ items: [], last_scan: { ...SCAN, status: "failed", error: "model exploded" } });
    renderWithProviders(<ConventionsView repoId="r1" repoName="acme/blog" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("model exploded");
  });
});

describe("timeAgo", () => {
  it("formats minutes / hours and 'just now'", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    expect(timeAgo("2026-11-28T11:41:00Z", now)).toBe("19m ago");
    expect(timeAgo("2026-11-28T10:00:00Z", now)).toBe("2h ago");
    expect(timeAgo("2026-11-28T11:59:50Z", now)).toBe("just now");
  });
});
