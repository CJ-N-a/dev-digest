import { describe, expect, it } from 'vitest';
import {
  comparePerformance,
  measure,
  type FindingFact,
  type RunFact,
} from '../src/modules/agent-performance/domain-model/performance.js';
import { contains, DAY_MS, lastDays, previousPeriod } from '../src/modules/agent-performance/domain-model/period.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const period = lastDays(10, NOW);
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

const run = (over: Partial<RunFact> = {}): RunFact => ({
  agentId: 'a', ranAt: daysAgo(1), status: 'done', model: 'm1', durationMs: 1000, costUsd: 0.1, ...over,
});
const finding = (over: Partial<FindingFact> = {}): FindingFact => ({
  agentId: 'a', ranAt: daysAgo(1), severity: 'WARNING', accepted: false, dismissed: false, ...over,
});
const decisions = (agentId: string, accepted: number, dismissed: number, ranAt = daysAgo(1)) => [
  ...Array.from({ length: accepted }, () => finding({ agentId, ranAt, accepted: true })),
  ...Array.from({ length: dismissed }, () => finding({ agentId, ranAt, dismissed: true })),
];

describe('period', () => {
  it('includes its start and leaves its end to the next period', () => {
    expect(contains(period, period.from)).toBe(true);
    expect(contains(period, period.to)).toBe(false);
    expect(previousPeriod(period)).toEqual({ from: daysAgo(20), to: daysAgo(10) });
  });
});

describe('measure', () => {
  it('counts runs of any status, but takes cost and duration only from done runs', () => {
    const m = measure(
      [
        run({ costUsd: 0.1, durationMs: 1000 }),
        run({ costUsd: 0.3, durationMs: 3000 }),
        run({ status: 'failed', costUsd: 9, durationMs: 90_000 }),
        run({ status: 'running', costUsd: null, durationMs: null }),
      ],
      [],
    );
    expect(m.runs).toBe(4);
    expect(m.totalCostUsd).toBeCloseTo(0.4);
    expect(m.avgCostUsd).toBeCloseTo(0.2);
    expect(m.avgDurationMs).toBe(2000);
    expect(m.runsByStatus).toEqual([
      { status: 'done', count: 2 },
      { status: 'failed', count: 1 },
      { status: 'running', count: 1 },
    ]);
  });

  it('leaves runs without a known price out of the average and counts them', () => {
    const m = measure([run({ costUsd: 0.2 }), run({ costUsd: null })], []);
    expect(m).toMatchObject({ costedRuns: 1, uncostedRuns: 1, totalCostUsd: 0.2, avgCostUsd: 0.2 });
  });

  it('returns null, not zero, for values it cannot calculate', () => {
    expect(measure([], [])).toMatchObject({
      runs: 0, totalCostUsd: null, avgCostUsd: null, avgDurationMs: null, acceptRate: null, lastRunAt: null,
    });
    expect(measure([run({ costUsd: null })], []).totalCostUsd).toBeNull();
  });

  it('divides accepted by decisions; a finding with both marks is accepted', () => {
    const m = measure([run()], [...decisions('a', 2, 1), finding(), finding({ accepted: true, dismissed: true })]);
    expect(m).toMatchObject({ accepted: 3, dismissed: 1, undecided: 1, acceptRate: 0.75 });
  });
});

describe('comparePerformance', () => {
  const agents = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'idle', name: 'Idle' }];

  it('pools all decisions instead of averaging the rates of the agents', () => {
    const p = comparePerformance(agents, [], [...decisions('a', 1, 0), ...decisions('b', 1, 3)], period, 5);
    expect(p.totals.acceptRate).toBe(2 / 5);
  });

  it('puts runs of deleted agents in one row that counts in the totals but is never most active', () => {
    const p = comparePerformance(
      agents,
      [run(), run({ agentId: null }), run({ agentId: null, costUsd: 0.5 }), run({ agentId: 'gone' })],
      [],
      period,
      5,
    );
    expect(p.rows.map((r) => [r.agent?.name ?? null, r.metrics.runs])).toEqual([['A', 1], ['B', 0], ['Idle', 0], [null, 3]]);
    expect(p.totals.runs).toBe(4);
    expect(p.mostActive?.agent.name).toBe('A');
  });

  it('adds both cost breakdowns up to the total, by the model of the run', () => {
    const p = comparePerformance(
      agents,
      [run({ costUsd: 0.1 }), run({ costUsd: 0.2, model: 'm2' }), run({ agentId: 'b', costUsd: 0.7 }), run({ agentId: null, costUsd: 0.05 })],
      [],
      period,
      5,
    );
    const total = (items: { costUsd: number }[]) => items.reduce((sum, i) => sum + i.costUsd, 0);
    expect(total(p.costByAgent)).toBeCloseTo(p.totals.totalCostUsd!, 10);
    expect(total(p.costByModel)).toBeCloseTo(p.totals.totalCostUsd!, 10);
    expect(p.costByModel.map((m) => m.model)).toEqual(['m1', 'm2']);
  });

  it('breaks a tie for most active by the latest run', () => {
    const p = comparePerformance(agents, [run({ ranAt: daysAgo(2) }), run({ agentId: 'b', ranAt: daysAgo(1) })], [], period, 5);
    expect(p.mostActive?.agent.name).toBe('B');
    expect(comparePerformance(agents, [], [], period, 5).mostActive).toBeNull();
  });

  it('compares with the previous period only when both have enough data', () => {
    const before = daysAgo(15);
    const p = comparePerformance(
      agents,
      [run({ costUsd: 0.5 }), run({ ranAt: before, costUsd: 0.8 })],
      [...decisions('a', 4, 1), ...decisions('a', 2, 3, before), ...decisions('b', 5, 0), ...decisions('b', 1, 1, before)],
      period,
      5,
    );
    expect(p.costChangeUsd).toBeCloseTo(-0.3);
    expect(p.totals.runs).toBe(1);
    expect(p.rows.map((r) => r.trend)).toEqual(['up', null, null]);
    expect(comparePerformance(agents, [run()], [], period, 5).costChangeUsd).toBeNull();
  });

  it('spreads every run over the trend', () => {
    const p = comparePerformance(agents, [run({ ranAt: period.from }), run({ ranAt: new Date(NOW.getTime() - 1) })], [], period, 5);
    expect(p.runsTrend).toHaveLength(12);
    expect([p.runsTrend[0], p.runsTrend[11]]).toEqual([1, 1]);
  });
});
