# Agents

Project subagents for Claude Code. Each `<name>.md` is one agent: YAML frontmatter (tools, model, hooks, preloaded skills) + system prompt.
This README is a map of the set — the full rules live in the agent files themselves.

## Flow

```mermaid
flowchart LR
  task([Task]) -.->|"optional facts"| R[researcher]
  task --> P[implementation-planner]
  task -.->|"no spec yet"| SC[spec-creator]
  SC <-.->|"missing facts, in parallel"| R
  SC <-->|"questions, proposals / answers"| SQ{"User answers, approves spec?"}
  SQ -->|"approved"| SP["spec SPEC-NN (optional)"]
  SP -.-> P
  P -->|"requirements check, questions, recommendations, mode"| Q{"User answers"}
  Q --> P
  R -.-> P
  P -->|"specs/plans/slug.md"| U{"User approves?"}
  U -->|"yes, multi-agent"| I["implementer, one run per work package"]
  U -->|"yes, single-agent"| SA["main session: all steps, tests and checks"]
  SA --> C
  I -->|"reports of all work packages"| G{"Main session gate: all steps reported, checks green?"}
  G -->|"no"| I
  G -->|"yes"| A[architecture-reviewer]
  G -->|"yes"| B["/code-review: bugs"]
  A -->|"findings"| F{"Real findings?"}
  B -->|"findings"| F
  F -->|"yes: fix run, then repeat the gate"| I
  F -->|"no"| V[plan-verifier]
  F -.->|"no, and the user asked for tests"| T[test-writer]
  T -.->|"defect found"| I
  T -.->|"test report"| V
  V -->|"matrix"| M{"Main session spot-checks: gaps?"}
  M -->|"gaps: fix run, then re-verify only those IDs"| I
  M -->|"no gaps"| D[doc-writer]
  D --> C([User commits])
```

- implementation-planner does not write specs. It works in two rounds: first a requirements check, which the main session relays to the user; the plan is written only after the user's answers come back (SendMessage to the same agent, or a new run with the check and the answers in the task).
- The user chooses the execution mode in round 1: **multi-agent** (the pipeline above) or **single-agent** (the main session executes the plan in one pass, no subagents).
- The main session orchestrates: every agent has `Agent` disallowed, so agents never call each other. The one exception is spec-creator, which may start `researcher` (several in parallel) to find missing facts.
- The main session tells implementer, test-writer and doc-writer that "the user approved / asked" only when the user actually said so — the agents refuse otherwise.
- spec-creator works in two phases. First it returns only blocking questions and writes nothing; the main session puts them to the user one at a time and sends all answers to the same agent with SendMessage. Then it writes the draft with the remaining questions (`Q<n>`) and proposals (`P<n>`) inline; the user's decisions on those go back the same way. The main session sets `Status: approved` in the spec only after the user approves it, and `superseded` on a spec that an approved newer one replaces.
- **How to run it.** The user starts spec-creator and implementation-planner by hand. [`/implement <plan>`](../skills/implement/SKILL.md) then runs everything after the plan approval: implementation, the review and fix loop (at most 3 rounds), and verification. test-writer is off by default to save tokens; `+tests` turns it on.
- **Work packages.** The plan splits the work into `WP-<n>` with the files each one owns. The main session starts one implementer per package, in parallel only where the plan says so. This keeps each context small: whole-feature runs reached 169–187k tokens, and re-reading that context was their main cost.
- **Gate after implementation** (main session, no agent): every step of every package is in a report, and typecheck, unit tests and `arch:check` are green for the touched packages. Only then start the reviews.
- **Review before tests.** architecture-reviewer (documented structure rules) and the built-in `/code-review` (correctness bugs) run in parallel on the same git range. Their fixes land before test-writer starts, so tests are not rewritten.
- **plan-verifier runs last**, because its matrix covers the tests too. After a fix it re-checks only the IDs that were open.
- `/pr-self-review` is not part of this flow: only the user can start it. It fits work done without the pipeline.
- Before acting on their reports the main agent spot-checks the 3 rows plan-verifier lists and the quote of every `error` finding.

