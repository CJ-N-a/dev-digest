import type { CSSProperties } from "react";

/** Co-located styles for PeriodPicker. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "flex-end" } satisfies CSSProperties,
  group: { display: "flex", gap: 2, padding: 2, border: "1px solid var(--border)", borderRadius: 8 } satisfies CSSProperties,
  label: { display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  input: (invalid: boolean): CSSProperties => ({
    padding: "5px 8px",
    borderRadius: 6,
    border: `1px solid ${invalid ? "var(--crit)" : "var(--border-strong)"}`,
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 13,
  }),
  error: { fontSize: 12.5, color: "var(--text-primary)", background: "var(--crit-bg)", borderRadius: 5, padding: "3px 8px" } satisfies CSSProperties,
} as const;
