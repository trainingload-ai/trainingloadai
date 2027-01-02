import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { describe, expect, it, jest } from '@jest/globals';
import {
  ActivitySourceLifecycleService,
  registerHiddenActivityLinkCleaner,
  selectFallbackActivitySource,
} from '../activity-source-lifecycle.service';
import { ImportingJobService } from '../../importing/importing-job.service';

function createService(prisma: unknown) {
  const source = prisma as any;
  const transaction = source.$transaction;
  if (transaction)
    source.$transaction = (callback: any, options: any) =>
      transaction(
        async (tx: any) =>
          callback({
            ...tx,
            importSourceObject: {
              findMany: async () => [],
              ...tx.importSourceObject,
            },
            thirdPartyActivity: {
              ...source.thirdPartyActivity,
              ...tx.thirdPartyActivity,
            },
          }),
        options,
      );
  return new ActivitySourceLifecycleService(
    prisma as never,
    new ImportingJobService(importingJobRepository(prisma as never)),
  );
}

const payload = {
  source: { kind: 'FILE', sourceUid: 'manual-1' },
  identity: { dedupeKey: 'dedupe-1', datasetChecksum: 'checksum-1' },
  summary: { sportType: 'RUN', startTime: '2026-08-01T00:00:00.000Z' },
  laps: [],
  records: [],
  lengths: [],
};

