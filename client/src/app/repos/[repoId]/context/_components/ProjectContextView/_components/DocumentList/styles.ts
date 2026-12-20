import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    overflow: "hidden",
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, maxHeight: "calc(100vh - 280px)", overflowY: "auto" } satisfies CSSProperties,
  row: (selected: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    gap: 4,
    width: "100%",
    textAlign: "left",
    padding: "10px 14px",
    border: "none",
    borderBottom: "1px solid var(--border)",
    borderLeft: `3px solid ${selected ? "var(--accent)" : "transparent"}`,
    background: selected ? "var(--bg-hover)" : "transparent",
    color: "var(--text-primary)",
    cursor: "pointer",
    font: "inherit",
  }),
  nameLine: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere", flex: 1, minWidth: 0 } satisfies CSSProperties,
  folder: { fontSize: 12, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 12, padding: 14 } satisfies CSSProperties,
  summary: {
    padding: "10px 14px",
    fontSize: 13,
    color: "var(--text-secondary)",
    borderTop: "1px solid var(--border)",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
};
