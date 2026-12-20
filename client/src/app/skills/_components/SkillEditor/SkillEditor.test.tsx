import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";
import { SKILL } from "@/test/fixtures/skills";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

// The Context tab's own behaviour is covered in ContextTab.test.tsx; here only the wiring is checked.
vi.mock("@/components/project-context/ContextTab", () => ({
  ContextTab: (p: { owner: { kind: string; id: string }; strategy?: string }) => (
    <div data-testid="context-tab">{`${p.owner.kind}:${p.owner.id}:${String(p.strategy)}`}</div>
  ),
}));

import { SkillEditor } from "./SkillEditor";

afterEach(cleanup);
beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.get.mockResolvedValue([]);
});

const tabBar = () => screen.getByRole("button", { name: "Config" }).parentElement!;

describe("SkillEditor · Context tab (AC-22, AC-47)", () => {
  it("places the Context tab right after Config and opens it for this skill, without a strategy", () => {
    const onTab = vi.fn();
    renderWithProviders(<SkillEditor skill={SKILL} tab="context" onTab={onTab} />);

    const names = within(tabBar()).getAllByRole("button").map((b) => b.textContent);
    expect(names.slice(0, 3)).toEqual(["Config", "Context", "Preview"]);
    expect(screen.getByTestId("context-tab")).toHaveTextContent(`skill:${SKILL.id}:undefined`);

    fireEvent.click(within(tabBar()).getByRole("button", { name: "Preview" }));
    expect(onTab).toHaveBeenCalledWith("preview");
  });

  it("keeps the Context tab disabled for a skill that has not been saved yet, and shows no context", () => {
    const onTab = vi.fn();
    renderWithProviders(<SkillEditor tab="context" onTab={onTab} />);

    const context = within(tabBar()).getByRole("button", { name: "Context" });
    expect(context).toBeDisabled();
    fireEvent.click(context);
    expect(onTab).not.toHaveBeenCalled();
    expect(screen.queryByTestId("context-tab")).toBeNull();
  });
});
