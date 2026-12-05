import type { CSSProperties } from "react";

export const s = {
  list: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, flexWrap: "wrap" } satisfies CSSProperties,
  kind: { fontWeight: 600, color: "var(--text-primary)", minWidth: 96 } satisfies CSSProperties,
  ref: { color: "var(--text-secondary)" } satisfies CSSProperties,
  note: { color: "var(--text-muted)", fontSize: 12 } satisfies CSSProperties,
  heading: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginBottom: 6,
  } satisfies CSSProperties,
} as const;
