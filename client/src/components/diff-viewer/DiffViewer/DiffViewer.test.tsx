import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import shellMessages from "../../../../messages/en/shell.json";
import { DiffViewer } from "./DiffViewer";
import type { DiffAnnotationApi } from "../annotations";

afterEach(cleanup);

const file = (path: string, line: string): PrFile => ({
  path,
  additions: 1,
  deletions: 0,
  patch: `@@ -0,0 +1,1 @@\n+${line}`,
});

function wrap(files: PrFile[]) {
  return (
    <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
      <DiffViewer files={files} />
    </NextIntlClientProvider>
  );
}

describe("DiffViewer", () => {
  it("keeps a file's collapsed state when another file is inserted before it", () => {
    const a = file("src/a.ts", "const a = 1;");
    const b = file("src/b.ts", "const b = 2;");
    const { rerender } = render(wrap([a, b]));

    // Small files start expanded; collapse src/a.ts.
    expect(screen.getByText("const a = 1;")).toBeTruthy();
    fireEvent.click(screen.getByText("src/a.ts"));
    expect(screen.queryByText("const a = 1;")).toBeNull();

    // A new file appears at the top: state must follow the path, not the index.
    rerender(wrap([file("src/new.ts", "const n = 0;"), a, b]));
    expect(screen.queryByText("const a = 1;")).toBeNull();
    expect(screen.getByText("const n = 0;")).toBeTruthy();
    expect(screen.getByText("const b = 2;")).toBeTruthy();
  });
});

describe("annotations", () => {
  const withPatch: PrFile[] = [
    { path: "src/a.ts", additions: 1, deletions: 0, patch: "@@ -0,0 +1,1 @@\n+const a = 1;" },
    { path: "src/b.ts", additions: 1, deletions: 0, patch: "@@ -0,0 +1,1 @@\n+const b = 2;" },
  ];
  const api = (showContent: boolean): DiffAnnotationApi => ({
    forFile: (path) =>
      path === "src/a.ts"
        ? [
            { id: "a1", line: 1, active: true, stripeColor: "var(--crit)", marker: <span>PILL</span>, content: <div>CARD</div> },
            { id: "a2", line: 99, active: false, stripeColor: "var(--crit)", marker: <span>PILL2</span>, content: <div>OUTSIDE-CARD</div> },
          ]
        : path === "src/b.ts"
          ? [{ id: "b1", line: 1, active: false, stripeColor: "var(--crit)", marker: <span>PILLB</span>, content: <div>CARDB</div> }]
          : [],
    showContent,
    fileDot: { color: "var(--crit)", label: "Has findings" },
    outsideTitle: "Outside the diff",
  });
  const render2 = (showContent: boolean) =>
    render(
      <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
        <DiffViewer files={withPatch} annotations={api(showContent)} />
      </NextIntlClientProvider>,
    );

  it("renders stripe, pill, card, file dot and the outside block", () => {
    render2(true);
    expect(screen.getByText("PILL")).toBeTruthy();
    expect(screen.getByText("CARD")).toBeTruthy();
    const row = screen.getByText("const a = 1;").parentElement as HTMLElement;
    expect(row.style.boxShadow).toContain("var(--crit)");
    // Only src/a.ts has an active annotation -> exactly one dot.
    expect(screen.getAllByLabelText("Has findings")).toHaveLength(1);
    expect(screen.getByText("Outside the diff")).toBeTruthy();
    expect(screen.getByText("OUTSIDE-CARD")).toBeTruthy();
    // Inactive annotation: content only, no marker, no stripe.
    expect(screen.queryByText("PILLB")).toBeNull();
    expect(screen.getByText("CARDB")).toBeTruthy();
  });

  it("showContent=false hides cards but keeps pill and dot", () => {
    render2(false);
    expect(screen.queryByText("CARD")).toBeNull();
    expect(screen.queryByText("OUTSIDE-CARD")).toBeNull();
    expect(screen.getByText("PILL")).toBeTruthy();
    expect(screen.getByLabelText("Has findings")).toBeTruthy();
  });
});
