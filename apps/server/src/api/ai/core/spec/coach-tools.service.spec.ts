import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class ActivityService {},
}));

jest.mock('@/api/pace/pace.service', () => ({
  PaceService: class PaceService {},
}));

import { CoachToolsService } from '../coach-tools.service';

describe('CoachToolsService activity summaries', () => {
  it('uses the athlete Sunday-first week for this-week evidence and its comparison', async () => {
    const findMany = jest.fn(async (_args: unknown) => []);
    const service = new CoachToolsService(
      {} as never, {} as never, {} as never, { findMany } as never,
      {} as never, {} as never, {} as never,
    );
    const ctx = {
      session: { user: { id: 'athlete-week-start' } },
      planQuery: { reviewPlan: async () => ({completed:2, assessableDue:4, completionRate:0.5}) },
      calendarWeekStart: 'sunday',
      currentTurnStartedAt: new Date('2026-12-01T13:12:00Z'),
      currentTurnCalendar: { date: '2026-12-01', timezone: 'Europe/Berlin' },
      pmc: { listRange: jest.fn(async () => []) },
    } as never;
    await expect(service.trainingWeekSummary(ctx, { asOf: '2026-12-01' }))
      .resolves.toMatchObject({
        plan: {completed:2, assessableDue:4, completionRate:0.5},
        week: { from: '2026-11-29', to: '2026-12-05' },
        comparison: { previousWeek: { from: '2026-11-22', to: '2026-11-28' } },
      });
    expect(findMany).toHaveBeenNthCalledWith(2,expect.objectContaining({
      where: expect.objectContaining({ AND: expect.arrayContaining([expect.objectContaining({
        startTime:{gte:new Date('2026-11-21T23:00:00Z'),lt:new Date('2026-11-24T13:12:00Z')},
      })]) }),
    }));
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty('take');
  });
  it('includes an athlete’s Monday morning in the requested ISO week', async () => {
    const monday = new Date('2026-10-11T23:00:00Z');
    const findMany = jest.fn(async (args: {
      where: { AND: [{ startTime: { gte: Date; lt: Date } }] };
    }) => {
      const { gte, lt } = args.where.AND[0].startTime;
      return monday >= gte && monday < lt
        ? [{ hashId: 'monday', sportType: 'RUN', startTime: monday, timerTime: 2340 }]
        : [];
    });
    const service = new CoachToolsService(
      {} as never, {} as never, {} as never, { findMany } as never,
      {} as never, {} as never, {} as never,
    );
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      planQuery: { reviewPlan: async () => ({hasPlan:false}) },
      currentTurnCalendar: { timezone: 'Asia/Shanghai' },
      pmc: { listRange: jest.fn(async () => []) },
    } as never;

    await expect(service.trainingWeekSummary(ctx, { asOf: '2026-10-18' }))
      .resolves.toMatchObject({
        week: { from: '2026-10-12', to: '2026-10-18' },
        summary: { activityCount: 1 },
        comparison: { previousWeek: { activityCount: 0 } },
      });
  });

  it('aggregates authoritative activity actualLoad with coverage instead of UTC PMC dailyValue', async () => {
    const currentWeekActs = [
      {
        hashId: 'a1',
        sportType: 'RUN',
        startTime: new Date('2026-10-13T01:00:00Z'),
        timerTime: 1800,
        fitnessMetricsSnapshot: { actualLoad: 34.17, actualLoadSource: 'TRIMP' },
      },
      {
        hashId: 'a2',
        sportType: 'RUN',
        startTime: new Date('2026-10-15T01:00:00Z'),
        timerTime: 1800,
        fitnessMetricsSnapshot: { actualLoad: 34.17, actualLoadSource: 'TRIMP' },
      },
      {
        hashId: 'a3',
        sportType: 'RUN',
        startTime: new Date('2026-10-17T01:00:00Z'),
        timerTime: 1800,
        fitnessMetricsSnapshot: { actualLoad: null, actualLoadSource: null },
      },
    ];
    let call = 0;
    const findMany = jest.fn(async () => (call++ === 0 ? currentWeekActs : []));
    const service = new CoachToolsService(
      {} as never, {} as never, {} as never, { findMany } as never,
      {} as never, {} as never, {} as never,
    );
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      planQuery: { reviewPlan: async () => ({hasPlan:false}) },
      currentTurnCalendar: { timezone: 'Asia/Shanghai' },
      pmc: {
        listRange: jest.fn(async () => [{ dailyValue: 41.7, ATL: 20, CTL: 25, TSB: 5 }]),
      },
    } as never;

    await expect(service.trainingWeekSummary(ctx, { asOf: '2026-10-18' }))
      .resolves.toMatchObject({
        summary: {
          activityCount: 3,
          totalLoad: 68.34,
          pmcTotalLoad: 41.7,
          loadSamples: 2,
          missingLoadCount: 1,
          loadComplete: false,
        },
        comparison: {
          loadDelta: null,
        },
      });
  });

  it('reports the activity-local day and existing plan match when the athlete timezone differs', async () => {
    const linkedWorkout = { id: 'workout-1', planId: 'plan-1', name: 'Easy run' };
    const searchActivitiesForAi = jest.fn(async () => [{
      id: 1,
      hashId: 'run-1',
      sportType: 'RUN',
      startTime: new Date('2026-11-02T07:30:00Z'),
      timezone: 'America/Los_Angeles',
      avgHeartRate: 0,
      planWorkoutLinks: [{ planWorkout: linkedWorkout }],
    }]);
    const service = new CoachToolsService(
      { getMapThumbnailUrlsForAi: jest.fn(async () => new Map()) } as never,
      { searchActivitiesForAi } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
    );
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      currentTurnCalendar: { timezone: 'Asia/Shanghai' },
      userService: { getComposedUserProfile: jest.fn(async () => ({})) },
      i18n: { t: (key: string) => key },
    } as never;

    await expect(
      service.activitiesDayView(ctx, { date: '2026-11-01', sportType: 'RUN' }),
    ).resolves.toMatchObject({
      kind: 'activity_day_view',
      date: '2026-11-01',
      items: [{ activityDate: '2026-11-01', linkedWorkout, avgHr: undefined }],
    });
    expect(searchActivitiesForAi).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'athlete-1',
        sportType: 'RUN',
        calendar: {
          from: '2026-11-01',
          to: '2026-11-01',
          timezone: 'Asia/Shanghai',
        },
      }),
    );
    await expect(
      service.activitiesDayView(ctx, { date: '2026-02-30' }),
    ).rejects.toThrow();
  });

  it('uses the same local cutoff and effective load for the legacy readiness adapter', async () => {
    const getRecentActivitiesForAi = jest.fn(async () => [
      {
        hashId: 'run',
        sportType: 'RUN',
        aiLoad: 51.6,
        coggan: { bikeStress: 0 },
      },
      {
        hashId: 'rest',
        sportType: 'RUN',
        aiLoad: null,
        trimp: { trimp100: 52 },
      },
    ]);
    const service = new CoachToolsService(
      {} as never,
      { getRecentActivitiesForAi } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const result = await service.trainingReadiness(
      {
        session: { user: { id: 'athlete' } },
        calendarWeekStart: 'monday',
        currentTurnCalendar: { timezone: 'Asia/Shanghai', date: '2026-04-01' },
        pmc: { listRange: async () => [] },
      } as never,
      { asOf: '2026-03-08' },
    );
    expect(getRecentActivitiesForAi).toHaveBeenCalledWith(
      expect.objectContaining({
        to: new Date('2026-03-08T15:59:59.999Z'),
      }),
    );
    expect(result.recentActivities.map((row) => row.load)).toEqual([
      51.6,
      undefined,
    ]);
  });

  it('exposes the authoritative feed load alongside legacy metrics', async () => {
    const getRecentActivitiesForAi = jest.fn(async () => [
      {
        id: 2415,
        hashId: 'activity-2415',
        sportType: 'RUN',
        startTime: new Date('2026-09-26T09:16:00.000Z'),
        timerTime: 3324,
        distance: 10_010,
        avgHeartRate: 162,
        avgPower: 285,
        aiLoad: 51.6,
        aiLoadSource: 'PACE',
        coggan: { bikeStress: 0 },
        trimp: { trimp100: 52 },
        vo2max: null,
      },
    ]);
    const service = new CoachToolsService(
      {
        getMapThumbnailUrlsForAi: jest.fn(async () => new Map()),
      } as never,
      { getRecentActivitiesForAi } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.recentActivities(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        userService: {
          getComposedUserProfile: jest.fn(async () => ({})),
        },
      } as never,
      { limit: 10 },
    );

    expect(result.items[0]).toMatchObject({
      hashId: 'activity-2415',
      load: 52,
      loadSource: 'PACE',
      tss: 0,
      trimp: 52,
    });
  });
});

