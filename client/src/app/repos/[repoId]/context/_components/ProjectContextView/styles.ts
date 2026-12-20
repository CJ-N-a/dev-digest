import type { CSSProperties } from "react";

/** Co-located styles for the Project Context page. */
export const s = {
  page: { maxWidth: 1180, margin: "0 auto", padding: "28px 32px 48px" } satisfies CSSProperties,
  header: { display: "flex", gap: 16, alignItems: "flex-start", marginBottom: 22 } satisfies CSSProperties,
  titleCol: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  title: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 } satisfies CSSProperties,
  repoName: { fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, alignItems: "center", flexShrink: 0 } satisfies CSSProperties,
  banner: {
    padding: "10px 14px",
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 16,
  } satisfies CSSProperties,
  bannerOk: { background: "var(--ok-bg)", color: "var(--ok)" } satisfies CSSProperties,
  bannerError: { background: "var(--crit-bg)", color: "var(--crit)" } satisfies CSSProperties,
  bannerTitle: { fontWeight: 600, marginRight: 6 } satisfies CSSProperties,
  grid: { display: "grid", gridTemplateColumns: "minmax(280px, 360px) minmax(0, 1fr)", gap: 20, alignItems: "start" } satisfies CSSProperties,
  emptyWrap: { marginTop: 40 } satisfies CSSProperties,
};
