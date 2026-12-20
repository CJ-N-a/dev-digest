# Insights — cross-package

Non-obvious findings for agents working in more than one package, written via the `engineering-insights` skill.
Entries are hints to verify, not rules: if the code disagrees, the code wins — add a `contradicted` comment.
Add only: new entries go last in their section; comments go as indented sub-bullets under the entry they refer to.
Format: `` - YYYY-MM-DD · <insight> — <why>. Evidence: `path` (`symbol`) `` — no line numbers.
Hygiene: monthly `/engineering-insights review` (logged under Review log); split into `INSIGHTS-<domain>.md` past ~100 entries.

## Patterns
- 2026-12-12 · Record homework demo videos headlessly with `agent-browser record start <file.mp4>` (ffmpeg from Homebrew) and add captions by injecting a fixed overlay div through `agent-browser eval` after every `open` — it produced a 1:46 captioned HW-04 video with no manual screen capture; links with `target=_blank` must be clicked same-tab (remove `target`) because only the active tab is recorded. Evidence: HW-04 session (`record.sh` in the scratchpad), `agent-browser record --help`

## Mistakes
- 2026-11-23 · Drop `2>/dev/null` and other redirects from read-only Bash commands that mention an INSIGHTS file — protect-insights.py treats any `>` as a write and blocks the whole command; split the command instead. Evidence: `.claude/hooks/protect-insights.py` (Bash regex)
  - 2026-11-28 · extended: the hook also blocks heredocs / `>` that write OTHER files when the command text merely mentions INSIGHTS.md — write such files with Write/Edit or split the command. Evidence: `.claude/hooks/protect-insights.py`
- 2026-12-02 · In subagent prompts never let the agent infer user approval (e.g. "being delegated a plan means the user approved it") — the auto-mode classifier denies the Edit as Undermining Oversight; require the task to state approval explicitly instead. Evidence: `.claude/agents/implementer.md` (Input)
- 2026-12-05 · Never run `./scripts/e2e.sh` while the dev web (`next dev -p 3000`) is up — both `next dev` processes share `client/.next`, and afterwards the dev UI shows "Cannot reach the DevDigest engine at http://localhost:3101" (the e2e API) and the e2e diff flow flakes; stop the dev web, run e2e, then move `client/.next` aside and restart dev. Evidence: `scripts/e2e.sh` (`pnpm exec next dev -p "$WEB_PORT"`), `NEXT_PUBLIC_API_BASE`
- 2026-12-10 · In implementer runs, write files whose content or path mentions `process.env`, `pnpm-lock.yaml` or `.env.example` with the Write/Edit tools, not Bash heredocs — implementer-guard.py matches the command text and blocks the whole Bash call (hit three times while scaffolding `mcp/`). Evidence: `.claude/hooks/implementer-guard.py`, M6 devdigest-mcp implementer run (`mcp/src/index.ts`, `mcp/.env.example`, `.github/workflows/mcp.yml`)
  - 2026-12-18 · obsolete: implementer-guard.py is now an allowlist that denies every heredoc and redirect, so implementer runs create and change all files with Write/Edit, whatever their content. Evidence: `.claude/hooks/implementer-guard.py` (`build_tools`, `file_command`)
- 2026-12-12 · Always pass an absolute path to `agent-browser screenshot` — a relative path resolves against the agent-browser daemon cwd, not the shell cwd, and dropped `pr8.png` into the repo root. Evidence: HW-04 session (`agent-browser screenshot pr8.png`)

## Decisions
- 2026-12-02 · Subagent guardrails live in per-agent frontmatter `hooks` (`.claude/hooks/planner-guard.py`, `implementer-guard.py`), not in `permissionMode` — a parent session in auto/acceptEdits mode overrides the subagent's permissionMode, and `disallowedTools: Bash(...)` removes Bash entirely. Test a guard by piping tool JSON to it with CLAUDE_PROJECT_DIR set and checking exit 2. Evidence: `.claude/agents/planner.md` (hooks)
  - 2026-12-17 · extended: `planner` was renamed to `implementation-planner`, so the files are now `.claude/agents/implementation-planner.md` and `.claude/hooks/implementation-planner-guard.py`; older plans and specs keep the old name. Evidence: `.claude/agents/README.md` (Catalog)
