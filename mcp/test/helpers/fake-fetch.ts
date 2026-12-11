export type FakeReply = { status?: number; json: unknown };
export type FakeRoute = (body: unknown) => FakeReply | Promise<FakeReply>;
export interface FakeCall {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
}

/** Keys look like "GET /repos" or "POST /pulls/p1/review" (path without base URL). */
export function createFakeFetch(routes: Record<string, FakeRoute>) {
  const calls: FakeCall[] = [];
  const fakeFetch = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body, headers: { ...(init?.headers as Record<string, string>) } });
    const route = routes[`${method} ${path}`];
    if (!route) throw new Error(`unexpected request ${method} ${path}`);
    const reply = await route(body);
    const status = reply.status ?? 200;
    return new Response(typeof reply.json === 'string' ? reply.json : JSON.stringify(reply.json), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetch: fakeFetch, calls };
}

export const unreachableFetch = (async () => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
}) as unknown as typeof fetch;
