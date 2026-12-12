import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { withToolErrors } from './errors.js';
import { formatBlast } from './format.js';
import { RepoArg } from './get-conventions.js';
import type { ToolDeps } from './deps.js';
import { resolvePull, resolveRepo } from './resolve.js';

export async function getBlastRadius(deps: ToolDeps, args: { repo: string; pr: number }): Promise<CallToolResult> {
  return withToolErrors(deps, async () => {
    const repo = await resolveRepo(deps.api, args.repo);
    const pull = await resolvePull(deps.api, repo, args.pr);
    // GET /pulls/:id syncs pr_files lazily; the blast route reads the stored files.
    await deps.api.getPull(pull.id);
    const blast = await deps.api.getBlast(pull.id);
    return { content: [{ type: 'text', text: formatBlast(blast, repo.full_name, pull.number) }] };
  });
}

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'PR blast radius',
      description:
        'Map what a pull request can break: changed symbols, their callers (file:line) and the HTTP endpoints / cron jobs that depend on them. Call it before reviewing or changing a PR to see which other files and endpoints depend on the changed code.',
      inputSchema: {
        repo: RepoArg,
        pr: z.number().int().positive().describe('pull request number'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => getBlastRadius(deps, args),
  );
}
