import { describe, expect, it, jest } from '@jest/globals';
import { $Enums } from '@prisma/client';
import { ChartsService } from '../charts.service';
import { ActivityReadService } from '../../activity/activity-read.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';

function createService(
  rows: Array<Record<string, unknown>>,
  calculatedSummary: Record<string, unknown> | null = {
    model: 'GRIBBLE',
    modelVersion: 1,
  },
) {
  const sensorDataService = {
    getRecordSeriesMulti: jest.fn(async () => rows),
    getRecordMetricPresence: jest.fn(
      async (): Promise<
        Record<
          string,
          {
            nonNullCount: number;
            positiveCount: number;
            positiveWith?: Record<string, number>;
          }
        >
      > => ({
        power: { nonNullCount: 1, positiveCount: 1 },
      }),
    ),
  };
  const activityService = {
    getActivityMetricContext: jest.fn(async () => ({
      id: 42,
      userId: 'user-1',
      startTime: new Date('2026-08-01T00:00:00Z'),
      sportType: $Enums.SportType.RUN,
      timezone: 'UTC',
    })),
  };
  const users = {
    getBodyWeightAt: jest.fn(async (): Promise<number | null> => null),
    getComposedUserProfile: jest.fn(
      async (): Promise<{ cp?: number; wPrime?: number } | undefined> =>
        undefined,
    ),
  };
  const prisma = {
    activityFitnessMetricsSnapshot: {
      findUnique: jest.fn(
        async (): Promise<{ cpValue?: number; cpValue2?: number } | null> =>
          null,
      ),
    },
    activityCalculatedPower: {
      findUnique: jest.fn(async () => calculatedSummary),
    },
  };
  const pmc = {
    sumLoadBySport: jest.fn(async () => ({
      dailyValue: 0,
      runningValue: 0,
      cyclingValue: 0,
      swimmingValue: 0,
    })),
  };
  const service = new ChartsService(
    sensorDataService as never,
    {} as never,
    activityService as never,
    prisma as never,
    users as never,
    { t: jest.fn(() => 'not found') } as never,
    pmc as never,
    {} as never,
  );
  return { service, sensorDataService, users, prisma };
}

describe('ChartsService analysis parameters', () => {
  const rows = [{ time: '2026-08-01T00:00:00.000Z', power: 125 }];

  it('uses the snapshot alone when CP and W-prime are both frozen', async () => {
    const { service, users, prisma } = createService(rows);
    prisma.activityFitnessMetricsSnapshot.findUnique.mockResolvedValue({
      cpValue: 270,
      cpValue2: 20100,
    });
    await expect(
      service.getActivityMetricAvailability(
        'ride',
        ['w_prime_balance'],
        'user-1',
      ),
    ).resolves.toEqual({ availableMetrics: ['w_prime_balance'] });
    const result = await service.executeChartForActivity(
      'ride',
      'w_prime_balance',
      'user-1',
    );
    expect(result.metadata).toMatchObject({ cp: 270, w_prime: 20100 });
    expect(users.getComposedUserProfile).not.toHaveBeenCalled();
  });

  it('fills only missing snapshot parameters from a profile', async () => {
    const { service, users, prisma } = createService(rows);
    prisma.activityFitnessMetricsSnapshot.findUnique.mockResolvedValue({
      cpValue: 270,
    });
    users.getComposedUserProfile.mockResolvedValue({ cp: 280, wPrime: 21000 });
    const result = await service.executeChartForActivity(
      'ride',
      'w_prime_balance',
      'user-1',
    );
    expect(result.metadata).toMatchObject({ cp: 270, w_prime: 21000 });
    expect(users.getComposedUserProfile).toHaveBeenCalledTimes(1);
  });

  it('does not download a power series without effective parameters', async () => {
    const { service, sensorDataService } = createService(rows);
    const result = await service.executeChartForActivity(
      'ride',
      'w_prime_balance',
      'user-1',
    );
    expect(result.rows).toEqual([]);
    expect(result.metadata.error).toBeDefined();
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
  });
});

