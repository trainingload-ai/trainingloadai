import { describe, expect, it, jest } from '@jest/globals';
import { SportType, ZoneBase, ZoneType } from '@prisma/client';
import { HeartRateService } from '@/heart-rate/heart-rate.service';
import { powerService } from '@/power/power.service';
import { PaceService } from '../pace.service';

const HRR_SETTING_ZONES = [
  { order: 1, name: 'Z1', color: '#94a3b8', min: 110, max: 123 },
  { order: 2, name: 'Z2', color: '#38bdf8', min: 123, max: 136 },
  { order: 3, name: 'Z3', color: '#22c55e', min: 136, max: 149 },
  { order: 4, name: 'Z4', color: '#f59e0b', min: 149, max: 162 },
  { order: 5, name: 'Z5', color: '#ef4444', min: 162, max: 175 },
];

const CUSTOM_PACE_SETTING_ZONES = [
  { order: 1, name: 'Z1', color: '#94a3b8', min: 490, max: 566 },
  { order: 2, name: 'Z2', color: '#38bdf8', min: 432, max: 490 },
  { order: 3, name: 'Z3', color: '#22c55e', min: 387, max: 432 },
  { order: 4, name: 'Z4', color: '#f59e0b', min: 360, max: 387 },
  { order: 5, name: 'Z5', color: '#ef4444', min: 320, max: 360 },
];

const POWER_SETTING_ZONES = [
  { order: 1, name: 'Z1', color: '#94a3b8', min: 0, max: 150 },
  { order: 2, name: 'Z2', color: '#38bdf8', min: 150, max: 205 },
  { order: 3, name: 'Z3', color: '#22c55e', min: 205, max: 245 },
  { order: 4, name: 'Z4', color: '#f59e0b', min: 245, max: 285 },
  { order: 5, name: 'Z5', color: '#ef4444', min: 285, max: 330 },
];

