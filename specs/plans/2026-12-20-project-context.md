# Plan: Project Context
**Spec:** specs/2026-12-20-project-context.md (SPEC-01) · **Packages:** server, reviewer-core, client · **Execution:** multi-agent · **Status:** approved 2026-12-20

## Goal
The user reads a repository's markdown documents on a Project Context page and attaches them, in order and per repository, to agents and skills in a Context tab. Each run reads the files from the local copy at its start and sends their full text in `## Project context`. The trace shows included and skipped paths and the exact text sent.

## Requirements coverage
| Requirement | Step(s) |
|---|---|
| AC-1, AC-5 to AC-20, AC-77, AC-80 (page) | 11, 12 |
| AC-2 to AC-4, AC-9, AC-38, AC-41, AC-80, AC-81 (data) | 4, 5, 6 |
| AC-21 to AC-47, AC-78, AC-79, AC-82 (Context tab) | 14, 15, 16 |
| AC-34, AC-35, AC-42, AC-48 to AC-54, AC-79 (data) | 3, 5, 6 |
| AC-55, AC-57 to AC-60, AC-64 to AC-66, AC-68 to AC-71 (run) | 7, 8, 9 |
| AC-56, AC-61 to AC-63, AC-67, AC-83, AC-85 (prompt) | 2 |
| AC-70 to AC-76, AC-84 (trace UI) | 13 |
| NFR-1, NFR-2 | 4, 5, 7, 17 |
| NFR-3 | 5, 14 |
| NFR-4, NFR-7, NFR-10, NFR-11 | 3, 5, 6, 9 |
| NFR-5 | 2 |
| NFR-6 | 4, 5 |
| NFR-8, NFR-9 | 11, 12, 15, 17 |

## Assumptions
- **A1 — Spec status.** The spec still says `draft`, but all its questions are decided, so the plan treats it as final. `/implement` will ask for confirmation.
- **A2 — Resync failure.** `POST /repos/:id/resync` returns 202 even when the job could not be queued, with `degraded: true`. The page treats that answer as a failed request (AC-14), not as accepted (AC-77). The route does not change.
- **A3 — Saves are serialised.** The optimistic pattern of `useSetAgentSkills` is not copied: overlapping PUTs can finish out of order, and its rollback can restore an unsaved state. See step 14.
- **A4 — Read reasons.** `missing` = no such file or no local copy; `too_large` = above 2 MB; `unreadable` = invalid UTF-8, a NUL byte, not a regular file, a path that resolves outside the local copy, or an I/O error; `empty` (runs only) = no non-whitespace text.
- **A5 — Symbolic links** are not listed and not followed while listing. New clones have none (`core.symlinks=false`).
- **A6 — No local copy.** The list answers 409 `repo_not_cloned`. Document set routes still answer 200 with items `missing`.
- **A7 — PUT does not check that a file exists**; an unknown valid path is saved and shown as missing. A path has at most 1,024 characters.
- **A8 — Active repository in the editors:** `activeRepo`, otherwise the first repository. Covers a stale id in `localStorage`.
- **A9 — After a resync** the page re-reads the selected document together with the list.
- **A10 — Checks for NFR-8 and NFR-9** are done by hand in the browser. No axe package is installed; adding one needs approval.

## Out of scope
- Everything under Non-goals in the spec.
- `SpecFile` and `IndexStatus` in `contracts/platform.ts` stay; only their unused client hooks are removed.

## Constraints
- **Onion rings:** new module `server/src/modules/project-context/` in the layout of `blast/` and `skills/`. `domain-model/` has no runtime imports except `platform/errors.ts`, so token counting (`approxTokens`) lives in `application-services/`.
- **`pnpm arch:check`** baseline is 14 warnings, 0 errors (measured 2026-12-20). It must stay 14.
- **Shared contracts:** a new file `contracts/context.ts`; `trace.ts` only gains one optional field. Server copy first, then the client mirror.
- INSIGHTS server 2026-12-04 · `reviews-run-skills.test.ts` builds the executor by hand — step 8 updates it.

