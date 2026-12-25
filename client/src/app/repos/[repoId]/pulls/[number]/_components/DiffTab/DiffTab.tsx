/* DiffTab — Files changed. Smart order groups files by role (server classifier)
   and shows the agent's current findings inside the diff; "Original order" is
   the flat GitHub-order list with the same annotations. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { DiffViewer, type DiffAnnotationApi, type DiffCommentApi } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { DEFAULT_ORDER, type DiffOrder } from "./constants";
import { buildGroupViews, groupFlaggedCount } from "./helpers";
import { s } from "./styles";
import { useFindingAnnotations } from "./useFindingAnnotations";
import { DiffToolbar } from "./_components/DiffToolbar";
import { SmartDiffGroup } from "./_components/SmartDiffGroup";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  additions: number;
  deletions: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  /** Jump target from the PR Brief (`?file=&line=`). */
  focus?: { file: string; line: number | null } | null;
}

export function DiffTab({
  prId,
  filesCount,
  additions,
  deletions,
  files,
  canComment,
  repoFullName,
  headSha,
  focus,
}: DiffTabProps) {
  const t = useTranslations("prReview");
  const tb = useTranslations("brief");
  const focusMissing = !!focus && !files.some((f) => f.path === focus.file);
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const smart = useSmartDiff(prId);
  const create = useCreatePrComment(prId);
  const found = useFindingAnnotations({ prId, reviews, repoFullName, headSha });

  const [order, setOrder] = React.useState<DiffOrder>(DEFAULT_ORDER);
  // Comments start hidden so the diff is clean by default; finding cards start shown.
  const [showComments, setShowComments] = React.useState(false);
  const [showFindings, setShowFindings] = React.useState(true);

  const commentCount = comments?.length ?? 0;
  const anyShown = showComments || showFindings;
  const toggleCount = commentCount + found.findingCount;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const annotations: DiffAnnotationApi = {
    forFile: found.forFile,
    showContent: showFindings,
    fileDot: found.fileDot,
    outsideTitle: found.outsideTitle,
  };

  const flat = <DiffViewer files={files} commenting={commenting} annotations={annotations} focus={focus} />;
  let body: React.ReactNode;
  if (order === "original" || smart.isError) {
    body = flat;
  } else if (!smart.data) {
    body = <Skeleton height={120} />;
  } else {
    body = (
      <div style={s.groups}>
        {buildGroupViews(smart.data.groups, files).map((g) => (
          <SmartDiffGroup
            key={g.role}
            role={g.role}
            files={g.files}
            flaggedCount={groupFlaggedCount(g.files, found.flagged)}
            showCounter={found.hasReview}
            commenting={commenting}
            annotations={annotations}
            focus={focus}
          />
        ))}
      </div>
    );
  }

  return (
    <section>
      <DiffToolbar
        order={order}
        onOrderChange={setOrder}
        filesCount={filesCount}
        additions={additions}
        deletions={deletions}
        toggle={{
          visible: toggleCount > 0,
          shown: anyShown,
          count: toggleCount,
          onClick: () => {
            setShowComments(!anyShown);
            setShowFindings(!anyShown);
          },
        }}
      />
      {reviews && !found.hasReview && <div style={s.noReview}>{t("smartDiff.noReviewYet")}</div>}
      {focusMissing && focus && (
        <div role="status" style={s.notInDiff}>
          {tb("fileNotInDiff")}: <span className="mono">{focus.file}</span>
        </div>
      )}
      {body}
    </section>
  );
}
