import type { DevDigestApi } from '../api/client.js';
import type { McpConfig } from '../config.js';

export interface ToolDeps {
  api: DevDigestApi;
  config: McpConfig;
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface ToolContext {
  signal?: AbortSignal;
  progress?: (p: { progress: number; total?: number; message: string }) => Promise<void>;
}