## Work packages
| WP | Steps | Owns files | Skills (max 3) | Depends on | Parallel with |
|---|---|---|---|---|---|
| WP-1 Contracts | 1 | `{server,client}/src/vendor/shared/{index.ts,contracts/context.ts,contracts/trace.ts}` | zod | – | – |
| WP-2 Engine | 2 | `reviewer-core/src/**` | onion-architecture, typescript-expert | WP-1 | WP-5 |
| WP-3 Documents API | 3–6 | `server/src/db/**`, `server/src/platform/contained-read.ts`, `server/src/modules/project-context/**` except `resolve-run-documents.ts`, `server/src/modules/index.ts` | onion-architecture, drizzle-orm-patterns, fastify-best-practices | WP-1, WP-2 | WP-5, WP-6 |
| WP-4 Run | 7–9 | `server/src/modules/project-context/application-services/resolve-run-documents.ts`, `server/src/modules/reviews/**`, `server/test/reviews-run-skills.test.ts`; adds one entry to `project-context/compose.ts` after WP-3 | onion-architecture, typescript-expert | WP-2, WP-3 | WP-5, WP-6 |
| WP-5 Page and trace UI | 10–13 | `client/src/lib/{types.ts,hooks/**}`, `client/src/components/project-context/**` except `ContextTab/`, `client/src/app/repos/**`, `client/src/vendor/ui/nav.ts`, `client/messages/en/{context,runs}.json` | frontend-ui-architecture, react-best-practices, next-best-practices | WP-1 | WP-2, WP-3, WP-4 |
| WP-6 Context tabs | 14–16 | `client/src/components/project-context/ContextTab/**`, `client/src/vendor/ui/kit/Checkbox.tsx`, `client/src/app/{agents,skills}/**`, `client/messages/en/{agents,skills}.json`; adds to `hooks/context.ts` and `context.json` after WP-5 | frontend-ui-architecture, react-best-practices | WP-5 | WP-3, WP-4 |

## Execution
| Order | Agent | Work package / input | Runs in parallel with |
|---|---|---|---|
| 1 | implementer | WP-1 | – |
| 2 | implementer | WP-2 | WP-5 |
| 3 | implementer | WP-3 | WP-5 or WP-6 |
| 4 | implementer | WP-4 | WP-6 |
| 5 | architecture-reviewer, `/code-review` | changed files, this plan | each other |
| 6 | test-writer | only with `+tests`: see Tests | – |
| 7 | main session | step 17 | – |
| 8 | plan-verifier | this plan, the spec | – |

## Steps
Every step also runs `pnpm typecheck` in its package (reviewer-core: `npm run typecheck`); server steps 4 to 9 also run `pnpm arch:check`; client steps 11 to 16 also run `pnpm test`. `Verify` lists only what is added to that.
1. **[shared] Add the document contracts**
   - Files: `server/src/vendor/shared/contracts/context.ts` (new), `contracts/trace.ts` (edit), `index.ts` (edit) · the same three under `client/src/vendor/shared/`
   - Change: Zod schema and type under one name:
     - `ContextLabel` = `specs | docs | insights`; `DocumentStatus` = `ok | missing | too_large | unreadable`; `DocumentSkipReason` = `missing | too_large | empty | unreadable`.
     - `ContextDocument` = `{ path, label: ContextLabel | null, tokens: int | null, status }`.
     - `ContextDocumentList` = `{ documents: (ContextDocument & { used_by_agents: int })[], total_tokens: int }`.
     - `ContextDocumentText` = `{ path, text }`.
     - `InheritedDocument` = `ContextDocument & { skills: string[] }`.
     - `DocumentSet` = `{ items: ContextDocument[], inherited?: InheritedDocument[], total_tokens: int }`.
     - `SetDocumentSet` = `{ repo_id: uuid, paths: string[] (max 100) }`; constant `MAX_DOCUMENTS_PER_SET = 100`.
     - `RunTrace.specs_skipped` = optional array of `{ path, reason: DocumentSkipReason }`.
   - Done when: both `context.ts` files are identical; old stored traces still parse.
   - Verify: typecheck in server, client and reviewer-core.

