/* /agent-performance — all agents of the workspace compared over a period.
   Reads stored runs and decisions; nothing here starts a review. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { PageContainer } from "@/components/page-shell";
import { CostNote, PeriodPicker, usePeriod } from "@/components/agent-metrics";
import { useAgentPerformance } from "@/lib/hooks/agent-performance";
import { AgentsTable } from "./_components/AgentsTable";
import { CostBreakdown } from "./_components/CostBreakdown";
import { SummaryCards } from "./_components/SummaryCards";
import { s } from "./styles";

export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const { period, setPeriod, query, label } = usePeriod();
  return (
    <AppShell crumb={[{ label: t("breadcrumb") }, { label: t("title") }]}>
      <PageContainer
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<PeriodPicker period={period} onChange={setPeriod} />}
      >
        <Report query={query} label={label} period={period} />
      </PageContainer>
    </AppShell>
  );
}

function Report({ query, label, period }: Pick<ReturnType<typeof usePeriod>, "query" | "label" | "period">) {
  const t = useTranslations("agentPerformance");
  const { data, isPending, isError, refetch } = useAgentPerformance(query);

  if (isError) return <ErrorState body={t("loadError")} onRetry={() => refetch()} />;
  if (isPending) {
    return (
      <div style={s.sections} aria-busy="true" aria-label={t("loading")} role="region">
        <div style={s.cards}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={118} style={s.cardPlaceholder} />
          ))}
        </div>
        <Skeleton height={260} />
        <Skeleton height={190} />
      </div>
    );
  }
  if (data.totals.runs === 0) {
    return <EmptyState icon="Activity" title={t("empty.title", { period: label })} body={t("empty.body")} />;
  }
  return (
    <div style={s.sections}>
      <SummaryCards report={data} periodLabel={label} />
      <AgentsTable rows={data.agents} period={period} />
      <CostBreakdown report={data} />
      <CostNote />
    </div>
  );
}
