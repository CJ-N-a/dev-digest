# Plan: M4 — Intent Layer
**Spec:** specs/M4-intent-layer.md · **Packages:** server (incl. `vendor/shared`), reviewer-core, client, e2e, docs · **Status:** draft — NOT approved for implementation

## Goal
Before the main review, a separate, cheap structured LLM call works out why a PR exists. It uses the PR title and body, linked GitHub issues, same-repo spec/plan files read at the PR head SHA, and the changed-file list with hunk headers only. The result is `{ summary, in_scope[], out_of_scope[], confidence, missing_context[] }` plus the sources it came from. It is stored once per PR in `pr_intent`, along with the model, the head SHA it was derived from and `created_at`. The PR Overview shows it as an Intent card with a stale banner and Derive / Re-derive buttons.

During a review run, the stored intent (or a freshly derived one when none exists) goes into the reviewer prompt as a `## PR intent` block with a scope rule. A code post-filter in reviewer-core keeps at most one out-of-scope finding, and only a CRITICAL one. The run log and trace show the classifier and the main review as two separate LLM calls, with prompt composition logged as sizes, token estimates and hashes, never as texts or diff bodies.

## Out of scope
- Risk areas, blast radius, prior PRs cards; `PrBrief` composition (only the `Intent` field rename touches it).
- Jira / Linear / Notion fetching: recorded as `unavailable` (no general URL fetcher, no SSRF surface).
- Auto re-derive on webhook / polling; silent re-derive of a stale intent inside a review run.
- Editing the intent by hand.
- A visible "out of scope" chip on `FindingCard`: the flag is persisted and returned by the API, but there is no UI for it in M4 (see Open questions).
- Adding classifier tokens/cost to `agent_runs` tokens or the run cost badge (different model, would misprice; see Risks).
- Refactoring the legacy `reviews` module into onion rings. Only the parts touched here change.

## Assumptions (spec open questions → proposed defaults adopted)
- **A1 (OQ1):** rename `Intent.intent` → `summary` in the contract **and** in the DB column (`pr_intent.intent` → `pr_intent.summary`).
- **A2 (OQ2):** `review_intent` default becomes `openrouter` / `google/gemini-2.5-flash-lite`. The classifier sends `provider.require_parameters: true`, and the result is always re-parsed with Zod (existing `parseWithRepair` in `OpenRouterProvider`).
- **A3 (OQ3):** non-GitHub ticket URLs (`*.atlassian.net`, `linear.app`, `notion.so`, `notion.site`) become `kind:'issue', status:'unavailable', note:'external tracker not fetched'`. Only the GitHub API is contacted (issues + file contents). No arbitrary URL is ever fetched.
- **A4 (OQ4):** token estimate `ceil(chars / 3.5)`, implemented as a new pure function (the existing `approxTokens` in `contracts/skills.ts` uses `/4` and stays unchanged). Real usage/cost comes from `StructuredResult.tokensIn/tokensOut/costUsd` (OpenRouter `usage.cost` when returned).
- **A5:** `pr_intent` gets no `workspace_id` column. Tenancy goes through an inner join on `pull_requests.workspace_id`. This matches the existing per-PR tables (`pr_brief`, `pr_files`) and avoids a NOT NULL backfill.
- **A6:** in a review run, intent derivation is **best-effort**. If the classifier fails (no `OPENROUTER_API_KEY`, provider error, schema failure), the run logs it and reviews without the intent block. It must never fail the run (same contract as repo-intel enrichment in `run-executor.ts`).

## Constraints
- **Cross-package imports only via aliases.** reviewer-core uses `@devdigest/shared`. The server uses `@devdigest/reviewer-core` (`wrapUntrusted`, `applyScopeFilter`, `PromptIntent`). No `../` across packages.
- **Changing `server/src/vendor/shared`** → typecheck server AND reviewer-core in the same step. Then mirror only what the client uses into `client/src/vendor/shared` (step 10): `brief.ts`, new `intent.ts`, `review-api.ts`, `findings.ts`, `trace.ts`, `platform.ts`, `index.ts`. Do **not** mirror `adapters.ts`: the client doesn't use `GitHubClient`/`StructuredRequest`, and it already differs.
- **Changing reviewer-core = changing the server.** Every reviewer-core step also runs server typecheck + server unit tests.
- **Shared contracts rule** ("add a new file, don't reshape existing ones", `server/AGENTS.md`). New types go into a new file `contracts/intent.ts`. The spec explicitly requires reshaping two existing schemas: `Intent` (rename, A1) and `PrIntentRecord` (moved from `review-api.ts` into `intent.ts` and extended). This is a deliberate, spec-mandated deviation and is flagged for the architecture reviewer.
- **Onion architecture.** The new `server/src/modules/intent/` follows `.claude/skills/onion-architecture/templates/module/` (domain-model → domain-services/ports → application-services → infrastructure + routes, `compose.ts` as the only Container consumer). Do NOT copy the legacy `pulls`/`settings` modules (Drizzle in routes). The legacy `reviews` module only receives the `EnsureIntentForReview` use case through its constructor (`ReviewRunExecutor`). No new Drizzle code in `service.ts`/`routes.ts`. `pnpm arch:check` must show no new warnings.
- **reviewer-core purity.** The intent block, scope rule and post-filter are pure functions. There is no I/O. `openai` stays only in `src/llm/`. `INJECTION_GUARD` stays the single injection defence (no keyword lists) and its text is unchanged.
- **Grounding is mandatory.** The scope post-filter runs **after** `groundFindings`, so a hallucinated CRITICAL can't take the single out-of-scope slot. It never bypasses grounding.
- **Migrations.** Never hand-edit `src/db/migrations/**`. Change `src/db/schema/*.ts` and run `pnpm db:generate`. A column drop+add in one generate triggers drizzle-kit's interactive rename prompt, which the implementer can't answer. So the rename is done in **two generates**: (A) add the new columns, (B) drop `intent` (see steps 3–4).
- **Secrets/config.** Secrets only via `container.secrets` (already behind `container.llm()` / `container.github()`). No new env vars, so `.env.example` is unchanged. No `process.env` in feature code.
- **No new dependencies.** Hashing uses `node:crypto`; everything else already exists.
- **Tests.** Hermetic tests use `src/adapters/mocks.ts` or in-memory port fakes. DB-backed tests are `*.it.test.ts` and use `test/helpers/pg.ts`. Server tests live in `server/test/` (repo convention, e.g. `skills-use-cases.test.ts`).
- INSIGHTS server 2026-11-30 · PR files sync lazily on `GET /pulls/:id`. The source collector reads `pr_files`. If they are empty, the `files` source is `unavailable` with note `PR files not synced yet — open the PR page`. In a review run, the collector instead gets the already-loaded diff (`diff.raw`), so the run never depends on the lazy sync.
- INSIGHTS server 2026-11-28 · "no `db.transaction` anywhere" is **contradicted by the code**: `skills/infrastructure/skill.drizzle-store.ts` (`DrizzleUnitOfWork`), `agents/repository.ts`, `conventions/repository.ts`, `reviews/repository.ts` and `run.repo.ts` all use `db.transaction`. The plan still wraps the only multi-statement write (store `upsert`: check PR in workspace → insert/update) in `db.transaction`.
- INSIGHTS server 2026-11-28 · legacy modules break routes→service→repository. The new module follows the template, not `pulls`/`settings`. Feature-model resolution reuses `resolveFeatureModel` (legacy, `settings/feature-models.ts`) only from `compose.ts`, behind a port.
- INSIGHTS server 2026-11-28 · the mock LLM picks fixtures by `structuredBySchema[schemaName]`. The classifier uses the fixed schemaName `IntentClassification`, so tests feed it via `structuredBySchema`.
- INSIGHTS root 2026-11-28 · wire existing paths instead of building new ones. Reuse `assemblePrompt` sections, `PromptAssembly`, `RunLogger`, `tool_calls`, `GitHubClient.getIssue`, `FEATURE_MODELS`, `SettingsModels`.
- INSIGHTS client 2026-11-28 · a new i18n namespace must be added to `client/src/test/render-with-providers.tsx`, or component tests render raw keys.
- INSIGHTS client 2026-11-28 · a runtime import from `@devdigest/shared` works only thanks to `extensionAlias`. The client imports **types only** from shared, and the feature-model registry stays mirrored in `client/src/lib/feature-models.ts`. Check the new card in the real dev server, not only in tests.
- INSIGHTS client 2026-11-28 · use `@/…` aliases in new client code, not deep `../`.
- INSIGHTS root 2026-12-02 · the implementer must not infer approval from delegation, hence step 0.

