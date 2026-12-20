# Plan: M7 — Blast Radius (HW-04)
**Spec:** specs/M7-blast-radius.md (approved by the user on 2026-12-11) · **Packages:** server (incl. `vendor/shared`, `repo-intel` facade fix), reviewer-core (typecheck only), client (incl. `vendor/shared` mirror), mcp, docs · **Status:** approved (pipeline run 2026-12-11)

## Goal
The PR **Overview** tab shows a **Blast radius** card next to Intent. It lists the symbols declared in the changed files, their callers as `file:line` links to GitHub at the PR head, and the HTTP endpoints / cron jobs in those caller files. It has a stat row, a Tree | Graph toggle, an empty state and a degraded badge with a Re-sync button.
The data comes from a new read-only route `GET /pulls/:id/blast`. The route reads the prebuilt repo-intel index through `container.repoIntel.getBlastRadius` exactly once per request. There is no LLM call and no re-parse. A pure mapper `toBlastRadius` groups the facade rows by changed symbol.
The `get_blast_radius` MCP tool stops being a stub. It returns the same map as compact text.
A one-line facade fix makes `MAX_CALLERS_PER_SYMBOL` a per-symbol cap. Today it is a global cap.

## Out of scope
(From the spec.)
- "Prior PRs touching these files", the optional LLM text summary.
- Indexer / BFS changes (`BFS_DEPTH` is not used on this read path). Any other facade change beyond the per-symbol cap. That includes `partial` → `degraded` semantics (see Risks).
- e2e flows (the spec lists none). `docs/features/…` pages.
- Refactoring the legacy `pulls` module or the `useResyncRepoIntel` completion polling (see A6).

## Assumptions (planner decisions inside the approved spec)
- **A1 — Mapper input/cap.** `toBlastRadius(result, maxCallersPerSymbol)` takes the cap as a parameter. `compose.ts` injects `MAX_CALLERS_PER_SYMBOL` imported from `repo-intel/constants.ts` into the use case.
  Why: `domain-model/` may not make runtime imports outside itself (`domain-model-is-pure`). The limit still comes from `constants.ts`, as the spec requires.
- **A2 — Same-name symbols.** `viaSymbol` is a bare name. A caller is dropped when its `file` is **any** declaring file of a changed symbol with that name. A caller whose `viaSymbol` is not a changed-symbol name is dropped too: the spec says "one entry per changed symbol".
- **A3 — Group internals.** Callers inside a group:
  1. stable-sort by `rank` desc (input order on ties);
  2. dedupe by `file:line:name`;
  3. cap.
  Group order: the highest kept caller `rank` desc, ties by symbol name (`localeCompare`).
  `caller_facts` = `factsByFile` entries for the **kept** caller files only (`{}` when the facade sent no `factsByFile`).
- **A4 — Counts.** These are shared by `summary` (server) and the stat row (client helper, same rule):
  - symbols = `changed_symbols.length`;
  - callers = unique `file:line` over all kept callers;
  - endpoints / crons = unique union over all groups.
  `summary` = `` `${symbols} changed symbols · ${callers} callers · ${endpoints} endpoints · ${crons} crons` `` (always plural, as in the spec example).
- **A5 — Degraded path endpoints.** The ripgrep fallback has no `factsByFile`, so per-group endpoints/crons are empty and the counts show 0. The flat `impactedEndpoints` is not in the contract. The degraded badge tells the user the data is incomplete. This follows the spec literally (see Risks).
- **A6 — Resync.** `useResyncRepoIntel.onSuccess` also invalidates `["blast"]` (spec item 5). The resync job runs in the background (`POST /repos/:id/resync` → 202), so the immediate refetch usually still returns degraded data. The banner then shows a `resyncStarted` hint ("…reload in a minute"). No polling loop (kept simple; see Risks).
- **A7 — MCP lazy sync.** The tool calls `GET /pulls/:id` (existing `api.getPull`) before `GET /pulls/:id/blast`, like `run_agent_on_pr`. Reason: `pr_files` are synced lazily by that route (server INSIGHTS 2026-11-30), so a PR never opened in the UI would otherwise give an empty map.
- **A8 — MCP output.** Plain text result (`content: [{type:'text'}]`), **no** `structuredContent` / `outputSchema`. The spec asks for "compact text", and `test/server.test.ts` already expects no `outputSchema` for this tool. The budget is the existing `MAX_OUTPUT_CHARS` (12 000) from `mcp/src/constants.ts`.
- **A9 — Two-column layout without media queries.** Styles are inline `CSSProperties`. The Overview grid uses `gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))"`. The content column is ≤ 1016 px wide (`maxWidth 1080` − padding), so this gives two columns on wide screens (~≥ 1000 px) and one column on narrow ones.
- **A10 — Overview needs `repoId`.** The Re-sync button needs the repo uuid. `page.tsx` already has it as the `repoId` route param, so `OverviewTab` gets a new `repoId` prop. The response does not carry a repo id.
- **A11 — Changed symbols but empty index.** If `changed_symbols` is empty, the card shows a new `noSymbols` text instead of "0 changed symbol(s)…".

## Constraints
- **Cross-package imports only via aliases.** The client imports only types from `@devdigest/shared` (`import type { BlastRadiusResponse, BlastDegradedReason }`). `mcp/` imports nothing from other packages (`mcp/AGENTS.md`). It gets its own minimal `BlastRes` Zod schema in `mcp/src/api/schemas.ts`.
- **Changing `server/src/vendor/shared`** (step 1) → typecheck server **and** reviewer-core in the same step. Then mirror into `client/src/vendor/shared/contracts/brief.ts` (step 6), which is byte-identical today. Afterwards `diff` of the two `brief.ts` files must exit 0. No `index.ts` edits: both barrels already `export * from './contracts/brief.js'`.
- **Shared-contract rule** ("add a new file…; don't reshape existing ones", `server/AGENTS.md`). `BlastRadius` stays unchanged. The two new exports go into `brief.ts` because the approved spec says so explicitly (they extend `BlastRadius`). This is additive, flagged for the architecture reviewer.
- **Onion architecture, new module `server/src/modules/blast/`** (template: `smart-diff/`, `intent/`):
  - `domain-model/blast-radius.ts`: pure. Only `import type { BlastResult, DegradedReason } from '../../repo-intel/types.js'`. This is the facade's declared feature-facing contract (header of `repo-intel/types.ts`). It is type-only and not matched by `domain-model-no-outer-types`. Flagged for review.
  - `domain-services/ports.ts`: `BlastPullReader`, `BlastIndex`, `BlastLog`.
  - `application-services/get-blast-radius.ts`: depends only on ports.
  - `infrastructure/blast-pull.drizzle-reader.ts`: the only Drizzle code.
  - `compose.ts`: the only `Container` consumer. It passes `c.repoIntel` as the `BlastIndex` port (structural match, no adapter class needed).
  - `dto.ts` + `routes.ts`: transport only.
  - Do **not** copy `pulls` / `settings` (server INSIGHTS 2026-11-28).
- **`pnpm arch:check` baseline = 14 warnings** (measured 2026-12-12). It must stay 14 after every server step.
- **Tenancy.** The reader joins `pull_requests` ⨝ `repos` filtered by `pull_requests.workspace_id`. A foreign or unknown PR → `NotFoundError` → 404 `not_found`. The repo id handed to the tenant-agnostic facade therefore always belongs to the workspace (server INSIGHTS 2026-11-28: repo-intel ignores tenancy).
- **Facade change is minimal** (spec item 3). Only the `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` line in `RepoIntelService.tryPersistentBlast` changes. `server/src/modules/repo-intel/README.md` was read; it needs no update.
- **No migration, no new dependency, no new env var.** Lockfiles and `.env.example` stay unchanged. The graph is plain SVG.
- **Client folder anatomy** (`client/AGENTS.md`): `OverviewTab/_components/BlastRadiusCard/` with nested `_components/<Name>/` (`<Name>.tsx`, `index.ts` = `export { X, X as default } from "./X"`, `styles.ts`). Strings in `messages/en/blast.json`. Data only through `src/lib/hooks/blast.ts`. Use `@/…` aliases (client INSIGHTS 2026-11-28).
- **Tests:**
  - server hermetic tests in `server/test/` with fakes or patched repos;
  - the DB-backed route test is `*.it.test.ts`;
  - client tests use `renderWithProviders` + `vi.mock("@/lib/api")` (pattern: `DiffTab.test.tsx`);
  - mcp tests use `createFakeFetch` + `makeDeps`.
