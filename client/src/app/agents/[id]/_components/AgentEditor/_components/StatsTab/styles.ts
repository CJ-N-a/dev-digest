import type { CSSProperties } from "react";

/** Co-located styles for StatsTab. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 20, maxWidth: 900 } satisfies CSSProperties,
  picker: { display: "flex", justifyContent: "flex-end" } satisfies CSSProperties,
  cards: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 } satisfies CSSProperties,
  panel: { border: "1px solid var(--border)", borderRadius: 9, background: "var(--bg-elevated)", padding: 20 } satisfies CSSProperties,
} as const;
