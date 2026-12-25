import { MIN_ACCEPT_DECISIONS, type AgentMetrics } from "@devdigest/shared";
import { NO_VALUE } from "@/app/skills/_lib/stats-format";

/** Findings the user accepted or dismissed: the denominator of the accept rate. */
export const decisionsOf = (m: AgentMetrics): number => m.accepted + m.dismissed;

export const isSmallSample = (m: AgentMetrics): boolean => decisionsOf(m) > 0 && decisionsOf(m) < MIN_ACCEPT_DECISIONS;

/**
 * A sum of costs: 2 decimals from $1, otherwise 4. Amounts that add up to a
 * total use the decimals of that total (`scale`), so the reader can check them.
 */
export function formatTotal(usd: number | null, scale: number | null = usd): string {
  if (usd == null || scale == null) return NO_VALUE;
  const digits = Math.abs(scale) >= 1 ? 2 : 4;
  const smallest = 10 ** -digits;
  return usd > 0 && usd < smallest / 2 ? `<$${smallest}` : `$${usd.toFixed(digits)}`;
}

/** 900 → "0.9s"; 83 000 → "1m 23s". */
export function formatDuration(ms: number | null): string {
  if (ms == null) return NO_VALUE;
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** Exact local time, for the tooltip of a relative one. */
export const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
