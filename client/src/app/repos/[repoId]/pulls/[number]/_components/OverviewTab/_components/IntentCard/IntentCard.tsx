/* IntentCard — M4. The PR's derived intent on the Overview tab: summary, scope,
   confidence, sources, missing context, stale banner, Derive / Re-derive. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useDeriveIntent, usePrIntent } from "@/lib/hooks/intent";
import { IntentScope } from "./_components/IntentScope";
import { IntentSources } from "./_components/IntentSources";
import { confidenceTone, hasMissingContext } from "./helpers";
import { s } from "./styles";

export interface IntentCardProps {
  prId: string | null;
}

export function IntentCard({ prId }: IntentCardProps) {
  const t = useTranslations("intent");
  const { data, isLoading, isError, refetch } = usePrIntent(prId);
  const derive = useDeriveIntent(prId);

  return (
    <section>
      <SectionLabel icon="Target">{t("title")}</SectionLabel>
      <div style={s.card}>
        {isLoading ? (
          <>
            <Skeleton height={16} width="70%" />
            <Skeleton height={48} />
          </>
        ) : isError ? (
          <ErrorState title={t("loadError")} onRetry={() => refetch()} />
        ) : data == null ? (
          <>
            <p style={s.emptyText}>{t("empty")}</p>
            <div>
              <Button kind="primary" icon="Sparkles" loading={derive.isPending} disabled={derive.isPending || !prId} onClick={() => derive.mutate()}>
                {derive.isPending ? t("deriving") : t("derive")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div style={s.header}>
              <Badge {...confidenceTone(data.confidence)}>
                {t("confidence.label")}: {t(`confidence.${data.confidence}`)}
              </Badge>
              <span style={s.meta}>{t("derivedWith", { model: data.model })}</span>
              <span style={s.spacer} />
              <Button kind="secondary" icon="RefreshCw" loading={derive.isPending} disabled={derive.isPending} onClick={() => derive.mutate()}>
                {derive.isPending ? t("deriving") : t("rederive")}
              </Button>
            </div>
            {data.stale && (
              <div role="status" style={s.staleBanner}>
                {t("stale")}
              </div>
            )}
            <blockquote style={s.summary}>{data.summary}</blockquote>
            <IntentScope inScope={data.in_scope} outOfScope={data.out_of_scope} />
            {hasMissingContext(data.missing_context) && (
              <div style={s.missing}>
                <strong>{t("missing.title")}</strong>
                <ul style={s.missingList}>
                  {data.missing_context.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
            <IntentSources sources={data.sources} />
          </>
        )}
      </div>
    </section>
  );
}
