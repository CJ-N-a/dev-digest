import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { errorResult } from './errors.js';
import { RepoArg } from './get-conventions.js';
import type { ToolDeps } from './deps.js';

/** Placeholder: registered so the tool list is final, always answers with an error. */
export async function getBlastRadius(_deps: ToolDeps, _args: { repo: string; pr: number }): Promise<CallToolResult> {
  return errorResult(
    'get_blast_radius is not implemented yet (homework L04). Use get_findings for review results of this PR.',
  );
}

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'PR blast radius (not implemented)',
      description:
        'Blast radius (impact) of a pull request: code that depends on the changed files. Not implemented yet.',
      inputSchema: {
        repo: RepoArg,
        pr: z.number().int().positive().describe('pull request number'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => getBlastRadius(deps, args),
  );
}
