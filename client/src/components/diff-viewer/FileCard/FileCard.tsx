/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { s, chevronFor } from "../styles";
import { annotationsForLine, partitionAnnotations, type DiffAnnotationApi } from "../annotations";
import { CodeLine } from "../CodeLine";
import { OutsideAnnotations } from "../OutsideAnnotations";
import { OutdatedComments } from "../OutdatedComments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

export function FileCard({
  file,
  commenting,
  annotations,
  focused,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  annotations?: DiffAnnotationApi;
  /** Set only on the card a jump targets: it opens and scrolls into view. */
  focused?: { line: number | null };
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    !!focused || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const cardRef = React.useRef<HTMLDivElement>(null);
  const isFocused = !!focused;
  const focusedLine = focused?.line ?? null;
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  React.useEffect(() => {
    if (isFocused) setOpen(true);
  }, [isFocused, focusedLine]);
  // Runs after the body is rendered (also after a closed card opens), so the
  // target row exists. Rows are matched by number, not by a selector built from input.
  React.useEffect(() => {
    if (!isFocused || !open) return;
    let target: Element | undefined;
    if (focusedLine !== null) {
      target = Array.from(cardRef.current?.querySelectorAll("[data-new-line]") ?? []).find(
        (el) => Number(el.getAttribute("data-new-line")) === focusedLine
      );
    }
    const el = (target ?? cardRef.current) as HTMLElement | null | undefined;
    el?.scrollIntoView?.({ block: target ? "center" : "start" });
  }, [isFocused, focusedLine, open, lines]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const renderedKeys = React.useMemo(() => {
    const keys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) keys.add(k);
    return keys;
  }, [lines]);
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, renderedKeys]);

  const list = React.useMemo(() => annotations?.forFile(file.path) ?? [], [annotations, file.path]);
  const { byKey, outside } = React.useMemo(
    () => partitionAnnotations(list, renderedKeys),
    [list, renderedKeys],
  );
  const hasActive = list.some((a) => a.active);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div ref={cardRef} style={s.fileCard}>
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span style={s.pathWrap}>
          <span className="mono" style={s.filePath}>
            {file.path}
          </span>
          {hasActive && annotations && (
            <span
              role="img"
              aria-label={annotations.fileDot.label}
              style={s.fileDot(annotations.fileDot.color)}
            />
          )}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                annotations={annotationsForLine(ln, byKey)}
                showAnnotationContent={!!annotations?.showContent}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {annotations?.showContent && (
            <OutsideAnnotations title={annotations.outsideTitle} annotations={outside} />
          )}
        </div>
      )}
    </div>
  );
}
