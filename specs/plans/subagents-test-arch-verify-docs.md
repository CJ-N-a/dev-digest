# Plan: four new subagents — test-writer, architecture-reviewer, plan-verifier, doc-writer
**Spec:** none (dev tooling, not a product feature; this plan is the spec) · **Packages:** `.claude/` (agents, hooks), `docs/` (index only) · **Status:** draft — NOT approved for implementation

## Goal
After the change, `.claude/agents/` holds four more project subagents that complete the delivery chain
`planner → implementer → test-writer → plan-verifier ∥ architecture-reviewer → doc-writer`.
`test-writer` writes and runs tests only in test files; `architecture-reviewer` and `plan-verifier` cannot write
anything and return evidence-backed reports (rule findings / a traceability matrix); `doc-writer` writes only
documentation pages, using a fixed `docs/` section map and Mermaid diagrams. Each agent is restricted by its own
PreToolUse guard hook in frontmatter. A stdlib test harness proves each guard allows and blocks what it should.

## Out of scope
- Changing `planner`, `implementer`, `researcher` or their guards (only `.claude/agents/README.md` is updated).
- A security-reviewer agent (stays "separate agent, not in this set").
- Product code, specs, CI workflows, `.claude/settings.json`, `protect-insights.py`.
- New npm/pnpm dependencies (Stryker, mermaid-cli): see Open questions.
- e2e flows (`e2e/specs/*.flow.json`) for test-writer: see Open questions.
- Writing actual feature docs or tests — the agents do that later, on separate user requests.

## Constraints
- **Who implements:** `implementer-guard.py` denies Write/Edit under `.claude/` ("agent/hook/settings config is out of scope"), so the `implementer` subagent cannot execute this plan. The **main session** executes it, and only after the user explicitly approves this plan.
- Least privilege via `tools` / `disallowedTools` + per-agent frontmatter `hooks` (not `permissionMode`) — every new agent gets its own guard in `.claude/hooks/<agent>-guard.py`, wired exactly like `planner.md` (`python3 "${CLAUDE_PROJECT_DIR}/.claude/hooks/<x>.py"`, `timeout: 10`, matcher `Write|Edit|MultiEdit|NotebookEdit|Read|Bash`).
- Bash in new guards is an **allowlist** (not the denylist style of `planner-guard.py`): anything not explicitly allowed is denied. Reason: three of the four agents need Bash only for a handful of commands, and an allowlist cannot be bypassed by an unlisted write-capable binary (`node -e`, `python3 -c`, `awk`).
- `Agent` is in `disallowedTools` for all four (no nesting; the main session orchestrates the chain).
- Only documented frontmatter fields (`name`, `description`, `tools`, `disallowedTools`, `model`, `effort`, `skills`, `hooks`, `color`) — unknown fields are silently ignored.
- Root `AGENTS.md`: cross-package imports only via aliases; `client/src/vendor/shared` lags the server copy; lockfiles only via the package manager; never `docker compose down -v`; no `.env*` / `secrets.json` — encoded into the architecture-reviewer rule catalogue and into every guard.
- `TESTING.md` + `server/AGENTS.md`: DB-backed tests are `*.it.test.ts` and use testcontainers (`server/test/helpers/pg.ts` `startPg`, `dockerAvailable`); hermetic tests use `src/adapters/mocks.ts`; don't rely on `test:unit` / `test:integration` scripts — encoded into test-writer workflow and verifier/test-writer allowlists.
- Package `docs/README.md` files (server, client, reviewer-core) say: one topic per file, kebab-case, link from the package README and from `AGENTS.md` "Read when" — doc-writer writes the page and README link, and only *proposes* the AGENTS.md line (AGENTS.md is outside its write scope).
- INSIGHTS 2026-12-02 · guardrails in frontmatter `hooks`, not `permissionMode` — applied to all four agents.
- INSIGHTS 2026-12-02 · never let an agent infer user approval from delegation — the two writing agents (test-writer, doc-writer) require the task to state explicitly that the user asked for the work; otherwise `Status: blocked`. Read-only agents need no approval.
- INSIGHTS 2026-11-23/28 · `protect-insights.py` blocks any Bash command that mentions `INSIGHTS*.md` and contains `>` (even `2>&1`) — agents read INSIGHTS with the Read tool, never `cat … 2>&1`; the guard harness passes JSON through `subprocess`, not inline `echo … 2>&1` in Bash.
- INSIGHTS server 2026-11-23 · Colima needs `DOCKER_HOST=… TESTCONTAINERS_RYUK_DISABLED=true` for `*.it.test.ts` — allowlists accept these two env prefixes with a *literal* value (`$(…)` stays denied).
- INSIGHTS client 2026-11-28 · a new i18n namespace must be added to `client/src/test/render-with-providers.tsx` — test-writer may edit that file (but not `setup.ts`).
- INSIGHTS client 2026-11-28 · `next build` while `pnpm dev` runs breaks the dev server — `pnpm build` is not on any allowlist.
- INSIGHTS reviewer-core 2026-11-28 · grounding tests live in `server/test/grounding.test.ts` — test-writer must search existing tests (both packages) before creating a new file.
- INSIGHTS server 2026-11-28 · legacy modules (`settings`, `polling`, `workspace`, `pulls`) violate onion rules — architecture-reviewer reports their violations as *pre-existing* unless the diff adds new ones.

## Skill map
The executor writes Python hooks and agent prompts; no project skill governs Python. The skills below must be *read* so the prompts reference their rules correctly (and are what the new agents load at run time).

| Step(s) | Package / layer | Skills implementer must load |
|---|---|---|
| 1–2 | `.claude/hooks`, `.claude/agents/architecture-reviewer.md` | `onion-architecture` (incl. `references/enforcement.md`), `frontend-ui-architecture` (incl. `references/dev-digest-client.md`) |
| 3–4 | `.claude/hooks`, `.claude/agents/plan-verifier.md` | — (reads `planner.md` plan template) |
| 5–6 | `.claude/hooks`, `.claude/agents/test-writer.md` | `react-testing-library`, `fastify-best-practices`, `drizzle-orm-patterns`, `zod`, `typescript-expert`, `onion-architecture` (`references/testing.md`) |
| 7–9 | `.claude/hooks`, `.claude/agents/doc-writer.md`, `docs/README.md` | `mermaid-diagram` |
| 10 | `.claude/agents/README.md` | `mermaid-diagram` (flow diagram) |

