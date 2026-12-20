/* useResync — the Resync button's state: request a resync of the local copy and,
   once accepted, re-read the documents every 5 s, 12 times, then stop. A second
   click restarts the count; the timer is cleared on unmount (the page is keyed by
   repository, so a repository change unmounts it too). A `degraded` answer counts
   as a failed request (A2). */
"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { contextKeys } from "@/lib/hooks/context";
import { RESYNC_POLL_COUNT, RESYNC_POLL_MS } from "./constants";

export type ResyncState = "idle" | "started" | "failed";

export function useResync(repoId: string) {
  const qc = useQueryClient();
  const mutation = useResyncRepoIntel(repoId);
  const { mutate } = mutation;
  const [state, setState] = React.useState<ResyncState>("idle");
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = React.useCallback(() => {
    if (timer.current != null) clearInterval(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);

  const resync = React.useCallback(() => {
    stop();
    setState("idle");
    mutate(undefined, {
      onSuccess: (res) => {
        if (res.degraded) {
          setState("failed");
          return;
        }
        setState("started");
        let ticks = 0;
        timer.current = setInterval(() => {
          ticks += 1;
          // Re-reads the list and the open document together (A9); a failed re-read keeps the data.
          void qc.invalidateQueries({ queryKey: contextKeys.all });
          if (ticks >= RESYNC_POLL_COUNT) stop();
        }, RESYNC_POLL_MS);
      },
      onError: () => setState("failed"),
    });
  }, [mutate, qc, stop]);

  return { resync, state, pending: mutation.isPending };
}
