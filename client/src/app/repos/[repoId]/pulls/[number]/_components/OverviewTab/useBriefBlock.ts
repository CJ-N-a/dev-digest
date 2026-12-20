"use client";

import { ApiError } from "@/lib/api";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";

/** Loads the saved brief and wires generation; the old brief stays on a failed regeneration. */
export function useBriefBlock(prId: string | null) {
  const query = usePrBrief(prId);
  const gen = useGenerateBrief(prId);
  const err = gen.error;
  return {
    brief: query.data ?? null,
    isLoading: query.isLoading,
    loadError: query.isError,
    retryLoad: () => void query.refetch(),
    generate: () => gen.mutate(),
    pending: gen.isPending,
    generateError: gen.isError ? (err instanceof ApiError ? err.message : (err?.message ?? null)) : null,
  };
}
