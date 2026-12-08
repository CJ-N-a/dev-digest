/* Generic line-annotation slots for the DiffViewer. Domain-free: the feature
   (e.g. the Files changed tab) decides what a marker/content is. Pure helpers
   + the API shape the viewer needs. */
import type { ReactNode } from "react";
import { lineKey } from "./comments";
import type { Line } from "./helpers";

/**
 * One annotation anchored to a new-file (RIGHT) line. `active` shows the
 * stripe, marker and file dot; inactive ones render only `content`.
 */
export interface DiffLineAnnotation {
  id: string;
  line: number;
  active: boolean;
  stripeColor: string;
  marker: ReactNode;
  content: ReactNode;
}

export interface DiffAnnotationApi {
  forFile: (path: string) => DiffLineAnnotation[];
  /** When false, `content` (cards) is hidden; stripe, marker and dot stay. */
  showContent: boolean;
  fileDot: { color: string; label: string };
  outsideTitle: string;
}

/** Split annotations into ones whose RIGHT line is rendered (keyed) and the rest (outside). */
export function partitionAnnotations(
  list: DiffLineAnnotation[],
  renderedKeys: Set<string>,
): { byKey: Map<string, DiffLineAnnotation[]>; outside: DiffLineAnnotation[] } {
  const byKey = new Map<string, DiffLineAnnotation[]>();
  const outside: DiffLineAnnotation[] = [];
  for (const a of list) {
    const key = lineKey("RIGHT", a.line);
    if (key && renderedKeys.has(key)) {
      const bucket = byKey.get(key) ?? [];
      bucket.push(a);
      byKey.set(key, bucket);
    } else {
      outside.push(a);
    }
  }
  return { byKey, outside };
}

/** Annotations for a parsed line; only add/ctx lines have a RIGHT number. */
export function annotationsForLine(
  ln: Line,
  byKey: Map<string, DiffLineAnnotation[]>,
): DiffLineAnnotation[] {
  if (ln.kind !== "add" && ln.kind !== "ctx") return [];
  const key = lineKey("RIGHT", ln.newNo);
  return key ? (byKey.get(key) ?? []) : [];
}
