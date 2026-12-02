# M3 — API Contract Reviewer (skills experiment)

## Goal
An agent that finds API problems in a PR, assembled from 4 skills through the M2 UI. We check by experiment whether the skills change the review.

## Scope
1. **Agent**: the seeded "API Contract Reviewer" is **reworked in the UI**, not recreated. Uncheck (unlink) the seeded skills `route-signature-diff` / `schema-compat-rules` and link the 4 new ones. The prompt is updated in the agent's Config tab if needed. Its source text is `docs/agent-prompts/api-contract-reviewer.md`, following `docs/agent-prompts/README.md`. The seed itself (`seed.ts`) is not changed.
2. **Skills** (type `security`, as in the reference screenshot; sources in `docs/skills-import/`). Each one has a directive description ("When a PR changes X, flag Y as SEVERITY") and a "Good / Bad" example:
   - `breaking-change`: a public contract (route, method, params, required field, status code) is changed or removed → CRITICAL.
   - `response-schema`: the response shape changes (type, optional ↔ required, renamed or removed field).
   - `semver-discipline`: which changes need a major bump. A breaking change without a bump in `package.json` / CHANGELOG is a finding.
   - `deprecation-policy`: keep the old route as a deprecated alias (`@deprecated`, `Deprecation` / `Sunset` headers, a redirect) instead of removing it silently. **Brought in through Import**: the file `docs/skills-import/deprecation-policy.md`.
   The texts of the other three live in `docs/skills-import/` as well (the source for pasting into the Create form).
3. **Link**: the 4 skills sit at the top of the agent's Skills tab, all checked ("4 of N enabled").
4. **Experiment** on a PR in our fork `CJ-N-a/dev-digest`. Open it from a throwaway branch off `main` (e.g. `exp/api-contract-break`) into our own `main`, and **never merge** it. It breaks the DevDigest API on purpose, the way the reference PR moved the comment routes. For example: rename a route in `server/src/modules/conventions/routes.ts` or `skills/routes.ts` (`GET /skills/:id/stats` → `/skills/:id/statistics`) and rename a response field in a shared contract (`pull_rate` → `pull_frequency`) without updating the client:
   - Run 1: review with all skills unchecked. The reference result is 1 WARNING about a field, and the removed routes are missed.
   - Run 2: the same PR with all 4 checked. The reference result is several CRITICAL findings, including "Removed blog comment routes".
   - Record both in `docs/experiments/m3-api-contract/RESULTS.md` and the PR description: a table (severity counts, key findings, tokens/cost), screenshots, and the trace "Skills (dynamic) ~N tok" of run 2.

### Out of scope
Code changes: everything goes through the existing UI. The only files are markdown.

## Result
The experiment ran on [PR #4](https://github.com/CJ-N-a/dev-digest/pull/4). The results are in `docs/experiments/m3-api-contract/RESULTS.md`.

## Acceptance criteria
1. The agent exists. The Skills tab shows 4 skills, and one of them has the source "Imported".
2. RESULTS.md and the PR description have a "without skills / with skills" comparison with screenshots.
3. The trace of the run with skills shows the block with the 4 skills and its token count.

## Decisions
1. Rework the seeded agent through the UI (see Scope 1). Re-running `pnpm db:seed` is idempotent. Check that it does not re-link the seeded skills before recording the video.
2. Everything runs on **our DevDigest fork `CJ-N-a/dev-digest`** (already imported). There is no separate demo repo. The experiment PR is a throwaway PR in the fork (see Scope 4). It is closed without merging after the two reviews.
