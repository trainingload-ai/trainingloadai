import { describe, expect, it, jest } from '@jest/globals';
import {
  BodyMetricType,
  ChangeSource,
  MetricSource,
  SportType,
  ThirdPartyProvider,
  UserFitnessMetricType,
} from '@prisma/client';
import { UserService } from '../user.service';
import { UserQueryService } from '../user-query.service';
import { UserIdentityRepository } from '../persistence/user-identity.repository';

function createDialogUserService(args: {
  rows: Array<Record<string, unknown>>;
  timezone?: string | null;
}) {
  const findMany = jest.fn(async () => args.rows);
  const service = Object.create(UserService.prototype) as UserService;
  Object.assign(service, {
    users: {
      fitnessMetrics: () => ({ findMany }),
    },
    getPreferredTimezone: jest.fn(async () => args.timezone ?? 'UTC'),
  });
  return { service, findMany };
}

describe('UserService.listEffectiveFitnessMetricsForDialog ordering and sourceInfo', () => {
  it('places MANUAL strictly ahead of AUTO when recordedAt is identical, regardless of DB return order', async () => {
    const sameInstant = new Date('2026-12-15T00:00:00.000Z');
    const { service, findMany } = createDialogUserService({
      rows: [
        {
          id: 'auto-same-day',
          value: 52,
          value2: null,
          recordedAt: sameInstant,
          createdAt: new Date('2026-12-15T12:00:00.000Z'),
          source: MetricSource.AUTO,
          changeSource: null,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
        {
          id: 'manual-same-day',
          value: 60,
          value2: null,
          recordedAt: sameInstant,
          createdAt: new Date('2026-12-15T08:00:00.000Z'),
          source: MetricSource.MANUAL,
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
      ],
    });

    const result = await service.listEffectiveFitnessMetricsForDialog(
      'user-1',
      UserFitnessMetricType.RESTING_HR,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { recordedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
      }),
    );
    expect(result.map((row) => [row.id, row.source, row.value])).toEqual([
      ['manual-same-day', MetricSource.MANUAL, 60],
      ['auto-same-day', MetricSource.AUTO, 52],
    ]);
  });

  it('orders same-day same-source rows deterministically by createdAt desc then id desc', async () => {
    const sameInstant = new Date('2026-12-15T00:00:00.000Z');
    const createdAtSame = new Date('2026-12-15T10:00:00.000Z');
    const { service } = createDialogUserService({
      rows: [
        {
          id: 'row-a',
          value: 55,
          value2: null,
          recordedAt: sameInstant,
          createdAt: createdAtSame,
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
        {
          id: 'row-b',
          value: 56,
          value2: null,
          recordedAt: sameInstant,
          createdAt: createdAtSame,
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
        {
          id: 'row-c',
          value: 57,
          value2: null,
          recordedAt: sameInstant,
          createdAt: new Date('2026-12-15T11:00:00.000Z'),
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
      ],
    });

    const result = await service.listEffectiveFitnessMetricsForDialog(
      'user-1',
      UserFitnessMetricType.RESTING_HR,
    );

    expect(result.map((row) => row.id)).toEqual(['row-c', 'row-b', 'row-a']);
  });

  it('keeps same-day MANUAL inside the top 7 dialog rows even when many AUTO rows exist', async () => {
    const rows: Array<Record<string, unknown>> = [];
    // Seven AUTO rows on 2026-12-15..2026-12-09 plus one MANUAL on 2026-12-15 placed last
    for (let day = 15; day >= 6; day -= 1) {
      const dd = String(day).padStart(2, '0');
      rows.push({
        id: `auto-${dd}`,
        value: 50 + (15 - day),
        value2: null,
        recordedAt: new Date(`2026-12-${dd}T00:00:00.000Z`),
        createdAt: new Date(`2026-12-${dd}T06:00:00.000Z`),
        source: MetricSource.AUTO,
        changeSource: null,
        originProvider: null,
        originExternalId: null,
        originSyncedAt: null,
      });
    }
    rows.push({
      id: 'manual-15',
      value: 60,
      value2: null,
      recordedAt: new Date('2026-12-15T00:00:00.000Z'),
      createdAt: new Date('2026-12-15T01:00:00.000Z'),
      source: MetricSource.MANUAL,
      changeSource: ChangeSource.USER_MANUAL,
      originProvider: null,
      originExternalId: null,
      originSyncedAt: null,
    });

    const { service } = createDialogUserService({ rows });
    const result = await service.listEffectiveFitnessMetricsForDialog(
      'user-1',
      UserFitnessMetricType.RESTING_HR,
    );

    expect(result[0]).toMatchObject({
      id: 'manual-15',
      source: MetricSource.MANUAL,
      value: 60,
      effectiveDate: '2026-12-15',
    });
    expect(result.slice(0, 7).some((row) => row.id === 'manual-15')).toBe(true);
  });

  it('orders same-effectiveDate UTC-midnight MANUAL ahead of intraday AUTO and formats dates stably across timezones', async () => {
    // In Asia/Shanghai (+08:00), 2026-12-14T17:01:15Z is local 2026-12-15 01:01:15.
    const { service } = createDialogUserService({
      timezone: 'Asia/Shanghai',
      rows: [
        {
          id: 'auto-local-dec15',
          value: 54,
          value2: null,
          recordedAt: new Date('2026-12-14T17:01:15.000Z'),
          createdAt: new Date('2026-12-14T17:01:15.000Z'),
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
          originProvider: null,
          originExternalId: 'monthly-health-baseline:2026-12:RESTING_HR',
          originSyncedAt: null,
        },
        {
          id: 'manual-dec15-midnight',
          value: 60,
          value2: null,
          recordedAt: new Date('2026-12-15T00:00:00.000Z'),
          createdAt: new Date('2026-12-15T00:05:00.000Z'),
          source: MetricSource.MANUAL,
          changeSource: ChangeSource.USER_MANUAL,
          originProvider: null,
          originExternalId: null,
          originSyncedAt: null,
        },
        {
          id: 'auto-intraday-utc-dec15',
          value: 55,
          value2: null,
          recordedAt: new Date('2026-12-15T10:30:00.000Z'),
          createdAt: new Date('2026-12-15T10:30:00.000Z'),
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_IMPORTED,
          originProvider: ThirdPartyProvider.garmin,
          originExternalId: 'garmin:rhr:2026-12-15',
          originSyncedAt: new Date('2026-12-15T10:31:00.000Z'),
        },
      ],
    });

    const result = await service.listEffectiveFitnessMetricsForDialog(
      'user-1',
      UserFitnessMetricType.RESTING_HR,
    );

    expect(
      result.map((row) => [row.id, row.effectiveDate, row.source]),
    ).toEqual([
      ['manual-dec15-midnight', '2026-12-15', MetricSource.MANUAL],
      ['auto-intraday-utc-dec15', '2026-12-15', MetricSource.AUTO],
      ['auto-local-dec15', '2026-12-15', MetricSource.AUTO],
    ]);
    expect(result[1].sourceInfo).toEqual({
      changeSource: ChangeSource.SYSTEM_IMPORTED,
      originProvider: ThirdPartyProvider.garmin,
      originExternalId: 'garmin:rhr:2026-12-15',
      originSyncedAt: new Date('2026-12-15T10:31:00.000Z'),
    });
    expect(result[2].sourceInfo).toEqual({
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: 'monthly-health-baseline:2026-12:RESTING_HR',
      originSyncedAt: null,
    });
  });

  it('aligns same-day exact-timestamp MANUAL and AUTO dialog ordering with selectEffectiveFitnessMetric (CI-23-2)', async () => {
    // Same-day exact-timestamp MANUAL (10:15:30.500Z) beats earlier AUTO (10:15:30.000Z),
    // while a genuine later post-MANUAL breakthrough AUTO (14:00:00.000Z) sorts at row 0.
    const manualRow = {
      id: 'manual-exact',
      value: 282,
      value2: null,
      recordedAt: new Date('2026-12-27T10:15:30.500Z'),
      createdAt: new Date('2026-12-27T10:15:30.500Z'),
      source: MetricSource.MANUAL,
      changeSource: ChangeSource.USER_MANUAL,
      originProvider: null,
      originExternalId: null,
      originSyncedAt: null,
    };
    const earlierAutoRow = {
      id: 'auto-earlier',
      value: 269,
      value2: null,
      recordedAt: new Date('2026-12-27T10:15:30.000Z'),
      createdAt: new Date('2026-12-27T10:15:30.000Z'),
      source: MetricSource.AUTO,
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originSyncedAt: null,
    };
    const { service: manualWinsService } = createDialogUserService({
      timezone: 'Asia/Shanghai',
      rows: [earlierAutoRow, manualRow],
    });
    const manualFirst =
      await manualWinsService.listEffectiveFitnessMetricsForDialog(
        'user-1',
        UserFitnessMetricType.FTP,
        SportType.CYCLING,
      );
    expect(manualFirst.map((r) => [r.id, r.effectiveDate, r.source])).toEqual([
      ['manual-exact', '2026-12-27', MetricSource.MANUAL],
      ['auto-earlier', '2026-12-27', MetricSource.AUTO],
    ]);

    const breakthroughAutoRow = {
      id: 'auto-breakthrough',
      value: 305,
      value2: null,
      recordedAt: new Date('2026-12-27T14:00:00.000Z'),
      createdAt: new Date('2026-12-27T14:00:00.000Z'),
      source: MetricSource.AUTO,
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originSyncedAt: null,
    };
    const { service: breakthroughService } = createDialogUserService({
      timezone: 'Asia/Shanghai',
      rows: [earlierAutoRow, manualRow, breakthroughAutoRow],
    });
    const autoFirst =
      await breakthroughService.listEffectiveFitnessMetricsForDialog(
        'user-1',
        UserFitnessMetricType.FTP,
        SportType.CYCLING,
      );
    expect(autoFirst.map((r) => [r.id, r.effectiveDate, r.source])).toEqual([
      ['auto-breakthrough', '2026-12-27', MetricSource.AUTO],
      ['manual-exact', '2026-12-27', MetricSource.MANUAL],
      ['auto-earlier', '2026-12-27', MetricSource.AUTO],
    ]);
  });
});

describe('UserService Apple Health attribution hardening', () => {
  function createRealUserService(prisma: Record<string, unknown>) {
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const emitAsync = jest.fn(async () => []);
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync } as never,
      users,
      {} as never,
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    return { service, emitAsync };
  }

  it('persists explicit attribution metadata in upsertAppleHealthFitnessMetrics with non-null default changeSource', async () => {
    const upsert = jest.fn(async (_args?: unknown) => ({}));
    const { service } = createRealUserService({
      userFitnessMetric: { upsert },
    });
    const date = new Date('2026-12-20T00:00:00.000Z');
    const syncedAt = new Date('2026-12-20T08:30:00.000Z');

    await service.upsertAppleHealthFitnessMetrics({
      userId: 'user-ah-attr',
      date,
      vo2Max: 56.4,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'external:vo2max:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });

    expect(upsert).toHaveBeenCalledTimes(2);
    for (const [callArg] of upsert.mock.calls as Array<
      [{ create: Record<string, unknown>; update: Record<string, unknown> }]
    >) {
      expect(callArg.create).toMatchObject({
        type: UserFitnessMetricType.VO2_MAX,
        sport: SportType.UNKNOWN,
        value: 56.4,
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'external:vo2max:2026-12-20',
        originSyncedAt: syncedAt,
      });
      expect(callArg.update).toMatchObject({
        value: 56.4,
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'external:vo2max:2026-12-20',
        originSyncedAt: syncedAt,
      });
    }

    // Default attribution still populates SYSTEM_IMPORTED rather than null changeSource.
    upsert.mockClear();
    await service.upsertAppleHealthFitnessMetrics({
      userId: 'user-ah-attr',
      date,
      vo2Max: 55.1,
    });
    expect(upsert).toHaveBeenCalledTimes(2);
    for (const [callArg] of upsert.mock.calls as Array<
      [{ create: Record<string, unknown> }]
    >) {
      expect(callArg.create.changeSource).toBe(ChangeSource.SYSTEM_IMPORTED);
    }
  });

  it('persists attribution in upsertAppleHealthWeight, protects USER_MANUAL and legacy manual rows, and preserves monthly baselines', async () => {
    const findMany = jest.fn<() => Promise<unknown>>();
    const create = jest.fn(async (_args?: unknown) => ({}));
    const update = jest.fn(async (_args?: unknown) => ({}));
    const { service, emitAsync } = createRealUserService({
      userBodyMetric: { findMany, create, update },
    });
    const date = new Date('2026-12-20T00:00:00.000Z');
    const syncedAt = new Date('2026-12-20T09:00:00.000Z');

    // 1. Creates new weight row with explicit attribution when day is empty
    findMany.mockResolvedValueOnce([]);
    await service.upsertAppleHealthWeight({
      userId: 'user-w-1',
      date,
      bodyMassKg: 68.5,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-w-1',
          type: BodyMetricType.WEIGHT,
          effectiveDate: {
            gte: new Date('2026-12-20T00:00:00.000Z'),
            lt: new Date('2026-12-21T00:00:00.000Z'),
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 'user-w-1',
        type: BodyMetricType.WEIGHT,
        value: '68.5',
        effectiveDate: date,
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(emitAsync).toHaveBeenCalledTimes(1);

    // 2. Preserves an existing explicit USER_MANUAL weight row even if another imported row exists same day
    findMany.mockResolvedValueOnce([
      {
        id: 'imported-weight-same-day',
        value: '68.0',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
      {
        id: 'manual-weight-1',
        value: '70',
        changeSource: ChangeSource.USER_MANUAL,
        originProvider: null,
        originExternalId: null,
        originSyncedAt: null,
      },
    ]);
    await service.upsertAppleHealthWeight({
      userId: 'user-w-1',
      date,
      bodyMassKg: 68.5,
    });
    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(emitAsync).toHaveBeenCalledTimes(1);

    // 3. Preserves legacy manual weight rows (changeSource=null, originProvider=null, originExternalId=null)
    findMany.mockResolvedValueOnce([
      {
        id: 'legacy-manual-weight-1',
        value: '71',
        changeSource: null,
        originProvider: null,
        originExternalId: null,
        originSyncedAt: null,
      },
    ]);
    await service.upsertAppleHealthWeight({
      userId: 'user-w-1',
      date,
      bodyMassKg: 68.5,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(emitAsync).toHaveBeenCalledTimes(1);

    // 4. Deterministically updates matching originExternalId row when multiple imported rows exist and never overwrites SYSTEM_CALCULATED baseline
    findMany.mockResolvedValueOnce([
      {
        id: 'monthly-baseline-weight',
        value: '69.0',
        changeSource: ChangeSource.SYSTEM_CALCULATED,
        originProvider: null,
        originExternalId: 'monthly-health-baseline:2026-12:WEIGHT',
        originSyncedAt: null,
      },
      {
        id: 'other-provider-weight',
        value: '68.9',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'garmin:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
      {
        id: 'matching-external-id-weight',
        value: '68.1',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    ]);
    await service.upsertAppleHealthWeight({
      userId: 'user-w-1',
      date,
      bodyMassKg: 68.6,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'matching-external-id-weight' },
      data: {
        value: '68.6',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(emitAsync).toHaveBeenCalledTimes(2);

    // 5. When only a SYSTEM_CALCULATED monthly baseline exists on the same day, creates an independent imported row without overwriting the baseline
    findMany.mockResolvedValueOnce([
      {
        id: 'monthly-baseline-only',
        value: '69.0',
        changeSource: ChangeSource.SYSTEM_CALCULATED,
        originProvider: null,
        originExternalId: 'monthly-health-baseline:2026-12:WEIGHT',
        originSyncedAt: null,
      },
    ]);
    await service.upsertAppleHealthWeight({
      userId: 'user-w-1',
      date,
      bodyMassKg: 68.7,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'external:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
    expect(emitAsync).toHaveBeenCalledTimes(3);
  });

  it('creates an independent row instead of overwriting another provider SYSTEM_IMPORTED weight on the same day', async () => {
    const findMany = jest.fn<() => Promise<unknown>>();
    const create = jest.fn(async (_args?: unknown) => ({}));
    const update = jest.fn(async (_args?: unknown) => ({}));
    const { service, emitAsync } = createRealUserService({
      userBodyMetric: { findMany, create, update },
    });
    const date = new Date('2026-12-20T00:00:00.000Z');
    const syncedAt = new Date('2026-12-20T09:30:00.000Z');

    findMany.mockResolvedValueOnce([
      {
        id: 'garmin-weight-1',
        value: '69.2',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'garmin:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    ]);

    await service.upsertAppleHealthWeight({
      userId: 'user-w-2',
      date,
      bodyMassKg: 68.8,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'coros:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });

    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 'user-w-2',
        type: BodyMetricType.WEIGHT,
        value: '68.8',
        effectiveDate: date,
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'coros:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(emitAsync).toHaveBeenCalledTimes(1);
  });

  it('does not blank an existing provider attribution when upsertAppleHealthWeight is called without attribution', async () => {
    const findMany = jest.fn<() => Promise<unknown>>();
    const create = jest.fn(async (_args?: unknown) => ({}));
    const update = jest.fn(async (_args?: unknown) => ({}));
    const { service, emitAsync } = createRealUserService({
      userBodyMetric: { findMany, create, update },
    });
    const date = new Date('2026-12-20T00:00:00.000Z');
    const syncedAt = new Date('2026-12-20T09:30:00.000Z');

    findMany.mockResolvedValueOnce([
      {
        id: 'garmin-weight-2',
        value: '69.2',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.garmin,
        originExternalId: 'garmin:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    ]);

    await service.upsertAppleHealthWeight({
      userId: 'user-w-3',
      date,
      bodyMassKg: 68.4,
    });

    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 'user-w-3',
        type: BodyMetricType.WEIGHT,
        value: '68.4',
        effectiveDate: date,
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: null,
        originExternalId: null,
        originSyncedAt: null,
      },
    });
    expect(emitAsync).toHaveBeenCalledTimes(1);
  });

  it('backfills attribution in-place on a legacy unattributed SYSTEM_IMPORTED weight row without creating duplicates', async () => {
    const findMany = jest.fn<() => Promise<unknown>>();
    const create = jest.fn(async (_args?: unknown) => ({}));
    const update = jest.fn(async (_args?: unknown) => ({}));
    const { service, emitAsync } = createRealUserService({
      userBodyMetric: { findMany, create, update },
    });
    const date = new Date('2026-12-20T00:00:00.000Z');
    const syncedAt = new Date('2026-12-20T10:00:00.000Z');

    findMany.mockResolvedValueOnce([
      {
        id: 'legacy-imported-unattributed',
        value: '68.4',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: null,
        originExternalId: null,
        originSyncedAt: null,
      },
    ]);

    await service.upsertAppleHealthWeight({
      userId: 'user-w-4',
      date,
      bodyMassKg: 68.4,
      attribution: {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'coros:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'legacy-imported-unattributed' },
      data: {
        value: '68.4',
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.coros,
        originExternalId: 'coros:weight:2026-12-20',
        originSyncedAt: syncedAt,
      },
    });
    expect(emitAsync).toHaveBeenCalledTimes(1);
  });
});
