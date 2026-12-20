/* DocumentList — the repository's documents as keyboard-reachable buttons (file
   name + folder path, label/status, token estimate), placeholder rows while
   loading, and the "N files · ≈ T tokens total" summary under the list. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import type { ContextDocumentList } from "@devdigest/shared";
import { DocumentBadges } from "@/components/project-context/DocumentBadges";
import { splitPath } from "../../helpers";
import { SKELETON_ROWS } from "../../constants";
import { s } from "./styles";

export interface DocumentListProps {
  /** `undefined` while loading. */
  list: ContextDocumentList | undefined;
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

export function DocumentList({ list, selectedPath, onSelect }: DocumentListProps) {
  const t = useTranslations("context");
  if (!list) {
    return (
      <div style={s.card} aria-busy="true">
        <div style={s.skeletons}>
          {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
            <Skeleton key={i} height={38} />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={s.card}>
      <ul style={s.list} aria-label={t("list.label")}>
        {list.documents.map((d) => {
          const { name, folder } = splitPath(d.path);
          const selected = d.path === selectedPath;
          return (
            <li key={d.path}>
              <button
                type="button"
                style={s.row(selected)}
                aria-current={selected ? "true" : undefined}
                onClick={() => onSelect(d.path)}
              >
                <span style={s.nameLine}>
                  <span style={s.name}>{name}</span>
                </span>
                {folder && (
                  <span className="mono" style={s.folder}>
                    {folder}
                  </span>
                )}
                <span style={s.meta}>
                  <DocumentBadges label={d.label} status={d.status} />
                  {d.tokens != null && (
                    <span className="tnum" style={s.tokens}>
                      {t("list.tokens", { count: d.tokens })}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div style={s.summary} data-testid="documents-summary">
        {t("list.summary", { count: list.documents.length, tokens: list.total_tokens })}
      </div>
    </div>
  );
}
