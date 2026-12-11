import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ApiError } from '../api/client.js';
import type { RunRes } from '../api/schemas.js';
import { DEFAULT_LIMIT, MAX_LIMIT, SEVERITIES, type Severity } from '../constants.js';
import type { ToolDeps } from './deps.js';
import { ToolError, withToolErrors } from './errors.js';
import { runningResult, toReviewResult, type SelectOpts } from './format.js';
import { RepoArg } from './get-conventions.js';
import { ReviewResultShape } from './output-schemas.js';
import { resolveAgent, resolvePull, resolveRepo } from './resolve.js';
import { okResult } from './result.js';

export interface GetFindingsArgs {
  run_id?: string | undefined;
  repo?: string | undefined;
  pr?: number | undefined;
  agent?: string | undefined;
  severity_min?: Severity | undefined;
  limit?: number | undefined;
}

/** Shared by get_findings and run_agent_on_pr: turn a run row into a tool result. */
export async function resultForFinishedRun(
  deps: ToolDeps,
  run: RunRes,
  opts: SelectOpts,
): Promise<CallToolResult> {
  const runId = run.run_id;
  if (run.status === 'running') return okResult(runningResult(runId));
  if (run.status === 'failed') {
    throw new ToolError(
      `Run ${runId} failed: ${run.error ?? 'unknown error'} — check the agent's model and API key in DevDigest Settings, then call run_agent_on_pr again.`,
    );
  }
  if (run.status === 'cancelled') {
    throw new ToolError(`Run ${runId} was cancelled — call run_agent_on_pr to start a new run.`);
  }
  const gone = new ToolError(
    `Run ${runId} finished but its review is gone (deleted?) — call run_agent_on_pr again.`,
  );
  if (run.pr_id === null) throw gone;
  const reviews = await deps.api.listReviews(run.pr_id);
  const review = reviews.find((r) => r.run_id === runId);
  if (!review) throw gone;
  return okResult(toReviewResult(review, opts));
}

export async function getFindings(deps: ToolDeps, args: GetFindingsArgs): Promise<CallToolResult> {
  return withToolErrors(deps, async () => {
    const opts: SelectOpts = { severityMin: args.severity_min, limit: args.limit ?? DEFAULT_LIMIT };

    if (args.run_id) {
      let run: RunRes;
      try {
        run = await deps.api.getRun(args.run_id);
      } catch (err) {
        if (err instanceof ApiError && err.kind === 'http' && err.status === 404) {
          throw new ToolError(
            `Run ${args.run_id} not found — call get_findings with repo and pr, or run_agent_on_pr to start a review.`,
          );
        }
        throw err;
      }
      return resultForFinishedRun(deps, run, opts);
    }

    if (!args.repo || args.pr === undefined) {
      throw new ToolError('Provide run_id, or repo ("owner/name") and pr (number).');
    }
    const repo = await resolveRepo(deps.api, args.repo);
    const pull = await resolvePull(deps.api, repo, args.pr);
    const agent = args.agent ? await resolveAgent(deps.api, args.agent) : undefined;
    const reviews = await deps.api.listReviews(pull.id);
    const review = reviews.find((r) => r.kind === 'review' && (!agent || r.agent_id === agent.id));
    if (!review) {
      throw new ToolError(
        `No review yet for ${args.repo}#${args.pr}${agent ? ' by ' + agent.name : ''} — call run_agent_on_pr to run one.`,
      );
    }
    return okResult(toReviewResult(review, opts));
  });
}

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get review findings',
      description:
        'Get the verdict and findings of a DevDigest review by run_id, or the latest review of repo + pull request number (optionally one agent). Filter with severity_min and limit.',
      inputSchema: {
        run_id: z.string().uuid().optional().describe('run id returned by run_agent_on_pr'),
        repo: RepoArg.optional(),
        pr: z.number().int().positive().optional().describe('pull request number (with repo)'),
        agent: z.string().min(1).max(200).optional().describe('agent id or name to filter by'),
        severity_min: z.enum(SEVERITIES).optional().describe('lowest severity to include'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .default(DEFAULT_LIMIT)
          .describe(`max findings, default ${DEFAULT_LIMIT}`),
      },
      outputSchema: ReviewResultShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => getFindings(deps, args),
  );
}
