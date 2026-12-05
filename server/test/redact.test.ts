import { describe, it, expect } from 'vitest';
import pino from 'pino';
import { redactSecrets, PINO_REDACT_PATHS } from '../src/platform/redact.js';

/** M4.1 scope 4 — secret patterns: sk-…, sk-or-…, ghp_/gho_/github_pat_…, Bearer …, AKIA…, PEM keys. */
describe('redactSecrets', () => {
  const cases: [string, string][] = [
    ['OpenAI key', 'sk-abcdefghijklmnopqrstuvwxyz0123456789'],
    ['OpenRouter key', 'sk-or-v1-0123456789abcdef0123456789abcdef'],
    ['GitHub ghp_ token', 'ghp_0123456789abcdefghijABCDEFGHIJ012345'],
    ['GitHub gho_ token', 'gho_0123456789abcdefghijABCDEFGHIJ012345'],
    ['GitHub fine-grained PAT', 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz'],
    ['AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
    ['Bearer token', 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature'],
  ];
  for (const [label, secret] of cases) {
    it(`masks ${label}`, () => {
      const out = redactSecrets(`failed: request with ${secret} was rejected`);
      expect(out).not.toContain(secret);
      expect(out).toContain('[redacted]');
      expect(out.startsWith('failed: request with ')).toBe(true);
      expect(out.endsWith(' was rejected')).toBe(true);
    });
  }

  it('masks a whole PEM private key block', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA1234\nabcdEFGH\n-----END RSA PRIVATE KEY-----';
    const out = redactSecrets(`before\n${pem}\nafter`);
    expect(out).not.toContain('MIIEowIBAAKCAQEA1234');
    expect(out).not.toContain('abcdEFGH');
    expect(out).toBe('before\n[redacted]\nafter');
  });

  it('leaves normal text, short sk- words and code intact', () => {
    const text = 'Add rate limiting to /api; see task-force sk-1 and ghp_short. const x = 1;';
    expect(redactSecrets(text)).toBe(text);
  });
});

describe('PINO_REDACT_PATHS (AC6)', () => {
  it('covers authorization, cookie and apiKey paths', () => {
    expect(PINO_REDACT_PATHS).toEqual(
      expect.arrayContaining(['req.headers.authorization', 'req.headers.cookie', '*.apiKey', '*.api_key', '*.token', '*.secret', '*.password']),
    );
  });

  it('pino output masks authorization / cookie headers and apiKey fields, keeps the rest', () => {
    const lines: string[] = [];
    const logger = pino(
      { redact: { paths: PINO_REDACT_PATHS, censor: '[redacted]' } },
      { write: (s: string) => void lines.push(s) },
    );
    logger.info(
      {
        req: { method: 'GET', headers: { authorization: 'Bearer SECRET_AUTH_1', cookie: 'sid=SECRET_COOKIE_2', accept: 'json' } },
        cfg: { apiKey: 'SECRET_KEY_3', password: 'SECRET_PW_4', name: 'visible' },
      },
      'hello',
    );
    const out = lines.join('');
    for (const s of ['SECRET_AUTH_1', 'SECRET_COOKIE_2', 'SECRET_KEY_3', 'SECRET_PW_4']) {
      expect(out).not.toContain(s);
    }
    const rec = JSON.parse(out);
    expect(rec.req.headers.authorization).toBe('[redacted]');
    expect(rec.req.headers.accept).toBe('json');
    expect(rec.cfg.name).toBe('visible');
  });
});
