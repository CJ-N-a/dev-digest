/* useDocumentSetDraft — the paths the user sees in the Context tab.
   While saves are pending the visible set is the draft, so ticks show at once. Rules:
   - the newest save decides: success → drop the draft (the cache now holds the saved set);
     failure → drop the draft and flag an error, which returns to the last confirmed set;
   - the result of an older save never touches a newer draft;
   - a background refetch only changes `confirmed`, never the draft;
   - a save that finishes after the component is gone (repository switched) sets no state;
   - a save that does not change the visible order is skipped;
   - `saveSoon` (keyboard reorder) shows the new order at once but sends it after a pause, so
     only the final order is sent. `save` (tick, untick, drop) sends the full current set
     immediately and replaces a waiting `saveSoon`; unmounting sends a waiting one to the
     owner and repository this hook was created for. */
"use client";

import React from "react";
import { useSaveDocumentSet, type DocumentSetOwner } from "@/lib/hooks/context";
import { REORDER_SAVE_DEBOUNCE_MS } from "./constants";
import { samePaths } from "./helpers";

export interface DocumentSetDraft {
  /** Draft while a save is pending, otherwise the last confirmed set. */
  paths: string[];
  /** The latest save failed; cleared by the next save or `dismissError`. */
  failed: boolean;
  /** Send the set now. */
  save: (next: string[]) => void;
  /** Show the set now, send it after a pause (keyboard reorder). */
  saveSoon: (next: string[]) => void;
  dismissError: () => void;
}

interface Waiting {
  next: string[];
  seq: number;
}

export function useDocumentSetDraft(
  owner: DocumentSetOwner,
  repoId: string,
  confirmed: string[],
): DocumentSetDraft {
  const { mutateAsync } = useSaveDocumentSet(owner, repoId);
  const [draft, setDraft] = React.useState<string[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const latest = React.useRef(0);
  const mounted = React.useRef(true);
  const waiting = React.useRef<Waiting | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = React.useRef(0);
  const paths = draft ?? confirmed;

  // The newest values, for the timer and the unmount flush (which outlive a render).
  const sendRef = React.useRef(mutateAsync);
  sendRef.current = mutateAsync;
  const pathsRef = React.useRef(paths);
  pathsRef.current = paths;
  const confirmedRef = React.useRef(confirmed);
  confirmedRef.current = confirmed;

  const send = React.useCallback((next: string[], seq: number) => {
    const isLatest = () => mounted.current && seq === latest.current;
    // Nothing to save: the order equals the confirmed set and no save is still running.
    if (inflight.current === 0 && samePaths(next, confirmedRef.current)) {
      if (isLatest()) setDraft(null);
      return;
    }
    inflight.current += 1;
    sendRef.current(next).then(
      () => {
        inflight.current -= 1;
        if (isLatest()) setDraft(null);
      },
      () => {
        inflight.current -= 1;
        if (!isLatest()) return;
        setDraft(null);
        setFailed(true);
      },
    );
  }, []);

  const clearWaiting = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    waiting.current = null;
  }, []);

  const flush = React.useCallback(() => {
    const w = waiting.current;
    clearWaiting();
    if (w) send(w.next, w.seq);
  }, [clearWaiting, send]);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flush();
    };
  }, [flush]);

  const save = React.useCallback(
    (next: string[]) => {
      if (!waiting.current && samePaths(next, pathsRef.current)) return;
      clearWaiting();
      const seq = ++latest.current;
      setDraft(next);
      setFailed(false);
      send(next, seq);
    },
    [clearWaiting, send],
  );

  const saveSoon = React.useCallback(
    (next: string[]) => {
      if (samePaths(next, pathsRef.current)) return;
      if (timer.current) clearTimeout(timer.current);
      const seq = ++latest.current;
      setDraft(next);
      setFailed(false);
      waiting.current = { next, seq };
      timer.current = setTimeout(flush, REORDER_SAVE_DEBOUNCE_MS);
    },
    [flush],
  );

  const dismissError = React.useCallback(() => setFailed(false), []);

  return { paths, failed, save, saveSoon, dismissError };
}
