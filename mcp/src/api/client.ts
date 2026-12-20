import type { z } from 'zod';
import { REQUEST_TIMEOUT_MS } from '../constants.js';
import {
  AgentListRes,
  ApiErrorRes,
  BlastRes,
  ConventionListRes,
  PullDetailRes,
  PullListRes,
  RepoListRes,
  ReviewListRes,
  ReviewStartRes,
  RunRes,
} from './schemas.js';

export type ApiErrorKind = 'unreachable' | 'http' | 'invalid_response';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly path?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Thin typed client of the local DevDigest API. Every response is parsed exactly once, here. */
export class DevDigestApi {
  constructor(private opts: { baseUrl: string; fetch: typeof fetch }) {}

  listRepos() {
    return this.request('GET', '/repos', RepoListRes);
  }
  listPulls(repoId: string) {
    return this.request('GET', `/repos/${encodeURIComponent(repoId)}/pulls`, PullListRes);
  }
  getPull(prId: string) {
    return this.request('GET', `/pulls/${encodeURIComponent(prId)}`, PullDetailRes);
  }
  listAgents() {
    return this.request('GET', '/agents', AgentListRes);
  }
  startReview(prId: string, agentId: string) {
    return this.request('POST', `/pulls/${encodeURIComponent(prId)}/review`, ReviewStartRes, {
      agentId,
    });
  }
  getRun(runId: string) {
    return this.request('GET', `/runs/${encodeURIComponent(runId)}`, RunRes);
  }
  listReviews(prId: string) {
    return this.request('GET', `/pulls/${encodeURIComponent(prId)}/reviews`, ReviewListRes);
  }
  getBlast(prId: string) {
    return this.request('GET', `/pulls/${encodeURIComponent(prId)}/blast`, BlastRes);
  }
  listConventions(repoId: string) {
    return this.request(
      'GET',
      `/repos/${encodeURIComponent(repoId)}/conventions`,
      ConventionListRes,
    );
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    body?: unknown,
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.opts.fetch(this.opts.baseUrl + path, {
        method,
        headers: {
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ApiError('unreachable', String((err as Error)?.message ?? err), undefined, undefined, path);
    }

    let json: unknown;
    let jsonOk = true;
    try {
      json = await res.json();
    } catch {
      jsonOk = false;
    }

    if (!res.ok) {
      const env = jsonOk ? ApiErrorRes.safeParse(json) : undefined;
      const e = env?.success ? env.data.error : undefined;
      throw new ApiError('http', e?.message ?? res.statusText ?? `HTTP ${res.status}`, res.status, e?.code, path);
    }
    if (!jsonOk) {
      throw new ApiError('invalid_response', 'response is not JSON', res.status, undefined, path);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('invalid_response', parsed.error.message, res.status, undefined, path);
    }
    return parsed.data;
  }
}
