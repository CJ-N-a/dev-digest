---
name: implement
description: Implements an approved plan from specs/plans/ with the project's subagents - implementer per work package, architecture and bug review with a bounded fix loop, then plan-verifier. Run only when the user types /implement.
disable-model-invocation: true
argument-hint: "<plan path> [+tests] [extra requirements, design file paths]"
---

# Implement a plan

Task: $ARGUMENTS

You orchestrate; the agents work. Keep your own context small: pass paths, not file contents, and do not re-read what a report already says.

## 0. Start
1. Find the plan `specs/plans/<slug>.md` (a spec path → the plan whose `**Spec:**` line names it). No plan → stop and tell the user to run `implementation-planner` first. Never write a spec or a plan here.
2. Ask the user, one question at a time, only if: the spec is still `draft`, the plan has an open question without a default, or the extra requirements change what the plan or spec says. A bigger change goes back to `implementation-planner`.
3. The user typing this command with this plan is their approval of it. Set the plan's `**Status:**` to `approved <date>`.
4. Append `## Run log` to the plan: base commit (`git rev-parse HEAD`), files that were already dirty, and one line per finished stage, updated as you go. If the section exists, continue from its last line.

**Changed files** below means: `git diff --name-only <base>` plus untracked files from `git status --porcelain -uall`, minus the files that were dirty at the start and that no work package owns.

## 1. Implement
- Plan says `single-agent` → do the steps yourself, then run the full checks once.
- Otherwise start one `implementer` per work package, in the plan's order, in parallel only where the plan allows it. Tell each one: plan path, `WP-<n>`, "the user approved this plan", and the extra requirements and design paths that concern it.
- `blocked` or `partial` → resolve it or ask the user before starting packages that depend on it.

**Gate:** every step is in a report, and typecheck, tests and `arch:check` are green. Rerun checks only for a package that changed after its last green run.

## 2. Review and fix, at most 3 rounds
1. In round 1 run `architecture-reviewer` (changed files, plan path) and the built-in `code-review` skill at `medium` on the same files.
2. Open the cited code for every error and warning, then decide:
   - **fix** - confirmed;
   - **reject** - wrong, with the reason in the run log;
   - **ask the user** - the fix would change the spec or the plan.

   Info-level items go to the final summary and never keep the loop running.
3. Fix: up to about 3 small local edits yourself; more → one `implementer` fix run per affected package with only its findings. Then the gate.
4. Next round: send the open findings and the files changed by the fixes to the **same** `architecture-reviewer` (SendMessage; a new run if it is gone). Check the bug fixes yourself in the diff. Do not repeat `code-review` unless the fixes rewrote logic; then run it at `low` on those files.

Done when no confirmed error or warning is open. If a finding survives 2 fixes, or 3 rounds are used, stop and give the user the options.

## 3. Tests, only with `+tests`
Run `test-writer` with the plan, the spec, the changed files and "the user asked for these tests". A suspected defect → fix it as in stage 2, then rerun that test.
Without `+tests`, write no new test files. Existing tests must still pass.

## 4. Verify
Run `plan-verifier` with the plan, spec, base commit, "the user approved this plan", and "new tests were skipped by the user" if they were. Spot-check its 3 rows. Fix real gaps as in stage 2 and re-verify only those IDs, at most 2 times.

## 5. Finish
Record insights (root Insights protocol), then report briefly: verdict, what was built, fixed and rejected findings, deviations, acceptance criteria without an automated test, and what to check by hand. Never commit or push; that is the user's decision.