describe('ActivitySourceLifecycleService', () => {
  it('scopes a personal removal to this account and all file-session source UIDs', async () => {
    const readThirdParty = jest.fn<any>().mockResolvedValue([]);
    const readSources = jest.fn<any>().mockResolvedValue([]);
    const tx = { activitySource: { findMany: readSources } };
    const prisma = {
      thirdPartyActivity: { findMany: readThirdParty },
      $transaction: async (fn: any) => fn(tx),
    };
    await createService(prisma).deactivateProviderData({
      userId: 'owner',
      provider: 'garmin',
      externalIds: ['42'],
      sourceUids: ['garmin:account-a:42'],
    });
    expect(readSources).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'owner',
          provider: 'garmin',
          OR: [
            { sourceUid: 'garmin:account-a:42' },
            { sourceUid: { startsWith: 'garmin:account-a:42#' } },
          ],
        }),
      }),
    );
    expect(readThirdParty).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            {
              rawData: {
                path: ['importProjection', 'sourceUid'],
                string_starts_with: 'garmin:account-a:42#',
              },
            },
          ]),
        }),
      }),
    );
  });
  it('selects the highest-quality source with a replayable snapshot', () => {
    const base = {
      activityId: 1,
      sourceKind: 'FILE',
      sourceUid: 'source',
      provider: null,
      externalId: null,
      sourceObjectId: 'object-1',
      isPrimary: false,
      canonicalSnapshot: { payload },
    };
    const selected = selectFallbackActivitySource([
      {
        ...base,
        id: 'low',
        createdAt: new Date('2026-01-01'),
        metadata: { datasetQuality: { version: 'v2', score: 40 } },
      },
      {
        ...base,
        id: 'high',
        createdAt: new Date('2026-01-02'),
        metadata: { datasetQuality: { version: 'v2', score: 80 } },
      },
      {
        ...base,
        id: 'no-snapshot',
        createdAt: new Date('2025-01-01'),
        metadata: { datasetQuality: { version: 'v2', score: 100 } },
        canonicalSnapshot: null,
      },
    ] as never);

    expect(selected?.id).toBe('high');
  });

  it('backfills fallback ranking from canonical payload when quality metadata is absent', () => {
    const base = {
      activityId: 1,
      sourceKind: 'FILE',
      sourceUid: 'source',
      provider: null,
      externalId: null,
      sourceObjectId: 'object-1',
      isPrimary: false,
      createdAt: new Date('2026-01-01'),
      metadata: null,
    };
    const selected = selectFallbackActivitySource([
      {
        ...base,
        id: 'summary-only',
        canonicalSnapshot: { payload },
      },
      {
        ...base,
        id: 'records',
        createdAt: new Date('2026-01-02'),
        canonicalSnapshot: {
          payload: {
            ...payload,
            summary: { ...payload.summary, elapsedTime: 60 },
            records: Array.from({ length: 60 }, () => ({ heartRate: 150 })),
          },
        },
      },
    ] as never);

    expect(selected?.id).toBe('records');
  });

  it('finds provider sources even without mappings and queues the new primary snapshot', async () => {
    const removed = {
      id: 'provider-source',
      activityId: 42,
      isPrimary: true,
    };
    const fallback = {
      id: 'manual-source',
      activityId: 42,
      sourceKind: 'FILE',
      sourceUid: 'manual-1',
      provider: null,
      externalId: null,
      sourceObjectId: 'source-object-1',
      isPrimary: false,
      createdAt: new Date('2026-01-01'),
      metadata: { datasetQuality: { version: 'v2', score: 50 } },
      canonicalSnapshot: { payload },
    };
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 0 })),
        findFirst: jest.fn(async () => null),
      },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([removed])
          .mockResolvedValueOnce([fallback]),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => fallback),
      },
      importBatchJob: {
        create: jest.fn(async () => ({ id: 'rebuild-batch' })),
      },
      importItemJob: {
        createMany: jest.fn(async () => ({ count: 1 })),
      },
      importSourceObject: { upsert: jest.fn() },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 42,
            sportType: 'RUN',
            startTime: new Date('2026-08-01T00:00:00.000Z'),
          },
        ]),
        update: jest.fn(async () => ({ id: 42 })),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      userPostProcessJob: { create: jest.fn() },
    };
    const prisma = {
      thirdPartyActivity: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await expect(
      service.deactivateProviderData({
        userId: 'user-1',
        provider: 'intervals_icu' as never,
      }),
    ).resolves.toMatchObject({ requeuedActivities: 1, activities: 0 });

    expect(tx.activitySource.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          userId: 'user-1',
          provider: 'intervals_icu',
          isActive: true,
        },
      }),
    );

    expect(tx.activitySource.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['manual-source'] } },
      data: { isPrimary: true },
    });
    expect(tx.activitySource.update).not.toHaveBeenCalled();
    expect(tx.importItemJob.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceUid: 'manual-1',
          position: 0,
          sourceRef: { kind: 'canonical_payload', payload },
          analysisRequired: true,
        }),
      ],
    });
  });

  it('reselects multiple primary sources with one pair of bulk writes', async () => {
    const removedSources = [41, 42].map((activityId) => ({
      id: `provider-${activityId}`,
      activityId,
      isPrimary: true,
    }));
    const fallbackSources = [41, 42].map((activityId) => ({
      id: `manual-${activityId}`,
      activityId,
      sourceKind: 'FILE',
      sourceUid: `manual-${activityId}`,
      provider: null,
      externalId: null,
      sourceObjectId: `source-object-${activityId}`,
      isPrimary: false,
      createdAt: new Date('2026-01-01'),
      metadata: { datasetQuality: { version: 'v2', score: 50 } },
      canonicalSnapshot: { payload },
    }));
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce(removedSources)
          .mockResolvedValueOnce(fallbackSources),
        updateMany: jest.fn(async () => ({ count: 2 })),
        update: jest.fn(),
      },
      activity: {
        findMany: jest.fn(async () =>
          [41, 42].map((id) => ({
            id,
            sportType: 'RUN',
            startTime: new Date('2026-08-01T00:00:00.000Z'),
            state: 1,
          })),
        ),
        updateMany: jest.fn(async () => ({ count: 2 })),
      },
      importSourceObject: { upsert: jest.fn() },
      importBatchJob: {
        create: jest.fn(async () => ({ id: 'rebuild-batch' })),
      },
      importItemJob: {
        createMany: jest.fn(async () => ({ count: 2 })),
      },
      userPostProcessJob: { create: jest.fn() },
    };
    const service = createService({
      thirdPartyActivity: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await expect(
      service.deactivateProviderData({
        userId: 'user-1',
        provider: 'intervals_icu' as never,
      }),
    ).resolves.toMatchObject({ requeuedActivities: 2 });

    expect(tx.activitySource.updateMany).toHaveBeenCalledWith({
      where: { activityId: { in: [41, 42] }, isPrimary: true },
      data: { isPrimary: false },
    });
    expect(tx.activitySource.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['manual-41', 'manual-42'] } },
      data: { isPrimary: true },
    });
    expect(tx.activitySource.update).not.toHaveBeenCalled();
    expect(tx.activity.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [41, 42] } },
      data: {
        processingStatus: 'MATERIALIZED',
        processingUpdatedAt: expect.any(Date),
        readyAt: null,
      },
    });
  });

  it('queues one persisted replay for a recent hidden activity', async () => {
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([{ activityId: 42 }])
          .mockResolvedValueOnce([]),
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([
            { id: 'provider-source', activityId: 42, isPrimary: true },
          ])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 42,
            sportType: 'RUN',
            startTime: new Date(),
            state: 1,
          },
        ]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      importBatchJob: {
        create: jest.fn(async () => ({ id: 'maintenance-batch' })),
      },
      importItemJob: { create: jest.fn() },
      userPostProcessJob: {
        create: jest.fn(async () => ({ id: 'maintenance-post' })),
      },
      activityRecomputeJob: {
        create: jest.fn(async () => ({ id: 'replay-hidden' })),
      },
    };
    const service = createService({
      thirdPartyActivity: {
        findMany: jest.fn(async () => [{ id: 7, externalId: 'activity-7' }]),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await expect(
      service.deactivateProviderData({
        userId: 'user-1',
        provider: 'intervals_icu' as never,
      }),
    ).resolves.toMatchObject({ activities: 1, requeuedActivities: 0 });

    expect(tx.importBatchJob.create).not.toHaveBeenCalled();
    expect(tx.importItemJob.create).not.toHaveBeenCalled();
    expect(tx.userPostProcessJob.create).not.toHaveBeenCalled();
    expect(tx.activityRecomputeJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reason: 'ACTIVITY_INPUT_CHANGED',
        recomputeFrom: expect.any(Date),
        triggerSource: 'activity_source_removed_or_reselected',
      }),
    });
  });

  it('queues correctness replay for a hidden activity older than 60 days', async () => {
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([{ activityId: 42 }])
          .mockResolvedValueOnce([]),
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([
            { id: 'provider-source', activityId: 42, isPrimary: true },
          ])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 42,
            sportType: 'RUN',
            startTime: new Date('2020-01-01T00:00:00.000Z'),
            state: 1,
          },
        ]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      importBatchJob: { create: jest.fn() },
      importItemJob: { create: jest.fn() },
      userPostProcessJob: { create: jest.fn() },
      activityRecomputeJob: {
        create: jest.fn(async () => ({ id: 'replay-old-hidden' })),
      },
    };
    const service = createService({
      thirdPartyActivity: {
        findMany: jest.fn(async () => [{ id: 7, externalId: 'activity-7' }]),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await service.deactivateProviderData({
      userId: 'user-1',
      provider: 'intervals_icu' as never,
    });

    expect(tx.importBatchJob.create).not.toHaveBeenCalled();
    expect(tx.userPostProcessJob.create).not.toHaveBeenCalled();
    expect(tx.activityRecomputeJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        recomputeFrom: new Date('2020-01-01T00:00:00.000Z'),
        triggerSource: 'activity_source_removed_or_reselected',
      }),
    });
  });

  it('does not widen a missing targeted identity into provider-wide source removal', async () => {
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      activitySource: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      activity: { findMany: jest.fn(async () => []) },
      importBatchJob: { create: jest.fn() },
      userPostProcessJob: { create: jest.fn() },
    };
    const service = createService({
      thirdPartyActivity: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await service.deactivateProviderData({
      userId: 'user-1',
      provider: 'intervals_icu' as never,
      thirdPartyActivityIds: [999],
    });

    expect(tx.activitySource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          provider: 'intervals_icu',
          OR: [{ id: { in: [] } }],
        }),
      }),
    );
  });

  it('keeps a legacy activity visible when a remaining source has no snapshot', async () => {
    const legacySource = {
      id: 'legacy-manual-source',
      activityId: 42,
      sourceKind: 'FILE',
      sourceUid: 'legacy-file',
      provider: null,
      externalId: null,
      sourceObjectId: null,
      isPrimary: false,
      createdAt: new Date('2020-01-01T00:00:00.000Z'),
      metadata: null,
      canonicalSnapshot: null,
    };
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([{ activityId: 42 }])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findFirst: jest.fn(async () => null),
      },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([
            { id: 'provider-source', activityId: 42, isPrimary: true },
          ])
          .mockResolvedValueOnce([legacySource]),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => legacySource),
      },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 42,
            sportType: 'RUN',
            startTime: new Date('2020-01-01T00:00:00.000Z'),
          },
        ]),
        update: jest.fn(),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      importBatchJob: { create: jest.fn() },
      importItemJob: { create: jest.fn() },
      userPostProcessJob: { create: jest.fn() },
    };
    const service = createService({
      thirdPartyActivity: {
        findMany: jest.fn(async () => [{ id: 7, externalId: 'activity-7' }]),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await expect(
      service.deactivateProviderData({
        userId: 'user-1',
        provider: 'intervals_icu' as never,
      }),
    ).resolves.toMatchObject({ activities: 0, requeuedActivities: 0 });

    expect(tx.activitySource.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [legacySource.id] } },
      data: { isPrimary: true },
    });
    expect(tx.activitySource.update).not.toHaveBeenCalled();
    expect(tx.activity.update).not.toHaveBeenCalled();
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
    expect(tx.importBatchJob.create).not.toHaveBeenCalled();
  });

  it('does not reactivate a user-hidden activity while reselecting a provider fallback', async () => {
    const fallback = {
      id: 'manual-source',
      activityId: 42,
      sourceKind: 'FILE',
      sourceUid: 'manual-1',
      provider: null,
      externalId: null,
      sourceObjectId: 'source-object-1',
      isPrimary: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      metadata: { datasetQuality: { version: 'v2', score: 50 } },
      canonicalSnapshot: { payload },
    };
    const tx = {
      activityThirdPartyMapping: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      thirdPartyActivity: { updateMany: jest.fn(async () => ({ count: 0 })) },
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValueOnce([
            { id: 'provider-source', activityId: 42, isPrimary: true },
          ])
          .mockResolvedValueOnce([fallback]),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => fallback),
      },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 42,
            sportType: 'RUN',
            startTime: new Date('2026-08-01T00:00:00.000Z'),
            state: 0,
          },
        ]),
        update: jest.fn(),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      importBatchJob: { create: jest.fn() },
      importItemJob: { create: jest.fn() },
      userPostProcessJob: { create: jest.fn() },
    };
    const service = createService({
      thirdPartyActivity: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await service.deactivateProviderData({
      userId: 'user-1',
      provider: 'intervals_icu' as never,
    });

    expect(tx.activitySource.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [fallback.id] } },
      data: { isPrimary: true },
    });
    expect(tx.activitySource.update).not.toHaveBeenCalled();
    expect(tx.activity.update).not.toHaveBeenCalled();
    expect(tx.importBatchJob.create).not.toHaveBeenCalled();
  });
});

