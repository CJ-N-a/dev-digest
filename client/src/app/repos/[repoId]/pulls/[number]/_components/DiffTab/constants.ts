import type { Severity, SmartDiffRole } from "@devdigest/shared";

export type DiffOrder = "smart" | "original";
export const DEFAULT_ORDER: DiffOrder = "smart";

/** Groups that start collapsed (low review value). */
export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole> = new Set<SmartDiffRole>(["docs", "boilerplate"]);

/** Role colour + i18n keys (under `prReview.smartDiff`). Docs violet has no kit token. */
export const ROLE_META: Record<SmartDiffRole, { color: string; labelKey: string; descriptionKey: string }> = {
  core: { color: "var(--accent)", labelKey: "coreLabel", descriptionKey: "coreDescription" },
  tests: { color: "var(--ok)", labelKey: "testsLabel", descriptionKey: "testsDescription" },
  wiring: { color: "var(--warn)", labelKey: "wiringLabel", descriptionKey: "wiringDescription" },
  docs: { color: "#8b5cf6", labelKey: "docsLabel", descriptionKey: "docsDescription" },
  boilerplate: { color: "var(--text-muted)", labelKey: "boilerplateLabel", descriptionKey: "boilerplateDescription" },
};

/** Dot next to a file / group counter that has current findings. */
export const FINDING_DOT_COLOR = "var(--crit)";

export const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