2. **[reviewer-core] Send documents with their path and the fixed sentence**
   - Files: `src/prompt.ts`, `src/review/run.ts`, the package's public export file (edit)
   - Change:
     - `export interface PromptDocument { path: string; text: string }`; `specs?: (string | PromptDocument)[]` in `PromptParts` and `ReviewInput`. Strings stay supported, because four existing tests pass them.
     - A `PromptDocument` body is `Path: <path>`, an empty line, then the text. Path and text both go through `wrapUntrusted`; the block keeps its `spec-<i>` source label, so a path never reaches the attribute.
     - A constant `PROJECT_CONTEXT_RULE`: one sentence saying the documents describe the project's requirements and that code contradicting them is to be reported. It goes between the heading and the first block.
     - `assembly.specs` = the sentence plus all blocks, without the `## Project context` heading. This is the text the trace shows (AC-73).
   - Easy to get wrong: `INJECTION_GUARD` stays unchanged (AC-85). With no documents, messages are byte-identical to today (NFR-5). Nothing is trimmed or cut.
   - Done when: the prompt AC hold; map-reduce sends the same section in each call.
   - Verify: `npm test`; then server typecheck and `pnpm exec vitest run test/prompt-`.

3. **[server] Add the document set tables**
   - Files: `src/db/schema/project-context.ts` (new), `src/db/schema.ts` (edit), one generated migration with its `meta/`
   - Change: `agent_documents` (`agent_id`, `repo_id`, `path`, `order`) and `skill_documents` (`skill_id`, …). Primary key = owner, repo, path. All foreign keys `onDelete: 'cascade'` (AC-52). Index on `repo_id` in both.
   - Done when: the migration contains only the two `CREATE TABLE`s with their keys and indexes.
   - Verify: `pnpm db:generate` a second time reports no changes.

4. **[server] Read document files safely and with a reason**
   - Files: `src/platform/contained-read.ts` (edit) · `src/modules/project-context/domain-model/document.ts`, `domain-services/ports.ts`, `infrastructure/document.fs-reader.ts` (new)
   - Change:
     - `readContainedText(cloneRoot, rel): Promise<{ ok: true; text: string } | { ok: false; reason: 'missing' | 'too_large' | 'unreadable' }>` per A4. `readContainedFile` keeps its behaviour.
     - Pure functions: `isDocumentPath(path)` (AC-53: relative, `/` separators, no empty, `.` or `..` segment, no NUL, `.md` in any case, no excluded folder, at most 1,024 characters), `labelFor(path)` (AC-3, only folders, closest wins), `compareDocuments` (AC-4), `mergeDocuments(own, inheritedBySkill)` (AC-57, AC-58), `countAgentsByPath(rows)` (AC-9).
     - Ports `DocumentFiles` (`list(root)`, `read(root, path)`) and `DocumentSetStore` (step 5).
     - `list` walks the tree with the folder rules of AC-2; a missing root is reported separately from an empty repository.
   - Easy to get wrong: do not reuse `EXCLUDED_DIRS`; AC-2 also excludes every dot folder except `.devdigest`. Excluded names are case-sensitive, labels are not. Keep a byte order mark in the text.
   - Done when: listing a fixture tree gives the exact AC-2 list in AC-4 order.

5. **[server] Store document sets and build the use cases**
   - Files: `src/modules/project-context/infrastructure/document-set.drizzle-store.ts`, `application-services/{context,list-documents,get-document,document-sets}.ts`, `compose.ts` (new)
   - Change:
     - `DocumentSetStore`: `findRepo(workspaceId, repoId)` → `{ id, clonePath } | null`; `ownerExists(workspaceId, owner)`; `getPaths(owner, repoId)`; `replacePaths(owner, repoId, paths)`; `inheritedPaths(workspaceId, agentId, repoId)`; `usageRows(workspaceId, repoId)` → `{ agentId, path }[]`. `owner` = `{ kind: 'agent' | 'skill', id }`.
     - `inheritedPaths` and `usageRows` count only skills with `skills.enabled` and `agent_skills.enabled`. Skill order is `agent_skills.order`, then name, the same as `listPromptSkillsForAgent`. Disabled agents count in `usageRows`.
     - `replacePaths`: one transaction that locks the owner row `FOR UPDATE`, deletes, then inserts (NFR-3, two browser tabs). It never touches `version` or the version tables.
     - Use cases `ListDocuments`, `GetDocument`, `GetDocumentSet`, `SetDocumentSet`. Files are read with limited concurrency (about 32). Non-`ok` documents have `tokens: null` and add 0 to totals. An agent's total counts own plus inherited, each path once; `inherited` also contains paths that are in `items`.
   - Errors: unknown or foreign owner or repository → `NotFoundError`; bad or repeated path → `ValidationError`; list without a local copy → `AppError('repo_not_cloned', …, 409)`; document `missing` → 404, `too_large` or `unreadable` → 422.