describe('CoachToolsService zone range priorities', () => {
  function createService() {
    return new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  }

  function createCtx(overrides?: {
    paceZones?: unknown[];
    heartRateZones?: unknown[];
    powerZones?: unknown[];
    profile?: Record<string, unknown>;
    activities?: unknown[];
  }) {
    const zones = {
      pace: overrides?.paceZones ?? [],
      heartRate: overrides?.heartRateZones ?? [],
      power: overrides?.powerZones ?? [],
    };

    return {
      session: { user: { id: 'user-1' } },
      i18n: { t: jest.fn((key: string) => key) },
      prisma: {
        activity: {
          findMany: jest.fn(async () => overrides?.activities ?? []),
        },
      },
      activities: {
        findMany: jest.fn(async () => overrides?.activities ?? []),
      },
      userService: {
        getFitnessMetricPairs: jest.fn(async () => ({
          manual: {},
          estimated: {},
          automatic: {},
          effective: {},
          effectiveDetails: {},
        })),
        listAutoUpdateConfigs: jest.fn(async () => []),
        isAutoUpdateMetricSupported: jest.fn(() => true),
        getComposedUserProfile: jest.fn(async () => ({
          ftp: 250,
          cp: null,
          maxHeartRate: 190,
          lthr: 172,
          tp: 4,
          cs: null,
          vo2max: null,
          restingHeartRate: 48,
          ...overrides?.profile,
        })),
        getZoneSourceStatus: jest.fn(async () => ({
          heartRate: {
            configured: zones.heartRate.length > 0,
            source: zones.heartRate.length > 0 ? 'derived' : 'none',
            zoneCount: zones.heartRate.length,
          },
          pace: {
            configured: zones.pace.length > 0,
            source: zones.pace.length > 0 ? 'derived' : 'none',
            zoneCount: zones.pace.length,
          },
          power: {
            configured: zones.power.length > 0,
            source: zones.power.length > 0 ? 'derived' : 'none',
            zoneCount: zones.power.length,
          },
        })),
        getPaceZoneSettingResolved: jest.fn(async () => ({
          benchmark: 'TP',
          zones: zones.pace,
        })),
        getHeartRateZoneSetting: jest.fn(async () => ({
          benchmark: 'LTHR',
          zones: zones.heartRate,
        })),
        getPowerZoneSettingResolved: jest.fn(async () => ({
          benchmark: 'FTP',
          zones: zones.power,
        })),
      },
    } as never;
  }

  it('includes body measurements in the current athlete profile', async () => {
    const result = await createService().profileCurrent(
      createCtx({
        profile: {
          age: 36,
          gender: 'MALE',
          height: 178.4,
          weight: 70.2,
        },
      }),
      { sportType: 'RUN' },
    );

    expect(result.demographics).toEqual({ age: 36, gender: 'MALE' });
    expect(result.body).toEqual({ heightCm: 178.4, weightKg: 70.2 });
  });

  it('formats the running threshold pace from the effective speed and suppresses an out-of-range speed', async () => {
    const getFitnessMetricPairs = jest.fn(async () => ({
      effective: { TP: 4.4, CS: 440 },
      effectiveDetails: { TP: { source: 'AUTO' }, CS: { source: 'AUTO' } },
    }));
    const result = await createService().metricCurrent(
      {
        session: { user: { id: 'user-1' } },
        userService: {
          getComposedUserProfile: async () => ({}),
          getFitnessMetricPairs,
          listAutoUpdateConfigs: async () => [],
          isAutoUpdateMetricSupported: () => true,
        },
      } as never,
      { sportType: 'RUN', metrics: ['tp', 'cs'] },
    );

    expect(getFitnessMetricPairs).toHaveBeenCalledWith({
      userId: 'user-1', sportType: 'RUN', paceRepresentation: 'speed',
    });
    expect(result.sportType).toBe('RUN');
    expect(result.items).toEqual([
      expect.objectContaining({
        metric: 'tp',
        unit: 'm/s',
        effectiveCurrent: 4.4,
        effectiveSource: 'AUTO',
        displayPace: '3:47/km',
      }),
      expect.objectContaining({
        metric: 'cs',
        effectiveCurrent: null,
        effectiveSource: null,
        dataIssue: 'SPEED_OUT_OF_RANGE',
      }),
    ]);
  });

  it('reports the AUTO FTP as effective when it is newer than the manual FTP', async () => {
    const result = await createService().metricCurrent(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        userService: {
          getComposedUserProfile: jest.fn(async () => ({ ftp: 71 })),
          getFitnessMetricPairs: jest.fn(async () => ({
            manual: { FTP: 120 },
            estimated: { FTP: 71 },
            automatic: { FTP: 71 },
            effective: { FTP: 71 },
            effectiveDetails: {
              FTP: {
                value: 71,
                source: 'AUTO',
                recordedAt: new Date('2026-08-02T00:00:00.000Z'),
              },
            },
          })),
          listAutoUpdateConfigs: jest.fn(async () => [
            { metric: 'FTP', enabled: true },
          ]),
          isAutoUpdateMetricSupported: jest.fn(() => true),
        },
      } as never,
      { sportType: 'CYCLING', metrics: ['ftp', 'eftp'] },
    );

    expect(result.selectionPolicy).toMatchObject({
      precedence: 'NEWEST_RECORDED_AT',
      tieBreaker: 'MANUAL',
    });
    expect(result.items).toEqual([
      expect.objectContaining({
        metric: 'ftp',
        manual: 120,
        estimated: 71,
        automatic: 71,
        effectiveCurrent: 71,
        effectiveSource: 'AUTO',
        effectiveRecordedAt: '2026-08-02',
        autoUpdateEnabled: true,
        estimatedOnly: false,
      }),
      expect.objectContaining({
        metric: 'eftp',
        estimated: 71,
        effectiveCurrent: 71,
        effectiveSource: 'ESTIMATED',
        estimatedOnly: true,
      }),
    ]);
  });

  it('uses the authoritative effective record in metric comparisons', async () => {
    const metric = (
      source: 'MANUAL' | 'ESTIMATED' | 'AUTO',
      value: number,
      date: string,
    ) => ({
      source,
      value,
      recordedAt: new Date(`${date}T00:00:00.000Z`),
    });
    const manual = metric('MANUAL', 120, '2026-08-01');
    const estimated = metric('ESTIMATED', 71, '2026-08-02');
    const automatic = metric('AUTO', 71, '2026-08-02');
    const getUserFitnessMetric = jest.fn(
      async (
        _userId: string,
        _type: string,
        _at: Date | undefined,
        _sport: string,
        source: 'MANUAL' | 'ESTIMATED' | 'AUTO',
      ) => ({ MANUAL: manual, ESTIMATED: estimated, AUTO: automatic })[source],
    );

    const result = await createService().metricCompare(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        userService: {
          isAutoUpdateMetricSupported: jest.fn(() => true),
          checkAutoUpdatePermission: jest.fn(async () => true),
          getUserFitnessMetric,
          getEffectiveUserFitnessMetric: jest.fn(async () => automatic),
        },
      } as never,
      { metric: 'ftp', sportType: 'CYCLING' },
    );

    expect(result).toMatchObject({
      manualCurrent: { value: 120, recordedAt: '2026-08-01' },
      estimatedCurrent: { value: 71, recordedAt: '2026-08-02' },
      automaticCurrent: { value: 71, recordedAt: '2026-08-02' },
      effectiveCurrent: 71,
      effectiveSource: 'AUTO',
      effectiveRecordedAt: '2026-08-02',
      autoUpdate: { supported: true, enabled: true },
    });
  });

  it('honors manual VO2_MAX in metric.current, metric.compare, and supports manual metric.history', async () => {
    const manualVo2 = {
      source: 'MANUAL',
      value: 36,
      recordedAt: new Date('2026-12-18T00:00:00.000Z'),
    };
    const estimatedVo2 = {
      source: 'ESTIMATED',
      value: 21.85,
      recordedAt: new Date('2026-12-10T00:00:00.000Z'),
    };
    const autoVo2 = {
      source: 'AUTO',
      value: 21.85,
      recordedAt: new Date('2026-12-10T00:00:00.000Z'),
    };

    const currentRes = await createService().metricCurrent(
      {
        session: { user: { id: 'user-1' } },
        userService: {
          getComposedUserProfile: async () => ({ vo2max: 36 }),
          getFitnessMetricPairs: async () => ({
            manual: { VO2_MAX: 36 },
            estimated: { VO2_MAX: 21.85 },
            automatic: { VO2_MAX: 21.85 },
            effective: { VO2_MAX: 36 },
            effectiveDetails: { VO2_MAX: manualVo2 },
          }),
          listAutoUpdateConfigs: async () => [],
          isAutoUpdateMetricSupported: () => true,
        },
      } as never,
      { sportType: 'RUN', metrics: ['vo2Max'] },
    );
    expect(currentRes.items[0]).toMatchObject({
      metric: 'vo2Max',
      manual: 36,
      estimated: 21.9,
      effectiveCurrent: 36,
      effectiveSource: 'MANUAL',
      estimatedOnly: false,
    });

    const compareRes = await createService().metricCompare(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        userService: {
          isAutoUpdateMetricSupported: () => true,
          checkAutoUpdatePermission: async () => true,
          getUserFitnessMetric: async (
            _uid: string,
            _t: string,
            _at: Date | undefined,
            _s: string,
            source: 'MANUAL' | 'ESTIMATED' | 'AUTO',
          ) =>
            ({ MANUAL: manualVo2, ESTIMATED: estimatedVo2, AUTO: autoVo2 })[
              source
            ],
          getEffectiveUserFitnessMetric: async () => manualVo2,
        },
      } as never,
      { metric: 'vo2Max' },
    );
    expect(compareRes).toMatchObject({
      metric: 'vo2Max',
      estimatedOnly: false,
      effectiveCurrent: 36,
      effectiveSource: 'MANUAL',
      manualCurrent: { value: 36, recordedAt: '2026-12-18' },
      estimatedCurrent: { value: 21.9, recordedAt: '2026-12-10' },
    });

    const findMany = jest.fn(async () => [
      { id: 'm1', recordedAt: new Date('2026-12-18T00:00:00Z'), value: 36 },
    ]);
    const histCtx = {
      session: { user: { id: 'user-1' } },
      i18n: { t: (key: string) => key },
      users: { fitnessMetrics: () => ({ findMany }) },
      userService: {},
    } as never;
    const defaultHist = await createService().metricHistory(histCtx, {
      metric: 'vo2Max',
    });
    expect(defaultHist.source).toBe('auto');
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ source: 'ESTIMATED' }),
      }),
    );

    const manualHist = await createService().metricHistory(histCtx, {
      metric: 'vo2Max',
      source: 'manual',
    });
    expect(manualHist.source).toBe('manual');
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ source: 'MANUAL' }),
      }),
    );
  });

  it('adds displayPace to SWIM CS in metric.current, metric.compare, and metric.history', async () => {
    const swimCurrent = await createService().metricCurrent(
      {
        session: { user: { id: 'user-1' } },
        userService: {
          getComposedUserProfile: async () => ({}),
          getFitnessMetricPairs: async () => ({
            effective: { CS: 1.0 },
            effectiveDetails: { CS: { source: 'MANUAL' } },
          }),
          listAutoUpdateConfigs: async () => [],
          isAutoUpdateMetricSupported: () => true,
        },
      } as never,
      { sportType: 'SWIM', metrics: ['cs'] },
    );
    expect(swimCurrent.items[0]).toMatchObject({
      metric: 'cs',
      effectiveCurrent: 1,
      displayPace: '1:40/100m',
    });

    const swimCompare = await createService().metricCompare(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        userService: {
          isAutoUpdateMetricSupported: () => true,
          checkAutoUpdatePermission: async () => true,
          getUserFitnessMetric: async (
            _uid: string,
            _t: string,
            _at: Date | undefined,
            _s: string,
            source: string,
          ) =>
            source === 'MANUAL'
              ? {
                  source: 'MANUAL',
                  value: 1.0,
                  recordedAt: new Date('2026-12-18T00:00:00Z'),
                }
              : null,
          getEffectiveUserFitnessMetric: async () => ({
            source: 'MANUAL',
            value: 1.0,
            recordedAt: new Date('2026-12-18T00:00:00Z'),
          }),
        },
      } as never,
      { metric: 'cs', sportType: 'SWIM' },
    );
    expect(swimCompare).toMatchObject({
      effectiveCurrent: 1,
      displayPace: '1:40/100m',
      manualCurrent: { value: 1, displayPace: '1:40/100m' },
    });

    const runHist = await createService().metricHistory(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        users: {
          fitnessMetrics: () => ({
            findMany: async () => [
              {
                id: 'tp1',
                recordedAt: new Date('2026-12-18T00:00:00Z'),
                value: 4.0,
              },
            ],
          }),
        },
        userService: {},
      } as never,
      { metric: 'tp', sportType: 'RUN' },
    );
    expect(runHist.points[0]).toMatchObject({
      value: 4,
      displayPace: '4:10/km',
    });
  });

  it('passes user unitSystem into bests.summary so imperial RUN and SWIM displayPace use /mi and /100yd', async () => {
    const getDistancePerformanceByRanges = jest.fn(
      async (_uid: string, sportType: string) => [
        {
          values:
            sportType === 'SWIM'
              ? { '400': { paceSec: 100, timeSec: 400, paceBaseM: 100 } }
              : { '5000': { paceSec: 250, timeSec: 1250, paceBaseM: 1000 } },
          topValues:
            sportType === 'SWIM'
              ? { '400': [{ paceSec: 100, timeSec: 400, paceBaseM: 100 }] }
              : { '5000': [{ paceSec: 250, timeSec: 1250, paceBaseM: 1000 }] },
        },
      ],
    );
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getDistancePerformanceByRanges } as never,
      {} as never,
      {} as never,
    );
    const ctx = {
      session: { user: { id: 'user-1' } },
      i18n: { t: (key: string) => key },
      userService: {
        getUnitSystem: jest.fn(async () => 'IMPERIAL'),
      },
    } as never;

    const runBests = await service.bestsSummary(ctx, { sportType: 'RUN' });
    expect(runBests.unitSystem).toBe('IMPERIAL');
    expect(runBests.items[0]).toMatchObject({
      paceBaseM: 1000,
      displayPace: '6:42/mi',
      topResults: [expect.objectContaining({ displayPace: '6:42/mi' })],
    });

    const swimBests = await service.bestsSummary(ctx, { sportType: 'SWIM' });
    expect(swimBests.unitSystem).toBe('IMPERIAL');
    expect(swimBests.items[0]).toMatchObject({
      paceBaseM: 100,
      displayPace: '1:31/100yd',
      topResults: [expect.objectContaining({ displayPace: '1:31/100yd' })],
    });
  });

  it('recommends power zones first for cycling when power zones exist', async () => {
    const result = await createService().zoneRangesProfile(
      createCtx({
        heartRateZones: [{ order: 2, min: 130, max: 145 }],
        powerZones: [{ order: 2, min: 56, max: 75 }],
      }),
      { sportType: 'CYCLING' },
    );

    expect(result.priority).toEqual(['power', 'heartRate', 'pace']);
    expect(result.availablePriority).toEqual(['power', 'heartRate']);
    expect(result.recommendedMetric).toBe('power');
  });

  it('recommends pace zones first for run workouts when pace zones exist', async () => {
    const result = await createService().zoneRangesProfile(
      createCtx({
        paceZones: [{ order: 2, min: 0.0029, max: 0.0033 }],
        powerZones: [{ order: 2, min: 56, max: 75 }],
      }),
      { sportType: 'RUN' },
    );

    expect(result.priority).toEqual(['pace', 'heartRate', 'power']);
    expect(result.availablePriority).toEqual(['pace', 'power']);
    expect(result.recommendedMetric).toBe('pace');
  });

  it('chooses cycling power zones when power zones and recent power data are usable', async () => {
    const result = await createService().workoutIntensityStrategy(
      createCtx({
        powerZones: [
          { order: 1, min: 0, max: 55 },
          { order: 2, min: 56, max: 75 },
          { order: 4, min: 91, max: 105 },
        ],
        heartRateZones: [{ order: 2, min: 130, max: 145 }],
        activities: [
          {
            startTime: new Date('2026-06-20'),
            avgPower: 180,
            distance: 30000,
            timerTime: 3600,
          },
          {
            startTime: new Date('2026-06-18'),
            avgPower: 190,
            distance: 28000,
            timerTime: 3300,
          },
          {
            startTime: new Date('2026-06-15'),
            avgPower: 175,
            distance: 25000,
            timerTime: 3000,
          },
          {
            startTime: new Date('2026-06-10'),
            avgPower: 160,
            distance: 22000,
            timerTime: 2800,
          },
        ],
      }),
      { sportType: 'CYCLING', workoutGoal: 'threshold', asOf: '2026-06-29' },
    );

    expect(result.recommendation.primaryMetric).toBe('power');
    expect(result.recommendation.expression).toBe('zone');
    expect(result.selectedZoneRanges).toMatchObject({
      metric: 'power',
      unit: 'watt',
      zones: [
        { order: 1, min: 0, max: 55 },
        { order: 2, min: 56, max: 75 },
        { order: 4, min: 91, max: 105 },
      ],
    });
    expect(
      result.candidates.find((item) => item.metric === 'power'),
    ).toMatchObject({
      hasZones: true,
      recentCoverage: { status: 'strong' },
      recommendationHint: 'prefer_zone',
    });
  });

  it('does not blindly choose cycling power when recent rides have heart rate but no power', async () => {
    const result = await createService().workoutIntensityStrategy(
      createCtx({
        powerZones: [
          { order: 1, min: 0, max: 55 },
          { order: 2, min: 56, max: 75 },
        ],
        heartRateZones: [
          { order: 1, min: 110, max: 129 },
          { order: 2, min: 130, max: 145 },
        ],
        activities: [
          {
            startTime: new Date('2026-06-20'),
            avgHeartRate: 138,
            distance: 30000,
            timerTime: 3600,
          },
          {
            startTime: new Date('2026-06-18'),
            avgHeartRate: 142,
            distance: 28000,
            timerTime: 3300,
          },
          {
            startTime: new Date('2026-06-15'),
            avgHeartRate: 135,
            distance: 25000,
            timerTime: 3000,
          },
          {
            startTime: new Date('2026-06-10'),
            avgHeartRate: 132,
            distance: 22000,
            timerTime: 2800,
          },
        ],
      }),
      { sportType: 'CYCLING', workoutGoal: 'endurance', asOf: '2026-06-29' },
    );

    expect(result.recommendation.primaryMetric).toBe('heartRate');
    expect(result.recommendation.expression).toBe('zone');
    expect(
      result.candidates.find((item) => item.metric === 'power'),
    ).toMatchObject({
      hasZones: true,
      recentCoverage: { status: 'none' },
      recommendationHint: 'fallback_only',
    });
  });

  it('chooses run pace zones when the athlete only has reliable pace data', async () => {
    const result = await createService().workoutIntensityStrategy(
      createCtx({
        paceZones: [
          { order: 1, min: 0.36, max: 0.42 },
          { order: 2, min: 0.31, max: 0.36 },
          { order: 4, min: 0.24, max: 0.28 },
        ],
        activities: [
          {
            startTime: new Date('2026-06-21'),
            distance: 10000,
            timerTime: 3300,
          },
          {
            startTime: new Date('2026-06-19'),
            distance: 8000,
            timerTime: 2700,
          },
          {
            startTime: new Date('2026-06-16'),
            distance: 7000,
            timerTime: 2400,
          },
        ],
      }),
      { sportType: 'RUN', workoutGoal: 'tempo', asOf: '2026-06-29' },
    );

    expect(result.recommendation.primaryMetric).toBe('pace');
    expect(result.recommendation.expression).toBe('zone');
    expect(result.recommendation.dslExamples.join('\n')).toContain('pace z');
  });

  it('suggests fixed targets only when zones are missing but threshold and recent data exist', async () => {
    const result = await createService().workoutIntensityStrategy(
      createCtx({
        powerZones: [],
        heartRateZones: [],
        paceZones: [],
        profile: { ftp: 260 },
        activities: [
          { startTime: new Date('2026-06-21'), avgPower: 190 },
          { startTime: new Date('2026-06-19'), avgPower: 200 },
          { startTime: new Date('2026-06-16'), avgPower: 185 },
        ],
      }),
      { sportType: 'CYCLING', workoutGoal: 'threshold', asOf: '2026-06-29' },
    );

    expect(result.recommendation.primaryMetric).toBe('power');
    expect(result.recommendation.expression).toBe('fixed');
    expect(result.selectedZoneRanges).toBeNull();
    expect(
      result.candidates.find((item) => item.metric === 'power'),
    ).toMatchObject({
      hasZones: false,
      hasFixedAnchor: true,
      fixedAnchorSource: 'profile.ftp',
      recommendationHint: 'prefer_fixed',
    });
  });

  it('falls back to duration-only when there is no reliable anchor', async () => {
    const result = await createService().workoutIntensityStrategy(
      createCtx({
        powerZones: [],
        heartRateZones: [],
        paceZones: [],
        profile: {
          ftp: null,
          cp: null,
          tp: null,
          cs: null,
          vo2max: null,
          lthr: null,
          maxHeartRate: null,
        },
        activities: [],
      }),
      { sportType: 'RUN', workoutGoal: 'endurance', asOf: '2026-06-29' },
    );

    expect(result.recommendation.primaryMetric).toBeNull();
    expect(result.recommendation.expression).toBe('duration_only');
    expect(result.recommendation.dslExamples).toEqual([
      'work 30m',
      'recovery 5m',
    ]);
    expect(result.unitSystem).toBe('METRIC');
    expect(result.preferredPaceUnit).toBe('sec/km');
  });

  it('filters physiologically dirty pace zones, emits DIRTY_ZONE_CONFIG caution, and passes through imperial unit preferences', async () => {
    const baseCtx = createCtx({
      paceZones: [
        // 0.092..0.105 sec/m => ~9.5..10.8 m/s (36 km/h, impossible running pace)
        { order: 1, min: 0.092, max: 0.105 },
        { order: 2, min: 0.08, max: 0.092 },
      ],
      activities: [
        { startTime: new Date('2026-06-21'), distance: 10000, timerTime: 3600 },
        { startTime: new Date('2026-06-19'), distance: 8000, timerTime: 2900 },
        { startTime: new Date('2026-06-16'), distance: 7000, timerTime: 2500 },
      ],
    }) as any;
    baseCtx.userService.getUnitSystem = jest.fn(async () => 'IMPERIAL');

    const result = await createService().workoutIntensityStrategy(baseCtx, {
      sportType: 'RUN',
      workoutGoal: 'endurance',
      asOf: '2026-06-29',
    });

    expect(result.unitSystem).toBe('IMPERIAL');
    expect(result.preferredPaceUnit).toBe('sec/mi');
    expect(result.selectedZoneRanges).toBeNull();
    const paceCandidate = result.candidates.find((c) => c.metric === 'pace');
    expect(paceCandidate?.hasZones).toBe(false);
    expect(paceCandidate?.cautions.join('\n')).toContain('DIRTY_ZONE_CONFIG');
  });

  it('passes through configured 50 METER and 25 YARD default swim pools in workout.intensity_strategy', async () => {
    const metricCtx = createCtx({ activities: [] }) as any;
    metricCtx.userService.getUnitSystem = jest.fn(async () => 'METRIC');
    metricCtx.userService.getDefaultSwimPool = jest.fn(async () => ({
      poolLength: 50,
      poolLengthUnit: 'METER',
      isCustomConfigured: true,
    }));

    const metricResult = await createService().workoutIntensityStrategy(
      metricCtx,
      {
        sportType: 'SWIM',
        workoutGoal: 'endurance',
        asOf: '2026-06-29',
      },
    );

    expect(metricResult.defaultSwimPoolLength).toBe(50);
    expect(metricResult.defaultSwimPoolLengthUnit).toBe('METER');
    expect(metricResult.swimPoolConfigured).toBe(true);
    expect(metricResult.preferredPaceUnit).toBe('sec/100m');

    const yardCtx = createCtx({ activities: [] }) as any;
    yardCtx.userService.getUnitSystem = jest.fn(async () => 'IMPERIAL');
    yardCtx.userService.getDefaultSwimPool = jest.fn(async () => ({
      poolLength: 25,
      poolLengthUnit: 'YARD',
      isCustomConfigured: true,
    }));

    const yardResult = await createService().workoutIntensityStrategy(yardCtx, {
      sportType: 'SWIM',
      workoutGoal: 'threshold',
      asOf: '2026-06-29',
    });

    expect(yardResult.defaultSwimPoolLength).toBe(25);
    expect(yardResult.defaultSwimPoolLengthUnit).toBe('YARD');
    expect(yardResult.swimPoolConfigured).toBe(true);
    expect(yardResult.preferredPaceUnit).toBe('sec/100yd');
  });

  it('I-16: flags BENCHMARK_MISMATCH and STALE_VO2MAX and downgrades away from conflicting VO2MAX pace zones', async () => {
    const ctx = createCtx({
      profile: {
        vo2max: 65.63,
        tp: 1000 / 375.308,
        paceZoneModel: 'DANIELS',
      },
      paceZones: [
        { order: 1, name: 'Z1 Easy (E)', min: 0.2493, max: 0.3127 },
        { order: 2, name: 'Z2 Marathon (M)', min: 0.2196, max: 0.246 },
        { order: 3, name: 'Z3 Threshold (T)', min: 0.2005, max: 0.2096 },
      ],
      activities: [
        {
          startTime: new Date('2026-12-20'),
          distance: 4650,
          timerTime: 2280,
          avgSpeed: 4650 / 2280,
        },
        {
          startTime: new Date('2026-12-23'),
          distance: 4600,
          timerTime: 2250,
          avgSpeed: 4600 / 2250,
        },
      ],
    }) as any;
    ctx.userService.getPaceZoneSettingResolved = jest.fn(async () => ({
      benchmark: 'VO2MAX',
      model: 'DANIELS',
      configurationSource: 'generated',
      zones: [
        { order: 1, name: 'Z1 Easy (E)', min: 0.2493, max: 0.3127 },
        { order: 2, name: 'Z2 Marathon (M)', min: 0.2196, max: 0.246 },
        { order: 3, name: 'Z3 Threshold (T)', min: 0.2005, max: 0.2096 },
      ],
    }));
    ctx.userService.getEffectiveUserFitnessMetric = jest.fn(
      async (_uid: string, metricType: string) =>
        metricType === 'VO2_MAX'
          ? { value: 65.63, recordedAt: new Date('2023-09-10T00:00:00.000Z') }
          : metricType === 'TP'
            ? {
                value: 1000 / 375.308,
                recordedAt: new Date('2025-01-03T00:00:00.000Z'),
              }
            : null,
    );

    const result = await createService().workoutIntensityStrategy(ctx, {
      sportType: 'RUN',
      workoutGoal: 'endurance',
      asOf: '2026-12-26',
    });

    const paceCandidate = result.candidates.find((c) => c.metric === 'pace');
    expect(paceCandidate?.hasZones).toBe(false);
    expect(paceCandidate?.cautions.join('\n')).toContain('BENCHMARK_MISMATCH');
    expect(paceCandidate?.cautions.join('\n')).toContain('STALE_VO2MAX');
    expect(paceCandidate?.fixedAnchorSource).toBe('profile.tp');
    expect(result.recommendation.expression).toBe('fixed');
    expect(result.recommendation.notesGuidance.join('\n')).toContain(
      'BENCHMARK_MISMATCH',
    );
  });
});

