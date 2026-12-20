/** A run of new-side line numbers, both ends inclusive. */
export interface LineRange {
  start: number;
  end: number;
}

const HUNK_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * New-side line ranges of a patch, from the `+start,count` of each hunk header
 * only (numbers; no line content is read). A hunk with count 0 adds no range.
 * At most `max` ranges are returned, in file order.
 */
export function newSideRanges(patch: string | null, max: number): LineRange[] {
  const out: LineRange[] = [];
  for (const line of (patch ?? '').split('\n')) {
    const m = HUNK_RE.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (count > 0 && start >= 1) out.push({ start, end: start + count - 1 });
    if (out.length >= max) break;
  }
  return out;
}

/** The nearest line inside `ranges` to `line`; a tie goes to the lower line (A4). `undefined` without ranges. */
export function nearestKnownLine(ranges: readonly LineRange[], line: number): number | undefined {
  let best: number | undefined;
  let bestDist = Infinity;
  for (const r of ranges) {
    const cand = line < r.start ? r.start : line > r.end ? r.end : line;
    const dist = Math.abs(cand - line);
    if (dist < bestDist || (dist === bestDist && best !== undefined && cand < best)) {
      best = cand;
      bestDist = dist;
    }
  }
  return best;
}

/** `path:N` for a one-line range, else `path:A-B`. */
export function formatRange(path: string, r: LineRange): string {
  return r.start === r.end ? `${path}:${r.start}` : `${path}:${r.start}-${r.end}`;
}
