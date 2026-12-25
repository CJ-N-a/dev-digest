import type { BlastRadiusView } from '../../blast/domain-model/blast-radius.js';
import type { LineRange } from './ranges.js';

/** What the model may name: files it was shown, and the lines it was told about. */
export interface KnownSets {
  files: Set<string>;
  /** Known line ranges per file, sorted by start; a file without an entry has no known lines. */
  lines: Map<string, LineRange[]>;
}

/**
 * Spec Terms. Known files = the PR's files, the blast radius's changed-symbol and caller
 * files and the files of current findings. Known lines of a file = the new-side ranges of
 * its diff hunks, the blast radius caller lines in it and the start lines of current
 * findings in it (each of the last two as a one-line range).
 */
export function buildKnown(
  files: readonly { path: string; ranges: readonly LineRange[] }[],
  blast: BlastRadiusView | null,
  findings: readonly { file: string; startLine?: number }[],
): KnownSets {
  const known: KnownSets = { files: new Set(), lines: new Map() };
  const addLines = (file: string, ranges: readonly LineRange[]) => {
    if (ranges.length === 0) return;
    known.lines.set(file, [...(known.lines.get(file) ?? []), ...ranges]);
  };
  for (const f of files) {
    known.files.add(f.path);
    addLines(f.path, f.ranges);
  }
  if (blast) {
    for (const s of blast.changedSymbols) known.files.add(s.file);
    for (const d of blast.downstream) {
      for (const c of d.callers) {
        known.files.add(c.file);
        if (Number.isInteger(c.line) && c.line >= 1) addLines(c.file, [{ start: c.line, end: c.line }]);
      }
    }
  }
  for (const f of findings) {
    known.files.add(f.file);
    if (f.startLine !== undefined && Number.isInteger(f.startLine) && f.startLine >= 1) {
      addLines(f.file, [{ start: f.startLine, end: f.startLine }]);
    }
  }
  for (const ranges of known.lines.values()) ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  return known;
}
