/* DocumentBadges — the label (specs / docs / insights) and a non-ok status of a
   Project Context document, always as text (never colour alone). Shared by the
   Project Context page and the editors' Context tab: no page-specific logic. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ContextLabel, DocumentStatus } from "@devdigest/shared";
import { s } from "./styles";

export interface DocumentBadgesProps {
  label: ContextLabel | null;
  status: DocumentStatus;
}

export function DocumentBadges({ label, status }: DocumentBadgesProps) {
  const t = useTranslations("context");
  if (!label && status === "ok") return null;
  return (
    <span style={s.wrap}>
      {label && <Badge>{t(`label.${label}`)}</Badge>}
      {status !== "ok" && (
        <Badge color="var(--text-primary)" bg="var(--crit-bg)" icon="AlertTriangle">
          {t(`status.${status}`)}
        </Badge>
      )}
    </span>
  );
}