- INSIGHTS root 2026-12-02 · the implementer does not infer approval from delegation → step 0. Nothing under `.claude/` changes.
- INSIGHTS root 2026-12-11 / 2026-12-05 · the GitHub MCP token is read-only and `gh` is not authenticated. The demo PR (step 14) is pushed with local git from a `git worktree` and opened from the `pull/new/<branch>` URL.
- INSIGHTS root 2026-12-05 · don't run `./scripts/e2e.sh` while dev web is up (not used by this plan; noted for manual checks).
- INSIGHTS server 2026-11-23 (+ 2026-12-04) · integration tests run with the literal prefix `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`.
- INSIGHTS server 2026-11-30 · the route reads stored `pr_files`. In the UI, `OverviewTab` mounts only after `usePullDetail` resolved (`page.tsx`), so the sync has run. MCP calls `GET /pulls/:id` first (A7).
- INSIGHTS server 2026-12-04 · `buildApp` has no pino destination. The `blast: read index` log line is asserted in the hermetic use-case test through a fake `BlastLog` port, not by reading pino output.
- INSIGHTS server 2026-12-05 · before manual checks run `cd server && pnpm db:migrate`.
- INSIGHTS client 2026-12-05 · the Tree | Graph toggle uses `Button kind="tertiary"` with `active` + `aria-pressed` inside a bordered wrapper (copy `DiffToolbar` `s.segmented`); `ghost` ignores `active`.
- INSIGHTS client 2026-11-28 · `renderWithProviders` must import `blast.json` (step 8), otherwise tests render raw keys.
- INSIGHTS client 2026-11-28 · a runtime import from `@devdigest/shared` can break `next dev`. The client uses type imports only. Check the card once in the real dev server (step 13).
- INSIGHTS client 2026-12-02 · `pnpm typecheck` errors whose path starts with `.next/` are stale generated types, not this change.
- `mcp/INSIGHTS.md` does not exist (referenced by `mcp/AGENTS.md`). Nothing to read. The end-of-task insights step may `init` it.

## Skill map
| Step(s) | Package / layer | Skills implementer must load |
|---|---|---|
| 1 | server `vendor/shared` contract + contracts test | `zod`, `typescript-expert` |
| 2 | server `repo-intel` facade fix + hermetic test | `onion-architecture`, `typescript-expert` |
| 3 | server `modules/blast/domain-model` | `onion-architecture`, `typescript-expert` |
| 4 | server `modules/blast` ports + use case | `onion-architecture`, `typescript-expert` |
| 5 | server `modules/blast` infrastructure, dto, compose, routes, registry, tests, README | `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod`, `mermaid-diagram` |
| 6 | client `vendor/shared` mirror | `zod`, `typescript-expert` |
| 7 | client data hook | `react-best-practices`, `frontend-ui-architecture`, `next-best-practices` |
| 8 | client i18n + test helper | `frontend-ui-architecture`, `react-testing-library` |
| 9, 10 | client `OverviewTab` / `BlastRadiusCard` (+ children, helpers) + tests | `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`, `react-testing-library` |
| 11 | mcp API client, schema, tool, tests | `typescript-expert`, `zod` |
| 12 | docs (`mcp/README.md`, `mcp/AGENTS.md`, `specs/M6-devdigest-mcp.md`) | — |
| 13, 14 | main session: manual check, demo fixture PR | — |

## Steps

0. **[user] Approve this plan**
   - Change: the user reads this plan, including Assumptions A1–A11 and Open questions, and says explicitly that it may be implemented. Spec approval or delegation alone does not count.
   - Done when: an explicit approval message from the user exists in the session.

1. **[server/shared] Contract `BlastDegradedReason` + `BlastRadiusResponse`**
   - Files: `server/src/vendor/shared/contracts/brief.ts` (edit) · `server/test/contracts.test.ts` (edit)
   - Change:
     - `brief.ts`, directly after `export type BlastRadius = …` (still in the "Blast radius" section):
       - `export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']); export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;`
       - `export const BlastFileFacts = z.object({ endpoints: z.array(z.string()), crons: z.array(z.string()) }); export type BlastFileFacts = z.infer<typeof BlastFileFacts>;`
       - `export const BlastRadiusResponse = BlastRadius.extend({ degraded: z.boolean(), reason: BlastDegradedReason.nullable(), repo_full_name: z.string(), head_sha: z.string(), caller_facts: z.record(z.string(), BlastFileFacts) }); export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;`
       - JSDoc on `BlastRadiusResponse`: "M7 — `GET /pulls/:id/blast`: BlastRadius + index state + data for GitHub links and the graph view (`caller_facts` = caller files only)."
       - `BlastRadius` and everything else stay unchanged.
     - `contracts.test.ts`:
       - import `BlastRadiusResponse`, `BlastDegradedReason`;
       - new `it('BlastRadiusResponse extends BlastRadius', …)`:
         - a full fixture parses (one downstream entry, `caller_facts: { 'src/a.ts': { endpoints: ['GET /x'], crons: [] } }`, `reason: null`);
         - `reason: 'no_data'` parses;
         - `reason: 'other'` fails;
         - a fixture without `head_sha` fails;
         - `BlastRadius.parse(fixture)` still succeeds (extra keys are stripped);
         - `BlastDegradedReason.options` equals the five values in order.
   - Skills: `zod`, `typescript-expert`
   - Done when: server + reviewer-core typecheck, and the contracts test passes.
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts` · `cd reviewer-core && npm run typecheck`

2. **[server] Facade: per-`viaSymbol` caller cap**
   - Files: `server/src/modules/repo-intel/service.ts` (edit) · `server/test/repo-intel-blast-cap.test.ts` (new)
   - Change:
     - `service.ts`: add a module-level, non-exported `function capPerSymbol(rows: BlastCallerRow[], max: number): BlastCallerRow[]`. It walks the rows in order with a `Map<viaSymbol, count>` and keeps a row while its symbol's count is `< max`. JSDoc: "MAX_CALLERS_PER_SYMBOL is per changed symbol (constants.ts), not global."
     - In `tryPersistentBlast` replace `callers: callers.slice(0, MAX_CALLERS_PER_SYMBOL)` with `callers: capPerSymbol(callers, MAX_CALLERS_PER_SYMBOL)`. Nothing else changes: `impactedEndpoints` / `factsByFile` keep using all caller files, and the ripgrep path is untouched.
     - `repo-intel-blast-cap.test.ts` (hermetic; same patching technique as `repo-intel-facade-degraded.test.ts`):
       - `container = { config: { repoIntelEnabled: true }, db: {} , codeIndex: {…} } as never`; `svc.repo` patched with:
         - `tryGetIndexState → { status: 'full', … }`;
         - `getSymbolRows(repoId, paths)` → the two decl rows `{ path: 'src/lib.ts', name: 'alpha' | 'beta', kind: 'function', line: 1, endLine: 2, exported: true, signature: null }` when `paths` includes `src/lib.ts`, else `[]`;
         - `getResolvedCallers` → 25 refs to `alpha` from **distinct** files `src/a${i}.ts` (ranks 1.0 … 0.5), plus 3 refs to `beta` from `src/b${i}.ts` with ranks 0.1 / 0.09 / 0.08 (lower than every `alpha` caller). Distinct files matter: the enclosing name falls back to the basename and is part of the dedupe key;
         - `getFileFacts → []`.
       - Expect: `getBlastRadius('r1', ['src/lib.ts'])` gives `degraded: false`, 20 callers with `viaSymbol 'alpha'`, 3 with `'beta'` (the old global slice kept 0 `beta`), still sorted by rank desc.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the new test and `repo-intel-facade-degraded.test.ts` pass, and `arch:check` = 14.
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/repo-intel-blast-cap.test.ts test/repo-intel-facade-degraded.test.ts && pnpm arch:check`

