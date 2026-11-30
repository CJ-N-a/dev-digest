import type { CSSProperties } from "react";

/** Co-located styles for the Conventions page. */
export const s = {
  page: { maxWidth: 1080, margin: "0 auto", padding: "28px 32px 48px" } satisfies CSSProperties,
  header: { display: "flex", gap: 16, alignItems: "flex-start", marginBottom: 22 } satisfies CSSProperties,
  titleCol: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  title: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 } satisfies CSSProperties,
  repoName: { fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, alignItems: "center", flexShrink: 0 } satisfies CSSProperties,
  counter: { fontSize: 13, color: "var(--text-muted)", marginRight: 4 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  errorBanner: {
    padding: "10px 14px",
    borderRadius: 8,
    background: "var(--crit-bg)",
    color: "var(--crit)",
    fontSize: 13,
    marginBottom: 16,
  } satisfies CSSProperties,
  errorTitle: { fontWeight: 600, marginRight: 6 } satisfies CSSProperties,
  emptyWrap: { marginTop: 40 } satisfies CSSProperties,
  note: { fontSize: 14, color: "var(--text-secondary)", padding: "24px 0" } satisfies CSSProperties,
};
