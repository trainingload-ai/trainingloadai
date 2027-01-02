import { describe, it, expect, jest } from '@jest/globals';
import { readTrainingDay } from './training-context.query';
const asOf = new Date('2026-12-12T17:00:00Z');
const zone = () => ({
  userBodyMetric: { findFirst: async () => ({ value: 'Asia/Shanghai' }) },
  userSetting: { findUnique: async () => null },
});
describe('daily training evidence', () => {
  it('uses local start, not end, for a swim crossing midnight without fetching optional blocks', async () => {
    const findMany = jest.fn(async () => []);
    const day = await readTrainingDay(
      { ...zone(), activity: { findMany } } as never,
      'u',
      { asOf, sport: 'SWIM', training: false, plan: false },
    );
    expect(day.review.range).toEqual({
      from: '2026-12-13',
      through: '2026-12-13',
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              userId: 'u',
              sportType: 'SWIM',
              startTime: { gte: new Date('2026-12-12T16:00:00Z'), lt: asOf },
            },
          ]),
        },
      }),
    );
    for (const [q] of findMany.mock.calls as unknown as [{ select: object }][])
      expect(q.select).not.toHaveProperty('fitnessMetricsSnapshot');
    expect(day.review).not.toHaveProperty('plan');
    expect(day.review).not.toHaveProperty('load');
  });
});
import { readCalendar } from './training-context.query';
it('only reads the authorized kind with a user fence, omitting notes even on detail', async () => {
  const findMany = jest.fn(async () => []);
  await readCalendar({ calendarDayMarker: { findMany } } as never, 'u', {
    kinds: ['marker'],
    id: 'x',
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 'x', userId: 'u' },
      select: { id: true, date: true, type: true },
    }),
  );
});
import {
  findActivities,
  inspectActivity,
} from '@/api/activity/activity-evidence.query';
it('restricts search to ready starts and reads only requested strength fields', async () => {
  const findMany = jest.fn(async () => []);
  const findFirst = jest.fn(async () => null);
  const db = { ...zone(), activity: { findMany, findFirst } } as never;
  await findActivities(db, 'u', {
    range: { from: '2026-12-12', through: '2026-12-12' },
    query: '6%_800',
    asOf,
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        AND: expect.arrayContaining([
          expect.objectContaining({
            userId: 'u',
            activityName: { contains: '6\\%\\_800', mode: 'insensitive' },
            startTime: {
              gte: new Date('2026-12-11T16:00Z'),
              lt: new Date('2026-12-12T16:00Z'),
            },
          }),
          { state: 1, mergedIntoActivityId: null },
        ]),
      },
    }),
  );
  await inspectActivity(db, 'u', 'hash', ['strength']);
  const query = JSON.stringify(findFirst.mock.calls);
  expect(query).toContain('completedReps');
  expect(query).toContain('hashId');
  expect(query).not.toMatch(
    /notes|plannedSetGroup|laps|avgPower|Lat|activityZones|description|fileKey/,
  );
});
import { readHealthSummary } from '@/health-data/health-summary.query';
it('counts a real zero and ignores a withdrawal and missing sleep/HRV independently', async () => {
  const base = {
    date: new Date('2026-12-11'),
    value: 0,
    unit: 's',
    selectedProvider: 'APPLE_HEALTH',
    semanticVersion: 0,
    revisions: [],
  };
  const findMany = jest.fn(async () => [
    { ...base, metricType: 'SLEEP_AWAKE_SECONDS' },
    {
      ...base,
      value: 50,
      metricType: 'HRV_SDNN_MS',
      semanticVersion: 1,
      revisions: [{ status: 'WITHDRAWN', version: 1 }],
    },
  ]);
  const rows = await readHealthSummary(
    { userDailyHealthMetric: { findMany } } as never,
    'u',
    { from: '2026-12-11', through: '2026-12-12' },
    ['sleep', 'recovery'],
  );
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        metric: 'SLEEP_AWAKE_SECONDS',
        validDays: 1,
        average: 0,
      }),
      expect.objectContaining({
        metric: 'SLEEP_ASLEEP_SECONDS',
        validDays: 0,
        average: null,
      }),
      expect.objectContaining({
        metric: 'HRV_SDNN_MS',
        validDays: 0,
        latest: null,
      }),
    ]),
  );
  expect(JSON.stringify(findMany.mock.calls)).not.toMatch(
    /DIETARY|BODY_MASS|evidence|sourceBreakdown/,
  );
});
import { readProfileSections } from '@/api/user/profile-sections.query';
it('returns a configured 50 m pool without activity history or thresholds, surfaces a failed query', async () => {
  const findMany = async () => [
    { category: 'SWIM_POOL_LENGTH', value: '50', updatedAt: asOf },
    { category: 'SWIM_POOL_LENGTH_UNIT', value: 'METER', updatedAt: asOf },
  ];
  expect(
    await readProfileSections(
      { userSetting: { findMany } } as never,
      'u',
      asOf,
      ['pool'],
    ),
  ).toMatchObject({
    pool: { poolLength: 50, poolLengthUnit: 'METER', isCustomConfigured: true },
  });
  await expect(
    readProfileSections(
      {
        userSetting: {
          findMany: async () => {
            throw Error('offline');
          },
        },
      } as never,
      'u',
      asOf,
      ['pool'],
    ),
  ).rejects.toThrow('offline');
});
it('separates no history, unadopted estimates and explicit threshold configuration', async () => {
  const metric = {
    sport: 'CYCLING',
    type: 'FTP',
    value: 225,
    source: 'ESTIMATED',
    recordedAt: asOf,
  };
  const read = (rows: object[]) =>
    readProfileSections(
      { userFitnessMetric: { findMany: async () => rows } } as never,
      'u',
      asOf,
      ['thresholds'],
      'CYCLING',
    );
  expect((await read([])).fitness?.[0].status).toBe('NO_HISTORY');
  expect((await read([metric])).fitness?.[0]).toMatchObject({
    status: 'MISSING_THRESHOLDS',
    missing: ['FTP_OR_CP', 'LTHR'],
    values: [{ source: 'ESTIMATED' }],
  });
  expect(
    (
      await read([
        metric,
        { ...metric, value: 224, source: 'AUTO' },
        { ...metric, source: 'MANUAL' },
        { ...metric, type: 'LTHR', value: 155, source: 'MANUAL' },
      ])
    ).fitness?.[0],
  ).toMatchObject({
    status: 'READY',
    values: [
      { type: 'FTP', value: 225, source: 'MANUAL' },
      { type: 'LTHR', value: 155 },
    ],
  });
});