3. **[server] `modules/blast` domain model: `toBlastRadius` (pure)**
   - Files: `server/src/modules/blast/domain-model/blast-radius.ts` (new) · `server/test/blast-domain.test.ts` (new)
   - Change (`blast-radius.ts`, only `import type { BlastResult, DegradedReason } from '../../repo-intel/types.js'`):
     - Types:
       - `BlastSymbolView { name; file; kind }`
       - `BlastCallerView { name; file; line }`
       - `BlastFacts { endpoints: string[]; crons: string[] }`
       - `BlastImpactView { symbol: string; callers: BlastCallerView[]; endpointsAffected: string[]; cronsAffected: string[] }`
       - `BlastCounts { symbols; callers; endpoints; crons }`
       - `BlastRadiusView { changedSymbols: BlastSymbolView[]; downstream: BlastImpactView[]; counts: BlastCounts; summary: string; degraded: boolean; reason: DegradedReason | null; callerFacts: Record<string, BlastFacts> }`
     - `export function blastSummary(c: BlastCounts): string` → `` `${c.symbols} changed symbols · ${c.callers} callers · ${c.endpoints} endpoints · ${c.crons} crons` `` (A4).
     - `export function toBlastRadius(result: BlastResult, maxCallersPerSymbol: number): BlastRadiusView`:
       1. `changedSymbols` = `result.changedSymbols` mapped to `{ name, file, kind }`, order kept.
       2. `declFiles: Map<name, Set<file>>` from `changedSymbols`.
       3. For each caller row in input order:
          - skip it if `declFiles` has no entry for `viaSymbol`, or if that entry's set has `row.file` (A2);
          - otherwise push it into `groups: Map<viaSymbol, BlastCallerRow[]>`.
       4. Per group:
          - stable sort by `rank` desc;
          - dedupe by `` `${file}:${line}:${symbol}` ``;
          - `slice(0, maxCallersPerSymbol)`;
          - `topRank` = the first kept row's `rank`;
          - `callers` = rows → `{ name: symbol, file, line }`;
          - `endpointsAffected` / `cronsAffected` = `[...new Set(keptFiles.flatMap(f => result.factsByFile?.[f]?.endpoints ?? []))].sort()` (crons the same).
       5. `downstream` = groups sorted by `topRank` desc, then `symbol.localeCompare`. Groups with 0 kept callers don't exist by construction.
       6. `callerFacts` = for each unique kept caller file with `result.factsByFile?.[file]`, a copy `{ endpoints: [...], crons: [...] }`; `{}` if none (A3).
       7. `counts` per A4. `summary = blastSummary(counts)`. `degraded = result.degraded === true`. `reason = result.reason ?? null`.
     - File header: "pure; no I/O, no LLM; the cap is injected (limit lives in repo-intel/constants.ts)".
   - `blast-domain.test.ts` (fixtures are plain `BlastResult` literals):
     - **grouping:** callers of `alpha` and `beta` produce two entries with `symbol` names; a changed symbol with no callers has no entry.
     - **own-file exclusion:** a caller in `src/lib.ts` (the declaring file of `alpha`) is dropped. With `alpha` declared in two files, a caller in either file is dropped.
     - **unknown via:** a caller with `viaSymbol: 'ghost'` is dropped.
     - **dedupe:** two rows with the same `file:line:symbol` give one caller.
     - **cap:** 5 callers with `maxCallersPerSymbol = 3` → the 3 highest-rank ones.
     - **facts attribution:** `factsByFile` for caller files of `alpha` only. `alpha` gets sorted unique endpoints and crons; `beta` gets `[]`. `callerFacts` contains only kept caller files: a file present in `factsByFile` but whose only caller was capped away is absent.
     - **rank order:** the group with the higher top caller rank comes first; equal ranks → alphabetical.
     - **summary/counts:** the expected string for a fixture (`2 changed symbols · 3 callers · 2 endpoints · 1 crons`); a caller `file:line` shared by two groups counts once.
     - **degraded pass-through:** `{ degraded: true, reason: 'no_data', factsByFile: undefined }` → `degraded: true`, `reason: 'no_data'`, every group's endpoints `[]`, `callerFacts` `{}`. Without `degraded` → `false` / `null`.
     - **empty:** no callers → `downstream: []`, summary with `0 callers`.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the test passes and `arch:check` = 14 (no `domain-model-*` hit for `blast`).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/blast-domain.test.ts && pnpm arch:check`

4. **[server] `modules/blast` ports + use case `GetBlastRadius`**
   - Files: `server/src/modules/blast/domain-services/ports.ts` (new) · `server/src/modules/blast/application-services/context.ts` (new) · `server/src/modules/blast/application-services/get-blast-radius.ts` (new) · `server/test/blast-use-case.test.ts` (new)
   - Change:
     - `ports.ts`:
       - `export interface BlastPull { id: string; repoId: string; repoFullName: string; headSha: string; changedFiles: string[] }`.
       - `export interface BlastPullReader { getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined> }`. JSDoc: "stored pr_files paths; `undefined` when the PR is not in the workspace".
       - `export interface BlastIndex { getBlastRadius(repoId: string, changedFiles: string[]): Promise<BlastResult> }`. Type import from `../../repo-intel/types.js`. JSDoc: "satisfied by the repo-intel facade; reads the prebuilt index, never throws".
       - `export interface BlastLog { info(msg: string, data: Record<string, unknown>): void }`.
     - `context.ts`: `export interface BlastContext { workspaceId: string }`.
     - `get-blast-radius.ts`:
       - `export interface BlastRadiusReport { view: BlastRadiusView; repoFullName: string; headSha: string }`.
       - `export class GetBlastRadius { constructor(private readonly pulls: BlastPullReader, private readonly index: BlastIndex, private readonly maxCallersPerSymbol: number) {} async execute(ctx: BlastContext, prId: string, log: BlastLog): Promise<BlastRadiusReport> }`:
         1. `pull = await pulls.getPull(ctx.workspaceId, prId)`; if missing → `throw new NotFoundError('Pull request not found')` (`../../../platform/errors.js`).
         2. `result = await index.getBlastRadius(pull.repoId, pull.changedFiles)`, called **once**.
         3. `view = toBlastRadius(result, this.maxCallersPerSymbol)`.
         4. `log.info('blast: read index', { prId, repoId: pull.repoId, changedFiles: pull.changedFiles.length, degraded: view.degraded, reason: view.reason, symbols: view.counts.symbols, callers: view.counts.callers, endpoints: view.counts.endpoints, crons: view.counts.crons })`.
         5. Return `{ view, repoFullName: pull.repoFullName, headSha: pull.headSha }`.
       - No other port, no LLM.
     - `blast-use-case.test.ts`: in-memory `FakePullReader`, `FakeIndex` (records calls, returns a fixed `BlastResult`), `FakeLog` (records `info` calls).
       - Unknown PR → rejects with `NotFoundError`; the index is never called; nothing is logged.
       - Known PR with files `['src/lib.ts', 'README.md']`:
         - the index is called exactly once with `(repoId, ['src/lib.ts','README.md'])`;
         - the report carries `repoFullName` / `headSha`;
         - `view.downstream` is grouped;
         - exactly one log call with msg `'blast: read index'` and data containing `repoId`, `changedFiles: 2`, `degraded`, `reason`, `callers`.
       - The cap passed to the constructor (2) is applied.
   - Skills: `onion-architecture`, `typescript-expert`
   - Done when: the test passes without Docker and `arch:check` = 14 (no `application-services-no-infra` / `domain-services-inward-only` hit).
   - Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/blast-use-case.test.ts && pnpm arch:check`

