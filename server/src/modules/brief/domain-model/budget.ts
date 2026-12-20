import type { BriefInput, BriefInputKind } from '@devdigest/shared';

/**
 * Input budget (AC-55..AC-57). Pure: no I/O. Size is `ceil(chars / 4)`, the same estimate as `approxTokens`.
 */

/** Overall limit of the first model request, in estimated tokens (AC-55). */
export const BRIEF_BUDGET_TOKENS = 8000;

/** Separator between user-message parts; counted in the estimate. */
export const PART_SEPARATOR = '\n\n';

export interface BudgetPart {
  /** Section name, opaque to the budget. */
  name: string;
  kind: BriefInputKind;
  ref: string | null;
  text: string;
  /**
   * Cut position from AC-56: 1 is cut first. `null` = protected, never cut.
   * Among parts with the same rank the one that comes later in `parts` is cut first.
   */
  cutRank: number | null;
  /** Progressively shorter versions of `text`, tried in order before the part is left out. */
  levels?: string[];
}

export interface BudgetCut {
  kind: BriefInputKind;
  ref: string | null;
  status: 'shortened' | 'left_out';
}

export interface BudgetResult {
  /** The parts that remain (left-out ones removed, shortened ones with their shorter text). */
  parts: BudgetPart[];
  cuts: BudgetCut[];
  /** True when only protected parts remain and the request is still over the limit (CR-3). */
  overBudget: boolean;
  /** Estimated tokens of system + user message after cutting. */
  tokens: number;
}

/** Fixed note, never input text. */
export const OVER_BUDGET_NOTE = 'request over the input budget: only protected parts remain';

/**
 * Merge budget cuts into the recorded inputs (AC-57). A cut replaces the entry of the same kind and ref when that
 * entry is `ok` or `shortened`; otherwise (e.g. `incomplete`) the cut is appended so the earlier status survives.
 * Over budget with protected parts only (CR-3) adds one `files` entry with status `incomplete`.
 */
export function mergeCuts(inputs: BriefInput[], cuts: BudgetCut[], overBudget: boolean): BriefInput[] {
  const out = [...inputs];
  for (const c of cuts) {
    const entry: BriefInput = {
      kind: c.kind,
      ref: c.ref,
      status: c.status,
      note: c.status === 'shortened' ? 'shortened for the input budget' : 'left out for the input budget',
    };
    const i = out.findIndex((x) => x.kind === c.kind && x.ref === c.ref && (x.status === 'ok' || x.status === 'shortened'));
    if (i >= 0) out[i] = entry;
    else out.push(entry);
  }
  if (overBudget) out.push({ kind: 'files', ref: null, status: 'incomplete', note: OVER_BUDGET_NOTE });
  return out;
}

const tokensOf = (chars: number) => Math.ceil(chars / 4);

function estimate(systemChars: number, parts: BudgetPart[]): number {
  const user = parts.reduce((n, p) => n + p.text.length, 0) + PART_SEPARATOR.length * Math.max(0, parts.length - 1);
  return tokensOf(systemChars + user);
}

/**
 * Cut parts in AC-56 order until system + user fit `limitTokens`. Protected parts are never cut.
 * Terminates: every cuttable part moves through finitely many levels and then leaves, so there are at most
 * `sum(levels + 1)` steps; when nothing cuttable is left the loop stops and reports `overBudget`.
 */
export function fitBudget(systemChars: number, input: BudgetPart[], limitTokens: number): BudgetResult {
  let parts = input.map((p) => ({ ...p }));
  const level = new Map<BudgetPart, number>(); // part -> number of shorter versions already applied
  const cuts: BudgetCut[] = [];
  const record = (kind: BriefInputKind, ref: string | null, status: BudgetCut['status']) => {
    const i = cuts.findIndex((c) => c.kind === kind && c.ref === ref);
    if (i >= 0) cuts[i] = { kind, ref, status };
    else cuts.push({ kind, ref, status });
  };

  while (estimate(systemChars, parts) > limitTokens) {
    let target: BudgetPart | null = null;
    for (const p of parts) {
      if (p.cutRank === null) continue;
      if (!target || p.cutRank <= target.cutRank!) target = p; // `<=`: the later part wins a tie
    }
    if (!target) break;
    const t = target;
    const done = level.get(t) ?? 0;
    const next = t.levels?.[done];
    if (next !== undefined) {
      t.text = next;
      level.set(t, done + 1);
      record(t.kind, t.ref, 'shortened');
    } else {
      parts = parts.filter((p) => p !== t);
      record(t.kind, t.ref, 'left_out');
    }
  }

  const tokens = estimate(systemChars, parts);
  return { parts, cuts, overBudget: tokens > limitTokens, tokens };
}