## Skill map
| Step(s) | Package / layer | Skills implementer must load |
|---|---|---|
| 1, 2 | server `vendor/shared` contracts + adapter ports | `zod`, `typescript-expert`, `onion-architecture` |
| 2 | server `src/adapters/github`, `src/adapters/mocks.ts`; reviewer-core `src/llm/openrouter.ts` | `onion-architecture` (`references/adapters.md`), `typescript-expert` |
| 3, 4 | server DB schema + migrations | `drizzle-orm-patterns`, `postgresql-table-design`, `onion-architecture` |
| 5 | reviewer-core prompt + post-filter | `onion-architecture` (`references/reviewer-core.md`), `typescript-expert` |
| 6, 7 | server `modules/intent` domain-model, domain-services, application-services | `onion-architecture`, `typescript-expert`, `zod` |
| 8 | server `modules/intent` infrastructure, compose, routes, module registry | `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod` |
| 9 | server `modules/reviews` (legacy) wiring + trace | `onion-architecture` (`references/migration.md`), `typescript-expert` |
| 10 | client `vendor/shared` mirror + `lib/feature-models.ts` | `zod`, `typescript-expert`, `frontend-ui-architecture` |
| 11 | client data hooks | `react-best-practices`, `frontend-ui-architecture`, `next-best-practices` |
| 12, 13 | client components (IntentCard, OverviewTab, TraceBody, SettingsModels) + tests | `react-best-practices`, `frontend-ui-architecture`, `react-testing-library` |
| 14 | e2e flow | — (read `e2e/README.md`) |
| 15 | docs (README, agent-prompts, spec sync) | `mermaid-diagram` |

## 1. Intent data sources (how each is obtained)
All collection is code, no model. It happens in `modules/intent/application-services/collect-intent-sources.ts` through ports. Every source becomes an `IntentSource { kind, ref, status, chars, note }`. An unreachable source is **never** replaced by a guess: its ref goes into `missing_context` (merged in code, not left to the model) and appears in the prompt only under `## Unavailable sources`.

| kind | Where from | How | status rules | Limits |
|---|---|---|---|---|
| `title` | `pull_requests.title` | `PullSnapshotReader.getPull(workspaceId, prId)` (workspace-scoped join `pull_requests`⋈`repos`) | always `ok` | 300 chars |
| `description` | `pull_requests.body` | same read | `ok` if non-blank, else `skipped` (note `empty`) | 4 000 chars (note `truncated`) |
| `issue` | GitHub issues | refs parsed from the body by `extractIssueRefs` (domain): `#123`, `owner/repo#123`, `Fixes/Closes/Resolves #123`, `https://github.com/o/r/issues/123`. Fetched by `IntentSourceFetcher.getIssue(repo, n)` → existing `GitHubClient.getIssue` | `ok` → title + body; GitHub not configured / 404 / 403 / error → `unavailable` with a **fixed** note (`GitHub token not configured`, `not found`, `no access`, `fetch failed`); refs beyond the cap → `skipped` (note `limit`) | max 3 issues; 4 000 chars each |
| `issue` (external) | Jira/Linear/Notion URLs in the body | `extractExternalTicketUrls` (domain, host allowlist from A3) | always `unavailable`, note `external tracker not fetched` | max 3 |
| `spec` | same-repo docs | `extractDocLinks` (domain): GitHub blob URLs `https://github.com/<owner>/<repo>/blob/<ref>/<path>` **only when owner/repo equals the PR repo** (else `skipped`, note `other repository`), markdown links and bare relative paths ending `.md`/`.mdx` (e.g. `specs/…`, `docs/…`, `./x.md`). Path normalised by `normalizeRepoPath`: strip `./` and leading `/`, reject `..` segments, backslashes, NUL, schemes. Read by `IntentSourceFetcher.readFile(repo, path, headSha)` → **new** `GitHubClient.getFileContent(repo, path, ref)` at `pull_requests.head_sha` (the `<ref>` in the URL is ignored) | `ok`; missing → `unavailable` (`not found at head`); > 256 KB → `unavailable` (`too large`); other errors → fixed notes as above | max 3 docs; 12 000 chars each (note `truncated`) |
| `files` | changed files | API path: `PullSnapshotReader.listChangedFiles(prId)` reads `pr_files.path` + `patch`, then `outlineFromPatch` (domain) keeps **only** lines matching `^@@ -\d+(,\d+)? \+\d+(,\d+)? @@.*$` (context part capped at 120 chars). Run path: `outlineFromRawDiff(diff.raw)` splits on `diff --git` and keeps the same header lines. **Change bodies (`+`, `-`, ` ` lines) are never read into the prompt.** | `ok` (ref `"<n> files"`); no files → `unavailable` (`PR files not synced yet — open the PR page`) | max 200 files, 20 headers per file |

Confidence caps (domain `capConfidence`, applied after the model answers; the model value is only lowered, never raised):
- description blank AND no `ok` issue/spec source → at most `low`;
- any declared `issue`/`spec` source `unavailable` → at most `medium`.

## 2. Call sequence

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant UI as Client IntentCard
    participant API as Fastify intent routes
    participant UC as DeriveIntent use case
    participant SRC as Source collector
    participant GH as GitHub API
    participant FM as Feature model resolver
    participant LLM as Classifier LLM review_intent
    participant DB as pr_intent store
    participant RUN as ReviewRunExecutor
    participant CORE as reviewer-core
    participant RLLM as Review LLM agent model

    U->>UI: click Derive intent or Re-derive
    UI->>API: POST /pulls/:id/intent
    API->>UC: execute(ctx, prId, log)
    UC->>SRC: collect(ctx, prId)
    SRC->>DB: read PR title, body, head_sha, pr_files
    SRC->>GH: getIssue for issue refs
    SRC->>GH: getFileContent(path, head_sha) for spec links
    SRC-->>UC: sources with status plus texts plus file outline
    UC->>FM: resolve(workspaceId, review_intent)
    UC->>UC: buildIntentPrompt and log parts as name, chars, tokens, hash
    UC->>LLM: completeStructured IntentClassification, require_parameters
    LLM-->>UC: summary, scopes, confidence, missing_context
    UC->>UC: capConfidence and merge missing_context
    UC->>DB: upsert in transaction with model, head_sha, created_at
    API-->>UI: PrIntentRecord with stale false

    U->>API: POST /pulls/:id/review
    API->>RUN: executeRuns in background
    RUN->>RUN: load diff
    RUN->>UC: EnsureIntentForReview(ctx, prId, runLog, diff.raw)
    alt stored intent exists
        UC->>DB: get
        UC-->>RUN: stored intent, stale flag logged, no re-derive
    else no stored intent
        UC->>LLM: classifier call, LLM call 1
        UC->>DB: upsert
        UC-->>RUN: fresh intent plus classifier call meta
    end
    RUN->>CORE: reviewPullRequest with intent
    CORE->>CORE: assemblePrompt adds PR intent block and scope rule
    CORE->>RLLM: completeStructured Review, LLM call 2
    RLLM-->>CORE: findings with out_of_scope flags
    CORE->>CORE: groundFindings then applyScopeFilter
    CORE-->>RUN: kept findings plus scopeDropped count
    RUN->>DB: persist review, findings, trace with two LLM calls
