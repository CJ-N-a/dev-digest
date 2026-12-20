# M6 — devdigest-mcp (local MCP server)

**Status:** implemented (plan: `specs/plans/M6-devdigest-mcp.md`) · **Packages:** new `mcp/`, `server/` (read-only `GET /runs/:id` + `RunDetail`, empty-diff guard in `ReviewRunExecutor`), root `.mcp.json`
**Sources:** lab slides "Кожен інструмент — за 4 принципами дизайну" + 5-tool overview; research summary (Anthropic "Writing effective tools for agents", MCP spec 2025-11-25, Claude Code MCP docs).
README milestone table lists `devdigest-mcp` under M4; M4/M5 spec numbers are taken, so this spec is M6.

## Goal
A coding agent (Claude Code, or any MCP client) can review a pull request with DevDigest without the web UI: see which reviewer agents exist, run one on a PR and get a compact verdict with findings, re-read the result of a finished run, and read the repo's conventions. Starting a new chat with this server connected costs almost no context.

## Scope
- New package `mcp/`: a stdio MCP server (official TypeScript SDK, `McpServer` + `StdioServerTransport`), a thin client of the local HTTP API (`http://127.0.0.1:3001` by default). It never opens the DB and never imports server code.
- Five tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` (implemented in M7).
- Root `.mcp.json` (project scope) that starts the server; short usage doc.

## Out of scope
- `get_blast_radius` implementation (homework, L04 — it will read `repo-intel`) — done in M7 (`specs/M7-blast-radius.md`).
- HTTP/Streamable transport, auth, remote use.
- MCP Tasks, Resources, Prompts (may be added later; not required by the lab).
- Importing repos/PRs or extracting conventions through MCP — the tools only read what already exists, plus one write: running a review.

## Design principles (from the lab slides — every tool must follow all four)
1. **Outcome, not operation.** `run_agent_on_pr(repo, pr, agent)` does all steps itself: resolves ids, makes sure PR files are synced, starts the run, waits, fetches findings.
2. **Flat arguments.** Only top-level scalars (`repo: string`, `pr: number`, `agent: string`, …). No nested objects or arrays in input schemas.
3. **Concise structured output.** Return `{verdict, findings[]}` with only the fields an agent needs, never a raw API dump. Bounded size (well under Claude Code's 10k-token warning).
4. **Errors lead forward.** Every failure is a tool result with `isError: true` and a next step, e.g. "Agent 'foo' not found — call list_agents to see valid agents."

Tool search matches names + descriptions, so descriptions name the domain words first ("pull request", "review", "findings", "conventions", "impact"); every tool has a human `title`.

Context budget at session start: Claude Code tool search loads only tool names + server instructions; keep server instructions ≤ 4 short lines and each tool description 1–2 sentences, key words first; no `alwaysLoad`.

## Contract (MCP tools)
Identifiers are human-friendly: `repo` = `owner/name` as imported in DevDigest; `pr` = PR number; `agent` = agent id or agent name (case-insensitive).

| Tool (title) | Input (flat) | Output (structured + same JSON as text) | Annotations |
|---|---|---|---|
| `list_agents` (List reviewer agents) | — | `{agents: [{id, name, description?, model?, enabled?}]}` | readOnly |
| `run_agent_on_pr` (Review a pull request) | `repo`, `pr`, `agent` | `{run_id\|null, status, verdict, summary?, score?, total_findings, findings: Finding[], truncated?, hint?}` | not readOnly, not idempotent, openWorld (calls an LLM, costs money) — the only write tool |
| `get_findings` (Get review findings) | `run_id`? or (`repo`, `pr`, `agent`?) — latest completed run; `severity_min`?, `limit`? (default 20) | same shape as `run_agent_on_pr` | readOnly |
| `get_conventions` (Get repo conventions) | `repo` | `{repo, total, conventions: [{rule, category, evidence?}], truncated?}` (`ConventionItem` has no `title`) — the accepted conventions behind the `repo-conventions` skill (L02 / M3) | readOnly |
| `get_blast_radius` (PR blast radius) | `repo`, `pr` | compact text map (see M7) | readOnly |

`Finding` (compact): `{severity, title, file, line?, message, suggestion?}` — no internal UUIDs except `run_id`, no diff hunks.

Long-running run: `run_agent_on_pr` waits up to a bounded time (env `DEVDIGEST_MCP_RUN_TIMEOUT_MS`, default 45000, range 5000..600000) and may send MCP progress notifications. If the limit is hit it returns `{run_id, status: "running"}` with the text "Still running — call get_findings with run_id=… in a minute." (still principle 4).

Server changes: empty-diff guard in `ReviewRunExecutor` (behaviour, no contract change). ## Server API changes
- `GET /runs/:id` → `RunDetail` (= `RunSummary` + nullable `pr_id`), workspace-scoped, 404 for unknown/foreign runs. It is the run → PR lookup for `get_findings(run_id)` and the cheap polling endpoint for `run_agent_on_pr`. Other lookups (repo by `owner/name`, PR by number, agent by name) are done client-side on existing list routes.

## Acceptance criteria
1. `claude` started in the repo (after approving `.mcp.json`) lists the five `devdigest` tools; `/context` shows the server's start cost is names + instructions only.
2. `list_agents` returns the seeded agents.
3. `run_agent_on_pr("<owner/name>", <n>, "<agent name>")` on an imported PR whose files were never opened in the UI returns findings for the real diff (not "0 changed files").
3a. A review whose diff is empty (any client: UI, MCP) ends as a failed run with an explicit "PR diff is empty" error and spends no LLM tokens — the guard lives in the server (`ReviewRunExecutor`), not in `mcp/`.
4. `get_findings(run_id)` returns the same verdict/findings as the run; filters and `limit` work; output for a 50-finding run stays under ~5k tokens.
5. `get_conventions` returns accepted conventions; for a repo with none it returns an `isError` hint naming the next step (extract conventions in the UI).
6. Unknown repo / PR / agent, API down, run failed → `isError: true` with an actionable next step; no stack traces.
7. Nothing is written to stdout except protocol messages (logs go to stderr).
8. Unit tests (mocked HTTP) cover every tool's success and error paths; an in-memory MCP client test lists tools and validates input/output schemas; package typecheck passes.

## Open questions (resolved in `specs/plans/M6-devdigest-mcp.md`)
- Package manager for `mcp/` — resolved: **pnpm** (same as server/client).
- Wait limit for `run_agent_on_pr` — resolved: `POST /pulls/:id/review` does not block, so the tool polls `GET /runs/:id`; default 45 s (plan OQ2, A3).
- Source of `get_conventions` — resolved: accepted rows of `GET /repos/:id/conventions` (plan OQ3, A6).
- CI workflow for `mcp/` — resolved: path-filtered `.github/workflows/mcp.yml` (plan OQ4).
