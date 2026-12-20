/* ProjectContextView — /repos/:repoId/context. Header (title, Resync), then the
   repository's documents on the left and the selected document on the right.
   States: loading rows, empty, not cloned (Retry), list error (Retry); a failed
   re-read keeps the current list. Read-only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useContextDocuments } from "@/lib/hooks/context";
import { DocumentList } from "./_components/DocumentList";
import { DocumentPane } from "./_components/DocumentPane";
import { useResync } from "./useResync";
import { s } from "./styles";

export interface ProjectContextViewProps {
  repoId: string;
  repoName: string;
}

export function ProjectContextView({ repoId, repoName }: ProjectContextViewProps) {
  const t = useTranslations("context");
  const { data, isLoading, isError, error, refetch } = useContextDocuments(repoId);
  const { resync, state, pending } = useResync(repoId);
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null);

  const documents = data?.documents ?? [];
  // A selection that disappeared after a re-read falls back to the first document.
  const selected = documents.find((d) => d.path === selectedPath) ?? documents[0] ?? null;

  const header = (
    <div style={s.header}>
      <div style={s.titleCol}>
        <h1 style={s.title}>
          {t("page.heading")}
          {" · "}
          <span className="mono" style={s.repoName}>
            {repoName || t("page.repoFallback")}
          </span>
        </h1>
        <p style={s.subtitle}>{t("page.subtitle")}</p>
      </div>
      <div style={s.actions}>
        <Button icon="RefreshCw" loading={pending} disabled={pending} onClick={resync}>
          {pending ? t("resync.running") : t("resync.button")}
        </Button>
      </div>
    </div>
  );

  let content: React.ReactNode;
  if (isLoading) {
    content = (
      <div style={s.grid}>
        <DocumentList list={undefined} selectedPath={null} onSelect={() => {}} />
      </div>
    );
  } else if (isError && !data) {
    content =
      error instanceof ApiError && error.code === "repo_not_cloned" ? (
        <ErrorState
          title={t("list.notCloned.title")}
          body={t("list.notCloned.body")}
          onRetry={() => void refetch()}
        />
      ) : (
        <ErrorState
          title={t("list.loadError")}
          body={error instanceof ApiError ? error.message : undefined}
          onRetry={() => void refetch()}
        />
      );
  } else if (documents.length === 0) {
    content = (
      <div style={s.emptyWrap}>
        <EmptyState icon="FileText" title={t("list.empty.title")} body={t("list.empty.body")} />
      </div>
    );
  } else {
    content = (
      <div style={s.grid}>
        <DocumentList list={data} selectedPath={selected?.path ?? null} onSelect={setSelectedPath} />
        {selected && <DocumentPane repoId={repoId} doc={selected} />}
      </div>
    );
  }

  return (
    <div style={s.page}>
      {header}
      {state === "started" && (
        <div aria-live="polite" style={{ ...s.banner, ...s.bannerOk }}>
          {t("resync.started")}
        </div>
      )}
      {state === "failed" && (
        <div role="alert" style={{ ...s.banner, ...s.bannerError }}>
          <span style={s.bannerTitle}>{t("resync.failedTitle")}:</span>
          {t("resync.failedBody")}
        </div>
      )}
      {content}
    </div>
  );
}
