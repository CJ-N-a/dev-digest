import type { CSSProperties } from "react";

export const s = {
  pane: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    minWidth: 0,
  } satisfies CSSProperties,
  head: { padding: "16px 20px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  name: { fontSize: 18, fontWeight: 700, margin: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  folder: { fontSize: 12, color: "var(--text-secondary)", marginTop: 4, overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 10, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  body: { padding: "18px 20px" } satisfies CSSProperties,
  statusNote: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
};
