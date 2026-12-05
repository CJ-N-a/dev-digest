import type { GitHubClient } from '@devdigest/shared';
import { ConfigError } from '../../../platform/errors.js';
import type { FetchedText, IntentSourceFetcher } from '../domain-services/ports.js';

const status = (err: unknown): number | undefined =>
  (err as { status?: number } | null)?.status;

/**
 * Reads issues + repo files through the GitHub API only. `unavailable` notes are
 * fixed strings: raw error text (which could carry headers or tokens) never leaves.
 */
export class GitHubIntentSourceFetcher implements IntentSourceFetcher {
  constructor(private readonly getGithub: () => Promise<GitHubClient>) {}

  private fail(err: unknown): FetchedText {
    if (err instanceof ConfigError) return { status: 'unavailable', note: 'GitHub token not configured' };
    const s = status(err);
    if (s === 404) return { status: 'unavailable', note: 'not found' };
    if (s === 403 || s === 401) return { status: 'unavailable', note: 'no access' };
    if ((err as Error | null)?.message === 'Not Found') return { status: 'unavailable', note: 'not found' };
    return { status: 'unavailable', note: 'fetch failed' };
  }

  async getIssue(repo: { owner: string; name: string }, n: number): Promise<FetchedText> {
    try {
      const gh = await this.getGithub();
      const issue = await gh.getIssue(repo, n);
      return { status: 'ok', title: issue.title, text: issue.body ?? '' };
    } catch (err) {
      return this.fail(err);
    }
  }

  async readFile(
    repo: { owner: string; name: string },
    path: string,
    ref: string,
  ): Promise<FetchedText> {
    try {
      const gh = await this.getGithub();
      const text = await gh.getFileContent(repo, path, ref);
      if (text === null) return { status: 'unavailable', note: 'not found at head' };
      return { status: 'ok', text };
    } catch (err) {
      if (err instanceof Error && err.message === 'file too large') {
        return { status: 'unavailable', note: 'too large' };
      }
      return this.fail(err);
    }
  }
}