6. **[server] Expose the routes**
   - Files: `src/modules/project-context/routes.ts` (new), `src/modules/index.ts` (edit)
   - Change: the six new endpoints of the spec's Contracts table, with step 1 schemas for input and responses, `IdParams`, and `getContext` for the workspace. `GET /agents/:id/context` and `GET /skills/:id/context` take `repo_id` as a uuid query parameter.
   - Done when: every endpoint answers as in the Contracts table.
   - Verify: full server unit tests.

7. **[server] Resolve the documents of a run**
   - Files: `application-services/resolve-run-documents.ts` (new), `compose.ts` (edit) in `project-context/`
   - Change: `ResolveRunDocuments.execute({ workspaceId, agentId, repo: { id, clonePath } })` → `{ included: { path, text }[]; skipped: { path, reason }[]; tokens: number }`, in AC-57 order, each path once. Files are read in parallel with order kept. A file problem goes to `skipped`; a database error is thrown. No local copy → every document is `missing`. `tokens` is the sum of the AC-38 estimates of the texts.

8. **[server] Pass the documents to the engine**
   - Files: `src/modules/reviews/service.ts`, `run-executor.ts`, `helpers.ts`, `server/test/reviews-run-skills.test.ts` (edit)
   - Change: the executor gets a fifth constructor argument, `Pick<ResolveRunDocuments, 'execute'>`, from `composeProjectContext(container)`, as with `ensureIntent`. `runOneAgent` calls it inside its `try`, right after the skills, so a thrown error fails only that run (AC-69) with the message `Failed to read document sets: …`. Pass `specs` only when `included` is not empty. The existing test gets a stub that returns no documents.
   - Done when: a run without documents sends the same prompt as before.
   - Verify: `pnpm exec vitest run test/reviews-run-skills.test.ts`.

9. **[server] Record the documents in the log and the trace**
   - Files: `src/modules/reviews/run-executor.ts`, `helpers.ts` (edit)
   - Change: one run log line with the included count and estimated tokens, plus one line per skipped document with path and reason. Both are written before the LLM call. In the completed trace, `specs_read` = included paths in prompt order; `specs_skipped` only when something was skipped. `traceFromBuffer` stays as it is.
   - Easy to get wrong: log paths, counts and tokens only (NFR-10); replace control characters in logged paths.
   - Verify: full server unit tests.

10. **[client] Add the data hooks**
    - Files: `src/lib/hooks/context.ts` (new), `src/lib/hooks/{index,core,repo-intel}.ts`, `src/lib/types.ts` (edit)
    - Change: `contextKeys`, `useContextDocuments(repoId)`, `useContextDocument(repoId, path)` (path URL-encoded). Both refetch on mount, because files and sets change elsewhere. Remove the unused `useContextFiles`, `useReindexContext` and type re-exports that nothing else uses. `useResyncRepoIntel` stays; its result type gains `degraded?: boolean`.

11. **[client] Build the Project Context page**
    - Files: `src/app/repos/[repoId]/context/page.tsx`, its `_components/ProjectContextView/**`, `src/components/project-context/{DocumentBadges,DocumentText}/**` (new), `messages/en/context.json` (rewrite)
    - Change: a thin route like `conventions/page.tsx`, including `RepoNotFound`. `DocumentBadges` shows label and status as text. `DocumentText` renders `Markdown variant="document"` with its loading, error and Retry states; step 15 reuses it in the dialog.
    - States: AC-15 to AC-19. Detect "not cloned" by the code `repo_not_cloned`, not by the message. A selected document that disappears after a re-read → select the first one. A `too_large` or `unreadable` document shows its status in the pane, without a text request.
    - Done when: the AC hold; list rows are buttons reachable by keyboard.

