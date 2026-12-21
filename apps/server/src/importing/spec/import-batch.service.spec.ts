import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import {
  ExternalArchiveRegistrationError,
  ImportBatchService,
} from '../import-batch.service';
import { ImportingJobService } from '../importing-job.service';

describe('ImportBatchService', () => {
  function stableChecksum(value: unknown) {
    return createHash('sha256')
      .update(JSON.stringify(JSON.parse(JSON.stringify(value))))
      .digest('hex');
  }

  function createService() {
    const prisma = {
      $queryRaw: jest.fn(async () => []),
      $executeRaw: jest.fn(async () => 1),
      $transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) =>
        work(prisma),
      ),
      t_user: {
        findUnique: jest.fn(async () => ({
          accountDeletionRequestedAt: null,
        })),
      },
      importSourceObject: {
        findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        findMany: jest.fn(async () => []),
        createMany: jest.fn(async (args: { data?: unknown[] }) => ({
          count: args.data?.length ?? 0,
        })),
        update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        upsert: jest.fn(async (args: any) => ({
          id: `source-${args.create.sourceUid}`,
        })),
      },
      importItemJob: {
        findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        findMany: jest.fn(async () => []),
        count: jest.fn(async () => 0),
        aggregate: jest.fn(async () => ({ _max: { position: null } })),
        groupBy: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        createMany: jest.fn(async (args: { data?: unknown[] }) => ({
          count: args.data?.length ?? 0,
        })),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      importEventLog: {
        create: jest.fn(async () => ({ id: 'event-1' })),
      },
      activitySource: {
        findUnique: jest.fn(async () => ({
          isActive: true,
        })),
        findMany: jest.fn(async () => []),
      },
      importBatchJob: {
        findFirst: jest.fn(async () => ({ id: 'batch-1', userId: 'user-1' })),
        create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      },
      userPostProcessJob: {
        findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      },
    };
    const storage = {
      uploadFile: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    };
    const i18n = {
      t: jest.fn((key: string) => key),
    };
    const externalActivityRouter = {
      routeIntervalsDiscovery: jest.fn(async () => ({
        kind: 'IMPORT_VIA_DISCOVERY_PROVIDER',
      })),
    };

    return {
      i18n,
      prisma,
      service: new ImportBatchService(
        prisma as never,
        storage as never,
        i18n as never,
        new ImportingJobService(importingJobRepository(prisma as never)),
        { users: () => prisma.t_user } as never,
        externalActivityRouter as never,
      ),
      storage,
      externalActivityRouter,
    };
  }

  function simulateBatch(
    prisma: ReturnType<typeof createService>['prisma'],
    id: string,
    totalCount = 0,
  ) {
    let batch = {
      id,
      userId: 'user-1',
      status: 'RUNNING',
      totalCount,
      summary: { stage: totalCount ? 'REGISTERING' : 'SCANNING' },
    };
    prisma.importBatchJob.findFirst.mockImplementation(async () => batch);
    prisma.importBatchJob.findUnique.mockImplementation(async () => batch);
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      batch = { ...batch, ...args.data };
      return batch;
    });
  }

  it('does not create new import work after account deletion is accepted', async () => {
    const { prisma, service } = createService();
    prisma.t_user.findUnique.mockResolvedValueOnce({
      accountDeletionRequestedAt: new Date(),
    });

    await expect(
      service.createExternalProviderImportBatch({
        userId: 'user-1',
        sourceKind: 'FILE',
        provider: 'intervals_icu',
        candidates: [],
        requestContext: { source: 'test' },
      }),
    ).rejects.toThrow('ACCOUNT_DELETION_IN_PROGRESS');
    expect(prisma.importBatchJob.create).not.toHaveBeenCalled();
  });

  it('exposes only the safe ownership-conflict classification and localized message', async () => {
    const { prisma, service } = createService();
    (prisma.importItemJob.findMany as jest.Mock).mockResolvedValueOnce([
      {
        id: 'item',
        status: 'DEAD',
        lastErrorCode: 'IMPORT_IDENTITY_CONFLICT',
        lastError: 'private upstream identity',
      },
    ] as never);
    const result = await service.getBatchItems('batch-1', 'user-1');
    expect(result.items[0]).toMatchObject({
      lastErrorCode: 'IMPORT_IDENTITY_CONFLICT',
      lastError: 'common.error.import_identity_conflict',
    });
  });

  it('returns safe external source reasons for skipped, denied and transient attempts', async () => {
    const { prisma, service } = createService();
    (prisma.importItemJob.findMany as jest.Mock).mockResolvedValueOnce([
      {
        status: 'SKIPPED',
        outcome: 'UPSTREAM_DATA_UNAVAILABLE',
        lastError: 'private',
      },
      {
        status: 'DEAD',
        outcome: 'UPSTREAM_ACCESS_DENIED',
        lastError: 'private',
      },
      {
        status: 'FAILED',
        outcome: 'UPSTREAM_FETCH_FAILED',
        lastError: 'private',
      },
    ] as never);
    const result = await service.getBatchItems('batch-1', 'user-1');
    expect(result.items.map((item) => item.lastErrorCode)).toEqual([
      'IMPORT_SOURCE_UNAVAILABLE',
      'IMPORT_SOURCE_ACCESS_DENIED',
      'IMPORT_SOURCE_FETCH_FAILED',
    ]);
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('does not expose persisted worker diagnostics or internal error codes', async () => {
    const { prisma, service } = createService();
    (prisma.importItemJob.findMany as jest.Mock).mockResolvedValueOnce([
      {
        id: 'item-1',
        status: 'DEAD',
        lastErrorCode: 'P2003',
        lastError:
          'Invalid prisma.create() at /Users/private/server.ts:42 SELECT password FROM users',
      },
      {
        id: 'item-2',
        status: 'SKIPPED',
        lastErrorCode: 'spawned_child_items',
        lastError: '/private/internal/path',
      },
    ] as never);
    const result = await service.getBatchItems('batch-1', 'user-1');
    expect(result.items[0]).toMatchObject({
      lastErrorCode: 'IMPORT_PROCESSING_FAILED',
      lastError: 'common.error.internal',
    });
    expect(result.items[1]).toMatchObject({
      lastErrorCode: null,
      lastError: null,
    });
    expect(JSON.stringify(result)).not.toMatch(
      /prisma|\/Users|\/private|SELECT|P2003/,
    );
  });

  it('does not finish a batch while its remaining files are being registered', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValueOnce({
      id: 'batch-1',
      userId: 'user-1',
      totalCount: 73,
      startedAt: null,
    });
    prisma.importItemJob.groupBy.mockResolvedValueOnce([
      { status: 'DEAD', _count: { _all: 1 } },
    ]);
    await service.refreshBatchProgress('batch-1');
    expect(prisma.importBatchJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalCount: 73,
          status: 'RUNNING',
          completedAt: null,
        }),
      }),
    );
    expect(prisma.userPostProcessJob.upsert).not.toHaveBeenCalled();
  });

  it('registers uploaded files with bounded concurrent workers and stable positions', async () => {
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const { prisma, service, storage } = createService();
    prisma.importBatchJob.create.mockResolvedValueOnce({ id: 'batch-1' });
    storage.uploadFile.mockImplementation(
      async (file: { originalname: string }) => ({
        fileKey: `uploads/${file.originalname}`,
      }),
    );
    prisma.importSourceObject.upsert.mockImplementation(
      async (args: { create: { fileName: string } }) => ({
        id: `source-${args.create.fileName}`,
      }),
    );
    prisma.importItemJob.create.mockImplementation(
      async (args: { data: { position: number } }) => ({
        id: `item-${args.data.position}`,
      }),
    );

    try {
      await service.createFileImportBatch({
        userId: 'user-1',
        postProcessPolicy: {
          suppressAthleteStateReassessment: true,
          suppressThirdPartyExport: true,
        },
        files: [
          {
            originalname: 'first.fit',
            buffer: Buffer.from('first'),
            size: 5,
            mimetype: 'application/octet-stream',
          },
          {
            originalname: 'second.fit',
            buffer: Buffer.from('second'),
            size: 6,
            mimetype: 'application/octet-stream',
          },
        ] as Express.Multer.File[],
      });

      expect(storage.uploadFile).toHaveBeenCalledTimes(2);
      expect(prisma.importBatchJob.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            requestContext: expect.objectContaining({
              source: 'upload',
              fileCount: 2,
              suppressAthleteStateReassessment: true,
              suppressThirdPartyExport: true,
            }),
          }),
        }),
      );
      expect(prisma.importItemJob.create).toHaveBeenCalledTimes(2);
      expect(
        prisma.importItemJob.create.mock.calls
          .map(
            ([call]) => (call as { data: { position: number } }).data.position,
          )
          .sort(),
      ).toEqual([0, 1]);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('builds post-process ranges from DONE items only', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValue({
      id: 'batch-1',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      items: [],
    });
    prisma.userPostProcessJob.findUnique.mockResolvedValue(null);
    prisma.userPostProcessJob.upsert.mockResolvedValue({
      id: 'post-1',
      status: 'PENDING',
    });
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-1' });

    await service.createPostProcessJob('batch-1');

    expect(prisma.importBatchJob.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          items: expect.objectContaining({
            where: {
              activityId: { not: null },
              analysisRequired: true,
              status: 'DONE',
            },
          }),
        }),
      }),
    );
  });

  it('covers the complete correctness range, including historical activities', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-07T00:00:00.000Z'));
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValue({
      id: 'batch-window',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 2,
      successCount: 2,
      failedCount: 0,
      skippedCount: 0,
      requestContext: {
        globalRefreshCandidates: [
          { sportType: 'SWIM', startTime: '2026-08-01T00:00:00.000Z' },
        ],
      },
      items: [
        {
          activity: {
            sportType: 'RUN',
            startTime: new Date('2026-07-01T00:00:00.000Z'),
          },
        },
        {
          activity: {
            sportType: 'CYCLING',
            startTime: new Date('2026-01-01T00:00:00.000Z'),
          },
        },
      ],
    });
    prisma.userPostProcessJob.findUnique.mockResolvedValue(null);
    prisma.userPostProcessJob.upsert.mockResolvedValue({
      id: 'post-window',
      status: 'PENDING',
    });
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-window' });

    try {
      await service.createPostProcessJob('batch-window');

      expect(prisma.userPostProcessJob.upsert).toHaveBeenCalledWith({
        where: { batchJobId: 'batch-window' },
        update: {},
        create: expect.objectContaining({
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-08-01T00:00:00.000Z'),
          affectedSportTypes: ['CYCLING', 'RUN', 'SWIM'],
          summary: expect.objectContaining({
            correctnessReplayActivityCount: 3,
          }),
        }),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('replays an old-only import batch instead of leaving it unanalyzed', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-07T00:00:00.000Z'));
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValue({
      id: 'batch-old-only',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      requestContext: {},
      items: [
        {
          activity: {
            sportType: 'RUN',
            startTime: new Date('2026-01-01T00:00:00.000Z'),
          },
        },
      ],
    });
    prisma.userPostProcessJob.upsert.mockResolvedValue({
      id: 'post-old-only',
      status: 'PENDING',
    });
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-old-only' });

    try {
      await service.createPostProcessJob('batch-old-only');

      expect(prisma.userPostProcessJob.upsert).toHaveBeenCalledWith({
        where: { batchJobId: 'batch-old-only' },
        update: {},
        create: expect.objectContaining({
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-01-01T00:00:00.000Z'),
          affectedSportTypes: ['RUN'],
          summary: expect.objectContaining({
            correctnessReplayActivityCount: 1,
          }),
        }),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not regress a completed post-process batch to POST_PROCESSING', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValue({
      id: 'batch-completed',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      requestContext: {},
      items: [],
    });
    prisma.userPostProcessJob.upsert.mockResolvedValue({
      id: 'post-completed',
      status: 'COMPLETED',
    });

    await service.createPostProcessJob('batch-completed');

    expect(prisma.importBatchJob.update).not.toHaveBeenCalled();
  });

  it('requeues a completed external source after deletion made it inactive', async () => {
    const { prisma, service } = createService();
    prisma.importItemJob.findMany.mockResolvedValueOnce([
      { sourceUid: 'external:user-1:activity-1', status: 'DONE' },
    ] as never);
    prisma.activitySource.findMany.mockResolvedValueOnce([]);

    await expect(
      service.shouldQueueExternalArchiveSource({
        userId: 'user-1',
        sourceKind: 'FILE',
        sourceUid: 'external:user-1:activity-1',
      }),
    ).resolves.toBe(true);
  });

  it('preserves the declared total until all source items have been registered', async () => {
    const { prisma, service } = createService();
    const startedAt = new Date('2026-08-07T00:00:00.000Z');
    prisma.importBatchJob.findUnique.mockResolvedValue({
      id: 'batch-progress',
      userId: 'user-1',
      totalCount: 99,
      startedAt,
    });
    prisma.importItemJob.groupBy.mockResolvedValue([
      { status: 'DONE', _count: { _all: 2 } },
      { status: 'QUEUED', _count: { _all: 1 } },
      { status: 'SKIPPED', _count: { _all: 1 } },
    ]);
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-progress' });

    await service.refreshBatchProgress('batch-progress');

    expect(prisma.importItemJob.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.importBatchJob.update).toHaveBeenCalledWith({
      where: { id: 'batch-progress' },
      data: {
        totalCount: 99,
        successCount: 2,
        failedCount: 0,
        skippedCount: 1,
        status: 'RUNNING',
        startedAt,
        completedAt: null,
      },
    });
  });

  it('creates Intervals.icu import source objects and item jobs for new list activities', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-06T10:30:00.000Z'));
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const { prisma, service } = createService();
    const activity1 = {
      id: 'activity-1',
      name: 'Threshold run',
      start_date: '2026-07-05T06:00:00Z',
    };
    const activity2 = {
      id: 'activity-2',
      name: 'Recovery ride',
      start_date_local: '2026-07-06T18:00:00',
    };
    prisma.importSourceObject.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    prisma.importItemJob.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    prisma.importBatchJob.create.mockResolvedValueOnce({
      id: 'batch-1',
    });
    prisma.importSourceObject.upsert.mockImplementation(async (args: any) => ({
      id:
        args.create.externalId === 'activity-1'
          ? 'source-object-1'
          : 'source-object-2',
    }));
    prisma.importItemJob.create
      .mockResolvedValueOnce({ id: 'item-1' })
      .mockResolvedValueOnce({ id: 'item-2' });

    try {
      await expect(
        service.createIntervalsIcuImportBatch({
          userId: 'user-1',
          connectionId: 'connection-1',
          activities: [activity1, { id: '' }, activity2],
          reason: 'scheduled',
        }),
      ).resolves.toEqual({
        batch: { id: 'batch-1' },
        totalDiscovered: 2,
        queuedCount: 2,
        skippedCount: 0,
        directlyQueued: 2,
        routedToOrigin: 0,
        mirrorsCreated: 0,
        alreadyResolved: 0,
        duplicateOrRunning: 0,
      });

      expect(prisma.importBatchJob.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          sourceKind: 'INTERVALS_ICU',
          status: 'QUEUED',
          totalCount: 2,
          requestContext: {
            source: 'intervals_icu',
            reason: 'scheduled',
            connectionId: 'connection-1',
            totalDiscovered: 2,
          },
        },
      });
      expect(prisma.importSourceObject.upsert).toHaveBeenNthCalledWith(1, {
        where: {
          import_source_object_identity_unique: {
            userId: 'user-1',
            sourceKind: 'INTERVALS_ICU',
            sourceUid: 'intervals_icu:user-1:activity-1',
          },
        },
        create: expect.objectContaining({
          userId: 'user-1',
          sourceKind: 'INTERVALS_ICU',
          provider: 'intervals_icu',
          sourceUid: 'intervals_icu:user-1:activity-1',
          accountRef: '0',
          externalId: 'activity-1',
          objectType: 'third_party_activity_file',
          rawChecksum: null,
          rawPayload: {
            listActivity: activity1,
            connectionId: 'connection-1',
          },
          metadata: {
            connectionId: 'connection-1',
            listChecksum: expect.any(String),
            listActivityName: 'Threshold run',
            listActivityStartDate: '2026-07-05T06:00:00Z',
          },
          discoveredAt: new Date('2026-07-06T10:30:00.000Z'),
          lastSeenAt: new Date('2026-07-06T10:30:00.000Z'),
          sourceUpdatedAt: new Date('2026-07-06T10:30:00.000Z'),
        }),
        update: expect.objectContaining({
          provider: 'intervals_icu',
          accountRef: '0',
          externalId: 'activity-1',
          objectType: 'third_party_activity_file',
          rawPayload: {
            listActivity: activity1,
            connectionId: 'connection-1',
          },
          metadata: expect.objectContaining({
            connectionId: 'connection-1',
            listActivityName: 'Threshold run',
          }),
          lastSeenAt: new Date('2026-07-06T10:30:00.000Z'),
          sourceUpdatedAt: new Date('2026-07-06T10:30:00.000Z'),
        }),
      });
      expect(
        prisma.importSourceObject.upsert.mock.calls[0]?.[0]?.update,
      ).not.toHaveProperty('rawChecksum');
      expect(prisma.importItemJob.create).toHaveBeenNthCalledWith(1, {
        data: {
          batchJobId: 'batch-1',
          userId: 'user-1',
          sourceObjectId: 'source-object-1',
          sourceKind: 'INTERVALS_ICU',
          sourceUid: 'intervals_icu:user-1:activity-1',
          position: 0,
          status: 'QUEUED',
          sourceRevision: expect.any(String),
          sourceRef: {
            externalId: 'activity-1',
            connectionId: 'connection-1',
          },
        },
      });
      expect(prisma.importItemJob.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          data: expect.objectContaining({
            sourceObjectId: 'source-object-2',
            sourceUid: 'intervals_icu:user-1:activity-2',
            position: 1,
          }),
        }),
      );
    } finally {
      jest.useRealTimers();
      logSpy.mockRestore();
    }
  });

  it('skips unchanged completed or currently running Intervals.icu activities', async () => {
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const { prisma, service } = createService();
    const unchangedActivity = { id: 'done-activity', name: 'Done' };
    const runningActivity = { id: 'running-activity', name: 'Running' };
    const newActivity = { id: 'new-activity', name: 'New' };
    prisma.importSourceObject.findMany.mockResolvedValueOnce([
      {
        id: 'source-object-done',
        sourceUid: 'intervals_icu:user-1:done-activity',
        rawChecksum: null,
        metadata: {
          listChecksum: stableChecksum(unchangedActivity),
        },
      },
    ]);
    prisma.importItemJob.findMany.mockResolvedValueOnce([
      {
        sourceUid: 'intervals_icu:user-1:done-activity',
        status: 'DONE',
      },
      {
        sourceUid: 'intervals_icu:user-1:running-activity',
        status: 'NORMALIZING',
      },
    ]);
    prisma.activitySource.findMany.mockResolvedValueOnce([
      { sourceUid: 'intervals_icu:user-1:done-activity' },
    ]);
    prisma.importItemJob.findFirst.mockImplementation(async (args: any) =>
      args.where.sourceObjectId ===
      'source-intervals_icu:user-1:running-activity'
        ? {
            id: 'running-item',
            status: 'NORMALIZING',
            batchJob: { id: 'running-batch' },
          }
        : null,
    );
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-1' });
    prisma.importBatchJob.create.mockResolvedValueOnce({
      id: 'batch-1',
    });

    prisma.importItemJob.create.mockResolvedValueOnce({ id: 'item-new' });

    try {
      await expect(
        service.createIntervalsIcuImportBatch({
          userId: 'user-1',
          connectionId: 'connection-1',
          activities: [unchangedActivity, runningActivity, newActivity],
          reason: 'manual',
        }),
      ).resolves.toEqual({
        batch: { id: 'batch-1' },
        totalDiscovered: 3,
        queuedCount: 1,
        skippedCount: 2,
        directlyQueued: 1,
        routedToOrigin: 0,
        mirrorsCreated: 0,
        alreadyResolved: 0,
        duplicateOrRunning: 2,
      });
      expect(prisma.importBatchJob.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          sourceKind: 'INTERVALS_ICU',
          totalCount: 2,
          requestContext: expect.objectContaining({
            totalDiscovered: 3,
          }),
        }),
      });
      expect(prisma.importSourceObject.upsert).toHaveBeenCalledTimes(5);
      expect(prisma.importItemJob.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          sourceUid: 'intervals_icu:user-1:new-activity',
          position: 0,
        }),
      });
    } finally {
      logSpy.mockRestore();
    }
  });
  it('separates identical Intervals activity IDs from different linked accounts', async () => {
    const { service, prisma } = createService();
    prisma.importItemJob.create.mockResolvedValue({ id: 'item' });
    prisma.userPostProcessJob.upsert.mockResolvedValue({ id: 'post' });
    prisma.importBatchJob.create.mockResolvedValue({
      id: 'batch',
      userId: 'user-1',
    });
    for (const athleteId of ['athlete-A', 'athlete-B'])
      await service.createIntervalsIcuImportBatch({
        userId: 'user-1',
        connectionId: 'connection',
        authorization: {
          connectionId: 'connection',
          userId: 'user-1',
          athleteId,
          revision: 'grant',
        },
        activities: [{ id: 'same-remote-id' }],
      });
    const calls = prisma.importSourceObject.upsert.mock.calls as any[];
    const identities = new Map(
      calls.map(([args]) => [args.create.accountRef, args.create.sourceUid]),
    );
    expect(identities.size).toBe(2);
    expect(identities.get('athlete-A')).not.toBe(identities.get('athlete-B'));
  });

  it('registers >= 2,500 external archive files in chunked 30s transactions with REGISTERING barrier and idempotent retries', async () => {
    const { prisma, service } = createService();
    const fileCount = 2500;
    const files = Array.from({ length: fileCount }, (_, index) => ({
      sourceUid: `garmin:user-1:act-${index}`,
      externalId: `act-${index}`,
      fileName:
        index % 2 === 0
          ? `13800138000_activity_${index}.fit`
          : `alice.runner@example.com_${index}.fit`,
      fileKey: `2026/12/21/key-${index}.fit`,
      checksum: `checksum-${index}`,
      size: 1024,
      archivePath: `DI_CONNECT/act-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
      metadata: { index },
    }));

    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string }
    >();
    const storedItems = new Map<
      string,
      { sourceUid: string; sourceObjectId: string; position: number }
    >();
    let batchState: Record<string, unknown> = {
      id: 'batch-1',
      userId: 'user-1',
      status: 'RUNNING',
      totalCount: 0,
      summary: { stage: 'SCANNING' },
    };
    const callOrder: string[] = [];

    prisma.importBatchJob.findFirst.mockImplementation(async () => batchState);
    prisma.importBatchJob.findUnique.mockImplementation(async () => batchState);
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      batchState = { ...batchState, ...args.data };
      if (args.data.summary?.stage === 'REGISTERING') {
        callOrder.push(
          `batch.enter.REGISTERING.totalCount=${args.data.totalCount}`,
        );
      } else {
        callOrder.push(`batch.release.${args.data.summary?.stage}`);
      }
      return batchState;
    });

    const chunkTxOptions: Array<{ timeout?: number; maxWait?: number }> = [];
    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>, options?: any) => {
        if (options?.timeout === 30_000) {
          chunkTxOptions.push(options);
          callOrder.push('chunk.tx');
        }
        return work(prisma);
      },
    );

    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requestedKeys = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter((entry) => requestedKeys.has(entry.fileKey))
          .map((entry) => ({
            fileKey: entry.fileKey,
            rawStorageKey: entry.fileKey,
          }));
      }
      const requested = args.where.sourceUid.in as string[];
      return requested
        .map((uid) => storedSources.get(uid))
        .filter(
          (
            entry,
          ): entry is { id: string; sourceUid: string; fileKey: string } =>
            Boolean(entry),
        );
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        let count = 0;
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `source-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
            });
            count += 1;
          }
        }
        return { count };
      },
    );
    prisma.importSourceObject.update.mockImplementation(async (args: any) => ({
      id: args.where.id,
    }));

    prisma.importItemJob.count.mockImplementation(async () => storedItems.size);
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      if (args.where.sourceObjectId?.in) {
        const objSet = new Set(args.where.sourceObjectId.in as string[]);
        return Array.from(storedItems.values()).filter((item) =>
          objSet.has(item.sourceObjectId),
        );
      }
      const orClauses = (args.where.OR ?? []) as Array<{
        sourceUid?: { in: string[] };
        sourceObjectId?: { in: string[] };
        position?: { in: number[] };
      }>;
      const uidSet = new Set(orClauses.flatMap((c) => c.sourceUid?.in ?? []));
      const objSet = new Set(
        orClauses.flatMap((c) => c.sourceObjectId?.in ?? []),
      );
      const posSet = new Set(orClauses.flatMap((c) => c.position?.in ?? []));
      return Array.from(storedItems.values()).filter(
        (item) =>
          uidSet.has(item.sourceUid) ||
          objSet.has(item.sourceObjectId) ||
          posSet.has(item.position),
      );
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      let count = 0;
      for (const row of args.data as Array<{
        sourceUid: string;
        sourceObjectId: string;
        position: number;
      }>) {
        const key = `${row.position}:${row.sourceUid}`;
        if (!storedItems.has(key)) {
          storedItems.set(key, {
            sourceUid: row.sourceUid,
            sourceObjectId: row.sourceObjectId,
            position: row.position,
          });
          count += 1;
        }
      }
      return { count };
    });

    await service.registerExternalArchiveFiles({
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING', queuedCount: fileCount },
    });

    // Entry lock must establish REGISTERING barrier + totalCount before chunk 1.
    expect(callOrder[0]).toBe('batch.enter.REGISTERING.totalCount=2500');
    expect(callOrder.at(-1)).toBe('batch.release.IMPORTING');
    expect(chunkTxOptions).toHaveLength(13);
    for (const options of chunkTxOptions) {
      expect(options).toEqual({ timeout: 30_000, maxWait: 10_000 });
    }
    expect(storedSources.size).toBe(fileCount);
    expect(storedItems.size).toBe(fileCount);

    // Exactly one redacted summary event log entry, zero per-item event logs.
    expect(prisma.importEventLog.create).toHaveBeenCalledTimes(1);
    const serializedEvent = JSON.stringify(
      prisma.importEventLog.create.mock.calls[0]?.[0],
    );
    expect(serializedEvent).not.toContain('13800138000');
    expect(serializedEvent).not.toContain('alice.runner@example.com');
    expect(prisma.importEventLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        batchJobId: 'batch-1',
        userId: 'user-1',
        stage: 'SOURCE_REGISTERED',
        data: expect.objectContaining({
          totalFiles: 2500,
          uniqueFiles: 2500,
          queuedCount: 2500,
          newlyQueuedCount: 2500,
          alreadyRegisteredCount: 0,
          duplicateInputCount: 0,
          skippedDuplicateCount: 0,
          chunkCount: 13,
        }),
      }),
    });

    // Re-running registration for the same batch must be idempotent.
    prisma.importEventLog.create.mockClear();
    prisma.importItemJob.createMany.mockClear();

    const replay = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING', queuedCount: fileCount },
    });

    expect(storedItems.size).toBe(fileCount);
    expect(prisma.importItemJob.createMany).not.toHaveBeenCalled();
    expect(replay).toMatchObject({ published: false, newlyQueuedCount: 0 });
    expect(prisma.importEventLog.create).not.toHaveBeenCalled();
  });

  it('reports committedFileKeys on chunk-2 P2028 failure and lets callers filter referenced keys via findReferencedStorageKeys', async () => {
    const { prisma, service } = createService();
    const files = Array.from({ length: 202 }, (_, index) => ({
      sourceUid: `garmin:user-1:act-${index}`,
      fileName: `act-${index}.fit`,
      fileKey: `2026/12/21/key-${index}.fit`,
      checksum: `sum-${index}`,
      size: 100,
      archivePath: `act-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string }
    >();
    simulateBatch(prisma, 'batch-p2028');
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requestedKeys = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter((s) => requestedKeys.has(s.fileKey))
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.fileKey }));
      }
      const uids = args.where.sourceUid.in as string[];
      return uids
        .map((uid) => storedSources.get(uid))
        .filter((s): s is { id: string; sourceUid: string; fileKey: string } =>
          Boolean(s),
        );
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          storedSources.set(row.sourceUid, {
            id: `src-${row.sourceUid}`,
            sourceUid: row.sourceUid,
            fileKey: row.fileKey,
          });
        }
        return { count: args.data.length };
      },
    );

    let chunkAttempt = 0;
    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>, options?: any) => {
        if (options?.timeout === 30_000) {
          chunkAttempt += 1;
          if (chunkAttempt === 2) {
            throw Object.assign(new Error('Transaction not found'), {
              code: 'P2028',
            });
          }
        }
        return work(prisma);
      },
    );

    let caughtError: unknown;
    try {
      await service.registerExternalArchiveFiles({
        batchJobId: 'batch-p2028',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files,
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(ExternalArchiveRegistrationError);
    const regError = caughtError as ExternalArchiveRegistrationError;
    expect(regError.code).toBe('P2028');
    expect(regError.committedFileKeys).toHaveLength(200);
    expect(regError.committedFileKeys).toContain('2026/12/21/key-0.fit');
    expect(regError.committedFileKeys).toContain('2026/12/21/key-199.fit');
    expect(regError.committedFileKeys).not.toContain('2026/12/21/key-200.fit');
    expect(regError.committedFileKeys).not.toContain('2026/12/21/key-201.fit');

    const referenced = await service.findReferencedStorageKeys({
      userId: 'user-1',
      fileKeys: files.map((f) => f.fileKey),
    });
    expect(referenced).toHaveLength(200);
    const unreferenced = files
      .map((f) => f.fileKey)
      .filter((key) => !referenced.includes(key));
    expect(unreferenced).toEqual([
      '2026/12/21/key-200.fit',
      '2026/12/21/key-201.fit',
    ]);
  });

  it('does not throw or trigger rollback when post-publication summary importEventLog write fails', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const { prisma, service } = createService();
    const storedSources = new Map<string, { id: string; sourceUid: string }>();
    const storedItems: Array<{
      sourceObjectId: string;
      sourceUid: string;
      position: number;
    }> = [];

    simulateBatch(prisma, 'batch-event-fail');
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) =>
      (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean),
    );
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{ sourceUid: string }>) {
          if (storedSources.has(row.sourceUid)) continue;
          storedSources.set(row.sourceUid, {
            id: `src-${row.sourceUid}`,
            sourceUid: row.sourceUid,
          });
        }
        return { count: args.data.length };
      },
    );
    prisma.importItemJob.findMany.mockImplementation(async () => storedItems);
    prisma.importItemJob.count.mockImplementation(
      async () => storedItems.length,
    );
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        sourceObjectId: string;
        sourceUid: string;
        position: number;
      }>) {
        storedItems.push(row);
      }
      return { count: args.data.length };
    });
    prisma.importEventLog.create.mockRejectedValueOnce(
      Object.assign(
        new Error('Transient error for alice@example.com 13800138000'),
        { code: 'P1001' },
      ),
    );

    try {
      await expect(
        service.registerExternalArchiveFiles({
          batchJobId: 'batch-event-fail',
          userId: 'user-1',
          sourceKind: 'GARMIN' as never,
          provider: 'garmin' as never,
          files: [
            {
              sourceUid: 'garmin:user-1:act-1',
              fileName: 'alice@example.com_13800138000.fit',
              fileKey: '2026/12/21/uuid.fit',
              checksum: 'abc',
              size: 10,
              archivePath: 'act-1.fit',
              objectType: 'third_party_activity_file',
            },
          ],
          completedRequestContext: { archive: { stage: 'COMPLETED' } },
          emptySummary: { stage: 'COMPLETED' },
          runningSummary: { stage: 'IMPORTING' },
        }),
      ).resolves.toMatchObject({ id: 'batch-event-fail', status: 'RUNNING' });

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const serialized = JSON.stringify(warnSpy.mock.calls);
      expect(serialized).toContain('P1001');
      expect(serialized).not.toContain('alice@example.com');
      expect(serialized).not.toContain('13800138000');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('relocates incoming sources when target positions are already occupied by derived child items', async () => {
    const { prisma, service } = createService();
    const files = Array.from({ length: 202 }, (_, index) => ({
      sourceUid: `garmin:user-1:act-${index}`,
      fileName: `act-${index}.fit`,
      fileKey: `2026/12/21/key-${index}.fit`,
      checksum: `sum-${index}`,
      size: 100,
      archivePath: `act-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string }
    >();
    // Pre-populate first 200 items plus two derived child items occupying positions 200 and 201!
    const storedItems: Array<{
      sourceUid: string;
      sourceObjectId: string;
      position: number;
    }> = [];
    for (let i = 0; i < 200; i += 1) {
      storedSources.set(files[i]!.sourceUid, {
        id: `src-${i}`,
        sourceUid: files[i]!.sourceUid,
        fileKey: files[i]!.fileKey,
      });
      storedItems.push({
        sourceUid: files[i]!.sourceUid,
        sourceObjectId: `src-${i}`,
        position: i,
      });
    }
    storedItems.push(
      {
        sourceUid: 'garmin:user-1:act-0#0',
        sourceObjectId: 'src-0',
        position: 200,
      },
      {
        sourceUid: 'garmin:user-1:act-0#1',
        sourceObjectId: 'src-0',
        position: 201,
      },
    );

    simulateBatch(prisma, 'batch-derived', 202);
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requestedKeys = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter((entry) => requestedKeys.has(entry.fileKey))
          .map((entry) => ({
            fileKey: entry.fileKey,
            rawStorageKey: entry.fileKey,
          }));
      }
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          if (storedSources.has(row.sourceUid)) continue;
          storedSources.set(row.sourceUid, {
            id: `src-${row.sourceUid}`,
            sourceUid: row.sourceUid,
            fileKey: row.fileKey,
          });
        }
        return { count: args.data.length };
      },
    );
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      if (args.where.sourceObjectId?.in) {
        const objSet = new Set(args.where.sourceObjectId.in as string[]);
        return storedItems.filter((item) => objSet.has(item.sourceObjectId));
      }
      const orClauses = (args.where.OR ?? []) as Array<{
        sourceUid?: { in: string[] };
        sourceObjectId?: { in: string[] };
        position?: { in: number[] };
      }>;
      const uidSet = new Set(orClauses.flatMap((c) => c.sourceUid?.in ?? []));
      const objSet = new Set(
        orClauses.flatMap((c) => c.sourceObjectId?.in ?? []),
      );
      const posSet = new Set(orClauses.flatMap((c) => c.position?.in ?? []));
      return storedItems.filter(
        (item) =>
          uidSet.has(item.sourceUid) ||
          objSet.has(item.sourceObjectId) ||
          posSet.has(item.position),
      );
    });
    prisma.importItemJob.aggregate.mockImplementation(async () => ({
      _max: {
        position: Math.max(...storedItems.map((i) => i.position)),
      },
    }));
    prisma.importItemJob.count.mockImplementation(
      async () => storedItems.length,
    );
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        sourceUid: string;
        sourceObjectId: string;
        position: number;
      }>) {
        storedItems.push(row);
      }
      return { count: args.data.length };
    });

    await service.registerExternalArchiveFiles({
      batchJobId: 'batch-derived',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    // Source 200 and 201 must NOT be silently skipped; they must be relocated to positions 202 and 203.
    const item200 = storedItems.find(
      (item) => item.sourceUid === 'garmin:user-1:act-200',
    );
    const item201 = storedItems.find(
      (item) => item.sourceUid === 'garmin:user-1:act-201',
    );
    expect(item200?.position).toBe(202);
    expect(item201?.position).toBe(203);
    expect(storedItems).toHaveLength(204);
  });

  it.each([
    'POST_PROCESSING',
    'COMPLETED',
    'PARTIAL_FAILED',
    'FAILED',
    'CANCELLED',
  ] as const)(
    'returns existing batch without regressing status when replaying %s batch',
    async (terminalStatus) => {
      const { prisma, service } = createService();
      const existingBatch = {
        id: 'batch-terminal',
        userId: 'user-1',
        status: terminalStatus,
        totalCount: 202,
      };
      prisma.importBatchJob.findFirst.mockResolvedValueOnce(existingBatch);

      const result = await service.registerExternalArchiveFiles({
        batchJobId: 'batch-terminal',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [
          {
            sourceUid: 'uid-1',
            fileName: 'run.fit',
            fileKey: '2026/12/21/uuid.fit',
            checksum: 'abc',
            size: 10,
            archivePath: 'run.fit',
            objectType: 'third_party_activity_file',
          },
        ],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });

      expect(result).toMatchObject({
        ...existingBatch,
        published: false,
        alreadyTerminal: true,
      });
      expect(prisma.importBatchJob.update).not.toHaveBeenCalled();
      expect(prisma.importItemJob.createMany).not.toHaveBeenCalled();
    },
  );

  it('protects already-registered batches from empty replay zeroing totalCount', async () => {
    const { prisma, service } = createService();
    const existingBatch = {
      id: 'batch-existing',
      userId: 'user-1',
      status: 'RUNNING',
      totalCount: 202,
      summary: { stage: 'IMPORTING' },
    };
    prisma.importBatchJob.findFirst.mockResolvedValueOnce(existingBatch);
    prisma.importItemJob.count.mockResolvedValueOnce(202);

    const result = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-existing',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(result).toMatchObject({ ...existingBatch, published: false });
    expect(prisma.importBatchJob.update).not.toHaveBeenCalled();
  });

  it('prevents refreshBatchProgress from closing a batch while summary.stage is REGISTERING', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValueOnce({
      id: 'batch-reg',
      userId: 'user-1',
      totalCount: 200,
      summary: { stage: 'REGISTERING' },
      startedAt: new Date(),
      completedAt: null,
      postProcessJobs: [],
    });
    prisma.importItemJob.groupBy.mockResolvedValueOnce([
      { status: 'DONE', _count: { _all: 200 } },
    ]);
    prisma.importBatchJob.update.mockResolvedValueOnce({
      id: 'batch-reg',
      status: 'RUNNING',
    });

    await service.refreshBatchProgress('batch-reg');
    expect(prisma.importBatchJob.update).not.toHaveBeenCalled();
    expect(prisma.userPostProcessJob.upsert).not.toHaveBeenCalled();
  });

  it('batch filters queueable external archive sources including UID#0 materialized activities, DEDUPING, and retrying FAILED items', async () => {
    const { prisma, service } = createService();

    // Empty input does not query the database.
    await expect(
      service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: [],
      }),
    ).resolves.toEqual([]);
    expect(prisma.importItemJob.findMany).not.toHaveBeenCalled();

    // Mixed state including #0 derived UID, sourceObjectId link, DEDUPING, and retrying FAILED.
    prisma.importSourceObject.findMany.mockResolvedValueOnce([
      {
        id: 'src-done-zero',
        sourceUid: 'uid-done-zero',
        rawChecksum: 'c1',
        metadata: {},
      },
      {
        id: 'src-failed-retry',
        sourceUid: 'uid-failed-retry',
        rawChecksum: 'c2',
        metadata: {},
      },
      {
        id: 'src-deduping',
        sourceUid: 'uid-deduping',
        rawChecksum: 'c3',
        metadata: {},
      },
    ] as never);
    prisma.importItemJob.findMany.mockResolvedValueOnce([
      { sourceUid: 'uid-running', sourceObjectId: null, status: 'NORMALIZING' },
      {
        sourceUid: 'uid-deduping#0',
        sourceObjectId: 'src-deduping',
        status: 'DEDUPING',
      },
      {
        sourceUid: 'uid-failed-retry#0',
        sourceObjectId: 'src-failed-retry',
        status: 'FAILED',
      },
      {
        sourceUid: 'uid-done-zero',
        sourceObjectId: 'src-done-zero',
        status: 'DONE',
      },
      { sourceUid: 'uid-done-deleted', sourceObjectId: null, status: 'DONE' },
    ] as never);
    prisma.activitySource.findMany.mockResolvedValueOnce([
      { sourceUid: 'uid-done-zero#0', sourceObjectId: 'src-done-zero' },
    ] as never);

    await expect(
      service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: [
          'uid-new',
          'uid-running',
          'uid-deduping',
          'uid-failed-retry',
          'uid-done-zero',
          'uid-done-deleted',
          'uid-new',
        ],
      }),
    ).resolves.toEqual(['uid-new', 'uid-done-deleted']);

    // Large input chunks queries into bounded IN lists.
    prisma.importSourceObject.findMany.mockResolvedValue([] as never);
    prisma.importItemJob.findMany.mockClear();
    prisma.activitySource.findMany.mockClear();
    const largeUids = Array.from({ length: 1250 }, (_, i) => `uid-${i}`);
    prisma.importItemJob.findMany.mockResolvedValue([] as never);
    prisma.activitySource.findMany.mockResolvedValue([] as never);

    const queueable = await service.filterQueueableExternalArchiveSources({
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      sourceUids: largeUids,
    });

    expect(queueable).toHaveLength(1250);
    expect(prisma.importItemJob.findMany).toHaveBeenCalledTimes(3);
  });

  it('does not log raw filenames or PII file keys when creating a file import batch', async () => {
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const { prisma, service, storage } = createService();
    prisma.importBatchJob.create.mockResolvedValueOnce({ id: 'batch-pii' });
    storage.uploadFile.mockResolvedValueOnce({
      fileKey:
        '2026/12/21/84468595-4a92-4e6c-819d-ffee5f8938fa-alice@example.com_13800138000.fit',
    });
    prisma.importSourceObject.upsert.mockResolvedValueOnce({ id: 'src-1' });
    prisma.importItemJob.create.mockResolvedValueOnce({ id: 'item-1' });

    try {
      await service.createFileImportBatch({
        userId: 'user-1',
        files: [
          {
            originalname: 'alice@example.com_13800138000_run.fit',
            buffer: Buffer.from('fit'),
            size: 3,
            mimetype: 'application/octet-stream',
          },
        ] as Express.Multer.File[],
      });

      const logged = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
      expect(logged).not.toContain('alice@example.com');
      expect(logged).not.toContain('13800138000');
      expect(logged).toContain('[redacted:');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('atomically terminates chunk-1 QUEUED items on terminal failExternalArchiveRegistration so re-uploads are not blocked', async () => {
    const { prisma, service } = createService();
    const files = Array.from({ length: 202 }, (_, index) => ({
      sourceUid: `garmin:user-1:abandon-${index}`,
      fileName: `abandon-${index}.fit`,
      fileKey: `2026/12/21/abandon-${index}.fit`,
      checksum: `sum-${index}`,
      size: 100,
      archivePath: `abandon-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string; rawStorageKey: string }
    >();
    const storedItems: Array<{
      batchJobId: string;
      sourceUid: string;
      sourceObjectId: string;
      position: number;
      status: string;
      outcome?: string | null;
      lastErrorCode?: string | null;
    }> = [];
    const batches = new Map<string, Record<string, unknown>>([
      [
        'batch-abandon',
        {
          id: 'batch-abandon',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'RUNNING',
          totalCount: 0,
          failedCount: 0,
          requestContext: {
            source: 'garmin_history',
            pendingOrphanCleanup: {
              keys: ['2026/12/21/pending-orphan.fit'],
              attempts: 1,
              nextRetryAt: '2026-12-21T10:00:00.000Z',
            },
          },
          summary: { stage: 'SCANNING', registrationPublished: false },
        },
      ],
      [
        'batch-reupload',
        {
          id: 'batch-reupload',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'RUNNING',
          totalCount: 0,
          failedCount: 0,
          requestContext: { source: 'garmin_history' },
          summary: { stage: 'SCANNING', registrationPublished: false },
        },
      ],
    ]);

    prisma.importBatchJob.findFirst.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.findUnique.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      const next = { ...batches.get(args.where.id), ...args.data };
      batches.set(args.where.id, next);
      return next;
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `src-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
              rawStorageKey: row.fileKey,
            });
          }
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.update.mockImplementation(async (args: any) => {
      for (const entry of storedSources.values()) {
        if (entry.id === args.where.id) {
          entry.fileKey = args.data.fileKey;
          entry.rawStorageKey = args.data.rawStorageKey;
        }
      }
      return { id: args.where.id };
    });
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requestedKeys = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter(
            (s) =>
              requestedKeys.has(s.fileKey) ||
              requestedKeys.has(s.rawStorageKey),
          )
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.rawStorageKey }));
      }
      const uids = args.where.sourceUid.in as string[];
      return uids
        .map((uid) => storedSources.get(uid))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        batchJobId: string;
        sourceUid: string;
        sourceObjectId: string;
        position: number;
        status: string;
      }>) {
        storedItems.push({ ...row });
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.updateMany.mockImplementation(async (args: any) => {
      let count = 0;
      const allowed = new Set<string>(args.where.status?.in ?? []);
      for (const item of storedItems) {
        if (
          item.batchJobId === args.where.batchJobId &&
          allowed.has(item.status)
        ) {
          Object.assign(item, args.data);
          count += 1;
        }
      }
      return { count };
    });
    prisma.importItemJob.count.mockImplementation(async (args: any) => {
      return storedItems.filter(
        (item) =>
          item.batchJobId === args.where.batchJobId &&
          (!args.where.status || item.status === args.where.status),
      ).length;
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      const matches = storedItems.filter((item) => {
        if (args.where.batchJobId && item.batchJobId !== args.where.batchJobId)
          return false;
        if (args.where.sourceObjectId?.in) {
          return args.where.sourceObjectId.in.includes(item.sourceObjectId);
        }
        if (args.where.OR) {
          const orClauses = args.where.OR as Array<{
            sourceUid?: { in: string[] };
            sourceObjectId?: { in: string[] };
            position?: { in: number[] };
          }>;
          return orClauses.some(
            (clause) =>
              clause.sourceUid?.in.includes(item.sourceUid) ||
              clause.sourceObjectId?.in.includes(item.sourceObjectId) ||
              clause.position?.in.includes(item.position),
          );
        }
        return true;
      });
      return matches.map((item) => ({
        ...item,
        batchJob: batches.get(item.batchJobId) ?? null,
      }));
    });

    let chunkTx = 0;
    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>, options?: any) => {
        if (options?.timeout === 30_000) {
          chunkTx += 1;
          if (chunkTx === 2) {
            throw Object.assign(new Error('Transaction not found'), {
              code: 'P2028',
            });
          }
        }
        return work(prisma);
      },
    );

    let regError: ExternalArchiveRegistrationError | undefined;
    try {
      await service.registerExternalArchiveFiles({
        batchJobId: 'batch-abandon',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files,
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
    } catch (error) {
      regError = error as ExternalArchiveRegistrationError;
    }

    expect(regError).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(storedItems).toHaveLength(200);
    expect(storedItems.every((item) => item.status === 'QUEUED')).toBe(true);

    // While still unregistered/recoverable, the 200 chunk-1 sources remain protected as in-flight.
    const queueableBeforeAbandon =
      await service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: files.map((f) => f.sourceUid),
      });
    expect(queueableBeforeAbandon).toEqual([
      files[200]!.sourceUid,
      files[201]!.sourceUid,
    ]);

    // Terminal abandonment atomically marks all 200 QUEUED items DEAD and releases their sourceUids.
    const abandoned = await service.failExternalArchiveRegistration({
      batchJobId: 'batch-abandon',
      userId: 'user-1',
      registrationToken: regError!.registrationToken!,
      summary: { retryable: false, error: 'DATABASE_ERROR' },
      requestContext: {
        source: 'garmin_history',
        archive: { stage: 'FAILED', retryable: false },
      },
    });
    expect(abandoned).toBe(true);
    expect(
      storedItems.every(
        (item) =>
          item.status === 'DEAD' &&
          item.outcome === 'REGISTRATION_ABANDONED' &&
          item.lastErrorCode === 'IMPORT_REGISTRATION_ABANDONED',
      ),
    ).toBe(true);
    expect(batches.get('batch-abandon')).toMatchObject({
      status: 'FAILED',
      failedCount: 200,
      requestContext: {
        source: 'garmin_history',
        archive: { stage: 'FAILED', retryable: false },
        pendingOrphanCleanup: {
          keys: ['2026/12/21/pending-orphan.fit'],
          attempts: 1,
          nextRetryAt: '2026-12-21T10:00:00.000Z',
        },
      },
      summary: {
        stage: 'FAILED',
        retryable: false,
        registrationPublished: false,
        registrationAbandoned: true,
      },
    });

    // Replaying the abandoned batch must be rejected as already terminal.
    const replayAbandoned = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-abandon',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [
        {
          ...files[0]!,
          fileKey: '2026/12/21/late-orphan.fit',
        },
      ],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });
    expect(replayAbandoned).toMatchObject({
      published: false,
      alreadyTerminal: true,
      unusedFileKeys: ['2026/12/21/late-orphan.fit'],
    });

    // All 202 sources are now immediately queueable again and succeed in a fresh re-upload batch.
    const queueableAfterAbandon =
      await service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: files.map((f) => f.sourceUid),
      });
    expect(queueableAfterAbandon).toHaveLength(202);

    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>) => work(prisma),
    );
    const reuploadFiles = files.map((file, index) => ({
      ...file,
      fileKey: `2026/12/21/reupload-${index}.fit`,
    }));
    const reuploadResult = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-reupload',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: reuploadFiles,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });
    expect(reuploadResult).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      newlyQueuedCount: 202,
      unusedFileKeys: [],
    });
  });

  it('supports abandonExternalArchiveRegistration without a token for expired/pre-registration failures while protecting published and leased batches', async () => {
    const { prisma, service } = createService();
    const batches = new Map<string, Record<string, unknown>>([
      [
        'batch-published',
        {
          id: 'batch-published',
          userId: 'user-1',
          status: 'RUNNING',
          summary: { stage: 'IMPORTING', registrationPublished: true },
        },
      ],
      [
        'batch-leased',
        {
          id: 'batch-leased',
          userId: 'user-1',
          status: 'RUNNING',
          summary: {
            stage: 'REGISTERING',
            registrationPublished: false,
            registrationLeaseExpiresAt: new Date(
              Date.now() + 60_000,
            ).toISOString(),
          },
        },
      ],
      [
        'batch-expired',
        {
          id: 'batch-expired',
          userId: 'user-1',
          status: 'FAILED',
          failedCount: 0,
          requestContext: {
            source: 'garmin_history',
            pendingOrphanCleanup: { keys: ['2026/12/21/orphan.fit'] },
          },
          summary: {
            stage: 'FAILED',
            retryable: true,
            registrationPublished: false,
          },
        },
      ],
    ]);

    prisma.importBatchJob.findUnique.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      const next = { ...batches.get(args.where.id), ...args.data };
      batches.set(args.where.id, next);
      return next;
    });
    prisma.importItemJob.updateMany.mockResolvedValue({ count: 3 });
    prisma.importItemJob.count.mockResolvedValue(3);

    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'batch-published',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: false, terminatedItemCount: 0 });
    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'batch-leased',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: false, terminatedItemCount: 0 });

    const expiredResult = await service.abandonExternalArchiveRegistration({
      batchJobId: 'batch-expired',
      userId: 'user-1',
      requestContext: {
        source: 'garmin_history',
        archive: { stage: 'EXPIRED_CLEANED', retryable: false },
      },
    });
    expect(expiredResult).toEqual({ abandoned: true, terminatedItemCount: 3 });
    expect(batches.get('batch-expired')).toMatchObject({
      status: 'FAILED',
      failedCount: 3,
      requestContext: {
        source: 'garmin_history',
        archive: { stage: 'EXPIRED_CLEANED', retryable: false },
        pendingOrphanCleanup: { keys: ['2026/12/21/orphan.fit'] },
      },
      summary: {
        stage: 'FAILED',
        retryable: false,
        registrationPublished: false,
        registrationAbandoned: true,
      },
    });
  });

  it('releases unpublished FAILED batches even before retirement while protecting active registrations', async () => {
    const { prisma, service } = createService();
    prisma.importSourceObject.findMany.mockResolvedValueOnce([] as never);
    prisma.importItemJob.findMany.mockResolvedValueOnce([
      {
        sourceUid: 'uid-abandoned',
        sourceObjectId: null,
        status: 'QUEUED',
        batchJob: {
          status: 'FAILED',
          summary: {
            stage: 'FAILED',
            registrationPublished: false,
            retryable: false,
          },
        },
      },
      {
        sourceUid: 'uid-recoverable',
        sourceObjectId: null,
        status: 'QUEUED',
        batchJob: {
          status: 'FAILED',
          summary: {
            stage: 'FAILED',
            registrationPublished: false,
            retryable: true,
          },
        },
      },
      {
        sourceUid: 'uid-registering',
        sourceObjectId: null,
        status: 'QUEUED',
        batchJob: {
          status: 'RUNNING',
          summary: {
            stage: 'REGISTERING',
            registrationPublished: false,
          },
        },
      },
    ] as never);
    prisma.activitySource.findMany.mockResolvedValueOnce([] as never);

    await expect(
      service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: ['uid-abandoned', 'uid-recoverable', 'uid-registering'],
      }),
    ).resolves.toEqual(['uid-abandoned', 'uid-recoverable']);
  });

  it('preserves pendingOrphanCleanup and archiveCleanupPending in requestContext on successful publish and empty archive completion', async () => {
    const { prisma, service } = createService();
    const initialContext = {
      source: 'garmin_history',
      region: 'international',
      pendingOrphanCleanup: {
        keys: ['2026/12/21/orphan-a.fit'],
        attempts: 2,
        nextRetryAt: '2026-12-21T12:00:00.000Z',
      },
      archive: {
        stage: 'RETRYABLE_FAILED',
        fileKey: '2026/12/21/archive.zip',
        downloadUrlCiphertext: 'secret-cipher',
        archiveCleanupPending: true,
        archiveCleanupAttempts: 1,
        archiveRetainedUntil: '2026-12-22T00:00:00.000Z',
      },
    };
    let batchState: Record<string, unknown> = {
      id: 'batch-merge',
      userId: 'user-1',
      sourceKind: 'GARMIN',
      status: 'RUNNING',
      totalCount: 0,
      requestContext: initialContext,
      summary: { stage: 'SCANNING', registrationPublished: false },
    };
    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string }
    >();
    const storedItems: Array<{
      sourceObjectId: string;
      sourceUid: string;
      position: number;
    }> = [];

    prisma.importBatchJob.findFirst.mockImplementation(async () => batchState);
    prisma.importBatchJob.findUnique.mockImplementation(async () => batchState);
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      batchState = { ...batchState, ...args.data };
      return batchState;
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          storedSources.set(row.sourceUid, {
            id: `src-${row.sourceUid}`,
            sourceUid: row.sourceUid,
            fileKey: row.fileKey,
          });
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) return [];
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        sourceObjectId: string;
        sourceUid: string;
        position: number;
      }>) {
        storedItems.push(row);
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.findMany.mockImplementation(async () => storedItems);
    prisma.importItemJob.count.mockImplementation(
      async () => storedItems.length,
    );

    const published = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-merge',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [
        {
          sourceUid: 'garmin:user-1:merge-1',
          fileName: 'merge-1.fit',
          fileKey: '2026/12/21/merge-1.fit',
          checksum: 'sum-1',
          size: 50,
          archivePath: 'merge-1.fit',
          objectType: 'third_party_activity_file',
        },
      ],
      completedRequestContext: {
        source: 'garmin_history',
        region: 'international',
        archive: { stage: 'COMPLETED' },
      },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(published.published).toBe(true);
    expect(published.requestContext).toEqual({
      source: 'garmin_history',
      region: 'international',
      pendingOrphanCleanup: initialContext.pendingOrphanCleanup,
      archive: {
        stage: 'COMPLETED',
        archiveCleanupPending: true,
        fileKey: '2026/12/21/archive.zip',
        archiveCleanupAttempts: 1,
        archiveRetainedUntil: '2026-12-22T00:00:00.000Z',
      },
    });
    expect(JSON.stringify(published.requestContext)).not.toContain(
      'secret-cipher',
    );
  });

  it('returns all rejected keys so callers can recheck references before deleting', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.findFirst.mockResolvedValueOnce({
      id: 'batch-done',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 1,
      summary: { stage: 'COMPLETED', registrationPublished: true },
    });
    prisma.importSourceObject.findMany.mockResolvedValueOnce([
      {
        fileKey: '2026/12/21/shared-referenced.fit',
        rawStorageKey: '2026/12/21/shared-referenced.fit',
      },
    ] as never);

    const rejected = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-done',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [
        {
          sourceUid: 'uid-shared',
          fileName: 'shared.fit',
          fileKey: '2026/12/21/shared-referenced.fit',
          checksum: 'c1',
          size: 10,
          archivePath: 'shared.fit',
          objectType: 'third_party_activity_file',
        },
        {
          sourceUid: 'uid-orphan',
          fileName: 'orphan.fit',
          fileKey: '2026/12/21/orphan-upload.fit',
          checksum: 'c2',
          size: 10,
          archivePath: 'orphan.fit',
          objectType: 'third_party_activity_file',
        },
      ],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(rejected).toMatchObject({
      published: false,
      alreadyTerminal: true,
      unpublishedReason: 'ALREADY_TERMINAL',
      unusedFileKeys: [
        '2026/12/21/shared-referenced.fit',
        '2026/12/21/orphan-upload.fit',
      ],
    });
    expect(
      await service.findReferencedStorageKeys({
        userId: 'user-1',
        fileKeys: rejected.unusedFileKeys,
      }),
    ).toEqual(['2026/12/21/shared-referenced.fit']);
  });

  it('allows full-manifest replay when a source was claimed by another batch (including empty fileKey skip-upload) without stalling publication', async () => {
    const { prisma, service } = createService();
    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string; rawStorageKey: string }
    >([
      [
        'uid-claimed',
        {
          id: 'src-claimed',
          sourceUid: 'uid-claimed',
          fileKey: '2026/12/21/other-batch-key.fit',
          rawStorageKey: '2026/12/21/other-batch-key.fit',
        },
      ],
    ]);
    const storedItems: Array<{
      batchJobId: string;
      sourceObjectId: string;
      sourceUid: string;
      position: number;
      status: string;
    }> = [
      {
        batchJobId: 'other-batch',
        sourceObjectId: 'src-claimed',
        sourceUid: 'uid-claimed',
        position: 0,
        status: 'NORMALIZING',
      },
    ];
    simulateBatch(prisma, 'batch-replay-claimed');
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          expect(row.fileKey).toBeTruthy();
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `src-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
              rawStorageKey: row.fileKey,
            });
          }
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requested = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter((s) => requested.has(s.fileKey))
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.rawStorageKey }));
      }
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
      }>) {
        storedItems.push(row);
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      return storedItems.filter((item) => {
        if (args.where.batchJobId && item.batchJobId !== args.where.batchJobId)
          return false;
        if (args.where.sourceObjectId?.in) {
          return args.where.sourceObjectId.in.includes(item.sourceObjectId);
        }
        return true;
      });
    });
    prisma.importItemJob.count.mockImplementation(
      async (args: any) =>
        storedItems.filter((item) => item.batchJobId === args.where.batchJobId)
          .length,
    );

    const published = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-replay-claimed',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [
        {
          sourceUid: 'uid-own',
          fileName: 'own.fit',
          fileKey: '2026/12/21/own.fit',
          checksum: 'sum-own',
          size: 10,
          archivePath: 'own.fit',
          objectType: 'third_party_activity_file',
        },
        {
          sourceUid: 'uid-claimed',
          fileName: 'claimed.fit',
          fileKey: '',
          checksum: 'sum-claimed',
          size: 10,
          archivePath: 'claimed.fit',
          objectType: 'third_party_activity_file',
        },
      ],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(published).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 1,
      newlyQueuedCount: 1,
      unusedFileKeys: [],
    });
    expect(storedSources.get('uid-claimed')?.fileKey).toBe(
      '2026/12/21/other-batch-key.fit',
    );
  });

  it('rejects empty-fileKey replay entries if the source is no longer claimed by another batch so sources are never silently dropped', async () => {
    const { prisma, service } = createService();
    simulateBatch(prisma, 'batch-unclaimed-empty-key');
    prisma.importSourceObject.findMany.mockResolvedValue([]);
    prisma.importItemJob.findMany.mockResolvedValue([]);

    let caught: unknown;
    try {
      await service.registerExternalArchiveFiles({
        batchJobId: 'batch-unclaimed-empty-key',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [
          {
            sourceUid: 'uid-released',
            fileName: 'released.fit',
            fileKey: '',
            checksum: 'sum-released',
            size: 10,
            archivePath: 'released.fit',
            objectType: 'third_party_activity_file',
          },
        ],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect((caught as ExternalArchiveRegistrationError).code).toBe(
      'IMPORT_SOURCE_FILE_KEY_MISSING',
    );
    expect((caught as ExternalArchiveRegistrationError).cause).toBeInstanceOf(
      Error,
    );
    expect(
      ((caught as ExternalArchiveRegistrationError).cause as Error).message,
    ).toBe('IMPORT_SOURCE_FILE_KEY_MISSING');
    expect(prisma.importSourceObject.createMany).not.toHaveBeenCalled();
    expect(prisma.importItemJob.createMany).not.toHaveBeenCalled();
  });

  it('refuses to retire or publish a first-chunk reservation while a competing batch is unpublished, then publishes after the competitor abandons (and retires only once published)', async () => {
    const { prisma, service } = createService();
    const fileX = {
      sourceUid: 'garmin:user-1:interleave-x',
      fileName: 'interleave-x.fit',
      fileKey: '2026/12/21/a-x.fit',
      checksum: 'sum-x',
      size: 100,
      archivePath: 'interleave-x.fit',
      objectType: 'third_party_activity_file' as const,
    };
    const fileY = {
      sourceUid: 'garmin:user-1:interleave-y',
      fileName: 'interleave-y.fit',
      fileKey: '2026/12/21/a-y.fit',
      checksum: 'sum-y',
      size: 100,
      archivePath: 'interleave-y.fit',
      objectType: 'third_party_activity_file' as const,
    };

    const storedSources = new Map<
      string,
      { id: string; sourceUid: string; fileKey: string; rawStorageKey: string }
    >([
      [
        fileX.sourceUid,
        {
          id: 'src-x',
          sourceUid: fileX.sourceUid,
          fileKey: '2026/12/21/b-x.fit',
          rawStorageKey: '2026/12/21/b-x.fit',
        },
      ],
    ]);
    const batches = new Map<string, Record<string, unknown>>([
      [
        'batch-a',
        {
          id: 'batch-a',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'FAILED',
          totalCount: 2,
          failedCount: 0,
          skippedCount: 0,
          requestContext: { source: 'garmin_history' },
          summary: {
            stage: 'FAILED',
            retryable: true,
            registrationPublished: false,
            registrationExpectedCount: 2,
          },
        },
      ],
      [
        'batch-b',
        {
          id: 'batch-b',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'RUNNING',
          totalCount: 2,
          failedCount: 0,
          skippedCount: 0,
          requestContext: { source: 'garmin_history' },
          summary: {
            stage: 'REGISTERING',
            registrationPublished: false,
          },
        },
      ],
    ]);
    const storedItems: Array<{
      batchJobId: string;
      sourceObjectId: string;
      sourceUid: string;
      position: number;
      status: string;
      outcome?: string | null;
    }> = [
      {
        batchJobId: 'batch-a',
        sourceObjectId: 'src-x',
        sourceUid: fileX.sourceUid,
        position: 0,
        status: 'QUEUED',
      },
      {
        batchJobId: 'batch-b',
        sourceObjectId: 'src-x',
        sourceUid: fileX.sourceUid,
        position: 0,
        status: 'QUEUED',
      },
    ];

    prisma.importBatchJob.findFirst.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.findUnique.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      const current = batches.get(args.where.id) ?? {};
      const next: Record<string, unknown> = { ...current, ...args.data };
      if (
        args.data?.skippedCount &&
        typeof args.data.skippedCount === 'object' &&
        'increment' in args.data.skippedCount
      ) {
        next.skippedCount =
          Number(current.skippedCount ?? 0) +
          Number(args.data.skippedCount.increment);
      }
      batches.set(args.where.id, next);
      return next;
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
        }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `src-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
              rawStorageKey: row.fileKey,
            });
          }
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requested = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter(
            (s) => requested.has(s.fileKey) || requested.has(s.rawStorageKey),
          )
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.rawStorageKey }));
      }
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
      }>) {
        storedItems.push({ ...row });
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.updateMany.mockImplementation(async (args: any) => {
      let count = 0;
      for (const item of storedItems) {
        if (
          item.batchJobId === args.where.batchJobId &&
          (!args.where.sourceUid?.in ||
            args.where.sourceUid.in.includes(item.sourceUid)) &&
          (!args.where.status ||
            (typeof args.where.status === 'string'
              ? item.status === args.where.status
              : args.where.status.in.includes(item.status)))
        ) {
          Object.assign(item, args.data);
          count += 1;
        }
      }
      return { count };
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      const matches = storedItems.filter((item) => {
        if (args.where.batchJobId && item.batchJobId !== args.where.batchJobId)
          return false;
        if (args.where.sourceObjectId?.in) {
          return args.where.sourceObjectId.in.includes(item.sourceObjectId);
        }
        return true;
      });
      return matches.map((item) => ({
        ...item,
        batchJob: batches.get(item.batchJobId) ?? null,
      }));
    });
    prisma.importItemJob.count.mockImplementation(
      async (args: any) =>
        storedItems.filter(
          (item) =>
            item.batchJobId === args.where.batchJobId &&
            (!args.where.status || item.status === args.where.status),
        ).length,
    );

    const replayArgs = {
      batchJobId: 'batch-a',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [fileX, fileY],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    };

    // 1. While batch B is unpublished (REGISTERING), batch A replay must fail
    //    with IMPORT_SOURCE_UNPUBLISHED_CONFLICT and keep A's X QUEUED.
    let conflictError: ExternalArchiveRegistrationError | undefined;
    try {
      await service.registerExternalArchiveFiles(replayArgs);
    } catch (error) {
      conflictError = error as ExternalArchiveRegistrationError;
    }
    expect(conflictError).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(conflictError!.code).toBe('IMPORT_SOURCE_UNPUBLISHED_CONFLICT');
    expect((conflictError!.cause as Error).message).toBe(
      'IMPORT_SOURCE_UNPUBLISHED_CONFLICT',
    );
    expect(
      storedItems.find(
        (item) =>
          item.batchJobId === 'batch-a' && item.sourceUid === fileX.sourceUid,
      ),
    ).toMatchObject({ status: 'QUEUED' });
    expect(
      (batches.get('batch-a')!.summary as Record<string, unknown>)
        .registrationPublished,
    ).toBe(false);

    // Return A to recoverable FAILED via its registration token.
    await expect(
      service.failExternalArchiveRegistration({
        batchJobId: 'batch-a',
        userId: 'user-1',
        registrationToken: conflictError!.registrationToken!,
        summary: { retryable: true },
      }),
    ).resolves.toBe(true);

    // 2. Batch B abandons and releases X -> A replays and publishes with X QUEUED.
    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'batch-b',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: true, terminatedItemCount: 1 });

    const publishedAfterAbandon =
      await service.registerExternalArchiveFiles(replayArgs);
    expect(publishedAfterAbandon).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 2,
      newlyQueuedCount: 1,
    });
    expect(
      storedItems.find(
        (item) =>
          item.batchJobId === 'batch-a' && item.sourceUid === fileX.sourceUid,
      ),
    ).toMatchObject({ status: 'QUEUED' });

    // 3. Contrast: once a competitor IS published, retiring A's reservation to
    //    SKIPPED/SUPERSEDED succeeds without duplicating X.
    batches.set('batch-c', {
      id: 'batch-c',
      userId: 'user-1',
      sourceKind: 'GARMIN',
      status: 'FAILED',
      totalCount: 2,
      failedCount: 0,
      skippedCount: 0,
      requestContext: { source: 'garmin_history' },
      summary: {
        stage: 'FAILED',
        retryable: true,
        registrationPublished: false,
        registrationExpectedCount: 2,
      },
    });
    storedItems.push({
      batchJobId: 'batch-c',
      sourceObjectId: 'src-x',
      sourceUid: fileX.sourceUid,
      position: 0,
      status: 'QUEUED',
    });
    const publishedWhenConfirmed = await service.registerExternalArchiveFiles({
      ...replayArgs,
      batchJobId: 'batch-c',
      files: [
        fileX,
        {
          ...fileY,
          sourceUid: 'garmin:user-1:interleave-z',
          fileKey: '2026/12/21/c-z.fit',
        },
      ],
    });
    expect(publishedWhenConfirmed).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 2,
      skippedCount: 1,
    });
    expect(
      storedItems.find(
        (item) =>
          item.batchJobId === 'batch-c' && item.sourceUid === fileX.sourceUid,
      ),
    ).toMatchObject({ status: 'SKIPPED', outcome: 'SUPERSEDED' });
  });

  it('refuses to abandon legacy RUNNING batches without explicit registrationPublished=false in abandonExternalArchiveRegistration', async () => {
    const { prisma, service } = createService();
    const batches = new Map<string, Record<string, unknown>>([
      [
        'legacy-null-summary',
        {
          id: 'legacy-null-summary',
          userId: 'user-1',
          status: 'RUNNING',
          summary: null,
        },
      ],
      [
        'legacy-importing-summary',
        {
          id: 'legacy-importing-summary',
          userId: 'user-1',
          status: 'RUNNING',
          summary: { stage: 'IMPORTING' },
        },
      ],
      [
        'explicit-unpublished',
        {
          id: 'explicit-unpublished',
          userId: 'user-1',
          status: 'FAILED',
          failedCount: 0,
          summary: {
            stage: 'FAILED',
            retryable: true,
            registrationPublished: false,
          },
        },
      ],
    ]);

    prisma.importBatchJob.findUnique.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      const next = { ...batches.get(args.where.id), ...args.data };
      batches.set(args.where.id, next);
      return next;
    });
    prisma.importItemJob.updateMany.mockResolvedValue({ count: 2 });
    prisma.importItemJob.count.mockResolvedValue(2);

    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'legacy-null-summary',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: false, terminatedItemCount: 0 });
    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'legacy-importing-summary',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: false, terminatedItemCount: 0 });
    expect(prisma.importItemJob.updateMany).not.toHaveBeenCalled();

    await expect(
      service.abandonExternalArchiveRegistration({
        batchJobId: 'explicit-unpublished',
        userId: 'user-1',
      }),
    ).resolves.toEqual({ abandoned: true, terminatedItemCount: 2 });
    expect(prisma.importItemJob.updateMany).toHaveBeenCalledTimes(1);
  });

  it('restores SKIPPED/SUPERSEDED items back to QUEUED, resets skippedCount, and rejects empty-key restoration when no fallback key exists', async () => {
    const { prisma, service } = createService();
    const fileX = {
      sourceUid: 'garmin:user-1:restore-x',
      fileName: 'restore-x.fit',
      fileKey: '2026/12/21/a-restore-x.fit',
      checksum: 'sum-restore-x',
      size: 100,
      archivePath: 'restore-x.fit',
      objectType: 'third_party_activity_file' as const,
    };
    const fileY = {
      sourceUid: 'garmin:user-1:restore-y',
      fileName: 'restore-y.fit',
      fileKey: '2026/12/21/a-restore-y.fit',
      checksum: 'sum-restore-y',
      size: 100,
      archivePath: 'restore-y.fit',
      objectType: 'third_party_activity_file' as const,
    };

    const storedSources = new Map<
      string,
      {
        id: string;
        sourceUid: string;
        fileKey: string | null;
        rawStorageKey: string | null;
        rawChecksum: string | null;
      }
    >([
      [
        fileX.sourceUid,
        {
          id: 'src-restore-x',
          sourceUid: fileX.sourceUid,
          fileKey: '2026/12/21/b-dead-x.fit',
          rawStorageKey: '2026/12/21/b-dead-x.fit',
          rawChecksum: 'sum-b-dead',
        },
      ],
    ]);
    const batches = new Map<string, Record<string, unknown>>([
      [
        'batch-a-restore',
        {
          id: 'batch-a-restore',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'FAILED',
          totalCount: 2,
          failedCount: 0,
          skippedCount: 1,
          requestContext: { source: 'garmin_history' },
          summary: {
            stage: 'FAILED',
            retryable: true,
            registrationPublished: false,
            registrationExpectedCount: 2,
          },
        },
      ],
      [
        'batch-b-dead',
        {
          id: 'batch-b-dead',
          userId: 'user-1',
          sourceKind: 'GARMIN',
          status: 'FAILED',
          totalCount: 1,
          failedCount: 1,
          skippedCount: 0,
          summary: { stage: 'FAILED', registrationPublished: true },
        },
      ],
    ]);
    const storedItems: Array<{
      batchJobId: string;
      sourceObjectId: string;
      sourceUid: string;
      position: number;
      status: string;
      outcome?: string | null;
      completedAt?: Date | null;
      sourceRef?: Record<string, unknown>;
    }> = [
      {
        batchJobId: 'batch-a-restore',
        sourceObjectId: 'src-restore-x',
        sourceUid: fileX.sourceUid,
        position: 0,
        status: 'SKIPPED',
        outcome: 'SUPERSEDED',
        completedAt: new Date(),
        sourceRef: {
          fileName: fileX.fileName,
          fileKey: '2026/12/21/old-a-x.fit',
          externalId: null,
        },
      },
      {
        batchJobId: 'batch-b-dead',
        sourceObjectId: 'src-restore-x',
        sourceUid: fileX.sourceUid,
        position: 0,
        status: 'DEAD',
        outcome: null,
        completedAt: new Date(),
      },
    ];

    prisma.importBatchJob.findFirst.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.findUnique.mockImplementation(
      async (args: any) => batches.get(args.where.id) ?? null,
    );
    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      const next = { ...batches.get(args.where.id), ...args.data };
      batches.set(args.where.id, next);
      return next;
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
          rawChecksum: string;
        }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `src-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
              rawStorageKey: row.fileKey,
              rawChecksum: row.rawChecksum,
            });
          }
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.update.mockImplementation(async (args: any) => {
      for (const entry of storedSources.values()) {
        if (entry.id === args.where.id) {
          if ('fileKey' in args.data) entry.fileKey = args.data.fileKey;
          if ('rawStorageKey' in args.data)
            entry.rawStorageKey = args.data.rawStorageKey;
          if ('rawChecksum' in args.data)
            entry.rawChecksum = args.data.rawChecksum;
        }
      }
      return { id: args.where.id };
    });
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requested = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter(
            (s) =>
              (s.fileKey && requested.has(s.fileKey)) ||
              (s.rawStorageKey && requested.has(s.rawStorageKey)),
          )
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.rawStorageKey }));
      }
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
        sourceRef?: Record<string, unknown>;
      }>) {
        storedItems.push({ ...row });
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.updateMany.mockImplementation(async (args: any) => {
      let count = 0;
      for (const item of storedItems) {
        const uidMatches =
          !args.where.sourceUid ||
          (typeof args.where.sourceUid === 'string'
            ? item.sourceUid === args.where.sourceUid
            : args.where.sourceUid.in.includes(item.sourceUid));
        const statusMatches =
          !args.where.status || item.status === args.where.status;
        const outcomeMatches =
          args.where.outcome === undefined ||
          item.outcome === args.where.outcome;
        if (
          item.batchJobId === args.where.batchJobId &&
          uidMatches &&
          statusMatches &&
          outcomeMatches
        ) {
          Object.assign(item, args.data);
          count += 1;
        }
      }
      return { count };
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      const matches = storedItems.filter((item) => {
        if (args.where.batchJobId && item.batchJobId !== args.where.batchJobId)
          return false;
        if (args.where.sourceObjectId?.in) {
          return args.where.sourceObjectId.in.includes(item.sourceObjectId);
        }
        return true;
      });
      return matches.map((item) => ({
        ...item,
        batchJob: batches.get(item.batchJobId) ?? null,
      }));
    });
    prisma.importItemJob.count.mockImplementation(
      async (args: any) =>
        storedItems.filter(
          (item) =>
            item.batchJobId === args.where.batchJobId &&
            (!args.where.status || item.status === args.where.status),
        ).length,
    );

    const published = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-a-restore',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files: [fileX, fileY],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(published).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 2,
      skippedCount: 0,
      unusedFileKeys: [],
    });
    expect(
      storedItems.find(
        (item) =>
          item.batchJobId === 'batch-a-restore' &&
          item.sourceUid === fileX.sourceUid,
      ),
    ).toMatchObject({
      status: 'QUEUED',
      outcome: null,
      completedAt: null,
      sourceRef: { fileKey: fileX.fileKey },
    });
    expect(storedSources.get(fileX.sourceUid)).toMatchObject({
      fileKey: fileX.fileKey,
      rawStorageKey: fileX.fileKey,
    });

    // Guard: if neither incoming fileKey nor persisted source/sourceRef has a valid key,
    // restoration must fail with IMPORT_SOURCE_FILE_KEY_MISSING instead of queuing an empty key.
    storedSources.set('garmin:user-1:empty-restore', {
      id: 'src-empty-restore',
      sourceUid: 'garmin:user-1:empty-restore',
      fileKey: null,
      rawStorageKey: null,
      rawChecksum: null,
    });
    batches.set('batch-empty-restore', {
      id: 'batch-empty-restore',
      userId: 'user-1',
      sourceKind: 'GARMIN',
      status: 'FAILED',
      totalCount: 1,
      failedCount: 0,
      skippedCount: 1,
      requestContext: { source: 'garmin_history' },
      summary: {
        stage: 'FAILED',
        retryable: true,
        registrationPublished: false,
        registrationExpectedCount: 1,
      },
    });
    storedItems.push({
      batchJobId: 'batch-empty-restore',
      sourceObjectId: 'src-empty-restore',
      sourceUid: 'garmin:user-1:empty-restore',
      position: 0,
      status: 'SKIPPED',
      outcome: 'SUPERSEDED',
      sourceRef: { fileName: 'empty.fit', fileKey: '' },
    });
    let emptyKeyErr: unknown;
    try {
      await service.registerExternalArchiveFiles({
        batchJobId: 'batch-empty-restore',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [
          {
            sourceUid: 'garmin:user-1:empty-restore',
            fileName: 'empty.fit',
            fileKey: '',
            checksum: 'sum-empty',
            size: 10,
            archivePath: 'empty.fit',
            objectType: 'third_party_activity_file',
          },
        ],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
    } catch (error) {
      emptyKeyErr = error;
    }
    expect(emptyKeyErr).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(
      ((emptyKeyErr as ExternalArchiveRegistrationError).cause as Error)
        .message,
    ).toBe('IMPORT_SOURCE_FILE_KEY_MISSING');
    expect(
      storedItems.find((item) => item.batchJobId === 'batch-empty-restore'),
    ).toMatchObject({ status: 'SKIPPED', outcome: 'SUPERSEDED' });
  });

  it('never binds a checksum-mismatched shared fileKey or overwrites its rawChecksum on SKIPPED/SUPERSEDED restoration, restores verified own key when available, and reuses shared key when checksum matches', async () => {
    const setupScenario = (opts: {
      sourceRawChecksum: string;
      sourceFileKey: string;
      ownRefKey?: string;
      ownRefChecksum?: string;
    }) => {
      const { prisma, service } = createService();
      const fileX = {
        sourceUid: 'garmin:user-1:restore-x',
        fileName: 'restore-x.fit',
        fileKey: '2026/12/21/a-restore-x.fit',
        checksum: 'sum-restore-x',
        size: 100,
        archivePath: 'restore-x.fit',
        objectType: 'third_party_activity_file' as const,
      };
      const storedSources = new Map<
        string,
        {
          id: string;
          sourceUid: string;
          fileKey: string | null;
          rawStorageKey: string | null;
          rawChecksum: string | null;
        }
      >([
        [
          fileX.sourceUid,
          {
            id: 'src-restore-x',
            sourceUid: fileX.sourceUid,
            fileKey: opts.sourceFileKey,
            rawStorageKey: opts.sourceFileKey,
            rawChecksum: opts.sourceRawChecksum,
          },
        ],
      ]);
      const batches = new Map<string, Record<string, unknown>>([
        [
          'batch-a-restore',
          {
            id: 'batch-a-restore',
            userId: 'user-1',
            sourceKind: 'GARMIN',
            status: 'FAILED',
            totalCount: 1,
            failedCount: 0,
            skippedCount: 1,
            requestContext: { source: 'garmin_history' },
            summary: {
              stage: 'FAILED',
              retryable: true,
              registrationPublished: false,
              registrationExpectedCount: 1,
            },
          },
        ],
        [
          'batch-b-dead',
          {
            id: 'batch-b-dead',
            userId: 'user-1',
            sourceKind: 'GARMIN',
            status: 'FAILED',
            totalCount: 1,
            failedCount: 1,
            skippedCount: 0,
            summary: { stage: 'FAILED', registrationPublished: true },
          },
        ],
      ]);
      const storedItems: Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
        outcome?: string | null;
        completedAt?: Date | null;
        sourceRef?: Record<string, unknown>;
      }> = [
        {
          batchJobId: 'batch-a-restore',
          sourceObjectId: 'src-restore-x',
          sourceUid: fileX.sourceUid,
          position: 0,
          status: 'SKIPPED',
          outcome: 'SUPERSEDED',
          completedAt: new Date(),
          sourceRef: {
            fileName: fileX.fileName,
            fileKey: opts.ownRefKey ?? '2026/12/21/old-a-x.fit',
            externalId: null,
            ...(opts.ownRefChecksum ? { checksum: opts.ownRefChecksum } : {}),
          },
        },
        {
          batchJobId: 'batch-b-dead',
          sourceObjectId: 'src-restore-x',
          sourceUid: fileX.sourceUid,
          position: 0,
          status: 'DEAD',
          outcome: null,
          completedAt: new Date(),
        },
      ];

      prisma.importBatchJob.findFirst.mockImplementation(
        async (args: any) => batches.get(args.where.id) ?? null,
      );
      prisma.importBatchJob.findUnique.mockImplementation(
        async (args: any) => batches.get(args.where.id) ?? null,
      );
      prisma.importBatchJob.update.mockImplementation(async (args: any) => {
        const next = { ...batches.get(args.where.id), ...args.data };
        batches.set(args.where.id, next);
        return next;
      });
      prisma.importSourceObject.update.mockImplementation(async (args: any) => {
        for (const entry of storedSources.values()) {
          if (entry.id === args.where.id) {
            if ('fileKey' in args.data) entry.fileKey = args.data.fileKey;
            if ('rawStorageKey' in args.data)
              entry.rawStorageKey = args.data.rawStorageKey;
            if ('rawChecksum' in args.data)
              entry.rawChecksum = args.data.rawChecksum;
          }
        }
        return { id: args.where.id };
      });
      prisma.importSourceObject.findMany.mockImplementation(
        async (args: any) => {
          if (args.where.OR) {
            const requested = new Set<string>(args.where.OR[0].fileKey.in);
            return Array.from(storedSources.values())
              .filter(
                (s) =>
                  (s.fileKey && requested.has(s.fileKey)) ||
                  (s.rawStorageKey && requested.has(s.rawStorageKey)),
              )
              .map((s) => ({
                fileKey: s.fileKey,
                rawStorageKey: s.rawStorageKey,
              }));
          }
          return (args.where.sourceUid.in as string[])
            .map((uid) => storedSources.get(uid))
            .filter(Boolean);
        },
      );
      prisma.importItemJob.updateMany.mockImplementation(async (args: any) => {
        let count = 0;
        for (const item of storedItems) {
          const uidMatches =
            !args.where.sourceUid ||
            (typeof args.where.sourceUid === 'string'
              ? item.sourceUid === args.where.sourceUid
              : args.where.sourceUid.in.includes(item.sourceUid));
          const statusMatches =
            !args.where.status || item.status === args.where.status;
          const outcomeMatches =
            args.where.outcome === undefined ||
            item.outcome === args.where.outcome;
          if (
            item.batchJobId === args.where.batchJobId &&
            uidMatches &&
            statusMatches &&
            outcomeMatches
          ) {
            Object.assign(item, args.data);
            count += 1;
          }
        }
        return { count };
      });
      prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
        const matches = storedItems.filter((item) => {
          if (
            args.where.batchJobId &&
            item.batchJobId !== args.where.batchJobId
          )
            return false;
          if (args.where.sourceObjectId?.in) {
            return args.where.sourceObjectId.in.includes(item.sourceObjectId);
          }
          return true;
        });
        return matches.map((item) => ({
          ...item,
          batchJob: batches.get(item.batchJobId) ?? null,
        }));
      });
      prisma.importItemJob.count.mockImplementation(
        async (args: any) =>
          storedItems.filter(
            (item) =>
              item.batchJobId === args.where.batchJobId &&
              (!args.where.status || item.status === args.where.status),
          ).length,
      );

      return { prisma, service, fileX, storedSources, storedItems };
    };

    // 1. Different rawChecksum (B's b-dead-x.fit) without checksum-verified ownRef:
    //    both empty fileKey and echoed b-dead-x.fit MUST be rejected without binding B's key
    //    or mutating B's rawChecksum.
    for (const incomingKey of ['', '2026/12/21/b-dead-x.fit']) {
      const { prisma, service, fileX, storedSources, storedItems } =
        setupScenario({
          sourceFileKey: '2026/12/21/b-dead-x.fit',
          sourceRawChecksum: 'sum-b-dead',
        });

      let caught: unknown;
      try {
        await service.registerExternalArchiveFiles({
          batchJobId: 'batch-a-restore',
          userId: 'user-1',
          sourceKind: 'GARMIN' as never,
          provider: 'garmin' as never,
          files: [{ ...fileX, fileKey: incomingKey }],
          completedRequestContext: { archive: { stage: 'COMPLETED' } },
          emptySummary: { stage: 'COMPLETED' },
          runningSummary: { stage: 'IMPORTING' },
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ExternalArchiveRegistrationError);
      expect((caught as ExternalArchiveRegistrationError).code).toBe(
        'IMPORT_SOURCE_FILE_KEY_MISSING',
      );
      expect(
        ((caught as ExternalArchiveRegistrationError).cause as Error).message,
      ).toBe('IMPORT_SOURCE_FILE_KEY_MISSING');
      expect(prisma.importSourceObject.update).not.toHaveBeenCalled();
      expect(storedSources.get(fileX.sourceUid)).toMatchObject({
        fileKey: '2026/12/21/b-dead-x.fit',
        rawStorageKey: '2026/12/21/b-dead-x.fit',
        rawChecksum: 'sum-b-dead',
      });
      expect(
        storedItems.find((item) => item.batchJobId === 'batch-a-restore'),
      ).toMatchObject({
        status: 'SKIPPED',
        outcome: 'SUPERSEDED',
        sourceRef: { fileKey: '2026/12/21/old-a-x.fit' },
      });
    }

    // 2. Different rawChecksum WITH checksum-verified ownRef on A's item:
    //    both empty fileKey and echoed b-dead-x.fit restore A's own verified key and metadata
    //    (never binding b-dead-x.fit to A).
    for (const incomingKey of ['', '2026/12/21/b-dead-x.fit']) {
      const { service, fileX, storedSources, storedItems } = setupScenario({
        sourceFileKey: '2026/12/21/b-dead-x.fit',
        sourceRawChecksum: 'sum-b-dead',
        ownRefKey: '2026/12/21/old-a-x.fit',
        ownRefChecksum: 'sum-restore-x',
      });

      const published = await service.registerExternalArchiveFiles({
        batchJobId: 'batch-a-restore',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [{ ...fileX, fileKey: incomingKey }],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });

      expect(published).toMatchObject({
        published: true,
        status: 'RUNNING',
        totalCount: 1,
        skippedCount: 0,
      });
      expect(storedSources.get(fileX.sourceUid)).toMatchObject({
        fileKey: '2026/12/21/old-a-x.fit',
        rawStorageKey: '2026/12/21/old-a-x.fit',
        rawChecksum: 'sum-restore-x',
      });
      expect(
        storedItems.find((item) => item.batchJobId === 'batch-a-restore'),
      ).toMatchObject({
        status: 'QUEUED',
        outcome: null,
        sourceRef: {
          fileKey: '2026/12/21/old-a-x.fit',
          checksum: 'sum-restore-x',
        },
      });
    }

    // 3. Matching rawChecksum: reusing the shared key succeeds for both empty fileKey
    //    and echoed shared key without rewriting rawChecksum.
    for (const incomingKey of ['', '2026/12/21/b-same-x.fit']) {
      const { prisma, service, fileX, storedSources, storedItems } =
        setupScenario({
          sourceFileKey: '2026/12/21/b-same-x.fit',
          sourceRawChecksum: 'sum-restore-x',
        });

      const published = await service.registerExternalArchiveFiles({
        batchJobId: 'batch-a-restore',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [{ ...fileX, fileKey: incomingKey }],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });

      expect(published).toMatchObject({
        published: true,
        status: 'RUNNING',
        totalCount: 1,
        skippedCount: 0,
      });
      expect(prisma.importSourceObject.update).not.toHaveBeenCalled();
      expect(storedSources.get(fileX.sourceUid)).toMatchObject({
        fileKey: '2026/12/21/b-same-x.fit',
        rawChecksum: 'sum-restore-x',
      });
      expect(
        storedItems.find((item) => item.batchJobId === 'batch-a-restore'),
      ).toMatchObject({
        status: 'QUEUED',
        outcome: null,
        sourceRef: {
          fileKey: '2026/12/21/b-same-x.fit',
          checksum: 'sum-restore-x',
        },
      });
    }
  });

  it('chunks unpublished-conflict rechecks into <= 500 sourceUids per query to stay below PostgreSQL bind-parameter limits', async () => {
    const { prisma, service } = createService();
    const count = 1250;
    const files = Array.from({ length: count }, (_, index) => ({
      sourceUid: `garmin:user-1:contested-${index}`,
      fileName: `contested-${index}.fit`,
      fileKey: `2026/12/21/new-${index}.fit`,
      checksum: `sum-${index}`,
      size: 100,
      archivePath: `contested-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    const storedSources = new Map(
      files.map((file, index) => [
        file.sourceUid,
        {
          id: `src-${index}`,
          sourceUid: file.sourceUid,
          fileKey: `2026/12/21/competitor-${index}.fit`,
          rawStorageKey: `2026/12/21/competitor-${index}.fit`,
          importRevision: null,
          rawChecksum: file.checksum,
          metadata: {},
        },
      ]),
    );
    const competitorBatch = {
      id: 'batch-competitor',
      status: 'RUNNING',
      summary: { stage: 'REGISTERING', registrationPublished: false },
    };
    const competitorItemsByUid = new Map(
      files.map((file, index) => [
        file.sourceUid,
        {
          batchJobId: 'batch-competitor',
          sourceObjectId: `src-${index}`,
          sourceUid: file.sourceUid,
          status: 'QUEUED',
          sourceRevision: null,
          outcome: null,
          lastErrorCode: null,
        },
      ]),
    );

    simulateBatch(prisma, 'batch-contested-recheck');

    const observedSourceObjectInLengths: number[] = [];
    const observedItemJobUidInLengths: number[] = [];
    const observedActivitySourceUidInLengths: number[] = [];
    let chunkTxCompleted = 0;

    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>, options?: any) => {
        const result = await work(prisma);
        if (options?.timeout === 30_000) {
          chunkTxCompleted += 1;
          // Competitor finishes publishing right after the final chunk completes,
          // so the pre-publish recheck loop exercises all 1,250 contested UIDs.
          if (chunkTxCompleted === Math.ceil(count / 200)) {
            competitorBatch.summary = {
              stage: 'IMPORTING',
              registrationPublished: true,
            };
          }
        }
        return result;
      },
    );
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) {
        const requested = new Set<string>(args.where.OR[0].fileKey.in);
        return Array.from(storedSources.values())
          .filter(
            (s) => requested.has(s.fileKey) || requested.has(s.rawStorageKey),
          )
          .map((s) => ({ fileKey: s.fileKey, rawStorageKey: s.rawStorageKey }));
      }
      const uids = args.where.sourceUid.in as string[];
      observedSourceObjectInLengths.push(uids.length);
      return uids
        .map((uid) => storedSources.get(uid))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      if (args.where.batchJobId === 'batch-contested-recheck') {
        return [];
      }
      const orClauses = (args.where.OR ?? []) as Array<{
        sourceUid?: { in: string[] };
        sourceObjectId?: { in: string[] };
      }>;
      const uids =
        orClauses[0]?.sourceUid?.in ?? args.where.sourceUid?.in ?? [];
      observedItemJobUidInLengths.push(uids.length);
      return uids
        .map((uid: string) => competitorItemsByUid.get(uid))
        .filter(Boolean)
        .map((item: any) => ({
          ...item,
          batchJob: { ...competitorBatch },
        }));
    });
    prisma.activitySource.findMany.mockImplementation(async (args: any) => {
      const orClauses = (args.where.OR ?? []) as Array<{
        sourceUid?: { in: string[] };
      }>;
      const uids =
        orClauses[0]?.sourceUid?.in ?? args.where.sourceUid?.in ?? [];
      observedActivitySourceUidInLengths.push(uids.length);
      return [];
    });
    prisma.importItemJob.count.mockResolvedValue(0);

    const published = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-contested-recheck',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(published).toMatchObject({
      published: true,
      status: 'COMPLETED',
      totalCount: 0,
      newlyQueuedCount: 0,
    });
    expect(published.unusedFileKeys).toHaveLength(count);
    // 7 registration chunks (200 each, last 50) + 3 pre-publish recheck chunks (500, 500, 250)
    // + 3 final in-tx recheck chunks (500, 500, 250).
    expect(Math.max(...observedSourceObjectInLengths)).toBeLessThanOrEqual(500);
    expect(observedSourceObjectInLengths.slice(-6)).toEqual([
      500, 500, 250, 500, 500, 250,
    ]);
    // Expanded UIDs include base + `#0`, so max is 1,000 (<= 2 * 500), never 2,500.
    expect(Math.max(...observedItemJobUidInLengths)).toBeLessThanOrEqual(1000);
    expect(Math.max(...observedActivitySourceUidInLengths)).toBeLessThanOrEqual(
      1000,
    );
  });

  it('validates rawChecksum for QUEUED reservations during recovery, restores verified own key or rejects mismatched shared keys, and sets structured error codes across registration failures', async () => {
    const setupQueuedMismatch = (opts: {
      ownRefChecksum?: string;
      incomingKey: string;
    }) => {
      const { prisma, service } = createService();
      const fileX = {
        sourceUid: 'garmin:user-1:queued-x',
        fileName: 'queued-x.fit',
        fileKey: opts.incomingKey,
        checksum: 'sum-a-orig',
        size: 100,
        archivePath: 'queued-x.fit',
        objectType: 'third_party_activity_file' as const,
      };
      const storedSources = new Map<
        string,
        {
          id: string;
          sourceUid: string;
          fileKey: string | null;
          rawStorageKey: string | null;
          rawChecksum: string | null;
        }
      >([
        [
          fileX.sourceUid,
          {
            id: 'src-queued-x',
            sourceUid: fileX.sourceUid,
            fileKey: '2026/12/21/b-wrong-x.fit',
            rawStorageKey: '2026/12/21/b-wrong-x.fit',
            rawChecksum: 'sum-b-wrong',
          },
        ],
      ]);
      const batches = new Map<string, Record<string, unknown>>([
        [
          'batch-a-queued',
          {
            id: 'batch-a-queued',
            userId: 'user-1',
            sourceKind: 'GARMIN',
            status: 'FAILED',
            totalCount: 1,
            failedCount: 0,
            skippedCount: 0,
            requestContext: { source: 'garmin_history' },
            summary: {
              stage: 'FAILED',
              retryable: true,
              registrationPublished: false,
              registrationExpectedCount: 1,
            },
          },
        ],
        [
          'batch-b-abandoned',
          {
            id: 'batch-b-abandoned',
            userId: 'user-1',
            sourceKind: 'GARMIN',
            status: 'FAILED',
            totalCount: 1,
            failedCount: 1,
            skippedCount: 0,
            summary: {
              stage: 'FAILED',
              retryable: false,
              registrationPublished: false,
              registrationAbandoned: true,
            },
          },
        ],
      ]);
      const storedItems: Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
        outcome?: string | null;
        sourceRef?: Record<string, unknown>;
      }> = [
        {
          batchJobId: 'batch-a-queued',
          sourceObjectId: 'src-queued-x',
          sourceUid: fileX.sourceUid,
          position: 0,
          status: 'QUEUED',
          outcome: null,
          sourceRef: {
            fileName: fileX.fileName,
            fileKey: '2026/12/21/a-orig-x.fit',
            externalId: null,
            ...(opts.ownRefChecksum ? { checksum: opts.ownRefChecksum } : {}),
          },
        },
        {
          batchJobId: 'batch-b-abandoned',
          sourceObjectId: 'src-queued-x',
          sourceUid: fileX.sourceUid,
          position: 0,
          status: 'DEAD',
          outcome: 'REGISTRATION_ABANDONED',
        },
      ];

      prisma.importBatchJob.findFirst.mockImplementation(
        async (args: any) => batches.get(args.where.id) ?? null,
      );
      prisma.importBatchJob.findUnique.mockImplementation(
        async (args: any) => batches.get(args.where.id) ?? null,
      );
      prisma.importBatchJob.update.mockImplementation(async (args: any) => {
        const next = { ...batches.get(args.where.id), ...args.data };
        batches.set(args.where.id, next);
        return next;
      });
      prisma.importSourceObject.update.mockImplementation(async (args: any) => {
        for (const entry of storedSources.values()) {
          if (entry.id === args.where.id) {
            if ('fileKey' in args.data) entry.fileKey = args.data.fileKey;
            if ('rawStorageKey' in args.data)
              entry.rawStorageKey = args.data.rawStorageKey;
            if ('rawChecksum' in args.data)
              entry.rawChecksum = args.data.rawChecksum;
          }
        }
        return { id: args.where.id };
      });
      prisma.importSourceObject.findMany.mockImplementation(
        async (args: any) => {
          if (args.where.OR) {
            const requested = new Set<string>(args.where.OR[0].fileKey.in);
            return Array.from(storedSources.values())
              .filter(
                (s) =>
                  (s.fileKey && requested.has(s.fileKey)) ||
                  (s.rawStorageKey && requested.has(s.rawStorageKey)),
              )
              .map((s) => ({
                fileKey: s.fileKey,
                rawStorageKey: s.rawStorageKey,
              }));
          }
          return (args.where.sourceUid.in as string[])
            .map((uid) => storedSources.get(uid))
            .filter(Boolean);
        },
      );
      prisma.importItemJob.updateMany.mockImplementation(async (args: any) => {
        let count = 0;
        for (const item of storedItems) {
          if (
            item.batchJobId === args.where.batchJobId &&
            item.sourceUid === args.where.sourceUid &&
            (!args.where.status || item.status === args.where.status)
          ) {
            Object.assign(item, args.data);
            count += 1;
          }
        }
        return { count };
      });
      prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
        const matches = storedItems.filter((item) => {
          if (
            args.where.batchJobId &&
            item.batchJobId !== args.where.batchJobId
          )
            return false;
          if (args.where.sourceObjectId?.in) {
            return args.where.sourceObjectId.in.includes(item.sourceObjectId);
          }
          return true;
        });
        return matches.map((item) => ({
          ...item,
          batchJob: batches.get(item.batchJobId) ?? null,
        }));
      });
      prisma.importItemJob.count.mockImplementation(
        async (args: any) =>
          storedItems.filter(
            (item) =>
              item.batchJobId === args.where.batchJobId &&
              (!args.where.status || item.status === args.where.status),
          ).length,
      );

      return { prisma, service, fileX, storedSources, storedItems };
    };

    // 1. QUEUED item without verified ownRefChecksum: empty or echoed b-wrong-x.fit MUST reject
    //    with ExternalArchiveRegistrationError.code = IMPORT_SOURCE_FILE_KEY_MISSING.
    for (const incomingKey of ['', '2026/12/21/b-wrong-x.fit']) {
      const { prisma, service, fileX, storedSources } = setupQueuedMismatch({
        incomingKey,
      });
      let err: unknown;
      try {
        await service.registerExternalArchiveFiles({
          batchJobId: 'batch-a-queued',
          userId: 'user-1',
          sourceKind: 'GARMIN' as never,
          provider: 'garmin' as never,
          files: [fileX],
          completedRequestContext: { archive: { stage: 'COMPLETED' } },
          emptySummary: { stage: 'COMPLETED' },
          runningSummary: { stage: 'IMPORTING' },
        });
      } catch (caught) {
        err = caught;
      }
      expect(err).toBeInstanceOf(ExternalArchiveRegistrationError);
      expect((err as ExternalArchiveRegistrationError).code).toBe(
        'IMPORT_SOURCE_FILE_KEY_MISSING',
      );
      expect(prisma.importSourceObject.update).not.toHaveBeenCalled();
      expect(storedSources.get(fileX.sourceUid)).toMatchObject({
        fileKey: '2026/12/21/b-wrong-x.fit',
        rawChecksum: 'sum-b-wrong',
      });
    }

    // 2. QUEUED item WITH verified ownRefChecksum: empty or echoed b-wrong-x.fit restores A's
    //    own key a-orig-x.fit and checksum sum-a-orig.
    for (const incomingKey of ['', '2026/12/21/b-wrong-x.fit']) {
      const { service, fileX, storedSources, storedItems } =
        setupQueuedMismatch({
          ownRefChecksum: 'sum-a-orig',
          incomingKey,
        });
      const published = await service.registerExternalArchiveFiles({
        batchJobId: 'batch-a-queued',
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        provider: 'garmin' as never,
        files: [fileX],
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
      expect(published).toMatchObject({
        published: true,
        queuedCount: 1,
        newlyQueuedCount: 0,
        summary: { queuedCount: 1, newlyQueuedCount: 0 },
      });
      expect(storedSources.get(fileX.sourceUid)).toMatchObject({
        fileKey: '2026/12/21/a-orig-x.fit',
        rawStorageKey: '2026/12/21/a-orig-x.fit',
        rawChecksum: 'sum-a-orig',
      });
      expect(
        storedItems.find((item) => item.batchJobId === 'batch-a-queued'),
      ).toMatchObject({
        status: 'QUEUED',
        sourceRef: {
          fileKey: '2026/12/21/a-orig-x.fit',
          checksum: 'sum-a-orig',
        },
      });
    }

    // 3. Structured error codes on IMPORT_SOURCE_MISSING and IMPORT_REGISTRATION_INCOMPLETE.
    {
      const { prisma, service } = createService();
      simulateBatch(prisma, 'batch-missing-src');
      prisma.importSourceObject.findMany.mockResolvedValue([]);
      prisma.importItemJob.findMany.mockResolvedValue([]);
      let missingErr: unknown;
      try {
        await service.registerExternalArchiveFiles({
          batchJobId: 'batch-missing-src',
          userId: 'user-1',
          sourceKind: 'GARMIN' as never,
          provider: 'garmin' as never,
          files: [
            {
              sourceUid: 'garmin:user-1:missing',
              fileName: 'missing.fit',
              fileKey: '2026/12/21/missing.fit',
              checksum: 'sum-missing',
              size: 10,
              archivePath: 'missing.fit',
              objectType: 'third_party_activity_file',
            },
          ],
          completedRequestContext: { archive: { stage: 'COMPLETED' } },
          emptySummary: { stage: 'COMPLETED' },
          runningSummary: { stage: 'IMPORTING' },
        });
      } catch (caught) {
        missingErr = caught;
      }
      expect(missingErr).toBeInstanceOf(ExternalArchiveRegistrationError);
      expect((missingErr as ExternalArchiveRegistrationError).code).toBe(
        'IMPORT_SOURCE_MISSING',
      );
    }

    {
      const { prisma, service } = createService();
      simulateBatch(prisma, 'batch-incomplete');
      prisma.importSourceObject.findMany.mockResolvedValue([
        {
          id: 'src-inc',
          sourceUid: 'garmin:user-1:inc',
          fileKey: '2026/12/21/inc.fit',
          rawStorageKey: '2026/12/21/inc.fit',
          rawChecksum: 'sum-inc',
        },
      ] as never);
      // Chunk finds no existing items, creates item, then final verification finds nothing.
      prisma.importItemJob.findMany.mockResolvedValue([]);
      let incompleteErr: unknown;
      try {
        await service.registerExternalArchiveFiles({
          batchJobId: 'batch-incomplete',
          userId: 'user-1',
          sourceKind: 'GARMIN' as never,
          provider: 'garmin' as never,
          files: [
            {
              sourceUid: 'garmin:user-1:inc',
              fileName: 'inc.fit',
              fileKey: '2026/12/21/inc.fit',
              checksum: 'sum-inc',
              size: 10,
              archivePath: 'inc.fit',
              objectType: 'third_party_activity_file',
            },
          ],
          completedRequestContext: { archive: { stage: 'COMPLETED' } },
          emptySummary: { stage: 'COMPLETED' },
          runningSummary: { stage: 'IMPORTING' },
        });
      } catch (caught) {
        incompleteErr = caught;
      }
      expect(incompleteErr).toBeInstanceOf(ExternalArchiveRegistrationError);
      expect((incompleteErr as ExternalArchiveRegistrationError).code).toBe(
        'IMPORT_REGISTRATION_INCOMPLETE',
      );
    }
  });

  it('reports total queuedCount (202) separately from incremental newlyQueuedCount (2) when recovering a 202-file batch after chunk 1', async () => {
    const { prisma, service } = createService();
    const files = Array.from({ length: 202 }, (_, index) => ({
      sourceUid: `garmin:user-1:counts-${index}`,
      fileName: `counts-${index}.fit`,
      fileKey: `2026/12/21/counts-${index}.fit`,
      checksum: `sum-counts-${index}`,
      size: 100,
      archivePath: `counts-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    const storedSources = new Map<
      string,
      {
        id: string;
        sourceUid: string;
        fileKey: string;
        rawStorageKey: string;
        rawChecksum: string;
      }
    >();
    const storedItems: Array<{
      batchJobId: string;
      sourceObjectId: string;
      sourceUid: string;
      position: number;
      status: string;
    }> = [];
    for (let i = 0; i < 200; i += 1) {
      const f = files[i]!;
      storedSources.set(f.sourceUid, {
        id: `src-${i}`,
        sourceUid: f.sourceUid,
        fileKey: f.fileKey,
        rawStorageKey: f.fileKey,
        rawChecksum: f.checksum,
      });
      storedItems.push({
        batchJobId: 'batch-counts',
        sourceObjectId: `src-${i}`,
        sourceUid: f.sourceUid,
        position: i,
        status: 'QUEUED',
      });
    }

    simulateBatch(prisma, 'batch-counts', 202);
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        for (const row of args.data as Array<{
          sourceUid: string;
          fileKey: string;
          rawChecksum: string;
        }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `src-${row.sourceUid}`,
              sourceUid: row.sourceUid,
              fileKey: row.fileKey,
              rawStorageKey: row.fileKey,
              rawChecksum: row.rawChecksum,
            });
          }
        }
        return { count: args.data.length };
      },
    );
    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      if (args.where.OR) return [];
      return (args.where.sourceUid.in as string[])
        .map((uid) => storedSources.get(uid))
        .filter(Boolean);
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      for (const row of args.data as Array<{
        batchJobId: string;
        sourceObjectId: string;
        sourceUid: string;
        position: number;
        status: string;
      }>) {
        storedItems.push({ ...row });
      }
      return { count: args.data.length };
    });
    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      if (args.where.sourceObjectId?.in) {
        const objSet = new Set(args.where.sourceObjectId.in as string[]);
        return storedItems.filter((item) => objSet.has(item.sourceObjectId));
      }
      return storedItems;
    });
    prisma.importItemJob.count.mockImplementation(
      async (args: any) =>
        storedItems.filter(
          (item) =>
            item.batchJobId === args.where.batchJobId &&
            (!args.where.status || item.status === args.where.status),
        ).length,
    );

    const recovered = await service.registerExternalArchiveFiles({
      batchJobId: 'batch-counts',
      userId: 'user-1',
      sourceKind: 'GARMIN' as never,
      provider: 'garmin' as never,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });

    expect(recovered).toMatchObject({
      published: true,
      totalCount: 202,
      queuedCount: 202,
      newlyQueuedCount: 2,
      summary: {
        queuedCount: 202,
        newlyQueuedCount: 2,
        registeredCount: 202,
        alreadyRegisteredCount: 200,
      },
    });
  });
});
