import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ToolDeps } from './deps.js';
import { ToolError, withToolErrors } from './errors.js';
import { toCompactConventions } from './format.js';
import { ConventionsResultShape } from './output-schemas.js';
import { resolveRepo } from './resolve.js';
import { okResult } from './result.js';

export const REPO_REGEX = /^[^/\s]+\/[^/\s]+$/;
export const RepoArg = z
  .string()
  .regex(REPO_REGEX)
  .describe('owner/name as imported in DevDigest');

export async function getConventions(deps: ToolDeps, args: { repo: string }): Promise<CallToolResult> {
  return withToolErrors(deps, async () => {
    const repo = await resolveRepo(deps.api, args.repo);
    const list = await deps.api.listConventions(repo.id);
    const accepted = list.items.filter((c) => c.status === 'accepted');
    if (accepted.length === 0) {
      if (list.last_scan === null) {
        throw new ToolError(
          `No conventions extracted for ${repo.full_name} yet — open the repo's Conventions page in the DevDigest UI, run Extract and accept the rules you want.`,
        );
      }
      const pending = list.items.filter((c) => c.status === 'pending').length;
      throw new ToolError(
        `${repo.full_name} has ${pending} pending conventions but none accepted — review and accept them on the repo's Conventions page in the DevDigest UI.`,
      );
    }
    return okResult(toCompactConventions(list, repo.full_name));
  });
}

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get repo conventions',
      description:
        'Get the accepted coding conventions of a DevDigest repo (rule, category, evidence file). Use them as the house rules when writing or reviewing code.',
      inputSchema: { repo: RepoArg },
      outputSchema: ConventionsResultShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => getConventions(deps, args),
  );
}
