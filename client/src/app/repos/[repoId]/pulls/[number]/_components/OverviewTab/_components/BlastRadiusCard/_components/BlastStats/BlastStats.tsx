/* BlastStats — one row: symbols, callers, endpoints, cron/jobs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import type { BlastStatValues } from "../../helpers";
import { s } from "./styles";

const ITEMS: { key: keyof BlastStatValues; icon: IconName }[] = [
  { key: "symbols", icon: "Code" },
  { key: "callers", icon: "CornerDownRight" },
  { key: "endpoints", icon: "Globe" },
  { key: "crons", icon: "Clock" },
];

export function BlastStats({ stats }: { stats: BlastStatValues }) {
  const t = useTranslations("blast");
  return (
    <div style={s.row}>
      {ITEMS.map(({ key, icon }) => {
        const I = Icon[icon];
        return (
          <span key={key} style={s.item}>
            <I size={14} />
            <span className="tnum" style={s.value}>
              {stats[key]}
            </span>
            {t(`stat.${key}`)}
          </span>
        );
      })}
    </div>
  );
}
