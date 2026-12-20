# M7 — Blast Radius (HW-04)

## Goal
On the PR **Overview** tab, a **Blast radius** block answers "what else can this diff break?": symbols declared in the changed files, who calls them (`file:line`, linked to GitHub), and which HTTP endpoints / crons depend on those callers. The same map is served to Claude Code by the `get_blast_radius` MCP tool. Pure read of the prebuilt repo-intel index: **no LLM call, no re-parse** of the repository.

## Already in the codebase (extend, don't rebuild)
- Facade `container.repoIntel.getBlastRadius(repoId, changedFiles): BlastResult` — `server/src/modules/repo-intel/service.ts`. Persistent path (`tryPersistentBlast`) reads symbols / resolved refs / `file_rank` / `file_facts` from Postgres; fallback path is ripgrep best-effort tagged `degraded: true, reason: 'no_data'`. Never throws.
  - `BlastResult = { changedSymbols[{file,name,kind}], callers[{file,symbol,viaSymbol,line,rank}], impactedEndpoints[], factsByFile?{[file]:{endpoints,crons}}, degraded?, reason? }` — `repo-intel/types.ts`.
  - Caller rows already exclude the declaring file; sorted by `rank` desc.
- Limits `MAX_CALLERS_PER_SYMBOL = 20`, `BFS_DEPTH = 2` — `server/src/modules/repo-intel/constants.ts`.
- Contract `BlastRadius` / `DownstreamImpact` / `BlastCaller` / `ChangedSymbol` — `server/src/vendor/shared/contracts/brief.ts` (identical client copy).
- `GET /repos/:id/index-state`, `POST /repos/:id/resync`; client hooks `useRepoIntelStatus`, `useResyncRepoIntel` — `client/src/lib/hooks/repo-intel.ts`.
- `githubBlobUrl(repoFullName, sha, file, line)` — `client/src/lib/github-urls.ts`.
- i18n `client/messages/en/blast.json` (`stat.*`, `view.*`, `callerCount`, `noDownstream`, `graph.*`).
- MCP stub `mcp/src/tools/get-blast-radius.ts` (registered, `readOnlyHint: true`, always `isError`), resolver `resolveRepo` / `resolvePull`.

## Scope
1. **Server module `server/src/modules/blast/`** (onion layout like `smart-diff/`: `routes.ts`, `compose.ts`, `dto.ts`, `application-services/`, `domain-model/`, `domain-services/ports.ts`, `infrastructure/`).
   - Route `GET /pulls/:id/blast` (workspace-scoped; 404 for a missing / foreign PR) → `BlastRadiusResponse`.
   - Use case: load PR (repo id, repo full name, head sha) + changed file paths from stored `pr_files`; call `repoIntel.getBlastRadius(repoId, changedFiles)` **once**; map; return.
   - Log one line per request: `blast: read index` with `repoId`, `changedFiles`, `degraded`, `reason`, counts — evidence that the index is read, not rebuilt (P2).
2. **Mapping (pure domain function `toBlastRadius(result)`)**, unit-tested:
   - `changed_symbols` = `changedSymbols` (`{name, file, kind}`).
   - `downstream` = callers grouped by `viaSymbol`; one entry per changed symbol **that has ≥1 caller**; callers → `{ name: symbol, file, line }`, deduped by `file:line:name`, capped at `MAX_CALLERS_PER_SYMBOL` (imported from `repo-intel/constants.ts`).
   - A caller whose `file` equals the declaring file of its `viaSymbol` is dropped (defensive; the facade already does it).
   - `endpoints_affected` / `crons_affected` per group = sorted union of `factsByFile[callerFile]` over that group's caller files.
   - Groups ordered by their highest caller `rank` desc (ties: symbol name) — P3 "sorted by rank".
   - `summary` = plain string from numbers, e.g. `"3 changed symbols · 7 callers · 2 endpoints · 0 crons"` (counts: unique callers `file:line`, unique endpoints, unique crons). No model.
