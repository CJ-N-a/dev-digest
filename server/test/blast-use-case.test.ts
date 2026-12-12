import { describe, it, expect } from 'vitest';
import { GetBlastRadius } from '../src/modules/blast/application-services/get-blast-radius.js';
import type { BlastIndex, BlastLog, BlastPull, BlastPullReader } from '../src/modules/blast/domain-services/ports.js';
import type { BlastResult } from '../src/modules/repo-intel/types.js';
import { NotFoundError } from '../src/platform/errors.js';

const PULL: BlastPull = {
  id: 'p1',
  repoId: 'r1',
  repoFullName: 'acme/api',
  headSha: 'abc',
  changedFiles: ['src/lib.ts', 'README.md'],
};
const RESULT: BlastResult = {
  changedSymbols: [{ name: 'alpha', file: 'src/lib.ts', kind: 'function' }],
  callers: [1, 2, 3].map((i) => ({ file: `src/c${i}.ts`, symbol: 'fn', viaSymbol: 'alpha', line: i, rank: i })),
  impactedEndpoints: [],
  degraded: false,
};

function setup(pull: BlastPull | undefined, cap = 20) {
  const calls: Array<[string, string[]]> = [];
  const logs: Array<{ msg: string; data: Record<string, unknown> }> = [];
  const reader: BlastPullReader = { getPull: async () => pull };
  const index: BlastIndex = {
    getBlastRadius: async (repoId, files) => {
      calls.push([repoId, files]);
      return RESULT;
    },
  };
  const log: BlastLog = { info: (msg, data) => void logs.push({ msg, data }) };
  return { uc: new GetBlastRadius(reader, index, cap), calls, logs, log };
}

describe('GetBlastRadius', () => {
  it('unknown PR → NotFoundError, no index call, no log', async () => {
    const { uc, calls, logs, log } = setup(undefined);
    await expect(uc.execute({ workspaceId: 'w' }, 'p1', log)).rejects.toBeInstanceOf(NotFoundError);
    expect(calls).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });

  it('reads the index once and logs once', async () => {
    const { uc, calls, logs, log } = setup(PULL);
    const rep = await uc.execute({ workspaceId: 'w' }, 'p1', log);
    expect(calls).toEqual([['r1', ['src/lib.ts', 'README.md']]]);
    expect(rep.repoFullName).toBe('acme/api');
    expect(rep.headSha).toBe('abc');
    expect(rep.view.downstream[0]!.symbol).toBe('alpha');
    expect(logs).toHaveLength(1);
    expect(logs[0]!.msg).toBe('blast: read index');
    expect(logs[0]!.data).toMatchObject({ repoId: 'r1', changedFiles: 2, degraded: false, reason: null, callers: 3 });
  });

  it('applies the injected cap', async () => {
    const { uc, log } = setup(PULL, 2);
    const rep = await uc.execute({ workspaceId: 'w' }, 'p1', log);
    expect(rep.view.downstream[0]!.callers).toHaveLength(2);
  });
});