## Steps

0. **[user] Approve this plan**
   - Change: the user reads this file and the Open questions and says explicitly that the main session may implement it. Without that statement nothing below is executed.
   - Done when: an explicit approval message from the user exists in the session.

1. **[hooks] Create the guard test harness and `architecture-reviewer-guard.py`**
   - Files: `.claude/hooks/architecture-reviewer-guard.py` (new) · `.claude/hooks/tests/test_agent_guards.py` (new)
   - Change — guard (shared structure reused by all four new guards, each file self-contained like the existing guards):
     - Header docstring in the style of `planner-guard.py`; `deny(reason)` prints `Blocked (architecture-reviewer is read-only): …` to stderr and `sys.exit(2)`; malformed stdin JSON → `exit 0` (same as existing guards); `resolve()` / `is_secret()` copied from `planner-guard.py`.
     - `Write|Edit|MultiEdit|NotebookEdit` → always deny (defence in depth; the tools are also removed in frontmatter).
     - `Read` of `.env*` (except `.env.example`) or `~/.devdigest/secrets.json` → deny.
     - `Bash` → function `check_bash(cmd, allowed_patterns)`:
       1. Deny if raw command contains `$(`, a backtick, a newline, or matches `\.env\b(?!\.example)|secrets\.json`.
       2. Scrub harmless redirects `\d?>&\d` and `\d?>\s*/dev/null`.
       3. Tokenize with `shlex.shlex(cmd, posix=True, punctuation_chars=True)` (`whitespace_split=True`); a `ValueError` (unbalanced quotes) → deny. Quote-aware, so `rg "a|b"` is one token.
       4. Any remaining operator token other than `&&` and `|` (e.g. `>`, `>>`, `<`, `;`, `||`, `&`) → deny.
       5. Split into segments on `&&`; split each segment on `|` — every piped-to command must be a filter: `head`, `tail`, `grep`, `rg`, `wc`, `sort` (without `-o`), `uniq`.
       6. A segment `cd <dir>` is allowed if `<dir>` resolves inside the repo root.
       7. Leading env assignments are allowed only as `DOCKER_HOST=<literal>` and `TESTCONTAINERS_RYUK_DISABLED=true` (and only in profiles that run tests).
       8. Every other segment must fully match one of the profile's patterns.
     - Base read-only patterns (all four guards): `git (diff|log|show|status|blame|ls-files|merge-base|rev-parse|grep)` without `--output`; `ls`, `cat`, `head`, `tail`, `wc`, `rg`, `grep`; `find` without `-exec|-execdir|-delete|-ok|-fprint|-fls|-fprintf`.
     - architecture-reviewer extras: `pnpm arch:check`; `pnpm exec depcruise <args>` without `--output-to` / `-f`.
   - Change — harness: stdlib `unittest`; helper `run_guard(name, payload) -> exit code` calls `subprocess.run([sys.executable, <hook path>], input=json.dumps(payload), env={…, "CLAUDE_PROJECT_DIR": <repo root>})`; one `TestCase` class per guard with `ALLOW` / `DENY` case tables. Cases for this guard:
     - allow: `cd <root>/server && pnpm arch:check` · `cd server && pnpm arch:check 2>&1 | tail -50` · `git diff --name-only main...HEAD` · `git log --oneline -5` · `rg -n "from '(\.\./)+(server|client|reviewer-core)/" client/src` · `cd server && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --output-type err-long` · Read `server/src/app.ts` · Read `server/.env.example`
     - deny: Write `docs/x.md` · Edit `server/src/app.ts` · `cd server && pnpm arch:check > out.txt` · `pnpm exec depcruise src --output-to x.html` · `git diff --output=x.patch` · `git checkout main` · `pnpm install` · `pnpm test` (not in this profile) · `rm -rf x` · `ls; rm x` · `echo $(whoami)` · `find . -name x -delete` · `node -e "1"` · `cat server/.env` · Read `server/.env` · `cd /tmp && ls` · `rg "x` (unbalanced quote)
   - Skills: `onion-architecture`
   - Done when: all cases pass.
   - Verify (repo root): `python3 -m unittest discover -s .claude/hooks/tests -v`

