import { describe, expect, it, jest } from '@jest/globals';
import { TrainingInsightQueryService } from './training-insight-query.service';

describe('TrainingInsightQueryService timezone boundaries', () => {
  it('queries PMC civil-day keys in UTC while preserving the athlete timezone label', async () => {
    const listRange = jest.fn(async () => [
      {
        date: new Date('2026-01-02T00:00:00.000Z'),
        dailyValue: 42,
        runningValue: 42,
        cyclingValue: 0,
        swimmingValue: 0,
        ATL: 38,
        CTL: 35,
        TSB: -3,
      },
    ]);
    const service = new TrainingInsightQueryService(
      { listRange } as never,
      {} as never,
      {} as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
        }),
      } as never,
    );

    await expect(
      service.getTrainingLoad({
        userId: 'user-1',
        from: '2026-01-02',
        to: '2026-01-02',
      }),
    ).resolves.toMatchObject({
      timezone: 'Asia/Shanghai',
      range: { from: '2026-01-02', to: '2026-01-02' },
      series: [{ date: '2026-01-02', load: 42 }],
    });
    expect(listRange).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-01-02T00:00:00.000Z'),
      new Date('2026-01-02T23:59:59.999Z'),
      {
        orderBy: 'asc',
        select: {
          date: true,
          ATL: true,
          CTL: true,
          TSB: true,
          dailyValue: true,
          runningValue: true,
          swimmingValue: true,
          cyclingValue: true,
        },
      },
    );
  });

  it.each([undefined, 'RUN'])(
    'uses stored precision for day thresholds and totals (%s)',
    async (sportType) => {
      const rows = [9.96, 9.96, 10].map((value, index) => ({
        date: new Date(Date.UTC(2026, 11, 7 + index)),
        dailyValue: value,
        runningValue: value,
      }));
      const service = new TrainingInsightQueryService(
        {
          listRange: async (_userId: string, from: Date, to: Date) =>
            rows.filter((row) => row.date >= from && row.date <= to),
        } as never,
        {} as never,
        {} as never,
        {
          getPreferredCalendarWeekStart: async () => 'monday',
          bodyMetrics: () => ({ findFirst: async () => ({ value: 'UTC' }) }),
        } as never,
      );
      const scope = { userId: 'user', sportType };
      const periodA = { from: '2026-12-07', to: '2026-12-08' };
      const periodB = { from: '2026-12-09', to: '2026-12-09' };
      expect(
        await service.getTrainingLoad({ ...scope, ...periodA }),
      ).toMatchObject({
        totalLoad: 19.9,
        series: [{ load: 10 }, { load: 10 }],
      });
      expect(
        await service.comparePeriods({ ...scope, periodA, periodB }),
      ).toMatchObject({
        periodA: { totalLoad: 19.9, activeDays: 0 },
        periodB: { totalLoad: 10, activeDays: 1 },
        delta: { totalLoad: 9.9, totalLoadPercent: 99.2, activeDays: -1 },
      });
      expect(
        await service.getConsistency({ ...scope, days: 7, asOf: periodB.to }),
      ).toMatchObject({
        activeDays: 1,
        longestActiveDayStreak: 1,
        currentActiveDayStreak: 1,
        weekly: [{ load: 29.9, activeDays: 1 }],
      });
    },
  );

  it('computes deltas and the unattributed remainder before rounding for display', async () => {
    const rows = [
      { date: new Date('2026-11-30'), dailyValue: 10.04 },
      {
        date: new Date('2026-12-07'),
        dailyValue: 10.06,
        runningValue: 6.03,
        cyclingValue: 4.03,
      },
    ];
    const service = new TrainingInsightQueryService(
      {
        listRange: async (_userId: string, from: Date) =>
          rows.filter((row) => row.date >= from),
      } as never,
      { getRecentActivitiesForAi: async () => [] } as never,
      { listWorkoutsForMcp: async () => [] } as never,
      {
        getPreferredCalendarWeekStart: async () => 'monday',
        bodyMetrics: () => ({ findFirst: async () => ({ value: 'UTC' }) }),
      } as never,
    );
    const asOf = '2026-12-07';
    expect(await service.getSnapshot({ userId: 'user', asOf })).toMatchObject({
      deltas: { load7VsPrev7: 0 },
      week: { currentLoad: 10.1, previousLoad: 10, delta: 0, deltaPct: 0.2 },
    });
    expect(
      await service.getBreakdown({ userId: 'user', from: asOf, to: asOf }),
    ).toMatchObject({
      totalLoad: 10.1,
      other: { load: 0, sharePercent: 0 },
    });
  });

  it('uses a single timezone lookup when comparing periods', async () => {
    const timezone = jest.fn(async () => ({ value: 'UTC' }));
    const service = new TrainingInsightQueryService(
      { listRange: async () => [] } as never,
      {} as never,
      {} as never,
      { bodyMetrics: () => ({ findFirst: timezone }) } as never,
    );
    await service.comparePeriods({
      userId: 'athlete',
      periodA: { from: '2026-01-01', to: '2026-01-03' },
      periodB: { from: '2026-01-04', to: '2026-01-06' },
    });
    expect(timezone).toHaveBeenCalledTimes(1);
    expect(timezone).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'athlete',
          type: 'TIMEZONE',
          effectiveDate: { lte: expect.any(Date) },
        },
      }),
    );
  });

  it('excludes tomorrow’s PMC key in negative-offset timezones and groups Sunday weeks', async () => {
    const rows = [
      { date: new Date('2026-12-01T00:00:00Z'), dailyValue: 10, ATL: 20, CTL: 15, TSB: -5 },
      { date: new Date('2026-12-02T00:00:00Z'), dailyValue: 999, ATL: 999, CTL: 999, TSB: 0 },
    ];
    const listRange = jest.fn(async (_userId: string, from: Date, to: Date) =>
      rows.filter((row) => row.date >= from && row.date <= to),
    );
    const service = new TrainingInsightQueryService(
      { listRange } as never,
      { getRecentActivitiesForAi: jest.fn(async () => []) } as never,
      { listWorkoutsForMcp: jest.fn(async () => []) } as never,
      {
        bodyMetrics: () => ({ findFirst: jest.fn(async () => ({ value: 'America/Los_Angeles' })) }),
        getPreferredCalendarWeekStart: jest.fn(async () => 'sunday'),
      } as never,
    );
    await expect(service.getSnapshot({ userId: 'user-1', asOf: '2026-12-01' })).resolves.toMatchObject({
      latestAvailableDate: '2026-12-01',
      current: { ATL: 20 },
      week: { from: '2026-11-29', to: '2026-12-05', calendarWeekStart: 'sunday', currentLoad: 10 },
    });
    await expect(service.getConsistency({ userId: 'user-1', asOf: '2026-12-01', days: 7 })).resolves.toMatchObject({
      weekly: [{ weekStart: '2026-11-29', load: 10 }],
    });
  });

  it.each([
    ['America/Los_Angeles', '2026-03-08', '2026-03-09T06:59:59.999Z'],
    ['America/Los_Angeles', '2026-11-01', '2026-11-02T07:59:59.999Z'],
    ['Asia/Shanghai', '2026-03-08', '2026-03-08T15:59:59.999Z'],
  ])(
    'uses local activity cutoffs and UTC workout keys for %s on %s',
    async (zone, asOf, end) => {
      const recent = jest.fn(async () => []);
      const planned = jest.fn(async () => []);
      const service = new TrainingInsightQueryService(
        { listRange: jest.fn(async () => []) } as never,
        { getRecentActivitiesForAi: recent } as never,
        { listWorkoutsForMcp: planned } as never,
        {
          bodyMetrics: () => ({ findFirst: async () => ({ value: zone }) }),
        } as never,
      );
      await service.getSnapshot({
        userId: 'athlete',
        asOf,
        sportType: 'run',
        calendarWeekStart: 'monday',
      });
      expect(recent).toHaveBeenCalledWith({
        userId: 'athlete',
        sportType: 'RUN',
        limit: 20,
        to: new Date(end),
      });
      expect(planned).toHaveBeenCalledWith(
        expect.objectContaining({
          from: new Date(asOf),
          sportType: 'RUN',
          to: new Date(new Date(asOf).getTime() + 8 * 86400000 - 1),
        }),
      );
      await expect(
        service.getSnapshot({
          userId: 'athlete',
          asOf: '2026-02-30',
          calendarWeekStart: 'monday',
        }),
      ).rejects.toThrow('Invalid asOf date');
      expect(recent).toHaveBeenCalledTimes(1);
    },
  );

  it('uses UTC when no valid athlete timezone is stored', async () => {
    const service = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => []) } as never,
      {} as never,
      {} as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'invalid-zone' })),
        }),
      } as never,
    );

    await expect(
      service.getTrainingLoad({
        userId: 'user-1',
        from: '2026-01-02',
        to: '2026-01-02',
      }),
    ).resolves.toMatchObject({ timezone: 'UTC', series: [] });
  });

  it('compares bounded periods with explicit deltas and a null percentage baseline', async () => {
    const listRange = jest.fn(async (_userId: string, from: Date) =>
      from.toISOString().startsWith('2026-02')
        ? [
            {
              date: new Date('2026-02-01T00:00:00.000Z'),
              dailyValue: 30,
              ATL: 20,
              CTL: 18,
              TSB: -2,
            },
            {
              date: new Date('2026-02-02T00:00:00.000Z'),
              dailyValue: 20,
              ATL: 21,
              CTL: 18,
              TSB: -3,
            },
          ]
        : [],
    );
    const service = new TrainingInsightQueryService(
      { listRange } as never,
      {} as never,
      {} as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
      } as never,
    );

    await expect(
      service.comparePeriods({
        userId: 'user-1',
        periodA: { from: '2026-02-01', to: '2026-02-02' },
        periodB: { from: '2026-01-01', to: '2026-01-02' },
      }),
    ).resolves.toMatchObject({
      periodA: { days: 2, totalLoad: 50, averageDailyLoad: 25, activeDays: 2 },
      periodB: { days: 2, totalLoad: 0, averageDailyLoad: 0, activeDays: 0 },
      delta: {
        totalLoad: 50,
        averageDailyLoad: 25,
        activeDays: 2,
        totalLoadPercent: null,
      },
    });
  });

  it('returns a sport attribution breakdown without manufacturing unknown load', async () => {
    const service = new TrainingInsightQueryService(
      {
        listRange: jest.fn(async () => [
          {
            date: new Date('2026-03-01T00:00:00.000Z'),
            dailyValue: 100,
            runningValue: 50,
            cyclingValue: 30,
            swimmingValue: 0,
          },
          {
            date: new Date('2026-03-02T00:00:00.000Z'),
            dailyValue: 20,
            runningValue: 0,
            cyclingValue: 0,
            swimmingValue: 10,
          },
        ]),
      } as never,
      {} as never,
      {} as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
      } as never,
    );

    await expect(
      service.getBreakdown({
        userId: 'user-1',
        from: '2026-03-01',
        to: '2026-03-02',
      }),
    ).resolves.toMatchObject({
      totalLoad: 120,
      activeDays: 2,
      items: [
        { sportType: 'RUN', load: 50, sharePercent: 41.7, activeDays: 1 },
        {
          sportType: 'CYCLING',
          load: 30,
          sharePercent: 25,
          activeDays: 1,
        },
        { sportType: 'SWIM', load: 10, sharePercent: 8.3, activeDays: 1 },
      ],
      other: { load: 30, sharePercent: 25 },
    });
  });

  it('classifies readiness as observational load signals with freshness status', async () => {
    const rows = Array.from({ length: 14 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 3, index + 1)),
      dailyValue: index < 7 ? 10 : 20,
      runningValue: index < 7 ? 10 : 20,
      cyclingValue: 0,
      swimmingValue: 0,
      ATL: 52,
      CTL: 40,
      TSB: -12,
    }));
    const service = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => rows) } as never,
      { getRecentActivitiesForAi: jest.fn(async () => []) } as never,
      { listWorkoutsForMcp: jest.fn(async () => []) } as never,
      {
        getPreferredCalendarWeekStart: async () => 'monday',
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
      } as never,
    );

    await expect(
      service.getReadiness({ userId: 'user-1', asOf: '2026-04-14' }),
    ).resolves.toMatchObject({
      asOf: '2026-04-14',
      dataStatus: 'CURRENT',
      freshnessDays: 0,
      signals: {
        atl: 52,
        ctl: 40,
        tsb: -12,
        acuteChronicRatio: 1.3,
        ratioBand: 'BALANCED',
        formBand: 'NEGATIVE',
        last7Load: 140,
        previous7Load: 70,
        activeDaysLast7: 7,
      },
      advisory: expect.stringContaining('not a medical assessment'),
    });
  });

  it('aggregates activity statistics with explicit metric coverage', async () => {
    const getStatisticsRowsForMcp = jest.fn(async () => [
      {
        id: 1,
        startTime: new Date('2026-05-01T01:00:00.000Z'),
        sportType: 'RUN',
        timerTime: 3_600,
        elapsedTime: 3_700,
        distance: 10_000,
        actualLoad: 70,
      },
      {
        id: 2,
        startTime: new Date('2026-05-02T01:00:00.000Z'),
        sportType: 'CYCLING',
        timerTime: null,
        elapsedTime: 1_800,
        distance: null,
        actualLoad: null,
      },
    ]);
    const service = new TrainingInsightQueryService(
      {} as never,
      { getStatisticsRowsForMcp } as never,
      {} as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
        }),
      } as never,
    );

    await expect(
      service.getActivityStatistics({
        userId: 'user-1',
        from: '2026-05-01',
        to: '2026-05-02',
      }),
    ).resolves.toMatchObject({
      timezone: 'Asia/Shanghai',
      totals: {
        activityCount: 2,
        activeDays: 2,
        durationMinutes: 90,
        distanceKm: 10,
        trainingLoad: 70,
        coverage: {
          durationPercent: 100,
          distancePercent: 50,
          trainingLoadPercent: 50,
        },
      },
      bySport: [
        { sportType: 'RUN', activityCount: 1 },
        { sportType: 'CYCLING', activityCount: 1 },
      ],
      truncated: false,
    });
    expect(getStatisticsRowsForMcp).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        from: new Date('2026-04-30T16:00:00.000Z'),
        to: new Date('2026-05-02T15:59:59.999Z'),
        limit: 1_000,
      }),
    );
  });

  it('keeps missing consistency dates missing and breaks active-day streaks', async () => {
    const service = new TrainingInsightQueryService(
      {
        listRange: jest.fn(async () => [
          { date: new Date('2026-10-01T00:00:00.000Z'), dailyValue: 10 },
          { date: new Date('2026-10-02T00:00:00.000Z'), dailyValue: 20 },
          { date: new Date('2026-10-04T00:00:00.000Z'), dailyValue: 30 },
          { date: new Date('2026-10-05T00:00:00.000Z'), dailyValue: 0 },
        ]),
      } as never,
      {} as never,
      {} as never,
      {
        getPreferredCalendarWeekStart: async () => 'monday',
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
      } as never,
    );

    await expect(
      service.getConsistency({
        userId: 'user-1',
        days: 14,
        asOf: '2026-10-05',
      }),
    ).resolves.toMatchObject({
      range: { from: '2026-09-22', to: '2026-10-05', days: 14 },
      storedDays: 4,
      coveragePercent: 28.6,
      activeDays: 3,
      longestActiveDayStreak: 2,
      currentActiveDayStreak: 0,
      dailyLoadMean: 15,
      dailyLoadStandardDeviation: 11.2,
      loadVariabilityCoefficient: 0.75,
      weekly: [
        {
          weekStart: '2026-09-28',
          load: 60,
          activeDays: 3,
          storedDays: 3,
        },
        {
          weekStart: '2026-10-05',
          load: 0,
          activeDays: 0,
          storedDays: 1,
        },
      ],
      countingRule: expect.stringContaining('Missing PMC dates'),
    });
  });

  it('CI-19A-1: resolves RUN/WALKING as WALKING in getSnapshot (recentActivities + activityStreak) and getActivityStatistics', async () => {
    const recentRows = [
      {
        hashId: 'act-8483',
        sportType: 'RUN',
        sportDefinitionCode: 'WALKING',
        activityName: 'Walking',
        startTime: new Date('2026-12-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 499,
        distance: 532.72,
        aiLoad: 4,
      },
      {
        hashId: 'act-8482',
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        activityName: 'Treadmill Run',
        startTime: new Date('2026-12-07T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 1595,
        distance: 2070,
        aiLoad: 18,
      },
    ];
    const getStatisticsRowsForMcp = jest.fn(async () => [
      {
        id: 8483,
        startTime: new Date('2026-12-25T10:00:00.000Z'),
        sportType: 'RUN',
        sportDefinitionCode: 'WALKING',
        timerTime: 499,
        elapsedTime: 499,
        distance: 532.72,
        actualLoad: 4,
      },
      {
        id: 8482,
        startTime: new Date('2026-12-07T10:00:00.000Z'),
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        timerTime: 1595,
        elapsedTime: 1595,
        distance: 2070,
        actualLoad: 18,
      },
    ]);
    const service = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => []) } as never,
      {
        getRecentActivitiesForAi: jest.fn(async () => recentRows),
        getStatisticsRowsForMcp,
      } as never,
      { listWorkoutsForMcp: jest.fn(async () => []) } as never,
      {
        getPreferredCalendarWeekStart: async () => 'monday',
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'UTC' })),
        }),
      } as never,
    );

    const snapshot = await service.getSnapshot({
      userId: 'u_027b128af15d',
      asOf: '2026-12-28',
    });
    expect(snapshot.recentActivities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hashId: 'act-8483',
          sportType: 'WALKING',
          sportDefinitionCode: 'WALKING',
        }),
        expect.objectContaining({
          hashId: 'act-8482',
          sportType: 'RUN',
          sportDefinitionCode: 'TREADMILL_RUNNING',
        }),
      ]),
    );
    expect(snapshot.activityStreak.last7dBySport).toEqual({ WALKING: 1 });
    expect(snapshot.activityStreak.last7dBySport.RUN).toBeUndefined();

    const stats = await service.getActivityStatistics({
      userId: 'u_027b128af15d',
      from: '2026-12-01',
      to: '2026-12-28',
    });
    expect(stats.bySport).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sportType: 'WALKING', activityCount: 1 }),
        expect.objectContaining({ sportType: 'RUN', activityCount: 1 }),
      ]),
    );
    expect(stats.bySport.find((b) => b.sportType === 'RUN')?.activityCount).toBe(
      1,
    );
  });
});
