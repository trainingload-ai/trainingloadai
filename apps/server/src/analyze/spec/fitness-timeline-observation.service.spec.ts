import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { PeakType, ScaleType, SportType } from '@prisma/client';
import { calculateCp } from '@/algorithm/fitness-cp';
import {
  FitnessTimelineObservationService,
  MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE,
} from '../fitness-timeline-observation.service';

jest.mock('@/algorithm/fitness-cp', () => {
  const actual = jest.requireActual<typeof import('@/algorithm/fitness-cp')>(
    '@/algorithm/fitness-cp',
  );
  return {
    ...actual,
    calculateCp: jest.fn((...args: Parameters<typeof actual.calculateCp>) =>
      actual.calculateCp(...args),
    ),
  };
});

const actualCp = jest.requireActual<typeof import('@/algorithm/fitness-cp')>(
  '@/algorithm/fitness-cp',
);

afterEach(() => {
  jest.mocked(calculateCp).mockReset();
  jest.mocked(calculateCp).mockImplementation(actualCp.calculateCp);
});

function fixture(lthrRows: object[] = []) {
  const activityPeakMetric = {
    findMany: jest.fn(async (args?: { where?: { type?: unknown } }) =>
      args?.where?.type === PeakType.hr
        ? [
            {
              activityId: 42,
              scaleValue: 5,
              value: 184,
              activity: { avgHeartRate: 158 },
            },
          ]
        : [],
    ),
    findFirst: jest.fn(async () => ({
      activityId: 42,
      scaleValue: 5,
      value: 184,
    })),
  };
  const activitySource = {
    findMany: jest.fn(
      async (): Promise<
        Array<{ activityId: number; metadata?: unknown }>
      > => [],
    ),
  };
  const prisma = {
    activityPeakMetric,
    activityLthrObservation: { findMany: jest.fn(async () => lthrRows) },
    activitySource,
    activity: { findMany: jest.fn(async () => []) },
  };
  const analysisConfigs = {
    listVersions: jest.fn(async () => []),
    resolveFromVersionsOrDefault: jest.fn(() => ({
      defaultVdotSource: 'FACTOR',
      vo2maxCorrectionFactor: 1,
    })),
  };
  return {
    service: new FitnessTimelineObservationService(
      prisma as never,
      analysisConfigs as never,
    ),
    activityPeakMetric,
    activitySource,
    prisma,
  };
}

