/* The period of the dashboard and the Stats tab. It lives in the address:
   ?period=1d, or ?from=2026-12-01&to=2026-12-24 (days, both included).
   Without a valid period both screens use 30 days. */
import { MAX_PERIOD_DAYS } from "@devdigest/shared";

/** Days as YYYY-MM-DD, in the time zone of the browser. */
export interface DayRange {
  from: string;
  to: string;
}
export type Period = { kind: "1d" } | { kind: "30d" } | ({ kind: "custom" } & DayRange);
export type RangeError = "order" | "tooLong";

const PARAMS = ["period", "from", "to"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Local midnight at the start of the day, `plus` days later; null for a date that does not exist. */
function startOfDay(day: string, plus = 0): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const real = new Date(year, month, date);
  if (real.getFullYear() !== year || real.getMonth() !== month || real.getDate() !== date) return null;
  return new Date(year, month, date + plus);
}

const toDay = (d: Date): string =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");

/** null: valid. "incomplete": a date is still missing. */
export function checkRange({ from, to }: DayRange): RangeError | "incomplete" | null {
  const start = startOfDay(from);
  const end = startOfDay(to, 1);
  if (!start || !end) return "incomplete";
  if (from > to) return "order";
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) > MAX_PERIOD_DAYS ? "tooLong" : null;
}

export function parsePeriod(params: URLSearchParams): Period {
  const range = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
  if (checkRange(range) === null) return { kind: "custom", ...range };
  return { kind: params.get("period") === "1d" ? "1d" : "30d" };
}

/** The same address parameters with another period. */
export function withPeriod(params: URLSearchParams, period: Period): URLSearchParams {
  const next = new URLSearchParams(params);
  PARAMS.forEach((p) => next.delete(p));
  if (period.kind === "custom") {
    next.set("from", period.from);
    next.set("to", period.to);
  } else {
    next.set("period", period.kind);
  }
  return next;
}

/** Query of the API. The end is excluded there, so it is the midnight after the last day. */
export function toApiQuery(period: Period): string {
  if (period.kind !== "custom") return `period=${period.kind}`;
  const from = startOfDay(period.from)!.toISOString();
  const to = startOfDay(period.to, 1)!.toISOString();
  return new URLSearchParams({ from, to }).toString();
}

/** What the date fields start with when the user opens "Custom range". */
export function toRange(period: Period, now: Date = new Date()): DayRange {
  if (period.kind === "custom") return { from: period.from, to: period.to };
  const days = period.kind === "1d" ? 1 : 29;
  return { from: toDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)), to: toDay(now) };
}

/** "Dec 1, 2026 – Dec 24, 2026" */
export function formatRange({ from, to }: DayRange): string {
  const format = (day: string) =>
    startOfDay(day)!.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  return from === to ? format(from) : `${format(from)} – ${format(to)}`;
}