describe('delayed provider cleanup scope', () => {
  it('limits reads to the disconnected remote account and records predating disconnect', async () => {
    const before = new Date('2026-11-16T01:00:00Z');
    const readThirdParty = jest.fn<any>().mockResolvedValue([]),
      readSources = jest.fn<any>().mockResolvedValue([]);
    const service = createService({
      thirdPartyActivity: { findMany: readThirdParty },
      $transaction: async (fn: any) =>
        fn({ activitySource: { findMany: readSources } }),
    });
    await service.deactivateProviderData({
      userId: 'user',
      provider: 'strava',
      accountRef: 'athlete-A',
      before,
    });
    expect(readThirdParty).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          externalUserId: 'athlete-A',
          updatedAt: { lte: before },
        }),
      }),
    );
    expect(readSources).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          accountRef: 'athlete-A',
          AND: [
            {
              OR: [
                { lastImportedAt: { lte: before } },
                { lastImportedAt: null, createdAt: { lte: before } },
              ],
            },
          ],
        }),
      }),
    );
  });

  it('unlinks active plan workout links directly inside the transaction when hiding activities without PlanModule cleaner registered', async () => {
    registerHiddenActivityLinkCleaner(null);
    const removed = {
      id: 'source-only',
      activityId: 901,
      sourceKind: 'INTERVALS_ICU',
      sourceUid: 'intervals:901',
      provider: 'intervals_icu',
      externalId: '901',
      sourceObjectId: 'obj-901',
      isPrimary: true,
      createdAt: new Date('2026-12-30T00:00:00Z'),
      metadata: null,
      canonicalSnapshot: null,
    };
    const linkFindMany = jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([{ planWorkoutId: 'w-auto-done' }])
      .mockResolvedValueOnce([]);
    const linkUpdateMany = jest.fn(async () => ({ count: 1 }));
    const workoutUpdateMany = jest.fn(async () => ({ count: 1 }));
    const tx = {
      $queryRaw: jest.fn(async () => []),
      activitySource: {
        findMany: jest
          .fn<(...args: unknown[]) => Promise<unknown[]>>()
          .mockResolvedValueOnce([removed])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activityThirdPartyMapping: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      thirdPartyActivity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 901,
            state: 1,
            sportType: 'CYCLING',
            startTime: new Date('2026-12-30T10:00:00Z'),
          },
        ]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      planWorkoutActivityLink: {
        findMany: linkFindMany,
        updateMany: linkUpdateMany,
      },
      planWorkout: {
        updateMany: workoutUpdateMany,
      },
      activityRecomputeJob: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: 'replay-901' })),
      },
    };
    const service = createService({
      thirdPartyActivity: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    } as never);

    await service.deactivateProviderData({
      userId: 'user-hide-fallback',
      provider: 'intervals_icu' as never,
    });

    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: {
        activityId: { in: [901] },
        unlinkedAt: null,
      },
      data: { unlinkedAt: expect.any(Date) },
    });
    expect(workoutUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['w-auto-done'] }, status: 'DONE' },
      data: {
        status: 'PLANNED',
        completedAt: null,
        revision: { increment: 1 },
      },
    });
  });
});
