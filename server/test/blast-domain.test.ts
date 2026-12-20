import { describe, it, expect } from 'vitest';
import { toBlastRadius } from '../src/modules/blast/domain-model/blast-radius.js';
import type { BlastResult } from '../src/modules/repo-intel/types.js';

const sym = (name: string, file = 'src/lib.ts') => ({ name, file, kind: 'function' });
const caller = (via: string, file: string, line: number, rank: number, symbol = 'fn') => ({
  file,
  symbol,
  viaSymbol: via,
  line,
  rank,
});
const base = (over: Partial<BlastResult>): BlastResult => ({
  changedSymbols: [sym('alpha'), sym('beta')],
  callers: [],
  impactedEndpoints: [],
  ...over,
});

describe('toBlastRadius', () => {
  it('groups by changed symbol; symbols without callers have no entry', () => {
    const v = toBlastRadius(base({ callers: [caller('alpha', 'src/a.ts', 1, 0.5)] }), 20);
    expect(v.downstream.map((d) => d.symbol)).toEqual(['alpha']);
  });

  it('drops own-file callers (any declaring file) and unknown via symbols', () => {
    const v = toBlastRadius(
      base({
        changedSymbols: [sym('alpha', 'src/lib.ts'), sym('alpha', 'src/lib2.ts')],
        callers: [
          caller('alpha', 'src/lib.ts', 1, 0.9),
          caller('alpha', 'src/lib2.ts', 2, 0.8),
          caller('ghost', 'src/x.ts', 3, 0.7),
          caller('alpha', 'src/ok.ts', 4, 0.1),
        ],
      }),
      20,
    );
    expect(v.downstream).toHaveLength(1);
    expect(v.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/ok.ts']);
  });

  it('dedupes by file:line:symbol', () => {
    const v = toBlastRadius(
      base({ callers: [caller('alpha', 'src/a.ts', 1, 0.5), caller('alpha', 'src/a.ts', 1, 0.5)] }),
      20,
    );
    expect(v.downstream[0]!.callers).toHaveLength(1);
  });

  it('caps per symbol keeping highest rank', () => {
    const callers = [1, 2, 3, 4, 5].map((i) => caller('alpha', `src/f${i}.ts`, i, i / 10));
    const v = toBlastRadius(base({ callers }), 3);
    expect(v.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/f5.ts', 'src/f4.ts', 'src/f3.ts']);
  });

  it('attributes facts to kept caller files only', () => {
    const v = toBlastRadius(
      base({
        callers: [
          caller('alpha', 'src/a.ts', 1, 0.9),
          caller('alpha', 'src/b.ts', 2, 0.8),
          caller('alpha', 'src/c.ts', 3, 0.1),
          caller('beta', 'src/d.ts', 4, 0.05),
        ],
        factsByFile: {
          'src/a.ts': { endpoints: ['GET /z', 'GET /a'], crons: ['job'] },
          'src/b.ts': { endpoints: ['GET /a'], crons: [] },
          'src/c.ts': { endpoints: ['GET /capped'], crons: [] },
        },
      }),
      2,
    );
    const alpha = v.downstream.find((d) => d.symbol === 'alpha')!;
    const beta = v.downstream.find((d) => d.symbol === 'beta')!;
    expect(alpha.endpointsAffected).toEqual(['GET /a', 'GET /z']);
    expect(alpha.cronsAffected).toEqual(['job']);
    expect(beta.endpointsAffected).toEqual([]);
    expect(Object.keys(v.callerFacts).sort()).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('orders groups by top rank, ties alphabetical', () => {
    const v = toBlastRadius(
      base({
        changedSymbols: [sym('alpha'), sym('beta'), sym('gamma')],
        callers: [
          caller('gamma', 'src/g.ts', 1, 0.9),
          caller('beta', 'src/b.ts', 1, 0.5),
          caller('alpha', 'src/a.ts', 1, 0.5),
        ],
      }),
      20,
    );
    expect(v.downstream.map((d) => d.symbol)).toEqual(['gamma', 'alpha', 'beta']);
  });

  it('summary and counts; shared file:line counts once', () => {
    const v = toBlastRadius(
      base({
        callers: [
          caller('alpha', 'src/a.ts', 1, 0.9),
          caller('beta', 'src/a.ts', 1, 0.8),
          caller('beta', 'src/b.ts', 2, 0.7),
        ],
        factsByFile: {
          'src/a.ts': { endpoints: ['GET /x'], crons: ['c'] },
          'src/b.ts': { endpoints: ['GET /y'], crons: [] },
        },
      }),
      20,
    );
    expect(v.summary).toBe('2 changed symbols · 2 callers · 2 endpoints · 1 crons');
  });

  it('passes degraded through', () => {
    const d = toBlastRadius(
      base({ callers: [caller('alpha', 'src/a.ts', 1, 0)], degraded: true, reason: 'no_data' }),
      20,
    );
    expect(d.degraded).toBe(true);
    expect(d.reason).toBe('no_data');
    expect(d.downstream[0]!.endpointsAffected).toEqual([]);
    expect(d.callerFacts).toEqual({});
    const n = toBlastRadius(base({}), 20);
    expect(n.degraded).toBe(false);
    expect(n.reason).toBeNull();
  });

  it('empty', () => {
    const v = toBlastRadius(base({}), 20);
    expect(v.downstream).toEqual([]);
    expect(v.summary).toContain('0 callers');
  });
});
