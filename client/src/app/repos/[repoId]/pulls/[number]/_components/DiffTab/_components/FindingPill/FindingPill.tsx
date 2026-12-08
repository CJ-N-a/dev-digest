/* FindingPill — severity pill shown on the start_line row of a finding. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { Severity } from "@devdigest/shared";
import { s } from "./styles";

export function FindingPill({ severity }: { severity: Severity }) {
  const t = useTranslations("prReview");
  const sev = SEV[severity];
  const I = Icon[sev.icon];
  return (
    <span style={s.pill(sev.c, sev.bg)}>
      <I size={12} />
      {t(`smartDiff.severityPill.${severity}`)}
    </span>
  );
}
