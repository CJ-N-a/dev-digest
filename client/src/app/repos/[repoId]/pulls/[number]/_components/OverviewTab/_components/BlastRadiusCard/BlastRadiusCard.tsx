/* BlastRadiusCard — M7. Changed symbols of the PR, their callers (file:line links
   to GitHub at the PR head) and the endpoints / crons behind them. Reads the
   prebuilt repo-intel index; no model call. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { BlastDegradedBanner } from "./_components/BlastDegradedBanner";
import { BlastGraph } from "./_components/BlastGraph";
import { BlastStats } from "./_components/BlastStats";
import { BlastSymbolRow } from "./_components/BlastSymbolRow";
import { BLAST_VIEWS, type BlastView } from "./constants";
import { blastStats, isEmptyBlast, quietSymbols, symbolKind } from "./helpers";
import { s } from "./styles";

export interface BlastRadiusCardProps {
  prId: string | null;
  repoId: string;
}

export function BlastRadiusCard({ prId, repoId }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const { data, isLoading, isError, refetch } = useBlastRadius(prId);
  const [view, setView] = React.useState<BlastView>("tree");

  const toggle =
    data && !isLoading && !isError ? (
      <div role="group" aria-label={t("view.toggle")} style={s.segmented}>
        {BLAST_VIEWS.map((v) => (
          <Button key={v} kind="tertiary" size="sm" active={view === v} aria-pressed={view === v} onClick={() => setView(v)}>
            {t(`view.${v}`)}
          </Button>
        ))}
      </div>
    ) : undefined;

  const quiet = data ? quietSymbols(data) : [];

  return (
    <section>
      <SectionLabel icon="Workflow" right={toggle}>
        {t("title")}
      </SectionLabel>
      <div style={s.card}>
        {isLoading || (!data && !isError) ? (
          <>
            <Skeleton height={16} width="70%" />
            <Skeleton height={48} />
          </>
        ) : isError || !data ? (
          <ErrorState title={t("loadError")} onRetry={() => refetch()} />
        ) : (
          <>
            <BlastStats stats={blastStats(data)} />
            {data.degraded && <BlastDegradedBanner repoId={repoId} reason={data.reason} />}
            {view === "graph" ? (
              <BlastGraph blast={data} />
            ) : data.changed_symbols.length === 0 ? (
              <p style={s.muted}>{t("noSymbols")}</p>
            ) : isEmptyBlast(data) ? (
              <p style={s.muted}>{t("noDownstream", { count: data.changed_symbols.length })}</p>
            ) : (
              <>
                {data.downstream.map((d) => (
                  <BlastSymbolRow
                    key={d.symbol}
                    impact={d}
                    kind={symbolKind(data, d.symbol)}
                    repoFullName={data.repo_full_name}
                    headSha={data.head_sha}
                  />
                ))}
                {quiet.length > 0 && <p style={s.muted}>{t("noCallers", { names: quiet.join(", ") })}</p>}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
