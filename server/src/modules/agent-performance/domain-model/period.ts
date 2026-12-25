/** Half-open time range: `from` is included, `to` is not. */
export interface Period {
  from: Date;
  to: Date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function lastDays(days: number, now: Date): Period {
  return { from: new Date(now.getTime() - days * DAY_MS), to: now };
}

/** The period of the same length that ends where this one starts. */
export function previousPeriod({ from, to }: Period): Period {
  return { from: new Date(2 * from.getTime() - to.getTime()), to: from };
}

export function contains({ from, to }: Period, at: Date): boolean {
  return at >= from && at < to;
}
