import type { CSSProperties } from "react";

export const s = {
  right: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  segmented: {
    display: "inline-flex",
    gap: 2,
    padding: 2,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  stats: { marginLeft: 8, fontSize: 12 } satisfies CSSProperties,
  add: { color: "var(--code-add-text)" } satisfies CSSProperties,
  del: { color: "var(--code-del-text)" } satisfies CSSProperties,
};
