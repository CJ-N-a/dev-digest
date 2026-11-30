import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { ConventionItem } from "@devdigest/shared";
import { renderWithProviders } from "@/test/render-with-providers";
import { ConventionCard } from "./ConventionCard";

afterEach(cleanup);

const ITEM: ConventionItem = {
  id: "c1",
  rule: "HTTP access goes through the shared axios instance",
  category: "api layer",
  evidence_path: "client/src/api/index.js",
  evidence_snippet: "export { default as axios } from './axiosConfig'",
  evidence_line_start: 3,
  evidence_line_end: 5,
  evidence_url: "https://github.com/acme/blog/blob/main/client/src/api/index.js#L3-L5",
  confidence: 0.5,
  accepted: false,
  status: "pending",
};

const renderCard = (over: Partial<ConventionItem> = {}) => {
  const onChange = vi.fn();
  renderWithProviders(<ConventionCard item={{ ...ITEM, ...over }} onChange={onChange} />);
  return onChange;
};

describe("ConventionCard", () => {
  it("shows rule, category, evidence link with lines, snippet and confidence", () => {
    renderCard();
    expect(screen.getByText(ITEM.rule)).toBeInTheDocument();
    expect(screen.getByText("api layer")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "client/src/api/index.js:3-5" });
    expect(link).toHaveAttribute("href", ITEM.evidence_url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText(ITEM.evidence_snippet)).toBeInTheDocument();
    expect(screen.getByText("50% confidence")).toBeInTheDocument();
    expect(screen.queryByText("Accepted")).not.toBeInTheDocument();
  });

  it("accept / reject send the status, and clicking the active one resets to pending", () => {
    const onChange = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onChange).toHaveBeenLastCalledWith({ status: "accepted" });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onChange).toHaveBeenLastCalledWith({ status: "rejected" });
    cleanup();

    const onAccepted = renderCard({ status: "accepted", accepted: true });
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAccepted).toHaveBeenLastCalledWith({ status: "pending" });
  });

  it("marks a rejected card", () => {
    renderCard({ status: "rejected" });
    expect(screen.getByText("Rejected")).toBeInTheDocument();
    expect(screen.getByTestId("convention-card")).toHaveAttribute("data-status", "rejected");
  });

  it("edits the rule inline and saves only a changed, non-empty rule", () => {
    const onChange = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Edit rule" }));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "  Use the shared axios instance only  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledWith({ rule: "Use the shared axios instance only" });

    fireEvent.click(screen.getByRole("button", { name: "Edit rule" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