- 2026-12-02 · Plans that create or change files under `.claude/` (agents, hooks, skills) must be executed by the main session, not delegated to the `implementer` subagent — implementer-guard.py blocks every Write/Edit under `.claude/`. Evidence: `.claude/hooks/implementer-guard.py` (`rel.startswith(".claude" + os.sep)`)
  - 2026-12-18 · extended: the guard now also blocks specs, plans and INSIGHTS files, and closes the Bash route, so plan steps that edit those belong to the main session too. Evidence: `.claude/hooks/implementer-guard.py` (`PROTECTED`)

## Context
- 2026-11-23 · Hooks added to `.claude/settings.json` mid-session take effect immediately in that session — protect-insights.py blocked an Edit right after the file was created, no restart needed. Evidence: `.claude/settings.json` (PreToolUse)
- 2026-11-28 · `e2e-web.yml` already runs `pnpm build` for the client on every `client/**` or `server/**` change, so `client.yml` (typecheck + test only) does not need its own build step. Evidence: `.github/workflows/e2e-web.yml` (Web build step), `.github/workflows/client.yml`
- 2026-11-28 · Skills plumbing half-exists before M2: tables `skills`/`skill_versions`/`agent_skills` and `/agents/:id/skills` endpoints exist, and reviewer-core `assemblePrompt` already puts `skills` into the USER message under `## Skills / rules` (not the system message) — but run-executor never passes `skills` to `reviewPullRequest` and `traceFromBuffer` writes `skills: null`; wire the existing path instead of building a new one. Evidence: `reviewer-core/src/prompt.ts` (`assemblePrompt`), `server/src/modules/reviews/run-executor.ts` (`reviewPullRequest` call), `server/src/modules/agents/repository.ts` (`setSkills`)
- 2026-12-04 · A background subagent dies with "Your computer went to sleep mid-response" when the Mac sleeps; SendMessage to its agentId resumes it from its transcript with prior work kept (plan-verifier finished after resume), but the prompt cache is gone by then — run long verifier/implementer agents with the machine awake (e.g. `caffeinate -i`). Evidence: M4 Intent Layer session, plan-verifier run
- 2026-12-05 · `gh` is not authenticated on this machine (git pushes via the keychain credential helper), and auto mode blocks piping `git credential fill` into `gh auth login --with-token` — after a push, either the user runs `! gh auth login` or opens the PR from the `pull/new/<branch>` URL printed by `git push`. Evidence: HW-03 fixture PR session
- 2026-12-10 · A `.mcp.json` server listed in `disabledMcpjsonServers` (`.claude/settings.local.json`) is hidden from both `/mcp` and `claude mcp list` — no Enable button; diagnose with `claude mcp get devdigest` (shows ✘ Rejected), remove it from the list, restart Claude Code and approve. Evidence: `.mcp.json` (devdigest), `.claude/settings.local.json`
- 2026-12-11 · The GitHub MCP plugin token is read-only for CJ-N-a/dev-digest — create_branch fails with 403 "Resource not accessible by personal access token", so branches/PRs cannot be made through it; push with local git (keychain) from a `git worktree` (keeps the dirty working branch untouched) and open the PR from the `pull/new/<branch>` URL. Evidence: `mcp__plugin_github_github__create_branch` 403, security-demo fixture session
- 2026-12-18 · To cut implementer token use, shrink its context (60 KB plans, skills, whole feature in one run) rather than removing tests — in the M4–M7 runs requests that only ran checks were 0–13 % of the weighted cost, while context grew to 169–187k tokens. Evidence: subagent transcripts `usage` for M4–M7 implementer runs, `specs/plans/M7-blast-radius.md`

## Open Questions

## Review log
