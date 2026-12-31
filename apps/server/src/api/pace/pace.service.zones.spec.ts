import { formatZoneIntensity } from '@shared/zone-intensity';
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

  it('uses account-wide UNKNOWN VO2_MAX for Daniels running pace intensity when TP and CS are absent', async () => {
    const { prisma, read, findMany } = fixture(
      [{ order: 1, duration: 120, min: 0.28, max: 0.34, avg: 0.32, activity: activity(RUN, 2) }],
      [metric(SportType.UNKNOWN, 'VO2_MAX', 50)],
    );
    const paceService = new PaceService(prisma, {} as never, read, user);
    const [report] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(report.intensity).toMatchObject({
      low: 120,
      mid: 0,
      high: 0,
      basis: { metric: 'PACE', sport: 'RUN', method: 'VDOT' },
    });
    expect(findMany.mock.calls[0][0].where.sport.in).toEqual(
      expect.arrayContaining([RUN, SportType.UNKNOWN]),
    );
    expect(findMany.mock.calls[0][0].where.type.in).toContain('VO2_MAX');
    expect(
      (report.intensity!.low ?? 0) +
        (report.intensity!.mid ?? 0) +
        (report.intensity!.high ?? 0),
    ).toBe(report.zones.reduce((total, z) => total + (z.duration ?? 0), 0));
  });

  it('backfills early activities using the earliest valid threshold inside or after the window', async () => {
    // Scenario A: first TP recorded mid-window (day 10) while day 1 run precedes it.
    const inWindow = fixture(
      [
        { order: 1, duration: 60, min: 0.3, max: 0.35, avg: 0.32, activity: activity(RUN, 1) },
        { order: 1, duration: 60, min: 0.2, max: 0.24, avg: 0.22, activity: activity(RUN, 20) },
      ],
      [metric(RUN, 'TP', 4, 10)],
    );
    const inWindowService = new PaceService(inWindow.prisma, {} as never, inWindow.read, user);
    const [inWindowReport] = await inWindowService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(inWindow.findMany).toHaveBeenCalledTimes(1);
    expect(inWindow.findMany.mock.calls[0][0].where.recordedAt).toEqual({ lte: day(20) });
    expect(inWindowReport.intensity).toMatchObject({
      low: 60,
      mid: 0,
      high: 60,
      basis: { method: 'TP', upper: 4 },
    });

    // Scenario B: all activities in days 1-5 precede the earliest recorded TP (day 10).
    const afterWindow = fixture(
      [{ order: 1, duration: 100, min: 0.3, max: 0.35, avg: 0.32, activity: activity(RUN, 5) }],
      [metric(RUN, 'TP', 4, 10)],
    );
    afterWindow.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([metric(RUN, 'TP', 4, 10)]);
    const afterWindowService = new PaceService(
      afterWindow.prisma,
      {} as never,
      afterWindow.read,
      user,
    );
    const [afterWindowReport] = await afterWindowService.getPaceZonesDistribution(
      ranges,
      'owner',
      RUN,
    );
    expect(afterWindow.findMany).toHaveBeenCalledTimes(2);
    expect(afterWindow.findMany.mock.calls[1][0].where.recordedAt).toEqual({ gt: day(5) });
    expect(afterWindowReport.intensity).toMatchObject({
      low: 100,
      mid: 0,
      high: 0,
      basis: { method: 'TP', upper: 4 },
    });
  });

  it('selects createdAt so 1970-01-01 MANUAL baselines beat earlier AUTO entries', async () => {
    const manualBaseline = {
      sport: RUN,
      type: 'TP',
      source: 'MANUAL',
      value: 4.0,
      value2: null,
      recordedAt: new Date('1970-01-01T00:00:00.000Z'),
      createdAt: new Date('2026-12-20T00:00:00.000Z'),
    };
    const autoHistorical = {
      sport: RUN,
      type: 'TP',
      source: 'AUTO',
      value: 3.0,
      value2: null,
      recordedAt: new Date('2026-06-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
    };
    const { prisma, read, findMany } = fixture(
      [
        {
          order: 1,
          duration: 60,
          min: 0.25,
          max: 0.3,
          avg: 0.28,
          activity: { sportType: RUN, startTime: new Date('2026-07-01T00:00:00.000Z') },
        },
      ],
      [manualBaseline, autoHistorical],
    );
    const paceService = new PaceService(prisma, {} as never, read, user);
    const [report] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(findMany.mock.calls[0][0].select.createdAt).toBe(true);
    // At 0.28 s/m (~3.57 m/s): against MANUAL TP=4.0 (lower=3.48) it is mid;
    // against AUTO TP=3.0 it would be high.
    expect(report.intensity).toMatchObject({
      low: 0,
      mid: 60,
      high: 0,
      basis: { method: 'TP', upper: 4.0 },
    });
  });

  it('normalizes legacy sec/km TP values before fitness metric validation', async () => {
    const { prisma, read } = fixture(
      [{ order: 1, duration: 90, min: 0.25, max: 0.29, avg: 0.27, activity: activity(RUN, 2) }],
      [{ sport: RUN, type: 'TP', source: 'MANUAL', value: 250, value2: null, recordedAt: day(1) }],
    );
    const paceService = new PaceService(prisma, {} as never, read, user);
    const [report] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(report.intensity).toMatchObject({
      low: 0,
      mid: 90,
      high: 0,
      basis: { method: 'TP', upper: 4 },
    });
  });

  it('filters invalid order <= 0 and duration <= 0 rows consistently before computing intensity', async () => {
    const pace = fixture(
      [
        { order: 0, duration: 50, min: 0.28, max: 0.34, avg: 0.3, activity: activity(RUN, 2) },
        { order: 2, duration: 0, min: 0.28, max: 0.34, avg: 0.3, activity: activity(RUN, 2) },
        { order: 1, duration: 80, min: 0.25, max: 0.3, avg: 0.28, activity: activity(RUN, 2) },
      ],
      [metric(RUN, 'TP', 4)],
    );
    const paceService = new PaceService(pace.prisma, {} as never, pace.read, user);
    const [paceReport] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    const paceTotal = paceReport.zones.reduce((sum, z) => sum + (z.duration ?? 0), 0);
    expect(paceTotal).toBe(80);
    expect(
      paceReport.intensity!.low +
        paceReport.intensity!.mid +
        paceReport.intensity!.high,
    ).toBe(paceTotal);

    const power = fixture(
      [
        { order: 0, duration: 40, min: 150, max: 200, avg: 180, activity: activity(CYCLING, 2) },
        { order: 2, duration: 0, min: 150, max: 200, avg: 180, activity: activity(CYCLING, 2) },
        { order: 1, duration: 90, min: 250, max: 300, avg: 260, activity: activity(CYCLING, 2) },
      ],
      [metric(CYCLING, 'FTP', 250)],
    );
    const bike = new powerService({} as never, power.prisma, user, power.read);
    const [powerReport] = await bike.getPowerZonesDistribution(ranges, 'owner', CYCLING);
    const powerTotal = powerReport.zones.reduce((sum, z) => sum + (z.duration ?? 0), 0);
    expect(powerTotal).toBe(90);
    expect(
      powerReport.intensity!.low +
        powerReport.intensity!.mid +
        powerReport.intensity!.high,
    ).toBe(powerTotal);
  });

  it('ignores negative and NaN duration rows before computing heart-rate intensity', async () => {
    const { prisma, read } = fixture(
      [
        { order: 1, duration: -5, min: 100, max: 140, avg: 120, activity: activity(RUN, 2) },
        { order: 1, duration: Number.NaN, min: 100, max: 140, avg: 120, activity: activity(RUN, 2) },
        { order: 2, duration: 0, min: 140, max: 160, avg: 150, activity: activity(RUN, 2) },
        { order: 1, duration: 100, min: 100, max: 140, avg: 125, activity: activity(RUN, 2) },
      ],
      [metric(RUN, 'AET_HR', 150), metric(RUN, 'LTHR', 170)],
    );
    const hr = new HeartRateService(read, prisma, {} as never, user, {} as never);
    const [report] = await hr.getHeartRateZonesDistribution(ranges, 'owner', RUN);
    const total = report.zones.reduce((sum, z) => sum + (z.duration ?? 0), 0);
    expect(total).toBe(100);
    expect(report.intensity).toEqual({
      low: 100,
      mid: 0,
      high: 0,
      basis: {
        metric: 'HEART_RATE',
        sport: 'RUN',
        method: 'AeT / LTHR',
        lower: 150,
        upper: 170,
      },
    });
  });

  it('prefers sport-specific VO2_MAX over UNKNOWN VO2_MAX when both exist', async () => {
    const { prisma, read } = fixture(
      [{ order: 1, duration: 120, min: 0.24, max: 0.26, avg: 0.25, activity: activity(RUN, 2) }],
      [metric(SportType.UNKNOWN, 'VO2_MAX', 40), metric(RUN, 'VO2_MAX', 55)],
    );
    const paceService = new PaceService(prisma, {} as never, read, user);
    const [report] = await paceService.getPaceZonesDistribution(ranges, 'owner', RUN);
    // Daniels VDOT 55 threshold speed = ((29.54 + 5.000663*55 - 0.007546*3025)/60)*0.9 ≈ 4.226247 m/s
    // At avg 0.25 s/m (4.0 m/s), VDOT 55 classifies as mid (VDOT 40 would classify as high).
    expect(report.intensity?.low).toBe(0);
    expect(report.intensity?.mid).toBe(120);
    expect(report.intensity?.high).toBe(0);
    expect(report.intensity?.basis?.method).toBe('VDOT');
    expect(report.intensity?.basis?.upper).toBeCloseTo(4.226247, 5);
  });

  it('counts rows with null activity startTime as unclassified against coverage and conservation', async () => {
    const partial = fixture(
      [
        { order: 1, duration: 950, min: 0.3, max: 0.35, avg: 0.32, activity: activity(RUN, 2) },
        { order: 1, duration: 50, min: 0.3, max: 0.35, avg: 0.32, activity: { sportType: RUN, startTime: null } },
      ],
      [metric(RUN, 'TP', 4)],
    );
    const partialService = new PaceService(partial.prisma, {} as never, partial.read, user);
    const [partialReport] = await partialService.getPaceZonesDistribution(ranges, 'owner', RUN);
    expect(partialReport.intensity).toMatchObject({
      low: 950,
      mid: 0,
      high: 0,
      unclassified: 50,
      basis: { metric: 'PACE', sport: 'RUN', method: 'TP', upper: 4 },
    });
    expect(
      formatZoneIntensity(partialReport.intensity, 1000)?.bands.map((b) => b.percent),
    ).toEqual([100, 0, 0]);

    const lowCoverage = fixture(
      [
        { order: 1, duration: 850, min: 0.3, max: 0.35, avg: 0.32, activity: activity(RUN, 2) },
        { order: 1, duration: 150, min: 0.3, max: 0.35, avg: 0.32, activity: { sportType: RUN, startTime: null } },
      ],
      [metric(RUN, 'TP', 4)],
    );
    const lowCoverageService = new PaceService(
      lowCoverage.prisma,
      {} as never,
      lowCoverage.read,
      user,
    );
    const [lowCoverageReport] = await lowCoverageService.getPaceZonesDistribution(
      ranges,
      'owner',
      RUN,
    );
    expect(lowCoverageReport.intensity).toBeUndefined();

    const onlyUndated = fixture(
      [{ order: 1, duration: 100, min: 0.3, max: 0.35, avg: 0.32, activity: { sportType: RUN, startTime: null } }],
      [metric(RUN, 'TP', 4)],
    );
    const onlyUndatedService = new PaceService(
      onlyUndated.prisma,
      {} as never,
      onlyUndated.read,
      user,
    );
    const [onlyUndatedReport] = await onlyUndatedService.getPaceZonesDistribution(
      ranges,
      'owner',
      RUN,
    );
    expect(onlyUndatedReport.intensity).toBeUndefined();
    expect(onlyUndated.findMany).not.toHaveBeenCalled();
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
