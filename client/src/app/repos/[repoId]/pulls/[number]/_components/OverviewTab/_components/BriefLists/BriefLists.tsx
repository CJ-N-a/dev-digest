/* BriefLists — Risk areas and Review focus of the saved PR Brief. Plain text
   only; a focus item is a button that opens the file in Files changed. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { PrBriefRecord } from "@devdigest/shared";
import { s } from "./styles";

export interface BriefListsProps {
  brief: PrBriefRecord;
  onOpenFile: (file: string, line: number | null) => void;
}

export function BriefLists({ brief, onOpenFile }: BriefListsProps) {
  const t = useTranslations("brief");
  const risks = brief.risks.risks;
  const focus = brief.review_focus;
  return (
    <div style={s.wrap}>
      <section>
        <SectionLabel icon="AlertTriangle">{t("risks.title")}</SectionLabel>
        <div style={s.card}>
          {risks.length === 0 ? (
            <p style={s.emptyText}>{t("risks.empty")}</p>
          ) : (
            <ul style={s.list}>
              {risks.map((r, i) => (
                <li key={i}>
                  <div style={s.riskTitle}>{r.title}</div>
                  {r.file_refs.map((f) => (
                    <div key={f} className="mono" style={s.riskFile}>
                      {f}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <section>
        <SectionLabel icon="Target">{t("focus.title")}</SectionLabel>
        <div style={s.card}>
          {focus.length === 0 ? (
            <p style={s.emptyText}>{t("focus.empty")}</p>
          ) : (
            <ul style={s.list}>
              {focus.map((f, i) => (
                <li key={i}>
                  <button type="button" style={s.focusButton} onClick={() => onOpenFile(f.file, f.line)}>
                    {t("focus.item", { file: f.file, line: f.line, reason: f.reason })}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
