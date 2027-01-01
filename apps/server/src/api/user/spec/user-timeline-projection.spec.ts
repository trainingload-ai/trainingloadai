import { describe, expect, it, jest } from '@jest/globals';
import {
  ChangeSource,
  MetricSource,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import { UserService } from '../user.service';
import { UserQueryService } from '../user-query.service';
import { UserIdentityRepository } from '../persistence/user-identity.repository';
import { UserAnalysisConfigService } from '../user-analysis-config.service';

function analysisConfigs(prisma: object, users: UserQueryService) {
  return new UserAnalysisConfigService(prisma as never, users);
}

describe('UserService.applyTimelineProjectionBatch', () => {
  it('archives then physically deletes stale AUTO before writing exact UTC projections without emitting invalidation', async () => {
    const events = { emitAsync: jest.fn(async () => []) };
    const calls: string[] = [];
    const old = {
      id: 'old-auto',
      userId: 'user-1',
      type: UserFitnessMetricType.FTP,
      sport: SportType.CYCLING,
      value: 250,
      value2: null,
      source: MetricSource.AUTO,
      recordedAt: new Date('2026-01-01T00:00:00.000Z'),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originChecksum: null,
      originPayload: null,
      originSyncedAt: null,
      projectionVersion: null,
      projectionRunId: null,
      projectionFingerprint: null,
    };
    const tx = {
      $queryRaw: jest.fn(async () => []),
      userFitnessMetric: {
        findMany: jest.fn(async () => [old]),
        deleteMany: jest.fn(async () => {
          calls.push('delete');
          return { count: 1 };
        }),
        create: jest.fn(async ({ data }: { data: object }) => {
          calls.push('create');
          return data;
        }),
      },
      userFitnessMetricProjectionAudit: {
        upsert: jest.fn(async () => {
          calls.push('archive');
          return {};
        }),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      events as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    const effectiveAt = new Date('2026-01-01T12:34:56.789Z');

    await service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-1',
        replacementReason: 'TEST_REPLAY',
        replaceFrom: new Date('2026-01-01T00:00:00.000Z'),
        replaceTo: new Date('2026-01-02T00:00:00.000Z'),
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 275,
            value2: null,
            effectiveAt,
            projectionVersion: 1,
            projectionFingerprint: 'fingerprint-1',
            originPayload: { sourceActivityIds: [42] },
          },
        ],
      },
      tx as never,
    );

    expect(calls).toEqual(['archive', 'delete', 'create']);
    expect(tx.userFitnessMetricProjectionAudit.upsert).toHaveBeenCalledWith({
      where: {
        originalMetricId_replacementRunId: {
          originalMetricId: 'old-auto',
          replacementRunId: 'run-1',
        },
      },
      update: {},
      create: expect.objectContaining({
        originalMetricId: 'old-auto',
        originalCreatedAt: old.createdAt,
        changeSource: old.changeSource,
        originProvider: old.originProvider,
        originExternalId: old.originExternalId,
        originChecksum: old.originChecksum,
        originSyncedAt: old.originSyncedAt,
      }),
    });
    expect(tx.userFitnessMetric.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: MetricSource.AUTO,
        recordedAt: effectiveAt,
        projectionRunId: 'run-1',
        projectionFingerprint: 'fingerprint-1',
      }),
    });
    expect(events.emitAsync).not.toHaveBeenCalled();
  });

  it('archives and removes stale ESTIMATED projections so they cannot be promoted later', async () => {
    const stale = {
      id: 'stale-estimate',
      userId: 'user-1',
      type: UserFitnessMetricType.FTP,
      sport: SportType.CYCLING,
      value: 250,
      value2: null,
      source: MetricSource.ESTIMATED,
      recordedAt: new Date('2026-01-01T12:00:00.000Z'),
      createdAt: new Date('2026-01-01T12:00:00.000Z'),
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originChecksum: null,
      originPayload: null,
      originSyncedAt: null,
      projectionVersion: 1,
      projectionRunId: 'old-run',
      projectionFingerprint: 'old-fingerprint',
    };
    const tx = {
      $queryRaw: jest.fn(async () => []),
      userFitnessMetric: {
        findMany: jest.fn(async () => [stale]),
        deleteMany: jest.fn(async () => ({ count: 1 })),
        create: jest.fn(),
      },
      userFitnessMetricProjectionAudit: {
        upsert: jest.fn(async () => ({})),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );

    const result = await service.saveTimelineEstimatesBatch(
      {
        userId: 'user-1',
        projectionRunId: 'new-run',
        replacementReason: 'AUTO_UPDATE_DISABLED',
        replaceFrom: new Date('2026-01-01T00:00:00.000Z'),
        replaceTo: new Date('2026-01-02T00:00:00.000Z'),
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [],
      },
      tx as never,
    );

    expect(result).toEqual({
      archived: 1,
      deleted: 1,
      written: 0,
      unchanged: 0,
    });
    expect(tx.userFitnessMetricProjectionAudit.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          originalMetricId: 'stale-estimate',
          source: MetricSource.ESTIMATED,
          replacementRunId: 'new-run',
        }),
      }),
    );
    expect(tx.userFitnessMetric.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stale-estimate'] } },
    });
    expect(tx.userFitnessMetric.create).not.toHaveBeenCalled();
  });

  it('does not write an AUTO calendar-day snap and still stores a real activity time', async () => {
    const legacy = {
      id: 'legacy-lthr',
      userId: 'legacy-athlete',
      type: UserFitnessMetricType.FTP,
      sport: SportType.CYCLING,
      value: 250,
      value2: null,
      source: MetricSource.AUTO,
      recordedAt: new Date('2026-07-16T00:00:00.000Z'),
      createdAt: new Date('2026-07-16T00:00:00.000Z'),
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originChecksum: null,
      originPayload: null,
      originSyncedAt: null,
      projectionVersion: null,
      projectionRunId: null,
      projectionFingerprint: null,
    };
    const tx = {
      $queryRaw: jest.fn(async () => []),
      userFitnessMetric: {
        findMany: jest.fn(async () => [legacy]),
        deleteMany: jest.fn(async () => ({ count: 1 })),
        create: jest.fn(
          async ({ data }: { data: { recordedAt: Date } }) => data,
        ),
      },
      userFitnessMetricProjectionAudit: {
        upsert: jest.fn(async () => ({})),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    const activityEnd = new Date('2026-07-16T02:05:11.000Z');
    const endedAtMidnight = new Date('2026-07-17T00:00:00.000Z');

    await service.applyTimelineProjectionBatch(
      {
        userId: 'legacy-athlete',
        projectionRunId: 'legacy-replay',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom: new Date('2026-07-16T00:00:00.000Z'),
        replaceTo: new Date('2026-07-18T00:00:00.000Z'),
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 250,
            effectiveAt: new Date('2026-07-16T00:00:00.000Z'),
            projectionVersion: 2,
            projectionFingerprint: 'snapped',
          },
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 275,
            effectiveAt: activityEnd,
            projectionVersion: 2,
            projectionFingerprint: 'activity-end',
            originPayload: { sourceActivityIds: [28] },
          },
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 270,
            effectiveAt: endedAtMidnight,
            projectionVersion: 2,
            projectionFingerprint: 'real-midnight-end',
            originPayload: { sourceActivityIds: [34] },
          },
        ],
      },
      tx as never,
    );

    expect(tx.userFitnessMetric.create).toHaveBeenCalledTimes(2);
    expect(tx.userFitnessMetric.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: MetricSource.AUTO,
        recordedAt: activityEnd,
        value: 275,
      }),
    });
    expect(tx.userFitnessMetric.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: MetricSource.AUTO,
        recordedAt: endedAtMidnight,
        value: 270,
      }),
    });
    expect(tx.userFitnessMetric.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['legacy-lthr'] } },
    });
  });

  it('does not borrow future body metrics when resolving a historical activity', async () => {
    const bodyFindMany = jest.fn(async () => []);
    const prisma = {
      userProfile: { findUnique: jest.fn(async () => null) },
      userAnalysisConfigVersion: { findFirst: jest.fn(async () => null) },
      userBodyMetric: { findMany: bodyFindMany },
      userFitnessMetric: { findMany: jest.fn(async () => []) },
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    const asOf = new Date('2020-01-01T00:00:00.000Z');

    const profile = await service.getComposedUserProfile(
      'user-1',
      SportType.RUN,
      asOf,
    );

    expect(profile?.weight).toBeUndefined();
    expect(bodyFindMany).toHaveBeenCalledTimes(1);
    expect(bodyFindMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        type: { in: expect.any(Array) },
        effectiveDate: { lte: asOf },
      },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
      distinct: ['type'],
      select: { type: true, value: true },
    });
  });

  const effectiveAt = new Date('2026-01-01T12:34:56.789Z');
  const replaceFrom = new Date('2026-01-01T00:00:00.000Z');
  const replaceTo = new Date('2026-01-02T00:00:00.000Z');

  function point(
    type: UserFitnessMetricType,
    sport: SportType,
    value: number,
    extra: { value2?: number | null; effectiveAt?: Date } = {},
  ) {
    return {
      type,
      sport,
      value,
      value2: extra.value2 ?? null,
      effectiveAt: extra.effectiveAt ?? effectiveAt,
      projectionVersion: 1,
      projectionFingerprint: `${type}-${value}`,
      originPayload: { sourceActivityIds: [42] },
    };
  }

  function projectionService(options: {
    existing?: object[];
    context?: object[];
  }) {
    const created: Array<{
      type: UserFitnessMetricType;
      value: number;
      value2: number | null;
      source: MetricSource;
    }> = [];
    const tx = {
      $queryRaw: jest.fn(async () => []),
      userFitnessMetric: {
        findMany: jest.fn(
          async (args: { where?: { source?: MetricSource } }) => {
            const source = args?.where?.source;
            if (
              source === MetricSource.AUTO ||
              source === MetricSource.ESTIMATED
            ) {
              return options.existing ?? [];
            }
            return options.context ?? [];
          },
        ),
        deleteMany: jest.fn(async () => ({
          count: options.existing?.length ?? 0,
        })),
        create: jest.fn(
          async ({ data }: { data: (typeof created)[number] }) => {
            created.push(data);
            return data;
          },
        ),
      },
      userFitnessMetricProjectionAudit: {
        upsert: jest.fn(async () => ({})),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    return { service, tx, created };
  }

  it('does not persist out-of-range AUTO projections, including CP W′ stored in value2', async () => {
    const stale = {
      id: 'oor-w-prime',
      userId: 'user-1',
      type: UserFitnessMetricType.W_PRIME,
      sport: SportType.RUN,
      value: 124430,
      value2: null,
      source: MetricSource.AUTO,
      recordedAt: effectiveAt,
      createdAt: effectiveAt,
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
      originExternalId: null,
      originChecksum: null,
      originPayload: null,
      originSyncedAt: null,
      projectionVersion: 1,
      projectionRunId: 'old-run',
      projectionFingerprint: 'W_PRIME-124430',
    };
    const { service, tx, created } = projectionService({ existing: [stale] });

    await service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-oor',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom,
        replaceTo,
        scopes: [
          { type: UserFitnessMetricType.W_PRIME, sport: SportType.RUN },
          { type: UserFitnessMetricType.CP, sport: SportType.RUN },
          { type: UserFitnessMetricType.FTP, sport: SportType.RUN },
          { type: UserFitnessMetricType.P_MAX, sport: SportType.RUN },
        ],
        projections: [
          point(UserFitnessMetricType.W_PRIME, SportType.RUN, 124430),
          point(UserFitnessMetricType.CP, SportType.RUN, 280, {
            value2: 124430,
          }),
          point(UserFitnessMetricType.FTP, SportType.RUN, 266),
          point(UserFitnessMetricType.P_MAX, SportType.RUN, 4200),
        ],
      },
      tx as never,
    );

    expect(created.map((row) => [row.type, row.value, row.source])).toEqual([
      [UserFitnessMetricType.FTP, 266, MetricSource.AUTO],
    ]);
    expect(tx.userFitnessMetric.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['oor-w-prime'] } },
    });
  });

  it('still writes an in-range AUTO pair and rejects a relatively inconsistent FTP', async () => {
    const { service, tx, created } = projectionService({
      context: [
        {
          type: UserFitnessMetricType.CP,
          sport: SportType.CYCLING,
          source: MetricSource.MANUAL,
          value: 250,
          recordedAt: new Date('2025-12-01T00:00:00.000Z'),
        },
      ],
    });
    const later = new Date('2026-01-01T18:00:00.000Z');

    await service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-relative',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom,
        replaceTo,
        scopes: [
          { type: UserFitnessMetricType.CP, sport: SportType.CYCLING },
          { type: UserFitnessMetricType.FTP, sport: SportType.CYCLING },
          { type: UserFitnessMetricType.W_PRIME, sport: SportType.CYCLING },
        ],
        projections: [
          point(UserFitnessMetricType.CP, SportType.CYCLING, 250, {
            value2: 20000,
          }),
          point(UserFitnessMetricType.FTP, SportType.CYCLING, 80),
          point(UserFitnessMetricType.CP, SportType.CYCLING, 250, {
            value2: 20000,
            effectiveAt: later,
          }),
          point(UserFitnessMetricType.FTP, SportType.CYCLING, 237, {
            effectiveAt: later,
          }),
          point(UserFitnessMetricType.W_PRIME, SportType.CYCLING, 20000, {
            effectiveAt: later,
          }),
        ],
      },
      tx as never,
    );

    expect(created.map((row) => [row.type, row.value, row.value2])).toEqual([
      [UserFitnessMetricType.CP, 250, 20000],
      [UserFitnessMetricType.FTP, 237, null],
      [UserFitnessMetricType.W_PRIME, 20000, null],
    ]);
    expect(tx.userFitnessMetric.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: UserFitnessMetricType.CP,
        value: 250,
        value2: 20000,
        recordedAt: later,
        source: MetricSource.AUTO,
      }),
    });
    expect(
      created.some(
        (row) => row.type === UserFitnessMetricType.FTP && row.value === 80,
      ),
    ).toBe(false);
  });

  it('does not let an AUTO row inside the replacement window veto a new in-range projection', async () => {
    const { service, tx, created } = projectionService({
      context: [
        {
          type: UserFitnessMetricType.CP,
          sport: SportType.CYCLING,
          source: MetricSource.AUTO,
          value: 400,
          recordedAt: effectiveAt,
        },
      ],
    });

    await service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-window',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom,
        replaceTo,
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [point(UserFitnessMetricType.FTP, SportType.CYCLING, 240)],
      },
      tx as never,
    );

    expect(created.map((row) => row.value)).toEqual([240]);
  });

  it.each([
    {
      type: UserFitnessMetricType.TP,
      value: 3.3,
      reference: UserFitnessMetricType.CS,
      referenceValue: 3,
    },
    {
      type: UserFitnessMetricType.CS,
      value: 3,
      reference: UserFitnessMetricType.TP,
      referenceValue: 3.3,
    },
  ])(
    'writes an AUTO $type without requiring an older $reference to change',
    async ({ type, value, reference, referenceValue }) => {
      const { service, tx, created } = projectionService({
        context: [
          {
            type: reference,
            sport: SportType.RUN,
            source: MetricSource.MANUAL,
            value: referenceValue,
            recordedAt: new Date('2025-08-01T00:00:00.000Z'),
          },
        ],
      });
      await service.applyTimelineProjectionBatch(
        {
          userId: 'user-1',
          projectionRunId: 'independent-pace',
          replacementReason: 'CHRONOLOGICAL_REPLAY',
          replaceFrom,
          replaceTo,
          scopes: [{ type, sport: SportType.RUN }],
          projections: [point(type, SportType.RUN, value)],
        },
        tx as never,
      );

      expect(created.map((row) => [row.type, row.value])).toEqual([
        [type, value],
      ]);
    },
  );

  it.each([false, true])(
    'writes same-time CS and TP from independent evidence with reversed order=%s',
    async (reverse) => {
      const { service, tx, created } = projectionService({});
      const projections = [
        point(UserFitnessMetricType.CS, SportType.RUN, 3),
        point(UserFitnessMetricType.TP, SportType.RUN, 3.4),
      ];
      if (reverse) projections.reverse();
      await service.applyTimelineProjectionBatch(
        {
          userId: 'user-1',
          projectionRunId: 'pace-pair',
          replacementReason: 'CHRONOLOGICAL_REPLAY',
          replaceFrom,
          replaceTo,
          scopes: projections.map(({ type, sport }) => ({ type, sport })),
          projections,
        },
        tx as never,
      );

      expect(created.map((row) => [row.type, row.value])).toEqual(
        projections.map((row) => [row.type, row.value]),
      );
    },
  );

  it('retains independent TP and CS estimates while automatic updates are disabled', async () => {
    const { service, tx, created } = projectionService({});
    const projections = [
      point(UserFitnessMetricType.CS, SportType.RUN, 3),
      point(UserFitnessMetricType.TP, SportType.RUN, 3.4),
    ];
    await service.saveTimelineEstimatesBatch(
      {
        userId: 'user-1',
        projectionRunId: 'pace-estimates',
        replacementReason: 'AUTO_UPDATE_DISABLED',
        replaceFrom,
        replaceTo,
        scopes: projections.map(({ type, sport }) => ({ type, sport })),
        projections,
      },
      tx as never,
    );

    expect(created.map((row) => [row.type, row.value, row.source])).toEqual([
      [UserFitnessMetricType.CS, 3, MetricSource.ESTIMATED],
      [UserFitnessMetricType.TP, 3.4, MetricSource.ESTIMATED],
    ]);
  });

  it.each([
    { cs: 3, tp: 13, retained: UserFitnessMetricType.CS, value: 3 },
    { cs: 1.5, tp: 3.3, retained: UserFitnessMetricType.TP, value: 3.3 },
  ])(
    'rejects only the invalid pace candidate and retains $retained',
    async ({ cs, tp, retained, value }) => {
      const { service, tx, created } = projectionService({});
      const projections = [
        point(UserFitnessMetricType.CS, SportType.RUN, cs),
        point(UserFitnessMetricType.TP, SportType.RUN, tp),
      ];
      await service.applyTimelineProjectionBatch(
        {
          userId: 'user-1',
          projectionRunId: 'invalid-pace',
          replacementReason: 'CHRONOLOGICAL_REPLAY',
          replaceFrom,
          replaceTo,
          scopes: projections.map(({ type, sport }) => ({ type, sport })),
          projections,
        },
        tx as never,
      );

      expect(created.map((row) => [row.type, row.value])).toEqual([
        [retained, value],
      ]);
    },
  );

  it('rejects slow automatic running CS and keeps the same estimate when it is not AUTO', async () => {
    const auto = projectionService({});
    await auto.service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-cs',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom,
        replaceTo,
        scopes: [{ type: UserFitnessMetricType.CS, sport: SportType.RUN }],
        projections: [
          point(UserFitnessMetricType.CS, SportType.RUN, 1.5),
          point(UserFitnessMetricType.CS, SportType.RUN, 2, {
            effectiveAt: new Date('2026-01-01T18:00:00.000Z'),
          }),
        ],
      },
      auto.tx as never,
    );
    expect(auto.created.map((row) => row.value)).toEqual([2]);

    const estimated = projectionService({});
    await estimated.service.saveTimelineEstimatesBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-cs-estimate',
        replacementReason: 'AUTO_UPDATE_DISABLED',
        replaceFrom,
        replaceTo,
        scopes: [
          { type: UserFitnessMetricType.CS, sport: SportType.RUN },
          { type: UserFitnessMetricType.W_PRIME, sport: SportType.RUN },
          { type: UserFitnessMetricType.FTP, sport: SportType.RUN },
        ],
        projections: [
          point(UserFitnessMetricType.CS, SportType.RUN, 1.5),
          point(UserFitnessMetricType.W_PRIME, SportType.RUN, 124430),
          point(UserFitnessMetricType.FTP, SportType.RUN, 266, {
            effectiveAt: new Date('2026-01-01T18:00:00.000Z'),
          }),
        ],
      },
      estimated.tx as never,
    );

    expect(
      estimated.created.map((row) => [row.type, row.value, row.source]),
    ).toEqual([
      [UserFitnessMetricType.CS, 1.5, MetricSource.ESTIMATED],
      [UserFitnessMetricType.FTP, 266, MetricSource.ESTIMATED],
    ]);
  });

  it('keeps LTHR reference rules on the AUTO timeline', async () => {
    const { service, tx, created } = projectionService({});
    const later = new Date('2026-01-01T18:00:00.000Z');

    await service.applyTimelineProjectionBatch(
      {
        userId: 'user-1',
        projectionRunId: 'run-lthr',
        replacementReason: 'DATA_REPAIR_REPLAY',
        replaceFrom,
        replaceTo,
        scopes: [
          { type: UserFitnessMetricType.LTHR, sport: SportType.RUN },
          { type: UserFitnessMetricType.MAX_HR, sport: SportType.UNKNOWN },
        ],
        projections: [
          point(UserFitnessMetricType.LTHR, SportType.RUN, 170),
          point(UserFitnessMetricType.MAX_HR, SportType.UNKNOWN, 190, {
            effectiveAt: later,
          }),
          point(UserFitnessMetricType.LTHR, SportType.RUN, 170, {
            effectiveAt: later,
          }),
          point(UserFitnessMetricType.LTHR, SportType.RUN, 114, {
            effectiveAt: new Date('2026-01-01T20:00:00.000Z'),
          }),
        ],
      },
      tx as never,
    );

    expect(created.map((row) => [row.type, row.value])).toEqual([
      [UserFitnessMetricType.MAX_HR, 190],
      [UserFitnessMetricType.LTHR, 170],
    ]);
  });

  it.each([
    {
      label: 'effectiveAt after replaceTo (projection)',
      method: 'applyTimelineProjectionBatch' as const,
      effectiveAt: new Date('2026-01-02T01:00:00.000Z'),
      value: 280,
      expectedError: 'TIMELINE_PROJECTION_OUT_OF_RANGE',
      expectedReason: 'EFFECTIVE_AT_AFTER_REPLACE_TO',
      expectedEffectiveAt: '2026-01-02T01:00:00.000Z',
    },
    {
      label: 'effectiveAt before replaceFrom (projection)',
      method: 'applyTimelineProjectionBatch' as const,
      effectiveAt: new Date('2025-12-31T23:59:59.000Z'),
      value: 280,
      expectedError: 'TIMELINE_PROJECTION_OUT_OF_RANGE',
      expectedReason: 'EFFECTIVE_AT_BEFORE_REPLACE_FROM',
      expectedEffectiveAt: '2025-12-31T23:59:59.000Z',
    },
    {
      label: 'invalid effectiveAt date (projection)',
      method: 'applyTimelineProjectionBatch' as const,
      effectiveAt: new Date('invalid'),
      value: 280,
      expectedError: 'TIMELINE_PROJECTION_OUT_OF_RANGE',
      expectedReason: 'INVALID_EFFECTIVE_AT',
      expectedEffectiveAt: 'INVALID_DATE',
    },
    {
      label: 'non-positive value (projection)',
      method: 'applyTimelineProjectionBatch' as const,
      effectiveAt: new Date('2026-01-01T12:00:00.000Z'),
      value: 0,
      expectedError: 'INVALID_TIMELINE_PROJECTION_VALUE',
      expectedReason: 'NON_POSITIVE_VALUE',
      expectedEffectiveAt: '2026-01-01T12:00:00.000Z',
    },
    {
      label: 'NaN value (projection)',
      method: 'applyTimelineProjectionBatch' as const,
      effectiveAt: new Date('2026-01-01T12:00:00.000Z'),
      value: Number.NaN,
      expectedError: 'INVALID_TIMELINE_PROJECTION_VALUE',
      expectedReason: 'NON_FINITE_VALUE',
      expectedEffectiveAt: '2026-01-01T12:00:00.000Z',
    },
    {
      label: 'effectiveAt after replaceTo (estimate)',
      method: 'saveTimelineEstimatesBatch' as const,
      effectiveAt: new Date('2026-01-02T01:00:00.000Z'),
      value: 280,
      expectedError: 'TIMELINE_ESTIMATE_OUT_OF_RANGE',
      expectedReason: 'EFFECTIVE_AT_AFTER_REPLACE_TO',
      expectedEffectiveAt: '2026-01-02T01:00:00.000Z',
    },
    {
      label: 'effectiveAt before replaceFrom (estimate)',
      method: 'saveTimelineEstimatesBatch' as const,
      effectiveAt: new Date('2025-12-31T23:59:59.000Z'),
      value: 280,
      expectedError: 'TIMELINE_ESTIMATE_OUT_OF_RANGE',
      expectedReason: 'EFFECTIVE_AT_BEFORE_REPLACE_FROM',
      expectedEffectiveAt: '2025-12-31T23:59:59.000Z',
    },
    {
      label: 'invalid effectiveAt date (estimate)',
      method: 'saveTimelineEstimatesBatch' as const,
      effectiveAt: new Date('invalid'),
      value: 280,
      expectedError: 'TIMELINE_ESTIMATE_OUT_OF_RANGE',
      expectedReason: 'INVALID_EFFECTIVE_AT',
      expectedEffectiveAt: 'INVALID_DATE',
    },
    {
      label: 'non-positive value (estimate)',
      method: 'saveTimelineEstimatesBatch' as const,
      effectiveAt: new Date('2026-01-01T12:00:00.000Z'),
      value: -10,
      expectedError: 'INVALID_TIMELINE_ESTIMATE_VALUE',
      expectedReason: 'NON_POSITIVE_VALUE',
      expectedEffectiveAt: '2026-01-01T12:00:00.000Z',
    },
    {
      label: 'NaN value (estimate)',
      method: 'saveTimelineEstimatesBatch' as const,
      effectiveAt: new Date('2026-01-01T12:00:00.000Z'),
      value: Number.NaN,
      expectedError: 'INVALID_TIMELINE_ESTIMATE_VALUE',
      expectedReason: 'NON_FINITE_VALUE',
      expectedEffectiveAt: '2026-01-01T12:00:00.000Z',
    },
  ])(
    'separates value vs time-range errors with desensitized warn log: $label',
    async ({
      method,
      effectiveAt,
      value,
      expectedError,
      expectedReason,
      expectedEffectiveAt,
    }) => {
      const { service, tx } = projectionService({});
      const warn = jest.spyOn(
        (
          service as unknown as {
            logger: { warn: (message: string) => void };
          }
        ).logger,
        'warn',
      );

      await expect(
        service[method](
          {
            userId: 'user-1',
            projectionRunId: 'run-diag-1',
            replacementReason: 'CHRONOLOGICAL_REPLAY',
            replaceFrom,
            replaceTo,
            scopes: [
              { type: UserFitnessMetricType.FTP, sport: SportType.CYCLING },
            ],
            projections: [
              {
                type: UserFitnessMetricType.FTP,
                sport: SportType.CYCLING,
                value,
                value2: null,
                effectiveAt,
                projectionVersion: 1,
                projectionFingerprint: 'fp-diag-1',
                originPayload: { sourceActivityIds: [701, 702] },
              },
            ],
          },
          tx as never,
        ),
      ).rejects.toThrow(expectedError);

      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0][0]);
      const payload = JSON.parse(message.slice(message.indexOf('{'))) as Record<
        string,
        unknown
      >;
      expect(payload).toEqual({
        userId: 'user-1',
        projectionRunId: 'run-diag-1',
        replacementReason: 'CHRONOLOGICAL_REPLAY',
        metricType: UserFitnessMetricType.FTP,
        sport: SportType.CYCLING,
        reason: expectedReason,
        effectiveAt: expectedEffectiveAt,
        replaceFrom: replaceFrom.toISOString(),
        replaceTo: replaceTo.toISOString(),
        sourceActivityIds: [701, 702],
      });
    },
  );
});