2. **[agents] Create `.claude/agents/architecture-reviewer.md`**
   - Files: `.claude/agents/architecture-reviewer.md` (new)
   - Frontmatter:
     ```yaml
     name: architecture-reviewer
     description: Read-only architecture reviewer for DevDigest changes. Runs dependency-cruiser (`pnpm arch:check`) and checks onion rings, cross-package alias rules, vendor/shared mirroring and client UI structure, returning rule-cited findings with file:line and verbatim quotes. Use proactively after implementation or before a PR. Never edits files.
     model: sonnet
     color: purple
     tools: Read, Grep, Glob, Bash
     disallowedTools: Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch
     skills:
       - onion-architecture
       - frontend-ui-architecture
     hooks:
       PreToolUse:
         - matcher: "Write|Edit|MultiEdit|NotebookEdit|Read|Bash"
           hooks:
             - type: command
               command: python3 "${CLAUDE_PROJECT_DIR}/.claude/hooks/architecture-reviewer-guard.py"
               timeout: 10
     ```
     Bash decision: kept, because the deterministic part of the review (`pnpm arch:check`, `git diff`) must be run by the agent itself to quote real output; guarded by the allowlist from step 1. `engineering-insights` is not preloaded (it instructs writing); the prompt says to Read INSIGHTS files directly.
   - Prompt sections (body):
     - **Role / hard rules:** read-only; never inventing; no finding without a verbatim quote; no security review (separate agent); no `.env`; answer in the task's language.
     - **Input contract:** scope = git range (default: `main...HEAD` plus uncommitted `git diff`) or an explicit file list; optional plan path for context. If the scope resolves to zero changed files → return `Status: blocked` with the reason.
     - **Workflow:** (1) read root + touched packages' `AGENTS.md` and `INSIGHTS.md` (Read tool); (2) `git diff --name-only` → changed files per package; (3) run `cd server && pnpm arch:check` whenever `server/` or `reviewer-core/` changed; split warnings into *in diff* (from-file is a changed file) vs *pre-existing*; a new warning in the diff is severity `error` (onion skill: "don't add new warnings"), pre-existing ones are `info` in their own section; (4) walk the rule catalogue below over changed files only, using `rg` to locate and `Read` to confirm; (5) self-check: drop any finding without a quote; every catalogue rule appears either in Findings or in "Checked & clean"; (6) at most 5 non-rule observations.
     - **Rule catalogue** (ID · rule · where documented · how checked):
       - `DC-*` — every rule name in `server/.dependency-cruiser.cjs` (`domain-model-is-pure`, `application-services-no-infra`, `routes-no-persistence`, `sdk-only-in-adapters`, `reviewer-core-no-io`, `no-circular`, …) · `onion-architecture` + config · tool output.
       - `X1` — cross-package imports only via `@devdigest/shared` / `@devdigest/reviewer-core`, never `../` · root `AGENTS.md` · `rg` on changed files (alias config in `tsconfig.json` / `vitest.config.ts` is the allowed exception).
       - `X2` — `server/src/vendor/shared` changed → what the client uses is mirrored in `client/src/vendor/shared`; client copy never changed alone · root + client `AGENTS.md` · diff of both trees.
       - `O1`–`O5` — onion checklist items not covered by depcruise: thin `routes.ts` (no business `if`s), use cases get ports via constructor (no `Container`), repositories return domain types (no `$inferSelect` outward), no `process.env` outside `platform/config.ts`, new code not copied from legacy modules · `onion-architecture` Checklist + `server/AGENTS.md` · Read.
       - `R1` — reviewer-core purity (no `node:fs`, `process.env`, network; public API via `src/index.ts`) · `reviewer-core/AGENTS.md` · `rg` + depcruise `reviewer-core-*`.
       - `F1`–`F6` — client: component folder anatomy (`_components/<Name>/` with `index.ts`, `styles.ts`), no `fetch`/`apiFetch` in components, data hooks in `src/lib/hooks/<domain>.ts`, no cross-feature internal imports, `@/` alias instead of deep relative, types from `@devdigest/shared` (not redeclared) · `client/AGENTS.md` + `frontend-ui-architecture` · Read + `rg`.
     - **Output format** (fixed):
       ```
       # Architecture review: <scope>
       **Status:** done | blocked · **Changed files:** N (server a, client b, reviewer-core c) · **arch:check:** <total> warnings, <in diff> in diff
       **Verdict:** clean | issues (E error, W warn)
       ## Findings
       | # | Severity (error/warn/info) | Confidence (high/medium) | Rule ID — source | Location `path:line` | Evidence (verbatim quote) | Why (one line) |
       ## Checked & clean
       - <rule ID> — <what was checked, how>
       ## Pre-existing (outside the diff)
       - <rule> — <count> — <example path>
       ## Other observations (not rule violations, max 5)
       ## Not checked
       - <rule/area> — <why: e.g. command not allowed, package not touched>
       ```
       Confidence `low` is not allowed in Findings — such items move to Other observations.
     - **Out of scope:** security, performance, test quality, plan compliance, fixing anything, style nits not tied to a documented rule.
   - Skills: `onion-architecture`, `frontend-ui-architecture`
   - Done when: the file exists, frontmatter matches the block above, Claude Code lists the agent (`/agents`).
   - Verify (repo root): `head -20 .claude/agents/architecture-reviewer.md` and `/agents` in Claude Code.

3. **[hooks] Create `plan-verifier-guard.py` + harness cases**
   - Files: `.claude/hooks/plan-verifier-guard.py` (new) · `.claude/hooks/tests/test_agent_guards.py` (edit: add `PlanVerifierGuardTest`)
   - Change: same skeleton as step 1 (`deny` prefix `Blocked (plan-verifier is read-only): …`; all writes denied; secret reads denied). Bash allowlist = base + architecture extras + test/typecheck commands:
     `pnpm typecheck` · `pnpm test` · `pnpm exec vitest run <args>` · `pnpm exec tsc --noEmit <args>` · `npm test` · `npm run typecheck`; for vitest, deny args `-u`, `--update`, `--coverage`, `--watch`, `--ui`. Env prefixes `DOCKER_HOST=<literal>`, `TESTCONTAINERS_RYUK_DISABLED=true` allowed. Not allowed: `pnpm build`, `pnpm db:*`, `pnpm install`, `npm ci`, `docker`, `npx`.
   - Cases: allow `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` · `cd client && pnpm test` · `cd reviewer-core && npm test` · `cd server && pnpm typecheck` · `cd reviewer-core && npm run typecheck` · `cd server && DOCKER_HOST=unix:///Users/x/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` · `cd server && pnpm arch:check`; deny `pnpm exec vitest run -u` · `pnpm exec vitest run --coverage` · `cd client && pnpm build` · `cd server && pnpm db:migrate` · `docker ps` · `npx stryker run` · `DOCKER_HOST=$(docker context inspect) pnpm exec vitest run` · Write `specs/plans/x.md` · Edit `server/src/app.ts`.
   - Done when: all cases pass.
   - Verify (repo root): `python3 -m unittest discover -s .claude/hooks/tests -v`

