/* MetricsDetails — findings by outcome, runs by status, and optionally total
   cost (opened table row) and findings by severity (Stats tab). */
import React from "react";
import { useTranslations } from "next-intl";
import type { AgentMetrics } from "@devdigest/shared";
import { CostCaption } from "./CostNotes";
import { formatTotal } from "./format";

const s = {
  wrap: { display: "flex", flexWrap: "wrap", gap: "20px 48px" },
  title: { fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 8 },
  list: { margin: 0, display: "grid", gridTemplateColumns: "auto auto", gap: "5px 20px", fontSize: 13.5 },
  value: { margin: 0, fontWeight: 600, textAlign: "right" },
  cost: { fontSize: 18, fontWeight: 700 },
  caption: { fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 },
} satisfies Record<string, React.CSSProperties>;

function Counts({ title, items }: { title: string; items: [string, number][] }) {
  return (
    <div role="group" aria-label={title}>
      <div style={s.title}>{title}</div>
      <dl style={s.list}>
        {items.map(([label, count]) => (
          <React.Fragment key={label}>
            <dt>{label}</dt>
            <dd className="tnum" style={s.value}>
              {count}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  );
}

export function MetricsDetails({
  metrics: m,
  showCost,
  showSeverity,
}: {
  metrics: AgentMetrics;
  showCost?: boolean;
  showSeverity?: boolean;
}) {
  const t = useTranslations("agentPerformance");
  return (
    <div style={s.wrap}>
      <Counts
        title={t("details.findings")}
        items={[
          [t("details.accepted"), m.accepted],
          [t("details.dismissed"), m.dismissed],
          [t("details.undecided"), m.undecided],
        ]}
      />
      {showSeverity && (
        <Counts
          title={t("details.severity")}
          items={(["CRITICAL", "WARNING", "SUGGESTION"] as const).map((key) => [
            t(`severity.${key}`),
            m.findings_by_severity[key],
          ])}
        />
      )}
      <Counts title={t("details.runsByStatus")} items={m.runs_by_status.map((r) => [r.status, r.count])} />
      {showCost && (
        <div role="group" aria-label={t("details.totalCost")}>
          <div style={s.title}>{t("details.totalCost")}</div>
          <div className="tnum" style={s.cost}>
            {formatTotal(m.total_cost_usd)}
          </div>
          <div style={s.caption}>
            <CostCaption metrics={m} />
          </div>
        </div>
      )}
    </div>
  );
}
