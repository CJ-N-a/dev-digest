/* CostBreakdown — estimated cost by agent and by the model recorded with each run.
   Both lists add up to the total cost of the period. */
import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { AgentPerformanceReport } from "@devdigest/shared";
import { CostCaption, formatTotal } from "@/components/agent-metrics";
import { DonutChart } from "@/components/donut-chart";
import { toSegments } from "./helpers";
import { s } from "./styles";

export function CostBreakdown({ report }: { report: AgentPerformanceReport }) {
  const t = useTranslations("agentPerformance");
  const total = report.totals.total_cost_usd;
  const charts = [
    {
      title: t("breakdown.byAgent"),
      items: report.cost_by_agent.map((c) => ({
        key: c.agent_id,
        label: c.agent_name ?? t("table.deletedAgents"),
        cost: c.cost_usd,
      })),
    },
    {
      title: t("breakdown.byModel"),
      items: report.cost_by_model.map((c) => ({ key: c.model, label: c.model, cost: c.cost_usd })),
    },
  ];
  return (
    <section>
      <SectionLabel>{t("breakdown.title")}</SectionLabel>
      {total == null ? (
        <div style={s.panel}>{t("breakdown.empty")}</div>
      ) : (
        <div style={s.panels}>
          {charts.map(({ title, items }) => (
            <div key={title} style={s.panel} role="group" aria-label={title}>
              <h2 style={s.h2}>{title}</h2>
              <DonutChart items={toSegments(items, total)} ariaLabel={title} />
              <div style={s.total}>
                <strong className="tnum">{t("breakdown.total", { amount: formatTotal(total) })}</strong>
                <CostCaption metrics={report.totals} />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
