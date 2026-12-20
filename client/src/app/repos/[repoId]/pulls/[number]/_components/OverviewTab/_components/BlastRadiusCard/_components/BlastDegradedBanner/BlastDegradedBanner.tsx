/* BlastDegradedBanner — "index incomplete" badge with the reason and a Re-sync button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { BlastDegradedReason } from "@devdigest/shared";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { reasonKey } from "../../helpers";
import { s } from "./styles";

export interface BlastDegradedBannerProps {
  repoId: string;
  reason: BlastDegradedReason | null;
}

export function BlastDegradedBanner({ repoId, reason }: BlastDegradedBannerProps) {
  const t = useTranslations("blast");
  const resync = useResyncRepoIntel(repoId);
  return (
    <div role="status" style={s.box}>
      <Badge icon="AlertTriangle" color="var(--warn)" bg="transparent">
        {t("degraded.badge", { reason: t(`degraded.reason.${reasonKey(reason)}`) })}
      </Badge>
      <Button kind="secondary" size="sm" icon="RefreshCw" loading={resync.isPending} disabled={resync.isPending} onClick={() => resync.mutate()}>
        {t("degraded.resync")}
      </Button>
      {resync.isSuccess && <span style={s.hint}>{t("degraded.resyncStarted")}</span>}
    </div>
  );
}
