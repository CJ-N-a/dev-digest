import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";

export interface Tone {
  color: string;
  bg: string;
}

/** Badge colours for the confidence level (never colour alone: the label is shown too). */
export function confidenceTone(c: IntentConfidence): Tone {
  if (c === "high") return { color: "var(--ok)", bg: "var(--ok-bg)" };
  if (c === "medium") return { color: "var(--warn)", bg: "var(--warn-bg)" };
  return { color: "var(--crit)", bg: "var(--crit-bg)" };
}

export function sourceStatusTone(status: IntentSourceStatus): Tone {
  if (status === "ok") return { color: "var(--ok)", bg: "var(--ok-bg)" };
  if (status === "unavailable") return { color: "var(--warn)", bg: "var(--warn-bg)" };
  return { color: "var(--text-muted)", bg: "var(--bg-hover)" };
}

export function hasMissingContext(missing: string[] | null | undefined): boolean {
  return !!missing && missing.length > 0;
}