describe('ChartsService power source selection', () => {
  it('summarizes multi-day one-second recordings without spreading samples onto the stack', async () => {
    const rows = Array(180_000).fill({ power: 125 });
    rows[0] = { power: 0 };
    rows[rows.length - 1] = { power: 250 };

    const result = await createService(rows).service.executeChartForActivity(
      'long-ride',
      'power',
    );

    expect(result.metadata).toMatchObject({
      avg: 125,
      min: 0,
      max: 250,
      sum: 22_500_000,
      count: '180000',
      measuredCoverage: 1,
    });
  });

  it('uses calculatedPower when measured coverage is below 50%', async () => {
    const { service, sensorDataService } = createService([
      { time: '1', power: 250, calculatedPower: 120 },
      { time: '2', calculatedPower: 130 },
      { time: '3', calculatedPower: 140 },
    ]);

    const result = await service.executeChartForActivity('activity-1', 'power');

    expect(sensorDataService.getRecordSeriesMulti).toHaveBeenCalledWith(
      42,
      ['power', 'calculatedPower'],
      'UTC',
    );
    expect(result.metadata).toMatchObject({
      powerSource: 'CALCULATED',
      measuredCoverage: 0.3333,
      avg: 130,
      calculatedPowerModel: 'GRIBBLE',
      calculatedPowerModelVersion: 1,
    });
    expect(result.rows[0]).toMatchObject({ power: 250, calculatedPower: 120 });
  });

  it('keeps measured power authoritative at 50% coverage', async () => {
    const { service } = createService(
      [
        { time: '1', power: 250, calculatedPower: 120 },
        { time: '2', power: 270, calculatedPower: 130 },
        { time: '3', calculatedPower: 140 },
        { time: '4', calculatedPower: 150 },
      ],
      null,
    );

    const result = await service.executeChartForActivity('activity-1', 'power');

    expect(result.metadata).toMatchObject({
      powerSource: 'MEASURED',
      measuredCoverage: 0.5,
      avg: 260,
    });
    expect(result.metadata.calculatedPowerModel).toBeUndefined();
  });

  it('counts zero watts as measured power and ignores a stale calculated summary', async () => {
    const { service } = createService([
      { time: '1', power: 0, calculatedPower: 120 },
      { time: '2', power: 0, calculatedPower: 130 },
      { time: '3', power: 250, calculatedPower: 140 },
      { time: '4', calculatedPower: 150 },
    ]);

    const result = await service.executeChartForActivity('activity-1', 'power');

    expect(result.metadata).toMatchObject({
      powerSource: 'MEASURED',
      measuredCoverage: 0.75,
      min: 0,
      max: 250,
      avg: 83.33,
      count: '3',
    });
    expect(result.metadata.calculatedPowerModel).toBeUndefined();
  });
});

