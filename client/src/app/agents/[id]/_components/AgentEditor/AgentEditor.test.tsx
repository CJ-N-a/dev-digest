import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../messages/en/agents.json";
import { ToastProvider } from "@/lib/toast";

// Mock the data hooks so the editor renders without a network/query client.
vi.mock("@/lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useProviderModels: () => ({ data: [{ id: "gpt-4.1", provider: "openai" }] }),
}));

// The Context tab's own behaviour is covered in ContextTab.test.tsx; here only the wiring is checked.
vi.mock("@/components/project-context/ContextTab", () => ({
  ContextTab: (p: { owner: { kind: string; id: string }; strategy?: string }) => (
    <div data-testid="context-tab">{`${p.owner.kind}:${p.owner.id}:${p.strategy}`}</div>
  ),
}));

import { AgentEditor } from "./AgentEditor";

afterEach(cleanup);

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });

  it("has the Context tab right after the Skills tab (AC-21)", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    const bar = screen.getByRole("button", { name: "Context" }).parentElement!;
    expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual(["Config", "Skills", "Context", "Stats"]);
  });

  it("opens the Context tab for this agent with its review strategy, and switches to it on click (AC-21)", () => {
    const onTab = vi.fn();
    renderWithIntl(<AgentEditor agent={{ ...AGENT, strategy: "map-reduce" }} tab="context" onTab={onTab} />);
    expect(screen.getByTestId("context-tab")).toHaveTextContent("agent:ag1:map-reduce");
    expect(screen.queryByText("Save agent")).not.toBeInTheDocument();

    cleanup();
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={onTab} />);
    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(onTab).toHaveBeenCalledWith("context");
  });
});