12. **[client] Add resync and the sidebar item**
    - Files: `ProjectContextView/**`, `src/vendor/ui/nav.ts` (edit)
    - Change: the button calls `useResyncRepoIntel`. Accepted → a message and a re-read every 5 seconds, 12 times, then stop; clear the timer on unmount and on repository change; a second click restarts the count. Failed or `degraded` (A2) → an error, list kept. A failed re-read keeps the current list. `NAV` WORKSPACE gets `{ key: "context", label: "Project Context", href: "/repos/:repoId/context", gKey: "d" }` with a `g d` row in `SHORTCUTS`.

13. **[client] Show the documents in the run trace**
    - Files: `RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `RunTraceDrawer/styles.ts`, `messages/en/runs.json` (edit)
    - Change: the row label becomes "Project context — attached specs (untrusted)", with a `+N tokens` badge = `approxTokens(prompt_assembly.specs)`, through the existing `badge` prop of `PromptBlock`. A "Specs skipped" row under "Specs read" appears only when `specs_skipped` has entries; reasons are translated.
    - Done when: an old trace renders as today.

14. **[client] Add the document set state**
    - Files: `src/lib/hooks/context.ts` (edit), `src/components/project-context/ContextTab/{helpers,constants}.ts`, `useDocumentSetDraft.ts` (new)
    - Change:
      - `useDocumentSet(owner, repoId)` and `useSaveDocumentSet(owner, repoId)`. The mutation uses `scope: { id }` per owner and repository, so PUTs run one after another. The query cache only ever holds a set the server confirmed.
      - `useDocumentSetDraft` holds the visible paths. The latest save succeeded → drop the draft; the latest save failed → drop it and show an error, which returns to the last confirmed set and totals (AC-30). The result of an older save never overwrites a newer draft.
      - After a save, invalidate the document list (usage counts); after a skill save, also the agents' document sets.
      - Pure helpers on path arrays: `buildRows`, `filterRows`, `togglePath`, `movePath`, `dropPath`, `totals(paths, documents, inherited)`. `totals` returns the overall tokens and the inherited-only count and tokens, so they change at once (AC-37).

15. **[client] Build the shared Context tab**
    - Files: `src/components/project-context/ContextTab/**` (new), `src/vendor/ui/kit/Checkbox.tsx`, `messages/en/context.json` (edit)
    - Change:
      - `ContextTab({ owner, strategy? })` finds the repository (A8) and renders its content with `key={repo.id}`, so no draft crosses repositories (AC-44).
      - Drag, Up and Down handles and focus handling follow `SkillsTab.tsx`. Moves apply to the whole set, also under a filter (AC-29).
      - Missing attached documents are rows too and count in M. The preview dialog uses `Modal` with `DocumentText`.
      - `Checkbox` gets an optional `disabled` prop, with `disabled` on the button. It is used only for unattached bad documents (AC-78); attached ones can always be unticked (AC-43).
      - The strategy note shows for every strategy except `single-pass`; the warning appears above 20,000, not at 20,000.
    - Done when: the AC hold for both owner kinds.

16. **[client] Add the tab to both editors**
    - Files: `AgentEditor/{AgentEditor.tsx,constants.ts}`, `agents/[id]/page.tsx` (`VALID_TABS`), `SkillEditor/{SkillEditor.tsx,constants.ts}`, `messages/en/{agents,skills}.json` (edit)
    - Change: the Context tab comes after Skills for agents and after Config for skills. The existing `isNew` rule already disables it for a new skill (AC-47).
    - Done when: `?tab=context` opens the tab in both editors after a reload.

17. **[main session] Check in the app and update the docs**
    - Files: `server/README.md` (API map, Review context), `client/README.md` (route map)
    - Change: apply the migration with `pnpm db:migrate`. In the running app: attach to an agent and a skill, run a review, compare the trace with the files. Walk both screens with the keyboard only and check contrast in both themes. Measure NFR-1 and NFR-2 on generated documents.
    - Done when: the results, including missed targets, are in the run log.

## Contract changes
- New `contracts/context.ts` — server copy, client mirror needed: yes.
- `RunTrace.specs_skipped`, optional — server copy, client mirror needed: yes.
- Six new endpoints. `mcp/` needs no change.

## Tests
New tests are written only with `/implement … +tests`; cases per AC are in the spec's Traceability table.
- `reviewer-core/test/prompt-project-context.test.ts` — the AC of step 2
- `server/test/project-context-domain.test.ts`, `contained-read-text.test.ts` — step 4
- `server/test/project-context.it.test.ts` — steps 3, 5, 6
- `server/test/reviews-project-context.it.test.ts` — steps 7 to 9
- `ProjectContextView.test.tsx` — steps 11, 12
- `ContextTab.test.tsx`, `helpers.test.ts` — steps 14, 15, including two quick ticks where the first save finishes late
- `RunTraceDrawer.test.tsx` (extend) — step 13
- `e2e/specs/08-project-context.flow.json`, by the main session — AC-1

Run: server `pnpm exec vitest run --exclude '**/*.it.test.ts'` and `pnpm exec vitest run .it.test` (Docker); reviewer-core `npm test`; client `pnpm test`; typecheck in all three.

