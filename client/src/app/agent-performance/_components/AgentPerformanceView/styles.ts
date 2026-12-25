import type { CSSProperties } from "react";

/** Co-located styles for AgentPerformanceView. */
export const s = {
  sections: { display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  cards: { display: "flex", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  cardPlaceholder: { flex: 1, minWidth: 150, borderRadius: 9 } satisfies CSSProperties,
} as const;
