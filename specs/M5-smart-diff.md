# M5 — Smart Diff

## Goal
The Files changed tab orders a PR's files by role — core → tests → wiring → docs → boilerplate — and shows the agent's findings inside the diff (group counter, file dot, inline finding card under the line), so a reviewer reads code and explanation in one place instead of jumping to Agent runs. Grouping is pure code (path patterns): no model call, works before the first review.

Design reference: the HW-03 prototype screenshots (Reviewer-ordered diff header, `Smart order | Original order` toggle, group headers with colored square + description + `● N` + `N files`, file dot, line stripe + severity pill, inline finding card).

## Already in the codebase (extend, don't rebuild)
- Contract `SmartDiff` / `SmartDiffGroup` / `SmartDiffFile` / `SmartDiffRole` (3 values) — `server/src/vendor/shared/contracts/brief.ts`, identical copy in `client/src/vendor/shared/contracts/brief.ts`; `SmartDiffResponse` in `contracts/review-api.ts` (both copies); `SmartDiff` type re-exported in `client/src/lib/types.ts`. No route, no classifier yet.
- `GET /pulls/:id` → `files: PrFile[]` (`path, additions, deletions, patch?`); files are synced lazily by this route. `GET /pulls/:id/reviews` → `ReviewRecord[]` with `agent_id`, `kind`, `created_at`, `findings[]`.
- Client hooks `usePrReviews(prId)` (query key `["reviews", prId]`, already invalidated after runs / finding actions) and `useFindingAction()` — `client/src/lib/hooks/reviews.ts`.
- `DiffTab` → `DiffViewer` → `FileCard` → `CodeLine` (`client/src/components/diff-viewer/`): collapsible cards, `AUTO_EXPAND_MAX_LINES = 200`, `parsePatch`, `keysForLine` (`RIGHT:<new>` / `LEFT:<old>`), `partitionThreads`, `OutdatedComments`, Show/Hide comments toggle.
- `FindingCard` — `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/`; `SEV` / `SeverityBadge` in `client/src/vendor/ui/primitives/Badge.tsx`.
- i18n `client/messages/en/prReview.json` → `smartDiff.{coreLabel, wiringLabel, boilerplateLabel, filesCount, findingLines, groupedByRole, …}`.

## Scope
1. **Classifier (server, pure).** `classifyFile(path): SmartDiffRole` in `server/src/modules/smart-diff/` with no HTTP / DB imports (reused on L08 as a prompt pre-filter). Patterns and role order live in one `constants.ts`. First matching rule wins, rules checked in this order:
   1. **boilerplate** — `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/**`, `build/**`, `**/__snapshots__/**`, `*.snap`, `*.generated.*`, `*.min.js`.
   2. **tests** — `**/*.test.ts(x)`, `**/*.it.test.ts`, `**/*.spec.ts(x)`, `**/test/**`, `**/tests/**`, `**/__tests__/**`, `e2e/**`.
   3. **wiring** — `index.ts` / `index.js` (any dir), `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`, `docker-compose*.yml`, `.github/**`, `.claude/**`, `package.json`.
   4. **docs** — `**/*.md`, `docs/**`, `README*`, `CHANGELOG*`, `LICENSE`.
   5. **core** — everything else.
   Decisions fixed in the test table: `__tests__/__snapshots__/x.snap` → boilerplate; `.claude/skills/security/SKILL.md` → wiring; `e2e/README.md` → tests (kept as in the starter: e2e docs travel with the suite); `package.json` → wiring (manifest/config, not generated — deviates from the prototype, which shows it in boilerplate). `dist/**`, `build/**`, `docs/**` match at any depth (e.g. `server/dist/a.js` → boilerplate).
2. **Contract.** `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])` in both `brief.ts` copies (must stay identical). `SMART_DIFF_ROLE_ORDER` constant gives the display order.
3. **Route `GET /pulls/:id/smart-diff`** (workspace-scoped, 404 for a foreign/missing PR) → `SmartDiffResponse`:
   - files from the PR's stored `pr_files`, each classified; groups emitted in role order, **empty groups omitted**; within a group, files keep GitHub order.
   - `finding_lines` = sorted unique `start_line` of the file's findings from the **current findings set** (below).
   - `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`; `pseudocode_summary` not set.
   - No LLM call; response validated by the `SmartDiff` Zod schema (Fastify response schema).
4. **Current findings set** (same rule on server and client): reviews of `kind = 'review'`; for each agent take only its **newest** review (by `created_at`); union their findings; **dismissed findings excluded** from counters, dots and `finding_lines` (the inline card still shows them muted — see 7).
5. **Files changed tab — Smart order (default).**
   - Header: `Reviewer-ordered diff` label, `N files · +A −D`, segmented toggle `Smart order | Original order` (not persisted; Smart on every open), existing Show/Hide comments button.
   - Group header: chevron, role-colored square, role label + one-line description, right side `● K` (red dot + number of files in the group with ≥1 current finding; hidden when K = 0) and `N files`. Header sticks to the top while scrolling (P3).
   - Groups `docs` and `boilerplate` start collapsed; other groups start expanded; files inside keep the `AUTO_EXPAND_MAX_LINES` rule.
   - Data: `useSmartDiff(prId)` (query key `["smart-diff", prId]`) for grouping; it is refetched whenever `["reviews", prId]` is invalidated, so counters update after Run review without reload (P3).
   - Before any review: groups render, no counters; a muted line "No review yet — run a review to see findings in the diff" (P3).
