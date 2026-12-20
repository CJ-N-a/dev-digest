import type { BriefInput } from "@devdigest/shared";

/** kind -> statuses that have a message in `brief.json` (`inputs.<kind>.<status>`). */
const KNOWN_PAIRS: Record<string, readonly string[]> = {
  description: ["missing", "shortened", "left_out"],
  issue: ["unavailable", "skipped", "shortened", "left_out"],
  intent: ["missing", "out_of_date"],
  blast: ["missing", "incomplete", "shortened"],
  files: ["shortened"],
  findings: ["missing", "shortened", "left_out"],
  document: ["skipped", "shortened", "left_out"],
  pr_data: ["unavailable"],
};

export interface MissingDataItem {
  kind: BriefInput["kind"];
  status: BriefInput["status"];
  /** Message key under `brief` for this pair; null when only the fallback applies. */
  key: string | null;
}

export function hasInputMessage(kind: string, status: string): boolean {
  return KNOWN_PAIRS[kind]?.includes(status) ?? false;
}

/** Inputs that were not used as-is (any status but `ok`), in saved order. */
export function missingDataItems(inputs: BriefInput[]): MissingDataItem[] {
  return inputs
    .filter((i) => i.status !== "ok")
    .map((i) => ({
      kind: i.kind,
      status: i.status,
      key: hasInputMessage(i.kind, i.status) ? `inputs.${i.kind}.${i.status}` : null,
    }));
}
