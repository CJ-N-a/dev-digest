import type { CSSProperties } from "react";

export const s = {
  noReview: { fontSize: 13, color: "var(--text-muted)", marginBottom: 10 } satisfies CSSProperties,
  notInDiff: {
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--warn-bg)",
    borderRadius: 6,
    padding: "8px 12px",
    marginBottom: 10,
  } satisfies CSSProperties,
  groups: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
} as const;
