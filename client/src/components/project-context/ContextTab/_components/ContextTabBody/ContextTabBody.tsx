/* ContextTabBody — the Context tab for one repository. Remounted per repository by ContextTab.
   Visible set = the draft of `useDocumentSetDraft` over the server-confirmed set; totals and
   rows are derived from it during render. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, Modal, Skeleton } from "@devdigest/ui";
import type { ReviewStrategy } from "@devdigest/shared";
import type { Repo } from "@/lib/types";
import { useContextDocuments, useDocumentSet, type DocumentSetOwner } from "@/lib/hooks/context";
import { DocumentText } from "@/components/project-context/DocumentText";
import { SINGLE_REQUEST_STRATEGY, WARN_TOKENS_ABOVE } from "../../constants";
import {
  buildRows,
  documentLookup,
  dropPath,
  filterRows,
  movePath,
  samePaths,
  togglePath,
  totals,
} from "../../helpers";
import { useDocumentSetDraft } from "../../useDocumentSetDraft";
import { ContextRow } from "../ContextRow";
import { s } from "./styles";

const NO_PATHS: string[] = [];

export interface ContextTabBodyProps {
  owner: DocumentSetOwner;
  repo: Repo;
  strategy?: ReviewStrategy;
}

export function ContextTabBody({ owner, repo, strategy }: ContextTabBodyProps) {
  const t = useTranslations("context");
  const listQ = useContextDocuments(repo.id);
  const setQ = useDocumentSet(owner, repo.id);
  const confirmed = React.useMemo(() => setQ.data?.items.map((d) => d.path) ?? NO_PATHS, [setQ.data]);
  const draft = useDocumentSetDraft(owner, repo.id, confirmed);

  const [filter, setFilter] = React.useState("");
  const [dragPath, setDragPath] = React.useState<string | null>(null);
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  const handles = React.useRef(new Map<string, HTMLButtonElement>());
  // Set only by a reorder that changes the order; consumed by the next render of the list.
  const focusPath = React.useRef<string | null>(null);
  const previewRef = React.useRef<HTMLDivElement>(null);

  // Keep keyboard focus on the moved handle after a reorder re-renders the list.
  React.useEffect(() => {
    const path = focusPath.current;
    focusPath.current = null;
    if (path) handles.current.get(path)?.focus();
  }, [draft.paths]);

  // Escape closes the preview. Focus moves into it, so the keyboard scrolls the text, and back on close.
  React.useEffect(() => {
    if (!previewPath) return;
    const opener = document.activeElement;
    previewRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewPath(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [previewPath]);

  const setHandle = React.useCallback((path: string, el: HTMLButtonElement | null) => {
    if (el) handles.current.set(path, el);
    else handles.current.delete(path);
  }, []);

  // Loaded content stays on screen when a background refetch fails; errors show only without data.
  if (!listQ.data || !setQ.data) {
    if (listQ.isError || setQ.isError) {
      return (
        <ErrorState
          body={t("tab.loadError")}
          onRetry={() => {
            void listQ.refetch();
            void setQ.refetch();
          }}
        />
      );
    }
    return (
      <div style={s.loading} aria-busy="true">
        <Skeleton height={24} width={200} />
        <Skeleton height={180} />
      </div>
    );
  }

  const isAgent = owner.kind === "agent";
  const documents = listQ.data.documents;
  const lookup = documentLookup(documents, setQ.data);
  const rows = buildRows(draft.paths, documents, lookup);
  const visible = filterRows(rows, filter);
  const sum = totals(draft.paths, lookup, isAgent ? setQ.data.inherited : undefined);
  const showStrategyNote = isAgent && !!strategy && strategy !== SINGLE_REQUEST_STRATEGY;

  const move = (path: string, delta: number) => {
    const next = movePath(draft.paths, path, delta);
    if (samePaths(next, draft.paths)) return; // at the end of the list: nothing moves
    focusPath.current = path;
    draft.saveSoon(next);
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("tab.title")}</h2>
        <Badge color="var(--text-secondary)">
          {isAgent
            ? t("tab.attachedOfAgent", { attached: draft.paths.length, total: rows.length })
            : t("tab.attachedOfSkill", { attached: draft.paths.length })}
        </Badge>
        <span className="mono" style={s.repo}>
          {repo.full_name}
        </span>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("tab.filterPlaceholder")}
            aria-label={t("tab.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("tab.orderHint")}</p>

      <div style={s.totals} aria-live="polite">
        <span>{t(isAgent ? "tab.totalAgent" : "tab.totalSkill", { tokens: sum.tokens })}</span>
        {isAgent && sum.inheritedOnlyCount > 0 && (
          <span>
            {t("tab.inherited", { count: sum.inheritedOnlyCount, tokens: sum.inheritedOnlyTokens })}
          </span>
        )}
      </div>
      {showStrategyNote && <p style={s.note}>{t("tab.strategyNote")}</p>}
      {isAgent && sum.tokens > WARN_TOKENS_ABOVE && (
        <p style={s.warning} role="status">
          {t("tab.tooLarge")}
        </p>
      )}
      {draft.failed && (
        <p style={s.error} role="alert">
          {t("tab.saveError")}
        </p>
      )}

      <ul style={s.list} aria-label={t("tab.title")}>
        {visible.map((row) => (
          <ContextRow
            key={row.path}
            row={row}
            dragging={dragPath === row.path}
            canDrop={dragPath !== null}
            setHandle={setHandle}
            onToggle={(p) => draft.save(togglePath(draft.paths, p))}
            onMove={move}
            onDragStart={setDragPath}
            onDragEnd={() => setDragPath(null)}
            onDrop={(target) => {
              if (dragPath && dragPath !== target) draft.save(dropPath(draft.paths, dragPath, target));
              setDragPath(null);
            }}
            onPreview={setPreviewPath}
          />
        ))}
      </ul>
      {visible.length === 0 && (
        <div style={s.muted}>{rows.length === 0 ? t("tab.noDocuments") : t("tab.noMatch")}</div>
      )}

      {previewPath && (
        <Modal title={previewPath} onClose={() => setPreviewPath(null)} width={800}>
          <div ref={previewRef} tabIndex={0} style={s.preview}>
            <DocumentText repoId={repo.id} path={previewPath} />
          </div>
        </Modal>
      )}
    </div>
  );
}