describe('CoachToolsService competition event mutations', () => {
  it('soft-deletes the exact version after Coach confirmation validation', async () => {
    const softDelete = jest.fn(async () => ({
      id: 'event-1',
      title: 'Target race',
      version: 4,
    }));
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { softDelete } as never,
      {} as never,
    );
    const ctx = {
      session: { user: { id: 'user-1' } },
      currentToolCallId: 'tool-call-1',
    } as never;

    await expect(
      service.competitionEventMutate(ctx, {
        action: 'DELETE',
        eventId: 'event-1',
        expectedVersion: 3,
      }),
    ).resolves.toMatchObject({ id: 'event-1', version: 4 });
    expect(softDelete).toHaveBeenCalledWith({
      userId: 'user-1',
      eventId: 'event-1',
      expectedVersion: 3,
      actorType: 'AI_CONFIRMED',
      requestId: 'tool-call-1',
    });
  });
});

describe('CoachToolsService pmc.range', () => {
  it('reads the slice through PMCService.listRange', async () => {
    const listRange = jest.fn(async () => [
      {
        date: new Date('2026-08-01T00:00:00.000Z'),
        dailyValue: 50,
        ATL: 40,
        CTL: 45,
        TSB: 5,
      },
    ]);
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const result = await service.pmcRange(
      {
        session: { user: { id: 'user-1' } },
        i18n: { t: (key: string) => key },
        pmc: { listRange },
      } as never,
      { from: '2026-08-01', to: '2026-08-01' },
    );

    expect(listRange).toHaveBeenCalledWith(
      'user-1',
      expect.any(Date),
      expect.any(Date),
      { orderBy: 'asc' },
    );
    expect(result.points).toEqual([
      {
        date: '2026-08-01',
        dailyValue: 50,
        ATL: 40,
        CTL: 45,
        TSB: 5,
      },
    ]);
  });
});

