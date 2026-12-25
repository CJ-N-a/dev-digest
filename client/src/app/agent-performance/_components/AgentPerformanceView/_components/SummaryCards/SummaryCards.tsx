/* SummaryCards — total runs · total cost · avg accept rate · most-active agent. */
import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Sparkline } from "@devdigest/ui";
import type { AgentPerformanceReport } from "@devdigest/shared";
import { acceptColor, formatRate, NO_VALUE } from "@/app/skills/_lib/stats-format";
import { CostCaption, decisionsOf, formatTotal } from "@/components/agent-metrics";
import { StatCard } from "@/components/stat-card";

const row: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12 };
const change: React.CSSProperties = { display: "flex", alignItems: "center", gap: 5 };

export function SummaryCards({ report, periodLabel }: { report: AgentPerformanceReport; periodLabel: string }) {
  const t = useTranslations("agentPerformance");
  const { totals, most_active: active } = report;
  const decisions = decisionsOf(totals);
  return (
    <div style={row}>
      <StatCard
        label={t("summary.totalRuns")}
        value={totals.runs}
        note={t("summary.allStatuses", { period: periodLabel })}
        aside={
          <span aria-hidden>
            <Sparkline data={report.runs_trend} w={72} h={26} />
          </span>
        }
      />
      <StatCard
        label={t("summary.totalCost")}
        value={formatTotal(totals.total_cost_usd)}
        note={
          <>
            <CostCaption metrics={totals} />
            {report.cost_change_usd != null && (
              <CostChange usd={report.cost_change_usd} total={totals.total_cost_usd} />
            )}
          </>
        }
      />
      <StatCard
        label={t("summary.avgAcceptRate")}
        value={formatRate(totals.accept_rate)}
        ring={totals.accept_rate}
        ringColor={acceptColor(totals.accept_rate)}
        note={decisions ? t("decisions", { accepted: totals.accepted, count: decisions }) : t("noDecisions")}
      />
      <StatCard
        label={t("summary.mostActive")}
        value={active ? <span style={{ fontSize: 19 }}>{active.agent_name}</span> : NO_VALUE}
        aside={active && <Icon.Cpu size={20} style={{ color: "var(--accent)", flexShrink: 0 }} />}
        note={
          active &&
          t("summary.mostActiveNote", { runs: active.metrics.runs, rate: formatRate(active.metrics.accept_rate) })
        }
      />
    </div>
  );
}

function CostChange({ usd, total }: { usd: number; total: number | null }) {
  const t = useTranslations("agentPerformance");
  const amount = formatTotal(Math.abs(usd), total);
  if (usd === 0) return <div>{t("summary.costSame")}</div>;
  return (
    <div style={change}>
      {usd > 0 ? <Icon.ArrowUp size={12} /> : <Icon.ArrowDown size={12} style={{ color: "var(--ok)" }} />}
      {t(usd > 0 ? "summary.costUp" : "summary.costDown", { amount })}
    </div>
  );
}