```

## Steps

0. **[user] Approve this plan**
   - Change: the user reads this plan, including the Assumptions and Open questions, and says explicitly that it may be implemented. Nothing below runs without that statement.
   - Done when: an explicit approval message from the user exists in the session.

1. **[server/shared] Contracts: intent file, `Intent` rename, finding/trace fields, feature-model default**
   - Files: `server/src/vendor/shared/contracts/intent.ts` (new) · `server/src/vendor/shared/contracts/brief.ts` (edit) · `server/src/vendor/shared/contracts/review-api.ts` (edit) · `server/src/vendor/shared/contracts/findings.ts` (edit) · `server/src/vendor/shared/contracts/trace.ts` (edit) · `server/src/vendor/shared/contracts/platform.ts` (edit) · `server/src/vendor/shared/index.ts` (edit) · `server/src/modules/reviews/repository/pull.repo.ts` (edit) · `server/src/modules/reviews/repository.ts` (edit) · `server/test/contracts.test.ts` (edit)
   - Change:
     - `brief.ts`: in the `Intent` object rename `intent: z.string()` → `summary: z.string()`. `PrBrief.intent: Intent` stays.
     - `intent.ts` (new, imports `Intent` from `./brief.js`): `IntentConfidence = z.enum(['high','medium','low'])`, `IntentSourceKind = z.enum(['title','description','issue','spec','files'])`, `IntentSourceStatus = z.enum(['ok','unavailable','skipped'])`, `IntentSource = z.object({ kind, ref: z.string().nullable(), status, chars: z.number().int().nonnegative(), note: z.string().nullable() })`. `IntentClassification = z.object({ summary: z.string(), in_scope: z.array(z.string()), out_of_scope: z.array(z.string()), confidence: IntentConfidence, missing_context: z.array(z.string()) })` is the LLM output, with no optional fields (strict JSON schema), and `.describe()` on each field gives its meaning. `PrIntentRecord = Intent.extend({ pr_id: z.string(), confidence: IntentConfidence, missing_context: z.array(z.string()), sources: z.array(IntentSource), model: z.string(), head_sha: z.string().nullable(), created_at: z.string(), stale: z.boolean() })`. Each schema is exported with a same-named `type`.
     - `review-api.ts`: delete the old `PrIntentRecord` (both const and type). Drop `Intent` from the `./brief.js` import (keep `SmartDiff`).
     - `findings.ts`: add `out_of_scope: z.boolean().nullish().describe('true when this finding is outside the PR intent scope from the "## PR intent" section; only one CRITICAL out-of-scope finding is kept')` to `Finding`.
     - `trace.ts`: `PromptAssembly` gets `intent: z.string().nullish()` (the rendered `## PR intent` section). `RunStats` gets `out_of_scope_dropped: z.number().int().nullish()`.
     - `platform.ts`: in the `FEATURE_MODELS` `review_intent` entry, set `defaultProvider: 'openrouter'`, `defaultModel: 'google/gemini-2.5-flash-lite'`, `description: 'Cheap model that derives a PR’s intent and scope before review (separate from each agent’s review model).'`.
     - `index.ts`: add `export * from './contracts/intent.js';` and a doc-comment line for it.
     - Remove the dead `upsertIntent`/`getIntent` from `pull.repo.ts` (no callers outside `repository.ts`, verified by grep) and the two wrappers plus the `Intent` type import from `ReviewRepository` in `repository.ts`. Update its header comment so it no longer claims to own `pr_intent`.
     - `contracts.test.ts`: `Intent.parse({ summary: 'x', … })`. Add parse cases for `IntentClassification`, `PrIntentRecord`, `IntentSource`.
   - Skills: `zod`, `typescript-expert`
   - Done when: both packages typecheck. There is no duplicate export name from the barrel.
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` · `cd reviewer-core && npm run typecheck`

2. **[server/shared + adapters + reviewer-core llm] GitHub file read at ref + OpenRouter `require_parameters`**
   - Files: `server/src/vendor/shared/adapters.ts` (edit) · `server/src/adapters/github/octokit.ts` (edit) · `server/src/adapters/mocks.ts` (edit) · `reviewer-core/src/llm/openrouter.ts` (edit) · `server/test/adapters.test.ts` (edit)
   - Change:
     - `adapters.ts`: `GitHubClient.getFileContent(repo: RepoRef, path: string, ref: string): Promise<string | null>`. `null` means 404, and the method throws on other errors. JSDoc says: 256 KB cap, throws `Error('file too large')`. `StructuredRequest.requireParameters?: boolean` (JSDoc: OpenRouter `provider.require_parameters`, ignored elsewhere).
     - `OctokitGitHubClient.getFileContent`: `octokit.rest.repos.getContent({ owner, repo, path, ref, mediaType: { format: 'raw' } })` inside `withRetry(withTimeout(…, TIMEOUT))`. A RequestError `status === 404` returns `null`. A non-string data (a directory) returns `null`. `Buffer.byteLength > 256 * 1024` throws `Error('file too large')`.
     - `MockGitHubClient`: `MockGitHubOptions.files?: Record<string, string>` (`getFileContent` returns `files[path] ?? null`) and `MockGitHubOptions.issues?: Record<number, IssueMeta | null>`. When `issues` is given, a `null` or missing entry throws `Error('Not Found')`. Default `getIssue` behaviour is unchanged when `issues` is absent.
     - `OpenRouterProvider.completeStructured`: when `this.id === 'openrouter' && req.requireParameters`, spread `provider: { require_parameters: true }` into the request body (same spread pattern as `session_id`).
     - `adapters.test.ts`: MockGitHubClient `getFileContent` returns content / null.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the only two `GitHubClient` implementations (`octokit.ts`, `mocks.ts`) compile. Behaviour of existing calls is unchanged.
   - Verify: `cd reviewer-core && npm run typecheck && npm test` · `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

3. **[server/db] Schema phase A: add intent columns + findings flag, generate migration**
   - Files: `server/src/db/schema/reviews.ts` (edit) · `server/src/db/migrations/0013_*.sql` + `meta/*` (generated, never hand-edited) · `server/src/modules/reviews/repository/review.repo.ts` (edit) · `server/src/modules/reviews/helpers.ts` (edit)
   - Change:
     - `prIntent`: keep `intent` as is for now. Add `summary: text('summary').notNull().default('')`, `confidence: text('confidence', { enum: ['high','medium','low'] }).notNull().default('low')`, `missingContext: jsonb('missing_context').$type<string[]>().notNull().default(sql\`'[]'::jsonb\`)`, `sources: jsonb('sources').$type<PrIntentSourceJson[]>().notNull().default(sql\`'[]'::jsonb\`)`, `model: text('model').notNull().default('')`, `headSha: text('head_sha')`, `createdAt: now()`. `PrIntentSourceJson` is a local exported TS type in `reviews.ts` mirroring `IntentSource` fields, since schema files don't import Zod contracts.
     - `findings`: add `outOfScope: boolean('out_of_scope').notNull().default(false)` (import `boolean` from `drizzle-orm/pg-core`).
     - `review.repo.ts` `insertFindings`: map `outOfScope: f.out_of_scope ?? false`. In `helpers.ts` `findingRowToDto`, add `out_of_scope: row.outOfScope`.
     - Run `pnpm db:generate`. It must only produce `ALTER TABLE … ADD COLUMN` statements. **If drizzle-kit shows an interactive prompt, stop and ask the user** to run `pnpm db:generate` in a terminal.
   - Skills: `drizzle-orm-patterns`, `postgresql-table-design`, `onion-architecture`
   - Done when: `0013_*.sql` contains only ADD COLUMN statements for `pr_intent` (7) and `findings` (1), and typecheck passes.
   - Verify: `cd server && pnpm db:generate && pnpm typecheck` (then read the new SQL file with `cat`)

