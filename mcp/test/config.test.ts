import { describe, it, expect } from 'vitest';
import { isLoopbackUrl, loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('empty env -> defaults', () => {
    expect(loadConfig({})).toEqual({
      apiUrl: 'http://127.0.0.1:3001',
      runTimeoutMs: 45_000,
      pollIntervalMs: 2_000,
    });
  });
  it('empty strings -> defaults', () => {
    const c = loadConfig({ DEVDIGEST_API_URL: '', DEVDIGEST_MCP_RUN_TIMEOUT_MS: '' });
    expect(c.apiUrl).toBe('http://127.0.0.1:3001');
    expect(c.runTimeoutMs).toBe(45_000);
  });
  it('strips trailing slash', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:3001/' }).apiUrl).toBe('http://localhost:3001');
  });
  it('rejects non-http protocol', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'ftp://x' })).toThrow();
  });
  it('rejects out-of-range or non-numeric timeouts', () => {
    for (const v of ['abc', '100', '9999999']) {
      expect(() => loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: v })).toThrow();
    }
  });
  it('accepts a valid timeout', () => {
    expect(loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_MS: '60000' }).runTimeoutMs).toBe(60_000);
  });
});

describe('isLoopbackUrl', () => {
  it('detects loopback', () => {
    expect(isLoopbackUrl('http://127.0.0.1:3001')).toBe(true);
    expect(isLoopbackUrl('http://10.0.0.5:3001')).toBe(false);
  });
});