describe('ChartsService running dynamics derivation', () => {
  it('uses recorded step length and otherwise derives it from speed and cadence', async () => {
    const { service } = createService([
      {
        time: '2026-08-01 08:00:00',
        stepLength: 1050,
        speed: 3,
        cadence: 90,
      },
      {
        time: '2026-08-01 08:00:01',
        speed: 3,
        cadence: 90,
      },
    ]);

    const result = await service.executeChartForActivity(
      'activity-1',
      'stepLength',
    );

    expect(result.rows).toEqual([
      expect.objectContaining({ stepLength: 1050 }),
      expect.objectContaining({ stepLength: 1000 }),
    ]);
  });

  it('uses recorded vertical ratio and derives it from oscillation and step length when absent', async () => {
    const { service, sensorDataService } = createService([
      {
        time: '2026-08-01 08:00:00',
        distance: '0',
        verticalRatio: 7.8,
        verticalOscillation: 80,
        stepLength: 1000,
      },
      {
        time: '2026-08-01 08:00:01',
        distance: '3',
        verticalOscillation: 82,
        stepLength: 1000,
      },
    ]);

    const result = await service.executeChartForActivity(
      'activity-1',
      'verticalRatio',
    );

    expect(sensorDataService.getRecordSeriesMulti).toHaveBeenCalledWith(
      42,
      [
        'verticalRatio',
        'verticalOscillation',
        'stepLength',
        'speed',
        'cadence',
      ],
      'UTC',
    );
    expect(result.rows).toEqual([
      expect.objectContaining({ verticalRatio: 7.8 }),
      expect.objectContaining({ verticalRatio: 8.2 }),
    ]);
    expect(result.metadata).toMatchObject({ avg: 8, derived: 1 });
  });

  it('derives flight time and flight ratio from cadence and ground contact time', async () => {
    const sourceRows = [
      {
        time: '2026-08-01 08:00:00',
        distance: '0',
        cadence: 90,
        stanceTime: 250,
      },
    ];
    const { service } = createService(sourceRows);

    const flightTime = await service.executeChartForActivity(
      'activity-1',
      'flightTime',
    );
    const flightRatio = await service.executeChartForActivity(
      'activity-1',
      'flightRatio',
    );

    expect(flightTime.rows[0]).toMatchObject({ flightTime: 83.33 });
    expect(flightRatio.rows[0]).toMatchObject({ flightRatio: 25 });
  });

  it('prefers recorded stance percentage when deriving flight ratio', async () => {
    const { service } = createService([
      {
        time: '2026-08-01 08:00:00',
        cadence: 90,
        stanceTime: 250,
        stanceTimePercent: 70,
      },
    ]);

    const result = await service.executeChartForActivity(
      'activity-1',
      'flightRatio',
    );

    expect(result.rows[0]).toMatchObject({ flightRatio: 30 });
  });

  it('prefers recorded cumulative cycles for total steps', async () => {
    const { service } = createService([
      { time: '2026-08-01 08:00:00', totalCycles: 1 },
      { time: '2026-08-01 08:00:01', totalCycles: 90 },
    ]);

    const result = await service.executeChartForActivity(
      'activity-1',
      'totalSteps',
    );

    expect(result.metadata).toMatchObject({
      sum: 180,
      source: 'RECORDED_CYCLES',
    });
  });

  it('integrates total steps over timestamped cadence samples', async () => {
    const { service } = createService([
      { time: '2026-08-01 08:00:00', distance: '0', cadence: 90 },
      { time: '2026-08-01 08:00:01', distance: '3', cadence: 90 },
      { time: '2026-08-01 08:00:02', distance: '6', cadence: 90 },
    ]);

    const result = await service.executeChartForActivity(
      'activity-1',
      'totalSteps',
    );

    expect(result.metadata).toMatchObject({ sum: 6, max: 6, derived: 1 });
    expect(result.rows.at(-1)).toMatchObject({ totalSteps: 6 });
  });
});

describe('ChartsService weekPressure', () => {
  it('loads both weeks with two activity aggregates and two PMC aggregates', async () => {
    const sumLoadBySport = jest.fn(async () => ({
      dailyValue: 10,
      runningValue: 42,
      cyclingValue: 7,
      swimmingValue: 0,
    }));
    const aggregate = jest.fn(async () => ({
      _count: { _all: 3 },
      _sum: {
        elapsedTime: 3600,
        distance: 10000,
        ascent: 120,
        calories: 600,
      },
      _avg: { avgSpeed: 3.2, avgPower: 210, avgHeartRate: 148 },
    }));
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { t: jest.fn(() => 'not found') } as never,
      { sumLoadBySport } as never,
      { aggregate } as never,
    );

    const result = await service.getWeeklySummaryPair('user-1', {
      end: '2026-08-16',
      sportType: 'RUN',
    });

    expect(aggregate).toHaveBeenCalledTimes(2);
    expect(sumLoadBySport).toHaveBeenCalledTimes(2);
    const monday = new Date('2026-08-10T00:00:00.000Z');
    const sunday = new Date('2026-08-16T23:59:59.999Z');
    expect(aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          startTime: { gte: monday, lte: sunday },
        }),
      }),
    );
    expect(sumLoadBySport).toHaveBeenCalledWith('user-1', monday, sunday);
    expect(result.weekCount).toEqual({ current: 3, previous: 3 });
    expect(result.weekPower).toEqual({ current: 210, previous: 210 });
    expect(result.weekPressure.current).toBe(42);
    expect(result.weekPressure.previous).toBe(42);
  });
});

