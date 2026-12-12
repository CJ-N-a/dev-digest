import { DevDigestApi } from '../../src/api/client.js';
import type { FindingRes, ReviewRes, RunRes } from '../../src/api/schemas.js';
import type { McpConfig } from '../../src/config.js';
import type { ToolDeps } from '../../src/tools/deps.js';

export const REPO = { id: 'r1', full_name: 'acme/payments-api', extra: 'dropped' };
export const PULL = { id: 'p1', number: 7, title: 'Add rate limiting' };
export const PULL_DETAIL = { id: 'p1', number: 7, files: [{ path: 'a.ts' }, { path: 'b.ts' }] };
export const BLAST = {
  changed_symbols: [
    { name: 'alpha', file: 'src/lib.ts', kind: 'function' },
    { name: 'beta', file: 'src/lib.ts', kind: 'function' },
  ],
  downstream: [
    {
      symbol: 'alpha',
      callers: [
        { name: 'handler', file: 'src/x.ts', line: 12 },
        { name: 'job', file: 'src/y.ts', line: 3 },
      ],
      endpoints_affected: ['GET /items'],
      crons_affected: ['reset-buckets'],
    },
  ],
  summary: '2 changed symbols · 2 callers · 1 endpoints · 1 crons',
  degraded: false,
  reason: null,
  // fields the schema strips
  repo_full_name: 'acme/payments-api',
  head_sha: 'abc',
  caller_facts: {},
};
export const AGENTS = [
  { id: 'a1', name: 'General Reviewer', description: 'General', model: 'm1', enabled: true, system_prompt: 'secret' },
  { id: 'a2', name: 'Security Reviewer', description: 'Sec', model: 'm2', enabled: false, system_prompt: 'secret' },
];

const runBase: RunRes = {
  run_id: 'run-1',
  pr_id: 'p1',
  agent_id: 'a1',
  agent_name: 'General Reviewer',
  status: 'running',
  error: null,
  findings_count: null,
};
export const RUN_RUNNING: RunRes = runBase;
export const RUN_DONE: RunRes = { ...runBase, status: 'done', findings_count: 3 };
export const RUN_FAILED: RunRes = { ...runBase, status: 'failed', error: 'model exploded' };

export function finding(over: Partial<FindingRes> = {}): FindingRes {
  return {
    severity: 'WARNING',
    title: 'T',
    file: 'a.ts',
    start_line: 1,
    rationale: 'because',
    suggestion: null,
    dismissed_at: null,
    ...over,
  };
}

export function makeFindings(n: number, opts: { rationaleChars?: number } = {}): FindingRes[] {
  const sev = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
  return Array.from({ length: n }, (_, i) =>
    finding({
      severity: sev[i % 3]!,
      title: `Finding ${i}`,
      file: `src/f${i % 7}.ts`,
      start_line: i + 1,
      rationale: 'x'.repeat(opts.rationaleChars ?? 40),
      suggestion: 'fix '.repeat(10),
    }),
  );
}

export const REVIEW: ReviewRes = {
  id: 'rv1',
  run_id: 'run-1',
  agent_id: 'a1',
  agent_name: 'General Reviewer',
  kind: 'review',
  verdict: 'request_changes',
  summary: 'Needs work',
  score: 65,
  created_at: '2026-12-10T10:00:00Z',
  findings: [
    finding({ severity: 'SUGGESTION', title: 'Nit', file: 'b.ts', start_line: 5 }),
    finding({ severity: 'CRITICAL', title: 'Secret leaked', file: 'a.ts', start_line: 11, suggestion: 'remove it' }),
    finding({ severity: 'WARNING', title: 'Unchecked', file: 'a.ts', start_line: 20 }),
    finding({ severity: 'CRITICAL', title: 'Dismissed', dismissed_at: '2026-12-10T11:00:00Z' }),
  ],
};

export const CONVENTIONS = {
  last_scan: { at: '2026-12-01T00:00:00Z' },
  items: [
    { rule: 'Use named exports', status: 'accepted', category: 'style', evidence_path: 'src/a.ts', evidence_line_start: 3, evidence_line_end: 9 },
    { rule: 'Pending rule', status: 'pending', category: null, evidence_path: 'src/b.ts', evidence_line_start: null, evidence_line_end: null },
    { rule: 'Rejected rule', status: 'rejected', category: null, evidence_path: 'src/c.ts', evidence_line_start: 1, evidence_line_end: 1 },
  ],
};

/** Fake clock: `sleep` advances `now` without waiting. */
export function makeDeps(fetchFn: typeof fetch, overrides: Partial<McpConfig> = {}): ToolDeps {
  let t = 0;
  const config: McpConfig = {
    apiUrl: 'http://127.0.0.1:3001',
    runTimeoutMs: 10_000,
    pollIntervalMs: 2_000,
    ...overrides,
  };
  return {
    api: new DevDigestApi({ baseUrl: config.apiUrl, fetch: fetchFn }),
    config,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
}