5. **[server] Drizzle reader, DTO, composition, route `GET /pulls/:id/blast`, registration, tests, API map**
   - Files: `server/src/modules/blast/infrastructure/blast-pull.drizzle-reader.ts` (new) · `server/src/modules/blast/dto.ts` (new) · `server/src/modules/blast/compose.ts` (new) · `server/src/modules/blast/routes.ts` (new) · `server/src/modules/index.ts` (edit) · `server/test/routes-smoke.test.ts` (edit) · `server/test/blast.it.test.ts` (new) · `server/README.md` (edit)
   - Change:
     - `DrizzleBlastPullReader implements BlastPullReader` (`constructor(private readonly db: Db)`; pattern: `intent/infrastructure/pull-snapshot.drizzle-reader.ts`):
       - `select({ id: t.pullRequests.id, repoId: t.pullRequests.repoId, headSha: t.pullRequests.headSha, fullName: t.repos.fullName }).from(t.pullRequests).innerJoin(t.repos, eq(t.pullRequests.repoId, t.repos.id)).where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)))`. None → `undefined`.
       - Then `select({ path: t.prFiles.path }).from(t.prFiles).where(eq(t.prFiles.prId, prId))`.
       - Map to `BlastPull`. Rows never leave the file.
     - `dto.ts`: `export function toBlastRadiusDto(r: BlastRadiusReport): BlastRadiusResponse` (type import from `@devdigest/shared`):
       - `changed_symbols` = `view.changedSymbols`;
       - `downstream` = `view.downstream.map(d => ({ symbol: d.symbol, callers: d.callers, endpoints_affected: d.endpointsAffected, crons_affected: d.cronsAffected }))`;
       - `summary`, `degraded`, `reason`;
       - `repo_full_name: r.repoFullName`, `head_sha: r.headSha`, `caller_facts: view.callerFacts`.
       - `reason` assignment type-checks `DegradedReason` ⊆ `BlastDegradedReason` at compile time.
     - `compose.ts`:
       - `import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js'`;
       - `export function composeBlast(c: Container) { return { getBlastRadius: new GetBlastRadius(new DrizzleBlastPullReader(c.db), c.repoIntel, MAX_CALLERS_PER_SYMBOL) }; }`;
       - `export function blastLogFromPino(base: PinoLike): BlastLog { return { info: (msg, data) => base.info(data, msg) }; }` (`PinoLike` type from `../../platform/run-logger.js`, as in `intent/compose.ts`);
       - JSDoc: "Composition root of the blast module: the only file that sees Container."
     - `routes.ts` (default export `async function blastRoutes(app: FastifyInstance)`):
       - `const r = app.withTypeProvider<ZodTypeProvider>(); const uc = composeBlast(app.container);`
       - `r.get('/pulls/:id/blast', { schema: { params: IdParams, response: { 200: BlastRadiusResponse } } }, async (req) => toBlastRadiusDto(await uc.getBlastRadius.execute(await getContext(app.container, req), req.params.id, blastLogFromPino(req.log))))`.
       - Header comment: "M7 — blast module. GET /pulls/:id/blast → BlastRadiusResponse. Pure read of the repo-intel index (no LLM, no re-parse). Reads stored pr_files — `GET /pulls/:id` syncs them."
       - No Drizzle/db import, no business `if`, no own rate limit (the global one applies).
     - `modules/index.ts`: `import blast from './blast/routes.js';` and add `blast` after `smartDiff`.
     - `routes-smoke.test.ts`: `it('GET /pulls/:id/blast rejects a non-uuid id with 422', …)` → `statusCode 422`, `error.code === 'validation_error'`.
     - `blast.it.test.ts` (testcontainers; `dockerAvailable()` gate; setup copied from `smart-diff.it.test.ts`):
       - `repoIntel` fake = `{ getBlastRadius: vi.fn(async () => RESULT) } as unknown as RepoIntel` (type from `../src/modules/repo-intel/types.js`), passed as `overrides.repoIntel`. It also passes `llm` mocks A/B/C.
       - Seed: a repo `acme/api` and a PR `headSha 'abc123'` in `ws`, plus `pr_files` `src/lib.ts`, `README.md`. `otherApp` is bound to a second workspace.
       - `RESULT` covers alpha (2 callers, one in `src/lib.ts` that must be dropped, `factsByFile` with `GET /items` and cron `reset-buckets`), beta (no callers), `degraded: false`.
       - Case **200:**
         - `BlastRadiusResponse.parse(body)` succeeds;
         - `repo_full_name === 'acme/api'`, `head_sha === 'abc123'`;
         - `downstream` has one entry `alpha`, without the own-file caller;
         - `endpoints_affected` is `['GET /items']`;
         - `caller_facts` keys = the kept caller files;
         - `summary` matches A4;
         - the fake was called once with `(repoId, expect.arrayContaining(['src/lib.ts','README.md']))`;
         - all LLM mocks have 0 calls.
       - Case **degraded:** `mockResolvedValueOnce({ changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data' })` → `degraded: true`, `reason: 'no_data'`, `downstream: []`, `caller_facts: {}`.
       - Case **404:** `otherApp` GET of the same PR → 404 with `error.code === 'not_found'`; an unknown uuid → 404.
     - `server/README.md` API map: in subgraph `Intel` add `blast["blast (M7)<br/>/pulls/:id/blast"]`.
   - Skills: `fastify-best-practices`, `drizzle-orm-patterns`, `onion-architecture`, `zod`, `mermaid-diagram`
   - Done when: unit + the new integration test pass, `routes.ts` has no `db/` / Drizzle / infrastructure import, and `arch:check` = 14.
   - Verify (from `server/`):
     - `pnpm typecheck && pnpm arch:check`
     - `pnpm exec vitest run --exclude '**/*.it.test.ts'`
     - `DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/blast.it.test.ts`
     - `cd reviewer-core && npm run typecheck`

6. **[client] Mirror the contract**
   - Files: `client/src/vendor/shared/contracts/brief.ts` (edit)
   - Change: apply exactly the step-1 `brief.ts` edit. No other client vendor file changes.
   - Skills: `zod`, `typescript-expert`
   - Done when: both `brief.ts` copies are byte-identical and the client typechecks.
   - Verify: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (repo root, exit 0) · `cd client && pnpm typecheck`

7. **[client] `useBlastRadius` data hook + resync invalidation**
   - Files: `client/src/lib/hooks/blast.ts` (new) · `client/src/lib/hooks/index.ts` (edit) · `client/src/lib/hooks/repo-intel.ts` (edit)
   - Change:
     - `blast.ts`:
       - header comment "M7 Blast radius — GET /pulls/:id/blast (pure index read, no model call)", then `"use client"`;
       - `export const blastKeys = { all: ["blast"] as const, detail: (prId: string) => ["blast", prId] as const };`;
       - `export function useBlastRadius(prId: string | null | undefined) { return useQuery({ queryKey: blastKeys.detail(prId ?? ""), queryFn: () => api.get<BlastRadiusResponse>(\`/pulls/${prId}/blast\`), enabled: !!prId }); }`;
       - type-only import of `BlastRadiusResponse`.
     - Barrel: `export * from "./blast";` after `./smart-diff`.
     - `repo-intel.ts` `useResyncRepoIntel.onSuccess`: keep the existing invalidation and add `qc.invalidateQueries({ queryKey: blastKeys.all });` (import `blastKeys` from `./blast`). Extend the doc comment ("also refreshes every blast radius — the index changed").
   - Skills: `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`
   - Done when: typecheck passes. Behaviour is tested in step 9 (degraded → resync → refetch).
   - Verify: `cd client && pnpm typecheck`

