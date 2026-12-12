# mcp — AGENTS.md

`@devdigest/mcp`: stdio MCP server, pnpm, thin HTTP client of the DevDigest API. Five tools for coding agents; no DB, no server imports.

## Commands (`cd mcp`)
```sh
pnpm install
pnpm typecheck
pnpm test        # hermetic: mocked fetch + in-memory MCP client + stdio smoke (no API needed)
pnpm start       # stdio server (normally started by Claude Code via ../.mcp.json)
```

## Map
`src/index.ts` → `src/server.ts` → `src/tools/*` → `src/api/client.ts` (+ `src/api/schemas.ts`)
`src/config.ts` (env, parsed once) · `src/constants.ts` · `src/log.ts` (stderr)

## Conventions
- stdout carries only the MCP protocol; log through `log()` (stderr). `test/no-stdout.test.ts` enforces it.
- Never import server, reviewer-core or `@devdigest/shared`, and never open the DB; response schemas live in `src/api/schemas.ts`.
- Tool inputs are flat scalars only (string / number / boolean).
- Every failure is an `isError` result that names the next step; no stack traces in results.
- Output is compact (`okResult`, char budgets in `constants.ts`); tool descriptions are 1-2 sentences.
- A missing lookup goes to the server as the smallest read-only route, not into this package.

## Gotchas
- `pnpm run` prints a script banner to stdout and breaks the protocol, so `../.mcp.json` calls `mcp/node_modules/.bin/tsx` directly.
- The package depends on API routes: `GET /repos`, `/repos/:id/pulls`, `/pulls/:id`, `/agents`, `POST /pulls/:id/review`, `GET /runs/:id`, `/pulls/:id/reviews`, `/pulls/:id/blast`, `/repos/:id/conventions`. Changing their shape surfaces as an "out of sync" `isError`.
- `POST /pulls/:id/review` is fire-and-forget: the tool polls `GET /runs/:id` (budget `DEVDIGEST_MCP_RUN_TIMEOUT_MS`, default 45 s) and falls back to `{status:"running"}` + `get_findings`.
- Config comes from env only (set by `.mcp.json`); the package reads no dotenv file.

## Read when
- Read `README.md` for setup, Claude Code and Inspector usage.
- Read `../specs/M6-devdigest-mcp.md` for the tool contract.
- Read `../TESTING.md` before adding a test.
- Read `INSIGHTS.md` before any work in this package (root Insights protocol); add entries only via the `engineering-insights` skill.
