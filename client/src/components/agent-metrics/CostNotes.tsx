/* What the cost numbers are: an estimate, not a bill, and what is missing from them. */
import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { AgentMetrics } from "@devdigest/shared";

export function CostNote() {
  const t = useTranslations("agentPerformance");
  return (
    <p style={{ display: "flex", gap: 8, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
      <Icon.Info size={14} style={{ flexShrink: 0, marginTop: 3 }} />
      {t("cost.note")}
    </p>
  );
}

/** "Estimated by DevDigest" and the number of runs the sum leaves out. */
export function CostCaption({ metrics }: { metrics: AgentMetrics }) {
  const t = useTranslations("agentPerformance");
  return (
    <>
      <div>{t("cost.estimated")}</div>
      {metrics.uncosted_runs > 0 && <div>{t("cost.uncosted", { count: metrics.uncosted_runs })}</div>}
    </>
  );
}
