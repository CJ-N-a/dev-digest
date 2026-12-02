/* hooks/conventions.ts — React Query hooks for the M3 Conventions Extractor
   (/repos/:repoId/conventions). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ConventionItem,
  ConventionList,
  ConventionPatch,
  ConventionSkillCreate,
  ConventionSkillDraft,
  Skill,
} from "@devdigest/shared";
import { skillKeys } from "./skills";

export const conventionKeys = {
  list: (repoId: string) => ["conventions", repoId] as const,
};

export function useConventions(repoId: string) {
  return useQuery({
    queryKey: conventionKeys.list(repoId),
    queryFn: () => api.get<ConventionList>(`/repos/${repoId}/conventions`),
    enabled: !!repoId,
  });
}

/** POST …/extract — one model call; on failure the server also records a failed scan. */
export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ConventionList>(`/repos/${repoId}/conventions/extract`),
    onSuccess: (data) => qc.setQueryData(conventionKeys.list(repoId), data),
    onError: () => qc.invalidateQueries({ queryKey: conventionKeys.list(repoId) }),
  });
}

/** PATCH one convention (accept / reject / undo / edit rule), applied optimistically. */
export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  const key = conventionKeys.list(repoId);
  return useMutation<ConventionItem, Error, { id: string; patch: ConventionPatch }, { prev?: ConventionList }>({
    mutationFn: ({ id, patch }) => api.patch<ConventionItem>(`/repos/${repoId}/conventions/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ConventionList>(key);
      if (prev) {
        qc.setQueryData<ConventionList>(key, {
          ...prev,
          items: prev.items.map((c) =>
            c.id === id
              ? {
                  ...c,
                  ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
                  ...(patch.status !== undefined ? { status: patch.status, accepted: patch.status === "accepted" } : {}),
                }
              : c,
          ),
        });
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
    },
    onSuccess: (item) => {
      const cur = qc.getQueryData<ConventionList>(key);
      if (cur) qc.setQueryData<ConventionList>(key, { ...cur, items: cur.items.map((c) => (c.id === item.id ? item : c)) });
    },
  });
}

/** Draft of the skill from the accepted conventions — writes nothing. */
export function useConventionSkillDraft(repoId: string) {
  return useMutation({
    mutationFn: (conventionIds?: string[]) =>
      api.post<ConventionSkillDraft>(`/repos/${repoId}/conventions/skill-draft`, {
        ...(conventionIds ? { convention_ids: conventionIds } : {}),
      }),
  });
}

export function useCreateConventionSkill(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConventionSkillCreate) => api.post<Skill>(`/repos/${repoId}/conventions/skill`, input),
    onSuccess: (skill) => {
      qc.invalidateQueries({ queryKey: skillKeys.list() });
      qc.setQueryData(skillKeys.detail(skill.id), skill);
    },
  });
}
