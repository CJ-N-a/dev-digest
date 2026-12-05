# Plan: M5 — Smart Diff
**Spec:** specs/M5-smart-diff.md (approved by the user) · **Packages:** server (incl. `vendor/shared`), reviewer-core (typecheck only), client (incl. `vendor/shared` mirror), e2e, docs · **Status:** APPROVED by the user on 2026-12-04 for implementation (open questions resolved — see Open questions)

## Goal
The Files changed tab opens in **Smart order**: the PR's files are grouped by role in the order core → tests → wiring → docs → boilerplate. Each group has a sticky header with a role colour, label, description, `● K` (files with current findings) and `N files`. Docs and boilerplate start collapsed. Grouping comes from a new pure server classifier (path patterns, no model call) exposed as `GET /pulls/:id/smart-diff`.

The agent's current findings render inside the diff: a red dot next to the file path, a severity stripe plus a pill on the `start_line` row, and the existing `FindingCard` (Accept / Dismiss) under that line. Findings whose line is not in the patch go to a "Findings outside the diff" block at the end of the file. An `Original order` toggle restores today's flat GitHub-order list with the same annotations.

## Out of scope
(From the spec, unchanged.)
- `pseudocode_summary`, the "What this does" line, the `summary` pill. A real `split_suggestion` (always `too_big:false`, `proposed_splits: []`).
- Persisting the order toggle or the group open state.
- LEFT-side (deleted line) anchors and `end_line` range highlighting.
- Agent runs tab changes.
- Adding an ordering column to `pr_files` (see Risks: GitHub order).
- Refactoring legacy `pulls` / `reviews` modules. They are only read through the new module's own reader.

