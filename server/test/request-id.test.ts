import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { genRequestId } from '../src/platform/request-id.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** M4.1 scope 2 — UUID v4, or a valid incoming x-request-id (<=64 chars, [A-Za-z0-9-]). */
describe('genRequestId', () => {
  it('mints a UUID v4 when nothing is given', () => {
    expect(genRequestId()).toMatch(UUID_V4);
    expect(genRequestId(undefined)).not.toBe(genRequestId(undefined));
  });
  it('reuses a valid incoming id', () => {
    expect(genRequestId('abc-123-DEF')).toBe('abc-123-DEF');
    expect(genRequestId('a'.repeat(64))).toBe('a'.repeat(64));
  });
  it('uses the first value of a repeated header', () => {
    expect(genRequestId(['first-1', 'second-2'])).toBe('first-1');
  });
  for (const [label, bad] of [
    ['too long (65)', 'a'.repeat(65)],
    ['illegal chars', 'abc def'],
    ['injection chars', 'x\nFAKE log line'],
    ['underscore', 'abc_def'],
    ['empty', ''],
  ] as const) {
    it(`replaces an invalid id: ${label}`, () => {
      const id = genRequestId(bad);
      expect(id).not.toBe(bad);
      expect(id).toMatch(UUID_V4);
    });
  }
});

describe('x-request-id response header', () => {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

  it('echoes a valid incoming id', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health', headers: { 'x-request-id': 'my-trace-42' } });
    expect(res.headers['x-request-id']).toBe('my-trace-42');
    await app.close();
  });

  it('replaces an invalid incoming id with a UUID v4', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health', headers: { 'x-request-id': 'bad id!' } });
    expect(res.headers['x-request-id']).toMatch(UUID_V4);
    await app.close();
  });

  it('mints a UUID v4 when no id is sent', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-request-id']).toMatch(UUID_V4);
    await app.close();
  });
});