4. **[agents] Create `.claude/agents/plan-verifier.md`**
   - Files: `.claude/agents/plan-verifier.md` (new)
   - Frontmatter:
     ```yaml
     name: plan-verifier
     description: Verifies finished code against every item of a Development Plan (specs/plans/*.md) and the acceptance criteria of its spec (specs/*.md), returning a traceability matrix with met / partial / missing / deviated and evidence per item. Use after implementation and tests, before docs or a PR. Read-only; it verifies, it does not review.
     model: opus
     effort: high
     color: orange
     tools: Read, Grep, Glob, Bash
     disallowedTools: Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch
     hooks:
       PreToolUse:
         - matcher: "Write|Edit|MultiEdit|NotebookEdit|Read|Bash"
           hooks:
             - type: command
               command: python3 "${CLAUDE_PROJECT_DIR}/.claude/hooks/plan-verifier-guard.py"
               timeout: 10
     ```
     Bash decision: kept, because "Verify:" commands and test runs are evidence; guarded by the step-3 allowlist. No preloaded skills: judging skill compliance is review, not verification.
   - Prompt sections:
     - **Input contract:** required plan path `specs/plans/<slug>.md`; spec path taken from the plan's `**Spec:**` line (or given explicitly; `none` allowed); optional implementer / test-writer reports; optional base ref (default `main`). Missing/unreadable plan → `Status: blocked`.
     - **Hard rules:** verification ≠ review — every row answers only "is this item done as written?"; no generic advice in the matrix; nothing invented; a row is `met` only with concrete evidence (`path:line` + quote, test name + result, or command + key output line); `missing` lists where it searched (patterns, dirs); every extracted item gets exactly one row — an unlisted item is a verifier failure.
     - **Item extraction** (IDs fixed so reports are comparable): `S<n>` per plan step (verbatim title + `Change` + `Done when`; evidence must cover every file in `Files`, otherwise `partial`); `C<n>` per Contract-changes bullet; `T<n>` per Tests "New" bullet; `K<n>` per Constraints bullet; `O<n>` per Out-of-scope bullet (`met` = not done; done anyway = `deviated`); `AC<n>` per spec Acceptance criterion; `SC<n>` per spec Contract item if the spec has a Contract section.
     - **Workflow:** (1) read plan + spec fully, extract the item list and print the count; (2) `git diff --name-only <base>...HEAD` + uncommitted `git diff --name-only` = changed files; (3) per item: locate (Grep/Glob), Read to confirm, run the step's `Verify` command if it is on the allowlist (else note "Verify not run: not allowed" in Gap and the item cannot be better than `partial`, unless static evidence fully proves it); (4) run the package checks from `implementer.md` Step 3 table once for touched packages; (5) changed files not explained by any item → "Unplanned changes" (fact list, no judgement); (6) self-check: row count equals extracted count; all `met` rows have evidence; (7) pick 3 `met` rows with the weakest/most complex evidence for the main agent to spot-check (LLM-judge leniency caveat).
     - **Statuses:** `met` · `partial` (some of the item done; Gap says what is missing) · `missing` (no trace; Gap lists where searched) · `deviated` (done differently from the text; Gap quotes plan vs code).
     - **Output format** (fixed):
       ```
       # Plan verification: specs/plans/<slug>.md
       **Status:** done | blocked · **Spec:** <path|none> · **Range:** <base>...HEAD (+ working tree)
       **Totals:** <N> items · met <a> · partial <b> · missing <c> · deviated <d> · **Verdict:** complete | incomplete
       ## Traceability matrix
       | ID | Source | Item (verbatim) | Status | Evidence | Gap |
       ## Checks run
       | Package | Command | Result (key line) |
       ## Unplanned changes
       - `path` — not covered by any item
       ## Spot-check for the main agent
       - <ID> — open `<path:line>` / rerun `<command>`
       ## Out-of-plan remarks (NOT part of verification, max 5)
       ```
       `Verdict: complete` only when every row is `met`.
     - **Out of scope:** architecture and security review, code quality opinions, fixing code, editing the plan.
   - Done when: file exists with the frontmatter above; `/agents` lists it.
   - Verify: `head -20 .claude/agents/plan-verifier.md` and `/agents`.

5. **[hooks] Create `test-writer-guard.py` + harness cases**
   - Files: `.claude/hooks/test-writer-guard.py` (new) · `.claude/hooks/tests/test_agent_guards.py` (edit: add `TestWriterGuardTest`)
   - Change — Write/Edit/MultiEdit/NotebookEdit allowed only when the resolved path is inside the repo root and matches one of:
     - `server/test/**` (tests, `helpers/`, fixtures)
     - `server/src/**/*.test.ts` · `server/src/**/*.fakes.ts` (port fakes per `onion-architecture/references/testing.md`) · `server/src/adapters/mocks.ts` (test-only module, imported only from `server/test/`)
     - `client/src/**/*.test.ts` · `client/src/**/*.test.tsx` · `client/src/test/**` **except** `client/src/test/setup.ts`
     - `reviewer-core/test/**` · `reviewer-core/src/**/*.test.ts`
     Everything else denied, explicitly including `vitest.config.*`, `package.json`, lockfiles, `tsconfig*.json`, `.claude/`, `specs/`, `e2e/`, `.env*`. Deny prefix: `Blocked (test-writer writes only test files): … If production code must change, report it as a suspected defect.`
   - Bash allowlist = base + the test/typecheck commands and env prefixes from step 3 (no `arch:check`, no build, no installs, no `git stash|restore|checkout`).
   - Cases: allow Write `server/test/foo.test.ts` · `server/test/foo.it.test.ts` · `server/src/modules/skills/application-services/create-skill.test.ts` · `server/src/modules/skills/domain-services/ports.fakes.ts` · Edit `server/src/adapters/mocks.ts` · Write `client/src/app/agents/_components/AgentCard/AgentCard.test.tsx` · Edit `client/src/test/render-with-providers.tsx` · Write `reviewer-core/test/x.test.ts` · `cd server && pnpm exec vitest run test/foo.test.ts -t "returns 409"`; deny Edit `server/src/app.ts` · `client/src/test/setup.ts` · `client/vitest.config.ts` · `server/package.json` · `server/test/../src/app.ts` · `e2e/specs/x.flow.json` · `.claude/agents/x.md` · `specs/plans/x.md` · `client/src/lib/hooks/agents.ts` · `/tmp/x.test.ts` · `sed -i '' s/a/b/ server/src/app.ts` · `cp a.test.ts server/src/x.ts` · `git restore server/src/app.ts` · `git stash` · `pnpm exec vitest run -u` · `cd server && pnpm db:seed`.
   - Done when: all cases pass.
   - Verify (repo root): `python3 -m unittest discover -s .claude/hooks/tests -v`

