import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", flexWrap: "wrap", gap: 20 } satisfies CSSProperties,
  item: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  value: { fontSize: 16, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
} as const;