## Risks
- **The guard may weaken the feature.** `INJECTION_GUARD` says untrusted data does not define the job, so a model may ignore the documents — step 17 checks with a pull request that breaks an attached rule. If it is ignored, change the wording of `PROJECT_CONTEXT_RULE`, not the guard.
- **Every list request reads every document**, 12 times after a resync — if NFR-1 is missed, cache token counts by path, size and modification time.
- **Large traces:** up to 100 documents of 2 MB can go into one `jsonb` row — accepted by the spec; only the warning of AC-40 limits it.
- **`POST /repos/:id/resync` does not check the workspace** (existing) — a separate fix.

## Open questions
- None. Check A2 and A10 before approval.

## Handoff to reviewers
- Architecture: `project-context/` rings, `reviews` → `project-context/compose.ts`, the shared client component used by two routes, the `Checkbox` and `nav.ts` changes in the vendored kit.
- Security: path validation, containment and symbolic links, workspace checks on all six routes, the path and closing marker inside untrusted blocks, document text in logs.

## Run log
- Base commit: `16119000f9c5a232275fe8bafdca659b20442312`
- Started 2026-12-20 with `+tests` (the user approved the spec, the plan and new tests).
- Dirty at the start:
  - ` M .claude/agents/README.md`
  - ` M .claude/agents/architecture-reviewer.md`
  - `RM .claude/agents/planner.md -> .claude/agents/implementation-planner.md`
  - ` M .claude/agents/implementer.md`
  - ` M .claude/agents/plan-verifier.md`
  - ` M .claude/agents/test-writer.md`
  - ` M .claude/hooks/agent_guard_lib.py`
  - `RM .claude/hooks/planner-guard.py -> .claude/hooks/implementation-planner-guard.py`
  - ` M .claude/hooks/implementer-guard.py`
  - ` M .claude/hooks/test-writer-guard.py`
  - ` M .claude/hooks/tests/test_agent_guards.py`
  - ` M .claude/skills/README.md`
  - ` M INSIGHTS.md`
  - ` M client/specs/README.md`
  - ` M docs/README.md`
  - ` M reviewer-core/specs/README.md`
  - ` M server/INSIGHTS.md`
  - ` M server/specs/README.md`
  - ` M specs/README.md`
  - `?? .claude/agents/spec-creator.md`
  - `?? .claude/hooks/spec-creator-guard.py`
  - `?? .claude/skills/implement/SKILL.md`
  - `?? .claude/skills/retro/SKILL.md`
  - `?? .claude/skills/retro/scripts/transcript_stats.py`
  - `?? docs/retro/ledger.md`
  - `?? specs/2026-12-20-project-context.md`
  - `?? specs/plans/2026-12-20-project-context.md`
