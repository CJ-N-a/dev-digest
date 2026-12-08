import type { CSSProperties } from "react";

export const s = {
  pill: (color: string, bg: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "0 8px",
    borderRadius: 10,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: "18px",
    color,
    background: bg,
  }),
};
