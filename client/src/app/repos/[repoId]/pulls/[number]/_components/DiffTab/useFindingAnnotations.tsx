/* useFindingAnnotations — turns the PR's current findings into the generic
   annotation slots the shared DiffViewer renders (stripe, pill, card, dot). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import type { DiffLineAnnotation } from "@/components/diff-viewer";
import { useFindingAction } from "@/lib/hooks/reviews";
import type { ReviewRecord } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { FindingPill } from "./_components/FindingPill";
import { FINDING_DOT_COLOR } from "./constants";
import { currentFindings, findingsByPath, flaggedPaths, hasCurrentReview, isActiveFinding } from "./helpers";

export function useFindingAnnotations({
  prId,
  reviews,
  repoFullName,
  headSha,
}: {
  prId: string | null;
  reviews: ReviewRecord[] | undefined;
  repoFullName?: string | null;
  headSha?: string | null;
}) {
  const action = useFindingAction();
  const t = useTranslations("prReview");
  const current = React.useMemo(() => currentFindings(reviews ?? []), [reviews]);
  const byPath = React.useMemo(() => findingsByPath(current), [current]);
  const flagged = React.useMemo(() => flaggedPaths(current), [current]);
  const { mutate, isPending } = action;

  const forFile = React.useCallback(
    (path: string): DiffLineAnnotation[] =>
      (byPath.get(path) ?? []).map((f) => ({
        id: f.id,
        line: f.start_line,
        active: isActiveFinding(f),
        stripeColor: SEV[f.severity].c,
        marker: <FindingPill severity={f.severity} />,
        // Never pass `focused` here: FindingCard's border shorthand warns when it flips.
        content: (
          <FindingCard
            f={f}
            defaultExpanded
            pending={isPending}
            repoFullName={repoFullName}
            headSha={headSha}
            onAction={(act) => mutate({ findingId: f.id, action: act, ...(prId ? { prId } : {}) })}
          />
        ),
      })),
    [byPath, isPending, repoFullName, headSha, mutate, prId],
  );

  return {
    forFile,
    flagged,
    hasReview: hasCurrentReview(reviews ?? []),
    findingCount: current.length,
    fileDot: { color: FINDING_DOT_COLOR, label: t("smartDiff.fileHasFindings") },
    outsideTitle: t("smartDiff.outsideDiff"),
  };
}
