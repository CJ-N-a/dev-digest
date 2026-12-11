import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { DESCRIPTION_MAX_CHARS, MAX_LIMIT } from '../constants.js';
import type { ToolDeps } from './deps.js';
import { withToolErrors } from './errors.js';
import { truncate } from './format.js';
import { AgentsResultShape } from './output-schemas.js';
import { okResult } from './result.js';

export async function listAgents(deps: ToolDeps): Promise<CallToolResult> {
  return withToolErrors(deps, async () => {
    const agents = await deps.api.listAgents();
    return okResult({
      agents: agents.slice(0, MAX_LIMIT).map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description ? truncate(a.description, DESCRIPTION_MAX_CHARS) : undefined,
        model: a.model ?? undefined,
        enabled: a.enabled,
      })),
    });
  });
}

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List reviewer agents',
      description:
        'List DevDigest reviewer agents (id, name, model, enabled). Call it to pick the agent for run_agent_on_pr.',
      inputSchema: {},
      outputSchema: AgentsResultShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => listAgents(deps),
  );
}