describe('ChartsService getActivityMetricAvailability', () => {
  it('requires weight at the activity time for running effectiveness but not efficiency index', async () => {
    const { service, users, sensorDataService } = createService([
      { speed: 4, power: 200 },
    ]);
    sensorDataService.getRecordMetricPresence.mockResolvedValue({
      speed: { nonNullCount: 1, positiveCount: 1, positiveWith: { power: 1 } },
      power: { nonNullCount: 1, positiveCount: 1 },
    });
    await expect(
      service.getActivityMetricAvailability('run', ['ei'], 'user-1'),
    ).resolves.toEqual({ availableMetrics: ['ei'] });
    expect(users.getBodyWeightAt).not.toHaveBeenCalled();
    await expect(
      service.getActivityMetricAvailability('run', ['ei', 're'], 'user-1'),
    ).resolves.toEqual({ availableMetrics: ['ei'] });
    expect(users.getBodyWeightAt).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-08-01T00:00:00Z'),
    );
    users.getBodyWeightAt.mockResolvedValue(75);
    await expect(
      service.getActivityMetricAvailability('run', ['re', 'ei'], 'user-1'),
    ).resolves.toEqual({ availableMetrics: ['re', 'ei'] });
    const data = await service.executeChartForActivity('run', 're', 'user-1');
    expect(data.rows[0]).toMatchObject({ re: 1.5 });
    expect(users.getComposedUserProfile).not.toHaveBeenCalled();
  });

  it('does not advertise ratios if either sensor has only zero or missing samples', async () => {
    const { service, sensorDataService } = createService([]);
    sensorDataService.getRecordMetricPresence.mockResolvedValue({
      power: { nonNullCount: 4, positiveCount: 0 },
      speed: { nonNullCount: 4, positiveCount: 4 },
      heartRate: { nonNullCount: 4, positiveCount: 4 },
    });
    await expect(
      service.getActivityMetricAvailability(
        'ride',
        ['power', 'aePower', 're', 'ei'],
        'user-1',
      ),
    ).resolves.toEqual({ availableMetrics: ['power'] });
  });

  it('checks all candidate metrics in a single sensor scan including derived running dynamics and calculated power', async () => {
    const getRecordMetricPresence = jest.fn(async () => ({
      enhancedAltitude: { nonNullCount: 120, positiveCount: 120 },
      speed: {
        nonNullCount: 120,
        positiveCount: 120,
        positiveWith: { cadence: 120 },
      },
      cadence: { nonNullCount: 120, positiveCount: 120 },
      heartRate: { nonNullCount: 120, positiveCount: 120 },
      power: { nonNullCount: 0, positiveCount: 0 },
      calculatedPower: { nonNullCount: 120, positiveCount: 120 },
      stanceTime: { nonNullCount: 0, positiveCount: 0 },
      stanceTimePercent: { nonNullCount: 0, positiveCount: 0 },
      verticalOscillation: {
        nonNullCount: 120,
        positiveCount: 120,
        positiveWith: { 'speed,cadence': 120 },
      },
      verticalRatio: { nonNullCount: 0, positiveCount: 0 },
      stepLength: { nonNullCount: 0, positiveCount: 0 },
      totalCycles: { nonNullCount: 0, positiveCount: 0 },
      temperature: { nonNullCount: 0, positiveCount: 0 },
    }));
    const activityQuery = {
      getActivityMetricContext: jest.fn(async () => ({
        id: 42,
        userId: 'user-1',
        sportType: $Enums.SportType.RUN,
        timezone: 'UTC',
      })),
    };
    const service = new ChartsService(
      { getRecordMetricPresence } as never,
      {} as never,
      activityQuery as never,
      {} as never,
      {} as never,
      { t: jest.fn(() => 'not found') } as never,
      {} as never,
      {} as never,
    );

    const result = await service.getActivityMetricAvailability(
      'activity-1',
      [
        'enhancedAltitude',
        'speed',
        'cadence',
        'heartRate',
        'power',
        'stepLength',
        'verticalOscillation',
        'verticalRatio',
        'stanceTime',
        'flightTime',
        'flightRatio',
        'totalSteps',
        'temperature',
      ],
      'user-1',
    );

    expect(getRecordMetricPresence).toHaveBeenCalledTimes(1);
    expect(result.availableMetrics).toEqual([
      'enhancedAltitude',
      'speed',
      'cadence',
      'heartRate',
      'power',
      'stepLength',
      'verticalOscillation',
      'verticalRatio',
      'totalSteps',
    ]);
  });

  it('returns an empty list without touching sensor storage when metrics is empty', async () => {
    const getRecordMetricPresence = jest.fn();
    const service = new ChartsService(
      { getRecordMetricPresence } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { t: jest.fn(() => 'not found') } as never,
      {} as never,
      {} as never,
    );

    const result = await service.getActivityMetricAvailability(
      'activity-1',
      [],
      'user-1',
    );

    expect(result).toEqual({ availableMetrics: [] });
    expect(getRecordMetricPresence).not.toHaveBeenCalled();
  });
});