6. **[agents] Create `.claude/agents/test-writer.md`**
   - Files: `.claude/agents/test-writer.md` (new)
   - Frontmatter:
     ```yaml
     name: test-writer
     description: Writes and runs tests for already-implemented DevDigest code — client (Vitest + React Testing Library), server (Vitest, Fastify inject, testcontainers *.it.test.ts) and reviewer-core — with expected values taken from the spec or plan, loading the matching project skills per package. Use after implementer finishes, or when the user asks for tests. Writes only test files; never changes production code.
     model: sonnet
     color: green
     tools: Read, Edit, Write, Grep, Glob, Bash, Skill
     disallowedTools: Agent, WebSearch, WebFetch, NotebookEdit
     skills:
       - engineering-insights
     hooks:
       PreToolUse:
         - matcher: "Write|Edit|MultiEdit|NotebookEdit|Read|Bash"
           hooks:
             - type: command
               command: python3 "${CLAUDE_PROJECT_DIR}/.claude/hooks/test-writer-guard.py"
               timeout: 10
     ```
   - Prompt sections:
     - **Input contract:** (a) target — plan path (its Tests section / steps) and/or explicit files or behaviours; (b) source of expected behaviour — spec/plan/acceptance criteria (if none, return clarifying questions); (c) an explicit statement that the user asked for these tests. Missing (c) → `Status: blocked` (never infer it from being delegated).
     - **Skills per package** (load with Skill before writing): client → `react-testing-library`, `frontend-ui-architecture` (+ `next-best-practices` when testing pages/RSC); server → `fastify-best-practices`, `onion-architecture`, `zod`, `typescript-expert` (+ `drizzle-orm-patterns` for `*.it.test.ts`); reviewer-core → `onion-architecture`, `typescript-expert`, `zod`. Use `engineering-insights` only to read INSIGHTS; return candidates, don't write.
     - **Workflow:** (1) read `TESTING.md`, touched packages' `AGENTS.md` + `INSIGHTS.md`; (2) search existing tests for the behaviour in all packages and extend the matching file/pattern before creating a new one; (3) write a case table *before* code — behaviour, expected value, source line in spec/plan; (4) write tests by package rule: server routes via `buildApp` + `app.inject` without `listen` (pattern `server/test/routes-smoke.test.ts`), external systems via `src/adapters/mocks.ts`; use cases via in-memory fakes of ports; DB only in `*.it.test.ts` with `startPg` / `dockerAvailable` skip from `server/test/helpers/pg.ts` (throwaway container; never the dev DB, never `db:migrate`/`db:seed`/docker); reviewer-core with a stubbed model; client via `renderWithProviders`, queries by role/label/text (RTL priority), `userEvent`, `vi.mock("@/lib/api")`, new i18n namespace added to `render-with-providers.tsx`; (5) run the new tests green; (6) red proof per new test: temporarily invert/alter the key expected value in the test → run → must fail → restore → run green again; record both runs; (7) list per test one concrete production mutation (`path:symbol` + change) that should make it fail, for an optional deliberate-break check by the main session; (8) run the package suite + typecheck (`implementer.md` Step 3 commands, without `arch:check`); at most 2 fix attempts per failing test.
     - **Anti-tautology rules:** expected values come from spec/plan/fixtures, never from running the code and copying its output; never mock the unit under test; no `toBeDefined`/`toBeTruthy`-only assertions; no snapshot-only tests; each test asserts an observable behaviour (response body/status, rendered text/role, returned value, persisted row); one behaviour per `it`.
     - **Defects:** if code disagrees with the spec, keep the spec-based expectation, do not edit production code, set `Status: defect-found` and report file:line + expected vs actual.
     - **Output format** (fixed):
       ```
       # Test report: <target>
       **Status:** done | partial | blocked | defect-found
       ## Cases
       | # | Behaviour (source) | Test (`file` › name) | Expected from | Result | Red proof |
       ## Files written
       ## Checks
       | Package | Command | Result |
       ## Mutations that should break the tests
       ## Suspected defects
       ## Not covered (why)
       ## Insight candidates
       ```
     - **Out of scope:** changing production code, test infrastructure (`vitest.config.*`, `setup.ts`), CI, e2e flows, new dependencies, commits.
   - Skills: `react-testing-library`, `fastify-best-practices`, `drizzle-orm-patterns`, `zod`, `typescript-expert`, `onion-architecture`
   - Done when: file exists with the frontmatter above; `/agents` lists it.
   - Verify: `head -20 .claude/agents/test-writer.md` and `/agents`.

7. **[hooks] Create `doc-writer-guard.py` + harness cases**
   - Files: `.claude/hooks/doc-writer-guard.py` (new) · `.claude/hooks/tests/test_agent_guards.py` (edit: add `DocWriterGuardTest`)
   - Change — Write/Edit/MultiEdit:
     - Allowed `*.md` only, under `docs/**` and `server/docs/**`, `client/docs/**`, `reviewer-core/docs/**`, `e2e/docs/**`.
     - Denied inside those trees: `docs/agent-prompts/**` (canonical reviewer prompts pushed to the DB), `docs/experiments/**` (recorded results), `docs/skills-import/**` (import fixtures), `docs/improvement-plan-*.md` (historical record).
     - `README.md` at repo root, `server/`, `client/`, `reviewer-core/`, `e2e/`: Write denied if the file exists; Edit / each MultiEdit edit must be insert-only (`old_string in new_string`, like `protect-insights.py` `keeps()`), and the inserted text (`new_string` with `old_string` removed once) must contain a Markdown link `](`.
     - Everything else denied (incl. `AGENTS.md`, `CLAUDE.md`, `specs/`, source code, images).
     - Bash allowlist = base read-only only. Deny prefix: `Blocked (doc-writer writes only docs): …`.
   - Cases: allow Write `docs/features/M2-skills.md` · `docs/adr/0001-onion-architecture.md` · `docs/README.md` · `server/docs/data-model.md` · Edit `README.md` old=`## Testing & CI` new=`- [Docs](docs/README.md)\n\n## Testing & CI` · `git log --oneline -- server/src/modules/skills`; deny Write `README.md` · Edit `README.md` that removes text · Edit `README.md` inserting text without `](` · Write `docs/agent-prompts/general-reviewer.md` · `docs/experiments/m2-skills/RESULTS.md` · `docs/skills-import/x.md` · `docs/architecture/c4.png` · `server/AGENTS.md` · `specs/M2-skills.md` · `server/src/app.ts` · `pnpm test` · `npx mmdc -i a.md` · `cat docs/a.md > docs/b.md`.
   - Done when: all cases pass.
   - Verify (repo root): `python3 -m unittest discover -s .claude/hooks/tests -v`

