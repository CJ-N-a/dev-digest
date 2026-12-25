/* hooks/brief.ts — PR Brief. GET /pulls/:id/brief returns the saved brief (or
   null); POST generates / regenerates it with the Risk Brief model. Errors are
   shown inline by the block (no toast), so the mutation has no onError. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrBriefRecord } from "@devdigest/shared";

export const briefKeys = {
  detail: (prId: string) => ["pr-brief", prId] as const,
};

export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.detail(prId ?? ""),
    queryFn: () => api.get<PrBriefRecord | null>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefRecord>(`/pulls/${prId}/brief`),
    onSuccess: (data) => {
      if (prId) qc.setQueryData(briefKeys.detail(prId), data);
    },
  });
}
