# devdigest-mcp

Local stdio MCP server that lets a coding agent (Claude Code or any MCP client) review pull requests through DevDigest without the web UI. It is a thin HTTP client of the local API: no DB access, no server imports.

## Tools

| Tool | Input | Output | Access |
|---|---|---|---|
| `list_agents` | - | `{agents:[{id,name,description?,model?,enabled}]}` | read-only |
| `run_agent_on_pr` | `repo` ("owner/name"), `pr` (number), `agent` (id or name) | `{run_id,status,verdict,summary?,score?,total_findings,findings[],truncated?,hint?}` | writes (starts a run, costs LLM tokens) |
| `get_findings` | `run_id`, or `repo` + `pr` (+ `agent`); `severity_min?`, `limit?` (default 20, max 50) | same review result | read-only |
| `get_conventions` | `repo` | `{repo,total,conventions:[{rule,category,evidence?}],truncated?}` (accepted only) | read-only |
| `get_blast_radius` | `repo`, `pr` | compact text: summary, degraded marker, per symbol callers `file:line` + endpoints / crons | read-only |

`run_agent_on_pr` syncs the PR files, starts the run and waits up to 45 s. If the run is still going it returns `{status:"running", run_id}`; call `get_findings` with that `run_id` later.

## Prerequisites
- The DevDigest API is running (`./scripts/dev.sh` from the repo root).
- `cd mcp && pnpm install`.
- For real reviews: a provider key for the agent (seeded agents use `OPENROUTER_API_KEY`) and `GITHUB_TOKEN` to sync PR files.

## Claude Code
Run `claude` in the repo root, approve the project server from `.mcp.json`, then check `/mcp` (`devdigest` connected, 5 tools).

## Configuration
Passed by `.mcp.json` (`${VAR:-default}`) or your shell; see `.env.example`.

| Variable | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | Local API base URL (the API has no auth; keep it on loopback) |
| `DEVDIGEST_MCP_RUN_TIMEOUT_MS` | `45000` | Max wait in `run_agent_on_pr` (5000..600000) |

For waits longer than ~60 s also raise the client's tool timeout (Claude Code: `MCP_TOOL_TIMEOUT`).

## MCP Inspector
From the repo root:
```sh
npx @modelcontextprotocol/inspector mcp/node_modules/.bin/tsx mcp/src/index.ts
```

## Limitations
- `get_blast_radius` reads the repo-intel index; on an unindexed repo it is marked DEGRADED (re-sync from the PR Overview tab).
- The wait budget is 45 s by default; longer runs finish on the server and are read with `get_findings`.

## Troubleshooting
- "DevDigest API is not reachable": start the API (`./scripts/dev.sh`) or fix `DEVDIGEST_API_URL`.
- "PR diff is empty" / 0 changed files: set a GitHub token in Settings and retry; the tool already opens the PR to sync its files.
- "out of sync": the API and `mcp/` are on different commits; update both.