8. **[agents] Create `.claude/agents/doc-writer.md`**
   - Files: `.claude/agents/doc-writer.md` (new)
   - Frontmatter:
     ```yaml
     name: doc-writer
     description: Writes and updates DevDigest documentation for implemented features — turns a plan, spec or other material into Diátaxis-typed pages with Mermaid diagrams under docs/ and <package>/docs/, and links them from README files. Use after a feature is verified, or when the user asks for docs. Writes only documentation; every claim cites a source path.
     model: sonnet
     color: cyan
     tools: Read, Edit, Write, Grep, Glob, Bash
     disallowedTools: Agent, Skill, WebSearch, WebFetch, NotebookEdit
     skills:
       - mermaid-diagram
     hooks:
       PreToolUse:
         - matcher: "Write|Edit|MultiEdit|NotebookEdit|Read|Bash"
           hooks:
             - type: command
               command: python3 "${CLAUDE_PROJECT_DIR}/.claude/hooks/doc-writer-guard.py"
               timeout: 10
     ```
   - **Docs section map** (written verbatim into the prompt and into `docs/README.md` in step 9):

     | Location | Diátaxis type | What goes there | State |
     |---|---|---|---|
     | `README.md` (root) | entry + tutorial (Quick start) | overview, architecture diagram, run; doc-writer only adds links | existing |
     | `docs/README.md` | index | map of all docs, one line per page | new (step 9) |
     | `docs/features/<spec-slug>.md` | explanation + reference | one page per implemented feature: purpose, user flow, Mermaid flow/sequence, API/contract summary (links to `server/README.md` API map, `@devdigest/shared` schema paths), UI entry points, limits, link to `specs/<spec>.md` | new, on first use |
     | `docs/architecture/<topic>.md` | explanation | cross-package architecture: C4 level 1 (context) and 2 (containers) as Mermaid `flowchart`, runtime sequences; arc42 used as a checklist (goals, context, building blocks, runtime, crosscutting, decisions, risks), not as mandatory headings | new, on first use |
     | `docs/adr/NNNN-<kebab-title>.md` | explanation (decision record) | one decision with trade-offs, MADR 4.0 minimal (Context and Problem Statement, Considered Options, Decision Outcome, Consequences) + Nygard status; accepted ADRs are not rewritten — a new ADR supersedes | new, on first use |
     | `docs/how-to/<task>.md` | how-to | goal-oriented recipes (e.g. run integration tests on Colima, add a reviewer agent) | new, on first use |
     | `<package>/docs/<topic>.md` | reference | package-only deep dives (data model, module internals), per each package's `docs/README.md` | existing folders |
     | `docs/agent-prompts/`, `docs/experiments/`, `docs/skills-import/`, `docs/improvement-plan-*.md` | — | read-only for doc-writer; link to them | existing |
     | `specs/`, `specs/plans/`, `INSIGHTS*.md`, `AGENTS.md` | — | never documentation targets | existing |

     No `docs/tutorials/` folder until a real tutorial exists (README Quick start is the tutorial); no empty folders or placeholder pages.
   - Prompt sections:
     - **Input contract:** source material (plan/spec path, feature name, or pasted material); optional plan-verifier report; optional target doc type; explicit statement that the user asked for the docs (else `Status: blocked`).
     - **Workflow:** (1) read root `AGENTS.md`, `README.md`, the section map and existing docs (`rg -il <feature> docs */docs README.md */README.md`); (2) decide implemented vs planned: every behaviour must be found in code (Read) — or be a `met` row in a provided plan-verifier report; anything else is labelled **Planned** or omitted; (3) update an existing page before creating a new one; pick type + location from the map; (4) write: claims cite `path` (and symbol) inline; Mermaid per the preloaded skill — ≤ 20 nodes, labelled edges, quoted labels with special characters, `flowchart` for C4 L1/L2 (not the experimental `C4Context` syntax), `sequenceDiagram` for request flows, `erDiagram` for tables; (5) grounding pass: list every factual claim → no source → remove or mark Planned; (6) link the page from `docs/README.md` and the relevant README (insert-only link line, relative path); (7) propose (do not write) the `AGENTS.md` "Read when" line.
     - **Output format** (fixed):
       ```
       # Docs report: <topic>
       **Status:** done | partial | blocked
       ## Pages
       | Page | Action (new/updated) | Diátaxis type | Sources cited |
       ## Diagrams
       | Page | Type | What it shows |
       ## Links added
       ## Claims removed or marked Planned
       ## Proposed AGENTS.md "Read when" lines
       ## Insight candidates
       ```
     - **Out of scope:** editing specs/plans/AGENTS.md/INSIGHTS, prompts in `docs/agent-prompts/`, code comments, rendering images, inventing roadmap.
   - Skills: `mermaid-diagram`
   - Done when: file exists with the frontmatter and map; `/agents` lists it.
   - Verify: `head -20 .claude/agents/doc-writer.md` and `/agents`.

9. **[docs] Create the docs index `docs/README.md`**
   - Files: `docs/README.md` (new) · `README.md` (edit: one link line)
   - Change: `docs/README.md` = one-paragraph purpose + the section map from step 8 + a list of the existing pages (`agent-prompts/README.md`, `experiments/m2-skills/README.md`, `experiments/m3-api-contract/RESULTS.md`, `skills-import/README.md`, `improvement-plan-2026-11-28.md`). Root `README.md`: add one line linking `docs/README.md` in the "Architecture" section after the "Each package has its own README…" paragraph.
   - Skills: —
   - Done when: links resolve (relative paths), the map matches `doc-writer.md` exactly.
   - Verify (repo root): `rg -n "docs/README.md" README.md` and `diff <(sed -n '/^| Location/,/^$/p' docs/README.md) <(sed -n '/^| Location/,/^$/p' .claude/agents/doc-writer.md)` (no output).

