"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { s } from "./styles";

export interface IntentScopeProps {
  inScope: string[];
  outOfScope: string[];
}

function Column({ title, items, none }: { title: string; items: string[]; none: string }) {
  return (
    <div>
      <div style={s.heading}>{title}</div>
      {items.length === 0 ? (
        <span style={s.none}>{none}</span>
      ) : (
        <ul style={s.list}>
          {items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function IntentScope({ inScope, outOfScope }: IntentScopeProps) {
  const t = useTranslations("intent");
  return (
    <div style={s.grid}>
      <Column title={t("scope.in")} items={inScope} none={t("scope.none")} />
      <Column title={t("scope.out")} items={outOfScope} none={t("scope.none")} />
    </div>
  );
}