describe('ChartsService strength summary', () => {
  it('includes only owned ready activities that have not been merged', async () => {
    const findMany = jest.fn(async () => [
      {
        startTime: new Date('2026-12-01T00:00:00.000Z'),
        elapsedTime: 600,
        strengthExercises: [],
      },
    ]);
    const prisma = { activity: { findMany } };
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      new ActivityReadService(prisma as never),
    );

    jest.useFakeTimers().setSystemTime(new Date('2026-12-07T16:10:00Z'));
    const summary = await service
      .getStrengthSummary('owner')
      .finally(() => jest.useRealTimers());

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: readyActivityWhere({
          userId: 'owner',
          mergedIntoActivityId: null,
          startTime: {
            gte: new Date('2026-11-24T00:00:00.000Z'),
            lte: new Date('2026-12-07T23:59:59.999Z'),
          },
          OR: [
            { sportDefinitionCode: 'STRENGTH_TRAINING' },
            { strengthExercises: { some: {} } },
          ],
        }),
      }),
    );
    expect(summary.current).toMatchObject({
      sessions: 1,
      durationSeconds: 600,
    });
    expect(summary.previous.sessions).toBe(0);
  });

  it('keeps earlier strength days separate from the comparison total', async () => {
    const findMany = jest.fn(async () =>
      ['2024-02-29', '2024-12-21', '2024-12-28'].map((date) => ({
        startTime: new Date(date + 'T15:59:59Z'),
        elapsedTime: 20,
        strengthExercises: [],
      })),
    );
    const prisma = { activity: { findMany } };
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      new ActivityReadService(prisma as never),
    );
    const opts = { endDate: '2024-12-28', timezone: 'Asia/Shanghai' };
    const result = await service.getStrengthSummary('owner', 7, {
      ...opts,
      earlierDays: 360,
    });
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(result.current.sessions).toBe(1);
    expect(result.previous.sessions).toBe(1);
    expect(result.daily).toHaveLength(7);
    expect(result.earlierDaily).toHaveLength(360);
    expect(result.earlierDaily.find((d) => d.date === '2024-02-29')?.sessions).toBe(1);
    expect(result.earlierDaily.at(-1)?.date).toBe('2024-12-21');
    for (const earlierDays of [undefined, -1, 7.5, 361, Infinity]) {
      const normal = await service.getStrengthSummary('owner', 7, {
        ...opts,
        earlierDays,
      });
      expect(normal.earlierDaily).toHaveLength(7);
    }
  });

  it('HOME-03: uses IANA timezone local day bounds for getStrengthSummary when timezone + endDate are provided', async () => {
    const findMany = jest.fn(async () => [
      {
        // 2026-12-03 06:00 Asia/Shanghai = 2026-12-02 22:00 UTC
        startTime: new Date('2026-12-02T22:00:00.000Z'),
        elapsedTime: 1800,
        strengthExercises: [],
      },
    ]);
    const prisma = { activity: { findMany } };
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      new ActivityReadService(prisma as never),
    );

    const summary = await service.getStrengthSummary('owner', 7, {
      endDate: '2026-12-09',
      timezone: 'Asia/Shanghai',
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: readyActivityWhere({
          userId: 'owner',
          mergedIntoActivityId: null,
          startTime: {
            // 2026-11-26 00:00 +08:00 = 2026-11-25T16:00:00.000Z
            gte: new Date('2026-11-25T16:00:00.000Z'),
            // 2026-12-10 00:00 +08:00 = 2026-12-09T16:00:00.000Z
            lt: new Date('2026-12-09T16:00:00.000Z'),
          },
          OR: [
            { sportDefinitionCode: 'STRENGTH_TRAINING' },
            { strengthExercises: { some: {} } },
          ],
        }),
      }),
    );
    expect(summary.current.sessions).toBe(1);
    expect(summary.previous.sessions).toBe(0);
    expect(summary.daily.find((d) => d.date === '2026-12-03')?.sessions).toBe(1);
  });
});

