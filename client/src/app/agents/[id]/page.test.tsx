import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "ag1" }),
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const AGENT = {
  id: "ag1",
  name: "Security Reviewer",
  provider: "openai",
  model: "gpt-4.1",
  enabled: true,
  strategy: "single-pass",
} as unknown as Agent;

vi.mock("@/lib/hooks/agents", () => ({
  useAgents: () => ({ data: [] }),
  useAgent: () => ({ data: AGENT, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useUpdateAgent: () => ({ mutate: vi.fn() }),
}));
// Shell and editor are collaborators here: the page's job is to pick the tab from ?tab=.
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("./_components/AgentEditor", () => ({
  AgentEditor: ({ tab }: { tab: string }) => <div data-testid="editor-tab">{tab}</div>,
}));
vi.mock("../_components/AgentCard", () => ({ AgentCard: () => null }));

import AgentEditorPage from "./page";

beforeEach(() => {
  nav.search = "";
});
afterEach(cleanup);

describe("agent page ?tab= (AC-21)", () => {
  it.each([
    ["context", "context"],
    ["skills", "skills"],
    ["config", "config"],
    ["nonsense", "config"],
    ["", "config"],
  ])("?tab=%s opens the %s tab", (raw, expected) => {
    nav.search = raw ? `tab=${raw}` : "";
    render(<AgentEditorPage />);
    expect(screen.getByTestId("editor-tab")).toHaveTextContent(expected);
  });
});