8. **[client] i18n strings + test-provider namespace**
   - Files: `client/messages/en/blast.json` (edit) · `client/src/test/render-with-providers.tsx` (edit)
   - Change:
     - `blast.json`: keep every existing key (`stat.*`, `view.*`, `callerCount`, `noDownstream`, `graph.empty`, `graph.ariaLabel`) and add:
       - `"title": "Blast radius"`, `"loadError": "Couldn't load the blast radius"`
       - `"noSymbols": "No indexed symbols in the changed files."`
       - `"noCallers": "No downstream callers: {names}"`
       - `"callersLabel": "Callers of {symbol}"`, `"endpointsLabel": "Endpoints affected"`, `"cronsLabel": "Cron / jobs affected"`
       - `"view": { …existing, "toggle": "Blast radius view" }`
       - `"degraded": { "badge": "Index incomplete — {reason}", "resync": "Re-sync index", "resyncStarted": "Re-sync started — the index rebuilds in the background; reload this block in a minute.", "reason": { "flag_off": "repo intel is turned off", "index_failed": "the last index run failed", "index_partial": "the index is partial", "repo_too_large": "the repo is too large to index fully", "no_data": "no index yet, callers come from a text search", "unknown": "reason unknown" } }`
       - `"graph": { …existing, "legend": { "changed": "changed symbol", "callers": "callers", "endpoints": "endpoints affected" } }`
     - `render-with-providers.tsx`: `import blast from "../../messages/en/blast.json";`, add `blast` to `messages={{ … }}`, and update the header comment.
   - Skills: `frontend-ui-architecture`, `react-testing-library`
   - Done when: the JSON is valid and existing tests still pass.
   - Verify: `cd client && pnpm typecheck && pnpm test`

