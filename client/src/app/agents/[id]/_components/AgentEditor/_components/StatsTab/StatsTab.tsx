/* StatsTab — the numbers of one agent for a period (SPEC-03). The same server
   calculation as a row of /agent-performance. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { AgentMetrics } from "@devdigest/shared";
import { acceptColor, formatRate, NO_VALUE } from "@/app/skills/_lib/stats-format";
import {
  CostCaption,
  CostNote,
  decisionsOf,
  formatDateTime,
  formatDuration,
  formatTotal,
  isSmallSample,
  MetricsDetails,
  PeriodPicker,
  usePeriod,
} from "@/components/agent-metrics";
import { formatCost } from "@/components/run-cost";
import { StatCard } from "@/components/stat-card";
import { useAgentStats } from "@/lib/hooks/agent-performance";
import { timeAgo } from "@/lib/time-ago";
import { s } from "./styles";

export function StatsTab({ agentId }: { agentId: string }) {
  const { period, setPeriod, query, label } = usePeriod();
  return (
    <div style={s.wrap}>
      <div style={s.picker}>
        <PeriodPicker period={period} onChange={setPeriod} />
      </div>
      <Stats agentId={agentId} query={query} label={label} />
    </div>
  );
}

function Stats({ agentId, query, label }: { agentId: string; query: string; label: string }) {
  const t = useTranslations("agentPerformance");
  const { data, isPending, isError, refetch } = useAgentStats(agentId, query);

  if (isError) return <ErrorState body={t("stats.loadError")} onRetry={() => refetch()} />;
  if (isPending) {
    return (
      <div style={s.wrap} aria-busy="true" aria-label={t("stats.loading")} role="region">
        <Skeleton height={230} />
        <Skeleton height={140} />
      </div>
    );
  }
  if (data.metrics.runs === 0) {
    return <EmptyState icon="BarChart" title={t("stats.emptyTitle", { period: label })} body={t("stats.emptyBody")} />;
  }
  return (
    <>
      <Cards metrics={data.metrics} label={label} />
      <div style={s.panel}>
        <MetricsDetails metrics={data.metrics} showSeverity />
      </div>
      <CostNote />
    </>
  );
}

function Cards({ metrics: m, label }: { metrics: AgentMetrics; label: string }) {
  const t = useTranslations("agentPerformance");
  const count = decisionsOf(m);
  const small = isSmallSample(m);
  return (
    <div style={s.cards}>
      <StatCard label={t("stats.runs")} value={m.runs} note={t("summary.allStatuses", { period: label })} />
      <StatCard
        label={t("stats.acceptRate")}
        value={formatRate(m.accept_rate)}
        ring={small ? null : m.accept_rate}
        ringColor={acceptColor(m.accept_rate)}
        aside={small && <Badge>{t("smallSample")}</Badge>}
        note={count ? t("decisions", { accepted: m.accepted, count }) : t("noDecisions")}
      />
      <StatCard
        label={t("stats.lastRun")}
        value={m.last_run_at ? timeAgo(m.last_run_at) : NO_VALUE}
        note={m.last_run_at && formatDateTime(m.last_run_at)}
      />
      <StatCard label={t("stats.totalCost")} value={formatTotal(m.total_cost_usd)} note={<CostCaption metrics={m} />} />
      <StatCard
        label={t("stats.avgCost")}
        value={formatCost(m.avg_cost_usd)}
        note={t("stats.avgCostNote", { count: m.costed_runs })}
      />
      <StatCard
        label={t("stats.avgDuration")}
        value={formatDuration(m.avg_duration_ms)}
        note={t("stats.avgDurationNote")}
      />
    </div>
  );
}
