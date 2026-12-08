import type { CSSProperties } from "react";
import { FINDING_DOT_COLOR } from "../../constants";

export const s = {
  header: {
    position: "sticky",
    top: 0,
    zIndex: 2,
    background: "var(--bg-primary)",
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "8px 4px",
    border: "none",
    borderBottom: "1px solid var(--border)",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text-primary)",
    font: "inherit",
  } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  }),
  swatch: (color: string): CSSProperties => ({ width: 10, height: 10, borderRadius: 2, background: color }),
  label: { fontWeight: 700, fontSize: 13 } satisfies CSSProperties,
  description: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  counter: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12,
    fontWeight: 600,
    color: FINDING_DOT_COLOR,
  } satisfies CSSProperties,
  dot: { width: 8, height: 8, borderRadius: "50%", background: FINDING_DOT_COLOR } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { paddingTop: 8 } satisfies CSSProperties,
};
