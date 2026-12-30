import { describe, expect, it, jest } from '@jest/globals';
import { MetricSource, SportType } from '@prisma/client';
import {
  AnalyzeFitnessOrchestratorService,
  UserFitnessRefreshError,
} from '../analyze-fitness-orchestrator.service';

describe('AnalyzeFitnessOrchestratorService refresh failures', () => {
  function createService() {
    return new AnalyzeFitnessOrchestratorService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  }

  it('runs every PRE task and propagates real task failures', async () => {
    const service = createService();
    const failure = new Error('database unavailable');
    jest
      .spyOn(service, 'recalculateUserCPAndFTP')
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'recalculateUserCS').mockResolvedValue(undefined);
    jest.spyOn(service, 'recalculateUserTP').mockResolvedValue(undefined);
    jest.spyOn(service, 'recalculateUserLTHR').mockResolvedValue(undefined);
    jest
      .spyOn(service, 'observeMaxHrFromActivitiesAndUpdate')
      .mockResolvedValue(undefined);

    const result = service.refreshUserFitnessProfilePre('user-1', [
      SportType.RUN,
      SportType.CYCLING,
    ]);

    await expect(result).rejects.toMatchObject({
      name: 'UserFitnessRefreshError',
      stage: 'PRE',
      userId: 'user-1',
      failures: [{ task: 'CP_FTP:RUN', error: failure }],
    } satisfies Partial<UserFitnessRefreshError>);
    expect(service.recalculateUserCPAndFTP).toHaveBeenCalledTimes(2);
    expect(service.recalculateUserCS).toHaveBeenCalledTimes(2);
    expect(service.recalculateUserTP).toHaveBeenCalledTimes(1);
    expect(service.recalculateUserLTHR).toHaveBeenCalledTimes(1);
    expect(service.observeMaxHrFromActivitiesAndUpdate).toHaveBeenCalledTimes(
      1,
    );
  });

  it('initializes MAX_HR from a sustained observed peak when no baseline exists', async () => {
    const observedAt = new Date('2026-11-03T03:53:16.000Z');
    const findMany = jest.fn(async () => [
      {
        activityId: 50,
        scaleValue: 5,
        value: 184,
        activity: {
          hashId: 'activity-50',
          startTime: observedAt,
          avgHeartRate: 158,
        },
      },
    ]);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      {
        checkAutoUpdatePermission: jest.fn(async () => true),
        getEffectiveUserFitnessMetric: jest.fn(async () => null),
        upsertFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );

    await service.observeMaxHrFromActivitiesAndUpdate(
      'user-1',
      new Date('2026-11-04T23:59:59.000Z'),
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ scaleValue: 5 }),
      }),
    );
    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'MAX_HR',
      184,
      SportType.UNKNOWN,
      undefined,
      MetricSource.AUTO,
      observedAt,
      {
        originPayload: {
          method: 'OBSERVED_ACTIVITY_PEAK',
          activityId: 50,
          activityHashId: 'activity-50',
          windowSeconds: 5,
          observationBpm: 184,
        },
      },
    );
  });

  it('does not initialize MAX_HR from an uncorroborated one-second spike', async () => {
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const findMany = jest.fn(async () => []);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      {
        checkAutoUpdatePermission: jest.fn(async () => true),
        getEffectiveUserFitnessMetric: jest.fn(async () => null),
        upsertFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );

    await service.observeMaxHrFromActivitiesAndUpdate('user-1');

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ scaleValue: 5 }),
      }),
    );
    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('requires a sustained 5s peak and rejects optical HR spikes even when raising an existing MAX_HR baseline', async () => {
    const calculationDate = new Date('2026-11-04T23:59:59.000Z');
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const findMany = jest.fn(async () => [
      {
        activityId: 49,
        scaleValue: 5,
        value: 220,
        activity: {
          hashId: 'activity-49',
          startTime: new Date('2014-03-01T08:00:00.000Z'),
          avgHeartRate: 126,
        },
      },
      {
        activityId: 50,
        scaleValue: 5,
        value: 184,
        activity: {
          hashId: 'activity-50',
          startTime: new Date('2026-11-03T03:53:16.000Z'),
          avgHeartRate: 162,
        },
      },
    ]);
    const service = new AnalyzeFitnessOrchestratorService(
      {
        activityPeakMetric: {
          findMany,
        },
      } as never,
      {
        checkAutoUpdatePermission: jest.fn(async () => true),
        getEffectiveUserFitnessMetric: jest.fn(async () => ({ value: 180 })),
        upsertFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );

    await service.observeMaxHrFromActivitiesAndUpdate(
      'user-1',
      calculationDate,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          scaleValue: 5,
          value: expect.objectContaining({ lte: 210 }),
        }),
      }),
    );
    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'MAX_HR',
      184,
      SportType.UNKNOWN,
      undefined,
      MetricSource.AUTO,
      calculationDate,
      expect.any(Object),
    );
  });

  it('does not observe or write MAX_HR when automatic updates are disabled', async () => {
    const findFirst = jest.fn();
    const upsertFitnessMetric = jest.fn();
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findFirst } } as never,
      {
        checkAutoUpdatePermission: jest.fn(async () => false),
        getEffectiveUserFitnessMetric: jest.fn(),
        upsertFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );

    await service.observeMaxHrFromActivitiesAndUpdate('user-1');

    expect(findFirst).not.toHaveBeenCalled();
    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('promotes a corroborated passive LTHR estimate to AUTO', async () => {
    const findMany = jest.fn(async () => [
      {
        id: 'obs-1',
        activityId: 101,
        candidateBpm: 173,
        observedAt: new Date('2026-08-03T06:00:00.000Z'),
        protocol: 'OBSERVED',
        algorithmVersion: 1,
      },
      {
        id: 'obs-2',
        activityId: 102,
        candidateBpm: 175,
        observedAt: new Date('2026-08-06T06:00:00.000Z'),
        protocol: 'OBSERVED',
        algorithmVersion: 1,
      },
    ]);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const getEffectiveUserFitnessMetric = jest.fn(
      async (_userId: string, type: string) =>
        type === 'MAX_HR' ? { value: 190 } : { value: 55 },
    );
    const getUserFitnessMetric = jest.fn(async () => ({ value: 171 }));
    const service = new AnalyzeFitnessOrchestratorService(
      { activityLthrObservation: { findMany } } as never,
      {
        upsertFitnessMetric,
        getEffectiveUserFitnessMetric,
        getUserFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );
    const calculationDate = new Date('2026-08-07T00:00:00.000Z');

    await service.recalculateUserLTHR('user-1', calculationDate, [
      SportType.RUN,
    ]);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'LTHR',
      175,
      SportType.RUN,
      undefined,
      MetricSource.AUTO,
      calculationDate,
      expect.objectContaining({
        originPayload: expect.objectContaining({
          method: 'PASSIVE_30M_TAIL20',
          tier: 'CORROBORATED',
          supportCount: 2,
        }),
      }),
    );
  });

  it('keeps one passive LTHR observation on the ESTIMATED track', async () => {
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      {
        activityLthrObservation: {
          findMany: jest.fn(async () => [
            {
              id: 'obs-1',
              activityId: 101,
              candidateBpm: 174,
              observedAt: new Date('2026-08-06T06:00:00.000Z'),
              protocol: 'OBSERVED',
              algorithmVersion: 1,
            },
          ]),
        },
      } as never,
      {
        upsertFitnessMetric,
        getEffectiveUserFitnessMetric: jest.fn(
          async (_userId: string, type: string) =>
            type === 'MAX_HR' ? { value: 190 } : { value: 55 },
        ),
        getUserFitnessMetric: jest.fn(async () => null),
      } as never,
      {} as never,
      {} as never,
    );
    const calculationDate = new Date('2026-08-07T00:00:00.000Z');

    await service.recalculateUserLTHR('user-1', calculationDate, [
      SportType.RUN,
    ]);

    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'LTHR',
      174,
      SportType.RUN,
      undefined,
      MetricSource.ESTIMATED,
      calculationDate,
      expect.objectContaining({
        originPayload: expect.objectContaining({
          tier: 'SINGLE_HIGH_QUALITY',
        }),
      }),
    );
  });

  it('excludes power peaks whose original source has no measured power', async () => {
    const findMany = jest.fn(async () =>
      [1, 5, 10, 60, 300, 1200].map((scaleValue) => ({
        activityId: 88,
        scaleValue,
        value: 100,
        activity: {
          activitySources: [
            { metadata: { datasetQuality: { powerCoverage: 0 } } },
          ],
        },
      })),
    );
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserCPAndFTP(
      'user-no-power',
      SportType.CYCLING,
      new Date('2026-08-13T00:00:00.000Z'),
    );

    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('does not project CP from peaks whose measured-power evidence is unknown', async () => {
    const findMany = jest.fn(async () =>
      [1, 5, 10, 60, 300, 1200].map((scaleValue) => ({
        activityId: 77,
        scaleValue,
        value: 100,
        activity: { activitySources: [] },
      })),
    );
    const upsertAutoFitnessMetrics = jest.fn(async () => []);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertAutoFitnessMetrics } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserCPAndFTP(
      'user-unknown-power',
      SportType.CYCLING,
      new Date('2026-08-13T00:00:00.000Z'),
    );

    expect(upsertAutoFitnessMetrics).not.toHaveBeenCalled();
  });

  it('publishes a CP model as one atomic batch instead of parallel metric transactions', async () => {
    const durations = [30, 60, 180, 600, 1200, 3600];
    const powers = [800, 650, 500, 430, 330, 280];
    const findMany = jest.fn(async () =>
      durations.map((scaleValue, index) => ({
        activityId: 1000 + index,
        scaleValue,
        value: powers[index],
        activity: {
          activitySources: [
            { metadata: { datasetQuality: { powerCoverage: 1 } } },
          ],
        },
      })),
    );
    const upsertAutoFitnessMetrics = jest.fn(async () => []);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertAutoFitnessMetrics, upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );
    const calculationDate = new Date('2026-10-13T00:00:00.000Z');

    await service.recalculateUserCPAndFTP(
      'user-power-model',
      SportType.CYCLING,
      calculationDate,
    );

    expect(upsertAutoFitnessMetrics).toHaveBeenCalledTimes(1);
    expect(upsertAutoFitnessMetrics).toHaveBeenCalledWith(
      'user-power-model',
      SportType.CYCLING,
      [
        { type: 'CP', value: 401 },
        { type: 'FTP', value: 381 },
        { type: 'P_MAX', value: 800 },
        { type: 'W_PRIME', value: 84_655 },
      ],
      calculationDate,
      {
        originPayload: {
          method: 'CP_MODEL',
          peaks: durations.map((seconds, index) => ({
            seconds,
            watts: powers[index],
            activityId: 1000 + index,
          })),
        },
      },
    );
    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('selects only intrinsically valid 5K speed peaks and converts pace units once', async () => {
    const findFirst = jest.fn(async () => ({
      activityId: 2191,
      value: 3.6189290882778584,
    }));
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findFirst } } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );
    const calculationDate = new Date('2026-08-24T00:00:00.000Z');

    await service.recalculateUserTP('user-run', calculationDate);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ value: { gt: 0, lte: 12 } }),
        orderBy: { value: 'desc' },
      }),
    );
    const expectedPace = 1000 / 3.6189290882778584 + 20;
    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-run',
      'TP',
      1000 / expectedPace,
      SportType.RUN,
      expectedPace,
      'AUTO',
      calculationDate,
    );
  });

  it('propagates POST aggregation failures', async () => {
    const service = createService();
    const failure = new Error('write failed');
    jest.spyOn(service, 'updateGlobalMetrics').mockRejectedValue(failure);

    await expect(
      service.refreshUserFitnessProfilePost('user-2'),
    ).rejects.toMatchObject({
      name: 'UserFitnessRefreshError',
      stage: 'POST',
      failures: [{ task: 'GLOBAL_VO2_MAX', error: failure }],
    } satisfies Partial<UserFitnessRefreshError>);
  });

  it('writes the corrected effective VO2 max even for a legacy HEARTRATE preference', async () => {
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      {
        activity: {
          findMany: jest.fn(async () => [
            {
              startTime: new Date(),
              vo2max: {
                vo2maxVdotByHr: 50,
                vo2maxVdotByFactor: 48,
                vo2maxVdotByRace: null,
              },
            },
          ]),
        },
      } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {
        profiles: () => ({
          findUnique: jest.fn(async () => ({
            defaultVdotSource: 'HEARTRATE',
            vo2maxCorrectionFactor: 0.9,
          })),
        }),
      } as never,
    );

    await service.updateGlobalMetrics('user-1');

    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      'VO2_MAX',
      45,
      SportType.UNKNOWN,
      undefined,
      'AUTO',
      expect.any(Date),
    );
  });

  it('rejects a constant walking-speed curve mislabeled as RUN', async () => {
    const findMany = jest.fn(async () => [
      { activityId: 101, scaleValue: 400, value: 1.12 },
      { activityId: 101, scaleValue: 800, value: 1.12 },
      { activityId: 101, scaleValue: 1000, value: 1.12 },
      { activityId: 101, scaleValue: 1500, value: 1.12 },
    ]);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserCS(
      'user-walk',
      SportType.RUN,
      new Date('2026-08-12T00:00:00.000Z'),
    );

    expect(upsertFitnessMetric).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          activity: expect.objectContaining({
            AND: expect.arrayContaining([
              expect.objectContaining({
                OR: expect.arrayContaining([
                  { sportDefinitionCode: null },
                  {
                    sportDefinitionCode: {
                      notIn: ['WALKING', 'HIKING'],
                    },
                  },
                ]),
              }),
            ]),
          }),
        }),
      }),
    );
  });

  it('accepts a well-fitted three-point maximal RUN curve', async () => {
    const findMany = jest.fn(async () => [
      { activityId: 201, scaleValue: 800, value: 4 },
      { activityId: 202, scaleValue: 1500, value: 3.75 },
      { activityId: 203, scaleValue: 3000, value: 3.5 },
    ]);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );
    const calculationDate = new Date('2026-08-12T00:00:00.000Z');

    await service.recalculateUserCS('user-run', SportType.RUN, calculationDate);

    expect(upsertFitnessMetric).toHaveBeenCalledTimes(1);
    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'user-run',
      'CS',
      expect.any(Number),
      SportType.RUN,
      expect.any(Number),
      'AUTO',
      calculationDate,
    );
  });

  it('rejects repeated walking-speed activities even when labeled RUN', async () => {
    const findMany = jest.fn(async () => [
      { activityId: 301, scaleValue: 400, value: 1.2 },
      { activityId: 302, scaleValue: 800, value: 1.15 },
      { activityId: 303, scaleValue: 1000, value: 1.13 },
    ]);
    const upsertFitnessMetric = jest.fn(async () => undefined);
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserCS(
      'user-repeat-walk',
      SportType.RUN,
      new Date('2026-08-12T00:00:00.000Z'),
    );

    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('enforces Plan 3 CYCLING CS gates: rejects single-ride, accepts steady and single-winner >=3-ride curves', async () => {
    const calculationDate = new Date('2026-12-17T00:00:00.000Z');

    // 1. Single 100km ride rejected (acts90d = 1 < 3)
    const upsertSingle = jest.fn(async () => undefined);
    const singleService = new AnalyzeFitnessOrchestratorService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 401,
              scaleType: 'DISTANCE',
              scaleValue: 1000,
              value: 45 / 3.6,
            },
            {
              activityId: 401,
              scaleType: 'DISTANCE',
              scaleValue: 2000,
              value: 42 / 3.6,
            },
            {
              activityId: 401,
              scaleType: 'DISTANCE',
              scaleValue: 3000,
              value: 40 / 3.6,
            },
            {
              activityId: 401,
              scaleType: 'DISTANCE',
              scaleValue: 5000,
              value: 38 / 3.6,
            },
            {
              activityId: 401,
              scaleType: 'DISTANCE',
              scaleValue: 100000,
              value: 25 / 3.6,
            },
          ]),
        },
      } as never,
      { upsertFitnessMetric: upsertSingle } as never,
      {} as never,
      {} as never,
    );
    await singleService.recalculateUserCS(
      'user-cycle-single',
      SportType.CYCLING,
      calculationDate,
    );
    expect(upsertSingle).not.toHaveBeenCalled();

    // 2. Steady 30km/h rides across 3 activities produce a valid constrained upper-envelope CS (D' >= 10m)
    const upsertSteady = jest.fn(async () => undefined);
    const steadyService = new AnalyzeFitnessOrchestratorService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 501,
              scaleType: 'DISTANCE',
              scaleValue: 2000,
              value: 30.02 / 3.6,
            },
            {
              activityId: 502,
              scaleType: 'DISTANCE',
              scaleValue: 3000,
              value: 30.0 / 3.6,
            },
            {
              activityId: 503,
              scaleType: 'DISTANCE',
              scaleValue: 5000,
              value: 29.98 / 3.6,
            },
          ]),
        },
      } as never,
      { upsertFitnessMetric: upsertSteady } as never,
      {} as never,
      {} as never,
    );
    await steadyService.recalculateUserCS(
      'user-cycle-steady',
      SportType.CYCLING,
      calculationDate,
    );
    expect(upsertSteady).toHaveBeenCalledTimes(1);
    const [, steadyMetric, steadyCsVal, steadySport, steadyDPrimeVal] =
      upsertSteady.mock.calls[0] as unknown[];
    expect(steadyMetric).toBe('CS');
    expect(steadySport).toBe(SportType.CYCLING);
    expect(steadyCsVal).toBeCloseTo(8.31, 1);
    expect(steadyDPrimeVal).toBeGreaterThanOrEqual(10);

    // 3. Defused CYCLING trap: 3 rides where 1 fast ride sweeps all winning buckets succeeds
    const upsertValid = jest.fn(async () => undefined);
    const validService = new AnalyzeFitnessOrchestratorService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 601,
              scaleType: 'DISTANCE',
              scaleValue: 2000,
              value: 42 / 3.6,
            },
            {
              activityId: 601,
              scaleType: 'DISTANCE',
              scaleValue: 3000,
              value: 40 / 3.6,
            },
            {
              activityId: 601,
              scaleType: 'DISTANCE',
              scaleValue: 5000,
              value: 38 / 3.6,
            },
            {
              activityId: 602,
              scaleType: 'DISTANCE',
              scaleValue: 3000,
              value: 28 / 3.6,
            },
            {
              activityId: 603,
              scaleType: 'DISTANCE',
              scaleValue: 3000,
              value: 27 / 3.6,
            },
            {
              activityId: 604,
              scaleType: 'DISTANCE',
              scaleValue: 100000,
              value: 25 / 3.6,
            },
          ]),
        },
      } as never,
      { upsertFitnessMetric: upsertValid } as never,
      {} as never,
      {} as never,
    );
    await validService.recalculateUserCS(
      'user-cycle-valid',
      SportType.CYCLING,
      calculationDate,
    );
    expect(upsertValid).toHaveBeenCalledTimes(1);
    const [, metric, csVal, sport, dPrimeVal] = upsertValid.mock
      .calls[0] as unknown[];
    expect(metric).toBe('CS');
    expect(sport).toBe(SportType.CYCLING);
    expect(csVal).toBeGreaterThan(9);
    expect(dPrimeVal).toBeGreaterThanOrEqual(10);
    expect(dPrimeVal).toBeLessThanOrEqual(2000);
  });

  it('writes ESTIMATED only when MANUAL TP exists (even on faster breakthrough) and resumes AUTO once all MANUAL rows are deleted (CI-23-1)', async () => {
    const manualRecordedAt = new Date('2026-12-27T14:00:00.000Z');
    const findFirst = jest.fn(async () => ({
      activityId: 1216,
      value: 1000 / 272, // 4:32/km 5K -> +20s = 4:52/km TP (slower than MANUAL 4:40/km)
      activity: {
        startTime: new Date('2026-12-16T07:00:00.000Z'),
        endTime: new Date('2026-12-16T08:00:00.000Z'),
      },
    }));
    const upsertFitnessMetric = jest.fn(async () => undefined);
    let hasManual = true;
    const getEffectiveUserFitnessMetric = jest.fn(async () =>
      hasManual
        ? {
            source: MetricSource.MANUAL,
            value: 1000 / 280, // 4:40/km
            recordedAt: manualRecordedAt,
            createdAt: manualRecordedAt,
          }
        : null,
    );
    const getUserFitnessMetric = jest.fn(async () =>
      hasManual
        ? {
            source: MetricSource.MANUAL,
            value: 1000 / 280,
            recordedAt: manualRecordedAt,
          }
        : null,
    );
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findFirst } } as never,
      {
        upsertFitnessMetric,
        getEffectiveUserFitnessMetric,
        getUserFitnessMetric,
      } as never,
      {} as never,
      {} as never,
    );

    // Slower stale estimate while MANUAL exists -> ESTIMATED only
    await service.recalculateUserTP(
      'u_4d8525db78c4',
      new Date('2026-12-28T23:59:59.000Z'),
    );
    expect(upsertFitnessMetric).toHaveBeenLastCalledWith(
      'u_4d8525db78c4',
      'TP',
      expect.any(Number),
      SportType.RUN,
      expect.closeTo(292, 1),
      MetricSource.ESTIMATED,
      new Date('2026-12-28T23:59:59.000Z'),
    );

    // Faster breakthrough 5K on 12-29 (4:30/km) while MANUAL still exists -> STILL ESTIMATED only!
    findFirst.mockResolvedValueOnce({
      activityId: 1229,
      value: 1000 / 250, // 4:10/km 5K -> +20s = 4:30/km TP
      activity: {
        startTime: new Date('2026-12-29T08:00:00.000Z'),
        endTime: new Date('2026-12-29T09:00:00.000Z'),
      },
    });
    await service.recalculateUserTP(
      'u_4d8525db78c4',
      new Date('2026-12-29T23:59:59.000Z'),
    );
    expect(upsertFitnessMetric).toHaveBeenLastCalledWith(
      'u_4d8525db78c4',
      'TP',
      expect.any(Number),
      SportType.RUN,
      expect.closeTo(270, 1),
      MetricSource.ESTIMATED,
      new Date('2026-12-29T23:59:59.000Z'),
    );

    // After user deletes all MANUAL records -> resumes AUTO (writes both ESTIMATED & AUTO)
    hasManual = false;
    findFirst.mockResolvedValueOnce({
      activityId: 1229,
      value: 1000 / 250,
      activity: {
        startTime: new Date('2026-12-29T08:00:00.000Z'),
        endTime: new Date('2026-12-29T09:00:00.000Z'),
      },
    });
    await service.recalculateUserTP(
      'u_4d8525db78c4',
      new Date('2026-12-30T23:59:59.000Z'),
    );
    expect(upsertFitnessMetric).toHaveBeenLastCalledWith(
      'u_4d8525db78c4',
      'TP',
      expect.any(Number),
      SportType.RUN,
      expect.closeTo(270, 1),
      MetricSource.AUTO,
      new Date('2026-12-30T23:59:59.000Z'),
    );
  });

  it('downgrades power-model FTP to ESTIMATED when MANUAL FTP exists (even on higher breakthrough) while allowing AUTO on metrics without MANUAL (CI-23-2)', async () => {
    const manualRecordedAt = new Date('2026-12-27T10:15:30.000Z');
    const durations = [30, 60, 180, 600, 1200, 3600];
    // High breakthrough power curve yielding FTP = 381W (> MANUAL 282W)
    const powers = [800, 650, 500, 430, 330, 280];
    const findMany = jest.fn(async () =>
      durations.map((scaleValue, index) => ({
        activityId: 2000 + index,
        scaleValue,
        value: powers[index],
        activity: {
          startTime: new Date('2026-12-28T08:00:00.000Z'),
          endTime: new Date('2026-12-28T09:30:00.000Z'),
          activitySources: [
            { metadata: { datasetQuality: { powerCoverage: 1 } } },
          ],
        },
      })),
    );
    const upsertAutoFitnessMetrics = jest.fn(async () => []);
    const getEffectiveUserFitnessMetric = jest.fn(
      async (_userId: string, type: string) =>
        type === 'FTP'
          ? {
              source: MetricSource.MANUAL,
              value: 282,
              recordedAt: manualRecordedAt,
              createdAt: manualRecordedAt,
            }
          : null,
    );
    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findMany } } as never,
      { upsertAutoFitnessMetrics, getEffectiveUserFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserCPAndFTP(
      'u_4cce03ab81aa',
      SportType.CYCLING,
      new Date('2026-12-28T10:15:30.200Z'),
    );

    expect(upsertAutoFitnessMetrics).toHaveBeenCalledTimes(1);
    const publishedCandidates = (
      upsertAutoFitnessMetrics.mock.calls[0] as unknown[]
    )[2] as Array<{ type: string; value: number; source?: MetricSource }>;
    const ftpCandidate = publishedCandidates.find((c) => c.type === 'FTP');
    const cpCandidate = publishedCandidates.find((c) => c.type === 'CP');
    expect(ftpCandidate?.value).toBeGreaterThan(282);
    expect(ftpCandidate?.source).toBe(MetricSource.ESTIMATED);
    expect(cpCandidate?.source).toBeUndefined(); // no MANUAL CP -> defaults to AUTO
  });

  it('writes ESTIMATED only for MAX_HR and LTHR breakthroughs when MANUAL exists', async () => {
    // 1. MAX_HR: observed 196 > MANUAL 185 -> ESTIMATED only (never AUTO)
    const upsertMaxHr = jest.fn(async () => undefined);
    const maxHrService = new AnalyzeFitnessOrchestratorService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () => [
            {
              activityId: 90,
              scaleValue: 5,
              value: 196,
              activity: {
                hashId: 'activity-90',
                startTime: new Date('2026-12-29T08:00:00.000Z'),
                endTime: new Date('2026-12-29T09:00:00.000Z'),
                avgHeartRate: 168,
              },
            },
          ]),
        },
      } as never,
      {
        checkAutoUpdatePermission: jest.fn(async () => true),
        getEffectiveUserFitnessMetric: jest.fn(async () => ({
          source: MetricSource.MANUAL,
          value: 185,
          recordedAt: new Date('2026-12-27T10:00:00.000Z'),
        })),
        upsertFitnessMetric: upsertMaxHr,
      } as never,
      {} as never,
      {} as never,
    );
    await maxHrService.observeMaxHrFromActivitiesAndUpdate(
      'user-manual-hr',
      new Date('2026-12-29T23:59:59.000Z'),
    );
    expect(upsertMaxHr).toHaveBeenCalledWith(
      'user-manual-hr',
      'MAX_HR',
      196,
      SportType.UNKNOWN,
      undefined,
      MetricSource.ESTIMATED,
      new Date('2026-12-29T23:59:59.000Z'),
      expect.any(Object),
    );

    // 2. LTHR: corroborated 178 > MANUAL 170 -> ESTIMATED only (never AUTO)
    const upsertLthr = jest.fn(async () => undefined);
    const lthrService = new AnalyzeFitnessOrchestratorService(
      {
        activityLthrObservation: {
          findMany: jest.fn(async () => [
            {
              id: 'obs-a',
              activityId: 201,
              candidateBpm: 177,
              observedAt: new Date('2026-12-28T06:00:00.000Z'),
              protocol: 'OBSERVED',
              algorithmVersion: 1,
            },
            {
              id: 'obs-b',
              activityId: 202,
              candidateBpm: 178,
              observedAt: new Date('2026-12-29T06:00:00.000Z'),
              protocol: 'OBSERVED',
              algorithmVersion: 1,
            },
          ]),
        },
      } as never,
      {
        upsertFitnessMetric: upsertLthr,
        getEffectiveUserFitnessMetric: jest.fn(
          async (_userId: string, type: string) => {
            if (type === 'MAX_HR') return { value: 195 };
            if (type === 'RESTING_HR') return { value: 52 };
            return {
              source: MetricSource.MANUAL,
              value: 170,
              recordedAt: new Date('2026-12-27T10:00:00.000Z'),
            };
          },
        ),
        getUserFitnessMetric: jest.fn(
          async (
            _userId: string,
            _type: string,
            _at: unknown,
            _sport: unknown,
            source: MetricSource,
          ) =>
            source === MetricSource.MANUAL
              ? {
                  source: MetricSource.MANUAL,
                  value: 170,
                  recordedAt: new Date('2026-12-27T10:00:00.000Z'),
                }
              : null,
        ),
      } as never,
      {} as never,
      {} as never,
    );
    await lthrService.recalculateUserLTHR(
      'user-manual-lthr',
      new Date('2026-12-29T23:59:59.000Z'),
      [SportType.RUN],
    );
    expect(upsertLthr).toHaveBeenCalledWith(
      'user-manual-lthr',
      'LTHR',
      178,
      SportType.RUN,
      undefined,
      MetricSource.ESTIMATED,
      new Date('2026-12-29T23:59:59.000Z'),
      expect.any(Object),
    );
  });

  it('skips low-HR easy jog 5K peaks in recalculateUserTP so easy runs do not pollute AUTO TP (I-26 B)', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      activityId: 901,
      value: 1000 / 461, // 7:41/km easy jog -> would produce 8:01/km TP
      activity: {
        startTime: new Date('2026-12-20T08:00:00.000Z'),
        endTime: new Date('2026-12-20T08:40:00.000Z'),
        avgHeartRate: 138, // < 0.82 * 185 (151.7) and < 0.88 * 168 (147.8)
        sessionRpe: 4,
      },
    });
    const findMany = jest.fn().mockResolvedValue([
      {
        activityId: 901,
        value: 1000 / 461,
        activity: {
          startTime: new Date('2026-12-20T08:00:00.000Z'),
          endTime: new Date('2026-12-20T08:40:00.000Z'),
          avgHeartRate: 138,
          sessionRpe: 4,
        },
      },
    ]);
    const upsertFitnessMetric = jest.fn();
    const getEffectiveUserFitnessMetric = jest.fn(
      async (_u: string, type: string) =>
        type === 'MAX_HR'
          ? { value: 185, source: MetricSource.MANUAL }
          : type === 'LTHR'
            ? { value: 168, source: MetricSource.MANUAL }
            : null,
    );

    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findFirst, findMany } } as never,
      { upsertFitnessMetric, getEffectiveUserFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserTP(
      'u-easy-jog',
      new Date('2026-12-30T00:00:00.000Z'),
    );

    expect(upsertFitnessMetric).not.toHaveBeenCalled();
  });

  it('allows hard-effort 5K runs (high HR or high RPE or no HR) to update TP in recalculateUserTP (I-26 B)', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      activityId: 902,
      value: 1000 / 345, // 5:45/km hard 5K -> 6:05/km TP
      activity: {
        startTime: new Date('2026-12-22T08:00:00.000Z'),
        endTime: new Date('2026-12-22T08:30:00.000Z'),
        avgHeartRate: 162, // >= 0.82 * 185 (151.7)
        sessionRpe: 8,
      },
    });
    const upsertFitnessMetric = jest.fn();
    const getEffectiveUserFitnessMetric = jest.fn(
      async (_u: string, type: string) =>
        type === 'MAX_HR'
          ? { value: 185, source: MetricSource.MANUAL }
          : type === 'LTHR'
            ? { value: 168, source: MetricSource.MANUAL }
            : null,
    );

    const service = new AnalyzeFitnessOrchestratorService(
      { activityPeakMetric: { findFirst } } as never,
      { upsertFitnessMetric, getEffectiveUserFitnessMetric } as never,
      {} as never,
      {} as never,
    );

    await service.recalculateUserTP(
      'u-hard-5k',
      new Date('2026-12-30T00:00:00.000Z'),
    );

    expect(upsertFitnessMetric).toHaveBeenCalledWith(
      'u-hard-5k',
      'TP',
      expect.closeTo(1000 / 365, 5),
      SportType.RUN,
      expect.closeTo(365, 5),
      MetricSource.AUTO,
      new Date('2026-12-30T00:00:00.000Z'),
    );
  });
});
