import type { FindingCategory } from "@devdigest/shared";

/** Fixed colour per finding category (colour follows the category, not its rank). */
export const CATEGORY_COLOR: Record<FindingCategory, string> = {
  bug: "var(--crit)",
  security: "var(--warn)",
  perf: "var(--sugg)",
  style: "var(--info)",
  test: "var(--accent)",
};
export const OTHER_COLOR = "var(--text-muted)";
