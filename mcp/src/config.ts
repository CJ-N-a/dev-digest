import { z } from 'zod';
import {
  DEFAULT_API_URL,
  DEFAULT_RUN_TIMEOUT_MS,
  LOOPBACK_HOSTS,
  MAX_RUN_TIMEOUT_MS,
  MIN_RUN_TIMEOUT_MS,
  POLL_INTERVAL_MS,
} from './constants.js';

export interface McpConfig {
  apiUrl: string;
  runTimeoutMs: number;
  pollIntervalMs: number;
}

/** Empty string (e.g. an unset `${VAR:-}` in .mcp.json) counts as "not set". */
const emptyToUndefined = (v: unknown): unknown => (v === '' ? undefined : v);

const EnvSchema = z.object({
  DEVDIGEST_API_URL: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .url()
      .refine((u) => /^https?:$/.test(new URL(u).protocol), 'must be an http(s) URL')
      .default(DEFAULT_API_URL),
  ),
  DEVDIGEST_MCP_RUN_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .min(MIN_RUN_TIMEOUT_MS)
      .max(MAX_RUN_TIMEOUT_MS)
      .default(DEFAULT_RUN_TIMEOUT_MS),
  ),
});

export function loadConfig(env: NodeJS.ProcessEnv): McpConfig {
  const parsed = EnvSchema.parse(env);
  return {
    apiUrl: parsed.DEVDIGEST_API_URL.replace(/\/+$/, ''),
    runTimeoutMs: parsed.DEVDIGEST_MCP_RUN_TIMEOUT_MS,
    pollIntervalMs: POLL_INTERVAL_MS,
  };
}

export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}
