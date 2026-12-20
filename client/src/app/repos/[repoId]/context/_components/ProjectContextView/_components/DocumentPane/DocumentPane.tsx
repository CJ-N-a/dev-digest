/* DocumentPane — the selected document: name, folder, label/status, token
   estimate, "Used by N agents", and its text (DocumentText). A document that is
   not `ok` shows its status instead and makes no text request. Read-only: no
   control creates, edits or deletes a document. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ContextDocumentList } from "@devdigest/shared";
import { DocumentBadges } from "@/components/project-context/DocumentBadges";
import { DocumentText } from "@/components/project-context/DocumentText";
import { splitPath } from "../../helpers";
import { s } from "./styles";

export interface DocumentPaneProps {
  repoId: string;
  doc: ContextDocumentList["documents"][number];
}

export function DocumentPane({ repoId, doc }: DocumentPaneProps) {
  const t = useTranslations("context");
  const { name, folder } = splitPath(doc.path);
  return (
    <section style={s.pane} aria-label={doc.path}>
      <div style={s.head}>
        <h2 style={s.name}>{name}</h2>
        {folder && (
          <div className="mono" style={s.folder}>
            {folder}
          </div>
        )}
        <div style={s.meta}>
          <DocumentBadges label={doc.label} status={doc.status} />
          <span className="tnum">{doc.tokens != null ? t("pane.tokens", { count: doc.tokens }) : t("pane.noTokens")}</span>
          <span className="tnum">{t("pane.usedBy", { count: doc.used_by_agents })}</span>
        </div>
      </div>
      <div style={s.body}>
        {doc.status === "ok" ? (
          <DocumentText key={doc.path} repoId={repoId} path={doc.path} />
        ) : (
          <p style={s.statusNote}>{t(`pane.statusBody.${doc.status}`)}</p>
        )}
      </div>
    </section>
  );
}