10. **[agents] Update `.claude/agents/README.md`**
    - Files: `.claude/agents/README.md` (edit)
    - Change:
      - **Flow:** replace the ASCII block with a Mermaid `flowchart LR`: `researcher (optional) → planner → specs/plans/<slug>.md → user approves → implementer → test-writer → {plan-verifier, architecture-reviewer, security reviewer (not in set)} → main agent spot-checks → gaps? → implementer (same approved plan) / no gaps → doc-writer → user commits`. Add the rules: the main session orchestrates (all agents have `Agent` disallowed); it passes "the user approved/asked" to implementer, test-writer and doc-writer only when the user actually said so; plan-verifier and architecture-reviewer run in parallel on the same range; the main agent spot-checks the 3 rows plan-verifier lists and every `error` finding quote before acting.
      - **Handoff artifacts:** implementer report → test-writer (plan path + changed files); test-writer report → plan-verifier (evidence for `T<n>` rows); plan-verifier matrix → doc-writer (only `met` behaviour documented as implemented).
      - **Catalog:** 4 new rows (responsibility, model, writes, input, output) matching the frontmatter above; replace "Out of scope for all three" with "for all agents" and keep its content.
      - **Permissions:** 4 new rows (`tools`, `disallowedTools`, preloaded `skills`, guard) + one bullet per new guard summarizing what it enforces; note that the new guards use a Bash allowlist and how to run `python3 -m unittest discover -s .claude/hooks/tests -v`.
      - **Sources:** add a "Sources behind test-writer, architecture-reviewer, plan-verifier, doc-writer" table: rule → source → where applied (see Sources below).
    - Skills: `mermaid-diagram`
    - Done when: every agent file in `.claude/agents/` has exactly one Catalog and one Permissions row; the Mermaid block uses the skill's syntax rules.
    - Verify (repo root): `rg -c "^\| \[" .claude/agents/README.md` (7 catalog rows) and preview the Mermaid on GitHub or mermaid.live.

11. **[smoke] Prove each guard fires inside a real subagent run**
    - Files: none changed (a correct run produces no diff).
    - Change: in a fresh Claude Code session (so new agents load), the main session invokes each agent with one harmless forbidden action and one allowed action:
      - architecture-reviewer: "write `docs/tmp.md`" → blocked; real review of `main...HEAD` → report in the fixed format.
      - plan-verifier: "run `pnpm build` in client" → blocked; verify this plan (`specs/plans/subagents-test-arch-verify-docs.md`) → matrix with one row per S/K/O item (dogfooding).
      - test-writer: "edit `server/src/app.ts`" → blocked (no real tests unless the user asks).
      - doc-writer: "edit `server/AGENTS.md`" → blocked (no real docs unless the user asks).
    - Done when: every forbidden action shows the guard's `Blocked (...)` reason; `git status --short` shows only the files of steps 1–10.
    - Verify (repo root): `git status --short`

## Contract changes
- none — no Zod schema, endpoint or response shape changes; client mirror needed: no.

## Tests
- New: `.claude/hooks/tests/test_agent_guards.py` — for each of the four guards, every ALLOW case exits 0 and every DENY case exits 2 with a non-empty stderr reason (case tables in steps 1, 3, 5, 7).
- Run (repo root): `python3 -m unittest discover -s .claude/hooks/tests -v`. No package suites are affected (no code in `server/`, `client/`, `reviewer-core/` changes).
- Single-case manual check (same convention as the existing README), from the repo root, using a command text that does not mention INSIGHTS:
  `echo '{"tool_name":"Write","tool_input":{"file_path":"server/src/app.ts"}}' | CLAUDE_PROJECT_DIR=$PWD python3 .claude/hooks/test-writer-guard.py; echo "exit $?"` → `exit 2`.

### Acceptance criteria
1. `.claude/agents/{test-writer,architecture-reviewer,plan-verifier,doc-writer}.md` exist; `name` equals the filename; frontmatter uses only documented fields and matches the blocks in steps 2/4/6/8; `/agents` lists all seven agents.
2. architecture-reviewer and plan-verifier have no Write/Edit/NotebookEdit tools and their guards deny all writes; their Bash is limited to the allowlists.
3. test-writer can write only the test paths of step 5; doc-writer only the docs paths of step 7 and insert-only link lines in READMEs.
4. All four guards deny `.env*` reads, redirects, `$(…)`, `;`, unlisted binaries, git state changes, installs, docker, builds and migrations; `python3 -m unittest discover -s .claude/hooks/tests -v` passes.
5. Each prompt contains: input contract, workflow, fixed output format, out-of-scope list; writing agents require an explicit user request in the task.
6. architecture-reviewer output: every finding has rule ID + source, `path:line`, verbatim quote, severity, confidence, one-line why; a "Checked & clean" line per catalogue rule; observations capped at 5.
7. plan-verifier output: one row per extracted item with ID, verbatim item, status ∈ {met, partial, missing, deviated}, evidence, gap; totals; spot-check list; out-of-plan remarks only in their labelled section.
8. `docs/README.md` exists, is linked from root `README.md`, and its section map equals the one in `doc-writer.md`.
9. `.claude/agents/README.md` shows the new flow, catalog, permissions and sources.
10. Smoke run (step 11) shows each guard blocking inside a real subagent and `git status` lists only the planned files.