describe('Overview zone distribution effective-window truncation and canonical boundaries', () => {
  it('HeartRate: truncates pre-change MHR activities, stabilizes HRR 110-175 bounds, and keeps intensity aligned', async () => {
    const effectiveIso = '2026-12-27T20:19:00.000Z';
    const preChangeRun = new Date('2026-12-22T08:00:00.000Z');
    const postChangeRun1 = new Date('2026-12-30T08:00:00.000Z');
    const postChangeRun2 = new Date('2027-01-01T08:55:00.000Z');

    const findManyZones = jest.fn(
      async (args: {
        where?: { activity?: { AND?: Array<{ startTime?: { gte?: Date } }> } };
      }) => {
        const gte = args?.where?.activity?.AND?.[0]?.startTime?.gte;
        const allRows = [
          // Older pre-change MHR activity (88-105 .. 159-250 bpm) that must be excluded.
          {
            activity: { sportType: SportType.RUN, startTime: preChangeRun },
            order: 1,
            name: 'Old MHR Z1',
            min: 88,
            max: 105,
            duration: 1000,
            avg: 95,
          },
          {
            activity: { sportType: SportType.RUN, startTime: preChangeRun },
            order: 5,
            name: 'Old MHR Z5',
            min: 159,
            max: 250,
            duration: 500,
            avg: 168,
          },
          // Newer HRR activities (110-175 bpm) that must be included.
          {
            activity: { sportType: SportType.RUN, startTime: postChangeRun2 },
            order: 2,
            name: 'Z2',
            min: 123,
            max: 136,
            duration: 900,
            avg: 130,
          },
          {
            activity: { sportType: SportType.RUN, startTime: postChangeRun1 },
            order: 3,
            name: 'Z3',
            min: 136,
            max: 149,
            duration: 600,
            avg: 142,
          },
        ];
        return gte
          ? allRows.filter(
              (row) => row.activity.startTime.getTime() >= gte.getTime(),
            )
          : allRows;
      },
    );

    const prisma = {
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-hr-1',
            sportType: SportType.RUN,
            zoneType: ZoneType.HEART_RATE,
            benchmark: ZoneBase.HRR,
            zones: HRR_SETTING_ZONES,
            rawPayload: null,
            createdAt: new Date(effectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => [
          {
            sport: SportType.RUN,
            type: 'AET_HR',
            source: 'MANUAL',
            value: 140,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: SportType.RUN,
            type: 'LTHR',
            source: 'MANUAL',
            value: 160,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ]),
      },
    };
    const userService = {
      getHeartRateZoneSetting: jest.fn(async () => ({
        benchmark: ZoneBase.HRR,
        zones: HRR_SETTING_ZONES,
      })),
    };

    const service = new HeartRateService(
      { zones: () => ({ findMany: findManyZones }) } as never,
      prisma as never,
      {} as never,
      userService as never,
      {} as never,
    );

    const [dist] = await service.getHeartRateZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      SportType.RUN,
    );

    expect(dist.truncatedByZoneChange).toBe(true);
    expect(dist.zoneEffectiveFrom).toBe(effectiveIso);
    expect(dist.zones).toHaveLength(5);
    expect(dist.zones[0]).toMatchObject({
      order: 1,
      min: 110,
      max: 123,
      duration: 0,
      percent: 0,
    });
    expect(dist.zones[1]).toMatchObject({
      order: 2,
      min: 123,
      max: 136,
      duration: 900,
      percent: 60,
    });
    expect(dist.zones[2]).toMatchObject({
      order: 3,
      min: 136,
      max: 149,
      duration: 600,
      percent: 40,
    });
    expect(dist.zones[4]).toMatchObject({
      order: 5,
      min: 162,
      max: 175,
      duration: 0,
      percent: 0,
    });
    // Intensity summary must sum only the 1500s of post-change runs (zero pre-change MHR seconds).
    expect(dist.intensity).toMatchObject({
      low: 900,
      mid: 600,
      high: 0,
    });
    // Deterministic descending orderBy and truncated gte bound must be passed to DB query.
    expect(findManyZones).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { activity: { startTime: 'desc' } },
          { activityId: 'desc' },
          { order: 'asc' },
        ],
      }),
    );
    const queryArg = findManyZones.mock.calls[0]?.[0] as {
      where: { activity: { AND: Array<{ startTime?: { gte: Date } }> } };
    };
    expect(queryArg.where.activity.AND[0].startTime?.gte.toISOString()).toBe(
      effectiveIso,
    );
  });

  it('Pace: returns 0-duration CUSTOM bounds when no post-change run exists, and excludes older Daniels runs after a new run arrives', async () => {
    const effectiveIso = '2027-01-01T19:14:21.805Z';
    const preChangeDanielsRun = new Date('2027-01-01T08:55:12.000Z');
    const postChangeCustomRun = new Date('2027-01-02T07:30:00.000Z');

    const storedRows = [
      {
        activity: { sportType: SportType.RUN, startTime: preChangeDanielsRun },
        order: 1,
        name: 'Z1 Easy (E)',
        min: 0.455,
        max: 0.571,
        duration: 1800,
        avg: 0.51,
      },
    ];

    const findManyZones = jest.fn(async () => storedRows);
    const prisma = {
      userZoneSetting: {
        findFirst: jest.fn(async () => ({
          benchmark: ZoneBase.CUSTOM,
          zones: CUSTOM_PACE_SETTING_ZONES,
        })),
      },
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-pace-1',
            sportType: SportType.RUN,
            zoneType: ZoneType.PACE,
            benchmark: ZoneBase.CUSTOM,
            zones: CUSTOM_PACE_SETTING_ZONES,
            rawPayload: null,
            createdAt: new Date(effectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => []),
      },
    };

    const service = new PaceService(
      prisma as never,
      {} as never,
      { zones: () => ({ findMany: findManyZones }) } as never,
      {} as never,
    );

    // Phase 1: no post-change run yet -> all 5 CUSTOM zones rendered with 0 duration.
    const [beforeNewRun] = await service.getPaceZonesDistribution(
      [{ start: '2026-12-26T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      SportType.RUN,
    );
    expect(beforeNewRun.truncatedByZoneChange).toBe(true);
    expect(beforeNewRun.zoneEffectiveFrom).toBe(effectiveIso);
    expect(beforeNewRun.zones).toHaveLength(5);
    expect(beforeNewRun.zones[0]).toMatchObject({
      order: 1,
      min: 490,
      max: 566,
      boundUnit: 'SEC_PER_KM',
      boundSource: 'SETTING_CUSTOM',
      duration: 0,
      percent: 0,
    });
    expect(beforeNewRun.zones[4]).toMatchObject({
      order: 5,
      min: 320,
      max: 360,
      duration: 0,
      percent: 0,
    });
    expect(beforeNewRun.intensity).toBeUndefined();

    // Phase 2: new run arrives after effectiveIso -> only post-change run counts; Daniels run excluded.
    storedRows.unshift({
      activity: { sportType: SportType.RUN, startTime: postChangeCustomRun },
      order: 2,
      name: 'Z2',
      min: 0.432,
      max: 0.49,
      duration: 1200,
      avg: 0.46,
    });
    const [afterNewRun] = await service.getPaceZonesDistribution(
      [{ start: '2026-12-26T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      SportType.RUN,
    );
    expect(afterNewRun.truncatedByZoneChange).toBe(true);
    expect(afterNewRun.zones[0]).toMatchObject({
      order: 1,
      min: 490,
      max: 566,
      duration: 0,
      percent: 0,
    });
    expect(afterNewRun.zones[1]).toMatchObject({
      order: 2,
      min: 432,
      max: 490,
      boundUnit: 'SEC_PER_KM',
      boundSource: 'SETTING_CUSTOM',
      duration: 1200,
      percent: 100,
    });
  });

  it('Pace SWIM: preserves current SEC_PER_100M setting boundaries over historical activity bounds', async () => {
    const prisma = {
      userZoneSetting: {
        findFirst: jest.fn(async () => ({
          benchmark: ZoneBase.TP,
          zones: [{ order: 1, name: 'Z1', min: 80, max: 100 }],
        })),
      },
      userZoneSettingVersion: {
        findMany: jest.fn(async () => []),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => []),
      },
    };
    const userService = {
      getComposedUserProfile: jest.fn(async () => ({ tp: 1 })),
    };
    const activityRead = {
      zones: () => ({
        findMany: jest.fn(async () => [
          {
            activity: {
              sportType: SportType.SWIM,
              startTime: new Date('2026-12-20T08:00:00.000Z'),
            },
            order: 1,
            name: 'Legacy Swim Z1',
            min: 1.5,
            max: 1.8,
            duration: 900,
            avg: 1.6,
          },
        ]),
      }),
    };

    const service = new PaceService(
      prisma as never,
      {} as never,
      activityRead as never,
      userService as never,
    );

    const [dist] = await service.getPaceZonesDistribution(
      [{ start: '2026-12-01', end: '2026-12-31' }],
      'athlete-1',
      SportType.SWIM,
    );
    expect(dist.truncatedByZoneChange).toBe(false);
    expect(dist.zoneEffectiveFrom).toBeNull();
    expect(dist.zones[0]).toMatchObject({
      order: 1,
      min: 100,
      max: 125,
      boundUnit: 'SEC_PER_100M',
      boundSource: 'SETTING_RESOLVED',
      duration: 900,
      percent: 100,
    });
  });

  it('Power: truncates pre-change rides, skips DB query for historical ranges before effectiveFrom, and reports non-truncated windows', async () => {
    const effectiveIso = '2026-12-25T12:00:00.000Z';
    const findManyZones = jest.fn(async () => [
      {
        activity: {
          sportType: SportType.CYCLING,
          startTime: new Date('2026-12-20T08:00:00.000Z'),
        },
        order: 1,
        name: 'Old Power Z1',
        min: 0,
        max: 120,
        duration: 1800,
        avg: 110,
      },
      {
        activity: {
          sportType: SportType.CYCLING,
          startTime: new Date('2026-12-28T08:00:00.000Z'),
        },
        order: 3,
        name: 'Z3',
        min: 205,
        max: 245,
        duration: 900,
        avg: 225,
      },
    ]);

    const prisma = {
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-pwr-1',
            sportType: SportType.CYCLING,
            zoneType: ZoneType.POWER,
            benchmark: ZoneBase.FTP,
            zones: POWER_SETTING_ZONES,
            rawPayload: null,
            createdAt: new Date(effectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => [
          {
            sport: SportType.CYCLING,
            type: 'FTP',
            source: 'MANUAL',
            value: 260,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ]),
      },
    };
    const userService = {
      getPowerZoneSettingResolved: jest.fn(async () => ({
        benchmark: ZoneBase.FTP,
        zones: POWER_SETTING_ZONES,
      })),
    };

    const service = new powerService(
      {} as never,
      prisma as never,
      userService as never,
      { zones: () => ({ findMany: findManyZones }) } as never,
    );

    const [historicalRange, spanningRange, postChangeRange] =
      await service.getPowerZonesDistribution(
        [
          // Completely before effectiveFrom -> must skip t_activity_zone query.
          { start: '2026-12-01', end: '2026-12-20' },
          // Spans effectiveFrom -> truncated and excludes 12-20 ride.
          { start: '2026-12-15', end: '2026-12-31' },
          // Starts after effectiveFrom -> not truncated.
          { start: '2026-12-26', end: '2026-12-31' },
        ],
        'athlete-1',
        SportType.CYCLING,
      );

    expect(findManyZones).toHaveBeenCalledTimes(2);

    expect(historicalRange.truncatedByZoneChange).toBe(true);
    expect(historicalRange.zoneEffectiveFrom).toBe(effectiveIso);
    expect(historicalRange.intensity).toBeUndefined();
    expect(historicalRange.zones).toHaveLength(5);
    expect(historicalRange.zones.every((z) => z.duration === 0)).toBe(true);

    expect(spanningRange.truncatedByZoneChange).toBe(true);
    expect(spanningRange.zones[0]).toMatchObject({
      order: 1,
      min: 0,
      max: 150,
      duration: 0,
    });
    expect(spanningRange.zones[2]).toMatchObject({
      order: 3,
      min: 205,
      max: 245,
      duration: 900,
      percent: 100,
    });
    expect(spanningRange.intensity).toMatchObject({
      low: 0,
      mid: 900,
      high: 0,
    });

    expect(postChangeRange.truncatedByZoneChange).toBe(false);
    expect(postChangeRange.zoneEffectiveFrom).toBe(effectiveIso);
  });
});

