import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render-with-providers";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

import { ApiError } from "@/lib/api";
import { CreateSkillModal } from "./CreateSkillModal";

afterEach(cleanup);
beforeEach(() => Object.values(api).forEach((fn) => fn.mockReset()));

const DRAFT = {
  name: "repo-conventions",
  description: "2 house conventions extracted from acme/blog",
  body: "# repo-conventions\n\n## error handling\nErrors go to toast",
  enabled: false,
  convention_ids: ["c1", "c2"],
};

const draftOnly = (path: string) =>
  path.endsWith("/skill-draft") ? Promise.resolve(DRAFT) : Promise.reject(new Error("unexpected"));

describe("CreateSkillModal", () => {
  it("prefills the draft from accepted conventions and creates the edited skill", async () => {
    api.post.mockImplementation((path: string) =>
      path.endsWith("/skill-draft") ? Promise.resolve(DRAFT) : Promise.resolve({ id: "sk1", name: "blog-rules" }),
    );
    const onClose = vi.fn();
    renderWithProviders(<CreateSkillModal repoId="r1" repoName="acme/blog" onClose={onClose} />);

    expect(await screen.findByDisplayValue("repo-conventions")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/repos/r1/conventions/skill-draft", {});
    expect(screen.getByText(/Merged from 2 accepted conventions in acme\/blog/)).toBeInTheDocument();
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "blog-rules" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Blog house rules" } });
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: /Create skill/ }));

    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith("/repos/r1/conventions/skill", {
        name: "blog-rules",
        description: "Blog house rules",
        body: DRAFT.body,
        enabled: true,
        convention_ids: ["c1", "c2"],
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("validates the slug before sending and Cancel writes nothing", async () => {
    api.post.mockImplementation(draftOnly);
    const onClose = vi.fn();
    renderWithProviders(<CreateSkillModal repoId="r1" repoName="acme/blog" onClose={onClose} />);
    await screen.findByDisplayValue("repo-conventions");

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bad Name" } });
    fireEvent.click(screen.getByRole("button", { name: /Create skill/ }));
    expect(await screen.findByText(/Use lowercase letters, digits and dashes/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(1); // only the draft
  });

  it("shows a name-taken error under Name on 409", async () => {
    api.post.mockImplementation((path: string) =>
      path.endsWith("/skill-draft")
        ? Promise.resolve(DRAFT)
        : Promise.reject(new ApiError("taken", 409, "skill_name_taken")),
    );
    renderWithProviders(<CreateSkillModal repoId="r1" repoName="acme/blog" onClose={() => {}} />);
    await screen.findByDisplayValue("repo-conventions");
    fireEvent.click(screen.getByRole("button", { name: /Create skill/ }));
    expect(await screen.findByText(/already exists — pick another name/)).toBeInTheDocument();
  });
});
