import { describe, expect, it, jest } from '@jest/globals';
import {
  BodyMetricType,
  CalendarDayMarkerType,
  ChangeSource,
  HealthMetricType,
  MetricSource,
  NotificationKind,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import {
  USER_FITNESS_CONTEXT_CHANGED_EVENT,
  USER_FITNESS_INVALIDATED_EVENT,
} from '@/api/user/events/user-fitness.events';
import { addCalendarDays } from '../monthly-health-baseline.algorithm';
import { MonthlyHealthBaselineSchedulerService } from '../monthly-health-baseline.scheduler';
import { MonthlyHealthBaselineService } from '../monthly-health-baseline.service';

type StoredFitnessRow = {
  id: string;
  userId: string;
  type: UserFitnessMetricType;
  sport: SportType;
  source: MetricSource;
  value: number;
  recordedAt: Date;
  createdAt: Date;
  changeSource: ChangeSource | null;
  originProvider: string | null;
  originExternalId: string | null;
  originChecksum: string | null;
  originPayload: unknown;
};

type StoredBodyRow = {
  id: string;
  userId: string;
  type: BodyMetricType;
  value: string;
  effectiveDate: Date;
  createdAt: Date;
  changeSource: ChangeSource | null;
  originProvider: string | null;
  originExternalId: string | null;
  originChecksum: string | null;
  originPayload: unknown;
};

function createHarness(options?: {
  timezone?: string;
  preferredLocale?: string;
  unitSystem?: string;
  dailyRows?: Array<{
    date: Date;
    metricType: HealthMetricType;
    value: number;
  }>;
  sickDates?: string[];
  fitnessRows?: StoredFitnessRow[];
  bodyRows?: StoredBodyRow[];
}) {
  const fitnessStore: StoredFitnessRow[] = [...(options?.fitnessRows ?? [])];
  const bodyStore: StoredBodyRow[] = [...(options?.bodyRows ?? [])];
  const notificationsSent: Array<Record<string, unknown>> = [];
  const emittedEvents: Array<{ name: string; payload: unknown }> = [];
  const lockCalls: unknown[] = [];

  const filterFitness = (where: any): StoredFitnessRow[] => {
    return fitnessStore.filter((row) => {
      if (where?.userId && row.userId !== where.userId) return false;
      if (where?.type) {
        if (typeof where.type === 'string' && row.type !== where.type)
          return false;
        if (where.type.in && !where.type.in.includes(row.type)) return false;
      }
      if (where?.sport && row.sport !== where.sport) return false;
      if (where?.source) {
        if (typeof where.source === 'string' && row.source !== where.source)
          return false;
        if (where.source.in && !where.source.in.includes(row.source))
          return false;
      }
      if (where?.originExternalId?.startsWith) {
        if (
          !row.originExternalId?.startsWith(where.originExternalId.startsWith)
        ) {
          return false;
        }
      }
      if (where?.OR) {
        const matched = where.OR.some((clause: any) => {
          if (
            'changeSource' in clause &&
            row.changeSource !== clause.changeSource
          ) {
            return false;
          }
          if (
            'originProvider' in clause &&
            row.originProvider !== clause.originProvider
          ) {
            return false;
          }
          return true;
        });
        if (!matched) return false;
      }
      if (where?.NOT) {
        const notClauses = Array.isArray(where.NOT) ? where.NOT : [where.NOT];
        for (const clause of notClauses) {
          if (
            clause.source === row.source &&
            clause.changeSource === row.changeSource
          ) {
            return false;
          }
        }
      }
      return true;
    });
  };

  const sortByDateDesc = <T extends { createdAt: Date }>(
    rows: T[],
    getDate: (row: T) => Date,
  ) =>
    [...rows].sort(
      (a, b) =>
        getDate(b).getTime() - getDate(a).getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );

  const filterBody = (where: any): StoredBodyRow[] => {
    return bodyStore.filter((row) => {
      if (where?.userId && row.userId !== where.userId) return false;
      if (where?.type && row.type !== where.type) return false;
      if (where?.changeSource && row.changeSource !== where.changeSource)
        return false;
      if (where?.originExternalId?.startsWith) {
        if (
          !row.originExternalId?.startsWith(where.originExternalId.startsWith)
        ) {
          return false;
        }
      }
      return true;
    });
  };

  const fitnessMetricsDelegate = {
    findMany: jest.fn(async ({ where }: any) =>
      sortByDateDesc(filterFitness(where), (row) => row.recordedAt),
    ),
    findFirst: jest.fn(async ({ where }: any) => {
      const sorted = sortByDateDesc(
        filterFitness(where),
        (row) => row.recordedAt,
      );
      return sorted[0] ?? null;
    }),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const key = where.userId_type_source_sport_recordedAt;
      const existing = fitnessStore.find(
        (row) =>
          row.userId === key.userId &&
          row.type === key.type &&
          row.source === key.source &&
          row.sport === key.sport &&
          row.recordedAt.getTime() === key.recordedAt.getTime(),
      );
      if (existing) {
        Object.assign(existing, update);
        return existing;
      }
      const created: StoredFitnessRow = {
        id: `fit-${fitnessStore.length + 1}`,
        createdAt: create.recordedAt,
        ...create,
      };
      fitnessStore.push(created);
      return created;
    }),
  };

  const bodyMetricsDelegate = {
    findFirst: jest.fn(async ({ where }: any) => {
      const sorted = sortByDateDesc(
        filterBody(where),
        (row) => row.effectiveDate,
      );
      return sorted[0] ?? null;
    }),
    create: jest.fn(async ({ data }: any) => {
      const created: StoredBodyRow = {
        id: `body-${bodyStore.length + 1}`,
        createdAt: data.effectiveDate,
        ...data,
      };
      bodyStore.push(created);
      return created;
    }),
  };

  const txMock: any = {
    $queryRaw: jest.fn(async (...args: unknown[]) => {
      lockCalls.push(args);
      return [];
    }),
    userFitnessMetric: fitnessMetricsDelegate,
    userBodyMetric: bodyMetricsDelegate,
  };

  const prismaMock: any = {
    $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) =>
      fn(txMock),
    ),
    calendarDayMarker: {
      findMany: jest.fn(async ({ where }: any) => {
        expect(where.type).toBe(CalendarDayMarkerType.SICK);
        return (options?.sickDates ?? []).map((d) => ({
          date: new Date(`${d}T00:00:00.000Z`),
        }));
      }),
    },
    planWorkoutChangeRevision: {
      upsert: jest.fn(async () => ({ id: 'rev-1' })),
    },
  };

  const healthRepoMock: any = {
    dailyMetrics: () => ({
      findMany: jest.fn(async () => options?.dailyRows ?? []),
    }),
  };

  const usersMock: any = {
    fitnessMetrics: () => fitnessMetricsDelegate,
    bodyMetrics: () => bodyMetricsDelegate,
    users: () => ({
      findUnique: jest.fn(async () => ({
        preferredLocale: options?.preferredLocale ?? 'zh',
      })),
    }),
    settings: () => ({
      findUnique: jest.fn(async () =>
        options?.unitSystem ? { value: options.unitSystem } : null,
      ),
    }),
  };

  const athleteClockMock: any = {
    resolve: jest.fn(async ({ instant }: { instant?: Date }) => {
      const target = instant ?? new Date('2026-05-01T03:15:00.000Z');
      return {
        instant: target,
        timezone: options?.timezone ?? 'Asia/Shanghai',
        localDate: '2026-05-01',
      };
    }),
  };

  const notificationsMock: any = {
    ensureNotification: jest.fn(async (args: Record<string, unknown>) => {
      const existingIndex = notificationsSent.findIndex(
        (item) =>
          item.userId === args.userId &&
          item.kind === args.kind &&
          item.dedupeKey === args.dedupeKey,
      );
      if (existingIndex >= 0) {
        return { notificationId: `notif-${existingIndex + 1}`, created: false };
      }
      notificationsSent.push(args);
      return {
        notificationId: `notif-${notificationsSent.length}`,
        created: true,
      };
    }),
  };

  const eventsMock: any = {
    emitAsync: jest.fn(async (name: string, payload: unknown) => {
      emittedEvents.push({ name, payload });
      return [];
    }),
  };

  const service = new MonthlyHealthBaselineService(
    prismaMock,
    healthRepoMock,
    usersMock,
    athleteClockMock,
    notificationsMock,
    eventsMock,
  );

  return {
    service,
    fitnessStore,
    bodyStore,
    notificationsSent,
    emittedEvents,
    lockCalls,
    prismaMock,
    notificationsMock,
    fitnessMetricsDelegate,
    bodyMetricsDelegate,
  };
}

