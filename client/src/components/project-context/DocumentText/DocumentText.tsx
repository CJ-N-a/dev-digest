/* DocumentText — the text of one repository document rendered as markdown, with
   its own loading, error (+ Retry) states. Shared by the Project Context page and
   the Context tab's preview dialog: no page-specific logic. Images stay inert
   (Markdown shows description and address as text). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useContextDocument } from "@/lib/hooks/context";
import { SKELETON_LINES } from "./constants";
import { s } from "./styles";

export interface DocumentTextProps {
  repoId: string;
  path: string;
}

export function DocumentText({ repoId, path }: DocumentTextProps) {
  const t = useTranslations("context");
  const { data, isLoading, isError, error, refetch } = useContextDocument(repoId, path);

  if (isLoading) {
    return (
      <div style={s.skeleton} aria-busy="true">
        {Array.from({ length: SKELETON_LINES }).map((_, i) => (
          <Skeleton key={i} height={14} width={i % 3 === 2 ? "60%" : "100%"} />
        ))}
      </div>
    );
  }
  // A failed background refetch keeps the text already loaded.
  if (isError && !data) {
    return (
      <ErrorState
        title={t("document.loadError")}
        body={error instanceof ApiError ? error.message : undefined}
        onRetry={() => void refetch()}
      />
    );
  }
  if (!data || data.text.trim() === "") {
    return <p style={s.empty}>{t("document.empty")}</p>;
  }
  return (
    <div style={s.text}>
      <Markdown variant="document">{data.text}</Markdown>
    </div>
  );
}
