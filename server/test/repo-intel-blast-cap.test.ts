import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';

/**
 * M7 — MAX_CALLERS_PER_SYMBOL is a per-changed-symbol cap, not a global slice.
 * Hermetic: the service's repository is patched (no Postgres).
 */
function build(): RepoIntelService {
  const container = {
    config: { repoIntelEnabled: true },
    db: {} as never,
    codeIndex: {} as never,
  } as never;
  const svc = new RepoIntelService(container);
  const decl = (name: string) => ({
    path: 'src/lib.ts',
    name,
    kind: 'function',
    line: 1,
    endLine: 2,
    exported: true,
    signature: null,
  });
  const callers = [
    ...Array.from({ length: 25 }, (_, i) => ({
      fromPath: `src/a${i}.ts`,
      toSymbol: 'alpha',
      line: 5,
      rank: 1 - i * 0.02,
    })),
    ...[0.1, 0.09, 0.08].map((rank, i) => ({
      fromPath: `src/b${i}.ts`,
      toSymbol: 'beta',
      line: 7,
      rank,
    })),
  ];
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => ({ status: 'full' }),
    getSymbolRows: async (_r: string, paths: string[]) =>
      paths.includes('src/lib.ts') ? [decl('alpha'), decl('beta')] : [],
    getResolvedCallers: async () => callers,
    getFileFacts: async () => [],
  };
  return svc;
}

describe('RepoIntel facade — per-symbol caller cap', () => {
  it('keeps 20 alpha and 3 beta callers, rank-sorted', async () => {
    const blast = await build().getBlastRadius('r1', ['src/lib.ts']);
    expect(blast.degraded).toBe(false);
    expect(blast.callers.filter((c) => c.viaSymbol === 'alpha')).toHaveLength(20);
    expect(blast.callers.filter((c) => c.viaSymbol === 'beta')).toHaveLength(3);
    const ranks = blast.callers.map((c) => c.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  });
});
