/* hooks/blast.ts — M7 Blast radius. GET /pulls/:id/blast (pure index read, no model call). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadiusResponse } from "@devdigest/shared";

export const blastKeys = {
  all: ["blast"] as const,
  detail: (prId: string) => ["blast", prId] as const,
};

export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastKeys.detail(prId ?? ""),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