describe('ChartsService Batch 4A timezone, nullable sensors, and rolling7d', () => {
  it('HOME-02: resolves natural ISO week in America/Los_Angeles (Sunday 23:59) and across DST transitions without UTC shift', async () => {
    const sumLoadBySport = jest.fn(async () => ({
      dailyValue: 0,
      runningValue: 0,
      cyclingValue: 0,
      swimmingValue: 0,
    }));
    const aggregate = jest.fn(async (args: { where: { startTime: { gte: Date; lt?: Date } } }) => {
      // Activity on Wed 2026-12-09 10:00 LA = 2026-12-09T18:00:00.000Z
      const actTime = new Date('2026-12-09T18:00:00.000Z').getTime();
      const gte = args.where.startTime.gte.getTime();
      const lt = args.where.startTime.lt!.getTime();
      const hit = actTime >= gte && actTime < lt ? 1 : 0;
      return {
        _count: { _all: hit },
        _sum: { elapsedTime: hit * 1800, distance: hit * 5000, ascent: 0, calories: 0 },
        _avg: { avgSpeed: hit ? 3.5 : null, avgPower: null, avgHeartRate: null },
      };
    });
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { sumLoadBySport } as never,
      { aggregate } as never,
    );

    // Sunday 2026-12-13 in LA (23:59 local = Mon 07:59 UTC) must still belong to Dec 7–13 week!
    const la = await service.getWeeklySummaryPair('user-la', {
      weekDate: '2026-12-13',
      timezone: 'America/Los_Angeles',
      window: 'week',
      sportType: 'RUN',
    });

    expect(aggregate.mock.calls[0][0].where.startTime).toEqual({
      gte: new Date('2026-12-07T08:00:00.000Z'), // Mon Dec 7 00:00 PST
      lt: new Date('2026-12-14T08:00:00.000Z'),  // Mon Dec 14 00:00 PST
    });
    expect(aggregate.mock.calls[1][0].where.startTime).toEqual({
      gte: new Date('2026-11-30T08:00:00.000Z'), // Mon Nov 30 00:00 PST
      lt: new Date('2026-12-07T08:00:00.000Z'),  // Mon Dec 7 00:00 PST
    });
    expect(la.weekCount).toEqual({ current: 1, previous: 0 });

    // Spring-forward DST week in America/Los_Angeles (2026-03-08): Mon Mar 2 PST -> Mon Mar 9 PDT (167h week)
    aggregate.mockClear();
    await service.getWeeklySummaryPair('user-la', {
      weekDate: '2026-03-08',
      timezone: 'America/Los_Angeles',
      window: 'week',
    });
    expect(aggregate.mock.calls[0][0].where.startTime).toEqual({
      gte: new Date('2026-03-02T08:00:00.000Z'), // PST (-08:00)
      lt: new Date('2026-03-09T07:00:00.000Z'),  // PDT (-07:00)
    });
  });

  it('HOME-05: preserves null for missing sensor averages while keeping additive metrics at 0', async () => {
    const sumLoadBySport = jest.fn(async () => ({
      dailyValue: 0,
      runningValue: 0,
      cyclingValue: 0,
      swimmingValue: 0,
    }));
    const aggregate = jest.fn(async () => ({
      _count: { _all: 2 },
      _sum: { elapsedTime: 3600, distance: 10000, ascent: 0, calories: 0 },
      _avg: { avgSpeed: null, avgPower: null, avgHeartRate: null },
    }));
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { sumLoadBySport } as never,
      { aggregate } as never,
    );

    const result = await service.getWeeklySummaryPair('user-nosensor', {
      weekDate: '2026-12-09',
      timezone: 'UTC',
    });

    expect(result.weekCount).toEqual({ current: 2, previous: 2 });
    expect(result.weekClimb).toEqual({ current: 0, previous: 0 });
    expect(result.weekSpeed).toEqual({ current: null, previous: null });
    expect(result.weekPower).toEqual({ current: null, previous: null });
    expect(result.weekHeartRate).toEqual({ current: null, previous: null });
  });

  it('HOME-26(A): window="rolling7d" queries rolling 7d vs prior 7d ending on local endDate', async () => {
    const sumLoadBySport = jest.fn(async () => ({
      dailyValue: 0,
      runningValue: 0,
      cyclingValue: 0,
      swimmingValue: 0,
    }));
    const aggregate = jest.fn(async (args: { where: { startTime: { gte: Date; lt?: Date } } }) => {
      // Activity on Sun 2026-12-06 12:00 UTC -> outside Mon-Sun week of Dec 9, INSIDE rolling 7d (Dec 3..Dec 9)!
      const actTime = new Date('2026-12-06T12:00:00.000Z').getTime();
      const gte = args.where.startTime.gte.getTime();
      const lt = args.where.startTime.lt!.getTime();
      const hit = actTime >= gte && actTime < lt ? 1 : 0;
      return {
        _count: { _all: hit },
        _sum: { elapsedTime: hit * 1800, distance: hit * 8000, ascent: 0, calories: 0 },
        _avg: { avgSpeed: hit ? 4.0 : null, avgPower: null, avgHeartRate: null },
      };
    });
    const service = new ChartsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { sumLoadBySport } as never,
      { aggregate } as never,
    );

    const rolling = await service.getWeeklySummaryPair('user-1', {
      endDate: '2026-12-09',
      timezone: 'UTC',
      window: 'rolling7d',
    });

    expect(aggregate.mock.calls[0][0].where.startTime).toEqual({
      gte: new Date('2026-12-03T00:00:00.000Z'),
      lt: new Date('2026-12-10T00:00:00.000Z'),
    });
    expect(aggregate.mock.calls[1][0].where.startTime).toEqual({
      gte: new Date('2026-11-26T00:00:00.000Z'),
      lt: new Date('2026-12-03T00:00:00.000Z'),
    });
    expect(rolling.weekCount).toEqual({ current: 1, previous: 0 });
    expect(rolling.weekDistance).toEqual({ current: 8000, previous: 0 });
  });
});

