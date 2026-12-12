import type { CSSProperties } from "react";

export const s = {
  box: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    padding: "8px 12px",
    borderRadius: 6,
    fontSize: 13,
    color: "var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", flexBasis: "100%" } satisfies CSSProperties,
} as const;