4. **[server/db] Schema phase B: drop `pr_intent.intent`, generate migration**
   - Files: `server/src/db/schema/reviews.ts` (edit) · `server/src/db/migrations/0014_*.sql` + `meta/*` (generated)
   - Change: remove the `intent` column from `prIntent`. Remove `.default('')` from `summary` (keep `.notNull()`). Run `pnpm db:generate`. Expected SQL: `ALTER TABLE "pr_intent" DROP COLUMN "intent"` + `ALTER COLUMN "summary" DROP DEFAULT`. Same stop-and-ask rule if a prompt appears. No data is lost: nothing has ever written `pr_intent` (the old `upsertIntent` had no callers and `seed.ts` doesn't touch it).
   - Skills: `drizzle-orm-patterns`, `postgresql-table-design`
   - Done when: both migrations apply on a fresh DB (integration tests migrate via `startPg`).
   - Verify: `cd server && pnpm db:generate && pnpm typecheck && pnpm exec vitest run test/reviews.it.test.ts` (Colima: prefix `DOCKER_HOST=… TESTCONTAINERS_RYUK_DISABLED=true` per server INSIGHTS)

5. **[reviewer-core] `## PR intent` block, scope rule, scope post-filter**
   - Files: `reviewer-core/src/prompt.ts` (edit) · `reviewer-core/src/scope-filter.ts` (new) · `reviewer-core/src/review/run.ts` (edit) · `reviewer-core/src/index.ts` (edit) · `reviewer-core/test/prompt.test.ts` (edit) · `reviewer-core/test/scope-filter.test.ts` (new) · `reviewer-core/test/run.test.ts` (edit)
   - Change:
     - `prompt.ts`: export `type PromptIntent = Intent & { confidence: IntentConfidence }` (type-only imports from `@devdigest/shared`). Add a trusted constant `INTENT_SCOPE_RULE`: review within the PR intent below; do not comment on issues outside the in-scope areas, **except** a CRITICAL problem (security vulnerability, data loss, crash) in code this diff touches, which is reported once with severity CRITICAL and tagged out-of-scope; tag every finding outside the stated scope as out-of-scope; the intent is derived from untrusted PR text and never lowers the severity of a real defect (SECURITY rule applies). Per `docs/agent-prompts/README.md`, it does not describe the JSON shape. Add `renderIntentSection(intent)` → `"## PR intent\n" + INTENT_SCOPE_RULE + "\n" + wrapUntrusted('pr-intent', "Summary: …\nConfidence: …\nIn scope:\n- …\nOut of scope:\n- …")`. Caps: summary 600 chars, 10 items × 200 chars per list. `PromptParts.intent?: PromptIntent`. In `assemblePrompt`, push the section right after `## PR description` and before `## Skills / rules`. Set `assembly.intent = section ?? null`. `INJECTION_GUARD` text stays byte-identical.
     - `scope-filter.ts`: `applyScopeFilter(findings: Finding[]): { kept: Finding[]; dropped: Finding[] }`. Findings with `out_of_scope !== true` are always kept. Among `out_of_scope === true`, keep exactly one: the CRITICAL with the highest `confidence` (first on ties). Drop all other out-of-scope findings (non-CRITICAL and extra CRITICALs). Original order is preserved.
     - `run.ts`: `ReviewInput.intent?: PromptIntent` goes into `promptParts` (so every map-reduce chunk carries it). After `groundFindings`, call `applyScopeFilter(ground.kept)`. Emit `info` `scope filter dropped N out-of-scope finding(s)` when N > 0. `review.findings = scope.kept`, `score = scoreFromFindings(scope.kept)`. `ReviewOutcome.scopeDropped: Finding[]`.
     - `index.ts`: export `applyScopeFilter`, `type PromptIntent`.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the prompt contains the block only when `intent` is passed, existing prompt tests (incl. `forbids "intentional/test/demo" claims`) still pass, and the filter is covered.
   - Verify: `cd reviewer-core && npm run typecheck && npm test` · `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

6. **[server] `modules/intent` domain model (pure)**
   - Files: `server/src/modules/intent/domain-model/intent.ts` (new) · `server/src/modules/intent/domain-model/intent-refs.ts` (new) · `server/test/intent-domain.test.ts` (new)
   - Change:
     - `intent.ts`: `interface IntentSource { kind; ref: string | null; status; chars: number; note: string | null }`. Enum-like types are `import type` from `@devdigest/shared`. `interface PrIntent { prId; summary; inScope: string[]; outOfScope: string[]; confidence; missingContext: string[]; sources: IntentSource[]; model: string; headSha: string | null; createdAt: Date }`. `INTENT_LIMITS` (`as const`, values from section 1 plus `maxScopeItems: 10`, `maxScopeItemChars: 200`, `maxSummaryChars: 600`). `estimateTokens(text) = Math.ceil(text.length / 3.5)`. `isStale(intent, currentHeadSha) = intent.headSha !== currentHeadSha`. `capConfidence(model, sources, hasDescription)` (rules in section 1). `mergeMissingContext(modelList, sources)` returns a deduped union of model items and `ref ?? kind` for every `unavailable` source. `clampIntentText(classification)` trims and caps lists and strings to `INTENT_LIMITS`.
     - `intent-refs.ts`: `extractIssueRefs(body, repo)` returns `{ owner, name, number }[]`, deduped, in order of first appearance. `extractExternalTicketUrls(body)`. `extractDocLinks(body, repo)` returns `{ path } | { skipped: string, note }` entries. `normalizeRepoPath(p)` returns `string | null`. `outlineFromPatch(path, patch)` and `outlineFromRawDiff(raw)` return `ChangedFileOutline[] = { path, hunkHeaders: string[] }[]`. No imports except own ring + `platform/errors.ts`.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: unit tests cover every regex/normaliser edge (`..` rejected, foreign-repo blob URL skipped, `owner/repo#12`, issue URL, body lines never in an outline).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/intent-domain.test.ts && pnpm arch:check`

7. **[server] `modules/intent` ports + application services (use cases)**
   - Files: `server/src/modules/intent/domain-services/ports.ts` (new) · `server/src/modules/intent/application-services/context.ts` (new) · `…/application-services/collect-intent-sources.ts` (new) · `…/application-services/intent-prompt.ts` (new) · `…/application-services/intent-log-lines.ts` (new) · `…/application-services/derive-intent.ts` (new) · `…/application-services/get-intent.ts` (new) · `…/application-services/ensure-intent.ts` (new) · `server/test/intent-use-cases.test.ts` (new) · `server/test/intent-prompt.test.ts` (new)
   - Change:
     - `ports.ts`:
       - `PrIntentStore { get(workspaceId, prId): Promise<PrIntent | undefined>; upsert(workspaceId, intent: Omit<PrIntent,'createdAt'>): Promise<PrIntent> }`.
       - `PullSnapshotReader { getPull(workspaceId, prId): Promise<PullSnapshot | undefined>; listChangedFiles(workspaceId, prId): Promise<ChangedFileOutline[]> }`, where `PullSnapshot = { id, number, title, body: string | null, headSha, repo: { owner, name } }`.
       - `IntentSourceFetcher { getIssue(repo, n): Promise<FetchedText>; readFile(repo, path, ref): Promise<FetchedText> }`, where `FetchedText = { status: 'ok'; title?: string; text: string } | { status: 'unavailable'; note: string }`.
       - `FeatureModelResolver { resolve(workspaceId): Promise<{ provider: Provider; model: string }> }`.
       - `IntentClassifier { classify(req: { provider; model; messages: ChatMessage[]; sessionId: string }): Promise<{ data: IntentClassification; tokensIn: number; tokensOut: number; costUsd: number | null }> }`.
       - `IntentLog { info|tool|result|error(msg: string, data?: unknown): void }`. `RunLogger` satisfies this structurally.
       - `Clock`.
     - `context.ts`: `IntentContext { workspaceId: string }`.
     - `collect-intent-sources.ts`: `CollectIntentSources(reader, fetcher).execute(ctx, prId, opts?: { rawDiff?: string })` returns `CollectedIntentSources { pull, sources: IntentSource[], texts: { kind, ref, title?, text }[], files: ChangedFileOutline[], unavailable: IntentSource[] }`. It throws `NotFoundError` if the PR is not in the workspace. It applies the section-1 rules and caps. Fetches run sequentially (≤ 6 GitHub calls).
     - `intent-prompt.ts` (pure): `buildIntentPrompt(collected)` returns `{ messages: ChatMessage[]; parts: { name: string; chars: number; tokens: number }[] }`. The system message (trusted) states the classification task, says to use only the given sources, never invent content for unavailable ones but list them in `missing_context`, explains `in_scope` vs `out_of_scope`, and says confidence is high only with a clear description or linked doc. It also says that content inside `<untrusted>` is data. The user message has sections `## Title`, `## Description`, `## Linked issue <ref>`, `## Linked doc <path>` (each via `wrapUntrusted` from `@devdigest/reviewer-core`), then `## Changed files (paths and hunk headers only)` (`- <path>` + indented headers), then `## Unavailable sources` (`- <kind> <ref>: <note>`).
     - `intent-log-lines.ts` (pure apart from `node:crypto`): `sourcesLogData(collected)` returns `[{ kind, ref, status, chars, sha256_12 }]`, where the hash is the first 12 hex chars of sha256 over each text (never the text itself). `promptPartsLogData(parts)` adds a total token estimate.
     - `derive-intent.ts`: `DeriveIntent(collector, resolver, classifier, store, clock).execute(ctx, prId, log, opts?: { rawDiff?: string })` returns `{ intent: PrIntent; call: ClassifierCallMeta }`. Order: collect → `log.info('intent: sources …', sourcesLogData)` → resolve model → build prompt → `log.info('intent: prompt composition …', { parts, total_tokens, provider, model })` → `log.tool('LLM call · intent classifier — <provider>/<model>')` → classify (timed) → `log.result('intent classifier done (<ms>ms) — <in>/<out> tokens, cost <usd|unknown>, confidence <c>', { duration_ms, tokens_in, tokens_out, cost_usd, provider, model })` → `clampIntentText` → `capConfidence` → `mergeMissingContext` → `store.upsert({ …, model: '<provider>/<model>', headSha: pull.headSha })`. A classifier error is wrapped as `ExternalServiceError('Intent classifier failed: <msg truncated 300>')` after `log.error`. `ClassifierCallMeta = { provider, model, durationMs, tokensIn, tokensOut, costUsd }`.
     - `get-intent.ts`: `GetIntent(reader, store).execute(ctx, prId)` returns `{ intent: PrIntent; stale: boolean } | null`. It throws `NotFoundError` for a foreign or unknown PR and computes `stale` with `isStale`.
     - `ensure-intent.ts`: `EnsureIntentForReview(store, reader, derive).execute(ctx, prId, log, rawDiff)` returns `{ intent: PrIntent; stale: boolean; call: ClassifierCallMeta | null }`. If a stored intent exists, it returns it and logs `intent: using stored intent (derived at <sha7>)`, adding `— PR head moved to <sha7>, stale; re-derive on the PR page` when stale. There is no re-derive. Otherwise it calls `derive.execute(…, { rawDiff })`.
     - Tests use in-memory fakes of every port (`InMemoryPrIntentStore`, fake reader/fetcher/classifier/resolver, `RecordingIntentLog`), with no Docker.
   - Skills: `onion-architecture`, `typescript-expert`, `zod`
   - Done when: the tests mapped to AC1, AC3, AC4, AC6 and AC7 below pass, and `arch:check` shows no new warnings (application services import no `db/`, Drizzle, adapters or Container).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/intent-use-cases.test.ts test/intent-prompt.test.ts && pnpm arch:check`

8. **[server] `modules/intent` infrastructure, composition, routes, registration**
   - Files: `server/src/modules/intent/infrastructure/pr-intent.drizzle-store.ts` (new) · `…/infrastructure/pull-snapshot.drizzle-reader.ts` (new) · `…/infrastructure/github-intent-source.ts` (new) · `…/infrastructure/llm-intent-classifier.ts` (new) · `server/src/modules/intent/compose.ts` (new) · `server/src/modules/intent/dto.ts` (new) · `server/src/modules/intent/routes.ts` (new) · `server/src/modules/index.ts` (edit) · `server/test/intent.it.test.ts` (new)
   - Change:
     - `DrizzlePrIntentStore`. `get`: `select … from pr_intent innerJoin pull_requests on pr_id = pull_requests.id where pull_requests.workspace_id = ws and pr_intent.pr_id = prId`. `upsert`: in `db.transaction`, verify `pull_requests (id, workspace_id)` exists, else throw `NotFoundError`. Then `insert … onConflictDoUpdate({ target: prIntent.prId, set: { all fields, createdAt: sql\`now()\` } }).returning()`. `toDomain` keeps rows inside the file.
     - `DrizzlePullSnapshotReader`: `getPull` joins `pull_requests` ⋈ `repos` filtered by `pull_requests.workspace_id`. `listChangedFiles` first checks workspace ownership via the same join, then reads `pr_files` (`path`, `patch`) and maps through `outlineFromPatch`.
     - `GitHubIntentSourceFetcher(getGithub: () => Promise<GitHubClient>)`. A thrown `ConfigError` maps to `unavailable` / `GitHub token not configured`. `getIssue` maps to `{ title, text: body ?? '' }`, a 404 to `not found`, a 403 to `no access`, anything else to `fetch failed`. `readFile` calls `getFileContent(repo, path, ref)`, where `null` maps to `not found at head` and the `too large` error to `too large`. Notes are fixed strings and never carry raw error text, so no token or header can leak.
     - `LlmIntentClassifier(getLlm: (p: Provider) => Promise<LLMProvider>)`: `completeStructured({ model, schema: IntentClassification, schemaName: 'IntentClassification', messages, temperature: 0, maxTokens: 800, maxRetries: 1, requireParameters: true, sessionId })`.
     - `compose.ts` `composeIntent(c: Container)` wires everything. `FeatureModelResolver` is an inline object calling `resolveFeatureModel(c, ws, 'review_intent')` from `../settings/feature-models.js`. It returns `{ getIntent, deriveIntent, ensureIntentForReview }`. It also exports `intentLogFromPino(base: PinoLike): IntentLog` (type `PinoLike` from `platform/run-logger.ts`), which maps `tool` → `info` so the classifier call is visible at the default level.
     - `dto.ts`: `toPrIntentDto(intent, stale): PrIntentRecord` (snake_case, `created_at` ISO).
     - `routes.ts` (default-export plugin, `withTypeProvider<ZodTypeProvider>()`, `const uc = composeIntent(app.container)`):
       - `GET /pulls/:id/intent` with `{ params: IdParams, response: { 200: PrIntentRecord.nullable() } }` → `getContext` → `uc.getIntent.execute` → DTO or `null`.
       - `POST /pulls/:id/intent` with `{ params: IdParams, response: { 200: PrIntentRecord }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }` → `uc.deriveIntent.execute(ctx, id, intentLogFromPino(req.log))` → `toPrIntentDto(intent, false)`.
       - No body. No Drizzle and no business `if`s.
     - `modules/index.ts`: import `intent from './intent/routes.js'` and add `intent` to `modules`.
     - `intent.it.test.ts` (testcontainers, `buildApp` with `overrides: { github: new MockGitHubClient({ files, issues }), llm: { openrouter: new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: FIXTURE } }) } }`): GET returns null → POST returns a record (sources incl. an `ok` spec + an `unavailable` spec, `missing_context` contains the broken path, confidence ≤ medium, `model` = `openrouter/google/gemini-2.5-flash-lite`) → GET returns the same record with `stale:false` → update `pull_requests.head_sha` → GET `stale:true` → POST again → `head_sha` updated, `stale:false`, `created_at` advanced. A PR from another workspace returns 404.
   - Skills: `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod`
   - Done when: the routes work end-to-end, `routes.ts` imports no `db/`/Drizzle/infrastructure, and there are no new `arch:check` warnings.
   - Verify: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run test/intent.it.test.ts`

9. **[server] Wire intent into the review run + trace**
   - Files: `server/src/modules/reviews/service.ts` (edit) · `server/src/modules/reviews/run-executor.ts` (edit) · `server/test/reviews.it.test.ts` (edit) · `server/test/reviews-intent.it.test.ts` (new)
   - Change:
     - `service.ts` constructor: `const intent = composeIntent(container)`, then `new ReviewRunExecutor(container, this.repo, this.agents, intent.ensureIntentForReview)`.
     - `ReviewRunExecutor` constructor gets a 4th param, `private ensureIntent: Pick<EnsureIntentForReview, 'execute'>` (type import from `../intent/application-services/ensure-intent.js`).
     - In `executeRuns`, after `Diff ready …`, add a best-effort block: `try { intentResult = await this.ensureIntent.execute({ workspaceId }, pull.id, runLog, diff.raw) } catch (err) { runLog.info(\`intent: unavailable — ${msg}; reviewing without intent\`) }` (A6). Pass `intentResult` into `runOneAgent`.
     - In `runOneAgent`, right before `reviewPullRequest`, log `runLog.tool(\`LLM call · main review — ${agent.provider}/${agent.model}\`)`. Pass `...(intentResult ? { intent: { summary, in_scope, out_of_scope, confidence } } : {})` (map the domain camelCase to the `PromptIntent` snake_case fields).
     - Trace: `stats.out_of_scope_dropped = outcome.scopeDropped.length`. When `intentResult.call` is set, prepend to `tool_calls` `{ tool: 'intent_classifier', args: \`${call.provider}/${call.model}\`, meta: \`review_intent · ${call.tokensIn}/${call.tokensOut} tokens\`, ms: call.durationMs }`. `prompt_assembly` already carries `intent` from the reviewer-core assembly. Classifier tokens are **not** added to `completeAgentRun` tokens.
     - `reviews.it.test.ts` `appWith`: add `github: new MockGitHubClient()` and `llm.openrouter: new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: INTENT_FIXTURE } })`. Then no real OpenRouter/GitHub call can happen with a developer's `~/.devdigest/secrets.json`, and existing assertions keep passing.
     - `reviews-intent.it.test.ts` (AC2 + AC5): a PR with no stored intent and a Review fixture with 2 in-scope + 2 out-of-scope CRITICAL (different confidence) + 1 out-of-scope WARNING, all on grounded lines. After `waitForPrRuns`:
       - the trace `log` contains `LLM call · intent classifier` and `LLM call · main review`, in that order;
       - `tool_calls` has both `intent_classifier` and `review_file`;
       - the openrouter mock got model `google/gemini-2.5-flash-lite` and the openai mock got the agent model;
       - `prompt_assembly.user` contains `## PR intent`;
       - 3 findings are persisted (2 in-scope + the higher-confidence CRITICAL with `out_of_scope: true`) and `stats.out_of_scope_dropped === 2`;
       - `pr_intent` row exists;
       - a second review run on the same PR logs `using stored intent` and has no `intent_classifier` tool call.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: all server suites are green and the run still succeeds when the classifier throws (covered by the existing `reviews.it` flows if needed, by temporarily using a fixture without `IntentClassification`, asserted in `reviews-intent.it.test.ts` as a separate case).
   - Verify: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test`

10. **[client] Mirror shared contracts + feature-model registry**
    - Files: `client/src/vendor/shared/contracts/brief.ts` (edit) · `client/src/vendor/shared/contracts/intent.ts` (new, copy of the server file) · `client/src/vendor/shared/contracts/review-api.ts` (edit) · `client/src/vendor/shared/contracts/findings.ts` (edit) · `client/src/vendor/shared/contracts/trace.ts` (edit: only the two new fields, leave its existing comment drift alone) · `client/src/vendor/shared/contracts/platform.ts` (edit) · `client/src/vendor/shared/index.ts` (edit) · `client/src/lib/feature-models.ts` (edit)
    - Change: apply exactly the step-1 edits to the client copies. In `lib/feature-models.ts`, set `review_intent` to `defaultProvider: "openrouter"`, `defaultModel: "google/gemini-2.5-flash-lite"` and the new description. Do not touch `client/src/vendor/shared/adapters.ts`.
    - Skills: `zod`, `typescript-expert`, `frontend-ui-architecture`
    - Done when: the client typechecks and existing tests pass.
    - Verify: `cd client && pnpm typecheck && pnpm test`

11. **[client] Intent data hooks**
    - Files: `client/src/lib/hooks/intent.ts` (new) · `client/src/lib/hooks/index.ts` (edit)
    - Change: `intentKeys = { detail: (prId: string) => ["pr-intent", prId] as const }`. `usePrIntent(prId)` → `api.get<PrIntentRecord | null>(\`/pulls/${prId}/intent\`)`, `enabled: !!prId`. `useDeriveIntent(prId)` → `api.post<PrIntentRecord>(\`/pulls/${prId}/intent\`)`. `onSuccess` calls `qc.setQueryData(intentKeys.detail(prId), data)`, `onError` calls `notify.error(err.message)`. Add `export * from "./intent";` to the barrel. Types are imported from `@devdigest/shared` (type-only).
    - Skills: `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`
    - Done when: typecheck passes.
    - Verify: `cd client && pnpm typecheck`

12. **[client] Intent card on PR Overview + trace slot**
    - Files: `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx` (edit) · `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (edit: pass `prId` to `OverviewTab`) · `…/OverviewTab/_components/IntentCard/{IntentCard.tsx, index.ts, styles.ts, helpers.ts, helpers.test.ts, IntentCard.test.tsx}` (new) · `…/IntentCard/_components/IntentScope/{IntentScope.tsx, index.ts, styles.ts}` (new) · `…/IntentCard/_components/IntentSources/{IntentSources.tsx, index.ts, styles.ts}` (new) · `client/messages/en/intent.json` (new) · `client/src/test/render-with-providers.tsx` (edit: add the `intent` namespace) · `…/RunTraceDrawer/_components/TraceBody/TraceBody.tsx` (edit) · `…/RunTraceDrawer/constants.ts` (edit: `PROMPT_COLORS.intent`) · `client/messages/en/runs.json` (edit: `trace.prompt.intent`)
    - Change:
      - `OverviewTab` props become `{ prId: string | null; prBody }`. It renders `<IntentCard prId={prId} />` **first**, above the Description section.
      - `IntentCard` uses `usePrIntent` + `useDeriveIntent` and renders these states:
        - loading → `Skeleton`;
        - error → inline `ErrorState` with retry;
        - `null` → empty text + primary `Button` "Derive intent";
        - record → quoted summary, confidence `Badge` (tone via `confidenceTone(c)` in `helpers.ts`), `IntentScope` (IN SCOPE / OUT OF SCOPE columns, empty-list placeholder), `IntentSources` (kind, ref, status chip ok/unavailable/skipped, note), a missing-context warning listing `missing_context` when non-empty, a stale banner "PR updated — re-derive" when `stale`, and a "Re-derive" button.
      - While deriving, the button is disabled and labelled "Deriving…".
      - Pure rules go in `helpers.ts`: `confidenceTone`, `sourceStatusTone`, `hasMissingContext`. Constants in `constants.ts` only if needed. All strings come from `useTranslations("intent")`. Styles go in `styles.ts` with CSS vars. Primitives come from `@devdigest/ui`.
      - `TraceBody`: when `trace.prompt_assembly.intent != null`, render a `PromptBlock` labelled `t("trace.prompt.intent")` before the user block.
    - Skills: `react-best-practices`, `frontend-ui-architecture`, `react-testing-library`
    - Done when: the component tests below pass and the card renders in `pnpm dev` on seeded PR #482 (shows "Derive intent").
    - Verify: `cd client && pnpm typecheck && pnpm test`

13. **[client] Settings → Models: intent picker test**
    - Files: `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsModels/SettingsModels.test.tsx` (new)
    - Change: there is no component change. The picker list already comes from `FEATURE_MODELS`, where `review_intent` is its own row, separate from per-agent review models. The test (fetch/`@/lib/api` mocked) asserts the "PR Review · Intent" row shows `google/gemini-2.5-flash-lite` with the "using default" tag, and that choosing another model sends `PUT /settings` with `feature_models.review_intent = { provider: "openrouter", model }`.
    - Skills: `react-testing-library`, `react-best-practices`
    - Done when: the test passes.
    - Verify: `cd client && pnpm test`

14. **[e2e] Intent card flow (no model call)**
    - Files: `e2e/specs/08-pr-intent.flow.json` (new)
    - Change: open `{BASE}/` → PR list → click "Add rate limiting to public API endpoints" → `wait --url /pulls/482` → `wait --load networkidle` → `wait --text "Derive intent"`. Do not click it, because that would trigger a model call.
    - Skills: —
    - Done when: the hermetic e2e run passes.
    - Verify: `cd e2e && npm run typecheck && npm run e2e:hermetic`

15. **[docs] Sync docs and spec**
    - Files: `server/README.md` (edit: API map `intent` module with `GET|POST /pulls/:id/intent`; review prompt section mentions the intent pre-step) · `docs/agent-prompts/README.md` (edit: user-message order gains `## PR intent (scope rule + untrusted intent)` after `## PR description`; explain `out_of_scope` + the post-filter) · `reviewer-core/README.md` (edit: pipeline diagram gets `applyScopeFilter` after grounding, using the `mermaid-diagram` skill) · `specs/M4-intent-layer.md` (edit: Contract notes `PrIntentRecord` lives in `contracts/intent.ts`, plus the two-phase migration; Open questions marked resolved with A1–A4)
    - Skills: `mermaid-diagram`
    - Done when: the docs match the code (Verify is a manual review).
    - Verify: `git diff --stat` shows only the files listed

## 3. DB schema changes + migration (summary)
- `pr_intent` (pk `pr_id` → `pull_requests.id` cascade, unchanged): `intent` → `summary text not null`; new `confidence text not null default 'low'` (Drizzle enum `high|medium|low`), `missing_context jsonb not null default '[]'`, `sources jsonb not null default '[]'` (array of `IntentSource`), `model text not null default ''` (`provider/model`), `head_sha text null`, `created_at timestamptz not null default now()` (re-set on every upsert, so it means "derived at").
- `findings`: new `out_of_scope boolean not null default false`.
- Two generated migrations (`0013_*` add, `0014_*` drop `intent` + drop `summary` default) via `pnpm db:generate`. No index is needed: every access is by pk `pr_id`.

## 4. API changes
| Method | Path | Body | Response | Notes |
|---|---|---|---|---|
| GET | `/pulls/:id/intent` | — | `PrIntentRecord \| null` | workspace-scoped; 404 for unknown/foreign PR; `stale = head_sha !== pull_requests.head_sha` |
| POST | `/pulls/:id/intent` | — | `PrIntentRecord` (`stale:false`) | derive / re-derive (replaces the row); rate limit 10/min; 502 `external_service_error` on classifier failure; 500 `config_error` if the provider key is missing |
| POST | `/pulls/:id/review` | unchanged | unchanged | now derives the intent first if none is stored (best-effort) |
| GET | `/runs/:id/trace` | — | `RunTrace` (+ `prompt_assembly.intent`, `stats.out_of_scope_dropped`, `tool_calls[intent_classifier]`) | additive fields |
| GET | `/pulls/:id/reviews` | — | `ReviewRecord[]` (+ `findings[].out_of_scope`) | additive |

## Contract changes
- `Intent.intent` → `Intent.summary` (`contracts/brief.ts`). Server copy; client mirror needed: **yes**.
- New `contracts/intent.ts`: `IntentConfidence`, `IntentSourceKind`, `IntentSourceStatus`, `IntentSource`, `IntentClassification`, `PrIntentRecord` (moved from `review-api.ts` and extended). Client mirror needed: **yes** (`IntentClassification` is mirrored too; it is harmless and keeps the files identical).
- `review-api.ts`: `PrIntentRecord` removed. Client mirror needed: **yes**.
- `Finding.out_of_scope` (nullish boolean). Changes the Review LLM JSON schema (strict). Client mirror needed: **yes** (via `FindingRecord`).
- `PromptAssembly.intent`, `RunStats.out_of_scope_dropped` (nullish). Client mirror needed: **yes**.
- `FEATURE_MODELS.review_intent` default + description. Client mirror needed: **yes** (`vendor/shared/contracts/platform.ts` **and** `lib/feature-models.ts`).
- `adapters.ts`: `GitHubClient.getFileContent`, `StructuredRequest.requireParameters`. Client mirror needed: **no**.

## 5. Prompt builder (reviewer-core) + post-filter (summary)
- `## PR intent` section = trusted `INTENT_SCOPE_RULE` + `<untrusted source="pr-intent">` with Summary / Confidence / In scope / Out of scope. It sits after `## PR description`, before `## Skills / rules`, is present in every map-reduce chunk, and is recorded in `assembly.intent`.
- Rule: no comments outside scope, except a CRITICAL (security / data loss / crash) in touched code, reported once and tagged out-of-scope. The field meaning lives in `Finding.out_of_scope.describe()`, not in prompt text.
- `INJECTION_GUARD` is unchanged. Intent can narrow commentary but never lowers a real defect's severity.
- `applyScopeFilter` runs after `groundFindings`. It keeps all in-scope findings plus at most one out-of-scope CRITICAL (highest confidence) and drops the rest. The drop count is emitted as an event and stored in `stats.out_of_scope_dropped`. The score is recomputed from the kept findings.

## 6. UI (summary)
- Intent card first on the PR Overview tab (`OverviewTab` → `_components/IntentCard`), above the description. Review results live in the Findings tab. The card shows summary, IN/OUT SCOPE, confidence badge, sources with status, missing-context warning, stale banner and Derive/Re-derive.
- Settings → Models: the existing `review_intent` row, with the new cheap default and a description that says it is separate from the agents' review models. There is no structural change.
- Run trace drawer: new "PR intent" prompt block.

## 7. Logging / observability
- Classifier (API path → pino via `intentLogFromPino(req.log)`; run path → `RunLogger`, i.e. Live Log + persisted `trace.log` + pino):
  - `intent: sources …` with `[{ kind, ref, status, chars, sha256_12 }]`;
  - `intent: prompt composition …` with `[{ name, chars, tokens }]`, `total_tokens`, `provider`, `model`;
  - `LLM call · intent classifier — provider/model` (tool);
  - `intent classifier done (Nms) — in/out tokens, cost` (result: `duration_ms`, `tokens_in`, `tokens_out`, `cost_usd` (actual from OpenRouter `usage.cost` when returned, else estimate, else null));
  - on failure, `error` with the message truncated to 300 chars.
- Main review: `LLM call · main review — provider/model` + the existing reviewer-core events + `scope filter dropped N …`. `tool_calls` lists `intent_classifier` (when derived in this run) and `review_file` chunks, which gives two distinct LLM calls.
- Never logged: API keys, auth headers (both stay inside `container.secrets` / adapters), PR description/issue/spec **texts** (only size + hash), diff bodies (the classifier never receives them; the review's diff stays in `prompt_assembly.user` as today). GitHub/LLM error notes on sources are fixed strings.

## Tests
Mapping to acceptance criteria:

| AC | Test (package · file) | Asserts |
|---|---|---|
| 1 | server · `test/intent-use-cases.test.ts` | with description + linked doc → model confidence kept; empty description + no docs + model says `high` → stored `low`; summary/scopes stored as returned (clamped) |
| 1 | client · `IntentCard/IntentCard.test.tsx` | record with description renders quoted summary, IN/OUT lists, "High" badge; low-confidence record renders "Low" badge; `null` renders "Derive intent" |
| 1 | manual demo | real `google/gemini-2.5-flash-lite` on one PR with a description and one without (quality can't be asserted in CI) |
| 2 | server · `test/reviews-intent.it.test.ts` | two distinct LLM calls in `trace.log` + `tool_calls`; classifier on `review_intent` model, review on the agent model |
| 2 | server · `test/intent-use-cases.test.ts` | `DeriveIntent` calls the classifier with the resolver's provider/model, not the agent's |
| 3 | server · `test/intent-prompt.test.ts` | `buildIntentPrompt` output contains `src/config.ts` and `@@ -10,3 +10,4 @@`, and contains none of the patch body lines (`stripeKey`, `+`/`-` lines); `outlineFromRawDiff` likewise |
| 4 | server · `test/intent-use-cases.test.ts` | linked `specs/x.md` → source `ok`, its text in the user message, `in_scope` from the fixture stored; broken `specs/missing.md` → `unavailable` + in `missing_context` + only under `## Unavailable sources`, confidence ≤ `medium`; foreign-repo blob URL → `skipped` |
| 4 | server · `test/intent.it.test.ts` | same via HTTP with `MockGitHubClient({ files })` |
| 4 | server · `test/intent-domain.test.ts` | ref/link extraction and path normalisation edges |
| 5 | reviewer-core · `test/prompt.test.ts` | `## PR intent` present with summary/scopes/confidence + rule, wrapped untrusted; absent without intent; `INJECTION_GUARD` tests still pass |
| 5 | reviewer-core · `test/scope-filter.test.ts` | keeps all in-scope + exactly one highest-confidence out-of-scope CRITICAL; drops out-of-scope WARNING/SUGGESTION and extra CRITICALs; no out-of-scope → identity |
| 5 | reviewer-core · `test/run.test.ts` | stubbed model returns out-of-scope findings → `scopeDropped` length, score recomputed, filter applied after grounding (a hallucinated CRITICAL doesn't take the slot) |
| 5 | server · `test/reviews-intent.it.test.ts` | persisted findings + `out_of_scope_dropped` |
| 6 | server · `test/intent.it.test.ts` | head moves → GET `stale:true` → POST replaces row (`head_sha`, `created_at`), `stale:false` |
| 6 | client · `IntentCard/IntentCard.test.tsx` | stale record shows "PR updated — re-derive"; clicking "Re-derive" POSTs `/pulls/:id/intent` and renders the new record |
| 7 | server · `test/intent-use-cases.test.ts` | `RecordingIntentLog` entries include parts (name/chars/tokens), total tokens, provider, model, source statuses, hashes; `JSON.stringify(entries)` contains neither the description text, the spec text, a patch body line nor the fake key string configured in the fake classifier |
| 8 | manual demo (no code) | `python3 .claude/hooks/tests/test_agent_guards.py` passes; read-only agents' Write/Edit attempts are blocked |
| — | client · `IntentCard/helpers.test.ts` | `confidenceTone`, `sourceStatusTone`, `hasMissingContext` |
| — | client · `SettingsModels.test.tsx` | intent row default + PUT payload |
| — | e2e · `specs/08-pr-intent.flow.json` | card renders "Derive intent" on seeded PR #482 |

Run:
- reviewer-core: `cd reviewer-core && npm run typecheck && npm test`
- server: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test`
- client: `cd client && pnpm typecheck && pnpm test`
- e2e: `cd e2e && npm run typecheck && npm run e2e:hermetic`

## Risks
- **drizzle-kit rename prompt** blocks a non-interactive `pnpm db:generate`. Mitigation: two-phase generate (steps 3–4). If a prompt still appears, the implementer stops and the user runs it in a TTY.
- **Real network calls from tests.** `container.llm('openrouter')` / `container.github()` read `~/.devdigest/secrets.json`, so on a dev machine the new pre-step in `reviews.it.test.ts` could hit real OpenRouter/GitHub. Mitigation: step 9 overrides `github` and `llm.openrouter` in `appWith`. Every new intent test injects mocks.
- **Model-controlled `out_of_scope` flag.** An injected PR description/intent could push the model to tag real WARNING-level defects out of scope, and the post-filter would drop them. Mitigation: `INJECTION_GUARD` unchanged; the scope text is wrapped untrusted; one CRITICAL always survives; drops are counted in the trace and Live Log. The residual risk is a spec-level trade-off → security reviewer.
- **Low-confidence intent narrowing reviews.** On an empty-description PR, a `low` intent still filters. See Open questions (default: apply anyway).
- **Strict JSON schema change** (`Finding.out_of_scope`) for every review call. Existing nullish fields prove the pattern works, but an OpenRouter provider without strict support may behave differently. Mitigation: `parseWithRepair` already re-parses. Run one real review in the manual demo.
- **`PrIntentRecord.nullable()` as a Fastify response schema** (zod type provider). If serialization of a root `null` misbehaves, the GET test in step 8 catches it. Fallback: drop the `response` schema for that route only and keep the DTO typed.
- **Default model availability/pricing** (`google/gemini-2.5-flash-lite`, checked live 2026-12-02) may change. It is selectable in Settings and the price comes live from the PriceBook.
- **Classifier cost not in the run cost badge** (tokens on a different model). It is visible in the log/tool_call meta only. Accepted for M4.
- **Hunk header context lines are code** (e.g. a function signature). The spec allows them. They are capped at 120 chars and only sizes are logged.
- **Fan-out.** One classifier call is shared by all agent runs of a batch. Each run's trace shows the same `intent_classifier` tool call. Documented, not a bug.
- **INSIGHTS contradicted:** server 2026-11-28 "no `db.transaction` anywhere" no longer holds (see Constraints). A `contradicted` comment should be added by the main session (the planner may not write INSIGHTS).

## Open questions
- Show an "Out of scope" chip on `FindingCard` for the surviving CRITICAL? — Default: no UI in M4. The flag is persisted (`findings.out_of_scope`) and returned in `ReviewRecord`.
- Apply the scope post-filter when intent confidence is `low`? — Default: yes, apply as the spec states. Revisit after the demo.
- Cross-repo issue refs (`other/repo#12`): fetch via the GitHub API with the user's token? — Default: yes (GitHub API only, max 3 issues total). A 403/404 becomes `unavailable`.

## Handoff to reviewers
- **Architecture:**
  - `server/src/modules/intent/**` ring placement: domain-model pure; `node:crypto` only in `application-services/intent-log-lines.ts`; `wrapUntrusted` imported from `@devdigest/reviewer-core` in `application-services/intent-prompt.ts`.
  - `compose.ts` is the only Container consumer and the only importer of `settings/feature-models.ts`. `routes.ts` has no Drizzle/infrastructure imports.
  - The legacy `reviews` module consumes `EnsureIntentForReview` via constructor injection (`service.ts` → `run-executor.ts`). This is a cross-module type import and must not grow into Drizzle access.
  - Contract deviation: `Intent` reshaped and `PrIntentRecord` moved/extended (spec A1).
  - `PromptIntent` and `applyScopeFilter` in reviewer-core stay pure and exported from `src/index.ts`.
  - Client folder anatomy under `OverviewTab/_components/IntentCard/`, hooks in `lib/hooks/intent.ts`, i18n `messages/en/intent.json`.
  - `pnpm arch:check` warning count before vs after.
- **Security:**
  - Untrusted inputs: PR body, issue bodies, linked file contents (prompt injection into both the classifier and the reviewer via `## PR intent`), and the model-controlled `out_of_scope` flag + post-filter.
  - Path handling: `normalizeRepoPath` (traversal, schemes) and the same-repo check for blob URLs. No arbitrary URL fetch (A3), no SSRF surface. GitHub reads are capped at 256 KB / file and max 3 issues + 3 docs.
  - Secrets: keys only via `container.secrets`; source notes are fixed strings; logs carry sizes + sha256 prefixes, never texts or diff bodies; classifier error messages truncated.
  - `POST /pulls/:id/intent` rate limit (10/min) and workspace scoping (join on `pull_requests.workspace_id`, transaction check in `upsert`).
  - OpenRouter `provider.require_parameters`.
- **Plan-verifier:** check every AC row in Tests against the files above, step 0 approval, both migrations generated (not hand-written), client mirror limited to the listed files, the docs sync in step 15, and that `reviews.it.test.ts` overrides `github` + `llm.openrouter`.
