"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { IntentSource } from "@devdigest/shared";
import { sourceStatusTone } from "../../helpers";
import { s } from "./styles";

export interface IntentSourcesProps {
  sources: IntentSource[];
}

export function IntentSources({ sources }: IntentSourcesProps) {
  const t = useTranslations("intent");
  return (
    <div>
      <div style={s.heading}>{t("sources.title")}</div>
      <div style={s.list}>
        {sources.map((src, i) => (
          <div key={i} style={s.row}>
            <span style={s.kind}>{t(`sources.kind.${src.kind}`)}</span>
            {src.ref && (
              <span className="mono" style={s.ref}>
                {src.ref}
              </span>
            )}
            <Badge {...sourceStatusTone(src.status)}>{t(`sources.status.${src.status}`)}</Badge>
            {src.note && <span style={s.note}>{src.note}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
