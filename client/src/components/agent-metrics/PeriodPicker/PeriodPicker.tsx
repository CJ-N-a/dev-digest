/* PeriodPicker — 1 day · 30 days · Custom range. A range that is not valid is
   explained next to the dates and never leaves this component. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { checkRange, toRange, type DayRange, type Period } from "../period";
import { s } from "./styles";

const KINDS = ["1d", "30d", "custom"] as const;

export function PeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const t = useTranslations("agentPerformance");
  const errorId = React.useId();
  const range = toRange(period);
  const [draft, setDraft] = React.useState<DayRange>(range);
  React.useEffect(() => setDraft({ from: range.from, to: range.to }), [period.kind, range.from, range.to]);

  const problem = checkRange(draft);
  const error = period.kind === "custom" && (problem === "order" || problem === "tooLong") ? t(`period.error.${problem}`) : null;
  const edit = (patch: Partial<DayRange>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (checkRange(next) === null) onChange({ kind: "custom", ...next });
  };

  return (
    <div style={s.wrap}>
      <div style={s.row}>
        {period.kind === "custom" &&
          (["from", "to"] as const).map((side) => (
            <label key={side} style={s.label}>
              {t(`period.${side}`)}
              <input
                type="date"
                value={draft[side]}
                onChange={(e) => edit({ [side]: e.target.value })}
                aria-invalid={error != null}
                aria-describedby={error ? errorId : undefined}
                style={s.input(error != null)}
              />
            </label>
          ))}
        <div role="group" aria-label={t("period.label")} style={s.group}>
          {KINDS.map((kind) => (
            <Button
              key={kind}
              kind="tertiary"
              size="sm"
              active={period.kind === kind}
              aria-pressed={period.kind === kind}
              onClick={() => onChange(kind === "custom" ? { kind, ...range } : { kind })}
            >
              {t(`period.${kind}`)}
            </Button>
          ))}
        </div>
      </div>
      {error && (
        <div id={errorId} role="alert" style={s.error}>
          {error}
        </div>
      )}
    </div>
  );
}
