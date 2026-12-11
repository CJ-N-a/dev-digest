import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

describe('stdio smoke (no API running)', () => {
  it('serves tools over a clean stdout and reports API-down as isError', async () => {
    const transport = new StdioClientTransport({
      command: path.resolve('node_modules/.bin/tsx'),
      args: ['src/index.ts'],
      env: { ...(process.env as Record<string, string>), DEVDIGEST_API_URL: 'http://127.0.0.1:9' },
      stderr: 'pipe',
    });
    let transportErrors = 0;
    transport.onerror = () => {
      transportErrors++;
    };
    const client = new Client({ name: 'stdio-test', version: '0' });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(5);
      const r = await client.callTool({ name: 'list_agents', arguments: {} });
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r.content)).toContain('not reachable');
      expect(transportErrors).toBe(0);
    } finally {
      await client.close();
    }
  });
});