describe('Activity detail zone GET endpoints remain strictly read-only when persisted rows exist', () => {
  const activity = {
    id: 101,
    userId: 'athlete-1',
    hashId: 'act-readonly-hash',
    sportType: SportType.RUN,
    startTime: new Date('2026-12-20T08:00:00.000Z'),
  };

  it('PaceService.getPaceZones returns persisted Daniels rows without reading Parquet or mutating DB even when current zones changed', async () => {
    const persisted = [
      {
        name: 'Z1 Easy (E)',
        order: 1,
        duration: 1200,
        percent: 100,
        min: 0.455,
        max: 0.571,
        avg: 0.5,
        color: '#94a3b8',
      },
    ];
    const prisma = { $transaction: jest.fn() };
    const sensorDataService = { getRecordSeriesMulti: jest.fn() };
    const userService = {
      getComposedUserProfile: jest.fn(),
      getPaceZoneSettingResolved: jest.fn(async () => ({
        benchmark: ZoneBase.CUSTOM,
        zones: [{ order: 1, name: 'Custom Z1', min: 0.49, max: 0.566 }],
      })),
    };
    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      {
        findReadyByHashId: jest.fn(async () => activity),
        zones: () => ({ findMany: jest.fn(async () => persisted) }),
      } as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res.zones).toHaveLength(1);
    expect(res.zones[0]).toMatchObject({
      name: 'Z1 Easy (E)',
      min: 0.455,
      max: 0.571,
      duration: 1200,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(userService.getPaceZoneSettingResolved).not.toHaveBeenCalled();
  });

  it('HeartRateService.getHeartRateZones returns persisted MHR rows strictly read-only when current HRR zones differ, and backfills only when empty', async () => {
    const persisted = [
      {
        name: 'Z1',
        order: 1,
        duration: 1000,
        percent: 100,
        min: 88,
        max: 105,
        avg: 96,
        color: '#94a3b8',
      },
    ];
    const prisma = { $transaction: jest.fn() };
    const sensorDataService = { getRecordSeriesMulti: jest.fn() };
    const userService = {
      getComposedUserProfile: jest.fn(async () => ({ maxHeartRate: 175 })),
      getHeartRateZoneSetting: jest.fn(async () => ({
        benchmark: ZoneBase.HRR,
        zones: HRR_SETTING_ZONES,
      })),
    };

    const readOnlyService = new HeartRateService(
      {
        findReadyByHashId: jest.fn(async () => activity),
        zones: () => ({ findMany: jest.fn(async () => persisted) }),
      } as never,
      prisma as never,
      {} as never,
      userService as never,
      sensorDataService as never,
    );

    const existing = await readOnlyService.getHeartRateZones(activity.hashId, {
      userId: activity.userId,
    });
    expect(existing?.zones[0]).toMatchObject({
      min: 88,
      max: 105,
      duration: 1000,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();

    // When persisted rows are empty, backfill still runs.
    const backfillSensor = {
      getRecordSeriesMulti: jest.fn(async () => [
        { time: '2026-12-20T08:00:00.000Z', heartRate: 120 },
        { time: '2026-12-20T08:00:01.000Z', heartRate: 130 },
      ]),
    };
    const backfillService = new HeartRateService(
      {
        findReadyByHashId: jest.fn(async () => activity),
        zones: () => ({ findMany: jest.fn(async () => []) }),
      } as never,
      prisma as never,
      {} as never,
      userService as never,
      backfillSensor as never,
    );
    const backfilled = await backfillService.getHeartRateZones(
      activity.hashId,
      { userId: activity.userId, readOnly: true },
    );
    expect(backfillSensor.getRecordSeriesMulti).toHaveBeenCalledTimes(1);
    expect(backfilled?.zones).toHaveLength(5);
  });

  it('powerService.getPowerZones returns persisted power rows strictly read-only even when current FTP zones changed', async () => {
    const persisted = [
      {
        name: 'Legacy Z1',
        order: 1,
        duration: 600,
        percent: 100,
        min: 0,
        max: 120,
        avg: 110,
        color: '#94a3b8',
      },
    ];
    const prisma = { $transaction: jest.fn() };
    const sensorDataService = { getRecordSeriesMulti: jest.fn() };
    const userService = {
      getComposedUserProfile: jest.fn(),
      getPowerZoneSettingResolved: jest.fn(async () => ({
        benchmark: ZoneBase.FTP,
        zones: POWER_SETTING_ZONES,
      })),
    };
    const service = new powerService(
      sensorDataService as never,
      prisma as never,
      userService as never,
      {
        findReadyByHashId: jest.fn(async () => ({
          ...activity,
          sportType: SportType.CYCLING,
        })),
        zones: () => ({ findMany: jest.fn(async () => persisted) }),
      } as never,
    );

    const res = await service.getPowerZones(activity.hashId, {
      userId: activity.userId,
    });
    expect(res?.zones[0]).toMatchObject({
      name: 'Legacy Z1',
      min: 0,
      max: 120,
      duration: 600,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(userService.getPowerZoneSettingResolved).not.toHaveBeenCalled();
  });
});

describe('Overview zone distribution per-sport truncation when sportType is "all" or omitted', () => {
  it('HeartRate sportType="all": filters pre-change RUN MHR rows, keeps post-change RUN HRR and unchanged CYCLING rows, and aligns intensity', async () => {
    const runEffectiveIso = '2026-12-27T20:19:00.000Z';
    const findManyZones = jest.fn(async (_args?: unknown) => [
      // Pre-change RUN MHR (12-22) -> must be excluded.
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-22T08:00:00.000Z'),
        },
        order: 5,
        name: 'Old RUN MHR Z5',
        min: 159,
        max: 250,
        duration: 1000,
        avg: 170,
      },
      // Unchanged CYCLING activity (12-22) -> must be retained.
      {
        activity: {
          sportType: SportType.CYCLING,
          startTime: new Date('2026-12-22T10:00:00.000Z'),
        },
        order: 2,
        name: 'Cycling Z2',
        min: 120,
        max: 138,
        duration: 500,
        avg: 130,
      },
      // Post-change RUN HRR (12-30) -> must be retained.
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-30T08:00:00.000Z'),
        },
        order: 3,
        name: 'Run HRR Z3',
        min: 136,
        max: 149,
        duration: 700,
        avg: 145,
      },
    ]);

    const prisma = {
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-hr-run-only',
            sportType: SportType.RUN,
            zoneType: ZoneType.HEART_RATE,
            benchmark: ZoneBase.HRR,
            zones: HRR_SETTING_ZONES,
            rawPayload: null,
            createdAt: new Date(runEffectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => [
          {
            sport: SportType.UNKNOWN,
            type: 'AET_HR',
            source: 'MANUAL',
            value: 140,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: SportType.UNKNOWN,
            type: 'LTHR',
            source: 'MANUAL',
            value: 160,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ]),
      },
    };
    const userService = {
      getHeartRateZoneSetting: jest.fn(async () => ({
        benchmark: ZoneBase.MHR,
        zones: [
          { order: 1, name: 'Z1', min: 88, max: 105 },
          { order: 2, name: 'Z2', min: 106, max: 122 },
          { order: 3, name: 'Z3', min: 123, max: 140 },
          { order: 4, name: 'Z4', min: 141, max: 158 },
          { order: 5, name: 'Z5', min: 159, max: 250 },
        ],
      })),
    };

    const service = new HeartRateService(
      { zones: () => ({ findMany: findManyZones }) } as never,
      prisma as never,
      {} as never,
      userService as never,
      {} as never,
    );

    const [dist] = await service.getHeartRateZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      'all',
    );

    // SQL lower bound must stay at rangeStart so unchanged CYCLING activities are not dropped.
    const queryArg = findManyZones.mock.calls[0]?.[0] as {
      where: { activity: { AND: Array<{ startTime?: { gte: Date } }> } };
    };
    expect(queryArg.where.activity.AND[0].startTime?.gte.toISOString()).toBe(
      '2026-12-15T00:00:00.000Z',
    );

    expect(dist.truncatedByZoneChange).toBe(true);
    expect(dist.zoneEffectiveFrom).toBe(runEffectiveIso);
    expect(dist.zones.find((z) => z.order === 2)?.duration).toBe(500);
    expect(dist.zones.find((z) => z.order === 3)?.duration).toBe(700);
    expect(dist.zones.find((z) => z.order === 5)?.duration).toBe(0);
    // Intensity excludes the 1000s pre-change RUN MHR high-intensity row.
    expect(dist.intensity).toMatchObject({
      low: 500,
      mid: 700,
      high: 0,
    });
  });

  it('Pace sportType="all" or omitted: filters only modified sport (RUN or SWIM) without dropping other sports', async () => {
    const swimEffectiveIso = '2026-12-28T10:00:00.000Z';
    const findManyZones = jest.fn(async () => [
      // Pre-change SWIM (12-20) -> excluded because SWIM pace changed on 12-28.
      {
        activity: {
          sportType: SportType.SWIM,
          startTime: new Date('2026-12-20T08:00:00.000Z'),
        },
        order: 1,
        name: 'Old Swim Z1',
        min: 1.5,
        max: 1.8,
        duration: 800,
        avg: 1.6,
      },
      // Post-change SWIM (12-29) -> retained.
      {
        activity: {
          sportType: SportType.SWIM,
          startTime: new Date('2026-12-29T08:00:00.000Z'),
        },
        order: 2,
        name: 'New Swim Z2',
        min: 1.3,
        max: 1.5,
        duration: 400,
        avg: 1.4,
      },
      // Unchanged RUN (12-20) -> must NOT be dropped when only SWIM pace changed.
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-20T09:00:00.000Z'),
        },
        order: 3,
        name: 'Run Z3',
        min: 0.38,
        max: 0.42,
        duration: 600,
        avg: 0.4,
      },
    ]);

    const prisma = {
      userZoneSetting: {
        findFirst: jest.fn(async () => ({
          benchmark: ZoneBase.CUSTOM,
          zones: CUSTOM_PACE_SETTING_ZONES,
        })),
      },
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-pace-swim',
            sportType: SportType.SWIM,
            zoneType: ZoneType.PACE,
            benchmark: ZoneBase.CUSTOM,
            zones: [{ order: 1, name: 'Z1', min: 110, max: 130 }],
            rawPayload: null,
            createdAt: new Date(swimEffectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => []),
      },
    };

    const service = new PaceService(
      prisma as never,
      {} as never,
      { zones: () => ({ findMany: findManyZones }) } as never,
      {} as never,
    );

    const [dist] = await service.getPaceZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      undefined,
    );

    expect(dist.truncatedByZoneChange).toBe(true);
    expect(dist.zoneEffectiveFrom).toBe(swimEffectiveIso);
    expect(dist.zones.find((z) => z.order === 1)?.duration).toBe(0);
    expect(dist.zones.find((z) => z.order === 2)?.duration).toBe(400);
    expect(dist.zones.find((z) => z.order === 3)?.duration).toBe(600);

    // Conversely, modifying RUN pace must filter pre-change RUN without dropping SWIM.
    const runEffectiveIso = '2027-01-01T19:14:21.805Z';
    const findManyRunChanged = jest.fn(async () => [
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-20T08:00:00.000Z'),
        },
        order: 1,
        name: 'Old Run Z1',
        min: 0.45,
        max: 0.55,
        duration: 900,
        avg: 0.5,
      },
      {
        activity: {
          sportType: SportType.SWIM,
          startTime: new Date('2026-12-20T09:00:00.000Z'),
        },
        order: 2,
        name: 'Swim Z2',
        min: 1.3,
        max: 1.5,
        duration: 500,
        avg: 1.4,
      },
    ]);
    const runPaceService = new PaceService(
      {
        ...prisma,
        userZoneSettingVersion: {
          findMany: jest.fn(async () => [
            {
              id: 'zv-pace-run',
              sportType: SportType.RUN,
              zoneType: ZoneType.PACE,
              benchmark: ZoneBase.CUSTOM,
              zones: CUSTOM_PACE_SETTING_ZONES,
              rawPayload: null,
              createdAt: new Date(runEffectiveIso),
            },
          ]),
        },
      } as never,
      {} as never,
      { zones: () => ({ findMany: findManyRunChanged }) } as never,
      {} as never,
    );
    const [runChangedDist] = await runPaceService.getPaceZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      'all',
    );
    expect(runChangedDist.truncatedByZoneChange).toBe(true);
    expect(runChangedDist.zoneEffectiveFrom).toBe(runEffectiveIso);
    expect(runChangedDist.zones.find((z) => z.order === 1)?.duration).toBe(0);
    expect(runChangedDist.zones.find((z) => z.order === 2)?.duration).toBe(500);
  });

  it('Power sportType="all" or omitted: filters pre-change RUN power while retaining unchanged CYCLING power and aligning intensity', async () => {
    const runPowerEffectiveIso = '2026-12-28T08:00:00.000Z';
    const findManyZones = jest.fn(async () => [
      // Pre-change RUN power (12-20) -> excluded.
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-20T08:00:00.000Z'),
        },
        order: 5,
        name: 'Old Run Power Z5',
        min: 310,
        max: 400,
        duration: 900,
        avg: 340,
      },
      // Post-change RUN power (12-29) -> retained.
      {
        activity: {
          sportType: SportType.RUN,
          startTime: new Date('2026-12-29T08:00:00.000Z'),
        },
        order: 2,
        name: 'New Run Power Z2',
        min: 180,
        max: 220,
        duration: 450,
        avg: 200,
      },
      // Unchanged CYCLING power (12-20) -> retained.
      {
        activity: {
          sportType: SportType.CYCLING,
          startTime: new Date('2026-12-20T10:00:00.000Z'),
        },
        order: 3,
        name: 'Cycling Power Z3',
        min: 205,
        max: 245,
        duration: 550,
        avg: 225,
      },
    ]);

    const prisma = {
      userZoneSettingVersion: {
        findMany: jest.fn(async () => [
          {
            id: 'zv-power-run',
            sportType: SportType.RUN,
            zoneType: ZoneType.POWER,
            benchmark: ZoneBase.FTP,
            zones: POWER_SETTING_ZONES,
            rawPayload: null,
            createdAt: new Date(runPowerEffectiveIso),
          },
        ]),
      },
      userFitnessMetric: {
        findMany: jest.fn(async () => [
          {
            sport: SportType.CYCLING,
            type: 'FTP',
            source: 'MANUAL',
            value: 260,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
          {
            sport: SportType.RUN,
            type: 'FTP',
            source: 'MANUAL',
            value: 280,
            value2: null,
            recordedAt: new Date('2026-12-01T00:00:00.000Z'),
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
          },
        ]),
      },
    };
    const userService = {
      getPowerZoneSettingResolved: jest.fn(async () => ({
        benchmark: ZoneBase.FTP,
        zones: POWER_SETTING_ZONES,
      })),
    };

    const service = new powerService(
      {} as never,
      prisma as never,
      userService as never,
      { zones: () => ({ findMany: findManyZones }) } as never,
    );

    const [dist] = await service.getPowerZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      'all',
    );

    expect(dist.truncatedByZoneChange).toBe(true);
    expect(dist.zoneEffectiveFrom).toBe(runPowerEffectiveIso);
    expect(dist.zones.find((z) => z.order === 2)?.duration).toBe(450);
    expect(dist.zones.find((z) => z.order === 3)?.duration).toBe(550);
    expect(dist.zones.find((z) => z.order === 5)?.duration).toBe(0);
    // Intensity excludes the 900s pre-change RUN high-power row.
    expect(dist.intensity).toMatchObject({
      low: 450,
      mid: 550,
      high: 0,
    });

    // Conversely, modifying CYCLING power with sportType omitted excludes pre-change CYCLING without dropping RUN.
    const cyclingEffectiveIso = '2026-12-25T12:00:00.000Z';
    const cyclingService = new powerService(
      {} as never,
      {
        ...prisma,
        userZoneSettingVersion: {
          findMany: jest.fn(async () => [
            {
              id: 'zv-power-cycling',
              sportType: SportType.CYCLING,
              zoneType: ZoneType.POWER,
              benchmark: ZoneBase.FTP,
              zones: POWER_SETTING_ZONES,
              rawPayload: null,
              createdAt: new Date(cyclingEffectiveIso),
            },
          ]),
        },
      } as never,
      userService as never,
      { zones: () => ({ findMany: findManyZones }) } as never,
    );
    const [cyclingChangedDist] = await cyclingService.getPowerZonesDistribution(
      [{ start: '2026-12-15T00:00:00.000Z', end: '2027-01-02T23:59:59.999Z' }],
      'athlete-1',
      undefined,
    );
    expect(cyclingChangedDist.truncatedByZoneChange).toBe(true);
    expect(cyclingChangedDist.zoneEffectiveFrom).toBe(cyclingEffectiveIso);
    expect(cyclingChangedDist.zones.find((z) => z.order === 3)?.duration).toBe(
      0,
    );
    expect(cyclingChangedDist.zones.find((z) => z.order === 2)?.duration).toBe(
      450,
    );
    expect(cyclingChangedDist.zones.find((z) => z.order === 5)?.duration).toBe(
      900,
    );
  });
});
