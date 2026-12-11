import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SERVER_NAME, SERVER_VERSION } from './constants.js';
import type { ToolDeps } from './tools/deps.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

export const SERVER_INSTRUCTIONS = [
  'DevDigest: local AI pull-request review.',
  'Run a reviewer: list_agents, then run_agent_on_pr(repo "owner/name", pr number, agent).',
  "get_findings re-reads a review; get_conventions gives the repo's accepted rules.",
  'Needs the DevDigest API running (./scripts/dev.sh).',
].join('\n');

export function createDevDigestServer(deps: ToolDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerListAgents(server, deps);
  registerRunAgentOnPr(server, deps);
  registerGetFindings(server, deps);
  registerGetConventions(server, deps);
  registerGetBlastRadius(server, deps);
  return server;
}
