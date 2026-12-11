import type { DevDigestApi } from '../api/client.js';
import type { AgentRes, PullRes, RepoRes } from '../api/schemas.js';
import { MAX_LISTED_CHOICES } from '../constants.js';
import { ToolError } from './errors.js';

export async function resolveRepo(api: DevDigestApi, repo: string): Promise<RepoRes> {
  const repos = await api.listRepos();
  const wanted = repo.trim().toLowerCase();
  const hit = repos.find((r) => r.full_name.toLowerCase() === wanted);
  if (hit) return hit;
  const known =
    repos
      .slice(0, MAX_LISTED_CHOICES)
      .map((r) => r.full_name)
      .join(', ') || 'none';
  throw new ToolError(
    `Repo '${repo}' is not imported in DevDigest. Imported: ${known}. Add it in the DevDigest UI (Repositories → Add repository), then retry.`,
  );
}

export async function resolvePull(api: DevDigestApi, repo: RepoRes, number: number): Promise<PullRes> {
  const pulls = await api.listPulls(repo.id);
  const hit = pulls.find((p) => p.number === number);
  if (hit) return hit;
  const known =
    pulls
      .slice(0, MAX_LISTED_CHOICES)
      .map((p) => `#${p.number}`)
      .join(', ') || 'none';
  throw new ToolError(
    `PR #${number} not found in ${repo.full_name}. Known PRs: ${known}. Check the number or refresh the repo in the DevDigest UI.`,
  );
}

/** Exact id first, then case-insensitive trimmed name. */
export async function resolveAgent(api: DevDigestApi, agent: string): Promise<AgentRes> {
  const agents = await api.listAgents();
  const byId = agents.find((a) => a.id === agent);
  if (byId) return byId;
  const wanted = agent.trim().toLowerCase();
  const matches = agents.filter((a) => a.name.trim().toLowerCase() === wanted);
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new ToolError(
      `Agent name '${agent}' is ambiguous — pass the agent id: ${matches
        .slice(0, MAX_LISTED_CHOICES)
        .map((a) => `${a.id} (${a.name})`)
        .join(', ')}.`,
    );
  }
  throw new ToolError(`Agent '${agent}' not found — call list_agents to see valid agents.`);
}