Handoff artifacts: plan path + `WP-<n>` → implementer · implementer reports → gate and test-writer (plan path + changed files) · test-writer report → plan-verifier (evidence for `T<n>` rows) · plan-verifier matrix → doc-writer (only `met` behaviour is documented as implemented).

## Catalog

| Agent | Responsibility | Model | Writes | Input | Output |
|---|---|---|---|---|---|
| [researcher](researcher.md) | Answers a concrete question about the repo or external docs, with evidence | sonnet | nothing | a concrete question | report: TL;DR, findings + evidence, "not found" list (or clarifying questions) |
| [spec-creator](spec-creator.md) | Analyses the request, design sources and current UI for gaps, corner cases, module interactions and UX improvements; writes the spec with EARS criteria | opus, effort high | only draft `YYYY-MM-DD-<feature>.md` in `specs/` and `<package>/specs/` | feature request + design sources from the user (text, Figma export, existing code, repository); then the user's answers | phase 1: blocking questions; phase 2: draft spec with inline questions and proposals + short summary |
| [implementation-planner](implementation-planner.md) | Checks the requirements, asks about unclear ones, recommends improvements, then writes an Implementation Plan aligned with modules, skills, INSIGHTS and architecture rules; never writes specs | opus, effort high | only `specs/plans/*.md` | task + scope; reads `AGENTS.md`, `INSIGHTS*.md`, `specs/`, `.claude/skills/`, code | round 1: requirements check + questions + recommendations + execution mode; round 2: `specs/plans/<slug>.md` + short summary |
| [implementer](implementer.md) | Executes one work package of an approved plan (server / client / reviewer-core / mcp), loads that package's skills (max 3), runs existing checks | sonnet | code in the repo, except protected files (below) | path to `specs/plans/<slug>.md` + `WP-<n>` (or findings to fix) + explicit statement that the user approved it | code changes + Implementation report (status, steps, skills, checks, deviations, notes for reviewers, insight candidates) |
| [test-writer](test-writer.md) | Writes and runs tests for implemented code (client RTL, server inject / testcontainers, reviewer-core, mcp) with expected values from the spec; red proof per test | sonnet | only test files (below) | plan path and/or behaviours + spec source + explicit statement that the user asked | Test report: cases with source and red proof, checks, mutations, suspected defects |
| [plan-verifier](plan-verifier.md) | Checks finished code against every plan item and spec acceptance criterion — verification, not review | sonnet, effort high | nothing | path to `specs/plans/<slug>.md` (+ spec, optional reports, base ref) | traceability matrix (met / partial / missing / deviated / skipped + evidence), totals, checks, unplanned changes, 3 spot-check rows |
| [architecture-reviewer](architecture-reviewer.md) | Runs `pnpm arch:check` and checks onion rings, cross-package aliases, vendor/shared mirroring, client structure, mcp isolation; not bugs | sonnet | nothing | git range (default `main...HEAD` + working tree) or file list | rule-cited findings (rule, `path:line`, verbatim quote, severity, confidence), "checked & clean" per rule |
| [doc-writer](doc-writer.md) | Turns a plan / spec / material into Diátaxis pages with Mermaid diagrams, grounded in code | sonnet | only `*.md` in `docs/` and `<package>/docs/`, link lines in READMEs | source material (+ plan-verifier report) + explicit statement that the user asked | Docs report: pages, diagrams, links, claims marked Planned, proposed `AGENTS.md` lines |

Out of scope for all agents: security review (separate agent, not in this set), commits/pushes, writing `INSIGHTS.md` (the main session records insights; agents only propose candidates).

## Permissions