function buildDailyHealthRows(args: {
  rhrValues?: number[];
  weightValues?: number[];
  startDate?: string;
}) {
  const start = args.startDate ?? '2026-04-02';
  const rows: Array<{
    date: Date;
    metricType: HealthMetricType;
    value: number;
  }> = [];
  (args.rhrValues ?? []).forEach((value, idx) => {
    rows.push({
      date: new Date(`${addCalendarDays(start, idx)}T00:00:00.000Z`),
      metricType: HealthMetricType.RESTING_HEART_RATE_BPM,
      value,
    });
  });
  (args.weightValues ?? []).forEach((value, idx) => {
    rows.push({
      date: new Date(`${addCalendarDays(start, idx * 3)}T00:00:00.000Z`),
      metricType: HealthMetricType.BODY_MASS_KG,
      value,
    });
  });
  return rows;
}

describe('MonthlyHealthBaselineService', () => {
  it('updates both RESTING_HR and WEIGHT atomically, merges into 1 notification, and is idempotent on same-month rerun', async () => {
    const harness = createHarness({
      preferredLocale: 'zh',
      unitSystem: 'METRIC',
      dailyRows: buildDailyHealthRows({
        rhrValues: [49, 49, 50, 48, 49, 49, 50, 49, 48, 49, 85], // 1 outlier rejected -> 49
        weightValues: [67.2, 67.3, 67.1, 67.2, 95.0, 67.2], // 1 outlier rejected -> 67.2
      }),
      fitnessRows: [
        {
          id: 'fit-rhr-old',
          userId: 'user-1',
          type: UserFitnessMetricType.RESTING_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          value: 52,
          recordedAt: new Date('2026-02-01T00:00:00.000Z'),
          createdAt: new Date('2026-02-01T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
        {
          id: 'fit-maxhr',
          userId: 'user-1',
          type: UserFitnessMetricType.MAX_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          value: 190,
          recordedAt: new Date('2026-01-01T00:00:00.000Z'),
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
      bodyRows: [
        {
          id: 'body-weight-old',
          userId: 'user-1',
          type: BodyMetricType.WEIGHT,
          value: '68.5',
          effectiveDate: new Date('2026-02-01T00:00:00.000Z'),
          createdAt: new Date('2026-02-01T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
    });

    const first = await harness.service.calibrateUser(
      'user-1',
      new Date('2026-05-01T00:00:00.000Z'),
    );

    expect(first.updatedMetrics).toEqual(['RESTING_HR', 'WEIGHT']);
    expect(first.notificationCreated).toBe(true);
    expect(harness.lockCalls).toHaveLength(1);
    expect(harness.lockCalls[0]).toContain('fitness:user-1');

    // Persisted fitness row uses AUTO + SYSTEM_CALCULATED + non-midnight timestamp.
    const savedRhr = harness.fitnessStore.find(
      (row) =>
        row.originExternalId === 'monthly-health-baseline:2026-05:RESTING_HR',
    );
    expect(savedRhr).toBeDefined();
    expect(savedRhr?.value).toBe(49);
    expect(savedRhr?.source).toBe(MetricSource.AUTO);
    expect(savedRhr?.changeSource).toBe(ChangeSource.SYSTEM_CALCULATED);
    expect(savedRhr?.recordedAt.toISOString()).toBe('2026-05-01T00:00:01.000Z');

    // Persisted body weight row uses SYSTEM_CALCULATED + originExternalId.
    const savedWeight = harness.bodyStore.find(
      (row) =>
        row.originExternalId === 'monthly-health-baseline:2026-05:WEIGHT',
    );
    expect(savedWeight).toBeDefined();
    expect(savedWeight?.value).toBe('67.2');
    expect(savedWeight?.changeSource).toBe(ChangeSource.SYSTEM_CALCULATED);

    // Merged into a single notification.
    expect(harness.notificationsSent).toHaveLength(1);
    expect(harness.notificationsSent[0]).toMatchObject({
      userId: 'user-1',
      kind: NotificationKind.FITNESS_ASSESSMENT,
      dedupeKey: 'monthly-health-baseline:2026-05:RESTING_HR+WEIGHT',
      title: '月度基准已自动更新',
    });
    expect(String(harness.notificationsSent[0].bodyMarkdown)).toContain(
      '静息心率 52 → 49 bpm',
    );
    expect(String(harness.notificationsSent[0].bodyMarkdown)).toContain(
      '体重 68.5 → 67.2 kg',
    );

    // Emitted both context events.
    expect(harness.emittedEvents.map((e) => e.name)).toEqual([
      USER_FITNESS_INVALIDATED_EVENT,
      USER_FITNESS_CONTEXT_CHANGED_EVENT,
    ]);

    // Same-month re-run is 100% idempotent: no additional writes or notifications.
    const second = await harness.service.calibrateUser(
      'user-1',
      new Date('2026-05-01T04:00:00.000Z'),
    );
    expect(second.updatedMetrics).toEqual([]);
    expect(second.restingHr).toMatchObject({
      status: 'SKIPPED',
      reason: 'RECENTLY_CALIBRATED',
    });
    expect(second.weight).toMatchObject({
      status: 'SKIPPED',
      reason: 'RECENTLY_CALIBRATED',
    });
    expect(harness.notificationsSent).toHaveLength(1);
    expect(harness.fitnessMetricsDelegate.upsert).toHaveBeenCalledTimes(1);
    expect(harness.bodyMetricsDelegate.create).toHaveBeenCalledTimes(1);
  });

  it('sends a single-metric notification when only RESTING_HR updates and respects manual cooldown on WEIGHT', async () => {
    const harness = createHarness({
      preferredLocale: 'en',
      dailyRows: buildDailyHealthRows({
        rhrValues: Array(12).fill(48),
        weightValues: [65.0, 65.0, 65.0, 65.0],
      }),
      fitnessRows: [
        {
          id: 'fit-rhr-old',
          userId: 'user-2',
          type: UserFitnessMetricType.RESTING_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          value: 52,
          recordedAt: new Date('2026-01-15T00:00:00.000Z'),
          createdAt: new Date('2026-01-15T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
      bodyRows: [
        {
          id: 'body-weight-recent-manual',
          userId: 'user-2',
          type: BodyMetricType.WEIGHT,
          value: '68.0',
          effectiveDate: new Date('2026-04-20T00:00:00.000Z'),
          createdAt: new Date('2026-04-20T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
    });

    const result = await harness.service.calibrateUser(
      'user-2',
      new Date('2026-05-01T03:15:00.000Z'),
    );

    expect(result.updatedMetrics).toEqual(['RESTING_HR']);
    expect(result.weight).toMatchObject({
      status: 'SKIPPED',
      reason: 'MANUAL_COOLDOWN',
    });
    expect(harness.bodyMetricsDelegate.create).not.toHaveBeenCalled();
    expect(harness.notificationsSent).toHaveLength(1);
    expect(harness.notificationsSent[0]).toMatchObject({
      dedupeKey: 'monthly-health-baseline:2026-05:RESTING_HR',
      title: 'Monthly baseline updated',
    });
    expect(String(harness.notificationsSent[0].bodyMarkdown)).toContain(
      'Resting HR 52 → 48 bpm',
    );
    expect(String(harness.notificationsSent[0].bodyMarkdown)).not.toContain(
      'Weight',
    );
    expect(harness.emittedEvents.map((e) => e.name)).toEqual([
      USER_FITNESS_INVALIDATED_EVENT,
    ]);
  });

  it('excludes SICK calendar day markers from RESTING_HR while still calibrating WEIGHT', async () => {
    const sickDates = ['2026-04-02', '2026-04-03', '2026-04-04'];
    const harness = createHarness({
      preferredLocale: 'en',
      unitSystem: 'IMPERIAL',
      sickDates,
      dailyRows: buildDailyHealthRows({
        rhrValues: [75, 76, 78, 49, 49, 49, 49, 49, 49, 49, 49, 49], // 3 sick + 9 healthy -> insufficient
        weightValues: [68.0, 68.0, 68.0, 68.0],
      }),
      bodyRows: [
        {
          id: 'body-weight-old',
          userId: 'user-3',
          type: BodyMetricType.WEIGHT,
          value: '70.0',
          effectiveDate: new Date('2026-02-01T00:00:00.000Z'),
          createdAt: new Date('2026-02-01T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
    });

    const result = await harness.service.calibrateUser(
      'user-3',
      new Date('2026-05-01T03:15:00.000Z'),
    );

    expect(result.restingHr).toMatchObject({
      status: 'SKIPPED',
      reason: 'INSUFFICIENT_SAMPLES',
      sampleCount: 9,
      illnessExcludedCount: 3,
    });
    expect(result.updatedMetrics).toEqual(['WEIGHT']);
    expect(String(harness.notificationsSent[0].bodyMarkdown)).toContain(
      '154.3 → 149.9 lb',
    );
  });
  it('respects 30-day manual cooldown on RESTING_HR and skips writing or notifying when neither metric updates', async () => {
    const harness = createHarness({
      preferredLocale: 'zh',
      dailyRows: buildDailyHealthRows({
        rhrValues: Array(12).fill(48),
        weightValues: [68.3, 68.3, 68.3, 68.3], // within 0.5 kg deadband of 68.5
      }),
      fitnessRows: [
        {
          id: 'fit-rhr-recent-manual',
          userId: 'user-4',
          type: UserFitnessMetricType.RESTING_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          value: 52,
          recordedAt: new Date('2026-04-15T00:00:00.000Z'),
          createdAt: new Date('2026-04-15T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
      bodyRows: [
        {
          id: 'body-weight-old',
          userId: 'user-4',
          type: BodyMetricType.WEIGHT,
          value: '68.5',
          effectiveDate: new Date('2026-02-01T00:00:00.000Z'),
          createdAt: new Date('2026-02-01T00:00:00.000Z'),
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originChecksum: null,
          originPayload: null,
        },
      ],
    });

    const result = await harness.service.calibrateUser(
      'user-4',
      new Date('2026-05-01T03:15:00.000Z'),
    );

    expect(result.updatedMetrics).toEqual([]);
    expect(result.restingHr).toMatchObject({
      status: 'SKIPPED',
      reason: 'MANUAL_COOLDOWN',
    });
    expect(result.weight).toMatchObject({
      status: 'SKIPPED',
      reason: 'WITHIN_DEADBAND',
    });
    expect(harness.notificationsSent).toHaveLength(0);
    expect(harness.emittedEvents).toHaveLength(0);
  });
});

describe('MonthlyHealthBaselineSchedulerService', () => {
  it('filters by user local hour and isolates per-user failures across batches', async () => {
    const pages: Array<Array<{ userId: string }>> = [
      [{ userId: 'u-fail' }, { userId: 'u-wrong-hour' }],
      [{ userId: 'u-ok' }],
    ];
    let pageIndex = 0;

    const healthRepo: any = {
      dailyMetrics: () => ({
        findMany: jest.fn(async () => pages[pageIndex++] ?? []),
      }),
    };

    // 2026-04-30T19:15:00Z is 2026-05-01 03:15 in Asia/Shanghai,
    // and 2026-04-30 15:15 in America/New_York.
    const instant = new Date('2026-04-30T19:15:00.000Z');

    const athleteClock: any = {
      resolve: jest.fn(async ({ userId }: { userId: string }) => {
        if (userId === 'u-wrong-hour') {
          return {
            instant,
            timezone: 'America/New_York',
            localDate: '2026-04-30',
          };
        }
        return {
          instant,
          timezone: 'Asia/Shanghai',
          localDate: '2026-05-01',
        };
      }),
    };

    const baselineService: any = {
      getLastCalibrationLocalDates: jest.fn(async () => []),
      calibrateUser: jest.fn(async (userId: string) => {
        if (userId === 'u-fail') {
          throw new Error('simulated db error');
        }
        return {
          userId,
          updatedMetrics: ['RESTING_HR'],
        };
      }),
    };

    const scheduler = new MonthlyHealthBaselineSchedulerService(
      healthRepo,
      athleteClock,
      baselineService,
    );

    const summary = await scheduler.runBatch(instant, {
      targetLocalHour: 3,
      batchSize: 2,
      maxUsers: 10,
    });

    expect(summary).toEqual({
      scanned: 3,
      due: 2,
      updatedUsers: 1,
      skipped: 1,
      failed: 1,
    });
    expect(baselineService.calibrateUser).toHaveBeenCalledTimes(2);
    expect(baselineService.calibrateUser).toHaveBeenCalledWith(
      'u-fail',
      instant,
    );
    expect(baselineService.calibrateUser).toHaveBeenCalledWith('u-ok', instant);
  });

  it('honors MONTHLY_HEALTH_BASELINE_SYNC_ENABLED toggle safely', () => {
    const previous = process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED;
    const scheduler = new MonthlyHealthBaselineSchedulerService(
      {} as any,
      {} as any,
      {} as any,
    );
    try {
      delete process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED;
      // Default in NODE_ENV=test is false so tests stay hermetic.
      expect(scheduler.isEnabled()).toBe(false);

      process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED = 'true';
      expect(scheduler.isEnabled()).toBe(true);

      process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED = 'false';
      expect(scheduler.isEnabled()).toBe(false);
    } finally {
      if (previous === undefined) {
        delete process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED;
      } else {
        process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED = previous;
      }
    }
  });

  it('starts and cleanly stops its CronJob on module lifecycle when enabled', () => {
    const previous = process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED;
    const scheduler = new MonthlyHealthBaselineSchedulerService(
      {} as any,
      {} as any,
      {} as any,
    );
    jest.useFakeTimers();
    try {
      process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED = 'true';
      const logger = (
        scheduler as unknown as { logger: { log: (...args: unknown[]) => void } }
      ).logger;
      const logSpy = jest.spyOn(logger, 'log').mockImplementation(() => {});
      const before = jest.getTimerCount();
      scheduler.onModuleInit();
      expect(jest.getTimerCount()).toBe(before + 1);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('[MonthlyBaseline] Scheduler started'),
      );
      scheduler.onModuleDestroy();
      expect(jest.getTimerCount()).toBe(before);
      logSpy.mockRestore();
    } finally {
      scheduler.onModuleDestroy();
      jest.useRealTimers();
      if (previous === undefined) {
        delete process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED;
      } else {
        process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED = previous;
      }
    }
  });

  it('emits a low-noise daily UTC 00:15 heartbeat log on idle batches without altering due behavior', async () => {
    const healthRepo: any = {
      dailyMetrics: () => ({
        findMany: jest.fn(async () => [{ userId: 'u-1' }, { userId: 'u-2' }]),
      }),
    };
    const athleteClock: any = {
      resolve: jest.fn(async () => ({
        timezone: 'Asia/Shanghai',
        localDate: '2026-12-17',
      })),
    };
    const baselineService: any = {
      getLastCalibrationLocalDates: jest.fn(async () => []),
      calibrateUser: jest.fn(),
    };
    const scheduler = new MonthlyHealthBaselineSchedulerService(
      healthRepo,
      athleteClock,
      baselineService,
    );
    const logger = (
      scheduler as unknown as {
        logger: {
          log: (...args: unknown[]) => void;
          debug: (...args: unknown[]) => void;
        };
      }
    ).logger;
    const logSpy = jest.spyOn(logger, 'log').mockImplementation(() => {});
    const debugSpy = jest.spyOn(logger, 'debug').mockImplementation(() => {});

    // Non-00 UTC hour: idle batch stays debug-only
    const nonMidnight = await scheduler.runBatch(
      new Date('2026-12-17T05:15:00.000Z'),
      { targetLocalHour: 3 },
    );
    expect(nonMidnight).toEqual({
      scanned: 2,
      due: 0,
      updatedUsers: 0,
      skipped: 2,
      failed: 0,
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(debugSpy).toHaveBeenCalledWith(
      '[MonthlyBaseline] Batch idle scanned=2 due=0 skipped=2 failed=0',
    );

    // UTC 00:15: emits one daily heartbeat log
    const heartbeat = await scheduler.runBatch(
      new Date('2026-12-17T00:15:00.000Z'),
      { targetLocalHour: 3 },
    );
    expect(heartbeat).toEqual({
      scanned: 2,
      due: 0,
      updatedUsers: 0,
      skipped: 2,
      failed: 0,
    });
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(
      '[MonthlyBaseline] Daily heartbeat scanned=2 due=0 skipped=2 failed=0',
    );

    // Repeat call within the same UTC day does not duplicate the heartbeat
    await scheduler.runBatch(new Date('2026-12-17T00:30:00.000Z'), {
      targetLocalHour: 3,
    });
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(baselineService.calibrateUser).not.toHaveBeenCalled();
  });
});
