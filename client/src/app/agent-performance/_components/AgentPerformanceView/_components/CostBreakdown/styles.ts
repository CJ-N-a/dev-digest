import type { CSSProperties } from "react";

/** Co-located styles for CostBreakdown. */
export const s = {
  panels: { display: "flex", flexWrap: "wrap", gap: 12 } satisfies CSSProperties,
  panel: {
    flex: "1 1 380px",
    border: "1px solid var(--border)",
    borderRadius: 9,
    background: "var(--bg-elevated)",
    padding: 20,
    fontSize: 13.5,
  } satisfies CSSProperties,
  h2: { fontSize: 14, fontWeight: 650, margin: "0 0 14px" } satisfies CSSProperties,
  total: { marginTop: 14, fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 } satisfies CSSProperties,
} as const;
