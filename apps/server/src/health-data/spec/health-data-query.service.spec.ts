import { describe, expect, it, jest } from '@jest/globals';
import { HealthDataQueryService } from '../health-data-query.service';
import { classifySleep } from '../sleep/sleep-classifier';
import { HealthDataRepository } from '../persistence/health-data.repository';

function createService() {
  const prisma = {
    $transaction: async (read: (client: unknown) => unknown) => read(prisma),
    userDailyHealthMetric: {
      findMany:
        jest.fn<(args: { where: { date: Date } }) => Promise<unknown>>(),
    },
    externalHealthSample: {
      findMany: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue([]),
    },
    canonicalHealthSession: {
      findMany: jest
        .fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue([]),
    },
  };
  const seriesStorage = {
    readMetricRows:
      jest.fn<(args: { localDates: Date[] }) => Promise<unknown>>(),
  };
  const sleep = {
    getWindow: jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({ ruleVersion: '1.2', sessions: [], days: [] }),
  };
  return {
    sleep,
    prisma,
    seriesStorage,
    service: new HealthDataQueryService(
      seriesStorage as never,
      new HealthDataRepository(prisma as never),
      { todayYmd: jest.fn(async () => '2026-07-18') } as never,
      sleep as never,
    ),
  };
}

describe('HealthDataQueryService provider selection', () => {
  it('does not resurrect a stale selected daily value after its source is withdrawn', async () => {
    const { prisma, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([
      {
        id: 'old-projection',
        date: new Date('2026-07-18'),
        metricType: 'SLEEP_ASLEEP_SECONDS',
        value: 10800,
        unit: 's',
        selectedProvider: 'GARMIN',
        sources: [],
      },
    ]);
    prisma.canonicalHealthSession.findMany.mockResolvedValue([]);
    expect(
      (await service.getCoachingFacts('user-1', '2026-07-18')).observations,
    ).toEqual([]);
  });
  it('withholds an old canonical sleep value while its correction snapshot is pending', async () => {
    const { prisma, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([]);
    prisma.canonicalHealthSession.findMany.mockResolvedValue([
      {
        id: 'sleep',
        calendarDate: new Date('2026-07-18'),
        startTime: new Date('2026-07-17T23:00Z'),
        endTime: new Date('2026-07-18T06:00Z'),
        durationSeconds: 25200,
        selectedProvider: 'GARMIN',
        selectedSource: {
          snapshotId: 'snapshot',
          snapshot: { manifest: { status: 'PENDING' } },
          summary: { validation: 'revised' },
        },
      },
    ]);
    const result = await service.getCoachingFacts('user-1', '2026-07-18');
    expect(result.sleepSessions).toEqual([]);
    expect(result.pending).toEqual([
      expect.objectContaining({
        key: 'sleep',
        reason: 'NORMALIZATION_OR_SESSION_PROJECTION_PENDING',
      }),
    ]);
  });
  it('keeps a revised sleep status distinct even when the duration is unchanged', async () => {
    const { prisma, service, sleep } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([]);
    const session = {
      id: 'sleep',
      calendarDate: new Date('2026-07-18'),
      startTime: new Date('2026-07-17T23:00Z'),
      endTime: new Date('2026-07-18T06:00Z'),
      durationSeconds: 25200,
      selectedProvider: 'GARMIN',
      selectedSource: { summary: { validation: 'first-observation' } },
    };
    Object.assign(session, { summary: session.selectedSource.summary });
    Object.assign(session.selectedSource, {
      startTime: session.startTime,
      endTime: session.endTime,
      durationSeconds: session.durationSeconds,
    });
    prisma.canonicalHealthSession.findMany.mockResolvedValue([session]);
    sleep.getWindow.mockImplementation(async () =>
      classifySleep({
        from: '2026-07-18',
        to: '2026-07-18',
        asOf: new Date('2026-07-18T08:00Z'),
        sources: [
          {
            ...session,
            id: 'source',
            provider: 'GARMIN',
            sourceNamespace: 'garmin',
            externalId: 'sleep',
            sessionType: 'SLEEP',
            timezone: 'UTC',
            summary: {
              ...session.selectedSource.summary,
              asleepSeconds: 25200,
            },
            segments: [],
          },
        ],
      }),
    );
    const before = await service.getCoachingFacts(
      'user-1',
      '2026-07-18',
      new Date('2026-07-18T07:00Z'),
    );
    session.selectedSource.summary.validation = 'revised-observation';
    const after = await service.getCoachingFacts(
      'user-1',
      '2026-07-18',
      new Date('2026-07-18T08:00Z'),
    );
    expect(before.sleepSessions[0].value).toBe(after.sleepSessions[0].value);
    expect(before.sleepSessions[0].sourceStatus).not.toBe(
      after.sleepSessions[0].sourceStatus,
    );
    expect(after.sleepSessions[0].readiness.completePeriod).toBe('UNVERIFIED');
  });

  it('accepts a completed daily projection after relation-only writes advance audit time', async () => {
    const { prisma, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([
      {
        id: 'daily',
        date: new Date('2026-07-18'),
        metricType: 'SLEEP_ASLEEP_SECONDS',
        value: 10800,
        unit: 's',
        selectedProvider: 'GARMIN',
        computedAt: new Date('2026-07-18T07:00Z'),
        sources: [
          {
            id: 'sample',
            provider: 'GARMIN',
            externalId: 'sleep',
            startTime: new Date('2026-07-18T00:00Z'),
            endTime: new Date('2026-07-18T03:00Z'),
            value: 10800,
            unit: 's',
            updatedAt: new Date('2026-07-18T07:00:01Z'),
          },
        ],
      },
    ]);
    prisma.canonicalHealthSession.findMany.mockResolvedValue([]);
    const result = await service.getCoachingFacts('user-1', '2026-07-18');
    expect(result.observations[0].value).toBe(10800);
    expect(result.pending).toEqual([]);
  });
  it('withholds a legacy row when its accepted source is ineligible', async () => {
    const { prisma, service } = createService();
    const date = new Date('2026-07-18');
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([
      {
        id: 'old-projection',
        date,
        metricType: 'STEP_COUNT',
        value: 9999,
        unit: 'count',
        selectedProvider: 'COROS',
        sourceBreakdown: { GARMIN: { value: 3600, unit: 'count' } },
        sources: [
          {
            id: 'garmin',
            provider: 'GARMIN',
            externalId: 'dailies',
            startTime: date,
            endTime: date,
            value: 3600,
            unit: 'count',
            aggregation: 'LATEST',
          },
        ],
      },
    ]);
    prisma.canonicalHealthSession.findMany.mockResolvedValue([]);

    const result = await service.getCoachingFacts('user-1', '2026-07-18');

    expect(result.observations).toEqual([]);
    expect(result.pending).toEqual([]);
  });

  it('bounds manual weight reads at local midnights and never leaks future values into an empty window', async () => {
    const { prisma, sleep } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([]);
    const data = [
      { effectiveDate: new Date('2026-10-26T06:59:59Z'), value: '65.4' },
      { effectiveDate: new Date('2026-11-02T08:00:00Z'), value: '72.2' },
    ];
    const findMany = jest.fn(
      async ({
        where,
      }: {
        where: { effectiveDate?: { gte?: Date; lt: Date } };
      }) => {
        const bounds = where.effectiveDate;
        return data.filter(
          ({ effectiveDate }) =>
            !bounds ||
            ((!bounds.gte || effectiveDate >= bounds.gte) &&
              effectiveDate < bounds.lt),
        );
      },
    );
    const service = new HealthDataQueryService(
      {} as never,
      new HealthDataRepository(prisma as never),
      { preferredTimezone: async () => 'America/Los_Angeles' } as never,
      sleep as never,
      { bodyMetrics: () => ({ findMany }) } as never,
    );

    const history = await service.getBodyWeightHistory(
      'owner',
      7,
      '2026-11-01',
    );

    expect(history).toMatchObject({
      points: [],
      latestValue: 65.4,
      latestDate: '2026-10-25',
    });
    expect(findMany.mock.calls[0][0].where).toEqual({
      userId: 'owner',
      type: 'WEIGHT',
      effectiveDate: {
        gte: new Date('2026-10-26T07:00:00Z'),
        lt: new Date('2026-11-02T08:00:00Z'),
      },
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          userId: 'owner',
          type: 'WEIGHT',
          effectiveDate: { lt: new Date('2026-10-26T07:00:00Z') },
          OR: [
            { changeSource: null },
            { changeSource: { not: 'SYSTEM_CALCULATED' } },
          ],
        },
        take: expect.any(Number),
      }),
    );
  });

  it('uses the athlete-local date when endDate is omitted', async () => {
    const { prisma, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([]);

    const result = await service.getOverview('user-1', 7);

    expect(result.endDate).toBe('2026-07-18');
  });

  it('loads only display metrics and the sleep classifier for the overview', async () => {
    const { prisma, service, sleep } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([]);
    sleep.getWindow.mockResolvedValueOnce({
      sessions: [],
      days: [{ date: '2026-07-18', mainSleepSeconds: 21600 }],
    });

    const result = await service.getOverview('owner', 7, '2026-07-18');

    expect(result.days).toHaveLength(7);
    expect(result.days[6]).toMatchObject({
      date: '2026-07-18',
      metrics: [],
      sleepSummary: { mainSleepSeconds: 21600 },
    });
    expect(prisma.canonicalHealthSession.findMany).not.toHaveBeenCalled();
    for (const read of [
      prisma.userDailyHealthMetric.findMany,
      prisma.externalHealthSample.findMany,
    ]) {
      expect(read).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'owner',
            metricType: {
              in: expect.arrayContaining(['STEP_COUNT', 'HRV_SDNN_MS']),
            },
          }),
        }),
      );
    }
  });

  it('reads intraday Parquet only from the selected provider', async () => {
    const { prisma, seriesStorage, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([
      {
        date: new Date('2026-07-18'),
        metricType: 'STRESS_LEVEL_AVG',
        selectedProvider: 'GARMIN',
      },
    ]);
    seriesStorage.readMetricRows.mockImplementation(async (args) =>
      args.localDates[0].toISOString().startsWith('2026-07-18')
        ? [
            {
              timestampUtcMs: Date.parse('2026-07-18T01:00:00.000Z'),
              value: 42,
              status: 'valid',
              sourceMessage: 'stressLevelMesgs',
              sourceIndex: 0,
            },
          ]
        : [],
    );
    prisma.externalHealthSample.findMany.mockResolvedValue([]);

    const result = await service.getIntraday('user-1', 'stress', '2026-07-18');

    expect(seriesStorage.readMetricRows).toHaveBeenLastCalledWith({
      userId: 'user-1',
      metricCode: 'stress_level',
      localDates: [new Date('2026-07-18T00:00:00.000Z')],
      provider: 'GARMIN',
    });
    expect(result.current).toEqual([
      expect.objectContaining({ value: 42, provider: 'GARMIN' }),
    ]);
  });

  it('selects both intraday providers in one read while keeping each day and HRV definition separate', async () => {
    const { prisma, seriesStorage, service } = createService();
    const selected = [
      {
        date: new Date('2026-07-17'),
        metricType: 'HRV_SDNN_MS',
        selectedProvider: 'APPLE_HEALTH',
      },
      {
        date: new Date('2026-07-18'),
        metricType: 'HRV_SDNN_MS',
        selectedProvider: 'APPLE_HEALTH',
      },
      {
        date: new Date('2026-07-18'),
        metricType: 'HRV_RMSSD_MS',
        selectedProvider: 'GARMIN',
      },
    ];
    prisma.userDailyHealthMetric.findMany.mockResolvedValue(selected);
    seriesStorage.readMetricRows.mockImplementation(async ({ localDates }) => [
      {
        timestampUtcMs: localDates[0].getTime(),
        value: localDates[0].getUTCDate(),
      },
    ]);

    const result = await service.getIntraday('owner', 'hrv', '2026-07-18');

    expect(prisma.userDailyHealthMetric.findMany).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      current: [{ provider: 'GARMIN', value: 18 }],
      previous: [{ provider: 'APPLE_HEALTH', value: 17 }],
    });
    expect(seriesStorage.readMetricRows).toHaveBeenCalledWith({
      userId: 'owner',
      localDates: [new Date('2026-07-17')],
      metricCode: 'hrv_sdnn_ms',
      provider: 'APPLE_HEALTH',
    });
  });

  it('does not mix RMSSD and SDNN or providers in the HRV fallback', async () => {
    const { prisma, seriesStorage, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue([
      {
        date: new Date('2026-07-18'),
        metricType: 'HRV_SDNN_MS',
        selectedProvider: 'APPLE_HEALTH',
      },
    ]);
    seriesStorage.readMetricRows.mockResolvedValue([]);
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        startTime: new Date('2026-07-18T00:00:00.000Z'),
        endTime: new Date('2026-07-19T00:00:00.000Z'),
        value: 51,
        provider: 'APPLE_HEALTH',
      },
    ]);

    await service.getIntraday('user-1', 'hrv', '2026-07-18');

    expect(prisma.externalHealthSample.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          metricType: 'HRV_SDNN_MS',
          provider: 'APPLE_HEALTH',
          projectToDaily: true,
          OR: [
            { snapshotId: null },
            {
              snapshot: {
                manifest: { path: ['status'], equals: 'READY' },
              },
            },
          ],
        }),
      }),
    );
  });

  it('selects the requested HRV type for both days and reads matching storage', async () => {
    const { prisma, seriesStorage, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockResolvedValue(
      ['2026-07-17', '2026-07-18'].flatMap((date) => [
        {
          date: new Date(date),
          metricType: 'HRV_RMSSD_MS',
          selectedProvider: 'GARMIN',
        },
        {
          date: new Date(date),
          metricType: 'HRV_SDNN_MS',
          selectedProvider: 'APPLE_HEALTH',
        },
      ]),
    );
    seriesStorage.readMetricRows.mockResolvedValue([
      { timestampUtcMs: Date.parse('2026-07-18T04:00:00Z'), value: 41 },
    ]);

    const result = await service.getIntraday(
      'user-1',
      'hrv',
      '2026-07-18',
      'HRV_SDNN_MS',
    );

    expect(seriesStorage.readMetricRows).toHaveBeenCalledTimes(2);
    for (const [query] of seriesStorage.readMetricRows.mock.calls) {
      expect(query).toMatchObject({
        metricCode: 'hrv_sdnn_ms',
        provider: 'APPLE_HEALTH',
      });
    }
    expect(result).toMatchObject({
      hrvType: 'HRV_SDNN_MS',
      current: [{ value: 41, provider: 'APPLE_HEALTH' }],
    });
    await expect(
      service.getIntraday('user-1', 'hrv', '2026-07-18', 'bad'),
    ).rejects.toThrow('Unsupported HRV metric type');
  });

  it('does not turn daily-only sleep totals into a fabricated timeline', async () => {
    const { prisma, service } = createService();
    prisma.userDailyHealthMetric.findMany.mockImplementation(async (args) =>
      args.where.date.toISOString().startsWith('2026-07-18')
        ? [
            {
              metricType: 'SLEEP_ASLEEP_SECONDS',
              selectedProvider: 'APPLE_HEALTH',
              value: 28_800,
              unit: 's',
            },
          ]
        : [],
    );
    prisma.canonicalHealthSession.findMany.mockResolvedValue([
      {
        calendarDate: new Date('2026-07-18T00:00:00.000Z'),
        startTime: new Date('2026-07-17T22:00:00.000Z'),
        endTime: new Date('2026-07-18T06:00:00.000Z'),
        durationSeconds: 28_800,
        score: 80,
        selectedProvider: 'GARMIN',
        sources: [
          {
            startTime: new Date('2026-07-17T22:00:00.000Z'),
            endTime: new Date('2026-07-18T06:00:00.000Z'),
            durationSeconds: 28_800,
            score: 80,
            provider: 'GARMIN',
            segments: [],
          },
        ],
      },
    ]);
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        startTime: new Date('2026-07-17T22:00:00.000Z'),
        endTime: new Date('2026-07-18T06:00:00.000Z'),
        value: 28_800,
        provider: 'APPLE_HEALTH',
      },
    ]);

    const result = await service.getIntraday('user-1', 'sleep', '2026-07-18');

    expect(result.current).toEqual([]);
  });

  it('uses the classified selected source when one provider has multiple devices', async () => {
    const { prisma, service, sleep } = createService();
    prisma.userDailyHealthMetric.findMany.mockImplementation(async (args) =>
      args.where.date.toISOString().startsWith('2026-07-18')
        ? [
            {
              metricType: 'SLEEP_ASLEEP_SECONDS',
              selectedProvider: 'APPLE_HEALTH',
              value: 28_800,
              unit: 's',
            },
          ]
        : [],
    );
    prisma.canonicalHealthSession.findMany.mockResolvedValue([
      {
        calendarDate: new Date('2026-07-18T00:00:00.000Z'),
        startTime: new Date('2026-07-17T22:00:00.000Z'),
        endTime: new Date('2026-07-18T06:00:00.000Z'),
        durationSeconds: 28_800,
        score: null,
        selectedProvider: 'APPLE_HEALTH',
        selectedSourceId: 'watch-source',
        sources: [
          {
            id: 'phone-source',
            provider: 'APPLE_HEALTH',
            startTime: new Date('2026-07-17T22:30:00.000Z'),
            endTime: new Date('2026-07-18T05:30:00.000Z'),
            durationSeconds: 25_200,
            score: null,
            segments: [],
          },
          {
            id: 'watch-source',
            provider: 'APPLE_HEALTH',
            startTime: new Date('2026-07-17T22:00:00.000Z'),
            endTime: new Date('2026-07-18T06:00:00.000Z'),
            durationSeconds: 28_800,
            score: null,
            segments: [],
          },
        ],
      },
    ]);

    sleep.getWindow.mockResolvedValue(
      classifySleep({
        from: '2026-07-17',
        to: '2026-07-18',
        asOf: new Date('2026-07-19'),
        sources: [
          {
            id: 'watch-source',
            provider: 'GARMIN',
            sourceNamespace: 'watch',
            externalId: 'watch',
            sessionType: 'SLEEP',
            timezone: 'UTC',
            startTime: new Date('2026-07-17T22:00Z'),
            endTime: new Date('2026-07-18T06:00Z'),
            summary: { asleepSeconds: 28800 },
            segments: [],
          },
        ],
      }),
    );
    const result = await service.getIntraday('user-1', 'sleep', '2026-07-18');

    expect(result.current).toEqual([
      expect.objectContaining({
        time: '2026-07-17T22:00:00.000Z',
        value: 28_800,
        provider: 'GARMIN',
      }),
    ]);
  });

  it('merges canonical BODY_MASS_KG health facts with manual UserBodyMetric weight entries by day', async () => {
    const prisma = {
      $transaction: async (read: (client: unknown) => unknown) => read(prisma),
      userDailyHealthMetric: {
        findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([
          {
            date: new Date('2026-12-01T00:00:00.000Z'),
            value: 68.4,
            semanticVersion: 0,
            revisions: [],
          },
          {
            date: new Date('2026-12-05T00:00:00.000Z'),
            value: 67.9,
            semanticVersion: 0,
            revisions: [],
          },
          {
            date: new Date('2026-12-06T00:00:00.000Z'),
            value: 67.8,
            semanticVersion: 1,
            revisions: [{ status: 'WITHDRAWN', value: 67.8 }],
          },
        ]),
      },
      externalHealthSample: { findMany: jest.fn(async () => []) },
      canonicalHealthSession: { findMany: jest.fn(async () => []) },
    };
    const users = {
      bodyMetrics: () => ({
        findMany: jest.fn(async () => [
          { effectiveDate: new Date('2026-12-05T08:00:00.000Z'), value: '67.5' },
          { effectiveDate: new Date('2026-12-09T08:00:00.000Z'), value: '67.2' },
        ]),
      }),
    };
    const service = new HealthDataQueryService(
      { readMetricRows: jest.fn(async () => []) } as never,
      new HealthDataRepository(prisma as never),
      {
        todayYmd: jest.fn(async () => '2026-12-10'),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        resolve: jest.fn(async () => ({
          instant: new Date('2026-12-10T04:00:00.000Z'),
          timezone: 'Asia/Shanghai',
          localDate: '2026-12-10',
        })),
      } as never,
      { getWindow: jest.fn(async () => ({ sessions: [], days: [] })) } as never,
      users as never,
    );

    const history = await service.getBodyWeightHistory('user-1', 30, '2026-12-10');

    expect(history.startDate).toBe('2026-11-11');
    expect(history.endDate).toBe('2026-12-10');
    expect(history.points).toEqual([
      { date: '2026-12-01', value: 68.4, source: 'HEALTH' },
      { date: '2026-12-05', value: 67.5, source: 'MANUAL' },
      { date: '2026-12-09', value: 67.2, source: 'MANUAL' },
    ]);
    expect(history.latestValue).toBe(67.2);
    expect(history.latestDate).toBe('2026-12-09');
  });
});
