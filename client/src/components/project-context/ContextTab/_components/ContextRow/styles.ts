import type { CSSProperties } from "react";

/** Co-located styles for one document row of the Context tab. */
export const s = {
  row: (attached: boolean, dragging: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "9px 12px",
    borderBottom: "1px solid var(--border)",
    background: dragging ? "var(--bg-hover)" : attached ? "var(--bg-elevated)" : "var(--bg-surface)",
    opacity: dragging ? 0.6 : 1,
  }),
  handle: (enabled: boolean): CSSProperties => ({
    display: "inline-grid",
    placeItems: "center",
    padding: 4,
    border: "none",
    borderRadius: 5,
    background: "transparent",
    color: enabled ? "var(--text-muted)" : "var(--border-strong)",
    cursor: enabled ? "grab" : "default",
  }),
  path: { fontSize: 13.5, color: "var(--text-primary)", fontWeight: 500, wordBreak: "break-all" } satisfies CSSProperties,
  spacer: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  tokens: { fontSize: 12.5, color: "var(--text-secondary)", whiteSpace: "nowrap" } satisfies CSSProperties,
} as const;
