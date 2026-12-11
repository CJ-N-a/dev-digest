import { describe, it, expect } from 'vitest';
import { ApiError, DevDigestApi } from '../src/api/client.js';
import { createFakeFetch, unreachableFetch } from './helpers/fake-fetch.js';
import { REPO } from './helpers/fixtures.js';

const api = (f: typeof fetch) => new DevDigestApi({ baseUrl: 'http://127.0.0.1:3001', fetch: f });

describe('DevDigestApi', () => {
  it('parses and drops extra fields', async () => {
    const { fetch } = createFakeFetch({ 'GET /repos': () => ({ json: [REPO] }) });
    expect(await api(fetch).listRepos()).toEqual([{ id: 'r1', full_name: 'acme/payments-api' }]);
  });

  it('maps an error envelope to ApiError http', async () => {
    const { fetch } = createFakeFetch({
      'GET /runs/x': () => ({ status: 404, json: { error: { code: 'not_found', message: 'Run not found' } } }),
    });
    await expect(api(fetch).getRun('x')).rejects.toMatchObject({
      kind: 'http',
      status: 404,
      code: 'not_found',
    });
  });

  it('500 without JSON -> http', async () => {
    const { fetch } = createFakeFetch({ 'GET /repos': () => ({ status: 500, json: 'oops not json' }) });
    await expect(api(fetch).listRepos()).rejects.toMatchObject({ kind: 'http', status: 500 });
  });

  it('network failure -> unreachable', async () => {
    await expect(api(unreachableFetch).listRepos()).rejects.toMatchObject({ kind: 'unreachable' });
  });

  it('wrong shape -> invalid_response with path', async () => {
    const { fetch } = createFakeFetch({ 'GET /repos': () => ({ json: [{ nope: 1 }] }) });
    const err = await api(fetch).listRepos().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ kind: 'invalid_response', path: '/repos' });
  });

  it('startReview POSTs {agentId} as JSON; no origin header on any request', async () => {
    const { fetch, calls } = createFakeFetch({
      'POST /pulls/p1/review': () => ({ json: { runs: [{ run_id: 'run-1', agent_id: 'a1', agent_name: 'A' }] } }),
      'GET /repos': () => ({ json: [] }),
    });
    const a = api(fetch);
    await a.startReview('p1', 'a1');
    await a.listRepos();
    expect(calls[0]).toMatchObject({ method: 'POST', body: { agentId: 'a1' } });
    expect(calls[0]!.headers['content-type']).toBe('application/json');
    for (const c of calls) expect(Object.keys(c.headers).map((h) => h.toLowerCase())).not.toContain('origin');
  });
});
