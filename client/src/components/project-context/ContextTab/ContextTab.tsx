/* ContextTab — attach the repository's markdown documents to an agent or a skill, in order.
   Shared by both editors. Finds the repository (active one, otherwise the first: a stale id in
   localStorage must not hide the tab) and renders its body keyed by owner and repository, so no
   draft, error, filter or pending save crosses agents, skills or repositories. While the
   repository list loads it shows a skeleton; if it failed, an error with Retry (AC-46). */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { ReviewStrategy } from "@devdigest/shared";
import { useRepos } from "@/lib/hooks";
import { useActiveRepo } from "@/lib/repo-context";
import type { DocumentSetOwner } from "@/lib/hooks/context";
import { ContextTabBody } from "./_components/ContextTabBody";
import { s } from "./styles";

export interface ContextTabProps {
  owner: DocumentSetOwner;
  /** The agent's review strategy; omitted for skills. */
  strategy?: ReviewStrategy;
}

export function ContextTab({ owner, strategy }: ContextTabProps) {
  const t = useTranslations("context");
  const router = useRouter();
  const { activeRepo, repos } = useActiveRepo();
  const reposQ = useRepos();
  const repo = activeRepo ?? repos[0] ?? null;

  if (!repo) {
    if (reposQ.isError) {
      return <ErrorState body={t("tab.reposLoadError")} onRetry={() => void reposQ.refetch()} />;
    }
    if (!reposQ.isSuccess) {
      return (
        <div style={s.loading} aria-busy="true">
          <Skeleton height={24} width={200} />
          <Skeleton height={180} />
        </div>
      );
    }
    return (
      <EmptyState
        icon="GitPullRequest"
        title={t("tab.noRepoTitle")}
        body={t("tab.noRepoBody")}
        cta={t("tab.noRepoCta")}
        onCta={() => router.push("/")}
      />
    );
  }
  return (
    <ContextTabBody
      key={`${owner.kind}:${owner.id}:${repo.id}`}
      owner={owner}
      repo={repo}
      strategy={strategy}
    />
  );
}
