/* hooks/smart-diff.ts — M5 Smart Diff. GET /pulls/:id/smart-diff groups the PR's
   files by role (no model call). */
"use client";

import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { usePrReviews } from "./reviews";
import type { SmartDiff } from "@devdigest/shared";

export const smartDiffKeys = {
  detail: (prId: string) => ["smart-diff", prId] as const,
};

export function useSmartDiff(prId: string | null | undefined) {
  const qc = useQueryClient();
  const { dataUpdatedAt } = usePrReviews(prId);
  const query = useQuery({
    queryKey: smartDiffKeys.detail(prId ?? ""),
    queryFn: () => api.get<SmartDiff>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });

  // Every path that refreshes ["reviews", prId] (invalidate in the mutations,
  // refetchReviews() in page.tsx) also refreshes smart-diff, from one place.
  // The first load (0 -> timestamp) is skipped: smart-diff fetches on its own at mount.
  const seen = React.useRef(dataUpdatedAt);
  React.useEffect(() => {
    if (!prId || dataUpdatedAt === seen.current) return;
    const initialLoad = seen.current === 0;
    seen.current = dataUpdatedAt;
    if (initialLoad) return;
    qc.invalidateQueries({ queryKey: smartDiffKeys.detail(prId) });
  }, [prId, dataUpdatedAt, qc]);

  return query;
}
