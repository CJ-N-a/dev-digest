import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DevDigestApi } from './api/client.js';
import { isLoopbackUrl, loadConfig, type McpConfig } from './config.js';
import { log } from './log.js';
import { createDevDigestServer } from './server.js';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

async function main(): Promise<void> {
  let config: McpConfig;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    log(`invalid config: ${String((err as Error)?.message ?? err)}`);
    process.exitCode = 1;
    return;
  }
  if (!isLoopbackUrl(config.apiUrl)) {
    log('warning: DEVDIGEST_API_URL is not a loopback address; the DevDigest API has no auth');
  }
  process.on('unhandledRejection', (e) => log(`unhandled rejection: ${String(e)}`));

  const server = createDevDigestServer({
    api: new DevDigestApi({ baseUrl: config.apiUrl, fetch: globalThis.fetch }),
    config,
    now: Date.now,
    sleep,
  });
  await server.connect(new StdioServerTransport());
  log(`ready (API ${config.apiUrl})`);
}

main().catch((err) => {
  log(`fatal: ${String((err as Error)?.stack ?? err)}`);
  process.exitCode = 1;
});
