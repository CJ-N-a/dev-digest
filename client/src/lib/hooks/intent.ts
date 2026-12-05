/* hooks/intent.ts — M4 PR intent. GET /pulls/:id/intent returns the stored
   intent (or null); POST derives / re-derives it with the review_intent model. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { notify } from "../toast";
import type { PrIntentRecord } from "@devdigest/shared";

export const intentKeys = {
  detail: (prId: string) => ["pr-intent", prId] as const,
};

export function usePrIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: intentKeys.detail(prId ?? ""),
    queryFn: () => api.get<PrIntentRecord | null>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

export function useDeriveIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentRecord>(`/pulls/${prId}/intent`),
    onSuccess: (data) => {
      if (prId) qc.setQueryData(intentKeys.detail(prId), data);
    },
    onError: (err: Error) => notify.error(err.message),
  });
}
