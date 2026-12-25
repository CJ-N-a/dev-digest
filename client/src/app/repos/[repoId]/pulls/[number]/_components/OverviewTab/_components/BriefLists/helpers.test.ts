import { describe, it, expect } from "vitest";
import type { BriefInput } from "@devdigest/shared";
import brief from "../../../../../../../../../../messages/en/brief.json";
import { hasInputMessage, missingDataItems } from "./helpers";

const input = (kind: BriefInput["kind"], status: BriefInput["status"]): BriefInput => ({
  kind,
  status,
  ref: null,
  note: null,
});

/** The kind/status pairs the plan (step 6) gives a message to. */
const PAIRS: [BriefInput["kind"], BriefInput["status"], string][] = [
  ["description", "missing", "No PR description"],
  ["description", "shortened", "PR description shortened"],
  ["description", "left_out", "PR description left out"],
  ["issue", "unavailable", "Linked issue unavailable"],
  ["issue", "skipped", "Linked issue skipped"],
  ["issue", "shortened", "Linked issue shortened"],
  ["issue", "left_out", "Linked issue left out"],
  ["intent", "missing", "Intent not derived"],
  ["intent", "out_of_date", "Intent out of date"],
  ["blast", "missing", "Blast radius not available"],
  ["blast", "incomplete", "Blast radius incomplete"],
  ["blast", "shortened", "Blast radius shortened"],
  ["files", "shortened", "Changed files shortened"],
  ["findings", "missing", "No review findings yet"],
  ["findings", "shortened", "Review findings shortened"],
  ["findings", "left_out", "Review findings left out"],
  ["document", "skipped", "Project document skipped"],
  ["document", "shortened", "Project document shortened"],
  ["document", "left_out", "Project document left out"],
  ["pr_data", "unavailable", "PR data not refreshed from GitHub"],
];

describe("missingDataItems", () => {
  it("drops inputs with status ok", () => {
    expect(missingDataItems([input("title", "ok"), input("files", "ok")])).toEqual([]);
  });

  it("keeps the saved order and names the status of each non-ok input (AC-9, AC-10)", () => {
    const items = missingDataItems([
      input("intent", "missing"),
      input("title", "ok"),
      input("blast", "incomplete"),
      input("findings", "missing"),
    ]);
    expect(items.map((i) => `${i.kind}:${i.status}`)).toEqual(["intent:missing", "blast:incomplete", "findings:missing"]);
  });

  it("a pair without a message gets key null (fallback text applies)", () => {
    const [item] = missingDataItems([input("title", "shortened")]);
    expect(item).toEqual({ kind: "title", status: "shortened", key: null });
  });
});

describe("message pairs of step 6", () => {
  for (const [kind, status, text] of PAIRS) {
    it(`${kind} / ${status} has the message "${text}"`, () => {
      expect(hasInputMessage(kind, status)).toBe(true);
      const [item] = missingDataItems([input(kind, status)]);
      expect(item!.key).toBe(`inputs.${kind}.${status}`);
      const message = (brief.inputs as unknown as Record<string, Record<string, string>>)[kind]![status];
      expect(message).toBe(text);
    });
  }

  it("a pair outside the table has no message", () => {
    expect(hasInputMessage("intent", "skipped")).toBe(false);
    expect(hasInputMessage("nonsense", "missing")).toBe(false);
  });

  it("the file has a fallback message", () => {
    expect(brief.inputs.fallback).toBe("{kind}: {status}");
  });
});
