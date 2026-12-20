/* ContextRow — one document of the Context tab: drag/Up/Down handle (attached rows only),
   checkbox, path, label/status badges, token estimate and a Preview button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import { DocumentBadges } from "@/components/project-context/DocumentBadges";
import { REORDER_KEYS } from "../../constants";
import { isTickBlocked, tokensOf, type ContextRow as Row } from "../../helpers";
import { s } from "./styles";

export interface ContextRowProps {
  row: Row;
  dragging: boolean;
  setHandle: (path: string, el: HTMLButtonElement | null) => void;
  onToggle: (path: string) => void;
  onMove: (path: string, delta: number) => void;
  onDragStart: (path: string) => void;
  onDragEnd: () => void;
  onDrop: (path: string) => void;
  onPreview: (path: string) => void;
  canDrop: boolean;
}

export function ContextRow({
  row,
  dragging,
  setHandle,
  onToggle,
  onMove,
  onDragStart,
  onDragEnd,
  onDrop,
  onPreview,
  canDrop,
}: ContextRowProps) {
  const t = useTranslations("context");
  const tokens = tokensOf(row);
  return (
    <li
      data-testid="context-row"
      style={s.row(row.attached, dragging)}
      onDragOver={(e) => {
        if (canDrop && row.attached) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (row.attached) onDrop(row.path);
      }}
    >
      <button
        type="button"
        ref={(el) => setHandle(row.path, el)}
        draggable={row.attached}
        disabled={!row.attached}
        aria-label={t("tab.reorder", { path: row.path })}
        title={row.attached ? t("tab.reorderHint") : undefined}
        style={s.handle(row.attached)}
        onDragStart={(e) => {
          onDragStart(row.path);
          e.dataTransfer?.setData("text/plain", row.path);
        }}
        onDragEnd={onDragEnd}
        onKeyDown={(e) => {
          const delta = REORDER_KEYS[e.key];
          if (delta == null || !row.attached) return;
          e.preventDefault();
          onMove(row.path, delta);
        }}
      >
        <Icon.Menu size={14} />
      </button>
      <Checkbox
        checked={row.attached}
        disabled={isTickBlocked(row)}
        onChange={() => onToggle(row.path)}
        label={
          <span className="mono" style={s.path}>
            {row.path}
          </span>
        }
      />
      <DocumentBadges label={row.label} status={row.status} />
      <span style={s.spacer} />
      <span className="tnum" style={s.tokens}>
        {t("tab.tokens", { count: tokens })}
      </span>
      <button
        type="button"
        style={s.handle(row.status === "ok")}
        disabled={row.status !== "ok"}
        aria-label={t("tab.preview", { path: row.path })}
        title={t("tab.previewTitle")}
        onClick={() => onPreview(row.path)}
      >
        <Icon.Eye size={14} />
      </button>
    </li>
  );
}
