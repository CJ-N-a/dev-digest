import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  emptyText: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  summary: { margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--text-primary)" } satisfies CSSProperties,
  note: {
    padding: "8px 12px",
    borderRadius: 6,
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  missing: { fontSize: 13, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  error: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    padding: "8px 12px",
    borderRadius: 6,
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--crit-bg)",
  } satisfies CSSProperties,
} as const;
