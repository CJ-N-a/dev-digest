/* DonutChart — SVG donut + legend with the value of every item, largest first.
   Plain SVG (no chart lib). Segments follow the order of `items`. */
import React from "react";
import { DONUT_SIZE, DONUT_STROKE, SEGMENT_GAP_PX } from "./constants";
import { toArcs, type DonutItem } from "./helpers";
import { s } from "./styles";

export function DonutChart({
  items,
  center,
  ariaLabel,
}: {
  items: DonutItem[];
  center?: React.ReactNode;
  ariaLabel?: string;
}) {
  const r = (DONUT_SIZE - DONUT_STROKE) / 2;
  const circ = 2 * Math.PI * r;
  const arcs = toArcs(items, circ, SEGMENT_GAP_PX);
  const legend = [...arcs].sort((a, b) => b.value - a.value);

  return (
    <div style={s.wrap}>
      <div style={s.chart}>
        <svg width={DONUT_SIZE} height={DONUT_SIZE} style={s.svg} role="img" aria-label={ariaLabel}>
          <circle cx={DONUT_SIZE / 2} cy={DONUT_SIZE / 2} r={r} fill="none" stroke="var(--bg-hover)" strokeWidth={DONUT_STROKE} />
          {arcs.map((a) => (
            <circle
              key={a.key}
              cx={DONUT_SIZE / 2}
              cy={DONUT_SIZE / 2}
              r={r}
              fill="none"
              stroke={a.color}
              strokeWidth={DONUT_STROKE}
              strokeDasharray={`${a.length} ${circ - a.length}`}
              strokeDashoffset={-a.offset}
            >
              <title>{`${a.label}: ${a.text}`}</title>
            </circle>
          ))}
        </svg>
        <div className="tnum" style={s.total}>
          {center}
        </div>
      </div>
      <ul style={s.legend}>
        {legend.map((a) => (
          <li key={a.key} style={s.legendRow} data-testid="donut-legend-row">
            <span style={s.swatch(a.color)} />
            <span style={s.legendLabel}>{a.label}</span>
            <span className="mono tnum" style={s.legendValue}>
              {a.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