| Agent | `tools` | `disallowedTools` | Preloaded `skills` | Guard hook |
|---|---|---|---|---|
| researcher | Read, Grep, Glob, Bash, WebSearch, WebFetch | Write, Edit, NotebookEdit, Skill, Agent | — | — (read-only by prompt) |
| spec-creator | Read, Grep, Glob, Bash, Write, Edit, Agent (only `researcher`, by hook) | NotebookEdit, Skill, WebSearch, WebFetch | mermaid-diagram | [`spec-creator-guard.py`](../hooks/spec-creator-guard.py) |
| implementation-planner | Read, Grep, Glob, Bash, Write, Edit | NotebookEdit, Agent, Skill, WebSearch, WebFetch | engineering-insights, onion-architecture, frontend-ui-architecture | [`implementation-planner-guard.py`](../hooks/implementation-planner-guard.py) |
| implementer | Read, Edit, Write, Grep, Glob, Bash, Skill | Agent, WebSearch, WebFetch, NotebookEdit | engineering-insights (others loaded per work package via Skill) | [`implementer-guard.py`](../hooks/implementer-guard.py) |
| test-writer | Read, Edit, Write, Grep, Glob, Bash, Skill | Agent, WebSearch, WebFetch, NotebookEdit | engineering-insights (test skills loaded per package via Skill) | [`test-writer-guard.py`](../hooks/test-writer-guard.py) |
| plan-verifier | Read, Grep, Glob, Bash | Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch | — | [`plan-verifier-guard.py`](../hooks/plan-verifier-guard.py) |
| architecture-reviewer | Read, Grep, Glob, Bash | Write, Edit, NotebookEdit, Agent, Skill, WebSearch, WebFetch | onion-architecture, frontend-ui-architecture | [`architecture-reviewer-guard.py`](../hooks/architecture-reviewer-guard.py) |
| doc-writer | Read, Edit, Write, Grep, Glob, Bash | Agent, Skill, WebSearch, WebFetch, NotebookEdit | mermaid-diagram | [`doc-writer-guard.py`](../hooks/doc-writer-guard.py) |

What the guard hooks enforce (PreToolUse, `exit 2` = deny):

- **implementation-planner-guard** — Write/Edit only to `specs/plans/*.md`, so specs in `specs/*.md` stay read-only (paths resolved, `../` escapes denied); Bash read-only (no redirects, `rm`/`mv`/`cp`, git state changes, installs, docker, migrations); no reading `.env*` / `secrets.json`.
- The other six guards share [`agent_guard_lib.py`](../hooks/agent_guard_lib.py) and check Bash against an **allowlist** (anything unlisted is denied): commands are split quote-aware with `shlex` into `&&`-segments; pipes only into `head/tail/grep/rg/wc/sort/uniq`; `;`, `||`, `&`, redirects (except `2>&1`, `>/dev/null`), `$VAR`, `$(…)`, backticks, multi-line commands and `cd` outside the repo are denied; all deny `.env*` / `secrets.json`.
  - **spec-creator-guard** — writes only `YYYY-MM-DD-<feature>.md` directly inside `specs/`, `server/specs/`, `client/specs/`, `reviewer-core/specs/` or `mcp/specs/`; an existing file must be `Status: draft` and must stay so. Starts only the `researcher` agent. Bash = read-only only.
  - **implementer-guard** — Write/Edit anywhere in the repo except `.env*` (`.env.example` is fine), lockfiles, `.claude/`, `.git/`, `INSIGHTS*.md`, specs and plans (`specs/**`, `<package>/specs/**`; `e2e/specs/` stays writable). Bash = read-only + `sed -n '<range>p'`, `diff`, typecheck/test, `arch:check`, `pnpm db:generate`, `pnpm install`, `npm ci`, and `cp`/`mv`/`mkdir`/`rm` on single files outside the same protected paths. No heredocs or scripts: files are written with Write/Edit.
  - **architecture-reviewer-guard** — no writes at all; Bash = read-only `git`/`ls`/`cat`/`rg`/`find` + `pnpm arch:check` + `pnpm exec depcruise` (no `--output-to`/`-f`/`--init`).
  - **plan-verifier-guard** — no writes at all; Bash = the above + `pnpm typecheck`/`test`, `pnpm exec vitest run`, `pnpm exec tsc --noEmit`, `npm test`/`run typecheck` (no `-u`, `--coverage`, `--watch`, `--ui`), env prefixes `DOCKER_HOST=<literal>`, `TESTCONTAINERS_RYUK_DISABLED=true`. No build, `db:*`, installs, docker, `npx`.
  - **test-writer-guard** — writes only `server/test/**`, `server/src/**/*.test.ts`, `*.fakes.ts`, `server/src/adapters/mocks.ts`, `client/src/**/*.test.ts(x)`, `client/src/test/**` (not `setup.ts`), `reviewer-core/test/**`, `reviewer-core/src/**/*.test.ts`, `mcp/test/**`; never `package.json`, `tsconfig*.json`, `vitest.config.*`. Bash = read-only + test/typecheck (no `arch:check`).
  - **doc-writer-guard** — writes only `*.md` under `docs/**` and `<package>/docs/**`, except `docs/agent-prompts/`, `docs/experiments/`, `docs/skills-import/`, `docs/improvement-plan-*.md`; README files only insert-only edits adding a Markdown link. Bash = read-only only.
