/* SmartDiffGroup — one role group: sticky header (colour, label, description,
   findings counter, file count) and, when open, the files' diff. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { DiffViewer, type DiffAnnotationApi, type DiffCommentApi } from "@/components/diff-viewer";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import { COLLAPSED_ROLES, ROLE_META } from "../../constants";
import { s } from "./styles";

interface SmartDiffGroupProps {
  role: SmartDiffRole;
  files: PrFile[];
  flaggedCount: number;
  showCounter: boolean;
  commenting?: DiffCommentApi;
  annotations?: DiffAnnotationApi;
  /** Jump target; the group holding its file opens. */
  focus?: { file: string; line: number | null } | null;
}

export function SmartDiffGroup({ role, files, flaggedCount, showCounter, commenting, annotations, focus }: SmartDiffGroupProps) {
  const t = useTranslations("prReview");
  const holdsFocus = !!focus && files.some((f) => f.path === focus.file);
  const [open, setOpen] = React.useState(holdsFocus || !COLLAPSED_ROLES.has(role));
  React.useEffect(() => {
    if (holdsFocus) setOpen(true);
  }, [holdsFocus, focus?.file, focus?.line]);
  const meta = ROLE_META[role];
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.header}>
        <Icon.ChevronRight size={13} style={s.chevron(open)} />
        <span style={s.swatch(meta.color)} />
        <span style={s.label}>{t(`smartDiff.${meta.labelKey}`)}</span>
        <span style={s.description}>{t(`smartDiff.${meta.descriptionKey}`)}</span>
        <span style={s.spacer} />
        {showCounter && flaggedCount > 0 && (
          <span aria-label={t("smartDiff.groupFindingFiles", { count: flaggedCount })} style={s.counter}>
            <span style={s.dot} />
            {flaggedCount}
          </span>
        )}
        <span style={s.count}>{t("smartDiff.filesCount", { count: files.length })}</span>
      </button>
      {open && (
        <div style={s.body}>
          <DiffViewer files={files} commenting={commenting} annotations={annotations} focus={focus} />
        </div>
      )}
    </div>
  );
}