describe('UserService.upsertAppleHealthFitnessMetrics', () => {
  it('skips non-positive, NaN, and out-of-range candidates with warn while persisting valid metrics in the same batch', async () => {
    const upsert = jest.fn(async (_args?: unknown) => ({}));
    const prisma = {
      userFitnessMetric: { upsert },
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    const warn = jest.spyOn(
      (
        service as unknown as {
          logger: { warn: (message: string) => void };
        }
      ).logger,
      'warn',
    );
    const date = new Date('2026-12-19T00:00:00.000Z');

    await service.upsertAppleHealthFitnessMetrics({
      userId: 'user-ah-1',
      date,
      restingHeartRateBpm: 0,
      vo2Max: 52,
    });
    await service.upsertAppleHealthFitnessMetrics({
      userId: 'user-ah-1',
      date,
      restingHeartRateBpm: Number.NaN,
      vo2Max: 150,
    });
    await service.upsertAppleHealthFitnessMetrics({
      userId: 'user-ah-1',
      date,
      restingHeartRateBpm: 54,
      vo2Max: -3,
    });

    // Only the two valid writes (vo2Max=52 and restingHeartRateBpm=54) reach upsert,
    // each writing both ESTIMATED and AUTO rows -> 4 upserts total.
    expect(upsert).toHaveBeenCalledTimes(4);
    const persisted = (
      upsert.mock.calls as unknown as Array<
        [
          {
            create: {
              type: UserFitnessMetricType;
              source: MetricSource;
              value: number;
            };
          },
        ]
      >
    ).map(([arg]) => [arg.create.type, arg.create.source, arg.create.value]);
    expect(persisted).toEqual([
      [UserFitnessMetricType.VO2_MAX, MetricSource.ESTIMATED, 52],
      [UserFitnessMetricType.VO2_MAX, MetricSource.AUTO, 52],
      [UserFitnessMetricType.RESTING_HR, MetricSource.ESTIMATED, 54],
      [UserFitnessMetricType.RESTING_HR, MetricSource.AUTO, 54],
    ]);

    expect(warn).toHaveBeenCalledTimes(4);
    const warnPayloads = warn.mock.calls.map(([msg]) => {
      const text = String(msg);
      return JSON.parse(text.slice(text.indexOf('{'))) as {
        metricType: string;
        reason: string;
      };
    });
    expect(warnPayloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metricType: UserFitnessMetricType.RESTING_HR,
          reason: 'outside_intrinsic_range:25-120',
        }),
        expect.objectContaining({
          metricType: UserFitnessMetricType.RESTING_HR,
          reason: 'value_not_finite',
        }),
        expect.objectContaining({
          metricType: UserFitnessMetricType.VO2_MAX,
          reason: 'outside_intrinsic_range:10-100',
        }),
      ]),
    );
  });

  it('uses narrow select without originPayload for listTimelineFitnessMetrics and listBodyMetricEvidenceAt, and evaluates midnight AUTO observation-time via $queryRaw only when needed', async () => {
    const manualRow = {
      id: 'm-manual-1',
      userId: 'user-narrow',
      type: UserFitnessMetricType.FTP,
      sport: SportType.CYCLING,
      value: 260,
      value2: null,
      source: MetricSource.MANUAL,
      recordedAt: new Date('2026-06-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
      changeSource: ChangeSource.SYSTEM_IMPORTED,
      originProvider: 'intervals_icu',
      originExternalId: 'sport-settings:FTP:CYCLING',
      originChecksum: 'chk-1',
      projectionVersion: null,
      projectionFingerprint: null,
    };
    const midnightAutoRow = {
      ...manualRow,
      id: 'm-auto-midnight',
      source: MetricSource.AUTO,
      changeSource: ChangeSource.SYSTEM_CALCULATED,
      originProvider: null,
    };
    const fitnessFindMany = jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([manualRow])
      .mockResolvedValueOnce([manualRow, midnightAutoRow]);
    const bodyFindMany = jest.fn(async () => []);
    const queryRaw = jest.fn(async () => [
      { id: 'm-auto-midnight', hasObservationTime: true },
    ]);
    const prisma = {
      $queryRaw: queryRaw,
      userFitnessMetric: { findMany: fitnessFindMany },
      userBodyMetric: { findMany: bodyFindMany },
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {} as never,
    );

    const first = await service.listTimelineFitnessMetrics(
      'user-narrow',
      new Date('2026-07-01T00:00:00.000Z'),
    );
    expect(first).toHaveLength(1);
    expect(queryRaw).not.toHaveBeenCalled();
    const firstQuery = fitnessFindMany.mock.calls[0]?.[0] as {
      select?: Record<string, unknown>;
    };
    expect(firstQuery.select).toBeDefined();
    expect(firstQuery.select).not.toHaveProperty('originPayload');

    const second = await service.listTimelineFitnessMetrics(
      'user-narrow',
      new Date('2026-07-01T00:00:00.000Z'),
    );
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(
      second.find((row) => row.id === 'm-auto-midnight')?.originPayload,
    ).toEqual({ activityId: 1 });

    await service.listBodyMetricEvidenceAt(
      'user-narrow',
      new Date('2026-07-01T00:00:00.000Z'),
    );
    const bodyQuery = (
      bodyFindMany.mock.calls as unknown as Array<
        [
          {
            where?: { type?: { in?: string[] } };
            select?: Record<string, unknown>;
          },
        ]
      >
    )[0]?.[0];
    expect(bodyQuery?.select).toBeDefined();
    expect(bodyQuery?.select).not.toHaveProperty('originPayload');
    expect(bodyQuery?.where?.type?.in).toEqual(
      expect.arrayContaining([
        'WEIGHT',
        'HEIGHT',
        'BIRTHDAY',
        'GENDER',
        'TIMEZONE',
      ]),
    );
  });

  it('reuses validationCache across applyTimelineProjectionBatch and saveTimelineEstimatesBatch and skips archive hydration when unchanged', async () => {
    const effectiveAt = new Date('2026-05-01T10:00:00.000Z');
    const unchangedAutoRow = {
      id: 'auto-keep',
      type: UserFitnessMetricType.FTP,
      sport: SportType.CYCLING,
      value: 270,
      value2: null,
      recordedAt: effectiveAt,
      projectionVersion: 1,
      projectionFingerprint: 'fp-same',
    };
    const findMany = jest.fn(
      async (args?: { where?: { source?: unknown } }) => {
        if (args?.where?.source === MetricSource.AUTO)
          return [unchangedAutoRow];
        return [];
      },
    );
    const tx = {
      $queryRaw: jest.fn(async () => []),
      userFitnessMetric: {
        findMany,
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(async ({ data }: { data: unknown }) => data),
      },
      userFitnessMetricProjectionAudit: { upsert: jest.fn(async () => ({})) },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(async (cb: (client: typeof tx) => unknown) =>
        cb(tx),
      ),
    };
    const users = new UserQueryService(
      new UserIdentityRepository(prisma as never),
    );
    const service = new UserService(
      prisma as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      users,
      analysisConfigs(prisma, users),
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );

    const validationCache = await service.loadTimelineProjectionValidationCache(
      tx as never,
      {
        userId: 'user-cache',
        replaceFrom: new Date('2026-05-01T00:00:00.000Z'),
        upperBound: effectiveAt,
      },
    );
    expect(findMany).toHaveBeenCalledTimes(1);
    const cacheQuery = (
      findMany.mock.calls[0] as unknown as [
        { select?: Record<string, unknown> },
      ]
    )[0];
    expect(cacheQuery.select).not.toHaveProperty('originPayload');

    const autoRes = await service.applyTimelineProjectionBatch(
      {
        userId: 'user-cache',
        projectionRunId: 'run-cache',
        replacementReason: 'CHRONOLOGICAL_REPLAY',
        replaceFrom: new Date('2026-05-01T00:00:00.000Z'),
        replaceTo: new Date('2026-05-02T00:00:00.000Z'),
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 270,
            value2: null,
            effectiveAt,
            projectionVersion: 1,
            projectionFingerprint: 'fp-same',
            originPayload: { sourceActivityIds: [1] },
          },
        ],
        validationCache,
      },
      tx as never,
    );
    const estRes = await service.saveTimelineEstimatesBatch(
      {
        userId: 'user-cache',
        projectionRunId: 'run-cache',
        replacementReason: 'CHRONOLOGICAL_REPLAY',
        replaceFrom: new Date('2026-05-01T00:00:00.000Z'),
        replaceTo: new Date('2026-05-02T00:00:00.000Z'),
        scopes: [{ type: UserFitnessMetricType.FTP, sport: SportType.CYCLING }],
        projections: [
          {
            type: UserFitnessMetricType.FTP,
            sport: SportType.CYCLING,
            value: 270,
            value2: null,
            effectiveAt,
            projectionVersion: 1,
            projectionFingerprint: 'fp-same',
            originPayload: { sourceActivityIds: [1] },
          },
        ],
        validationCache,
      },
      tx as never,
    );

    expect(autoRes).toEqual({
      archived: 0,
      deleted: 0,
      written: 0,
      unchanged: 1,
    });
    expect(estRes.written).toBe(1);
    // 1 cache load + 1 narrow existing check (AUTO) + 1 narrow existing check (ESTIMATED) = 3 total,
    // with zero validation rescans and zero archive hydration queries.
    expect(findMany).toHaveBeenCalledTimes(3);
    for (const [callArg] of findMany.mock.calls as unknown as Array<
      [{ select?: Record<string, unknown> }]
    >) {
      expect(callArg.select).not.toHaveProperty('originPayload');
    }
  });
});
