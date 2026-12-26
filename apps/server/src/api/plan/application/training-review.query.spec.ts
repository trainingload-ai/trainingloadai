import { describe, it, expect, jest } from '@jest/globals';
import {
  resolveReviewPeriod,
  classifyReviewPlan,
  readTrainingReview,
} from './training-review.query';

describe('account-local training review', () => {
  it.each([
    [
      'Asia/Shanghai',
      'monday',
      '2026-03-02',
      '2026-03-01T16:00:00Z',
      '2026-03-08T16:00:00Z',
    ],
    [
      'Asia/Shanghai',
      'sunday',
      '2026-03-08',
      '2026-03-07T16:00:00Z',
      '2026-03-14T16:00:00Z',
    ],
    [
      'America/New_York',
      'monday',
      '2026-03-02',
      '2026-03-02T05:00:00Z',
      '2026-03-09T04:00:00Z',
    ],
    [
      'America/New_York',
      'sunday',
      '2026-03-08',
      '2026-03-08T05:00:00Z',
      '2026-03-15T04:00:00Z',
    ],
  ] as const)(
    'resolves %s %s around DST independently at both boundaries',
    (...[timezone, first, from, gte, lt]) => {
      const period = resolveReviewPeriod(
        { weekOf: '2026-03-08' },
        timezone,
        first,
        new Date('2026-03-16T00:00:00Z'),
      );
      expect(period.range.from).toBe(from);
      expect(period.current).toEqual({ gte: new Date(gte), lt: new Date(lt) });
    },
  );
  it('compares the same local time and excludes the cutoff', () => {
    const period = resolveReviewPeriod(
      { weekOf: '2026-12-09' },
      'Asia/Shanghai',
      'monday',
      new Date('2026-12-12T12:00:00Z'),
    );
    expect(period.previous).toEqual({
      gte: new Date('2026-11-29T16:00:00Z'),
      lt: new Date('2026-12-05T12:00:00Z'),
    });
    expect(period.current.lt).toEqual(new Date('2026-12-12T12:00:00Z'));
  });
});

const workout = (id: string, status = 'PLANNED', day = '2026-12-08') => ({
  id,
  status,
  day,
  links: [] as { activityId: number; manual: boolean }[],
  hasHistory: false,
  completedAt: null as Date | null,
  independent: false,
});
describe('week execution evidence', () => {
  it('keeps ambiguous, moved, future and independent sessions out of the denominator', () => {
    const period = resolveReviewPeriod(
      { weekOf: '2026-12-09' },
      'Asia/Shanghai',
      'monday',
      new Date('2026-12-12T12:00Z'),
    );
    const linked = {
      ...workout('w1', 'DONE'),
      links: [
        { activityId: 1, manual: true },
        { activityId: 1, manual: true },
      ],
    };
    const sessions = [
      linked,
      linked,
      { ...workout('w2', 'DONE'), completedAt: new Date('2026-12-08T03:00Z') },
      workout('w3', 'SKIPPED'),
      workout('w4'),
      workout('w5', 'PLANNED', '2026-12-09'),
      workout('w6', 'PLANNED', '2026-12-13'),
      workout('w7', 'MOVED'),
      { ...workout('i1'), independent: true },
    ];
    expect(
      classifyReviewPlan(sessions, period, new Set(['2026-12-08'])),
    ).toEqual({
      linked: ['w1'],
      manual: ['w2'],
      skipped: ['w3'],
      missed: ['w4'],
      unknown: ['w5'],
      future: ['w6'],
      movedPlaceholder: ['w7'],
      independent: ['i1'],
      completed: 2,
      assessableDue: 4,
      completionRate: 0.5,
    });
  });
  it('does not double count one activity or infer manual completion from stale DONE', () => {
    const period = resolveReviewPeriod(
      { weekOf: '2026-12-09' },
      'Asia/Shanghai',
      'monday',
      new Date('2026-12-12T12:00Z'),
    );
    const auto = (id: string) => ({
      ...workout(id, 'DONE'),
      links: [{ activityId: 1, manual: false }],
    });
    expect(
      classifyReviewPlan(
        [auto('x'), auto('y'), workout('z', 'DONE')],
        period,
        new Set(),
      ),
    ).toMatchObject({ unknown: ['x', 'y', 'z'], completionRate: null });
    expect(
      classifyReviewPlan(
        [auto('x'), { ...auto('y'), links: [{ activityId: 1, manual: true }] }],
        period,
        new Set(),
      ),
    ).toMatchObject({ linked: ['y'], unknown: ['x'], completed: 1 });
  });
});

it('reads only ready activities and calendar preferences for activity access; keeps all rows before paging', async () => {
  const findMany = jest.fn(async (_query: unknown) =>
    Array.from({ length: 55 }, (_, i) => ({
      hashId: 'a' + i,
      timerTime: 60,
      startTime: new Date('2026-12-07T09:00Z'),
    })),
  );
  const db = {
    userSetting: { findUnique: async () => null },
    userBodyMetric: { findFirst: async () => ({ value: 'Asia/Shanghai' }) },
    activity: { findMany },
  };
  const result = await readTrainingReview(db as never, 'u', {
    period: { weekOf: '2026-12-09' },
    asOf: new Date('2026-12-12T12:00:00Z'),
    training: false,
    plan: false,
  });
  expect(result.activities).toMatchObject({ count: 55, durationMinutes: 55 });
  expect(result).not.toHaveProperty('plan');
  expect(result).not.toHaveProperty('load');
  expect(findMany).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(findMany.mock.calls)).not.toMatch(
    /coggan|trimp|fitnessMetricsSnapshot|notes|take/,
  );
});

it('leaves the plan absent and never initializes an empty athlete calendar', async () => {
  const db = {
    userSetting: { findUnique: async () => null },
    userBodyMetric: { findFirst: async () => null },
    activity: { findMany: async () => [] },
    plan: { findFirst: async () => null },
    planWorkout: { findMany: async () => [] },
  };
  const result = await readTrainingReview(db as never, 'empty', {
    period: { weekOf: '2026-12-09' },
    asOf: new Date('2026-12-12T12:00:00Z'),
    training: true,
    plan: true,
  });
  expect(result).toMatchObject({
    activities: { count: 0 },
    load: { total: null },
    plan: { hasPlan: false, completionRate: null },
    limitations: ['NO_ACTIVITIES', 'NO_PLAN'],
  });
});