- The project-wide [`protect-insights.py`](../hooks/protect-insights.py) (from `.claude/settings.json`) applies to every agent: `INSIGHTS*.md` are append-only.

Restrictions rely on `tools` + hooks, not `permissionMode`: a parent session in auto / acceptEdits mode overrides the subagent's own mode.

Test a guard without running the agent:
```sh
echo '{"tool_name":"Bash","tool_input":{"command":"git commit -m x"}}' \
  | CLAUDE_PROJECT_DIR=$PWD python3 .claude/hooks/implementer-guard.py; echo "exit $?"   # expect 2
```
All allow/deny tables of the guards that share `agent_guard_lib.py` (repo root):
```sh
python3 -m unittest discover -s .claude/hooks/tests -v
```

## Sources behind implementation-planner and implementer

Primary sources (checked 2026-12-02, Claude Code 2.1.335):
- **[SA]** Claude Code — Sub-agents: https://code.claude.com/docs/en/sub-agents
- **[SK]** Claude Code — Skills: https://code.claude.com/docs/en/skills
- **[BP]** Agent Skills best practices: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices

| Rule | Source | Where applied |
|---|---|---|
| `description` says when to delegate ("Use proactively when…"); details in the body | SA | `description` of both agents |
| Explicit `tools` allowlist; `disallowedTools` applied first | SA | frontmatter of both |
| A `Bash(...)` specifier in `disallowedTools` removes Bash entirely → fine-grained control via PreToolUse hooks in agent frontmatter | SA | `hooks:` → guard scripts |
| Parent's auto / acceptEdits / bypass mode overrides subagent `permissionMode` | SA | no `permissionMode`; hooks instead |
| Subagents can spawn subagents (up to 3 levels) unless `Agent` is removed; a type list like `Agent(researcher)` is ignored in a subagent definition | SA | `Agent` in `disallowedTools`; spec-creator has `Agent`, limited to `researcher` by its guard hook |
| `skills:` injects full skill content at startup; other skills reachable via Skill tool; `disable-model-invocation` skills can't be preloaded | SA, SK | implementation-planner preloads architecture skills; implementer loads per work package (max 3); `pr-self-review` never preloaded |
| Skill = reusable knowledge; subagent = isolated worker; combine via `skills:` | SK | implementation rules stay in `.claude/skills/`, agents only reference them |
| Fresh isolated context; parent sees only the final message | SA | self-contained input (plan file); fixed final-report templates with `Status` |
| Plan → validate → execute with verifiable intermediate output; checklists and fix loops | BP | plan file with `Done when` / `Verify` per step; implementer Checks + max 2 fix attempts |