6. **Original order.** Flat list in GitHub order (today's view) with the same file dots and inline findings.
7. **Findings in the diff.**
   - File card: red dot right after the path when the file has ≥1 current finding (no number; distinct from the GitHub comment counter).
   - Line: a finding is anchored at key `RIGHT:${start_line}`. The line gets a left stripe in the severity color and a right-side pill with icon + word: `CRITICAL → blocker`, `WARNING → warning`, `SUGGESTION → suggestion` (colors from `SEV`).
   - Under the line: the existing `FindingCard` (expanded by default): severity, title, category, line + confidence, rationale, suggested fix, Accept / Dismiss wired to `useFindingAction()`. Dismissed/accepted show the card's existing muted state. Card can be collapsed to its one-line header (P3).
   - A finding whose `start_line` is not in the rendered patch → block "Findings outside the diff" at the end of the file (P2), never dropped.
   - The existing Show/Hide comments toggle also hides inline finding cards (stripe, pill, dot and counters stay). Findings default to **shown**; GitHub comments keep their current default (hidden).
8. **i18n.** All new strings in `prReview.json → smartDiff`: `testsLabel`, `docsLabel`, a description per role, `smartOrder`, `originalOrder`, `reviewerOrdered`, `noReviewYet`, `outsideDiff`, severity pill words.
9. **Test PR (demo fixture).** Branch `demo/smart-diff-fixture` in `CJ-N-a/dev-digest` off `main`, PR into `main` (never merged): one new dependency in `server/` (→ `pnpm-lock.yaml` + `package.json`), a small logic change in `server/src/` with a deliberate reviewable issue, a unit test for it, a config/barrel change, and a `.md` touch — covers all five groups. Imported into DevDigest and reviewed with a strong model.

### Out of scope
- `pseudocode_summary` / "What this does" line and the `summary` pill (needs a model call).
- Real `split_suggestion` (large-PR splitting).
- Persisting the order toggle or group open state.
- Finding anchors on LEFT (deleted) lines and multi-line range highlighting (`end_line`) — stripe only on `start_line`.
- Changes to the Agent runs tab.

## Contract
```ts
SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])   // both brief.ts copies
SmartDiffFile  = { path, pseudocode_summary?: string|null, additions, deletions, finding_lines: int[] }
SmartDiffGroup = { role: SmartDiffRole, files: SmartDiffFile[] }
SmartDiff      = { groups: SmartDiffGroup[], split_suggestion: { too_big, total_lines, proposed_splits: [] } }
```
API: `GET /pulls/:id/smart-diff` → `SmartDiffResponse` (= `SmartDiff`).

## Acceptance criteria
P1
1. Files changed of an imported PR shows groups in order core → tests → wiring → docs → boilerplate, each with role label and file count.
2. `pnpm-lock.yaml` is in boilerplate; docs and boilerplate are collapsed on open.
3. After Run review the group header shows the number of files with findings.
4. A file with findings shows the dot next to its path.
5. Expanded file shows the finding card under the `start_line` line: severity, title, rationale.
6. Original order toggle restores GitHub order; Smart order brings groups back.
7. Open PR in the fork with implementation description and a 1–3 min demo video (video recorded by the user).

P2
8. Patterns + role order in one constants file; table-driven unit test "path → role" incl. the three disputed cases and `package.json`.
9. Route response passes `SmartDiff` validation (integration test); enum extended identically in both `brief.ts` copies (diff check).
10. Viewing Smart Diff makes no LLM call (test asserts no LLM adapter call; grouping works with zero reviews).
11. Finding line has severity stripe + pill.
12. Accept / Dismiss in the inline card change the finding state (and the counters drop dismissed ones).
13. Finding outside the patch shows in the end-of-file block.
14. Show/Hide comments toggle hides inline finding cards.
15. PR description lists subagents used and what plan-verifier found.

P3
16. Sticky group header. 17. Collapsible inline card. 18. "No review yet" empty state. 19. Counters update after Run review without reload. 20. All labels from `prReview.json`.

## Open questions (defaults taken — change if you disagree)
1. Findings set = newest `review` per agent, dismissed excluded from counts. Alternative: only the single newest review of the PR.
2. Group-header dot is always red (as in every screenshot), not the highest severity color.
3. Role colors: core blue, tests green, wiring amber, docs violet, boilerplate gray (prototype shows only core/wiring/boilerplate).
4. Inline findings shown by default even though GitHub comments start hidden — the point of the feature is to see them.
