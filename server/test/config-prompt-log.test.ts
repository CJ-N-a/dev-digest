import { describe, it, expect } from 'vitest';
import { loadConfig, isPromptLogVerboseAllowed } from '../src/platform/config.js';

const cfg = (env: Record<string, string>) => loadConfig(env as unknown as NodeJS.ProcessEnv);

/** M4.1 scope 5 / AC5 — verbose only for NODE_ENV=development AND a loopback API_HOST. */
describe('isPromptLogVerboseAllowed', () => {
  for (const host of ['127.0.0.1', '::1', 'localhost']) {
    it(`development + ${host} → allowed`, () => {
      expect(isPromptLogVerboseAllowed('development', host)).toBe(true);
    });
  }
  it('production + loopback → not allowed', () => {
    expect(isPromptLogVerboseAllowed('production', '127.0.0.1')).toBe(false);
  });
  it('test env + loopback → not allowed', () => {
    expect(isPromptLogVerboseAllowed('test', '127.0.0.1')).toBe(false);
  });
  it('development + 0.0.0.0 → not allowed', () => {
    expect(isPromptLogVerboseAllowed('development', '0.0.0.0')).toBe(false);
  });
});

describe('loadConfig — PROMPT_LOG_VERBOSE', () => {
  it('on in development on loopback', () => {
    const c = cfg({ NODE_ENV: 'development', API_HOST: '127.0.0.1', PROMPT_LOG_VERBOSE: 'true' });
    expect(c.promptLogVerbose).toBe(true);
    expect(c.promptLogVerboseIgnored).toBe(false);
  });
  it('production → off and flagged as ignored', () => {
    const c = cfg({ NODE_ENV: 'production', API_HOST: '127.0.0.1', PROMPT_LOG_VERBOSE: 'true' });
    expect(c.promptLogVerbose).toBe(false);
    expect(c.promptLogVerboseIgnored).toBe(true);
  });
  it('API_HOST=0.0.0.0 → off and flagged as ignored', () => {
    const c = cfg({ NODE_ENV: 'development', API_HOST: '0.0.0.0', PROMPT_LOG_VERBOSE: 'true' });
    expect(c.promptLogVerbose).toBe(false);
    expect(c.promptLogVerboseIgnored).toBe(true);
  });
  it('unset or empty → off and not flagged (even in development)', () => {
    for (const v of [undefined, '']) {
      const env: Record<string, string> = { NODE_ENV: 'development', API_HOST: '127.0.0.1' };
      if (v !== undefined) env.PROMPT_LOG_VERBOSE = v;
      const c = cfg(env);
      expect(c.promptLogVerbose).toBe(false);
      expect(c.promptLogVerboseIgnored).toBe(false);
    }
  });
});
