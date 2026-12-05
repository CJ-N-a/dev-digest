import { randomUUID } from 'node:crypto';

const VALID_REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

/** M4.1 — reuse a well-formed incoming `x-request-id`, otherwise mint a UUID v4. */
export function genRequestId(incoming?: string | string[]): string {
  const v = Array.isArray(incoming) ? incoming[0] : incoming;
  return v !== undefined && VALID_REQUEST_ID.test(v) ? v : randomUUID();
}
