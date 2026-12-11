import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ApiError } from '../api/client.js';
import { log } from '../log.js';
import type { ToolDeps } from './deps.js';

/** Expected failure: the message already contains the next step for the agent. */
export class ToolError extends Error {}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function errorMessage(err: unknown, apiUrl: string): string {
  if (err instanceof ToolError) return err.message;
  if (err instanceof ApiError) {
    if (err.kind === 'unreachable') {
      return `DevDigest API is not reachable at ${apiUrl} — start it with ./scripts/dev.sh (or set DEVDIGEST_API_URL).`;
    }
    if (err.kind === 'invalid_response') {
      return `Unexpected response from DevDigest API (${err.path}) — the API and mcp/ are out of sync; update both to the same commit.`;
    }
    if (err.status === 429) return 'DevDigest API rate limit hit — wait a minute, then retry.';
    if ((err.status ?? 0) >= 500) {
      return `DevDigest API error (${err.code ?? err.status}): ${err.message} — check the API terminal logs, then retry.`;
    }
    return `DevDigest API rejected the request (${err.status} ${err.code ?? ''}): ${err.message}`;
  }
  return `Unexpected error: ${clip(String((err as Error)?.message ?? err), 200)}`;
}

export function errorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

export async function withToolErrors(
  deps: ToolDeps,
  fn: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    log(`tool failed: ${(err as Error)?.stack ?? String(err)}`);
    return errorResult(errorMessage(err, deps.config.apiUrl));
  }
}