9. **[client] `BlastRadiusCard` (tree view, stats, degraded, empty) + Overview layout**
   - Files (all under `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/`):
     - `OverviewTab.tsx` (edit) · `styles.ts` (edit)
     - `_components/BlastRadiusCard/{BlastRadiusCard.tsx, index.ts, styles.ts, constants.ts, helpers.ts, helpers.test.ts, BlastRadiusCard.test.tsx}` (new)
     - `_components/BlastRadiusCard/_components/BlastStats/{BlastStats.tsx, index.ts, styles.ts}` (new)
     - `_components/BlastRadiusCard/_components/BlastDegradedBanner/{BlastDegradedBanner.tsx, index.ts, styles.ts}` (new)
     - `_components/BlastRadiusCard/_components/BlastSymbolRow/{BlastSymbolRow.tsx, index.ts, styles.ts}` (new)
     - plus `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (edit)
   - Change:
     - `constants.ts`: `export const BLAST_VIEWS = ["tree", "graph"] as const; export type BlastView = (typeof BLAST_VIEWS)[number];`. `BlastGraph` constants are added in step 10.
     - `helpers.ts` (pure, `import type { BlastRadiusResponse, BlastDegradedReason } from "@devdigest/shared"`):
       - `blastStats(b): { symbols; callers; endpoints; crons }`: same rule as server A4 (unique `file:line`, unique endpoints/crons over `downstream`).
       - `quietSymbols(b): string[]`: unique names from `changed_symbols`, in order, that are not a `downstream[].symbol`.
       - `symbolKind(b, symbol): string | undefined`: the first `changed_symbols` entry with that name.
       - `reasonKey(reason: BlastDegradedReason | null): string` → `reason ?? "unknown"`.
       - `isEmptyBlast(b): boolean` → `b.downstream.length === 0`.
     - `BlastRadiusCard({ prId, repoId }: { prId: string | null; repoId: string })`:
       - `t = useTranslations("blast")`, `{ data, isLoading, isError, refetch } = useBlastRadius(prId)`, `const [view, setView] = React.useState<BlastView>("tree")`.
       - Renders `<section>` with `SectionLabel icon="Workflow" right={<toggle/>}` = `t("title")`. The toggle is a `role="group"` `aria-label={t("view.toggle")}` wrapper (bordered, as `DiffToolbar` `s.segmented`) with two `Button kind="tertiary" size="sm" active aria-pressed` labelled `t("view.tree")` / `t("view.graph")`. Hidden while loading or on error.
       - Card body (`s.card` like `IntentCard`):
         - loading → two `Skeleton`s;
         - error → `ErrorState title={t("loadError")} onRetry={() => refetch()}`;
         - data →
           1. `<BlastStats stats={blastStats(data)} />`;
           2. if `data.degraded` → `<BlastDegradedBanner repoId={repoId} reason={data.reason} />`;
           3. view `tree`:
              - `changed_symbols.length === 0` → muted `t("noSymbols")`;
              - else if `isEmptyBlast` → muted `t("noDownstream", { count: changed_symbols.length })`;
              - else `downstream.map(d => <BlastSymbolRow key={d.symbol} impact={d} kind={symbolKind(data, d.symbol)} repoFullName={data.repo_full_name} headSha={data.head_sha} />)`, then, if `quietSymbols(data).length > 0`, one muted line `t("noCallers", { names: quiet.join(", ") })`;
           4. view `graph` → `<BlastGraph blast={data} />` (step 10; in this step render nothing for `graph`, so the step stays green).
     - `BlastStats({ stats })`: one row of four items, each with icon + `tnum` number + label: `Code` + `stat.symbols`, `CornerDownRight` + `stat.callers`, `Globe` + `stat.endpoints`, `Clock` + `stat.crons`. `aria-label` per item is not required; text is visible.
     - `BlastDegradedBanner({ repoId, reason })`:
       - `resync = useResyncRepoIntel(repoId)`;
       - `role="status"` warn box (`var(--warn)` / `var(--warn-bg)`) with `Badge icon="AlertTriangle"` text `t("degraded.badge", { reason: t(\`degraded.reason.${reasonKey(reason)}\`) })`;
       - `Button kind="secondary" size="sm" icon="RefreshCw" loading={resync.isPending} disabled={resync.isPending} onClick={() => resync.mutate()}` → `t("degraded.resync")`;
       - when `resync.isSuccess` → muted `t("degraded.resyncStarted")`.
     - `BlastSymbolRow({ impact, kind, repoFullName, headSha })`, own `const [open, setOpen] = React.useState(true)`:
       - header `<button aria-expanded={open}>` with `ChevronDown`/`ChevronRight`, `Code` icon, mono symbol name, muted `kind`, right-aligned `t("callerCount", { count: impact.callers.length })`;
       - when open:
         - `<ul aria-label={t("callersLabel", { symbol })}>`; each `<li>` has a `CornerDownRight` icon, `<MonoLink href={githubBlobUrl(repoFullName, headSha, c.file, c.line)}>{c.file}:{c.line}</MonoLink>` (MonoLink already sets `target="_blank"` + `rel="noopener noreferrer"`), then muted `c.name`;
         - then `endpoints_affected` chips in a `<div aria-label={t("endpointsLabel")}>`: `Badge mono icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)"`;
         - then, separately, `crons_affected` chips in `<div aria-label={t("cronsLabel")}>`: `Badge mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)"`.
         - Chip containers render only when non-empty.
     - `OverviewTab.tsx`: props become `{ prId; repoId: string; prBody }`. Render `<div style={s.grid}><IntentCard prId={prId} /><BlastRadiusCard prId={prId} repoId={repoId} /></div>`, then the Description section unchanged.
     - `OverviewTab/styles.ts`: add `grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))", gap: 24, alignItems: "start" }` (A9).
     - `page.tsx`: `<OverviewTab prId={prId} repoId={repoId} prBody={pr.body} />`.
     - No hardcoded UI strings and no numeric limits in components. Caller limits come from the server.
   - Tests:
     - `helpers.test.ts`:
       - `blastStats` (a shared `file:line` counts once; endpoints unique across groups);
       - `quietSymbols` (excludes symbols with callers, dedupes names);
       - `symbolKind`;
       - `reasonKey(null) === "unknown"`.
     - `BlastRadiusCard.test.tsx` (`vi.mock("@/lib/api")` as in `DiffTab.test.tsx`; `api.get` resolves by URL `/pulls/p1/blast`):
       1. **data:**
          - stat row shows `2`, `3`, `2`, `1` with the `blast.json` labels;
          - row `alpha` is expanded (`aria-expanded="true"`) with `function` kind and "2 callers";
          - link `src/api/public/index.ts:23` has `href === "https://github.com/acme/api/blob/abc123/src/api/public/index.ts#L23"`, `target="_blank"`, and `rel` contains `noopener`;
          - endpoint chip `GET /api/public/items` and cron chip `reset-buckets` are in separate labelled groups;
          - muted line "No downstream callers: formatLine".
       2. **collapse:** clicking the `alpha` header hides its callers.
       3. **empty:** `downstream: []`, not degraded → `noDownstream` text with the count; no degraded banner.
       4. **degraded + resync:** `degraded: true, reason: "no_data"` → text "Index incomplete — no index yet, callers come from a text search"; click "Re-sync index" → `api.post` called with `/repos/r1/resync`; then `resyncStarted` is shown and `api.get` for `/pulls/p1/blast` is called again (invalidation).
       5. **error:** `api.get` rejects → `loadError` text.
       6. **loading:** a never-resolving promise → no toggle, no stat row.
   - Skills: `react-best-practices`, `frontend-ui-architecture`, `next-best-practices`, `react-testing-library`
   - Done when: typecheck and all client tests pass.
   - Verify: `cd client && pnpm typecheck && pnpm test`

10. **[client] Graph view (P3)**
    - Files: `BlastRadiusCard/_components/BlastGraph/{BlastGraph.tsx, index.ts, styles.ts, constants.ts, helpers.ts, helpers.test.ts}` (new) · `BlastRadiusCard/BlastRadiusCard.tsx` (edit) · `BlastRadiusCard/BlastRadiusCard.test.tsx` (edit)
    - Change:
      - `BlastGraph/constants.ts`: `GRAPH_WIDTH = 720`, `GRAPH_COLUMN_X = [0, 260, 520] as const`, `GRAPH_NODE_WIDTH = 200`, `GRAPH_NODE_HEIGHT = 28`, `GRAPH_ROW_GAP = 12`, `GRAPH_LABEL_MAX_CHARS = 26`.
      - `BlastGraph/helpers.ts` (pure):
        - `truncateLabel(text, max)` → text, or the first `max-1` chars + `…`.
        - `buildBlastGraph(b: BlastRadiusResponse): { nodes: GraphNode[]; edges: GraphEdge[]; height: number }`:
          - `GraphNode = { id; column: 0|1|2; label; title; x; y }`, `GraphEdge = { id; from; to; d }`.
          - Column 0: one node per `downstream[].symbol` (`id: "s:"+symbol`).
          - Column 1: one node per unique caller `file#name` in first-seen order (`label` = name, `title` = `file:line`).
          - Column 2: sorted unique endpoints from `caller_facts[caller.file]?.endpoints` (`id: "e:"+endpoint`).
          - Edges: symbol → caller for each caller; caller → endpoint for each endpoint of that caller's file. Deduped by id.
          - `y = index * (GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP)`. `height` = the tallest column. `d` = cubic `M x1 y1 C mx y1, mx y2, x2 y2` from the right edge of the source node to the left edge of the target (vertical centres).
      - `BlastGraph({ blast })`:
        - empty `downstream` → muted `t("graph.empty")`;
        - else `<svg role="img" aria-label={t("graph.ariaLabel")} viewBox={\`0 0 ${GRAPH_WIDTH} ${height}\`} width="100%">` with edges (`path`, `fill="none"`, `stroke="var(--border-strong)"`) and nodes (`rect` + `text` with `truncateLabel(label, GRAPH_LABEL_MAX_CHARS)` and an SVG `<title>` = full label/title);
        - changed-symbol and endpoint rects stroke `var(--accent)`, caller rects stroke `var(--border)`;
        - a legend row below: `graph.legend.changed · graph.legend.callers · graph.legend.endpoints`.
        - Plain SVG, no dependency.
      - `BlastRadiusCard.tsx`: view `graph` renders `<BlastGraph blast={data} />` (stats and degraded banner stay above it).
    - Tests:
      - `BlastGraph/helpers.test.ts`: node counts per column; a caller shared by two symbols is one node with two incoming edges; endpoint edges only from files with facts; truncation adds `…`; `height` for 3 callers = `3*28 + 2*12`... use the formula from the helper, asserted with the constants.
      - `BlastRadiusCard.test.tsx`: click `graph` → `aria-pressed="true"` and `getByRole("img", { name: "Blast radius graph" })` exists, plus the legend text. Empty downstream + graph → `graph.empty` text.
    - Skills: `react-best-practices`, `frontend-ui-architecture`, `react-testing-library`
    - Done when: typecheck and all client tests pass.
    - Verify: `cd client && pnpm typecheck && pnpm test`

11. **[mcp] `get_blast_radius` implementation**
    - Files: `mcp/src/api/schemas.ts` (edit) · `mcp/src/api/client.ts` (edit) · `mcp/src/tools/format.ts` (edit) · `mcp/src/tools/get-blast-radius.ts` (edit) · `mcp/test/helpers/fixtures.ts` (edit) · `mcp/test/get-blast-radius.test.ts` (rewrite) · `mcp/test/format.test.ts` (edit) · `mcp/test/api-client.test.ts` (edit) · `mcp/test/server.test.ts` (edit)
    - Change:
      - `schemas.ts`: `export const BlastRes = z.object({ changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })), downstream: z.array(z.object({ symbol: z.string(), callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int() })), endpoints_affected: z.array(z.string()), crons_affected: z.array(z.string()) })), summary: z.string(), degraded: z.boolean(), reason: z.string().nullable() }); export type BlastRes = z.infer<typeof BlastRes>;`. Only the fields the tool reads (comment as for the other schemas).
      - `client.ts`: `getBlast(prId: string) { return this.request('GET', \`/pulls/${encodeURIComponent(prId)}/blast\`, BlastRes); }`.
      - `format.ts`: `export function formatBlast(b: BlastRes, repoFullName: string, prNumber: number): string`. Lines:
        1. `` `${repoFullName}#${prNumber} blast radius: ${b.summary}` ``
        2. if `b.degraded`: `` `DEGRADED (${b.reason ?? 'unknown'}): index incomplete, callers are best-effort — re-sync the index from the PR Overview tab in DevDigest.` ``
        3. per downstream item: `` `${symbol} (${callers.length} callers)` ``, then each caller `` `  ${file}:${line} ${name}` ``, then `` `  endpoints: …` `` / `` `  crons: …` `` only if non-empty.
        4. quiet symbols (unique `changed_symbols` names without a downstream entry) → `` `No downstream callers: a, b` ``.
        5. `downstream` empty and `changed_symbols` empty → `No indexed symbols in the changed files.`
        - Budget: append whole symbol blocks while total length + block ≤ `MAX_OUTPUT_CHARS`. If blocks were skipped, append `` `… ${n} more symbols truncated — open the PR Overview tab in DevDigest.` ``. The first block is always included, cut with `truncate()` if it alone exceeds the budget.
      - `get-blast-radius.ts`:
        - `getBlastRadius(deps, args)` = `withToolErrors(deps, async () => { const repo = await resolveRepo(deps.api, args.repo); const pull = await resolvePull(deps.api, repo, args.pr); await deps.api.getPull(pull.id); const blast = await deps.api.getBlast(pull.id); return { content: [{ type: 'text', text: formatBlast(blast, repo.full_name, pull.number) }] }; })` (A7, A8).
        - Registration: `title: 'PR blast radius'`; `description: 'Map what a pull request can break: changed symbols, their callers (file:line) and the HTTP endpoints / cron jobs that depend on them. Call it before reviewing or changing a PR to see which other files and endpoints depend on the changed code.'` (2 sentences, ≤ 300 chars); `inputSchema` unchanged; `annotations: { readOnlyHint: true, openWorldHint: false }`; no `outputSchema`.
        - Remove the stub text.
      - `fixtures.ts`: `export const BLAST` = a `BlastRes`-shaped fixture (alpha with 2 callers, 1 endpoint, 1 cron; beta quiet; `degraded: false`, `reason: null`, plus extra fields `repo_full_name`, `head_sha`, `caller_facts` that the schema strips).
      - `get-blast-radius.test.ts` (rewrite):
        1. **happy path:**
           - fake routes `GET /repos`, `GET /repos/r1/pulls`, `GET /pulls/p1`, `GET /pulls/p1/blast`;
           - `isError` falsy;
           - text contains the summary line with `acme/payments-api#7`, `src/x.ts:12`, `endpoints: GET /items`, `crons: reset-buckets`, `No downstream callers: beta`;
           - call order is `/repos`, `/repos/r1/pulls`, `/pulls/p1`, `/pulls/p1/blast`.
        2. **unknown PR:** `pr: 99` → `isError`, text contains `Known PRs: #7`, no `/blast` call.
        3. **unknown repo:** → `isError` listing `acme/payments-api`.
        4. **degraded:** `degraded: true, reason: 'no_data'` → text contains `DEGRADED (no_data)` and `re-sync`.
        5. **budget:** 400 symbols × 20 callers → text length ≤ `MAX_OUTPUT_CHARS + 200` and ends with the `more symbols truncated` line.
      - `format.test.ts`: `formatBlast` empty-symbols line and quiet-symbol line.
      - `api-client.test.ts`: `getBlast` parses `BLAST` and hits `/pulls/p1/blast`. A response missing `downstream` → `ApiError` `invalid_response`.
      - `server.test.ts`:
        - add `'GET /pulls/p1/blast': () => ({ json: BLAST })` to the fake;
        - keep the "plain isError" test for `repo: 'a/b'` (unknown repo, still `isError`);
        - add `it('get_blast_radius returns the map as text', …)` calling with `acme/payments-api`, `pr: 7` → `isError` falsy, text contains `blast radius:`;
        - the `outputSchema` test stays (blast still has none).
    - Skills: `typescript-expert`, `zod`
    - Done when: typecheck and all mcp tests pass (including `no-stdout` and `stdio`).
    - Verify: `cd mcp && pnpm typecheck && pnpm test`

12. **[docs] MCP docs + M6 spec row**
    - Files: `mcp/README.md` (edit) · `mcp/AGENTS.md` (edit) · `specs/M6-devdigest-mcp.md` (edit)
    - Change:
      - `mcp/README.md`:
        - Tools table row `get_blast_radius` → output "compact text: summary, degraded marker, per symbol callers `file:line` + endpoints / crons", access read-only;
        - delete `- get_blast_radius is a stub.` under Limitations;
        - add `- get_blast_radius reads the repo-intel index; on an unindexed repo it is marked DEGRADED (re-sync from the PR Overview tab).`
      - `mcp/AGENTS.md` Gotchas route list: add `` `/pulls/:id/blast` `` after `` `/pulls/:id/reviews` ``.
      - `specs/M6-devdigest-mcp.md`:
        - the `get_blast_radius` row in the tools table → title `PR blast radius`, output "compact text map (see M7)", readOnly;
        - the Scope bullet `get_blast_radius` (stub) → `get_blast_radius` (implemented in M7);
        - the Out-of-scope line about L04 → append "— done in M7 (`specs/M7-blast-radius.md`)".
    - Skills: —
    - Done when: no remaining "stub" / "not implemented" mention for the tool: `rg -n "not implemented|is a stub" mcp/README.md mcp/AGENTS.md specs/M6-devdigest-mcp.md` shows nothing about `get_blast_radius`.
    - Verify: `rg -n "blast" mcp/README.md mcp/AGENTS.md specs/M6-devdigest-mcp.md`

13. **[main session / user] Manual check (P1, P2)**
    - Change (no code):
      1. `cd server && pnpm db:migrate`, then `./scripts/dev.sh`.
      2. Make sure `CJ-N-a/dev-digest` is imported, and that its index is `full` (`GET /repos/:id/index-state`; re-sync if needed).
      3. Open a PR Overview in the **real dev server** (client INSIGHTS 2026-11-28: runtime-import check):
         - Intent and Blast radius sit side by side on a wide window and stack on a narrow one;
         - the stat row is visible;
         - a `file:line` link opens the exact GitHub line;
         - Tree | Graph toggles;
         - the API log shows one `blast: read index` line per request.
      4. Claude Code `/mcp` → call `get_blast_radius` for the same PR. The text matches the card.
    - Done when: each item is observed. Screenshots / video are for the user.

14. **[main session — NOT the implementer] Demo fixture PR `demo/blast-radius-fixture` in CJ-N-a/dev-digest** (spec item 9; needs git push)
    - Change:
      1. `git fetch origin && git worktree add ../dd-blast-fixture -b demo/blast-radius-fixture origin/main` (root INSIGHTS 2026-12-11: keeps the working branch untouched).
      2. **Target helper — recommended: `server/src/modules/settings/helpers.ts` `rowsToSettings`.** It is imported by ≥ 2 files: `settings/routes.ts` and `settings/feature-models.ts`. `settings/routes.ts` declares `app.get('/settings')` / `app.put('/settings')`, which `extractEndpoints` (`adapters/codeindex/extract.ts`, `verbRe`) recognises.
         Why not `reviews/helpers.ts` (the spec's "e.g."): its importers (`reviews/service.ts`, `findings.ts`, `run-executor.ts`) declare no routes. The read path uses only the caller files' own facts (no BFS), so it would show callers but 0 endpoints. That fails "≥ 1 endpoint".
         Make a small, behaviour-preserving change inside `rowsToSettings` (e.g. extract the per-row key normalisation into a named local function in the same file), so that the changed file is `settings/helpers.ts` only.
      3. Verify in the worktree: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`.
      4. Commit, `git push -u origin demo/blast-radius-fixture`, and open the PR from the printed `pull/new/demo/blast-radius-fixture` URL. Title "demo: Blast radius fixture (do not merge)"; the body says it is a fixture that is never merged.
      5. In DevDigest: refresh the repo, open the PR (syncs `pr_files`), and check the Overview card:
         - `rowsToSettings` with ≥ 2 callers (`settings/routes.ts:<line>`, `settings/feature-models.ts:<line>`);
         - ≥ 1 endpoint chip (`GET /settings`);
         - the link opens the line on GitHub;
         - MCP `get_blast_radius` for the same PR shows the same map.
      6. `git worktree remove ../dd-blast-fixture` afterwards (the branch stays on origin).
    - Done when: the PR is open (never merged) and the card shows ≥ 2 real callers and ≥ 1 endpoint.
    - Verify: the PR page on github.com lists only `server/src/modules/settings/helpers.ts` as changed.

## Contract changes
- New `BlastDegradedReason` (enum of the five `DegradedReason` values), `BlastFileFacts`, and `BlastRadiusResponse = BlastRadius.extend({ degraded, reason (nullable), repo_full_name, head_sha, caller_facts })` in `contracts/brief.ts`. Server copy; client mirror needed: **yes** (byte-identical `brief.ts`). `BlastRadius` / `DownstreamImpact` / `BlastCaller` / `ChangedSymbol` are unchanged.
- New endpoint `GET /pulls/:id/blast` → `BlastRadiusResponse` (Fastify response schema). 404 `not_found` for a missing or foreign PR, 422 for a non-uuid id.
- Facade `RepoIntel.getBlastRadius`: signature unchanged. The persistent path's `callers` is now capped per `viaSymbol` instead of globally.
- MCP: `get_blast_radius` returns text (no `outputSchema`). New consumed route `GET /pulls/:id/blast`, and `mcp/src/api/schemas.ts` gets `BlastRes` (minimal subset).

## Tests
| Spec item / AC | Test (package · file) | Asserts |
|---|---|---|
| 2 mapping (grouping, cap, own-file, facts, rank, summary, degraded) | server · `test/blast-domain.test.ts` | every rule of A2–A5 |
| 3 facade fix | server · `test/repo-intel-blast-cap.test.ts` | 20 + 3 callers survive; global slice would drop `beta` |
| 4 contract | server · `test/contracts.test.ts`; root `diff` of both `brief.ts` | parse/fail cases; mirror identical |
| 1 use case + log (P2 "index read", "no LLM") | server · `test/blast-use-case.test.ts` | one `getBlastRadius` call, one `blast: read index` log, 404 |
| 1 route (200 shape, 404, no LLM) | server · `test/blast.it.test.ts`; `test/routes-smoke.test.ts` | `BlastRadiusResponse.parse`, own-file caller absent, 0 LLM calls, tenancy 404, 422 |
| 6 / 10 UI | client · `BlastRadiusCard.test.tsx`, `helpers.test.ts`, `BlastGraph/helpers.test.ts` | data, link href, chips, quiet line, empty, degraded + resync, error, loading, collapse, graph |
| 7 MCP | mcp · `test/get-blast-radius.test.ts`, `format.test.ts`, `api-client.test.ts`, `server.test.ts` | happy path, unknown PR/repo, degraded, budget, schema parse |
| 9 demo | manual (step 14) | ≥ 2 callers, ≥ 1 endpoint on the fixture PR |

Run:
- server: `cd server && pnpm typecheck && pnpm arch:check && pnpm exec vitest run --exclude '**/*.it.test.ts' && DOCKER_HOST=unix:///Users/sergey/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` (arch:check must still report 14 warnings)
- reviewer-core (vendor/shared changed): `cd reviewer-core && npm run typecheck && npm test`
- client: `cd client && pnpm typecheck && pnpm test`
- contract mirror: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (repo root, exit 0)
- mcp: `cd mcp && pnpm typecheck && pnpm test`

## Traceability (acceptance criterion → plan steps)
| AC | Steps |
|---|---|
| P1 block on Overview + stat row | 7, 8, 9 |
| P1 per-symbol callers `file:line` + endpoints | 3, 5, 9 |
| P1 demo PR ≥ 2 callers, ≥ 1 endpoint | 14 |
| P1 link opens the exact line | 9 (href test), 13 |
| P1 clear empty text | 8, 9 |
| P1 separate degraded badge with reason | 8, 9 |
| P1 MCP returns the same map | 11, 13 |
| P2 log shows index read | 4, 5, 13 |
| P2 response validated by contract | 1, 5 |
| P2 mapping unit-tested | 3 |
| P2 no LLM call | 4, 5 (0 LLM calls asserted) |
| P2 declaring file never among callers | 3, 5 |
| P2 limits from `constants.ts` | 2, 5 (`compose.ts` injects `MAX_CALLERS_PER_SYMBOL`) |
| P2 `degraded`/`reason` reach the UI | 1, 3, 5, 9 |
| P2 tool follows L03 rules | 11 (flat input, `isError` with next step, compact text, 2-sentence description, readOnly) |
| P3 tree (collapsible, expanded by default), cron chips separate | 9 |
| P3 graph view + toggle | 10 |
| P3 sorted by rank | 3 |

## Risks
- **Rows come from the indexed SHA, links use `head_sha`.** Caller lines come from the index (last indexed commit, usually the default branch). If the PR itself edits a caller file, the line can be off at the PR head. Usually harmless, because caller files are mostly unchanged files. Accepted; not fixable without re-parsing, which the spec forbids.
- **`partial` index reports `degraded: false`.** `tryPersistentBlast` serves `partial` states as non-degraded, so `index_partial` never reaches the UI from this path. The spec forbids other facade changes. Listed in Open questions.
- **Degraded path shows 0 endpoints** (A5). The ripgrep fallback has a flat `impactedEndpoints` that the contract can't attribute. The badge explains the incompleteness; a re-sync to a `full` index fixes it.
- **Resync doesn't auto-refresh** (A6). The immediate invalidation refetches before the background job finishes. The `resyncStarted` hint tells the user to reload. A poll-until-`updatedAt`-advances loop is a possible follow-up.
- **Same-name symbols across changed files** share one `downstream` entry, because `viaSymbol` is a bare name in the facade. Kind is taken from the first declaration. Acceptable for this read path.
- **Direct API consumers before the lazy sync** (server INSIGHTS 2026-11-30): `GET /pulls/:id/blast` on a never-opened PR has no changed files → `changed_symbols: []`. The UI is safe, and MCP calls `GET /pulls/:id` first (A7). The route doc comment states it.
- **`domain-model` type-imports `repo-intel/types.ts`.** It is allowed by `arch:check` and is the facade's declared contract, but it couples the blast centre to another module's types. A local copy would drift. Flagged for the architecture reviewer.
- **Contract placed in `brief.ts`** rather than a new contracts file (`server/AGENTS.md` rule). It is additive and spec-mandated, and `BlastRadius` is untouched.

## Open questions
- Should a `partial` index surface as `degraded: true, reason: 'index_partial'` on the blast read path? — Default: **no** (spec: no other facade change). Revisit with the indexer owner.
- Poll the index state after Re-sync and refresh the card automatically? — Default: **no** (A6). Hint text only.
- Demo fixture target: `settings/helpers.ts` (`rowsToSettings`) instead of the spec's example `reviews/helpers.ts`. — Default: **settings**, because the reviews helpers' callers declare no routes and would show 0 endpoints (step 14).

## Handoff to reviewers
- **Architecture:**
  - Rings in `server/src/modules/blast/**`:
    - `domain-model/blast-radius.ts` is pure (type-only import of `repo-intel/types.ts`);
    - `get-blast-radius.ts` depends only on ports;
    - Drizzle only in `infrastructure/blast-pull.drizzle-reader.ts`;
    - `compose.ts` is the only `Container` consumer and injects `c.repoIntel` + `MAX_CALLERS_PER_SYMBOL`;
    - `routes.ts` is transport only.
  - `arch:check` = 14. Facade diff limited to `capPerSymbol`.
  - `brief.ts` gets additive exports (both copies identical).
  - Client:
    - `BlastRadiusCard` tree under `OverviewTab/_components/` with nested `_components`;
    - pure helpers tested;
    - hook + key factory in `lib/hooks/blast.ts`;
    - `repo-intel.ts` → `blast.ts` import inside the data layer only.
  - MCP: no shared import; own `BlastRes`.
- **Security:**
  - `GET /pulls/:id/blast`: `IdParams` uuid validation and workspace-scoped PR lookup *before* calling the tenant-agnostic facade. Repo id comes from the DB row, never from the request.
  - Response exposes repo-relative paths, line numbers, endpoint strings and cron names from the index. No file contents, no secrets.
  - Client links: `githubBlobUrl` encodes path segments. `MonoLink` uses `target="_blank"` + `rel="noopener noreferrer"`. `repo_full_name` / `head_sha` come from the DB.
  - Resync button: an existing `POST /repos/:id/resync` (enqueue only; it has no workspace check of the repo id — pre-existing, server INSIGHTS 2026-11-28).
  - Log line carries counts and ids only, no paths.
  - MCP: loopback API only, read-only tool, output bounded by `MAX_OUTPUT_CHARS`.
