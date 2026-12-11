import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { RunRes } from '../api/schemas.js';
import { DEFAULT_LIMIT } from '../constants.js';
import { log } from '../log.js';
import type { ToolContext, ToolDeps } from './deps.js';
import { ToolError, withToolErrors } from './errors.js';
import { runningResult } from './format.js';
import { RepoArg } from './get-conventions.js';
import { resultForFinishedRun } from './get-findings.js';
import { ReviewResultShape } from './output-schemas.js';
import { resolveAgent, resolvePull, resolveRepo } from './resolve.js';
import { okResult } from './result.js';

export interface RunAgentArgs {
  repo: string;
  pr: number;
  agent: string;
}

export async function runAgentOnPr(
  deps: ToolDeps,
  args: RunAgentArgs,
  ctx: ToolContext = {},
): Promise<CallToolResult> {
  return withToolErrors(deps, async () => {
    const startedAt = deps.now();
    const { runTimeoutMs, pollIntervalMs } = deps.config;

    const repo = await resolveRepo(deps.api, args.repo);
    const pull = await resolvePull(deps.api, repo, args.pr);
    const agent = await resolveAgent(deps.api, args.agent);

    // Lazy sync of the PR files (only GET /pulls/:id does it). An empty diff is
    // rejected server-side: the run comes back as failed with EMPTY_DIFF_ERROR.
    await deps.api.getPull(pull.id);

    const started = await deps.api.startReview(pull.id, agent.id);
    const runId = started.runs[0]?.run_id;
    if (!runId) throw new ToolError('DevDigest did not start a run — retry in a moment.');

    let run: RunRes;
    for (;;) {
      run = await deps.api.getRun(runId);
      if (run.status !== 'running') break;
      if (deps.now() + pollIntervalMs - startedAt > runTimeoutMs || ctx.signal?.aborted) {
        return okResult(runningResult(runId));
      }
      try {
        await ctx.progress?.({
          progress: deps.now() - startedAt,
          total: runTimeoutMs,
          message: `Reviewing ${args.repo}#${args.pr} with ${agent.name}…`,
        });
      } catch (err) {
        log(`progress notification failed: ${String((err as Error)?.message ?? err)}`);
      }
      await deps.sleep(pollIntervalMs, ctx.signal);
      if (ctx.signal?.aborted) return okResult(runningResult(runId));
    }
    return resultForFinishedRun(deps, run, { limit: DEFAULT_LIMIT });
  });
}

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Review a pull request',
      description:
        'Run a DevDigest reviewer agent on an imported pull request and return the verdict with findings. Calls an LLM (costs money, can take a minute); if it is still running, call get_findings with the returned run_id.',
      inputSchema: {
        repo: RepoArg,
        pr: z.number().int().positive().describe('pull request number'),
        agent: z.string().min(1).max(200).describe('agent id or name (see list_agents)'),
      },
      outputSchema: ReviewResultShape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args, extra) => {
      const progressToken = extra._meta?.progressToken;
      const ctx: ToolContext = {
        signal: extra.signal,
        ...(progressToken !== undefined
          ? {
              progress: (p) =>
                extra.sendNotification({
                  method: 'notifications/progress',
                  params: { progressToken, ...p },
                }),
            }
          : {}),
      };
      return runAgentOnPr(deps, args, ctx);
    },
  );
}