- WP-1 done: contracts added, typecheck green in server, client, reviewer-core.
- WP-2 done: reviewer-core 41/41, server unit 359/359, typecheck green in both.
- WP-5 done: client typecheck green, 131/131 tests. Skills were not loaded via the Skill tool (reported deviation); architecture review covers the structure.
- WP-3 done: migration 0015_easy_mesmero generated (not applied), typecheck green, arch 14 warnings, server unit 359/359. Added read-documents.ts (not in the plan).
- WP-4 done: server unit 359/359, typecheck green, arch 14 warnings. Main session moved a misplaced JSDoc in contained-read.ts.
- WP-6 done: client typecheck green, 131/131 tests. Stage 1 gate passed.
- Stage 2 round 1 started: architecture-reviewer + code-review (medium).
- Round 1, architecture: 0 errors, 1 warning. Open: A-1 ContextTabBody has no own styles.ts (fix).
- Round 1, main session: open M-1 tab body keyed by repository only, so a draft can cross owners; M-2 a refetch started during a PUT can overwrite the saved set; M-3 "no repository" state shows before the repositories have loaded.
- Round 1, code-review: 7 findings, all confirmed. Fix: C-1 focus jumps back to the handle; C-2 a failed refetch hides loaded data (tab and DocumentText; also found by the main session); C-3 = M-3; C-4 listing keeps all texts in memory; C-5 git symlinks are listed as text files (breaks A5); C-6 held arrow keys can hit the rate limit; C-7 closing-tag variants (fixed for documents only: changing `wrapUntrusted` for diffs would break NFR-5, report it separately).
- Fix run 1: C-7 by the main session; client (A-1, M-1, M-2, C-1, C-2, C-3, C-6) and server (C-4, C-5) by implementers.
- Server fixes done: C-4 (describeDocuments), C-5 (GitClient.listSymlinks). Typecheck green, arch 14 warnings, unit 359/359. Waiting for the client fixes.
- Client fixes done: A-1, M-1, M-2, C-1, C-2, C-3, C-6. Typecheck green, 131/131. Round 2 started (architecture re-check, main-session diff check).
- Round 2: architecture clean (14 warnings, baseline); code-review low returned no findings. Stage 2 closed.
- Stage 3 started: test-writer for client, test-writer for server + reviewer-core.
- Client tests written: 43 files, 221/221. Status labels capitalised as in the spec (AC-41, AC-42).
- README maps updated (server, client); e2e flow 08 written, not run yet: it waits for the server test run to finish.
- Server tests written: unit 438/438, reviewer-core 63/63. Integration files written but not run by the agent (container port unreachable, existing files too).
- Integration suite green: 15 files, 122/122 (67 new). Colima had stopped forwarding new ports; the main session ran the suite through its own SSH forward, without restarting Colima. Stage 3 closed.
- Step 17 started.
- Dev DB migrated (0015). Hermetic e2e 8/8, including the new flow 08 (AC-1).
- NFR-1: 1,000 docs listed in ~40 ms; NFR-2: 20 docs read in 1-1.4 ms (use-case level). Stage 4 (plan-verifier) started; in-app check in progress.
- In-app check: baseline run on PR #4 without documents: 0 findings, no section (run f122423d). Sets of agent Performance Reviewer were empty before the check; restore them to empty afterwards.
- In-app check done. Run e93ff99e on PR #4 with 2 own + 1 skill document: all three files in full in the trace, system prompt unchanged, 2 findings against 0 in the baseline (one run each, the findings do not cite a document). Document sets restored to empty.
- NFR-8: keyboard walk of the Context tab done; the preview did not take focus, fixed, with a test. NFR-9: muted, status, warning and error text was below 4.5:1, fixed; the page and the tab content have no text below 4.5:1 in either theme. Agent cards and the Add button next to the tab stay below (existing UI).
- plan-verifier: 137 of 141 met, 0 missing; S17, NFR-8 and NFR-9 closed by the two lines above, S13 partial only because `styles.ts` needed no edit. Spot-checks hold. Client after the fixes: typecheck clean, 222/222.