Project sources: root `AGENTS.md` (aliases, `vendor/shared` mirroring, lockfiles, `.env`, `docker compose down -v`), package `AGENTS.md` (test commands, layouts), `specs/README.md`, `TESTING.md`, `.claude/skills/README.md`.

Own decisions (not from docs): file-based plan handoff, opus/sonnet split, the 2-attempt limit, the requirements check and execution mode question before planning, insights recorded by the main session only.

## Sources behind test-writer, architecture-reviewer, plan-verifier, doc-writer

Checked 2026-12-02. Plan: [`specs/plans/subagents-test-arch-verify-docs.md`](../../specs/plans/subagents-test-arch-verify-docs.md).

| Rule | Source | Where applied |
|---|---|---|
| Strict read-only = no Write/Edit; with Bash an agent can still write → guard Bash with a PreToolUse hook (exit 2) | [SA] | architecture-reviewer, plan-verifier: `disallowedTools` + allowlist guards |
| Layer rules are checked deterministically; the LLM runs the tool, triages and explains | [dependency-cruiser rules tutorial](https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/rules-tutorial.md) | architecture-reviewer runs `pnpm arch:check`, `DC-*` rule IDs |
| One row per requirement with status and evidence (traceability matrix) | [Requirements traceability](https://en.wikipedia.org/wiki/Requirements_traceability), [Parasoft RTM](https://www.parasoft.com/requirements-management-and-the-traceability-matrix) | plan-verifier matrix with fixed IDs |
| Verification ("built right?") is separate from review / validation | [Jama V&V](https://www.jamasoftware.com/requirements-management-guide/requirements-validation-and-verification/) | plan-verifier: out-of-plan remarks only in a labelled section |
| LLM judges are lenient; evaluations need checking | [LLM-as-a-judge survey](https://arxiv.org/html/2411.16594v7) | 3 spot-check rows for the main agent |
| Test routes with `inject()` without `listen` | [Fastify Testing](https://fastify.dev/docs/latest/Guides/Testing/) | test-writer server workflow |
| Test the way software is used: query by role / label | [Testing Library principles](https://testing-library.com/docs/guiding-principles/) | test-writer client workflow |
| Coverage is a weak signal (100 % coverage, 4 % mutation score) | [MutGen](https://arxiv.org/html/2506.02954v6) | red proof + mutation list per test |
| Docs split by reader need: tutorial / how-to / reference / explanation | [Diátaxis](https://diataxis.fr/start-here/) | doc-writer section map, `docs/README.md` |
| Decisions as ADRs; superseded, never rewritten | [Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), [MADR](https://adr.github.io/madr/) | `docs/adr/` |
| Architecture docs: C4 levels 1–2 suffice; arc42 as a checklist | [C4](https://c4model.com/diagrams), [arc42](https://docs.arc42.org/home/) | `docs/architecture/` |
| Mermaid renders on GitHub; syntax is strict | [GitHub diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams), [Mermaid syntax](https://mermaid.js.org/intro/syntax-reference.html) | doc-writer diagram rules |
| Docs live with code and are reviewed in the same PR | [Docs as code](https://www.writethedocs.org/guide/docs-as-code/) | docs written in-repo after plan-verifier |
| Cite a source for every claim; remove claims without support | [Anthropic: reduce hallucinations](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations) | doc-writer grounding pass, "Planned" label |

Own decisions (not from docs): Bash allowlist instead of denylist, the shared guard library, the fixed item IDs (`S/C/T/K/O/AC/SC`), the assertion-flip red proof instead of a mutation-testing dependency, the docs section map.

## Adding an agent
1. Create `<name>.md` with `name` + `description` (only documented frontmatter fields — unknown ones are silently ignored).
2. Least privilege: explicit `tools`, `Agent` disallowed unless nesting is intended; guard writes/Bash with a hook in `../hooks/` and test it as above.
3. Define the input artifact and a fixed final-message format.
4. Add a row to the tables above.
