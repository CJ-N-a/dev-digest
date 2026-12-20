import type { CSSProperties } from "react";

export const s = {
  skeleton: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  text: { fontSize: 14, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  empty: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
};
