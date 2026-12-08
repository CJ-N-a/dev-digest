# Insights — server

Non-obvious findings for agents working in this package, written via the `engineering-insights` skill.
Entries are hints to verify, not rules: if the code disagrees, the code wins — add a `contradicted` comment.
Add only: new entries go last in their section; comments go as indented sub-bullets under the entry they refer to.
Format: `` - YYYY-MM-DD · <insight> — <why>. Evidence: `path` (`symbol`) `` — no line numbers.
Hygiene: monthly `/engineering-insights review` (logged under Review log); split into `INSIGHTS-<domain>.md` past ~100 entries.

## Patterns
- 2026-12-02 · Renaming a column (drop old + add new) with `pnpm db:generate` works non-interactively when done in two generates: first add the new columns (only ADD COLUMN), then remove the old one in the schema and generate again (DROP COLUMN) — a single generate would ask drizzle-kit's interactive rename question. Evidence: `server/src/db/migrations/0013_lethal_whirlwind.sql`, `0014_jittery_starfox.sql` (pr_intent.intent → summary)

## Mistakes

## Decisions

## Context
- 2026-11-23 · Per-run cost is computed but not stored: run-executor destructures only tokens from the review outcome and drops `costUsd`; migration 0009 dropped `agent_runs.cost_usd` on purpose (L01 "Run cost badge" lab). Evidence: `server/src/modules/reviews/run-executor.ts` (`completeAgentRun` call), `server/src/db/migrations/0009_complex_runaways.sql`
- 2026-11-23 · The seed creates no `agent_runs` / `run_traces`, so seeded PRs show no tokens, duration or cost — test run-level UI with fixtures or a real review. Evidence: `server/src/db/seed.ts` (`seed`)
- 2026-11-23 · On this Colima machine run integration tests as `DOCKER_HOST=$(docker context inspect --format "{{.Endpoints.docker.Host}}") TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` — without it testcontainers fails with "Could not find a working container runtime strategy" although `docker info` works (verified together; Ryuk flag not tested separately). Evidence: `server/test/helpers/pg.ts`
  - 2026-12-04 · extended: subagent guard hooks block the `$(docker context inspect …)` substitution — use the literal `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock`. Evidence: M4.1 test-writer run
- 2026-11-28 · The routes → service → repository rule from AGENTS.md is not followed everywhere: `settings`, `polling`, `workspace` and `pulls` import `drizzle-orm` / `db/schema` straight in `routes.ts`, and services build concrete repositories themselves (`new RepoRepository(container.db)`) — don't copy these modules as a template for new ones. Evidence: `server/src/modules/pulls/routes.ts`, `server/src/modules/repos/service.ts` (`RepoService` constructor)
- 2026-11-28 · The server has no `db.transaction(` anywhere, so multi-step writes are non-atomic (e.g. `deleteAgentRun` deletes `reviews` then `agent_runs`; `insertReview` and `insertFindings` are separate calls) — wrap any new multi-step write in a transaction instead of copying these helpers. Evidence: `server/src/modules/reviews/repository/run.repo.ts` (`deleteAgentRun`), `server/src/modules/reviews/repository/review.repo.ts` (`insertFindings`)
  - 2026-12-02 · contradicted: `db.transaction(` is now used in `conventions/repository.ts`, `agents/repository.ts`, `reviews/repository.ts`, `reviews/repository/run.repo.ts`, `skills/infrastructure/skill.drizzle-store.ts` — follow those for new multi-step writes; older helpers like `deleteAgentRun` may still be non-atomic. Evidence: `server/src/modules/conventions/repository.ts`
- 2026-11-28 · `repo-intel` ignores tenancy: `repo-intel/repository.ts` has no `workspaceId` filter and `GET /repos/:id/index-state` takes the repo id as is, against the AGENTS.md rule — check that the repo belongs to the workspace before reusing these queries. Evidence: `server/src/modules/repo-intel/service.ts` (`getIndexState`), `server/src/modules/repo-intel/routes.ts`
- 2026-11-28 · Eval exists only as schema: `eval_cases` / `eval_runs` tables (owner_kind skill|agent) are defined but `src/modules/` has no eval module, routes or runner — any UI that "runs evals" (e.g. Skills "Run on evals") needs a new module first, not wiring. Evidence: `server/src/db/schema/eval.ts` (`evalCases`, `evalRuns`), `server/src/modules/index.ts`
- 2026-11-28 · Drizzle 0.45 may wrap Postgres errors in `.cause`, so a unique violation (23505) must be detected on the error AND its cause chain, otherwise a duplicate name surfaces as 500 instead of 409. Evidence: `server/src/modules/skills/infrastructure/skill.drizzle-store.ts` (`isUniqueViolation`)
- 2026-11-28 · The global Fastify `bodyLimit` is 1 MB; upload routes need their own route-level `bodyLimit` (skills import uses 7 MB for a 5 MB zip as base64 JSON, since `@fastify/multipart` is not registered). Evidence: `server/src/modules/skills/routes.ts` (`/skills/import/preview`)
- 2026-11-28 · The `conventions` table has only `accepted boolean default false`, so it can't tell 'rejected' from 'not decided'; a Reject button needs a new column (e.g. `status`) or deleting rows — a reject-state UI needs a migration, not just a route. Evidence: `server/src/db/schema/knowledge.ts` (`conventions`)
- 2026-11-28 · The `conventions` feature model defaults to `openai/gpt-5.4` (not a cheap model) and the mock LLM already expects schemaNames `ConventionFileSelection` / `ConventionExtraction` — pick a cheap model in Settings before real runs, and reuse `ConventionExtraction` as the structured schemaName so `structuredBySchema` fixtures match. Evidence: `server/src/vendor/shared/contracts/platform.ts` (`FEATURE_MODELS`), `server/src/adapters/mocks.ts` (`structuredBySchema`)
- 2026-11-30 · PR files are synced lazily by `GET /pulls/:id`, not by `POST /repos/:id/refresh` — a review started via API right after a refresh runs on an empty diff (log "Diff ready — 0 changed file(s)") and returns 0 findings; open the PR detail first. `GET /runs/:id/trace` also returns 404 until the run finishes. Evidence: `server/src/modules/pulls/routes.ts` (`/pulls/:id` inserts `prFiles`)
- 2026-12-04 · `buildApp` has no pino destination option, so integration tests can't read pino stdout — observe log records with a call-through spy on `RunLogger.prototype.promptAssembled` (or the persisted trace log) instead. Also: `reviews-run-skills.test.ts` builds a hand-rolled Container stub, so any new `container.config.*` read in `ReviewRunExecutor` breaks it until the stub gets that field. Evidence: `server/test/reviews-correlation.it.test.ts`, `server/test/reviews-run-skills.test.ts` (`setup`)
- 2026-12-05 · A dev API started without `dev.sh` can run on a DB that lags behind migrations: `GET /pulls/:id/reviews` then returns 500 "Failed query: select … out_of_scope from findings" and the Agent runs tab and inline findings stay empty, while routes selecting explicit older columns still work; run `cd server && pnpm db:migrate`. Evidence: `server/src/db/schema/reviews.ts` (`findings.outOfScope`)

## Open Questions

## Review log