describe('ChartsService canonical average speed alignment', () => {
  it('uses canonical distance/timerTime average for speed chart metadata instead of positive-only GPS sample mean', async () => {
    const sensorDataService = {
      getRecordSeriesWithStats: jest.fn(async () => ({
        rows: [
          { time: '2026-08-01 08:00:00', speed: 0 },
          { time: '2026-08-01 08:00:01', speed: 3.6 },
          { time: '2026-08-01 08:00:02', speed: 3.6 },
        ],
        stats: {
          count: 3,
          average: 3.6,
          min: 0,
          max: 3.6,
          sum: 7.2,
        },
      })),
    };
    const activityService = {
      getActivityMetricContext: jest.fn(async () => ({
        id: 42,
        userId: 'user-1',
        startTime: new Date('2026-08-01T08:00:00Z'),
        sportType: $Enums.SportType.RUN,
        timezone: 'UTC',
        distance: 5000,
        timerTime: 1500, // 3.3333 m/s (5:00/km)
        elapsedTime: 1620,
        avgSpeed: 3.1,
      })),
    };
    const service = new ChartsService(
      sensorDataService as never,
      {} as never,
      activityService as never,
      {} as never,
      {} as never,
      { t: jest.fn(() => 'not found') } as never,
      {} as never,
      {} as never,
    );

    const chart = await service.executeChartForActivity(
      'run-1',
      'speed',
      'user-1',
    );

    expect(chart.metadata.avg).toBe(3.33);
    expect(chart.metadata.max).toBe(3.6);
  });

  it('falls back to sample average when activity summary lacks distance, duration, and avgSpeed', async () => {
    const sensorDataService = {
      getRecordSeriesWithStats: jest.fn(async () => ({
        rows: [
          { time: '2026-08-01 08:00:00', speed: 3.0 },
          { time: '2026-08-01 08:00:01', speed: 4.0 },
        ],
        stats: {
          count: 2,
          average: 3.5,
          min: 3.0,
          max: 4.0,
          sum: 7.0,
        },
      })),
    };
    const activityService = {
      getActivityMetricContext: jest.fn(async () => ({
        id: 42,
        userId: 'user-1',
        startTime: new Date('2026-08-01T08:00:00Z'),
        sportType: $Enums.SportType.RUN,
        timezone: 'UTC',
        distance: null,
        timerTime: null,
        elapsedTime: null,
        avgSpeed: null,
      })),
    };
    const service = new ChartsService(
      sensorDataService as never,
      {} as never,
      activityService as never,
      {} as never,
      {} as never,
      { t: jest.fn(() => 'not found') } as never,
      {} as never,
      {} as never,
    );

    const chart = await service.executeChartForActivity(
      'run-2',
      'speed',
      'user-1',
    );

    expect(chart.metadata.avg).toBe(3.5);
  });
});
