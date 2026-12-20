/* BriefSummary — PR Brief header block above the Intent / Blast radius grid:
   explanation + Generate when there is no brief; otherwise the summary,
   refresh, Missing data and the stale note. Errors keep the old brief. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBriefRecord } from "@devdigest/shared";
import { missingDataItems } from "../BriefLists";
import { s } from "./styles";

export interface BriefSummaryProps {
  brief: PrBriefRecord | null;
  isLoading: boolean;
  loadError: boolean;
  retryLoad: () => void;
  generate: () => void;
  pending: boolean;
  generateError: string | null;
  disabled?: boolean;
}

export function BriefSummary({
  brief,
  isLoading,
  loadError,
  retryLoad,
  generate,
  pending,
  generateError,
  disabled,
}: BriefSummaryProps) {
  const t = useTranslations("brief");
  const blocked = pending || !!disabled;
  const missing = brief ? missingDataItems(brief.inputs) : [];

  const errorRow = generateError && (
    <div role="alert" style={s.error}>
      <span>{generateError}</span>
      <Button kind="secondary" size="sm" disabled={blocked} onClick={generate}>
        {t("retry")}
      </Button>
    </div>
  );

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <>
        <Skeleton height={16} width="70%" />
        <Skeleton height={48} />
      </>
    );
  } else if (loadError && !brief) {
    // A saved brief that no longer loads (e.g. an old stored shape → 500) must not
    // trap the user: generating a new one replaces it.
    body = (
      <>
        <ErrorState title={t("loadError")} onRetry={retryLoad} />
        {errorRow}
        <div>
          <Button kind="secondary" icon="Sparkles" loading={pending} disabled={blocked} onClick={generate}>
            {pending ? t("generating") : t("generate")}
          </Button>
        </div>
      </>
    );
  } else if (!brief) {
    body = (
      <>
        <p style={s.emptyText}>{t("empty")}</p>
        {errorRow}
        <div>
          <Button kind="primary" icon="Sparkles" loading={pending} disabled={blocked} onClick={generate}>
            {pending ? t("generating") : t("generate")}
          </Button>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <div style={s.header}>
          <span style={s.spacer} />
          <Button kind="secondary" icon="RefreshCw" loading={pending} disabled={blocked} onClick={generate}>
            {pending ? t("generating") : t("refresh")}
          </Button>
        </div>
        {brief.stale && (
          <div role="status" style={s.note}>
            {t("stale")}
          </div>
        )}
        <p style={s.summary}>{brief.summary}</p>
        {missing.length > 0 && (
          <p style={s.missing}>
            <strong>{t("missingData")}:</strong>{" "}
            {missing
              .map((m) =>
                m.key ? t(m.key) : t("inputs.fallback", { kind: m.kind, status: m.status }),
              )
              .join(" · ")}
          </p>
        )}
        {errorRow}
      </>
    );
  }

  return (
    <section>
      <SectionLabel icon="Sparkles">{t("title")}</SectionLabel>
      <div style={s.card}>{body}</div>
    </section>
  );
}