## Assumptions (spec open questions → accepted defaults, plus planner decisions)
- **A1 (OQ1):** current findings set = reviews with `kind='review'`, newest review per `agent_id` (`created_at`), union of their findings. Dismissed findings are excluded from counters, dots and `finding_lines`. Reviews with `agent_id = null` (e.g. the seeded review) form **one** bucket. Ties on `created_at` → the first row returned wins.
- **A2 (OQ2):** the group-header dot and the file dot are always `var(--crit)` (red).
- **A3 (OQ3):** role colours: core `var(--accent)` (blue), tests `var(--ok)` (green), wiring `var(--warn)` (amber), docs `#8b5cf6` (violet; there is no violet token in `vendor/ui/styles.css`, and the kit must not be restyled for one page), boilerplate `var(--text-muted)` (gray).
- **A4 (OQ4):** inline findings start shown; GitHub comments keep their default (hidden).
- **A5 (glob semantics, planner):** spec patterns follow gitignore rules. A pattern **without** `/` (`*.lock`, `index.ts`, `*.config.*`, `README*`, `.env*`, `package.json`, …) matches the basename in any directory. `dist/**`, `build/**` and `docs/**` match that directory segment at **any depth** (user decision: multi-package repo, so `server/dist/a.js` is boilerplate). The other `/` patterns (`e2e/**`, `.github/**`, `.claude/**`) are anchored at the repo root. `**/x/**` matches the segment `x` at any depth. Matching is case-sensitive. Paths are normalised first: `\` → `/`, leading `./` stripped. So `server/dist/a.js` is **boilerplate**. The table test pins this (Open questions).
- **A6 (toggle, planner):** there is one Show/Hide button for both GitHub comment threads and inline finding cards. Let `anyShown = showComments || showFindings`. The label is "Hide comments (n)" when `anyShown`, else "Show comments (n)". Clicking sets **both** flags to `!anyShown`. `n` = GitHub comments + current findings in the PR. The button renders when `n > 0`. Posting a comment still forces `showComments = true` (existing behaviour). Stripe, pill, dots and counters ignore the toggle.
- **A7 (stripe/pill for dismissed, planner):** a dismissed finding gets no stripe, no pill and no file dot. It still renders its muted `FindingCard` under the line (or in the outside block). Accepted findings count as current.
- **A8 (fallbacks, planner):** while `useSmartDiff` loads → `Skeleton`. If it errors → the flat GitHub-order list (the diff is never blocked; the toggle stays usable). A `PrFile` missing from every smart-diff group (stale cache) is appended to the `core` group so no file is ever hidden. Smart-diff files missing from `pr.files` are skipped (no patch to render).
- **A9 (finding UI source, planner):** the client derives dots, counters, stripes and cards from `usePrReviews` with the same A1 rule (`currentFindings`). Smart-diff provides grouping only. `finding_lines` is part of the contract (API consumers, L08) and is tested on the server, but the UI does not read it. This keeps one source for finding state between refetches.

## Constraints
- **Cross-package imports only via aliases.** The client imports types only from `@devdigest/shared` (`import type { SmartDiff, SmartDiffRole, ReviewRecord, FindingRecord, Severity }`). No runtime schema import, because a runtime import from shared breaks `next dev` without `extensionAlias` (client INSIGHTS 2026-11-28).
- **Changing `server/src/vendor/shared`** → typecheck server **and** reviewer-core in the same step (step 1). Then mirror only `contracts/brief.ts` into `client/src/vendor/shared` (step 5). After that the two `brief.ts` files must be byte-identical (`diff` exits 0). `review-api.ts` / `index.ts` don't change: `SmartDiffResponse` and the barrel export already exist in both copies.
- **Shared-contract rule** ("don't reshape existing ones", `server/AGENTS.md`). The spec explicitly requires widening `SmartDiffRole` from 3 to 5 values. This is additive: no existing value is removed, and no code outside `brief.ts` references the enum (verified by grep). It is a deliberate, spec-mandated deviation, flagged for the architecture reviewer.
- **Onion architecture for the new module.** `server/src/modules/smart-diff/` follows `.claude/skills/onion-architecture/templates/module/`, and `server/src/modules/intent/` is the in-repo precedent:
  - `domain-model/` (classifier, patterns, current-findings rule, grouping): pure. It only does `import type { SmartDiffRole } from '@devdigest/shared'` (enum-like, allowed by `domain-model-no-outer-types`) and imports `platform/errors.ts`.
  - `domain-services/ports.ts`: the `SmartDiffReader` port.
  - `application-services/get-smart-diff.ts`: the use case.
  - `infrastructure/smart-diff.drizzle-reader.ts`: the only Drizzle code.
  - `compose.ts`: the only `Container` consumer. `dto.ts` + `routes.ts`: transport only.
  - Do **not** copy `pulls` / `settings` (Drizzle in routes; server INSIGHTS 2026-11-28).
- **The classifier is reusable without HTTP/DB.** `classifyFile` lives in `domain-model/classify.ts` and imports only `./constants.js` plus a type. L08 (prompt pre-filter, run from server code) can import it directly. reviewer-core must **not** import it (`reviewer-core-no-io` forbids `server/src/**` outside `vendor/shared`).
- **`pnpm arch:check` baseline = 14 warnings** (measured while planning). It must stay at 14 after every server step.
- **Tenancy.** The reader checks `pull_requests.workspace_id` before reading `pr_files`, and filters `reviews.workspace_id`. A foreign or unknown PR → `NotFoundError` → 404.
- **No migration, no new dependency, no new env var** in the feature itself. `.env.example` and lockfiles are unchanged. The only new dependency is in the throwaway **demo fixture branch** (step 12), added by the main session, and never reaches `home-work-03`.
- **Client folder anatomy** (`client/AGENTS.md`):
  - New feature children live under `DiffTab/_components/<Name>/` with `index.ts` (`export { X, X as default }`) and `styles.ts`.
  - `src/components/diff-viewer/` keeps its existing flat layout (children as sibling folders). The repo convention wins over nested `_components`.
  - All UI strings go in `messages/en/prReview.json → smartDiff`.
- **How the shared diff viewer gets finding rendering (decision).** `components/diff-viewer` must not import `FindingCard` from an app route folder (shared → feature is an upward import). It also should not learn the domain word "finding".
  - The viewer gets a generic, domain-free **annotation slot API** (`DiffAnnotationApi` / `DiffLineAnnotation` in new `components/diff-viewer/annotations.ts`). Each annotation is `{ id, line, active, stripeColor, marker: ReactNode, content: ReactNode }`.
  - `DiffTab` (feature, same route folder as `FindingCard`) builds the annotations. It passes `<FindingCard/>` as `content` and `<FindingPill/>` as `marker`. Same-route sibling import `../FindingCard` follows the precedent in `FindingsPanel.tsx`.
  - Moving `FindingCard` to `components/` was rejected. It is a findings-domain component used only by this route (Findings tab + Diff tab). Promoting it would make a "shared" component with domain props, and the frontend skill lists exactly that as an anti-pattern.
- **Tests.**
  - Hermetic server tests live in `server/test/` (repo convention) and use in-memory fakes or `src/adapters/mocks.ts`.
  - The DB-backed test is `*.it.test.ts`.
  - Client component tests use `renderWithProviders` with `vi.mock("@/lib/api")` (pattern: `ConventionsView.test.tsx`).
- INSIGHTS root 2026-12-02 · the implementer must not infer approval from delegation → step 0.
- INSIGHTS root 2026-12-02 · work under `.claude/` must be done by the main session. This plan touches nothing under `.claude/`.
- INSIGHTS server 2026-11-30 · PR files sync lazily on `GET /pulls/:id`. The smart-diff route reads stored `pr_files` only. On the client, `DiffTab` is mounted only after `usePullDetail` resolves (`page.tsx` renders tabs only when `pr` is loaded), so by the time `useSmartDiff` fires, the sync has already run. Documented in the route's doc comment and in Risks for direct API consumers.
- INSIGHTS server 2026-11-23 (+ comment 2026-12-04) · integration tests on this Colima machine run with the literal `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true` prefix. Command substitution is blocked by the guard hooks.
- INSIGHTS client 2026-11-28 · `renderWithProviders` loads only the namespaces imported in it, so step 7 adds `prReview` and `shell`.
- INSIGHTS client 2026-11-23 · the `Severity` type comes from `@devdigest/shared`, not `@devdigest/ui`. `SEV[severity]` still accepts it.
- INSIGHTS client 2026-11-23 · `FindingCard` `borderColor` / `borderLeftColor` warning fires only when `focused` flips. Diff-tab cards **never pass `focused`**, so the warning can't occur there. Don't fix `FindingCard` styles in this plan.
- INSIGHTS client 2026-11-28 · use `@/…` aliases in new client code.
- INSIGHTS client 2026-12-02 · if `pnpm typecheck` fails only in `.next/types/validator.ts`, those are stale generated types, not this change. Delete `.next/types` or ignore errors whose path starts with `.next/`.

## Skill map
| Step(s) | Package / layer | Skills implementer must load |
|---|---|---|
| 1 | server `vendor/shared` contract + contracts test | `zod`, `typescript-expert` |
| 2 | server `modules/smart-diff/domain-model` | `onion-architecture`, `typescript-expert` |
| 3 | server `modules/smart-diff` ports + use case | `onion-architecture`, `typescript-expert` |
| 4 | server `modules/smart-diff` infrastructure, compose, dto, routes, registry, integration test | `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod` |
| 5 | client `vendor/shared` mirror | `zod`, `typescript-expert` |
| 6 | client data hook | `react-best-practices`, `frontend-ui-architecture`, `next-best-practices` |
| 7 | client i18n + test helper | `frontend-ui-architecture`, `react-testing-library` |
| 8 | client shared `components/diff-viewer` (annotation slots) + tests | `react-best-practices`, `frontend-ui-architecture`, `react-testing-library` |
| 9 | client `DiffTab` feature (+ children, hook, helpers) + `page.tsx` props + tests | `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`, `react-testing-library` |
| 10 | e2e flow | — (read `e2e/README.md`) |
| 11 | docs (`server/README.md` API map) | `mermaid-diagram` |
| 12, 13 | main session: demo fixture branch, feature PR | — |

## Steps

0. **[user] Approve this plan**
   - Change: the user reads this plan, including Assumptions A1–A9 and Open questions, and says explicitly that it may be implemented. Nothing below runs without that statement. Spec approval alone does not count as plan approval.
   - Done when: an explicit approval message from the user exists in the session.

1. **[server/shared] Widen `SmartDiffRole` to five roles**
   - Files: `server/src/vendor/shared/contracts/brief.ts` (edit) · `server/test/contracts.test.ts` (edit)
   - Change:
     - `brief.ts`: `export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);`. The order of values equals the display order. Nothing else in the file changes.
     - `contracts.test.ts`: in `describe('AI contracts parse fixtures')`, add `it('SmartDiffRole accepts the five roles', …)`. It asserts `SmartDiffRole.options` equals `['core','tests','wiring','docs','boilerplate']`, `SmartDiff.parse` accepts a fixture with one group per role, and `SmartDiffRole.safeParse('misc').success === false`. Import `SmartDiffRole` from `@devdigest/shared`, next to the existing `SmartDiff` import.
   - Skills: `zod`, `typescript-expert`
   - Done when: server and reviewer-core typecheck, and the contracts test passes.
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` · `cd reviewer-core && npm run typecheck`

2. **[server] `modules/smart-diff` domain model: patterns, classifier, current-findings rule, grouping (pure)**
   - Files: `server/src/modules/smart-diff/domain-model/constants.ts` (new) · `server/src/modules/smart-diff/domain-model/classify.ts` (new) · `server/src/modules/smart-diff/domain-model/smart-diff.ts` (new) · `server/test/smart-diff-classify.test.ts` (new) · `server/test/smart-diff-domain.test.ts` (new)
   - Change:
     - `constants.ts` is **the one constants file** (AC8). It contains only these, plus `import type { SmartDiffRole } from '@devdigest/shared'`:
       - `SMART_DIFF_ROLE_ORDER = ['core','tests','wiring','docs','boilerplate'] as const satisfies readonly SmartDiffRole[]`: display order.
       - `DEFAULT_ROLE = 'core' as const satisfies SmartDiffRole`.
       - `CLASSIFY_RULES: readonly { role: Exclude<SmartDiffRole, 'core'>; patterns: readonly RegExp[] }[]`, checked in this order, first match wins. A JSDoc comment above each regex gives the spec glob it implements (A5 semantics):
         - **boilerplate:** `/\.lock$/` (`*.lock`, incl. `yarn.lock`), `/(^|\/)pnpm-lock\.yaml$/`, `/(^|\/)package-lock\.json$/`, `/(^|\/)yarn\.lock$/`, `/(^|\/)dist\//`, `/(^|\/)build\//`, `/(^|\/)__snapshots__\//`, `/\.snap$/`, `/(^|\/)[^/]*\.generated\.[^/]+$/`, `/\.min\.js$/`
         - **tests:** `/\.test\.tsx?$/` (also covers `*.it.test.ts`), `/\.spec\.tsx?$/`, `/(^|\/)test\//`, `/(^|\/)tests\//`, `/(^|\/)__tests__\//`, `/^e2e\//`
         - **wiring:** `/(^|\/)index\.(ts|js)$/`, `/(^|\/)[^/]*\.config\.[^/]+$/`, `/(^|\/)tsconfig[^/]*\.json$/`, `/(^|\/)\.eslintrc[^/]*$/`, `/(^|\/)\.env[^/]*$/`, `/(^|\/)docker-compose[^/]*\.yml$/`, `/^\.github\//`, `/^\.claude\//`, `/(^|\/)package\.json$/`
         - **docs:** `/\.md$/`, `/(^|\/)docs\//`, `/(^|\/)README[^/]*$/`, `/(^|\/)CHANGELOG[^/]*$/`, `/(^|\/)LICENSE$/`
     - `classify.ts`:
       - `export function normalizeRepoPath(path: string): string`: replaces `\` with `/`, strips leading `./` (repeatable).
       - `export function classifyFile(path: string): SmartDiffRole`: normalise, iterate `CLASSIFY_RULES` in order, return the first role whose pattern matches, else `DEFAULT_ROLE`.
       - Imports only `./constants.js` and the type. A file-header comment: "pure; reused by L08 as a prompt pre-filter — no HTTP/DB imports".
     - `smart-diff.ts` (domain types + rules; type-only import of `SmartDiffRole`, runtime imports of `./classify.js` and `./constants.js`):
       - `interface ChangedFile { path: string; additions: number; deletions: number }`.
       - `interface FindingAnchor { file: string; startLine: number; dismissed: boolean }`.
       - `interface ReviewFindings { agentId: string | null; kind: 'summary' | 'review'; createdAt: Date; findings: FindingAnchor[] }`.
       - `interface SmartDiffFileView { path; additions; deletions; findingLines: number[] }`, `interface SmartDiffGroupView { role: SmartDiffRole; files: SmartDiffFileView[] }`, `interface SmartDiffView { groups: SmartDiffGroupView[]; totalLines: number }`.
       - `selectCurrentFindings(reviews: ReviewFindings[]): FindingAnchor[]`: keeps `kind === 'review'`. For each `agentId` bucket (`null` is its own bucket), takes the review with max `createdAt` (first on ties). Unions their findings and drops `dismissed` (A1).
       - `buildSmartDiff(files: ChangedFile[], current: FindingAnchor[]): SmartDiffView`:
         - `findingLines` per path = sorted ascending, unique `startLine` of `current` anchors with `file === path`.
         - Files are classified with `classifyFile` and bucketed by role. Input (GitHub) order is preserved within a bucket.
         - Groups are emitted in `SMART_DIFF_ROLE_ORDER`, skipping empty ones.
         - `totalLines = Σ(additions + deletions)` over all files.
         - Anchors on paths not in `files` are ignored.
     - `smart-diff-classify.test.ts`: one `it.each` table `[path, role]`. It must include at least:
       - **disputed:** `__tests__/__snapshots__/x.snap` → boilerplate · `.claude/skills/security/SKILL.md` → wiring · `e2e/README.md` → tests · `package.json` → wiring · `server/package.json` → wiring
       - **boilerplate:** `pnpm-lock.yaml`, `server/pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `Cargo.lock`, `dist/server.js`, `build/app.js`, `server/dist/a.js`, `client/build/x.js`, `src/build/plan.ts` (any-depth `build/`), `src/__snapshots__/a.ts.snap`, `x.snap`, `src/api.generated.ts`, `vendor/jquery.min.js`
       - **tests:** `server/test/pulls-status.test.ts`, `server/test/reviews.it.test.ts`, `src/a.test.tsx`, `src/a.spec.ts`, `src/a.spec.tsx`, `pkg/tests/helper.ts`, `src/__tests__/a.ts`, `e2e/specs/05-pr-diff.flow.json`
       - **wiring:** `server/src/modules/index.ts`, `lib/index.js`, `server/vitest.config.ts`, `client/next.config.mjs`, `tsconfig.json`, `server/tsconfig.build.json`, `.eslintrc.cjs`, `.env.example`, `server/.env.example`, `docker-compose.yml`, `docker-compose.e2e.yml`, `.github/workflows/server-unit.yml`, `.claude/settings.json`
       - **docs:** `README.md`, `server/README.md`, `specs/M5-smart-diff.md`, `docs/agent-prompts/README.md`, `docs/diagram.png`, `server/docs/diagram.png` (any-depth `docs/`), `CHANGELOG.md`, `README`, `LICENSE`
       - **core:** `server/src/modules/pulls/status.ts`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `src/components/Button/index.tsx` (only `.ts/.js` index is wiring)
       - **normalisation:** `./src/a.ts` → core, `server\\test\\a.test.ts` → tests
       - A second `it` asserts `[...SMART_DIFF_ROLE_ORDER]` equals `SmartDiffRole.options` (imported from `@devdigest/shared`), so the constant and the contract cannot drift.
     - `smart-diff-domain.test.ts`:
       - `selectCurrentFindings`: agent A has an old review (line 10) and a newer one (lines 12, 5, 12, plus dismissed 30) → only the newer review's non-dismissed anchors. Agent B → its anchors. A `summary` review → excluded. Two `agentId: null` reviews → only the newest.
       - `buildSmartDiff`: input order `[src/b.ts, README.md, pnpm-lock.yaml, src/a.ts, src/a.test.ts]` → groups `core[src/b.ts, src/a.ts]`, `tests`, `docs`, `boilerplate` (no `wiring` group). `findingLines` sorted and unique. An anchor on an unknown path is ignored. `totalLines` is the sum. Zero files → `groups: []`, `totalLines: 0`.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: both test files pass, and `arch:check` still reports 14 warnings (no `domain-model-is-pure` / `domain-model-no-outer-types` hit for `smart-diff`).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/smart-diff-classify.test.ts test/smart-diff-domain.test.ts && pnpm arch:check`

3. **[server] `modules/smart-diff` port + use case**
   - Files: `server/src/modules/smart-diff/domain-services/ports.ts` (new) · `server/src/modules/smart-diff/application-services/context.ts` (new) · `server/src/modules/smart-diff/application-services/get-smart-diff.ts` (new) · `server/test/smart-diff-use-case.test.ts` (new)
   - Change:
     - `ports.ts`: `export interface SmartDiffReader` with:
       - `listPrFiles(workspaceId: string, prId: string): Promise<ChangedFile[] | undefined>`. JSDoc: stored `pr_files` in stored (GitHub) order; `undefined` when the PR is not in the workspace.
       - `listReviewFindings(workspaceId: string, prId: string): Promise<ReviewFindings[]>`. JSDoc: every review of the PR, any kind, with finding anchors.
       - Types are imported from `../domain-model/smart-diff.js`.
     - `context.ts`: `export interface SmartDiffContext { workspaceId: string }`.
     - `get-smart-diff.ts`: `export class GetSmartDiff { constructor(private readonly reader: SmartDiffReader) {} async execute(ctx: SmartDiffContext, prId: string): Promise<SmartDiffView> }`.
       - `files = await reader.listPrFiles(...)`. If `undefined` → `throw new NotFoundError('Pull request not found')` (from `../../../platform/errors.js`).
       - Otherwise `reviews = await reader.listReviewFindings(...)` and `return buildSmartDiff(files, selectCurrentFindings(reviews))`.
       - No LLM, no other port.
     - `smart-diff-use-case.test.ts`: `InMemorySmartDiffReader` fake.
       - Unknown PR → rejects with `NotFoundError`.
       - Files plus zero reviews → groups with empty `findingLines`.
       - Files plus two agents' reviews → `findingLines` from the newest per agent.
       - The fake records calls. The use case calls only the two reader methods.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the test passes with no Docker, and `arch:check` = 14 (no `application-services-no-infra` hit).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/smart-diff-use-case.test.ts && pnpm arch:check`

4. **[server] Drizzle reader, DTO, composition, route `GET /pulls/:id/smart-diff`, registration, integration test**
   - Files: `server/src/modules/smart-diff/infrastructure/smart-diff.drizzle-reader.ts` (new) · `server/src/modules/smart-diff/dto.ts` (new) · `server/src/modules/smart-diff/compose.ts` (new) · `server/src/modules/smart-diff/routes.ts` (new) · `server/src/modules/index.ts` (edit) · `server/test/smart-diff.it.test.ts` (new)
   - Change:
     - `DrizzleSmartDiffReader implements SmartDiffReader` (`constructor(private readonly db: Db)`; `Db` from `../../../db/client.js`, `* as t` from `../../../db/schema.js`; pattern: `intent/infrastructure/pull-snapshot.drizzle-reader.ts`):
       - `listPrFiles`: first `select({ id: t.pullRequests.id }).from(t.pullRequests).where(and(eq(id, prId), eq(workspaceId, ws)))`; none → `undefined`. Then `select({ path, additions, deletions }).from(t.prFiles).where(eq(t.prFiles.prId, prId))` with **no** `orderBy`. This is the same stored order `GET /pulls/:id` serves offline; a comment explains that `pr_files` has no position column. Map to `ChangedFile`.
       - `listReviewFindings`: `select({ id, agentId, kind, createdAt }).from(t.reviews).where(and(eq(t.reviews.prId, prId), eq(t.reviews.workspaceId, ws)))`. If empty → `[]`. Otherwise `select({ reviewId, file, startLine, dismissedAt }).from(t.findings).where(inArray(t.findings.reviewId, ids))`. Map to `ReviewFindings` with `dismissed: dismissedAt != null`. Rows never leave the file.
     - `dto.ts`: `export function toSmartDiffDto(view: SmartDiffView): SmartDiff` returns `{ groups: view.groups.map(g => ({ role: g.role, files: g.files.map(f => ({ path, additions, deletions, finding_lines: f.findingLines })) })), split_suggestion: { too_big: false, total_lines: view.totalLines, proposed_splits: [] } }`. `pseudocode_summary` is omitted (not set).
     - `compose.ts`: `export function composeSmartDiff(c: Container) { return { getSmartDiff: new GetSmartDiff(new DrizzleSmartDiffReader(c.db)) }; }`. JSDoc: "Composition root of the smart-diff module: the only file that sees Container."
     - `routes.ts` (default-export `async function smartDiffRoutes(app: FastifyInstance)`):
       - `const r = app.withTypeProvider<ZodTypeProvider>(); const uc = composeSmartDiff(app.container);`
       - `r.get('/pulls/:id/smart-diff', { schema: { params: IdParams, response: { 200: SmartDiffResponse } } }, async (req) => toSmartDiffDto(await uc.getSmartDiff.execute(await getContext(app.container, req), req.params.id)))`.
       - Header doc comment: route, "no LLM call", "reads stored pr_files — the PR detail (`GET /pulls/:id`) syncs them".
       - No Drizzle import, no business `if`.
     - `modules/index.ts`: `import smartDiff from './smart-diff/routes.js';` and add `smartDiff` to `modules` after `intent`.
     - `smart-diff.it.test.ts` (testcontainers; `dockerAvailable()` gate; setup like `conventions.it.test.ts`):
       - Setup:
         - Create a user and two workspaces (`ws`, `otherWs`), then `app = buildApp({ config, db, overrides: { auth: new MockAuthProvider(user, { id: ws, name: 'ws' }), github: new MockGitHubClient(), git: new MockGitClient(), llm: { openai: llmA, anthropic: llmB, openrouter: llmC } } })`, where `llmA/B/C` are `new MockLLMProvider(...)`. `otherApp` is the same with `otherWs`.
         - Insert a repo and a PR in `ws`, plus `pr_files` in this order: `src/api/users.ts`, `server/test/users.test.ts`, `pnpm-lock.yaml`, `package.json`, `README.md`, `src/b.ts`.
       - Case **zero reviews** (AC1, AC2, AC9, AC10):
         - `GET /pulls/:id/smart-diff` → 200, and `SmartDiff.parse(body)` succeeds.
         - Roles in order: `['core','tests','wiring','docs','boilerplate']`. `core` paths: `['src/api/users.ts','src/b.ts']`. `pnpm-lock.yaml` is in `boilerplate`.
         - Every `finding_lines` is `[]`. `split_suggestion` is `{ too_big:false, total_lines:<sum>, proposed_splits:[] }`. No file has a `pseudocode_summary` key.
         - `llmA.calls`, `llmB.calls` and `llmC.calls` all have length 0.
       - Case **current findings** (A1): insert reviews directly with explicit `createdAt`:
         - agent X (random uuid; `reviews.agent_id` has no FK) has an old `review` with a finding at `users.ts:10`, and a newer `review` with findings at `users.ts:12`, `users.ts:5`, `users.ts:12`, plus `users.ts:30` with `dismissedAt` set;
         - agent Y has a `review` with a finding at `src/b.ts:3`;
         - there is a `summary` review with a finding at `src/b.ts:99`.
         - Expect `users.ts` → `[5,12]` and `src/b.ts` → `[3]`. The LLM mocks still have 0 calls.
       - Case **tenancy:** `otherApp` GET of the same PR → 404 with `error.code === 'not_found'` (check the code `NotFoundError` emits in `platform/errors.ts`). An unknown uuid → 404. A non-uuid id → 4xx validation error (whatever code `IdParams` produces today).
   - Skills: `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod`
   - Done when: the integration test passes, `routes.ts` imports no `db/` / Drizzle / infrastructure, and `arch:check` = 14.
   - Verify: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts' && DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/smart-diff.it.test.ts`

5. **[client] Mirror the widened contract**
   - Files: `client/src/vendor/shared/contracts/brief.ts` (edit)
   - Change: apply exactly the step-1 enum change. No other client vendor file changes.
   - Skills: `zod`, `typescript-expert`
   - Done when: the two `brief.ts` copies are identical (AC9) and the client typechecks.
   - Verify: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (from repo root, exit 0) · `cd client && pnpm typecheck && pnpm test`

6. **[client] `useSmartDiff` data hook**
   - Files: `client/src/lib/hooks/smart-diff.ts` (new) · `client/src/lib/hooks/index.ts` (edit)
   - Change:
     - Header comment: "M5 Smart Diff — GET /pulls/:id/smart-diff (role grouping, no model call)", then `"use client"`.
     - `export const smartDiffKeys = { detail: (prId: string) => ["smart-diff", prId] as const };`.
     - `export function useSmartDiff(prId: string | null | undefined)`:
       - `const qc = useQueryClient(); const { dataUpdatedAt } = usePrReviews(prId);` (imported from `./reviews`).
       - `const query = useQuery({ queryKey: smartDiffKeys.detail(prId ?? ""), queryFn: () => api.get<SmartDiff>(\`/pulls/${prId}/smart-diff\`), enabled: !!prId });`.
       - Sync: `const seen = React.useRef(dataUpdatedAt); React.useEffect(() => { if (!prId || dataUpdatedAt === seen.current) return; seen.current = dataUpdatedAt; qc.invalidateQueries({ queryKey: smartDiffKeys.detail(prId) }); }, [prId, dataUpdatedAt, qc]);`
       - A comment explains why: every path that refreshes `["reviews", prId]` (invalidate in the mutations, `refetchReviews()` in `page.tsx`) also refreshes smart-diff, from one place (spec 5, AC19).
       - `return query;`.
     - `SmartDiff` is a type import from `@devdigest/shared`.
     - Barrel: add `export * from "./smart-diff";`.
   - Skills: `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`
   - Done when: typecheck passes (behaviour is tested in step 9).
   - Verify: `cd client && pnpm typecheck`

7. **[client] i18n strings + test-provider namespaces**
   - Files: `client/messages/en/prReview.json` (edit) · `client/src/test/render-with-providers.tsx` (edit)
   - Change:
     - `prReview.json → smartDiff`: keep the existing keys and add:
       - `"testsLabel": "Tests"`, `"docsLabel": "Docs"`
       - `"coreDescription": "Business logic — read this first"`, `"testsDescription": "Tests that cover the change"`, `"wiringDescription": "Config, manifests, barrels and CI"`, `"docsDescription": "Documentation"`, `"boilerplateDescription": "Lockfiles, generated and build output"`
       - `"reviewerOrdered": "Reviewer-ordered diff"`, `"filesChanged": "Files changed"`
       - `"smartOrder": "Smart order"`, `"originalOrder": "Original order"`, `"orderToggle": "Diff order"`
       - `"noReviewYet": "No review yet — run a review to see findings in the diff"`
       - `"outsideDiff": "Findings outside the diff"`
       - `"groupFindingFiles": "{count} files with findings"`, `"fileHasFindings": "Has review findings"`
       - `"showComments": "Show comments ({count})"`, `"hideComments": "Hide comments ({count})"`
       - `"severityPill": { "CRITICAL": "blocker", "WARNING": "warning", "SUGGESTION": "suggestion" }`
     - `render-with-providers.tsx`: import `prReview` from `../../messages/en/prReview.json` and `shell` from `../../messages/en/shell.json`. Add both to `messages={{ skills, agents, conventions, prReview, shell }}` and update the header comment.
   - Skills: `frontend-ui-architecture`, `react-testing-library`
   - Done when: the JSON is valid and existing tests pass.
   - Verify: `cd client && pnpm typecheck && pnpm test`

8. **[client] Diff viewer: generic line-annotation slots (stripe, marker, content, file dot, outside block)**
   - Files: `client/src/components/diff-viewer/annotations.ts` (new) · `client/src/components/diff-viewer/annotations.test.ts` (new) · `client/src/components/diff-viewer/OutsideAnnotations/OutsideAnnotations.tsx` (new) · `client/src/components/diff-viewer/OutsideAnnotations/index.ts` (new) · `client/src/components/diff-viewer/styles.ts` (edit) · `client/src/components/diff-viewer/CodeLine/CodeLine.tsx` (edit) · `client/src/components/diff-viewer/FileCard/FileCard.tsx` (edit) · `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx` (edit) · `client/src/components/diff-viewer/index.ts` (edit) · `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx` (edit)
   - Change:
     - `annotations.ts` (pure; only `import type { ReactNode } from "react"`, `lineKey` from `./comments`, `type Line` from `./helpers`):
       - `export interface DiffLineAnnotation { id: string; line: number; active: boolean; stripeColor: string; marker: ReactNode; content: ReactNode }`. JSDoc: `line` = new-file (RIGHT) line. `active` = shows stripe, marker and file dot; inactive ones render only `content`.
       - `export interface DiffAnnotationApi { forFile: (path: string) => DiffLineAnnotation[]; showContent: boolean; fileDot: { color: string; label: string }; outsideTitle: string }`.
       - `export function partitionAnnotations(list: DiffLineAnnotation[], renderedKeys: Set<string>): { byKey: Map<string, DiffLineAnnotation[]>; outside: DiffLineAnnotation[] }`: the key is `lineKey("RIGHT", a.line)`. Keyed if in `renderedKeys`, otherwise outside. Input order is kept.
       - `export function annotationsForLine(ln: Line, byKey: Map<string, DiffLineAnnotation[]>): DiffLineAnnotation[]`: only for `add` / `ctx` lines, via `lineKey("RIGHT", ln.newNo)`; `[]` otherwise.
     - `styles.ts`: add to `s`:
       - `pathWrap` (`display:flex, alignItems:center, gap:6, flex:1, minWidth:0`). Change `filePath`: remove `flex: 1` and keep the ellipsis props.
       - `fileDot(color)`: function → 8×8 circle.
       - `markerSlot`: `display:flex, gap:6, alignItems:center, paddingRight:10, flexShrink:0`.
       - `annotationContent`: `margin: "6px 14px 8px 58px"`, matching `cs.thread`.
       - `outsideWrap` / `outsideTitle`: same values as `cs.outdatedWrap` / `cs.outdatedTitle`.
       - Add `export function lineStripe(color: string | null): CSSProperties` → `color ? { boxShadow: \`inset 3px 0 0 ${color}\` } : {}`.
     - `CodeLine`:
       - New props `annotations: DiffLineAnnotation[]` and `showAnnotationContent: boolean`.
       - `const active = annotations.filter(a => a.active)`.
       - The row style becomes `{ ...lineRowFor(ln.kind), ...lineStripe(active[0]?.stripeColor ?? null) }`.
       - After `lineText`, render `<span style={s.markerSlot}>{active.map(a => <React.Fragment key={a.id}>{a.marker}</React.Fragment>)}</span>` when `active.length > 0`.
       - After the comment threads: `showAnnotationContent && annotations.map(a => <div key={a.id} style={s.annotationContent}>{a.content}</div>)`.
       - The hunk early-return is unchanged.
     - `OutsideAnnotations({ title, annotations })`: returns `null` when empty. Otherwise `<div style={s.outsideWrap}><span style={s.outsideTitle}>{title}</span>{annotations.map(a => <div key={a.id}>{a.content}</div>)}</div>`.
     - `FileCard`:
       - New prop `annotations?: DiffAnnotationApi`.
       - Compute `renderedKeys` once with `useMemo` from `lines`, and reuse it in the existing comments memo (no behaviour change).
       - `const list = useMemo(() => annotations?.forFile(file.path) ?? [], [annotations, file.path])`. `const { byKey, outside } = useMemo(() => partitionAnnotations(list, renderedKeys), …)`. `hasActive = list.some(a => a.active)`.
       - Header: wrap the path as `<span style={s.pathWrap}><span className="mono" style={s.filePath}>{file.path}</span>{hasActive && annotations && <span role="img" aria-label={annotations.fileDot.label} style={s.fileDot(annotations.fileDot.color)} />}</span>`.
       - Body: pass `annotations={annotationsForLine(ln, byKey)}` and `showAnnotationContent={!!annotations?.showContent}` to each `CodeLine`.
       - After `OutdatedComments`: `{annotations?.showContent && <OutsideAnnotations title={annotations.outsideTitle} annotations={outside} />}`. This also renders when `lines.length === 0` (seeded files have no patch).
     - `DiffViewer`: new optional prop `annotations?: DiffAnnotationApi`, forwarded to every `FileCard`.
     - `index.ts`: add `export type { DiffAnnotationApi, DiffLineAnnotation } from "./annotations";`.
     - `annotations.test.ts`:
       - `partitionAnnotations` with renderedKeys from `parsePatch("@@ -1,2 +1,3 @@\n a\n+b\n-c\n d")` (via `keysForLine`): line 2 → keyed; line 99 → outside.
       - An annotation whose number equals only an old-side (`del`) line number and no RIGHT key → outside.
       - `annotationsForLine` returns `[]` for `del` / `hunk` lines.
     - `DiffViewer.test.tsx`: keep the existing test and add `describe("annotations")`. Use files with a patch, an `annotations` api whose `forFile` returns `{ id:"a1", line:1, active:true, stripeColor:"var(--crit)", marker:<span>PILL</span>, content:<div>CARD</div> }` for `src/a.ts`, plus an inactive `a2` at line 99; the test api sets `fileDot: { color: "var(--crit)", label: "Has findings" }`.
       - `PILL` and `CARD` render. The row containing `const a = 1;` has `style.boxShadow` containing `var(--crit)`.
       - `getByLabelText("Has findings")` exists for `src/a.ts`.
       - The outside block title is shown, with the `a2` content.
       - With `showContent:false`: `CARD` is absent, `PILL` and the dot stay.
       - A file with only inactive annotations has no dot.
   - Skills: `react-best-practices`, `frontend-ui-architecture`, `react-testing-library`
   - Done when: the diff viewer still renders without `annotations` (existing test green) and the new tests pass. `components/diff-viewer` imports nothing from `src/app/**`.
   - Verify: `cd client && pnpm typecheck && pnpm test -- src/components/diff-viewer`

9. **[client] Files changed tab: Smart order, groups, inline findings**
   - Files:
     - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx` (edit)
     - `…/DiffTab/styles.ts` (new) · `…/DiffTab/constants.ts` (new) · `…/DiffTab/helpers.ts` (new) · `…/DiffTab/helpers.test.ts` (new) · `…/DiffTab/useFindingAnnotations.tsx` (new) · `…/DiffTab/DiffTab.test.tsx` (new)
     - `…/DiffTab/_components/DiffToolbar/{DiffToolbar.tsx,index.ts,styles.ts}` (new)
     - `…/DiffTab/_components/SmartDiffGroup/{SmartDiffGroup.tsx,index.ts,styles.ts}` (new)
     - `…/DiffTab/_components/FindingPill/{FindingPill.tsx,index.ts,styles.ts}` (new)
     - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (edit: DiffTab props only)
   - Change:
     - `constants.ts`:
       - `export type DiffOrder = "smart" | "original"`. `export const DEFAULT_ORDER: DiffOrder = "smart"`.
       - `export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole> = new Set(["docs", "boilerplate"])`.
       - `export const ROLE_META: Record<SmartDiffRole, { color: string; labelKey: string; descriptionKey: string }>` with the A3 colours and keys `coreLabel` / `coreDescription` … `boilerplateLabel` / `boilerplateDescription`.
       - `export const FINDING_DOT_COLOR = "var(--crit)"` (A2).
       - `export const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 }`.
       - Types `SmartDiffRole` and `Severity` are type imports from `@devdigest/shared`.
     - `helpers.ts` (pure, no React):
       - `currentFindings(reviews: ReviewRecord[]): FindingRecord[]`: the A1 rule (kind `review`, newest per `agent_id ?? ""` bucket by `created_at` string compare; first wins on ties). Includes dismissed findings, because cards still show them.
       - `isActiveFinding(f) = !f.dismissed_at`.
       - `flaggedPaths(findings): Set<string>`: paths with ≥1 active finding.
       - `findingsByPath(findings): Map<string, FindingRecord[]>`: per path, sorted by `start_line` then `SEVERITY_RANK`.
       - `hasCurrentReview(reviews) = reviews.some(r => r.kind === "review")`.
       - `groupFlaggedCount(files: PrFile[], flagged: Set<string>): number`.
       - `buildGroupViews(groups: SmartDiffGroup[], prFiles: PrFile[]): { role: SmartDiffRole; files: PrFile[] }[]`:
         - Each group's files are mapped to the `PrFile` with the same `path` and sorted by their index in `prFiles` (GitHub order as served by `GET /pulls/:id`). Unknown paths are dropped.
         - `prFiles` not present in any group are appended to `core` (creating a `core` group at the front if missing).
         - Empty groups are dropped (A8).
     - `helpers.test.ts`: covers every helper, incl. A1 tie and null-agent cases, dismissed excluded from `flaggedPaths`, and `buildGroupViews` re-ordering and the unmatched-file fallback.
     - `FindingPill({ severity }: { severity: Severity })`: `useTranslations("prReview")`, `const sev = SEV[severity]`, `const I = Icon[sev.icon]`. Renders `<span style={s.pill(sev.c, sev.bg)}><I size={12} />{t(\`smartDiff.severityPill.${severity}\`)}</span>`. `SEV` and `Icon` come from `@devdigest/ui`.
     - `useFindingAnnotations({ prId, reviews, repoFullName, headSha })` (`.tsx`, colocated hook):
       - `const action = useFindingAction(); const t = useTranslations("prReview");`
       - Memos: `current = currentFindings(reviews ?? [])`, `byPath = findingsByPath(current)`, `flagged = flaggedPaths(current)`.
       - `forFile = useCallback(path => (byPath.get(path) ?? []).map(f => ({ id: f.id, line: f.start_line, active: isActiveFinding(f), stripeColor: SEV[f.severity].c, marker: <FindingPill severity={f.severity} />, content: <FindingCard f={f} defaultExpanded pending={action.isPending} repoFullName={repoFullName} headSha={headSha} onAction={(act) => action.mutate({ findingId: f.id, action: act, ...(prId ? { prId } : {}) })} /> })), [...])`.
       - `FindingCard` is imported from `../FindingCard`. **Never pass `focused`.**
       - Returns `{ forFile, flagged, hasReview: hasCurrentReview(reviews ?? []), findingCount: current.length, fileDot: { color: FINDING_DOT_COLOR, label: t("smartDiff.fileHasFindings") }, outsideTitle: t("smartDiff.outsideDiff") }`.
     - `DiffToolbar({ order, onOrderChange, filesCount, additions, deletions, toggle })`, where `toggle: { visible: boolean; shown: boolean; count: number; onClick: () => void }`:
       - Label: `t("smartDiff.reviewerOrdered")` when `order === "smart"`, else `t("smartDiff.filesChanged")`.
       - Stats: `t("smartDiff.filesCount", { count })` + mono `+A −D`.
       - Segmented toggle: `<div role="group" aria-label={t("smartDiff.orderToggle")}>` with two `Button kind="ghost" size="sm"` (`active` and `aria-pressed` on the selected one) labelled `smartOrder` / `originalOrder`.
       - Show/Hide `Button` (icons `EyeOff` / `Eye`) labelled `hideComments` / `showComments` with `{ count }`, rendered only when `toggle.visible`.
     - `SmartDiffGroup({ role, files, flaggedCount, showCounter, commenting, annotations })`:
       - `const [open, setOpen] = useState(!COLLAPSED_ROLES.has(role))`.
       - Header is a `<button type="button" aria-expanded={open}>` with `s.header`: `position: "sticky", top: 0, zIndex: 2, background: "var(--bg-primary)"`, flex row. It contains `Icon.ChevronRight` (rotated when open), a 10×10 square in `ROLE_META[role].color`, the bold label `t(\`smartDiff.${labelKey}\`)`, and the muted description.
       - Right side: when `showCounter && flaggedCount > 0`, `<span aria-label={t("smartDiff.groupFindingFiles", { count: flaggedCount })}>` with a red dot plus the number. Then `t("smartDiff.filesCount", { count: files.length })`.
       - Body when open: `<DiffViewer files={files} commenting={commenting} annotations={annotations} />`.
     - `DiffTab`:
       - New props: `{ prId, filesCount, additions, deletions, files, canComment, repoFullName, headSha }`.
       - State: `order` (`DEFAULT_ORDER`), `showComments` (false), `showFindings` (true).
       - Data: `usePrComments` / `useCreatePrComment` (unchanged), `usePrReviews(prId)`, `useSmartDiff(prId)`, `useFindingAnnotations(...)`.
       - `commenting` as today. `annotations: DiffAnnotationApi = { forFile, showContent: showFindings, fileDot, outsideTitle }`.
       - Toggle per A6: `count = commentCount + findingCount`.
       - Render:
         - `DiffToolbar`.
         - If `reviews` has loaded and `!hasReview`: a muted `<div style={s.noReview}>{t("smartDiff.noReviewYet")}</div>`.
         - Body:
           - `order === "original"` → `<DiffViewer files={files} commenting annotations />`.
           - Smart: loading → `<Skeleton height={120} />`; error → flat `DiffViewer` (A8); data → `buildGroupViews(data.groups, files).map(g => <SmartDiffGroup key={g.role} role={g.role} files={g.files} flaggedCount={groupFlaggedCount(g.files, flagged)} showCounter={hasReview} commenting={commenting} annotations={annotations} />)`.
       - All strings come from `useTranslations("prReview")`. Remove the hardcoded "Files changed · …", "Show comments", "Hide comments" strings.
     - `page.tsx`: pass `additions={pr.additions} deletions={pr.deletions} repoFullName={repoFullName} headSha={pr.head_sha}` to `DiffTab`. No other change.
     - `DiffTab.test.tsx` (`renderWithProviders`, `vi.mock("@/lib/api")` as in `ConventionsView.test.tsx`; `api.get.mockImplementation(url => …)` serving `/pulls/p1/comments` → `[]`, `/pulls/p1/reviews` → `REVIEWS`, `/pulls/p1/smart-diff` → `SMART`):
       - `files` order: `src/b.ts` (patch line 1..3), `README.md`, `pnpm-lock.yaml`, `src/a.ts` (patch with new line 2), `src/a.test.ts`, `package.json`.
       - `REVIEWS`: one `review` with a CRITICAL finding `src/a.ts:2` (title / rationale), a WARNING `src/a.ts:999`, and a dismissed SUGGESTION on `src/b.ts:1`.
       - Cases:
         1. Smart order is the default. Group headers in DOM order are Core, Tests, Wiring, Docs, Boilerplate, each with "N files". The Boilerplate header has `aria-expanded="false"` and `pnpm-lock.yaml` is not in the document until the header is clicked. Docs is collapsed too. The group header's `style.position === "sticky"`. (AC1, AC2, AC16)
         2. With the review: Core shows `getByLabelText("1 files with findings")` (b.ts's only finding is dismissed, so it doesn't count). `src/a.ts` has the "Has review findings" dot and `src/b.ts` does not. The CRITICAL title and rationale render, plus the pill text "blocker". (AC3, AC4, AC5, AC11)
         3. The `src/a.ts:999` finding renders under "Findings outside the diff". (AC13)
         4. Click "Original order" → no group headers, file paths in the original `files` order. Click "Smart order" → groups are back. (AC6)
         5. Click "Dismiss" on the CRITICAL → `api.post` called with `/findings/<id>/dismiss`. After the mock returns reviews with `dismissed_at` set and the reviews query refetches, the Core counter and the `src/a.ts` dot are gone, and the card shows the "dismissed" tag. (AC12)
         6. Click "Hide comments (n)" → the CRITICAL title is gone and "blocker" stays. Click again → the title is back. (AC14)
         7. `REVIEWS = []` → "No review yet — run a review to see findings in the diff" is shown and there is no group counter. (AC18)
         8. `qc.invalidateQueries({ queryKey: ["reviews", "p1"] })` (using the `qc` returned by `renderWithProviders`) → `api.get` is called with `/pulls/p1/smart-diff` a second time. (AC19)
         9. Click the finding card header → rationale hidden (collapsible). (AC17)
   - Skills: `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`, `react-testing-library`
   - Done when:
     - All client tests are green.
     - No hardcoded UI string remains in `DiffTab/**` (`rg -n '"[A-Z][a-z]+ [a-z]' client/src/app/repos/\[repoId\]/pulls/\[number\]/_components/DiffTab` finds only test fixtures).
     - The tab works in `pnpm dev` on seeded PR #482: Core group, a "Findings outside the diff" block with the seeded cards, and no React warnings in the console.
   - Verify: `cd client && pnpm typecheck && pnpm test` · manual: `./scripts/dev.sh` → PR #482 → Files changed

10. **[e2e] Extend the diff flow to the grouped view (no model call)**
    - Files: `e2e/specs/05-pr-diff.flow.json` (edit)
    - Change: after the existing `wait --url tab=diff` step, add `{ "cmd": ["wait", "--text", "Reviewer-ordered diff"], "label": "smart order header renders" }` and `{ "cmd": ["wait", "--text", "Core"], "label": "core role group renders" }`. Keep the final `wait --text src/config.ts`. Update `description` to mention Smart Diff grouping.
    - Skills: — (read `e2e/README.md`)
    - Done when: the hermetic e2e run passes.
    - Verify: `cd e2e && npm run typecheck && npm run e2e:hermetic`

11. **[docs] API map**
    - Files: `server/README.md` (edit)
    - Change: in the "API map (starter)" mermaid flowchart, add to the `Review` subgraph the node `smartDiff["smart-diff (M5)<br/>/pulls/:id/smart-diff"]`. Do not restructure the diagram.
    - Skills: `mermaid-diagram`
    - Done when: the diagram renders (mermaid syntax valid).
    - Verify: `git diff --stat` shows only `server/README.md` for this step

12. **[main session — NOT the implementer] Demo fixture PR `demo/smart-diff-fixture` in CJ-N-a/dev-digest**
    - Change (main session, after steps 1–11 are merged locally or at least runnable):
      1. `git fetch origin && git switch -c demo/smart-diff-fixture origin/main`
      2. **Dependency → boilerplate + wiring:** `cd server && pnpm add ms@^2.1.3 && pnpm add -D @types/ms`. This changes `server/package.json` (wiring) and `server/pnpm-lock.yaml` (boilerplate).
      3. **Core logic with a deliberate reviewable issue:** `server/src/modules/pulls/status.ts`:
         - `import ms from 'ms';` and `export const STALE_AFTER = '7d';`.
         - `deriveReviewStatus` args gain `staleAfter?: Parameters<typeof ms>[0]`.
         - Replace the `staleMs` line with `const staleMs = args.staleDays != null ? args.staleDays * 86_400_000 : ms(args.staleAfter ?? STALE_AFTER);`.
         - **Deliberate issue:** no guard when `ms()` returns `undefined` for an unparseable string (e.g. `'7 dayz'`). The `>` comparison is then always false, so a reviewed PR silently never becomes `stale`.
      4. **Tests:** `server/test/pulls-status.test.ts`: add one happy-path case, `staleAfter: '2d'` → `stale` at 3 days old. Do not add a test for the invalid input.
      5. **Wiring (config):** `server/.env.example`: append `# PR_STALE_AFTER=7d  — how long a reviewed open PR stays fresh` (not read by `loadConfig`, a second reviewable drift).
      6. **Docs:** `server/README.md` Environment table: add a row `PR_STALE_AFTER` | `7d` | "stale threshold for reviewed PRs (ms format)".
      7. Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/pulls-status.test.ts`.
      8. Commit, `git push -u origin demo/smart-diff-fixture`, `gh pr create --repo CJ-N-a/dev-digest --base main --head demo/smart-diff-fixture --title "demo: Smart Diff fixture (do not merge)" --body "<fixture purpose, never merged>"`.
      9. In DevDigest: add or refresh repo `CJ-N-a/dev-digest`, open the PR (this syncs `pr_files`), Files changed shows Core `status.ts` · Tests `pulls-status.test.ts` · Wiring `package.json`, `.env.example` · Docs `README.md` · Boilerplate `pnpm-lock.yaml` (collapsed). Then Run review with a strong model and check the counters, dot, stripe/pill and card on `status.ts`.
    - Done when: the PR is open (never merged) and all five groups are non-empty in the Files changed tab.
    - Verify: `gh pr view --repo CJ-N-a/dev-digest demo/smart-diff-fixture --json files -q '.files[].path'` lists the six paths above.

13. **[main session — NOT the implementer] Feature PR + insights**
    - Change:
      - Push `home-work-03`. Open a PR into `main` in `CJ-N-a/dev-digest`. Its description has:
        - the implementation summary (contract, module, UI);
        - the subagents used (planner, plan-verifier, implementer, reviewers) and what plan-verifier found (AC15);
        - the demo PR link;
        - a 1–3 min demo video recorded by the user (AC7).
      - Run the `engineering-insights` end step (root/server/client INSIGHTS) via the insert-only script.
    - Done when: the PR exists with the description and video link.
    - Verify: `gh pr view --repo CJ-N-a/dev-digest --json body -q .body`

## Contract changes
- `SmartDiffRole` `['core','wiring','boilerplate']` → `['core','tests','wiring','docs','boilerplate']` (`contracts/brief.ts`). Server copy; client mirror needed: **yes** (byte-identical `brief.ts`).
- New endpoint `GET /pulls/:id/smart-diff` → `SmartDiffResponse` (= `SmartDiff`, existing schema; no shape change). `pseudocode_summary` is omitted; `split_suggestion` is constant except `total_lines`. Client mirror needed: **no** (`review-api.ts` already identical).
- `SMART_DIFF_ROLE_ORDER` is a **server domain constant** (`modules/smart-diff/domain-model/constants.ts`), not a shared contract. Display order reaches the client through the group order of the response.

## Tests
| AC | Test (package · file) | Asserts |
|---|---|---|
| 1 | server · `test/smart-diff.it.test.ts` | groups core→tests→wiring→docs→boilerplate, GitHub order within core |
| 1 | client · `DiffTab/DiffTab.test.tsx` (1) | group headers in order, each with label + "N files" |
| 2 | server · `test/smart-diff-classify.test.ts`, `test/smart-diff.it.test.ts` | `pnpm-lock.yaml` → boilerplate |
| 2 | client · `DiffTab.test.tsx` (1) | Docs + Boilerplate `aria-expanded=false`, lockfile hidden until expanded |
| 3 | client · `DiffTab.test.tsx` (2) | group counter = files with ≥1 active finding |
| 4 | client · `DiffTab.test.tsx` (2), `DiffViewer.test.tsx` | file dot present only with active findings |
| 5 | client · `DiffTab.test.tsx` (2), `DiffViewer.test.tsx` | card content under the `start_line` row: severity, title, rationale |
| 6 | client · `DiffTab.test.tsx` (4) | Original order = flat GitHub order; Smart order restores groups |
| 7 | manual (step 13) | fork PR + video |
| 8 | server · `test/smart-diff-classify.test.ts` | table "path → role" incl. the 3 disputed cases + `package.json`; constants ↔ enum sync |
| 9 | server · `test/smart-diff.it.test.ts` + `test/contracts.test.ts`; `diff` of both `brief.ts` (step 5) | `SmartDiff.parse` of the route body (plus the Fastify response schema); enum identical in both copies |
| 10 | server · `test/smart-diff.it.test.ts`, `test/smart-diff-use-case.test.ts` | 0 calls on all three `MockLLMProvider`s; grouping with zero reviews; use case depends only on `SmartDiffReader` |
| 11 | client · `DiffViewer.test.tsx`, `DiffTab.test.tsx` (2) | row `boxShadow` stripe in severity colour + "blocker" pill |
| 12 | client · `DiffTab.test.tsx` (5) | Dismiss POSTs, counter + dot drop, card muted; server · `smart-diff-domain.test.ts` + it-test: dismissed excluded from `finding_lines` |
| 13 | client · `annotations.test.ts`, `DiffViewer.test.tsx`, `DiffTab.test.tsx` (3) | out-of-patch finding in "Findings outside the diff" |
| 14 | client · `DiffTab.test.tsx` (6), `DiffViewer.test.tsx` | toggle hides cards, keeps pill/dot |
| 15 | manual (step 13) | PR description lists subagents + plan-verifier findings |
| 16 | client · `DiffTab.test.tsx` (1) | group header `position: sticky` |
| 17 | client · `DiffTab.test.tsx` (9) | card collapses to its header |
| 18 | client · `DiffTab.test.tsx` (7) | "No review yet" line, no counters |
| 19 | client · `DiffTab.test.tsx` (8) | reviews invalidation refetches smart-diff; counters derive from reviews |
| 20 | client · step 9 "Done when" `rg` check + all tests querying by i18n text | no hardcoded labels |
| A1 | server · `smart-diff-domain.test.ts`, `smart-diff.it.test.ts`; client · `DiffTab/helpers.test.ts` | same current-findings rule on both sides |

Run:
- server: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts' && DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` (arch:check must still report 14 warnings)
- reviewer-core (vendor/shared changed): `cd reviewer-core && npm run typecheck && npm test`
- client: `cd client && pnpm typecheck && pnpm test`
- contract mirror: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (repo root, exit 0)
- e2e: `cd e2e && npm run typecheck && npm run e2e:hermetic`

## Traceability (acceptance criterion → plan steps)
| AC | Steps |
|---|---|
| P1-1 groups in role order with label + count | 1, 2, 4, 5, 6, 7, 9, 10 |
| P1-2 lockfile in boilerplate; docs/boilerplate collapsed | 2, 9 |
| P1-3 header counter after Run review | 6, 9 |
| P1-4 file dot | 8, 9 |
| P1-5 card under `start_line`: severity, title, rationale | 8, 9 |
| P1-6 Original ↔ Smart toggle | 9 |
| P1-7 fork PR + demo video | 12, 13 (user records video) |
| P2-8 one constants file + table test | 2 |
| P2-9 route validates as `SmartDiff`; enum identical in both copies | 1, 4, 5 |
| P2-10 no LLM call; works with zero reviews | 3, 4 |
| P2-11 stripe + pill | 8, 9 |
| P2-12 Accept / Dismiss change state; counters drop dismissed | 2, 4, 9 |
| P2-13 outside-the-patch block | 8, 9 |
| P2-14 Show/Hide hides inline cards | 8, 9 |
| P2-15 PR lists subagents + plan-verifier findings | 13 |
| P3-16 sticky group header | 9 |
| P3-17 collapsible inline card | 9 (existing `FindingCard` header toggle) |
| P3-18 "No review yet" | 7, 9 |
| P3-19 counters update without reload | 6, 9 |
| P3-20 all labels from `prReview.json` | 7, 9 |

## Risks
- **GitHub order is not guaranteed by the DB.** `pr_files` has no position column and is read without `ORDER BY` (same as the existing `GET /pulls/:id` offline path). Postgres can return rows in a different order after vacuum reuses freed space. Mitigation: the client re-sorts each group by the index in `pr.files` (`buildGroupViews`). On the online path that is GitHub's order straight from the API. A server-side position column is out of scope; listed in Open questions.
- **Direct API consumers before the lazy sync** (server INSIGHTS 2026-11-30). `GET /pulls/:id/smart-diff` on a freshly imported PR returns `groups: []` until `GET /pulls/:id` has run. The UI is safe (DiffTab mounts after the detail loads), and the route doc comment states it. L08 reuse should pass the run's own file list to `classifyFile` rather than call the route.
- **Glob semantics (A5).** `dist/`, `build/`, `docs/` match at any depth, so a source folder named `build/` (e.g. `src/build/plan.ts`) becomes boilerplate. Accepted trade-off; the table test pins it.
- **Two finding sources** (smart-diff `finding_lines` vs client `currentFindings`). They can disagree briefly between refetches. Mitigation: the UI reads only the client rule (A9). Both implement A1 and are tested on both sides.
- **Effect-based cache sync in `useSmartDiff`.** If a future change sets reviews data without changing `dataUpdatedAt`, smart-diff won't refetch. Low impact, because the UI finding state doesn't depend on it.
- **Large PRs.** Every visible `FileCard` now calls `forFile` and builds `FindingCard` elements. Memoised per path; files over `AUTO_EXPAND_MAX_LINES` stay collapsed. Accepted for M5 (no virtualisation).
- **Findings on files absent from the diff** (renamed/removed paths) have no card to render in. They still appear in the Findings tab. Out of spec scope.
- **`FindingCard` style warning** (client INSIGHTS 2026-11-23) would appear if someone later passes `focused` in the diff. The plan forbids it.
- **Demo dependency typing.** Newer `@types/ms` may type the argument as a template-literal `StringValue`. The fixture uses `Parameters<typeof ms>[0]`, which compiles with either version.
- **e2e text collision.** "Core" also appears elsewhere? `wait --text` only needs one match on the diff tab; the flow runs after `tab=diff`, so a match elsewhere is harmless.

## Open questions
- RESOLVED (user): `dist/**` / `build/**` / `docs/**` match at any depth.
- Persist GitHub order in `pr_files` (a `position int` column + migration) so the server order is guaranteed? — RESOLVED (user): no. The client re-sorts; revisit with L08.
- RESOLVED (user): the Show/Hide count includes findings (comments + current findings).

## Handoff to reviewers
- **Architecture:**
  - Ring placement in `server/src/modules/smart-diff/**`:
    - `domain-model/` is pure (type-only `SmartDiffRole`);
    - `get-smart-diff.ts` depends only on the `SmartDiffReader` port;
    - Drizzle exists only in `infrastructure/smart-diff.drizzle-reader.ts`;
    - `compose.ts` is the only `Container` consumer;
    - `routes.ts` is transport only.
  - `arch:check` must stay at 14.
  - `classifyFile` has no HTTP/DB imports, so L08 can reuse it.
  - The `SmartDiffRole` widening is a spec-mandated reshape of an existing shared schema (additive). Both `brief.ts` copies must be identical.
  - Client:
    - `components/diff-viewer` gains a domain-free annotation slot API and imports nothing from `src/app/**`;
    - `FindingCard` stays route-local and is injected via slots from `DiffTab`;
    - folder anatomy under `DiffTab/_components/*`;
    - hook in `lib/hooks/smart-diff.ts` with a key factory;
    - the docs violet colour is a literal (no kit token).
- **Security:**
  - New read endpoint `GET /pulls/:id/smart-diff`: `IdParams` uuid validation, workspace scoping on `pull_requests` and `reviews`, 404 for foreign PRs (integration-tested).
  - No external calls (no LLM, no GitHub) and no secrets touched.
  - Paths from `pr_files` are only regex-matched and returned, never used for filesystem access.
  - Client renders finding text through the existing `FindingCard` / `Markdown` path, with no new HTML sinks.
  - The demo branch adds a third-party dependency (`ms`) only on a never-merged fixture branch.
- **Plan-verifier:**
  - Every AC row in Tests/Traceability maps to a file in Steps.
  - Step 0 approval is present.
  - The client mirror is limited to `brief.ts`.
  - No `.claude/`, migration, lockfile or `.env.example` change on `home-work-03`.
  - Steps 12–13 are main-session only.
  - The `arch:check` baseline (14) is stated.
