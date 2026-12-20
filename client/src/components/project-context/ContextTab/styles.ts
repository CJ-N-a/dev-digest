import type { CSSProperties } from "react";

/** Co-located styles for ContextTab (the body has its own). */
export const s = {
  loading: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
} as const;
