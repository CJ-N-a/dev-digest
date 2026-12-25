import { formatTotal } from "@/components/agent-metrics";
import type { DonutItem } from "@/components/donut-chart";

const SERIES = 8;
const OTHER_COLOR = "var(--info)";

/** Colours go by name, not by cost, so an agent keeps its colour when the order of amounts changes. */
export function toSegments(items: { key: string | null; label: string; cost: number }[], total: number): DonutItem[] {
  const named = items.filter((it) => it.key != null).sort((a, b) => a.label.localeCompare(b.label));
  const deleted = items.filter((it) => it.key == null);
  return [...named, ...deleted].map(({ key, label, cost }, i) => ({
    key: key ?? "deleted",
    label,
    value: cost,
    text: formatTotal(cost, total),
    color: key != null && i < SERIES ? `var(--series-${i + 1})` : OTHER_COLOR,
  }));
}