3. **Facade fix (small).** `tryPersistentBlast` currently does `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` on the **whole** list, so a PR with several symbols loses callers. Change to a per-`viaSymbol` cap (the constant's documented meaning). No other facade change.
4. **Contract** — add to both `brief.ts` copies:
   ```ts
   BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data'])
   BlastRadiusResponse = BlastRadius.extend({
     degraded: z.boolean(),
     reason: BlastDegradedReason.nullable(),
     repo_full_name: z.string(),
     head_sha: z.string(),
     caller_facts: z.record(z.string(), z.object({ endpoints: z.array(z.string()), crons: z.array(z.string()) })),
   })
   ```
   Route response schema = `BlastRadiusResponse` (so it validates the `BlastRadius` part too, P2). `BlastRadius` itself is unchanged.
5. **Client hook** `useBlastRadius(prId)` in `client/src/lib/hooks/blast.ts` (query key `["blast", prId]`), exported from the hooks barrel; invalidated after a successful resync.
6. **UI — `BlastRadiusCard`** under `OverviewTab/_components/BlastRadiusCard/` (rendered after `IntentCard`, before Description):
   - Header: section label "Blast radius" + stat row: `N symbols · N callers · N endpoints · N cron/jobs` (labels from `blast.json`).
   - Body: one collapsible row per `downstream` item (expanded by default; P3 tree): symbol name + kind + `callerCount`; under it caller list `name  file:line` — `file:line` is a link (`target="_blank"`, `rel="noopener noreferrer"`) to `githubBlobUrl(repo_full_name, head_sha, file, line)`; then endpoint chips (`GET /x`) and, separately, cron chips (P3).
   - Changed symbols with no callers: one muted line at the end, `noDownstream`.
   - **Empty state**: `downstream` empty and not degraded → `noDownstream` text (never a blank card).
   - **Degraded state**: badge "Index incomplete — <reason text>" (reason → human text in `blast.json`) + button **Re-sync index** → `useResyncRepoIntel(repoId)`; shown above whatever data came back.
   - Loading skeleton and error text.
   - All strings from `client/messages/en/blast.json` (new keys added there); limits are not hard-coded in the component.
7. **MCP `get_blast_radius`.** Replace the stub: `resolveRepo` → `resolvePull` → `GET /pulls/:id/blast` (new `DevDigestApi.getBlast`, response schema in `mcp/src/api/schemas.ts`) → compact text: summary line, degraded marker with reason, then per symbol its callers `file:line` and endpoints / crons (char budget from `constants.ts`). Description says when to call it ("before reviewing or changing a PR, to see which other files/endpoints depend on the changed code"). Unknown repo / PR → existing helpful `isError`. Keep `readOnlyHint: true`; title without "(not implemented)". Update `mcp/AGENTS.md` route list and `specs/M6-devdigest-mcp.md` row.
8. **Tests.** Server: unit test for `toBlastRadius` (grouping, cap, own-file exclusion, facts attribution, rank order, summary, degraded pass-through) + route test with a mocked `repoIntel` (200 shape, 404). Client: `BlastRadiusCard` RTL tests (data, empty, degraded + resync click, link href). MCP: replace stub test with mocked-fetch tests (happy path, unknown PR, degraded).
9. **Demo PR** in `CJ-N-a/dev-digest`: branch `demo/blast-radius-fixture` off `main`, a change to an exported helper imported by ≥2 files (e.g. `server/src/modules/reviews/helpers.ts`) whose callers reach an HTTP route. Never merged.

10. **Graph view (P3)** with `Tree | Graph` segmented toggle (`view.tree` / `view.graph`; `tertiary` buttons in a bordered wrapper — `ghost` ignores `active`). Caller→endpoint edges need per-file facts, so the response also carries `caller_facts: Record<file, {endpoints, crons}>` (only caller files).

### Out of scope
- "Prior PRs touching these files" (P3; needs new GitHub data).
- Optional LLM text summary.
- Changes to the indexer / BFS (`BFS_DEPTH` is used by the indexer, not by this read path).

## Mockup (Overview tab) — from the HW-04 design screenshots
Overview becomes a two-column grid on wide screens (≥ 1000 px): **Intent** left, **Blast radius** right; Description full width below. One column on narrow screens.
```
┌ ◎ INTENT ─────────────────┐ ┌ ⧉ BLAST RADIUS ─────────────────────────────────────┐
│ …                         │ │ <> 2 symbols  ↳ 14 callers  ⊕ 3 endpoints  ◷ 1 cron  [Tree|Graph] │
│                           │ │ ⚠ Index incomplete — <reason>        [Re-sync index] │ ← only if degraded
│                           │ │ ▾ <> rateLimit()                          4 callers │
│                           │ │   ├↳ src/api/public/index.ts:23     publicRouter ↗  │ ← link to GitHub line
│                           │ │   ├↳ src/api/public/webhooks.ts:45  webhookHandler ↗│
│                           │ │   [⊕ GET /api/public/items] [⊕ POST /api/public/webhooks] │ blue chips
│                           │ │   [◷ reset-rate-buckets]                            │ amber chips
│                           │ │ ▸ <> bucketKey()                          2 callers │
│                           │ │ No downstream callers: formatLine, MAX_X            │ muted
└───────────────────────────┘ └─────────────────────────────────────────────────────┘
Description …
```
Graph view (toggle): three SVG columns — changed symbol (blue border) → caller names → endpoints (blue border, truncated with …); curved edges; legend "changed symbol · callers · endpoints affected". Plain SVG, no new dependency; empty → `graph.empty`.

## Acceptance criteria
- P1: block on Overview; stat row; per-symbol callers `file:line` + endpoints; on the demo PR ≥2 real callers and ≥1 endpoint; link opens the exact line on GitHub; clear empty text; separate degraded badge with reason; MCP tool returns the same map as the block.
- P2: log shows index read; response validated by contract; mapping unit-tested; no LLM call; declaring file never among its callers; limits from `constants.ts`; `degraded`/`reason` reach the UI; tool follows L03 rules.

## Decisions
- Response = `BlastRadius` **extended** with `degraded`, `reason`, `repo_full_name`, `head_sha` instead of a separate wrapper: the block needs them to render links and state, and the base schema stays intact.
- Symbols without callers are not put in `downstream` (empty callers would add noise); they are listed in one muted line.
- Per-symbol cap applied in the facade (fix) and again in the mapper (defensive, same constant).
- Graph view included (screenshots show it, i18n keys exist, plain SVG); Prior PRs skipped — needs new GitHub data, not required for DoD.
- Caller rows show the enclosing symbol name next to `file:line` (as in the simple-list screenshot).
