/* BlastGraph — plain-SVG view: changed symbols → callers → endpoints. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { GRAPH_LABEL_MAX_CHARS, GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, GRAPH_WIDTH } from "./constants";
import { buildBlastGraph, truncateLabel } from "./helpers";
import { s } from "./styles";

export function BlastGraph({ blast }: { blast: BlastRadiusResponse }) {
  const t = useTranslations("blast");
  const { nodes, edges, height } = React.useMemo(() => buildBlastGraph(blast), [blast]);
  if (blast.downstream.length === 0) return <p style={s.muted}>{t("graph.empty")}</p>;
  return (
    <>
      <svg role="img" aria-label={t("graph.ariaLabel")} viewBox={`0 0 ${GRAPH_WIDTH} ${height}`} width="100%" style={s.svg}>
        {edges.map((e) => (
          <path key={e.id} d={e.d} fill="none" stroke="var(--border-strong)" />
        ))}
        {nodes.map((n) => (
          <g key={n.id}>
            <title>{n.title}</title>
            <rect
              x={n.x}
              y={n.y}
              width={GRAPH_NODE_WIDTH}
              height={GRAPH_NODE_HEIGHT}
              rx={6}
              fill="var(--bg-elevated)"
              stroke={n.column === 1 ? "var(--border)" : "var(--accent)"}
            />
            <text x={n.x + 8} y={n.y + GRAPH_NODE_HEIGHT / 2 + 4} fontSize={12} fill="var(--text-primary)">
              {truncateLabel(n.label, GRAPH_LABEL_MAX_CHARS)}
            </text>
          </g>
        ))}
      </svg>
      <div style={s.legend}>
        <span>{t("graph.legend.changed")}</span>
        <span>{t("graph.legend.callers")}</span>
        <span>{t("graph.legend.endpoints")}</span>
      </div>
    </>
  );
}
