export interface DonutItem {
  key: string;
  label: string;
  value: number;
  /** The value as shown in the legend. */
  text: string;
  color: string;
}

export interface DonutArc extends DonutItem {
  /** Arc length and start offset along the circumference (px). */
  length: number;
  offset: number;
}

/** Lay out the items, in the given order, along a circle of `circumference`. */
export function toArcs(items: DonutItem[], circumference: number, gap: number): DonutArc[] {
  const positive = items.filter((it) => it.value > 0);
  const total = positive.reduce((sum, it) => sum + it.value, 0);
  const gapPx = positive.length > 1 ? gap : 0;
  let offset = 0;
  return positive.map((it) => {
    const full = (it.value / total) * circumference;
    const arc = { ...it, length: Math.max(full - gapPx, 0.5), offset };
    offset += full;
    return arc;
  });
}
