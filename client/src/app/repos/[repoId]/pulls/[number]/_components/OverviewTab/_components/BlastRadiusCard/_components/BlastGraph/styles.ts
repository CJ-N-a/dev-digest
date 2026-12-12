import type { CSSProperties } from "react";

export const s = {
  svg: { display: "block", maxWidth: "100%" } satisfies CSSProperties,
  legend: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  muted: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
} as const;
