import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    color: "var(--text-primary)",
    fontSize: 14,
    textAlign: "left",
  } satisfies CSSProperties,
  name: { fontWeight: 600 } satisfies CSSProperties,
  kind: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  count: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: "0 0 0 22px", display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  item: { display: "flex", alignItems: "center", gap: 6, fontSize: 13 } satisfies CSSProperties,
  arrow: { flexShrink: 0, display: "inline-flex", color: "var(--text-muted)" } satisfies CSSProperties,
  path: { minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  caller: { flexShrink: 0, whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", gap: 6, paddingLeft: 22 } satisfies CSSProperties,
} as const;