describe('CoachToolsService currentTime', () => {
  it('returns athlete-local today from preferred timezone, not the UTC calendar day', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-08-26T07:30:00.000Z'));
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    try {
      const result = await service.currentTime({
        session: { user: { id: 'user-1' } },
        userService: {
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
        },
      } as never);

      expect(result.athleteTimezone).toBe('America/Los_Angeles');
      expect(result.athleteLocalToday).toBe('2026-08-26');
      expect(result.userTimezone).toBe('America/Los_Angeles');
      expect(result.user?.date).toBe('2026-08-26');
      expect(result.server.date).toBe('2026-08-26');
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps UTC+14 athlete-today on the local calendar date', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-08-25T10:30:00.000Z'));
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    try {
      const result = await service.currentTime({
        session: { user: { id: 'user-1' } },
        userService: {
          getPreferredTimezone: jest.fn(async () => 'Pacific/Kiritimati'),
        },
      } as never);

      expect(result.server.date).toBe('2026-08-25');
      expect(result.athleteLocalToday).toBe('2026-08-26');
      expect(result.user?.date).toBe('2026-08-26');
    } finally {
      jest.useRealTimers();
    }
  });

  it('emits benchmarkConflict on metricCurrent and zoneRangesProfile when RUN TP (8:01/km) diverges >20% from VO2max 32.0 Daniels T-pace (6:05/km) (I-26 B)', async () => {
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const tpSpeedMps = 1000 / 481; // 8:01/km
    const userService = {
      getComposedUserProfile: jest.fn(async () => ({
        timezone: 'Europe/Paris',
        vo2max: 32,
        tp: tpSpeedMps,
        paceZoneModel: 'DANIELS',
      })),
      getFitnessMetricPairs: jest.fn(async () => ({
        manual: { VO2_MAX: 32 },
        automatic: { TP: tpSpeedMps },
        estimated: {},
        effective: { VO2_MAX: 32, TP: tpSpeedMps },
        effectiveDetails: {
          VO2_MAX: {
            source: 'MANUAL',
            recordedAt: new Date('2026-12-28T00:00:00Z'),
          },
          TP: {
            source: 'AUTO',
            recordedAt: new Date('2026-12-27T00:00:00Z'),
          },
        },
      })),
      listAutoUpdateConfigs: jest.fn(async () => []),
      isAutoUpdateMetricSupported: jest.fn(() => true),
      getUnitSystem: jest.fn(async () => 'METRIC'),
      getPaceZoneSettingResolved: jest.fn(async () => ({
        benchmark: 'VO2MAX',
        model: 'DANIELS',
        zones: [{ order: 1, name: 'Z1 Easy', min: 0.44, max: 0.56 }],
      })),
      getHeartRateZoneSetting: jest.fn(async () => ({ zones: [] })),
      getPowerZoneSettingResolved: jest.fn(async () => ({ zones: [] })),
    };

    const ctx = {
      session: { user: { id: 'u_633debbed630' } },
      i18n: { t: (k: string) => k },
      userService,
    } as never;

    const metrics = await service.metricCurrent(ctx, { sportType: 'RUN' });
    expect(metrics.benchmarkConflict).toMatchObject({
      code: 'RUN_PACE_BENCHMARK_CONFLICT',
      tp: {
        displayPace: '8:01/km',
        source: 'AUTO',
      },
      vo2maxDanielsTPace: {
        vo2max: 32,
        source: 'MANUAL',
      },
      downstreamImpact: {
        paceZonesAndDynamicWorkouts: 'VO2_MAX_DANIELS',
        runningPaceLoadAndFixedPaceEstimate: 'TP_OR_CS',
      },
    });
    expect(metrics.benchmarkConflict!.driftPct).toBeGreaterThan(20);

    const zones = await service.zoneRangesProfile(ctx, { sportType: 'RUN' });
    expect(zones.pace.benchmarkConflict).toMatchObject({
      code: 'RUN_PACE_BENCHMARK_CONFLICT',
      tp: { displayPace: '8:01/km', source: 'AUTO' },
      vo2maxDanielsTPace: { vo2max: 32, source: 'MANUAL' },
    });
  });
});
