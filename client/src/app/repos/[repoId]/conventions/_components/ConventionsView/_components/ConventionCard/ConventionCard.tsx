/* ConventionCard — one extracted candidate: rule (editable), category + status
   badges, evidence (file:lines → GitHub, verbatim snippet), confidence bar and
   Accept / Reject. Clicking the active decision again resets it to pending. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, Icon, Textarea } from "@devdigest/ui";
import type { ConventionItem, ConventionPatch } from "@devdigest/shared";
import { s } from "./styles";

export interface ConventionCardProps {
  item: ConventionItem;
  onChange: (patch: ConventionPatch) => void;
  busy?: boolean;
  /** Accepted cards only: picked for the next skill (several skills from one repo). */
  selected?: boolean;
  onSelect?: (selected: boolean) => void;
}

function evidenceLabel(c: ConventionItem): string {
  if (!c.evidence_line_start) return c.evidence_path;
  const end = c.evidence_line_end ?? c.evidence_line_start;
  return `${c.evidence_path}:${c.evidence_line_start}${end !== c.evidence_line_start ? `-${end}` : ""}`;
}

export function ConventionCard({ item, onChange, busy, selected = false, onSelect }: ConventionCardProps) {
  const t = useTranslations("conventions");
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(item.rule);
  const pct = Math.round(item.confidence * 100);
  const isAccepted = item.status === "accepted";
  const isRejected = item.status === "rejected";

  const startEdit = () => {
    setDraft(item.rule);
    setEditing(true);
  };
  const saveEdit = () => {
    const rule = draft.trim();
    if (rule && rule !== item.rule) onChange({ rule });
    setEditing(false);
  };

  return (
    <article style={s.card(item.status)} data-testid="convention-card" data-status={item.status}>
      <div style={s.top}>
        <div style={s.ruleCol}>
          {editing ? (
            <div>
              <Textarea value={draft} onChange={setDraft} rows={3} />
              <div style={s.editActions}>
                <Button kind="ghost" size="sm" onClick={() => setEditing(false)}>
                  {t("card.cancel")}
                </Button>
                <Button kind="primary" size="sm" icon="Check" onClick={saveEdit} disabled={!draft.trim()}>
                  {t("card.save")}
                </Button>
              </div>
            </div>
          ) : (
            <div style={s.ruleRow}>
              <div style={s.rule}>{item.rule}</div>
              <button type="button" style={s.editBtn} onClick={startEdit} aria-label={t("card.edit")} title={t("card.edit")}>
                <Icon.Edit size={14} />
              </button>
            </div>
          )}
          <div style={s.tags}>
            {item.category && <Badge>{item.category}</Badge>}
            {isAccepted && (
              <Badge icon="Check" color="var(--ok)" bg="var(--ok-bg)">
                {t("card.accepted")}
              </Badge>
            )}
            {isRejected && <Badge icon="X">{t("card.rejected")}</Badge>}
            {isAccepted && onSelect && (
              <span style={s.select}>
                <Checkbox checked={selected} onChange={onSelect} label={t("card.select")} />
              </span>
            )}
          </div>
        </div>
        <div style={s.actions}>
          <Button
            kind={isAccepted ? "primary" : "secondary"}
            size="sm"
            icon="Check"
            aria-pressed={isAccepted}
            disabled={busy}
            onClick={() => onChange({ status: isAccepted ? "pending" : "accepted" })}
          >
            {t("card.accept")}
          </Button>
          <Button
            kind="secondary"
            size="sm"
            icon="X"
            aria-pressed={isRejected}
            disabled={busy}
            style={isRejected ? s.rejectActive : undefined}
            onClick={() => onChange({ status: isRejected ? "pending" : "rejected" })}
          >
            {t("card.reject")}
          </Button>
        </div>
      </div>

      <div style={s.evidence}>
        <div style={s.evidenceHead} className="mono">
          {item.evidence_url ? (
            <a href={item.evidence_url} target="_blank" rel="noreferrer noopener" style={s.evidenceLink} title={t("card.openOnGithub")}>
              {evidenceLabel(item)}
            </a>
          ) : (
            <span>{evidenceLabel(item)}</span>
          )}
          {item.evidence_url && <Icon.ExternalLink size={12} />}
        </div>
        <pre style={s.snippet} className="mono">
          {item.evidence_snippet}
        </pre>
      </div>

      <div style={s.confRow}>
        <div style={s.confTrack} aria-hidden>
          <div style={s.confFill(pct)} />
        </div>
        <span style={s.confLabel}>{t("card.confidencePct", { pct })}</span>
      </div>
    </article>
  );
}
