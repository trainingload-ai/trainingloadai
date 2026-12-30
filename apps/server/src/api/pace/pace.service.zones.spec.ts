import { HeartRateService } from '@/heart-rate/heart-rate.service';
import { SportType } from '@prisma/client';
import { PaceService } from './pace.service';
import { powerService } from '@/power/power.service';

describe('Zone endpoints without sportType query parameter (BUG-API-013)', () => {
  it('PaceService.getPaceZones defaults sportType to RUN instead of crashing when omitted', async () => {
    const getPaceZoneSettingResolved = jest
      .fn()
      .mockResolvedValue({ zones: [] });
    const service = new PaceService(
      {} as never,
      {} as never,
      {} as never,
      { getPaceZoneSettingResolved } as never,
    );

    const res = await service.getPaceZones(undefined, {
      userId: 'user-1',
      sportType: undefined,
    });

    expect(res).toEqual({ zones: [] });
    expect(getPaceZoneSettingResolved).toHaveBeenCalledWith(
      'user-1',
      SportType.RUN,
    );
  });

  it('powerService.getPowerZones defaults sportType to CYCLING instead of crashing when omitted', async () => {
    const getPowerZoneSettingResolved = jest
      .fn()
      .mockResolvedValue({ zones: [] });
    const service = new powerService(
      {} as never,
      {} as never,
      { getPowerZoneSettingResolved } as never,
      {} as never,
    );

    const res = await service.getPowerZones(undefined, {
      userId: 'user-1',
      sportType: undefined,
    });

    expect(res).toEqual({ zones: [] });
    expect(getPowerZoneSettingResolved).toHaveBeenCalledWith(
      'user-1',
      SportType.CYCLING,
    );
  });
});

describe('time in intensity bands in the zone distribution endpoints', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 10, n));
  const activity = (sportType: SportType, n: number) => ({ sportType, startTime: day(n) });
  const metric = (sport: SportType, type: string, value: number, n = 1, source = 'MANUAL') =>
    ({ sport, type, value, recordedAt: day(n), source });
  const { RUN, CYCLING } = SportType;
  const ranges = [{}];
  const user = { getHeartRateZoneSetting: async () => ({ benchmark: 'CUSTOM' }) } as never;
  function fixture(rows: unknown[], metrics: unknown[]) {
    const findMany = jest.fn().mockResolvedValue(metrics);
    const prisma = {
      userFitnessMetric: { findMany },
      userZoneSetting: { findFirst: async () => null },
    } as never;
    const zones = jest.fn().mockResolvedValue(rows);
    const read = { zones: () => ({ findMany: zones }) } as never;
    return { prisma, read, findMany, zones };
  }

  it('classifies before merging identical zone numbers, using only metrics in effect at the activity start', async () => {
    const { prisma, read, findMany, zones } = fixture([
      { order: 2, duration: 30, avg: 150, activity: activity(RUN, 5) },
      { order: 2, duration: 20, avg: 150, activity: activity(CYCLING, 3) },
      { order: 2, duration: 10, avg: 150, activity: activity(RUN, 2) },
    ], [
      metric(RUN, 'AET_HR', 155), metric(RUN, 'LTHR', 175),
      metric(CYCLING, 'AET_HR', 130), metric(CYCLING, 'LTHR', 150),
      metric(RUN, 'AET_HR', 155, 4, 'AUTO'), metric(RUN, 'AET_HR', 145, 4),
    ]);
    const hr = new HeartRateService(read, prisma, {} as never, user, {} as never);
    const [report] = await hr.getHeartRateZonesDistribution(ranges, 'owner', 'all');
    expect(report.zones[0].duration).toBe(60);
    expect(report.intensity).toEqual({ low: 10, mid: 30, high: 20, basis: null });
    expect(zones.mock.calls[0][0].select.activity.select).toMatchObject({ sportType: true, startTime: true });
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      userId: 'owner', recordedAt: { lte: day(5) }, source: { in: ['MANUAL', 'AUTO'] },
    });
  });

  it('uses persisted seconds per metre and watts even if the displayed zones are sparse', async () => {
    const pace = fixture([{ order: 6, duration: 80, avg: 0.28, activity: activity(RUN, 2) }],
      [metric(RUN, 'TP', 4), metric(RUN, 'AET_PACE', 300)]);
    // Today's three-zone layout must not drop time from the historical sixth zone.
    Object.assign(pace.prisma, { userZoneSetting: { findFirst: async () => ({
      benchmark: 'CUSTOM',
      zones: [1, 2, 3].map(order => ({ order, name: 'Z' + order, min: 300 - order * 10, max: 310 - order * 10 })),
    }) } });
    const paceService = new PaceService(pace.prisma, {} as never, pace.read, user);
    const [report] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(report.intensity).toMatchObject({ low: 0, mid: 80, high: 0 });
    expect(report.zones.map(z => z.order)).toEqual([1, 2, 3, 6]);
    expect(report.zones.reduce((total, z) => total + z.duration!, 0)).toBe(80);
    const power = fixture([{ order: 1, duration: 90, avg: 260, activity: activity(CYCLING, 2) }],
      [metric(CYCLING, 'FTP', 250)]);
    const bike = new powerService({} as never, power.prisma, user, power.read);
    expect((await bike.getPowerZonesDistribution(ranges, 'owner', CYCLING))[0].intensity)
      .toMatchObject({ low: 0, mid: 0, high: 90 });
  });
});

describe('PaceService.getPaceZones empty-zone guard', () => {
  const activity = {
    id: 99,
    userId: 'user-1',
    hashId: 'act-pace-hash',
    sportType: SportType.RUN,
    startTime: new Date('2026-10-15T08:00:00.000Z'),
  };

  const persistedPaceRows = [
    {
      name: 'Easy',
      order: 1,
      duration: 900,
      percent: 60,
      min: 0.3,
      max: 0.36,
      avg: 0.33,
      color: '#3b82f6',
    },
    {
      name: 'Tempo',
      order: 2,
      duration: 600,
      percent: 40,
      min: 0.25,
      max: 0.3,
      avg: 0.27,
      color: '#22c55e',
    },
  ];

  it('returns persisted pace zones without recalculating or clearing t_activity_zone when resolved zones are empty', async () => {
    const deleteMany = jest.fn();
    const prisma = {
      $transaction: jest.fn(),
      activityZone: { deleteMany },
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPaceRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue({
        benchmark: undefined,
        zones: [],
      }),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res.zones).toHaveLength(2);
    expect(res.zones[0]).toMatchObject({
      name: 'Easy',
      order: 1,
      duration: 900,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('returns persisted pace zones without clearing t_activity_zone when resolved zones are null or undefined', async () => {
    const prisma = {
      $transaction: jest.fn(),
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPaceRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue(null),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res.zones).toHaveLength(2);
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns empty zones without recalculating when neither persisted nor resolved pace zones exist', async () => {
    const prisma = {
      $transaction: jest.fn(),
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue([]),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue({ zones: [] }),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res).toEqual({ zones: [] });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
