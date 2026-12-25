/* ConventionsView — /repos/:repoId/conventions. Empty state → Run extraction;
   after a scan: header ("Detected from N sample files · last scan …", "X of Y
   accepted", Re-scan, Create skill) + one ConventionCard per candidate. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { ConventionPatch } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useConventions, useExtractConventions, useUpdateConvention } from "@/lib/hooks/conventions";
import { ConventionCard } from "./_components/ConventionCard";
import { CreateSkillModal } from "./_components/CreateSkillModal";
import { SKELETON_CARDS } from "./constants";
import { timeAgo } from "@/lib/time-ago";
import { s } from "./styles";

export interface ConventionsViewProps {
  repoId: string;
  repoName: string;
}

export function ConventionsView({ repoId, repoName }: ConventionsViewProps) {
  const t = useTranslations("conventions");
  const { data, isLoading, isError, error, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const update = useUpdateConvention(repoId);
  const [modalOpen, setModalOpen] = React.useState(false);
  // Optional subset of accepted conventions → several skills from one repo.
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  const items = data?.items ?? [];
  const scan = data?.last_scan ?? null;
  const acceptedIds = items.filter((c) => c.status === "accepted").map((c) => c.id);
  const acceptedCount = acceptedIds.length;
  // Drop picks that are no longer accepted (undo / reject).
  const picked = acceptedIds.filter((id) => selected.has(id));
  const toggle = (id: string) => (on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const scanning = extract.isPending;

  const extractError =
    extract.error instanceof ApiError && extract.error.code === "repo_not_indexed"
      ? t("page.repoNotIndexed")
      : extract.error?.message ?? (scan?.status === "failed" ? scan.error : null);

  const onChange = (id: string) => (patch: ConventionPatch) => update.mutate({ id, patch });

  const header = (
    <div style={s.header}>
      <div style={s.titleCol}>
        <h1 style={s.title}>
          {t("page.headingPrefix")}
          <span className="mono" style={s.repoName}>
            {repoName || t("page.repoFallback")}
          </span>
        </h1>
        <p style={s.subtitle}>
          {scan
            ? t("page.detectedFrom", { count: scan.sample_files, ago: timeAgo(scan.at) })
            : t("page.subtitle")}
        </p>
      </div>
      {scan && (
        <div style={s.actions}>
          <span style={s.counter} data-testid="accepted-count">
            {t("page.acceptedCount", { accepted: acceptedCount, total: items.length })}
          </span>
          <Button icon="RefreshCw" loading={scanning} disabled={scanning} onClick={() => extract.mutate()}>
            {scanning ? t("page.scanning") : t("page.rescan")}
          </Button>
          <Button kind="primary" icon="Sparkles" disabled={acceptedCount === 0} onClick={() => setModalOpen(true)}>
            {picked.length > 0 ? t("page.createSkillSelected", { count: picked.length }) : t("page.createSkill")}
          </Button>
        </div>
      )}
    </div>
  );

  let content: React.ReactNode;
  if (isLoading) {
    content = (
      <div style={s.list}>
        {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
          <Skeleton key={i} height={150} />
        ))}
      </div>
    );
  } else if (isError) {
    content = (
      <ErrorState
        title={t("page.loadError")}
        body={error instanceof ApiError ? error.message : undefined}
        onRetry={() => refetch()}
      />
    );
  } else if (!scan) {
    content = (
      <div style={s.emptyWrap}>
        <EmptyState
          icon="ListChecks"
          title={t("page.empty.title")}
          body={t("page.empty.body")}
          cta={scanning ? t("page.scanning") : t("page.empty.cta")}
          ctaLoading={scanning}
          onCta={() => extract.mutate()}
        />
      </div>
    );
  } else if (items.length === 0) {
    content = <p style={s.note}>{t("page.noCandidates")}</p>;
  } else {
    content = (
      <div style={s.list}>
        {items.map((c) => (
          <ConventionCard
            key={c.id}
            item={c}
            onChange={onChange(c.id)}
            selected={selected.has(c.id)}
            onSelect={toggle(c.id)}
          />
        ))}
      </div>
    );
  }

  return (
    <div style={s.page}>
      {header}
      {extractError && (
        <div role="alert" style={s.errorBanner}>
          <span style={s.errorTitle}>{t("page.extractionFailed")}:</span>
          {extractError}
        </div>
      )}
      {content}
      {modalOpen && (
        <CreateSkillModal
          repoId={repoId}
          repoName={repoName}
          conventionIds={picked.length > 0 ? picked : undefined}
          onClose={() => setModalOpen(false)}
          onCreated={() => setSelected(new Set())}
        />
      )}
    </div>
  );
}