describe('FitnessTimelineObservationService', () => {
  it('initializes MAX_HR from a five-second endurance-sport observation', async () => {
    const { service, activityPeakMetric } = fixture();
    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T11:00:00.000Z'),
      eligibleActivityIds: [42],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
    });

    expect(observations).toEqual([
      expect.objectContaining({ metric: 'MAX_HR', value: 184 }),
    ]);
    expect(activityPeakMetric.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: PeakType.hr,
          scaleValue: 5,
          value: { gte: 80, lte: 210 },
          activity: expect.objectContaining({
            sportType: {
              in: [SportType.RUN, SportType.CYCLING, SportType.SWIM],
            },
          }),
        }),
      }),
    );
  });

  it('rejects 240 bpm optical ceiling and avgHr=126 spike peaks even when a baseline exists', async () => {
    const { service, activityPeakMetric } = fixture();
    activityPeakMetric.findMany.mockImplementation(
      async (args?: { where?: { type?: unknown } }) =>
        args?.where?.type === PeakType.hr
          ? [
              {
                activityId: 7294,
                scaleValue: 5,
                value: 240,
                activity: { avgHeartRate: 126 },
              },
              {
                activityId: 7295,
                scaleValue: 5,
                value: 215,
                activity: { avgHeartRate: 126 },
              },
            ]
          : [],
    );

    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2014-03-01T11:00:00.000Z'),
      eligibleActivityIds: [7294, 7295],
      profile: {},
      currentMaxHr: 175,
      currentRestingHr: null,
    });

    expect(observations.filter((o) => o.metric === 'MAX_HR')).toEqual([]);
  });

  it('does not publish a single uncorroborated LTHR observation', async () => {
    const { service } = fixture([
      {
        id: 'lthr-1',
        activityId: 42,
        candidateBpm: 170,
        observedAt: new Date('2026-01-01T10:00:00.000Z'),
        protocol: 'OBSERVED',
        qualityWeight: 1,
        sport: SportType.RUN,
      },
    ]);
    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T11:00:00.000Z'),
      eligibleActivityIds: [42],
      profile: {},
      currentMaxHr: 200,
      currentRestingHr: 60,
    });

    expect(observations.some((row) => row.metric === 'LTHR')).toBe(false);
  });

  it('preloads replay evidence once and performs change-point calculations without more database reads', async () => {
    const { service, activityPeakMetric, prisma } = fixture();
    activityPeakMetric.findMany.mockResolvedValueOnce([
      {
        activityId: 42,
        sport: SportType.RUN,
        type: 'hr',
        scaleType: 'TIME',
        scaleValue: 5,
        value: 184,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-01-01T10:00:00.000Z'),
          activitySources: [],
        },
      },
    ] as never);
    const prepared = await service.prepare('user-1', [42]);
    jest.clearAllMocks();

    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T11:00:00.000Z'),
      eligibleActivityIds: [42],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared,
    });

    expect(observations).toEqual([
      expect.objectContaining({ metric: 'MAX_HR', value: 184 }),
    ]);
    expect(activityPeakMetric.findMany).not.toHaveBeenCalled();
    expect(activityPeakMetric.findFirst).not.toHaveBeenCalled();
    expect(prisma.activityLthrObservation.findMany).not.toHaveBeenCalled();
    expect(prisma.activity.findMany).not.toHaveBeenCalled();
  });

  it('uses each activity frozen VO2 value instead of reinterpreting it with current preferences', async () => {
    const { service, prisma } = fixture();
    prisma.activity.findMany.mockResolvedValueOnce([
      {
        id: 42,
        startTime: new Date('2026-01-01T10:00:00.000Z'),
        sportType: SportType.RUN,
        vo2max: {
          vo2maxVdotByFactor: 39,
          vo2maxVdotByHr: 41,
          vo2maxVdotByRace: 43,
        },
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          resolvedVo2maxValue: 52,
        },
      },
    ] as never);
    const prepared = await service.prepare('user-1', [42]);

    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T10:00:00.000Z'),
      eligibleActivityIds: [42],
      profile: {
        defaultVdotSource: 'STANDARD',
        vo2maxCorrectionFactor: 0.5,
      } as never,
      prepared,
    });

    expect(observations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'VO2_MAX', value: 52 }),
      ]),
    );
  });

  it('produces a causal rolling VO2 timeline at each activity end', async () => {
    const { service, prisma } = fixture();
    prisma.activity.findMany.mockResolvedValueOnce([
      {
        id: 41,
        startTime: new Date('2026-01-01T10:00:00.000Z'),
        sportType: SportType.RUN,
        vo2max: {},
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          resolvedVo2maxValue: 40,
        },
      },
      {
        id: 42,
        startTime: new Date('2026-01-11T10:00:00.000Z'),
        sportType: SportType.RUN,
        vo2max: {},
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          resolvedVo2maxValue: 50,
        },
      },
    ] as never);
    const prepared = await service.prepare('user-1', [41, 42]);

    const first = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T11:00:00.000Z'),
      eligibleActivityIds: [41],
      profile: {},
      prepared,
    });
    const second = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-11T11:00:00.000Z'),
      eligibleActivityIds: [41, 42],
      profile: {},
      prepared,
    });

    expect(first).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metric: 'VO2_MAX',
          value: 40,
          sourceActivityIds: [41],
        }),
      ]),
    );
    const secondVo2 = second.find((row) => row.metric === 'VO2_MAX');
    expect(secondVo2?.sourceActivityIds).toEqual([41, 42]);
    expect(secondVo2?.value).toBeGreaterThan(45);
    expect(secondVo2?.value).toBeLessThan(50);
  });

  it('uses the best in-window CS point even when an older 180-day TP point is faster', async () => {
    const { service, activityPeakMetric } = fixture();
    const effectiveAt = new Date('2026-04-11T12:00:00.000Z');
    const paceRow = (
      activityId: number,
      distance: number,
      speed: number,
      startTime: string,
    ) => ({
      activityId,
      sport: SportType.RUN,
      type: PeakType.pace,
      scaleType: ScaleType.DISTANCE,
      scaleValue: distance,
      value: speed,
      activity: {
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUNNING',
        startTime: new Date(startTime),
        activitySources: [],
      },
    });
    activityPeakMetric.findMany.mockResolvedValueOnce([
      // 100 days old and faster: valid for TP's 180-day window, invalid for
      // CS's 90-day window. It must not shadow activity 1.
      paceRow(4, 1000, 5.5, '2026-01-01T10:00:00.000Z'),
      paceRow(1, 1000, 5, '2026-04-01T10:00:00.000Z'),
      paceRow(2, 2000, 2000 / 450, '2026-04-02T10:00:00.000Z'),
      paceRow(3, 3000, 3000 / 700, '2026-04-03T10:00:00.000Z'),
    ] as never);
    const prepared = await service.prepare('user-1', [1, 2, 3, 4]);

    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [1, 2, 3, 4],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared,
    });

    expect(observations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metric: 'CS',
          sport: SportType.RUN,
          sourceActivityIds: [1, 2, 3],
        }),
      ]),
    );
  });

  function powerPeaks(
    points: Array<{ seconds: number; value: number }>,
    activityId = 7,
  ) {
    return points.map((point) => ({
      activityId,
      sport: SportType.RUN,
      type: PeakType.power,
      scaleType: ScaleType.TIME,
      scaleValue: point.seconds,
      value: point.value,
      activity: {
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUNNING',
        startTime: new Date('2026-01-01T10:00:00.000Z'),
      },
    }));
  }

  async function observePower(
    points: Array<{ seconds: number; value: number }>,
    coverage: number | 'unknown' = 1,
  ) {
    const { service, activityPeakMetric, activitySource } = fixture();
    activityPeakMetric.findMany.mockResolvedValueOnce(
      powerPeaks(points) as never,
    );
    activitySource.findMany.mockResolvedValueOnce(
      coverage === 'unknown'
        ? []
        : [
            {
              activityId: 7,
              metadata: { datasetQuality: { powerCoverage: coverage } },
            },
          ],
    );
    const prepared = await service.prepare('user-1', [7]);
    const observations = await service.calculate({
      userId: 'user-1',
      effectiveAt: new Date('2026-01-01T11:00:00.000Z'),
      eligibleActivityIds: [7],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared,
    });
    return observations.filter((row) =>
      ['CP', 'FTP', 'W_PRIME', 'P_MAX'].includes(row.metric),
    );
  }

  const modeledCurve = [
    { seconds: 30, value: 800 },
    { seconds: 60, value: 650 },
    { seconds: 180, value: 500 },
    { seconds: 600, value: 430 },
    { seconds: 1200, value: 330 },
    { seconds: 3600, value: 280 },
  ];

  it.each([
    ['unknown', 'unknown'],
    ['insufficient', 0],
  ] as const)(
    'does not emit a power model when measured power is %s',
    async (...[_label, coverage]) => {
      const observations = await observePower(modeledCurve, coverage);

      expect(observations).toEqual([]);
    },
  );

  it('publishes an in-range power model', async () => {
    const observations = await observePower(modeledCurve);

    expect(observations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metric: 'CP',
          sport: SportType.RUN,
          value: 401,
        }),
        expect.objectContaining({
          metric: 'FTP',
          sport: SportType.RUN,
          value: 381,
        }),
        expect.objectContaining({
          metric: 'P_MAX',
          sport: SportType.RUN,
          value: 800,
        }),
        expect.objectContaining({
          metric: 'W_PRIME',
          sport: SportType.RUN,
          value: 84655,
        }),
      ]),
    );
  });

  it('does not emit a power model whose W′ or Pmax is outside product bounds', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    jest.mocked(calculateCp).mockReturnValue({
      valid: true,
      reason: undefined,
      cp: 280,
      ftp: 266,
      wPrime: 124430,
      pMax: 4200,
      iterations: 1,
      converged: true,
    });

    const observations = await observePower(modeledCurve);

    expect(observations).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("W'=124430"));
    warn.mockRestore();
  });

  it('does not emit a power model that breaks the CP/FTP relationship', async () => {
    jest.mocked(calculateCp).mockReturnValue({
      valid: true,
      reason: undefined,
      cp: 250,
      ftp: 80,
      wPrime: 20000,
      pMax: 800,
      iterations: 1,
      converged: true,
    });

    const observations = await observePower(modeledCurve);

    expect(observations).toEqual([]);
  });

  function cyclingPaceRow(
    activityId: number,
    distance: number,
    speedKmh: number,
    startTime: string,
  ) {
    return {
      activityId,
      sport: SportType.CYCLING,
      type: PeakType.pace,
      scaleType: ScaleType.DISTANCE,
      scaleValue: distance,
      value: speedKmh / 3.6,
      activity: {
        sportType: SportType.CYCLING,
        sportDefinitionCode: 'CYCLING',
        startTime: new Date(startTime),
        activitySources: [],
      },
    };
  }

  it('enforces Plan 3 cycling CS gates: rejects single-ride and cliff curves, accepts steady and single-winner >=3-ride curves', async () => {
    const effectiveAt = new Date('2026-12-17T08:00:00.000Z');

    // 1. Single 100km hilly ride rejected (acts90d = 1 < 3)
    const hillyFixture = fixture();
    hillyFixture.activityPeakMetric.findMany.mockResolvedValueOnce([
      cyclingPaceRow(101, 1000, 45, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 2000, 42, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 3000, 40, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 5000, 38, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 10000, 35, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 20000, 32, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 40000, 29, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(101, 100000, 25, '2026-12-10T08:00:00.000Z'),
    ] as never);
    const hillyPrepared = await hillyFixture.service.prepare('user-1', [101]);
    const hillyObs = await hillyFixture.service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [101],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared: hillyPrepared,
    });
    expect(
      hillyObs.filter(
        (o) => o.metric === 'CS' && o.sport === SportType.CYCLING,
      ),
    ).toEqual([]);

    // 2. Steady 30km/h rides across 3 activities produce a valid constrained upper-envelope CS (D' >= 10m)
    const steadyFixture = fixture();
    steadyFixture.activityPeakMetric.findMany.mockResolvedValueOnce([
      cyclingPaceRow(201, 2000, 30.02, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(202, 3000, 30.0, '2026-12-11T08:00:00.000Z'),
      cyclingPaceRow(203, 5000, 29.98, '2026-12-12T08:00:00.000Z'),
    ] as never);
    const steadyPrepared = await steadyFixture.service.prepare(
      'user-1',
      [201, 202, 203],
    );
    const steadyObs = await steadyFixture.service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [201, 202, 203],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared: steadyPrepared,
    });
    const steadyCs = steadyObs.find(
      (o) => o.metric === 'CS' && o.sport === SportType.CYCLING,
    );
    expect(steadyCs).toBeDefined();
    expect(steadyCs!.value).toBeCloseTo(8.31, 1);
    expect(steadyCs!.value2).toBeGreaterThanOrEqual(10);

    // 3. Defused CYCLING trap: 3 rides in 90d where 1 fast ride sweeps ALL winning buckets succeeds
    const singleWinnerFixture = fixture();
    singleWinnerFixture.activityPeakMetric.findMany.mockResolvedValueOnce([
      cyclingPaceRow(301, 2000, 42, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(301, 3000, 40, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(301, 5000, 38, '2026-12-10T08:00:00.000Z'),
      cyclingPaceRow(302, 3000, 30, '2026-12-11T08:00:00.000Z'),
      cyclingPaceRow(303, 3000, 29, '2026-12-12T08:00:00.000Z'),
      cyclingPaceRow(304, 100000, 25, '2026-12-13T08:00:00.000Z'), // 14400s -> filtered out
    ] as never);
    const singleWinnerPrepared = await singleWinnerFixture.service.prepare(
      'user-1',
      [301, 302, 303, 304],
    );
    const singleWinnerObs = await singleWinnerFixture.service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [301, 302, 303, 304],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared: singleWinnerPrepared,
    });
    const cyclingCs = singleWinnerObs.find(
      (o) => o.metric === 'CS' && o.sport === SportType.CYCLING,
    );
    expect(cyclingCs).toBeDefined();
    expect(cyclingCs!.value).toBeGreaterThan(9);
    expect(cyclingCs!.value).toBeLessThan(11);
    expect(cyclingCs!.value2).toBeGreaterThanOrEqual(10);
    expect(cyclingCs!.value2).toBeLessThanOrEqual(2000);
    expect(cyclingCs!.sourceActivityIds).toEqual([301]);
  });

  it('merges TIME and DISTANCE peaks in paceModels so slow runners with >900s efforts get RUN CS', async () => {
    const { service, activityPeakMetric } = fixture();
    const effectiveAt = new Date('2026-12-17T08:00:00.000Z');
    const timeRow = (
      activityId: number,
      seconds: number,
      speed: number,
      startTime: string,
    ) => ({
      activityId,
      sport: SportType.RUN,
      type: PeakType.pace,
      scaleType: ScaleType.TIME,
      scaleValue: seconds,
      value: speed,
      activity: {
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUNNING',
        startTime: new Date(startTime),
        activitySources: [],
      },
    });
    activityPeakMetric.findMany.mockResolvedValueOnce([
      timeRow(501, 300, 2.722, '2026-12-10T08:00:00.000Z'),
      timeRow(501, 600, 2.567, '2026-12-10T08:00:00.000Z'),
      timeRow(501, 720, 2.567, '2026-12-10T08:00:00.000Z'),
      timeRow(501, 1200, 2.498, '2026-12-10T08:00:00.000Z'),
      timeRow(501, 1800, 2.439, '2026-12-10T08:00:00.000Z'),
      timeRow(502, 600, 2.2, '2026-12-11T08:00:00.000Z'),
      timeRow(503, 600, 2.1, '2026-12-12T08:00:00.000Z'),
    ] as never);
    const prepared = await service.prepare('user-1', [501, 502, 503]);
    const obs = await service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [501, 502, 503],
      profile: {},
      currentMaxHr: null,
      currentRestingHr: null,
      prepared,
    });
    const runCs = obs.find(
      (o) => o.metric === 'CS' && o.sport === SportType.RUN,
    );
    expect(runCs).toBeDefined();
    expect(1000 / runCs!.value).toBeGreaterThan(406);
    expect(1000 / runCs!.value).toBeLessThan(414);
  });

  it('omits activitySources metadata from ActivityPeakMetric select and queries ActivitySource only for unique power-peak activityIds', async () => {
    const { service, activityPeakMetric, activitySource } = fixture();
    activityPeakMetric.findMany.mockResolvedValueOnce([
      ...powerPeaks(modeledCurve, 7),
      ...powerPeaks([{ seconds: 60, value: 320 }], 8),
      {
        activityId: 9,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 185,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-01-02T10:00:00.000Z'),
          avgHeartRate: 160,
        },
      },
    ] as never);
    activitySource.findMany.mockResolvedValueOnce([
      {
        activityId: 7,
        metadata: { datasetQuality: { powerCoverage: 0.9 } },
      },
    ]);

    const prepared = await service.prepare('user-1', [7, 7, 8, 8, 9]);

    expect(activityPeakMetric.findMany).toHaveBeenCalledTimes(1);
    const peakCallArg = activityPeakMetric.findMany.mock.calls[0]?.[0] as {
      select?: Record<string, unknown>;
    };
    expect(peakCallArg?.select).not.toHaveProperty('activity');
    expect(JSON.stringify(peakCallArg?.select)).not.toContain('metadata');
    expect(JSON.stringify(peakCallArg?.select)).not.toContain(
      'activitySources',
    );

    expect(activitySource.findMany).toHaveBeenCalledTimes(1);
    expect(activitySource.findMany).toHaveBeenCalledWith({
      where: {
        activityId: { in: [7, 8] },
        isActive: true,
        isPrimary: true,
      },
      select: {
        activityId: true,
        metadata: true,
      },
    });
    expect(prepared.measuredPowerAllowedByActivity.get(7)).toBe(true);
    expect(prepared.measuredPowerAllowedByActivity.get(8)).toBe(false);
    expect(prepared.measuredPowerAllowedByActivity.has(9)).toBe(false);
    expect(prepared).not.toHaveProperty('activePeakRows');
  });

  it('skips ActivitySource queries entirely when prepared activities only have hr or pace peaks', async () => {
    const { service, activityPeakMetric, activitySource } = fixture();
    activityPeakMetric.findMany.mockResolvedValueOnce([
      {
        activityId: 21,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 186,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-01-01T10:00:00.000Z'),
          avgHeartRate: 162,
        },
      },
      {
        activityId: 22,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 5000,
        value: 4.1,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-01-02T10:00:00.000Z'),
          avgHeartRate: 158,
        },
      },
    ] as never);

    const prepared = await service.prepare('user-no-power', [21, 22]);

    expect(activitySource.findMany).not.toHaveBeenCalled();
    expect(prepared.measuredPowerAllowedByActivity.size).toBe(0);
  });

  it('chunks ActivitySource IN queries by MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE and evaluates each batch before fetching the next', async () => {
    const { service, activityPeakMetric, activitySource } = fixture();
    const totalIds = MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE + 5;
    const ids = Array.from({ length: totalIds }, (_, idx) => idx + 1);
    const firstId = 1;
    const boundaryId = MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE;
    const overflowId = totalIds;

    activityPeakMetric.findMany.mockResolvedValueOnce(
      ids.map((id) => ({
        activityId: id,
        sport: SportType.RUN,
        type: PeakType.power,
        scaleType: ScaleType.TIME,
        scaleValue: 60,
        value: 300,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-01-01T10:00:00.000Z'),
        },
      })) as never,
    );

    const lifecycleEvents: string[] = [];
    let batchNumber = 0;

    activitySource.findMany.mockImplementation(async (args?: unknown) => {
      batchNumber += 1;
      lifecycleEvents.push(`query-batch-${batchNumber}`);
      const chunkIds =
        (args as { where?: { activityId?: { in?: number[] } } })?.where
          ?.activityId?.in ?? [];
      const rows: Array<{ activityId: number; metadata?: unknown }> = [];
      if (chunkIds.includes(firstId)) {
        const metadata = {};
        Object.defineProperty(metadata, 'datasetQuality', {
          enumerable: true,
          get: () => {
            lifecycleEvents.push('evaluate-batch-1');
            return { powerCoverage: 0.9 };
          },
        });
        rows.push({
          activityId: firstId,
          metadata,
        });
      }
      if (chunkIds.includes(boundaryId)) {
        rows.push({
          activityId: boundaryId,
          metadata: { datasetQuality: { powerCoverage: 0.2 } },
        });
      }
      if (chunkIds.includes(overflowId)) {
        const metadata = {};
        Object.defineProperty(metadata, 'datasetQuality', {
          enumerable: true,
          get: () => {
            lifecycleEvents.push('evaluate-batch-2');
            return { powerCoverage: 0.8 };
          },
        });
        rows.push({
          activityId: overflowId,
          metadata,
        });
      }
      return rows;
    });

    const prepared = await service.prepare('user-chunk', ids);

    expect(activitySource.findMany).toHaveBeenCalledTimes(2);
    const firstCallIds = (
      activitySource.findMany.mock.calls[0]?.[0] as {
        where: { activityId: { in: number[] } };
      }
    ).where.activityId.in;
    const secondCallIds = (
      activitySource.findMany.mock.calls[1]?.[0] as {
        where: { activityId: { in: number[] } };
      }
    ).where.activityId.in;
    expect(firstCallIds).toHaveLength(MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE);
    expect(secondCallIds).toHaveLength(5);
    expect(lifecycleEvents).toEqual([
      'query-batch-1',
      'evaluate-batch-1',
      'query-batch-2',
      'evaluate-batch-2',
    ]);
    expect(prepared.measuredPowerAllowedByActivity.get(firstId)).toBe(true);
    expect(prepared.measuredPowerAllowedByActivity.get(boundaryId)).toBe(false);
    expect(prepared.measuredPowerAllowedByActivity.get(overflowId)).toBe(true);
  });

  it('ignores NaN corroborating HR rows before valid 20s/30s peaks so optical 5s spikes are still rejected', async () => {
    const { service, activityPeakMetric } = fixture();
    const startTime = new Date('2026-04-02T10:00:00.000Z');
    activityPeakMetric.findMany.mockResolvedValueOnce([
      // Corrupted NaN 20s peak placed BEFORE the valid 30s peak must be ignored.
      {
        activityId: 91,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 20,
        value: Number.NaN,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime,
          avgHeartRate: 160,
        },
      },
      {
        activityId: 91,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 30,
        value: 180,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime,
          avgHeartRate: 160,
        },
      },
      // 205 bpm 5s spike vs 180 bpm 30s peak (diff 25 > 15) must be rejected.
      {
        activityId: 91,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 205,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime,
          avgHeartRate: 160,
        },
      },
    ] as never);

    const prepared = await service.prepare('user-nan-hr', [91]);
    expect(prepared.corroboratingHrPeakByActivity.get(91)).toBe(180);

    const obs = await service.calculate({
      userId: 'user-nan-hr',
      effectiveAt: new Date('2026-04-02T12:00:00.000Z'),
      eligibleActivityIds: [91],
      profile: {},
      currentMaxHr: 185,
      currentRestingHr: null,
      prepared,
    });

    // The 205 bpm 5s spike must be rejected against the 180 bpm 30s corroborating
    // peak (not accepted via NaN poisoning); fallback 30s=180 does not exceed currentMaxHr=185.
    expect(obs.filter((o) => o.metric === 'MAX_HR')).toEqual([]);
  });

  it('preserves exact equivalence across power (multi-source), pace (CS + 5k TP), and HR corroboration gates', async () => {
    const effectiveAt = new Date('2026-04-11T12:00:00.000Z');
    const peakRows = [
      // Activity 11: multiple primary sources (0.2 + 0.85) -> RELIABLE -> allowed
      ...modeledCurve.map((point) => ({
        activityId: 11,
        sport: SportType.RUN,
        type: PeakType.power,
        scaleType: ScaleType.TIME,
        scaleValue: point.seconds,
        value: point.value,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-01T10:00:00.000Z'),
          avgHeartRate: 165,
        },
      })),
      // Activity 12: higher power peaks, but sources are insufficient (0.1 + 0.3) -> must be excluded
      ...modeledCurve.map((point) => ({
        activityId: 12,
        sport: SportType.RUN,
        type: PeakType.power,
        scaleType: ScaleType.TIME,
        scaleValue: point.seconds,
        value: point.value + 150,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-02T10:00:00.000Z'),
          avgHeartRate: 160,
        },
      })),
      // Pace peaks for RUN CS + 5k TP
      {
        activityId: 11,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 1000,
        value: 5.0,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-01T10:00:00.000Z'),
          avgHeartRate: 165,
        },
      },
      {
        activityId: 12,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 2000,
        value: 2000 / 450,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-02T10:00:00.000Z'),
          avgHeartRate: 160,
        },
      },
      {
        activityId: 13,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 5000,
        value: 5000 / 1200,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-03T10:00:00.000Z'),
          avgHeartRate: 170,
        },
      },
      // Activity 12 HR: 205 bpm 5s spike with only 180 bpm 20s peak (diff 25 > 15) -> must be rejected
      {
        activityId: 12,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 205,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-02T10:00:00.000Z'),
          avgHeartRate: 160,
        },
      },
      {
        activityId: 12,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 20,
        value: 180,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-02T10:00:00.000Z'),
          avgHeartRate: 160,
        },
      },
      // Activity 13 HR: 192 bpm 5s peak corroborated by 183 bpm 30s peak (diff 9 <= 15) -> accepted
      {
        activityId: 13,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 5,
        value: 192,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-03T10:00:00.000Z'),
          avgHeartRate: 170,
        },
      },
      {
        activityId: 13,
        sport: SportType.RUN,
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: 30,
        value: 183,
        activity: {
          sportType: SportType.RUN,
          sportDefinitionCode: 'RUNNING',
          startTime: new Date('2026-04-03T10:00:00.000Z'),
          avgHeartRate: 170,
        },
      },
    ];
    const sourceRows = [
      {
        activityId: 11,
        metadata: { datasetQuality: { powerCoverage: 0.2 } },
      },
      {
        activityId: 11,
        metadata: { datasetQuality: { powerCoverage: 0.85 } },
      },
      {
        activityId: 12,
        metadata: { datasetQuality: { powerCoverage: 0.1 } },
      },
      {
        activityId: 12,
        metadata: { datasetQuality: { powerCoverage: 0.3 } },
      },
    ];

    const { service, activityPeakMetric, activitySource } = fixture();
    activityPeakMetric.findMany.mockResolvedValueOnce(peakRows as never);
    activitySource.findMany.mockResolvedValueOnce(sourceRows);

    const prepared = await service.prepare('user-1', [11, 12, 13]);
    const obs = await service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [11, 12, 13],
      profile: {},
      currentMaxHr: 180,
      currentRestingHr: null,
      prepared,
    });

    expect(obs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metric: 'CP',
          sport: SportType.RUN,
          value: 401,
          sourceActivityIds: [11],
        }),
        expect.objectContaining({
          metric: 'FTP',
          sport: SportType.RUN,
          value: 381,
          sourceActivityIds: [11],
        }),
        expect.objectContaining({
          metric: 'CS',
          sport: SportType.RUN,
        }),
        expect.objectContaining({
          metric: 'TP',
          sport: SportType.RUN,
          sourceActivityIds: [13],
        }),
        expect.objectContaining({
          metric: 'MAX_HR',
          sport: SportType.UNKNOWN,
          value: 192,
          sourceActivityIds: [13],
        }),
      ]),
    );

    // Non-prepared power fallback path must yield identical CP/FTP using ActivitySource lookup
    const fallback = fixture();
    fallback.activityPeakMetric.findMany.mockImplementation(
      async (args?: { where?: { type?: unknown } }) =>
        peakRows.filter((row) => row.type === args?.where?.type) as never,
    );
    fallback.activitySource.findMany.mockResolvedValueOnce(sourceRows);
    const fallbackObs = await fallback.service.calculate({
      userId: 'user-1',
      effectiveAt,
      eligibleActivityIds: [11, 12, 13],
      profile: {},
      currentMaxHr: 180,
      currentRestingHr: null,
    });
    expect(fallbackObs.find((o) => o.metric === 'CP')).toMatchObject({
      value: 401,
      sourceActivityIds: [11],
    });
    expect(fallbackObs.find((o) => o.metric === 'FTP')).toMatchObject({
      value: 381,
      sourceActivityIds: [11],
    });
  });

  it('replays 300 activities x 40 peaks (12,000 peak rows) without O(N*M^2) degradation', async () => {
    const { service, activityPeakMetric, activitySource } = fixture();
    const activityCount = 300;
    const baseMs = Date.parse('2026-01-01T08:00:00.000Z');
    const activityIds: number[] = [];
    const peakRows: Array<Record<string, unknown>> = [];
    const sourceRows: Array<{ activityId: number; metadata: unknown }> = [];

    const powerDurations = [
      5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420, 600, 900, 1200,
      1800, 2400, 3600, 5400,
    ]; // 20 power rows
    const paceDistances = [
      200, 400, 800, 1000, 1500, 2000, 3000, 5000, 10000, 15000,
    ]; // 10 pace rows
    const hrDurations = [1, 5, 10, 15, 30, 60, 120, 300, 600, 1200]; // 10 hr rows (total = 40/activity)

    for (let i = 0; i < activityCount; i += 1) {
      const id = 1000 + i;
      activityIds.push(id);
      const startTime = new Date(baseMs + i * 12 * 60 * 60 * 1000);
      const activityMeta = {
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUNNING',
        startTime,
        avgHeartRate: 158,
      };
      sourceRows.push({
        activityId: id,
        metadata: {
          datasetQuality: { powerCoverage: i % 2 === 0 ? 0.95 : 0.2 },
        },
      });
      for (const sec of powerDurations) {
        peakRows.push({
          activityId: id,
          sport: SportType.RUN,
          type: PeakType.power,
          scaleType: ScaleType.TIME,
          scaleValue: sec,
          value: Math.max(220, 520 - Math.log(sec) * 30 + (i % 7)),
          activity: activityMeta,
        });
      }
      for (const dist of paceDistances) {
        peakRows.push({
          activityId: id,
          sport: SportType.RUN,
          type: PeakType.pace,
          scaleType: ScaleType.DISTANCE,
          scaleValue: dist,
          value: Math.max(3.2, 5.2 - Math.log10(dist) * 0.45 + (i % 5) * 0.02),
          activity: activityMeta,
        });
      }
      for (const sec of hrDurations) {
        const isSpike = i === 150 && sec === 5;
        const value = isSpike
          ? 206
          : sec === 5
            ? 186 + (i % 5)
            : sec === 15
              ? 180 + (i % 4)
              : sec === 30
                ? 177 + (i % 4)
                : 170;
        peakRows.push({
          activityId: id,
          sport: SportType.RUN,
          type: PeakType.hr,
          scaleType: ScaleType.TIME,
          scaleValue: sec,
          value,
          activity: activityMeta,
        });
      }
    }

    expect(peakRows).toHaveLength(12_000);
    activityPeakMetric.findMany.mockResolvedValueOnce(peakRows as never);
    activitySource.findMany.mockResolvedValueOnce(sourceRows);

    const startedAt = performance.now();
    const prepared = await service.prepare('user-stress', activityIds);
    const eligible: number[] = [];
    let lastObservations: Awaited<ReturnType<typeof service.calculate>> = [];
    for (let i = 0; i < activityIds.length; i += 1) {
      eligible.push(activityIds[i]);
      lastObservations = await service.calculate({
        userId: 'user-stress',
        effectiveAt: new Date(baseMs + (i * 12 + 1) * 60 * 60 * 1000),
        eligibleActivityIds: eligible,
        profile: {},
        currentMaxHr: 175,
        currentRestingHr: null,
        prepared,
      });
    }
    const elapsedMs = performance.now() - startedAt;

    // 300 full replay steps over 12,000 peak rows stays well under 5s even on
    // shared 2-vCPU CI runners (vs tens of seconds with O(N*M^2) HR scans).
    expect(elapsedMs).toBeLessThan(5_000);
    expect(lastObservations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'MAX_HR', value: 190 }),
        expect.objectContaining({ metric: 'TP', sport: SportType.RUN }),
      ]),
    );

    // Specifically verify maxHeartRate over all 300 active activities (12,000
    // peak rows) stays linear without O(M^2) inner corroboration scans.
    const hrStart = performance.now();
    const maxHrFn = (
      service as unknown as {
        maxHeartRate: (args: unknown) => Promise<unknown[]>;
      }
    ).maxHeartRate.bind(service);
    const eligibleSet = new Set(eligible);
    for (let k = 0; k < 50; k += 1) {
      await maxHrFn({
        userId: 'user-stress',
        effectiveAt: new Date(baseMs + (299 * 12 + 1) * 60 * 60 * 1000),
        eligibleActivityIds: eligible,
        eligibleActivityIdSet: eligibleSet,
        profile: {},
        currentMaxHr: 175,
        currentRestingHr: null,
        prepared,
      });
    }
    const maxHr50ElapsedMs = performance.now() - hrStart;
    expect(maxHr50ElapsedMs).toBeLessThan(500);
  });

  it('prepare() uses flat 6-column peak select, narrow LTHR select without checks JSONB, and hashes csCacheKey', async () => {
    const { service, activityPeakMetric, prisma } = fixture();
    const startTime = new Date('2026-06-01T08:00:00.000Z');
    prisma.activity.findMany.mockResolvedValueOnce([
      {
        id: 701,
        sportType: SportType.RUN,
        sportDefinitionCode: 'RUNNING',
        startTime,
        endTime: new Date('2026-06-01T08:30:00.000Z'),
        timerTime: 1800,
        elapsedTime: 1800,
        avgHeartRate: 165,
        sessionRpe: 8,
        vo2max: null,
        fitnessMetricsSnapshot: null,
      },
    ] as never);
    activityPeakMetric.findMany.mockResolvedValueOnce([
      {
        activityId: 701,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 800,
        value: 4.1,
      },
      {
        activityId: 701,
        sport: SportType.RUN,
        type: PeakType.pace,
        scaleType: ScaleType.DISTANCE,
        scaleValue: 1500,
        value: 3.9,
      },
    ] as never);

    const prepared = await service.prepare('user-narrow-obs', [701]);

    const peakQuery = (
      activityPeakMetric.findMany.mock.calls[0] as unknown as [
        { select?: Record<string, unknown> },
      ]
    )[0];
    expect(peakQuery.select).toEqual({
      activityId: true,
      sport: true,
      type: true,
      scaleType: true,
      scaleValue: true,
      value: true,
    });
    expect(peakQuery.select).not.toHaveProperty('activity');

    const lthrQuery = (
      prisma.activityLthrObservation.findMany.mock.calls[0] as unknown as [
        { select?: Record<string, unknown> },
      ]
    )[0];
    expect(lthrQuery.select).toBeDefined();
    expect(lthrQuery.select).not.toHaveProperty('checks');

    expect(prepared.peakRows[0].activity.startTime).toEqual(startTime);
    expect(prepared.peakRows[0].activity).toBe(prepared.peakRows[1].activity);

    await service.calculate({
      userId: 'user-narrow-obs',
      effectiveAt: new Date('2026-06-01T09:00:00.000Z'),
      eligibleActivityIds: [701],
      profile: {},
      currentMaxHr: 190,
      currentRestingHr: 50,
      prepared,
    });
    const cacheKeys = [...prepared.csFitCache.keys()];
    expect(cacheKeys).toHaveLength(1);
    expect(cacheKeys[0]).toMatch(/^[a-f0-9]{64}$/);
  });
});
