/* DiffToolbar — label + file stats, Smart/Original order toggle and the
   Show/Hide comments button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import type { DiffOrder } from "../../constants";
import { s } from "./styles";

interface DiffToolbarProps {
  order: DiffOrder;
  onOrderChange: (order: DiffOrder) => void;
  filesCount: number;
  additions: number;
  deletions: number;
  toggle: { visible: boolean; shown: boolean; count: number; onClick: () => void };
}

const ORDERS: { value: DiffOrder; labelKey: "smartOrder" | "originalOrder" }[] = [
  { value: "smart", labelKey: "smartOrder" },
  { value: "original", labelKey: "originalOrder" },
];

export function DiffToolbar({ order, onOrderChange, filesCount, additions, deletions, toggle }: DiffToolbarProps) {
  const t = useTranslations("prReview");
  return (
    <SectionLabel
      icon="Code"
      right={
        <div style={s.right}>
          <div role="group" aria-label={t("smartDiff.orderToggle")} style={s.segmented}>
            {ORDERS.map((o) => (
              <Button
                key={o.value}
                kind="tertiary"
                size="sm"
                active={order === o.value}
                aria-pressed={order === o.value}
                onClick={() => onOrderChange(o.value)}
              >
                {t(`smartDiff.${o.labelKey}`)}
              </Button>
            ))}
          </div>
          {toggle.visible && (
            <Button kind="ghost" size="sm" icon={toggle.shown ? "EyeOff" : "Eye"} onClick={toggle.onClick}>
              {t(toggle.shown ? "smartDiff.hideComments" : "smartDiff.showComments", { count: toggle.count })}
            </Button>
          )}
        </div>
      }
    >
      {t(order === "smart" ? "smartDiff.reviewerOrdered" : "smartDiff.filesChanged")}
      {" · "}
      {t("smartDiff.filesCount", { count: filesCount })}
      <span className="mono tnum" style={s.stats}>
        <span style={s.add}>+{additions}</span> <span style={s.del}>−{deletions}</span>
      </span>
    </SectionLabel>
  );
}