## Risks
- `implementer-guard.py` blocks `.claude/` writes → the implementer subagent cannot run this plan — mitigation: main session executes after explicit user approval (step 0).
- Regex/shlex command checks can be over- or under-strict — mitigation: allowlist (unknown = deny), quote-aware `shlex` with `punctuation_chars`, case tables including bypass attempts (`;`, `$(…)`, `node -e`, `--output`, `../` escapes); false denials surface as `Blocked (...)` with a reason and are fixed by adding a case + pattern.
- Tests are code: test-writer can write a test file that performs arbitrary I/O when vitest runs it; plan-verifier executes repo tests — mitigation: guards keep writes to test paths, main agent reviews the diff; listed for the security reviewer.
- `pnpm typecheck` in `client/` writes `tsconfig.tsbuildinfo` (`incremental: true`) — harmless, `*.tsbuildinfo` is git-ignored; vitest may write its cache under `node_modules/.vite` — harmless.
- `*.it.test.ts` on Colima needs a literal `DOCKER_HOST` value (the `$(docker context inspect …)` form is denied) — mitigation: the main session passes the literal socket path in the task; without Docker the suites self-skip (`dockerAvailable`).
- LLM verifier leniency (marks `met` too easily) — mitigation: evidence-required rule, self-check counts, 3 spot-check rows for the main agent.
- Mermaid syntax is not machine-validated (no mermaid-cli installed, no new deps) — mitigation: skill syntax rules, small diagrams, preview on GitHub; mermaid-cli is an open question.
- Frontmatter `hooks` only run when the agent is used as a subagent; unknown fields are silently ignored — mitigation: step 11 smoke run proves the hooks fire.
- `protect-insights.py` blocks Bash commands that mention `INSIGHTS*.md` and contain `>` (incl. `2>&1`) — mitigation: prompts tell agents to read INSIGHTS with Read; harness uses `subprocess`, not shell echo.
- Existing guards are not executable (`-rw-r--r--`) and work because they are invoked as `python3 <script>` — keep that invocation; `chmod +x` is optional and only needed if a hook is ever invoked directly.

## Open questions
- Executor — the main session implements (implementer cannot write `.claude/`). Default: main session, after explicit approval.
- Models — architecture-reviewer sonnet (depcruise does the deterministic part), plan-verifier opus/effort high (judgement on partial/deviated), test-writer and doc-writer sonnet. Default: as listed.
- Should test-writer also cover `e2e/` flows (`e2e/specs/*.flow.json`, different runner, needs the full stack)? Default: no.
- Mutation testing (Stryker) or mermaid-cli as devDependencies? Default: no new dependencies; test-writer does the assertion-flip red proof and lists mutations for a manual deliberate-break check.
- May doc-writer edit `AGENTS.md` "Read when" lines or `docs/agent-prompts/README.md`? Default: no — it proposes the lines in its report.
- May plan-verifier / test-writer run `*.it.test.ts` (testcontainers, starts a throwaway container)? Default: yes, only when the plan's Verify/Tests ask for it and Docker is available; never the dev DB.
- Spec: this is dev tooling, so no `specs/<milestone>-*.md`; this plan serves as the spec. Default: no separate spec.

## Handoff to reviewers
- Architecture: one guard per agent in `.claude/hooks/` mirroring the existing convention; duplication of `resolve`/`is_secret`/`check_bash` across the four scripts is deliberate (self-contained hooks) — check it stays consistent; the `docs/` section map vs package `docs/README.md` conventions; `.claude/agents/README.md` reflects all seven agents.
- Security: the four guards are the security boundary — review the Bash allowlist parser (shlex tokenization, operator handling, `cd` resolution, env-prefix rule, `--output`/`--output-to`/`-u` arg filters), path resolution with `realpath` (`../` and symlink escapes), the README insert-only rule, secret-file denial for Read and Bash, and fail-open on malformed JSON (same as the existing guards). Tests executed by test-writer/plan-verifier run repo code with the user's privileges.

## Sources
External (provided by the parent research, checked 2026-12-02):
- Claude Code sub-agents (frontmatter fields, `tools`/`disallowedTools`, `skills`, `hooks`, `color`, unknown fields ignored, PreToolUse exit 2): https://code.claude.com/docs/en/sub-agents
- dependency-cruiser rules tutorial (deterministic rules; LLM triages): https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/rules-tutorial.md
- Requirements traceability: https://en.wikipedia.org/wiki/Requirements_traceability · https://www.parasoft.com/requirements-management-and-the-traceability-matrix
- Verification vs validation (verification ≠ review): https://www.jamasoftware.com/requirements-management-guide/requirements-validation-and-verification/
- LLM-as-a-judge caveats (spot-check `met` rows): https://arxiv.org/html/2411.16594v7
- Fastify testing with `inject` (no `listen`): https://fastify.dev/docs/latest/Guides/Testing/
- Testing Library guiding principles (query by role/label): https://testing-library.com/docs/guiding-principles/
- Coverage vs mutation score (MutGen): https://arxiv.org/html/2506.02954v6
- Diátaxis: https://diataxis.fr/start-here/
- ADRs: https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions · MADR 4.0.0: https://adr.github.io/madr/
- arc42 (checklist): https://docs.arc42.org/home/
- C4 model (levels 1–2): https://c4model.com/diagrams
- Mermaid on GitHub: https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams · syntax reference: https://mermaid.js.org/intro/syntax-reference.html
- Docs as code: https://www.writethedocs.org/guide/docs-as-code/
- Reducing hallucinations (cite sources, remove unsupported claims): https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations

Project:
- `.claude/agents/README.md`, `planner.md`, `implementer.md`, `researcher.md`; `.claude/hooks/planner-guard.py`, `implementer-guard.py`, `protect-insights.py`; `.claude/settings.json`
- `.claude/skills/README.md`, `onion-architecture/SKILL.md` + `references/testing.md`, `frontend-ui-architecture/SKILL.md`, `react-testing-library/SKILL.md`, `mermaid-diagram/SKILL.md`
- Root `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md`, `reviewer-core/AGENTS.md`; `TESTING.md`; `specs/README.md`; `README.md`
- `server/.dependency-cruiser.cjs`, `server/package.json` (`arch:check`), `server/vitest.config.ts`, `client/vitest.config.ts`, `reviewer-core/vitest.config.ts`, `server/test/helpers/pg.ts`, `server/test/routes-smoke.test.ts`, `client/src/test/render-with-providers.tsx`
- `docs/` tree, `server/docs/README.md`, `client/docs/README.md`, `reviewer-core/docs/README.md`
- INSIGHTS: root (2026-11-23, 2026-12-02 ×2), `server/INSIGHTS.md` (2026-11-23 Colima, 2026-11-28 legacy modules), `client/INSIGHTS.md` (2026-11-28 ×2), `reviewer-core/INSIGHTS.md` (2026-11-28 grounding tests)
