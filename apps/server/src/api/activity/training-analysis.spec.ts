import { describe, it, expect } from '@jest/globals';
import { analyzeIntervals } from './interval-analysis';
const metric = 'power' as const,
  rule = { above: 300, minSeconds: 5 };
const sample = (
  elapsedSec: number,
  powerWatts: number | null,
  paused = false,
) => ({ elapsedSec, powerWatts, paused, heartRateBpm: 125, speedMps: 5 });
const hour = 3600;
describe('original timestamp analysis', () => {
  it('distinguishes equal means in seven one-hour windows before sampling', () => {
    const windows = Array.from({ length: 7 }, (_, i) => ({
      startSec: i * hour,
      endSec: (i + 1) * hour,
    }));
    const ride = (moved: boolean) =>
      analyzeIntervals(
        Array.from({ length: 25200 }, (_, i) =>
          sample(i, i % 30 < 4 || i % 30 === (moved ? 5 : 4) ? 350 : 180),
        ),
        { metric, windows, rule },
      );
    const a = ride(false),
      b = ride(true);
    expect(a.eventCount).toBe(840);
    expect(b.eventCount).toBe(0);
    expect(a.windows.map((w) => w.mean)).toEqual(b.windows.map((w) => w.mean));
    expect(a.windows.map((w) => w.eventCount)).toEqual(Array(7).fill(120));
  });
});
it('splits pauses and recording outages, integrates irregular spans and assigns events at their original start', () => {
  const windows = [
    { startSec: 0, endSec: 5 },
    { startSec: 5, endSec: 10 },
  ];
  const analyze = (times: number[], pause?: number) =>
    analyzeIntervals(
      times.map((t) => sample(t, 350, t === pause)),
      { metric, windows, rule },
    );
  expect(analyze([0, 2, 4, 6, 8]).events).toEqual([
    { startSec: 0, endSec: 9, durationSec: 9, windowIndex: 0 },
  ]);
  expect(analyze([0, 2, 4, 6, 8], 4).eventCount).toBe(0);
  expect(analyze([0, 0.25, 0.5, 0.75, 1, 8, 9]).eventCount).toBe(0);
  expect(
    analyze([0, 0.25, 0.5, 0.75, 1, 8, 9]).windows[0].coverage[0].longestGapSec,
  ).toBe(3);
  const half = analyzeIntervals(
    Array.from({ length: 10 }, (_, i) => sample(i, i < 5 ? 0 : null)),
    { metric, windows: [{ startSec: 0, endSec: 10 }] },
  );
  expect(half.windows[0]).toMatchObject({
    mean: 0,
    coverage: [
      { validPercent: 50, longestGapSec: 5 },
      { validPercent: 100 },
      { validPercent: 100 },
    ],
  });
});
import { compareSessions } from './session-comparison';
it('keeps the gap at lap 3 in two 6x800 sets and excludes recoveries', () => {
  const session = (hashId: string, indices: number[]) => ({
    hashId,
    sportType: 'RUN',
    laps: indices.map((index) => ({
      index,
      distance: index === 7 ? 200 : 800,
      timerTime: 180 + index,
    })),
  });
  const result = compareSessions(
    [session('a', [1, 2, 3, 4, 5, 6, 7]), session('b', [1, 2, 4, 5, 6, 7])],
    { alignment: 'distance', distanceMeters: 800 },
  );
  expect(result.comparableGroups).toBe(5);
  expect(result.items.find((r) => r.index === 3)?.reason).toBe('MISSING_LAP');
  expect(result.items.find((r) => r.index === 7)?.reason).toBe(
    'DISTANCE_MISMATCH',
  );
});
import { strengthVolumes } from './strength-volume';
it('does not convert missing, percentage or bodyweight loads into measured mass', () => {
  const row = {
    hashId: 'a',
    startTime: new Date('2026-12-13T16:01Z'),
    strengthExercises: [
      {
        name: 'Squat',
        exerciseCode: null,
        sets: [
          {
            loadType: 'ABSOLUTE',
            loadValue: 10,
            loadUnit: 'LB',
            completedReps: 2,
            setType: 'WORK',
          },
          {
            loadType: 'ABSOLUTE',
            loadValue: 20,
            loadUnit: 'KG',
            completedReps: 3,
            setType: 'WORK',
          },
          {
            loadType: 'OPEN',
            loadValue: null,
            loadUnit: null,
            completedReps: 4,
            setType: 'WARMUP',
          },
          {
            loadType: 'PERCENT_1RM',
            loadValue: 60,
            loadUnit: 'PERCENT',
            completedReps: 3,
            setType: 'WORK',
          },
        ],
      },
    ],
  };
  const summary = strengthVolumes([row], 'Asia/Shanghai', 'week', 'monday');
  expect(summary).toMatchObject({
    totals: { volumeKg: 69.07, sets: 4, knownLoadSets: 2, reps: 12 },
    items: [{ group: '2026-12-14', volumeKg: 69.07 }],
  });
  expect(
    strengthVolumes([], 'UTC', 'week', 'monday').totals.volumeKg,
  ).toBeNull();
});
import { projectLoadAlternatives } from '@/training-load/load-alternatives';
it('moves a candidate exactly once without changing stored sessions or treating unknown load as rest', () => {
  const sessions = [
    { itemId: 'workout:a', date: '2026-12-13', load: 80 },
    { itemId: 'independent:b', date: '2026-12-15', load: null },
  ];
  const initial = JSON.stringify(sessions);
  const out = projectLoadAlternatives({ ctl: 48, atl: 42 }, sessions, {
    asOf: '2026-12-12',
    horizon: 4,
    proposedSessions: [{ itemId: 'workout:a', date: '2026-12-14' }],
  });
  expect(out?.items[0]).toMatchObject({
    scheduled: { load: 80 },
    proposed: { load: 0 },
  });
  expect(out?.items[1]).toMatchObject({
    scheduled: { load: 0 },
    proposed: { load: 80 },
  });
  expect(out?.items[2].proposed).toMatchObject({ load: null, ctl: null });
  expect(out?.items[3].proposed.ctl).toBeNull();
  expect(JSON.stringify(sessions)).toEqual(initial);
});
import {
  readFitnessTrack,
  readPersonalBests,
} from './training-analytics.query';
it('filters a single source and ranks processed time and distance targets separately', async () => {
  const from = new Date('2026-12-01'),
    to = new Date('2026-12-10'),
    period = { gte: from, lt: to };
  const track = async (q: { where: Record<string, unknown> }) => {
    expect(q.where).toMatchObject({
      userId: 'u',
      source: 'AUTO',
      sport: 'RUN',
      type: 'LTHR',
    });
    return [];
  };
  const activity = { hashId: 'run', startTime: from };
  const db = {
    userFitnessMetric: { findMany: track },
    activityPerformanceTT: {
      findMany: async () => [
        {
          activity,
          targetScaleType: 'TIME',
          targetScaleValue: 60,
          resultDistanceM: 250,
        },
        {
          activity,
          targetScaleType: 'DISTANCE',
          targetScaleValue: 800,
          resultTimeSec: 170,
        },
        {
          activity: { ...activity, hashId: 'slow' },
          targetScaleType: 'DISTANCE',
          targetScaleValue: 800,
          resultTimeSec: 200,
        },
      ],
    },
  } as never;
  await readFitnessTrack(
    db,
    'u',
    {
      sport: 'RUN',
      metric: 'LTHR',
      source: 'AUTO',
      range: { from: '2026-12-01', through: '2026-12-10' },
    },
    period,
  );
  expect(
    await readPersonalBests(db, 'u', 'RUN', period, [
      { type: 'TIME', value: 60 },
      { type: 'DISTANCE', value: 800 },
      { type: 'DISTANCE', value: 1000 },
    ]),
  ).toMatchObject([
    { activityId: 'run', distanceMeters: 250 },
    { activityId: 'run', timeSeconds: 170 },
    { activityId: null },
  ]);
});
