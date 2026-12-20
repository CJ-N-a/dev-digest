/* Project Context — /repos/:repoId/context. Thin route: shell + breadcrumb;
   the page lives in ProjectContextView. Keyed by repo so no state crosses repositories. */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ProjectContextView } from "./_components/ProjectContextView";

export default function ProjectContextPage() {
  const t = useTranslations("context");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const crumb = [{ label: t("page.crumb") }];

  return (
    <AppShell crumb={crumb}>
      {repoNotFound ? (
        <RepoNotFound />
      ) : (
        <ProjectContextView key={repoId} repoId={repoId} repoName={activeRepo?.full_name ?? ""} />
      )}
    </AppShell>
  );
}
