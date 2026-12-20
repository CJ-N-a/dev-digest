/* hooks/context.ts — Project Context (SPEC-01): the markdown documents of a repository.
     GET /repos/:id/context                 → ContextDocumentList (with usage counts)
     GET /repos/:id/context/document?path=  → ContextDocumentText
   Files and document sets change outside this page, so both queries refetch on mount. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ContextDocumentList, ContextDocumentText, DocumentSet } from "@devdigest/shared";
import { api } from "../api";

/** Who a document set belongs to: an agent or a skill. */
export interface DocumentSetOwner {
  kind: "agent" | "skill";
  id: string;
}

/* Document set keys sit under `all` on purpose: a resync of the page re-reads sets too (a
   file may have vanished). That is safe because the cache only ever holds a set the server
   confirmed; unsaved ticks live in `useDocumentSetDraft`, which a refetch never touches. */
export const contextKeys = {
  all: ["context"] as const,
  list: (repoId: string) => ["context", "list", repoId] as const,
  document: (repoId: string, path: string) => ["context", "document", repoId, path] as const,
  set: (owner: DocumentSetOwner, repoId: string) => ["context", "set", owner.kind, owner.id, repoId] as const,
  sets: (kind: DocumentSetOwner["kind"]) => ["context", "set", kind] as const,
};

const setUrl = (owner: DocumentSetOwner) => `/${owner.kind}s/${owner.id}/context`;

export function useContextDocuments(repoId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.list(repoId ?? ""),
    queryFn: () => api.get<ContextDocumentList>(`/repos/${repoId}/context`),
    enabled: !!repoId,
    refetchOnMount: "always",
    // A 409 `repo_not_cloned` is shown with its own Retry button, not retried here.
    retry: false,
  });
}

/** `path` is URL-encoded; pass `null` to skip the request (e.g. a document that is not `ok`). */
export function useContextDocument(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.document(repoId ?? "", path ?? ""),
    queryFn: () =>
      api.get<ContextDocumentText>(`/repos/${repoId}/context/document?path=${encodeURIComponent(path ?? "")}`),
    enabled: !!repoId && !!path,
    refetchOnMount: "always",
    retry: false,
  });
}

/** The server-confirmed document set of an agent or skill for one repository. */
export function useDocumentSet(owner: DocumentSetOwner, repoId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.set(owner, repoId ?? ""),
    queryFn: () => api.get<DocumentSet>(`${setUrl(owner)}?repo_id=${encodeURIComponent(repoId ?? "")}`),
    enabled: !!repoId,
    refetchOnMount: "always",
    retry: false,
  });
}

/**
 * Replace the whole document set. Not optimistic: the cache only ever receives a response
 * the server sent. `scope` queues the PUTs of one owner and repository, so they run one
 * after another and finish in the order they were started.
 */
export function useSaveDocumentSet(owner: DocumentSetOwner, repoId: string) {
  const qc = useQueryClient();
  const key = contextKeys.set(owner, repoId);
  return useMutation<DocumentSet, Error, string[]>({
    scope: { id: `context-set:${owner.kind}:${owner.id}:${repoId}` },
    mutationFn: async (paths) => {
      // A refetch that started before this PUT must not land after it with the old set.
      await qc.cancelQueries({ queryKey: key });
      return api.put<DocumentSet>(setUrl(owner), { repo_id: repoId, paths });
    },
    onSuccess: async (saved) => {
      // A refetch that started while the PUT was in flight may carry the old set.
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<DocumentSet>(key, saved);
    },
    onSettled: () => {
      // Usage counts change; a skill's documents also change the agents' inherited sets.
      void qc.invalidateQueries({ queryKey: contextKeys.list(repoId) });
      if (owner.kind === "skill") void qc.invalidateQueries({ queryKey: contextKeys.sets("agent") });
    },
  });
}
