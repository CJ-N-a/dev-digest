import { describe, it, expect } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { errorMessage, withToolErrors, ToolError } from '../src/tools/errors.js';
import { makeDeps } from './helpers/fixtures.js';
import { unreachableFetch } from './helpers/fake-fetch.js';

const URL_ = 'http://127.0.0.1:3001';

describe('errorMessage', () => {
  it('ToolError passes through', () => expect(errorMessage(new ToolError('do X'), URL_)).toBe('do X'));
  it('unreachable', () =>
    expect(errorMessage(new ApiError('unreachable', 'x'), URL_)).toContain('./scripts/dev.sh'));
  it('429', () => expect(errorMessage(new ApiError('http', 'x', 429), URL_)).toContain('wait a minute'));
  it('5xx', () =>
    expect(errorMessage(new ApiError('http', 'boom', 500, 'internal'), URL_)).toContain('DevDigest API error (internal): boom'));
  it('other http', () =>
    expect(errorMessage(new ApiError('http', 'bad', 422, 'validation_error'), URL_)).toContain('rejected the request (422 validation_error)'));
  it('invalid_response', () =>
    expect(errorMessage(new ApiError('invalid_response', 'x', 200, undefined, '/repos'), URL_)).toContain('out of sync'));
  it('unknown error is clipped', () =>
    expect(errorMessage(new Error('e'.repeat(500)), URL_).length).toBeLessThan(260));
});

describe('withToolErrors', () => {
  it('returns isError without stack', async () => {
    const r = await withToolErrors(makeDeps(unreachableFetch), async () => {
      throw new Error('boom');
    });
    expect(r.isError).toBe(true);
    const text = (r.content[0] as { text: string }).text;
    expect(text).toContain('boom');
    expect(text).not.toContain('at ');
  });
});
