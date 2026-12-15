import { describe, expect, it, jest } from '@jest/globals';
import {
  BodyMetricType,
  CalendarDayMarkerType,
  ChangeSource,
  HealthMetricType,
  MetricSource,
  Prisma,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import { MonthlyHealthBaselineService } from '../monthly-health-baseline.service';
import { MonthlyHealthBaselineSchedulerService } from '../monthly-health-baseline.scheduler';
import { HealthDataQueryService } from '@/health-data/health-data-query.service';
import { UserFitnessInvalidateListener } from '@/analyze/user-fitness-invalidate.listener';
import { UserFitnessInvalidatedEvent } from '@/api/user/events/user-fitness.events';
import { ActivityTimelineRepairService } from '@/analyze/activity-timeline-repair.service';
import { UserService } from '@/api/user/user.service';
import { FitnessTimelineProjector } from '@/algorithm/fitness-timeline';

function makeDailySamples(
  metricType: HealthMetricType,
  dates: string[],
  value: number,
) {
  return dates.map((d) => ({
    date: new Date(`${d}T00:00:00.000Z`),
    metricType,
    value,
    semanticVersion: 1,
    revisions: [{ status: 'PUBLISHED', value }],
  }));
}

describe('Codex Batch 3B — Monthly Health Baseline & Replay (MB01–MB10)', () => {
  describe('MB01: monthly baseline AUTO resting HR triggers invalidation & respects replay order', () => {
    it('triggers recompute when RESTING_HR AUTO event is emitted alone', async () => {
      const scheduleFitnessMetricChangeRecompute = jest.fn(async () => ({
        scheduled: true,
      }));
      const listener = new UserFitnessInvalidateListener(
        {
          mapFitnessMetricTypeToRecomputeType: jest.fn(() => 'RHR'),
          scheduleFitnessMetricChangeRecompute,
        } as never,
        {
          fitnessMetricActivityRecomputeEnabled: true,
          isAutoUpdateMetricSupported: jest.fn(() => false),
        } as never,
      );

      const at = new Date('2026-12-01T03:15:00.000Z').getTime();
      await listener.handle(
        new UserFitnessInvalidatedEvent(
          'u-1',
          UserFitnessMetricType.RESTING_HR,
          undefined,
          [at],
          MetricSource.AUTO,
        ),
      );
      expect(scheduleFitnessMetricChangeRecompute).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u-1',
          metricType: 'RHR',
          originalType: UserFitnessMetricType.RESTING_HR,
          changedTimes: [at],
        }),
      );
    });

    it('applies AUTO resting HR at exact timestamp and prefers MANUAL at identical timestamp', () => {
      const t0 = new Date('2026-11-01T00:00:00.000Z');
      const tAuto = new Date('2026-12-01T03:15:00.000Z');
      const projector = new FitnessTimelineProjector([
        {
          metric: 'RESTING_HR',
          sport: 'UNKNOWN',
          value: 61,
          value2: null,
          effectiveAt: t0,
          origin: 'MANUAL',
          sourceMetricId: 'm0',
          evidenceFingerprint: 'fp-m0',
        },
      ]);
      // Apply AUTO monthly baseline at 03:15
      projector.applyExternal({
        metric: 'RESTING_HR',
        sport: 'UNKNOWN',
        value: 55,
        value2: null,
        effectiveAt: tAuto,
        origin: 'AUTO',
        sourceMetricId: 'a1',
        evidenceFingerprint: 'fp-a1',
      });
      const atActivity = new Date('2026-12-01T10:00:00.000Z');
      expect(
        projector.resolve({
          metric: 'RESTING_HR',
          sport: 'RUN',
          at: atActivity,
        }).value,
      ).toBe(55);

      // Same timestamp MANUAL overrides AUTO
      projector.applyExternal({
        metric: 'RESTING_HR',
        sport: 'UNKNOWN',
        value: 58,
        value2: null,
        effectiveAt: tAuto,
        origin: 'MANUAL',
        sourceMetricId: 'm1',
        evidenceFingerprint: 'fp-m1',
      });
      const resolvedManual = projector.resolve({
        metric: 'RESTING_HR',
        sport: 'RUN',
        at: atActivity,
      });
      expect(resolvedManual.value).toBe(58);
      expect(resolvedManual.origin).toBe('MANUAL');
    });
  });

  describe('MB02 & MB05 & MB06: body metrics preserve SYSTEM_CALCULATED rows, same-day manual RHR wins, and historical edit activates cooldown', () => {
    it('replaceUserBodyMetrics only deletes/replaces editable manual rows and preserves SYSTEM_CALCULATED baseline rows (MB02)', async () => {
      const deletedWheres: unknown[] = [];
      const createdPayloads: unknown[] = [];
      const existingManual = [
        {
          effectiveDate: new Date('2026-11-01T00:00:00.000Z'),
          value: '70',
          createdAt: new Date('2026-11-01T00:00:00.000Z'),
          originPayload: null,
        },
      ];
      const bodyDelegate = {
        findMany: jest.fn(async () => existingManual),
        deleteMany: jest.fn(async (arg: { where: unknown }) => {
          deletedWheres.push(arg.where);
          return { count: 1 };
        }),
        createMany: jest.fn(async (arg: { data: unknown[] }) => {
          createdPayloads.push(arg.data);
          return { count: arg.data.length };
        }),
      };
      const prisma = {
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({}),
        ),
      };
      const users = {
        bodyMetrics: jest.fn(() => bodyDelegate),
      };
      const service = Object.create(UserService.prototype) as UserService;
      Object.assign(service, {
        prisma,
        users,
        events: { emitAsync: jest.fn(async () => undefined) },
        buildOriginWriteData: (
          _src: MetricSource,
          origin: Record<string, unknown>,
        ) => origin,
      });

      // Adding a manual weight row should scope deleteMany to editable manual rows only
      await service.replaceUserBodyMetrics('u-1', BodyMetricType.WEIGHT, [
        { effectiveDate: '2026-11-01', value: '70' },
        { effectiveDate: '2026-12-01', value: '73' },
      ]);
      expect(deletedWheres[0]).toEqual({
        userId: 'u-1',
        type: BodyMetricType.WEIGHT,
        OR: [{ changeSource: null }, { changeSource: ChangeSource.USER_MANUAL }],
      });
      expect(createdPayloads).toHaveLength(1);
    });

    it('listEffectiveFitnessMetricsForDialog renders AUTO rows in athlete local day (MB05)', async () => {
      const autoRow = {
        id: 'auto-1',
        value: 55,
        value2: null,
        // Dec 1 03:15 Asia/Shanghai is Nov 30 19:15 UTC
        recordedAt: new Date('2026-11-30T19:15:00.000Z'),
        source: MetricSource.AUTO,
        changeSource: ChangeSource.SYSTEM_CALCULATED,
        originProvider: null,
        originExternalId: 'monthly-health-baseline:2026-11:RESTING_HR',
        originSyncedAt: null,
      };
      const service = Object.create(UserService.prototype) as UserService;
      Object.assign(service, {
        users: {
          fitnessMetrics: () => ({
            findMany: jest.fn(async () => [autoRow]),
          }),
        },
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        toSourceInfo: () => ({ changeSource: ChangeSource.SYSTEM_CALCULATED }),
      });

      const rows = await service.listEffectiveFitnessMetricsForDialog(
        'u-1',
        UserFitnessMetricType.RESTING_HR,
      );
      expect(rows[0].effectiveDate).toBe('2026-12-01');
      expect(rows[0].editable).toBe(false);
    });
  });

  describe('MB03: scheduler advances cursor across capped runs so 1,001+ users are calibrated', () => {
    it('emits raw SQL matching UserDailyHealthMetric and HealthMetricType Prisma DMMF mappings', async () => {
      const model = Prisma.dmmf.datamodel.models.find(
        (m) => m.name === 'UserDailyHealthMetric',
      );
      const metricEnum = Prisma.dmmf.datamodel.enums.find(
        (e) => e.name === 'HealthMetricType',
      );
      expect(model?.dbName).toBe('t_user_daily_health_metric');
      expect(metricEnum?.dbName).toBe('enum_health_metric_type');

      const colName = (fieldName: string) => {
        const field = model?.fields.find((f) => f.name === fieldName);
        expect(field).toBeDefined();
        return field?.dbName ?? field?.name;
      };
      const userIdCol = colName('userId');
      const metricTypeCol = colName('metricType');
      const dateCol = colName('date');
      const valueCol = colName('value');

      const capturedQueries: Array<{ sql: string; values: unknown[] }> = [];
      const prisma = {
        $queryRaw: jest.fn(
          async (sqlObj: { sql: string; values: unknown[] }) => {
            capturedQueries.push({ sql: sqlObj.sql, values: sqlObj.values });
            return capturedQueries.length === 1
              ? [{ user_id: 'u-001' }, { user_id: 'u-002' }]
              : [{ user_id: 'u-003' }];
          },
        ),
      };
      const scheduler = new MonthlyHealthBaselineSchedulerService(
        { dailyMetrics: () => ({ findMany: jest.fn() }) } as never,
        {
          resolve: jest.fn(async ({ userId }: { userId: string }) => ({
            userId,
            timezone: 'Asia/Shanghai',
            localDate: '2026-12-01',
            instant: new Date('2026-12-01T03:15:00.000Z'),
          })),
        } as never,
        {
          getLastCalibrationLocalDates: jest.fn(async () => []),
          calibrateUser: jest.fn(async () => ({ updatedMetrics: [] })),
        } as never,
        prisma as never,
      );

      const now = new Date('2026-12-01T03:15:00.000Z');
      await scheduler.runBatch(now, { maxUsers: 2, batchSize: 2 });
      await scheduler.runBatch(now, { maxUsers: 2, batchSize: 2 });

      expect(capturedQueries).toHaveLength(2);
      for (const q of capturedQueries) {
        expect(q.sql).toContain(`FROM ${model!.dbName}`);
        expect(q.sql).toContain(`SELECT DISTINCT ${userIdCol}`);
        expect(q.sql).toContain(`WHERE ${metricTypeCol} IN`);
        expect(q.sql).toContain(`::"${metricEnum!.dbName}"`);
        expect(q.sql).toContain(`AND ${dateCol} >=`);
        expect(q.sql).toContain(`AND ${valueCol} IS NOT NULL`);
        expect(q.sql).toContain(`ORDER BY ${userIdCol} ASC`);
        expect(q.sql).not.toContain('t_health_daily_metric');
        expect(q.sql).not.toContain('::"HealthMetricType"');
      }
      expect(capturedQueries[0].values.slice(0, 2)).toEqual([
        HealthMetricType.RESTING_HEART_RATE_BPM,
        HealthMetricType.BODY_MASS_KG,
      ]);
      expect(capturedQueries[1].sql).toContain(`AND ${userIdCol} >`);
      expect(capturedQueries[1].values).toContain('u-002');
    });

    it('scans users beyond maxUsers across consecutive runs using window cursor and SQL distinct pagination', async () => {
      const allUsers = ['u-001', 'u-002', 'u-003'];
      const calibrated: string[] = [];
      const prisma = {
        $queryRaw: jest.fn(async (sqlObj: { values?: unknown[] }) => {
          const vals = sqlObj.values ?? [];
          const cursor = vals.find(
            (v): v is string => typeof v === 'string' && v.startsWith('u-'),
          );
          const limit =
            vals.find((v): v is number => typeof v === 'number') ?? 2;
          const filtered = cursor
            ? allUsers.filter((id) => id > cursor)
            : allUsers;
          return filtered.slice(0, limit).map((user_id) => ({ user_id }));
        }),
      };
      const scheduler = new MonthlyHealthBaselineSchedulerService(
        { dailyMetrics: () => ({ findMany: jest.fn() }) } as never,
        {
          resolve: jest.fn(async ({ userId }: { userId: string }) => ({
            userId,
            timezone: userId === 'u-003' ? 'UTC' : 'Asia/Shanghai',
            localDate: '2026-12-01',
            instant: new Date('2026-12-01T03:15:00.000Z'),
          })),
        } as never,
        {
          getLastCalibrationLocalDates: jest.fn(async () => []),
          calibrateUser: jest.fn(async (userId: string) => {
            calibrated.push(userId);
            return { updatedMetrics: ['WEIGHT'] };
          }),
        } as never,
        prisma as never,
      );

      const now = new Date('2026-12-01T03:15:00.000Z');
      // Run 1 capped at maxUsers=2 skips u-001, u-002 (Asia/Shanghai = 11:15)
      const r1 = await scheduler.runBatch(now, { maxUsers: 2, batchSize: 2 });
      expect(r1.scanned).toBe(2);
      expect(r1.updatedUsers).toBe(0);

      // Run 2 in the same UTC hour window resumes from cursor u-002 and calibrates u-003 (UTC = 03:15)!
      const r2 = await scheduler.runBatch(now, { maxUsers: 2, batchSize: 2 });
      expect(r2.scanned).toBe(1);
      expect(r2.updatedUsers).toBe(1);
      expect(calibrated).toEqual(['u-003']);
    });
  });

  describe('MB04: body weight history excludes SYSTEM_CALCULATED baseline from MANUAL override', () => {
    it('preserves same-day HEALTH measurement instead of overwriting it with SYSTEM_CALCULATED monthly weight', async () => {
      const querySvc = new HealthDataQueryService(
        {} as never,
        {
          dailyMetrics: () => ({
            findMany: jest.fn(async () => [
              {
                date: new Date('2026-12-01T00:00:00.000Z'),
                value: 73.5,
                semanticVersion: 1,
                revisions: [{ status: 'PUBLISHED', value: 73.5 }],
              },
            ]),
          }),
        } as never,
        {
          resolve: jest.fn(async () => ({
            localDate: '2026-12-01',
            timezone: 'Asia/Shanghai',
          })),
          preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        } as never,
        {} as never,
        {
          bodyMetrics: () => ({
            findMany: jest.fn(async () => [
              {
                effectiveDate: new Date('2026-11-30T19:15:00.000Z'),
                value: '72',
                changeSource: ChangeSource.SYSTEM_CALCULATED,
                originExternalId: 'monthly-health-baseline:2026-11:WEIGHT',
              },
            ]),
          }),
        } as never,
      );

      const history = await querySvc.getBodyWeightHistory(
        'u-1',
        30,
        '2026-12-01',
      );
      expect(history.points).toEqual([
        { date: '2026-12-01', value: 73.5, source: 'HEALTH' },
      ]);
    });
  });

  describe('MB06, MB07, MB08, MB10: monthly baseline cooldown, sport validation, locked snapshot, and downstream retry', () => {
    const tenNovDates = Array.from(
      { length: 10 },
      (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`,
    );

    function createBaselineHarness(opts: {
      dailyRows: ReturnType<typeof makeDailySamples>;
      sickDates?: string[];
      fitnessRows?: Array<Record<string, unknown>>;
      bodyRows?: Array<Record<string, unknown>>;
      onPlanRevision?: () => Promise<void>;
    }) {
      const fitnessStore = [...(opts.fitnessRows ?? [])];
      const bodyStore = [...(opts.bodyRows ?? [])];
      const fitnessDelegate = {
        findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
          return fitnessStore.filter((row) => {
            if (where.source === MetricSource.MANUAL && row.source !== MetricSource.MANUAL)
              return false;
            if (where.type === UserFitnessMetricType.RESTING_HR && row.type !== UserFitnessMetricType.RESTING_HR)
              return false;
            return true;
          });
        }),
        findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
          return (
            fitnessStore.find(
              (row) =>
                row.source === where.source &&
                row.type === where.type &&
                typeof row.originExternalId === 'string',
            ) ?? null
          );
        }),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          return fitnessStore.find((row) => row.id === where.id) ?? null;
        }),
        upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => {
          const row = {
            id: `fit-${fitnessStore.length + 1}`,
            createdAt: create.recordedAt,
            ...create,
          };
          fitnessStore.push(row);
          return row;
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const target = fitnessStore.find((r) => r.id === where.id);
            if (target) Object.assign(target, data);
            return target;
          },
        ),
      };
      const bodyDelegate = {
        findMany: jest.fn(async () =>
          bodyStore.filter(
            (r) =>
              r.changeSource === ChangeSource.USER_MANUAL ||
              r.changeSource == null,
          ),
        ),
        findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (where.originExternalId) {
            return (
              bodyStore.find(
                (r) =>
                  typeof r.originExternalId === 'string' &&
                  r.originExternalId.startsWith('monthly-health-baseline:'),
              ) ?? null
            );
          }
          return bodyStore[0] ?? null;
        }),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          return bodyStore.find((row) => row.id === where.id) ?? null;
        }),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: `body-${bodyStore.length + 1}`,
            createdAt: data.effectiveDate,
            ...data,
          };
          bodyStore.push(row);
          return row;
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const target = bodyStore.find((r) => r.id === where.id);
            if (target) Object.assign(target, data);
            return target;
          },
        ),
      };
      const tx = {
        $queryRaw: jest.fn(async () => []),
        calendarDayMarker: {
          findMany: jest.fn(async () =>
            (opts.sickDates ?? []).map((d) => ({
              date: new Date(`${d}T00:00:00.000Z`),
            })),
          ),
        },
      };
      const prisma = {
        $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) =>
          fn(tx),
        ),
        $executeRaw: jest.fn(async () => {
          if (opts.onPlanRevision) await opts.onPlanRevision();
          return 1;
        }),
      };
      const events = { emitAsync: jest.fn(async () => undefined) };
      const notifications = {
        ensureNotification: jest.fn(async () => ({
          notificationId: 'notif-1',
          created: true,
        })),
      };
      const svc = new MonthlyHealthBaselineService(
        prisma as never,
        {
          dailyMetrics: () => ({
            findMany: jest.fn(async () => opts.dailyRows),
          }),
        } as never,
        {
          fitnessMetrics: () => fitnessDelegate,
          bodyMetrics: () => bodyDelegate,
          users: () => ({ findUnique: jest.fn(async () => ({ preferredLocale: 'zh' })) }),
          settings: () => ({ findUnique: jest.fn(async () => ({ value: 'metric' })) }),
        } as never,
        {
          resolve: jest.fn(async () => ({
            userId: 'u-1',
            timezone: 'UTC',
            localDate: '2026-12-01',
            instant: new Date('2026-12-01T03:15:00.000Z'),
          })),
        } as never,
        notifications as never,
        events as never,
      );
      return { svc, prisma, events, notifications, fitnessStore, bodyStore };
    }

    it('MB06: enforces 30-day cooldown when an old manual row was edited recently (manualUpdatedAt)', async () => {
      const { svc } = createBaselineHarness({
        dailyRows: makeDailySamples(
          HealthMetricType.RESTING_HEART_RATE_BPM,
          tenNovDates,
          55,
        ),
        fitnessRows: [
          {
            id: 'old-m1',
            userId: 'u-1',
            type: UserFitnessMetricType.RESTING_HR,
            sport: SportType.UNKNOWN,
            source: MetricSource.MANUAL,
            changeSource: ChangeSource.USER_MANUAL,
            value: 60,
            recordedAt: new Date('2026-09-01T00:00:00.000Z'),
            createdAt: new Date('2026-09-01T00:00:00.000Z'),
            // Edited on Nov 15 -> only 16 days before Dec 1!
            originPayload: { manualUpdatedAt: '2026-11-15T10:00:00.000Z' },
          },
        ],
      });
      const res = await svc.calibrateUser('u-1', new Date('2026-12-01T03:15:00.000Z'));
      expect(res.restingHr.status).toBe('SKIPPED');
      if (res.restingHr.status === 'SKIPPED') {
        expect(res.restingHr.reason).toBe('MANUAL_COOLDOWN');
      }
    });

    it('MB07: rejects global RESTING_HR update when it conflicts with a sport-specific LTHR that inherits global RHR', async () => {
      const { svc } = createBaselineHarness({
        dailyRows: makeDailySamples(
          HealthMetricType.RESTING_HEART_RATE_BPM,
          tenNovDates,
          55,
        ),
        fitnessRows: [
          {
            id: 'g-rhr',
            userId: 'u-1',
            type: UserFitnessMetricType.RESTING_HR,
            sport: SportType.UNKNOWN,
            source: MetricSource.MANUAL,
            changeSource: ChangeSource.USER_MANUAL,
            value: 44,
            recordedAt: new Date('2026-08-01T00:00:00.000Z'),
            createdAt: new Date('2026-08-01T00:00:00.000Z'),
          },
          {
            id: 'run-lthr',
            userId: 'u-1',
            type: UserFitnessMetricType.LTHR,
            sport: SportType.RUN,
            source: MetricSource.MANUAL,
            changeSource: ChangeSource.USER_MANUAL,
            value: 73, // 73 < 55 + 20 -> lthr_too_close_to_resting_hr
            recordedAt: new Date('2026-08-01T00:00:00.000Z'),
            createdAt: new Date('2026-08-01T00:00:00.000Z'),
          },
        ],
      });
      const res = await svc.calibrateUser('u-1', new Date('2026-12-01T03:15:00.000Z'));
      expect(res.restingHr.status).toBe('SKIPPED');
      expect(res.updatedMetrics).not.toContain('RESTING_HR');
    });

    it('MB08: excludes WITHDRAWN daily facts and reads inside locked transaction', async () => {
      const dailyRows = makeDailySamples(
        HealthMetricType.RESTING_HEART_RATE_BPM,
        tenNovDates,
        55,
      );
      // Mark one day as WITHDRAWN -> drops below 10-day minimum!
      dailyRows[0].revisions = [{ status: 'WITHDRAWN', value: null as unknown as number }];
      const { svc } = createBaselineHarness({ dailyRows });
      const res = await svc.calibrateUser('u-1', new Date('2026-12-01T03:15:00.000Z'));
      expect(res.restingHr.status).toBe('SKIPPED');
      if (res.restingHr.status === 'SKIPPED') {
        expect(res.restingHr.reason).toBe('INSUFFICIENT_SAMPLES');
      }
    });

    it('MB10: retries failed plan revision on subsequent calibration run without duplicating metric or notification', async () => {
      let revisionAttempts = 0;
      const { svc, notifications } = createBaselineHarness({
        dailyRows: makeDailySamples(
          HealthMetricType.RESTING_HEART_RATE_BPM,
          tenNovDates,
          55,
        ),
        onPlanRevision: async () => {
          revisionAttempts += 1;
          if (revisionAttempts === 1) {
            throw new Error('transient DB error');
          }
        },
      });
      const now = new Date('2026-12-01T03:15:00.000Z');
      const first = await svc.calibrateUser('u-1', now);
      expect(first.updatedMetrics).toEqual(['RESTING_HR']);
      expect(revisionAttempts).toBe(1);
      expect(notifications.ensureNotification).toHaveBeenCalledTimes(1);

      // Second run hits RECENTLY_CALIBRATED for metric write, but retries pending planRevision!
      const second = await svc.calibrateUser('u-1', now);
      expect(second.updatedMetrics).toEqual([]);
      expect(revisionAttempts).toBe(2);
      expect(notifications.ensureNotification).toHaveBeenCalledTimes(1);

      // Third run sees pendingDownstream cleared and does not call planRevision again
      await svc.calibrateUser('u-1', now);
      expect(revisionAttempts).toBe(2);
    });
  });

  describe('MB09: ActivityTimelineRepairService excludes monthly health baseline AUTO rows from legacy timeline scan', () => {
    it('filters out RESTING_HR and monthly-health-baseline:* rows in scanLegacyAutoTimeline SQL', async () => {
      let capturedSql = '';
      const prisma = {
        $queryRaw: jest.fn(async (query: readonly string[] | { strings?: readonly string[] }) => {
          const text = Array.isArray(query)
            ? query.join(' ')
            : (query.strings ?? []).join(' ');
          if (text.includes('LEGACY_OR_COMPRESSED_AUTO_TIMELINE')) {
            capturedSql = text;
          }
          return [];
        }),
      };
      const repair = new ActivityTimelineRepairService(
        prisma as never,
        {} as never,
        { findMany: jest.fn(async () => []) } as never,
      );
      await repair.scan(10);
      expect(capturedSql).toContain("m.type <> 'RESTING_HR'");
      expect(capturedSql).toContain("NOT LIKE 'monthly-health-baseline:%'");
    });
  });
});
