import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { ImportBatchService } from '../import-batch.service';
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
        groupBy: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        createMany: jest.fn(async (args: { data?: unknown[] }) => ({
          count: args.data?.length ?? 0,
        })),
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
      { status: 'SKIPPED', outcome: 'UPSTREAM_DATA_UNAVAILABLE', lastError: 'private' },
      { status: 'DEAD', outcome: 'UPSTREAM_ACCESS_DENIED', lastError: 'private' },
      { status: 'FAILED', outcome: 'UPSTREAM_FETCH_FAILED', lastError: 'private' },
    ] as never);
    const result = await service.getBatchItems('batch-1', 'user-1');
    expect(result.items.map((item) => item.lastErrorCode)).toEqual([
      'IMPORT_SOURCE_UNAVAILABLE', 'IMPORT_SOURCE_ACCESS_DENIED', 'IMPORT_SOURCE_FETCH_FAILED',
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
    prisma.importItemJob.findFirst
      .mockResolvedValueOnce({ id: 'old-done-item' })
      .mockResolvedValueOnce(null);
    prisma.activitySource.findUnique.mockResolvedValue({
      isActive: false,
    });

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

  it('registers >= 2,500 external archive files in chunked 30s transactions with up-front totalCount and idempotent retries', async () => {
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

    const storedSources = new Map<string, { id: string; sourceUid: string }>();
    const storedItems = new Map<
      string,
      { sourceUid: string; position: number }
    >();
    const callOrder: string[] = [];

    prisma.importBatchJob.update.mockImplementation(async (args: any) => {
      if (args.data.summary?.stage === 'REGISTERING') {
        callOrder.push(`batch.update.totalCount=${args.data.totalCount}`);
      } else {
        callOrder.push(`batch.update.final=${args.data.status}`);
      }
      return { id: args.where.id, ...args.data };
    });
    prisma.importBatchJob.findUnique.mockResolvedValue({
      status: 'RUNNING',
    });

    prisma.$transaction.mockImplementation(
      async (work: (tx: unknown) => Promise<unknown>, options?: unknown) => {
        callOrder.push(`tx:${JSON.stringify(options)}`);
        return work(prisma);
      },
    );

    prisma.importSourceObject.findMany.mockImplementation(async (args: any) => {
      const requested = args.where.sourceUid.in as string[];
      return requested
        .map((uid) => storedSources.get(uid))
        .filter((entry): entry is { id: string; sourceUid: string } =>
          Boolean(entry),
        );
    });
    prisma.importSourceObject.createMany.mockImplementation(
      async (args: any) => {
        let count = 0;
        for (const row of args.data as Array<{ sourceUid: string }>) {
          if (!storedSources.has(row.sourceUid)) {
            storedSources.set(row.sourceUid, {
              id: `source-${row.sourceUid}`,
              sourceUid: row.sourceUid,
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

    prisma.importItemJob.findMany.mockImplementation(async (args: any) => {
      const orClauses = (args.where.OR ?? []) as Array<{
        sourceUid?: { in: string[] };
        position?: { in: number[] };
      }>;
      const uidSet = new Set(orClauses[0]?.sourceUid?.in ?? []);
      const posSet = new Set(orClauses[1]?.position?.in ?? []);
      return Array.from(storedItems.values()).filter(
        (item) => uidSet.has(item.sourceUid) || posSet.has(item.position),
      );
    });
    prisma.importItemJob.createMany.mockImplementation(async (args: any) => {
      let count = 0;
      for (const row of args.data as Array<{
        sourceUid: string;
        position: number;
      }>) {
        const key = `${row.position}:${row.sourceUid}`;
        if (!storedItems.has(key)) {
          storedItems.set(key, {
            sourceUid: row.sourceUid,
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

    // Total count must be committed before the first chunk transaction runs.
    expect(callOrder[0]).toBe('batch.update.totalCount=2500');
    expect(prisma.$transaction).toHaveBeenCalledTimes(13);
    for (const [, options] of prisma.$transaction.mock.calls as Array<
      [unknown, { timeout?: number; maxWait?: number }]
    >) {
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
          skippedDuplicateCount: 0,
          chunkCount: 13,
        }),
      }),
    });

    // Re-running registration for the same batch must be idempotent.
    prisma.importEventLog.create.mockClear();
    prisma.importItemJob.createMany.mockClear();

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

    expect(storedItems.size).toBe(fileCount);
    expect(prisma.importItemJob.createMany).not.toHaveBeenCalled();
    expect(prisma.importEventLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.importEventLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        data: expect.objectContaining({
          queuedCount: 0,
          skippedDuplicateCount: 2500,
        }),
      }),
    });
  });

  it('preserves terminal or post-processing batch status when finalizing external archive registration', async () => {
    const { prisma, service } = createService();
    prisma.importBatchJob.update.mockResolvedValue({ id: 'batch-1' });
    prisma.importBatchJob.findUnique.mockResolvedValue({
      status: 'POST_PROCESSING',
    });
    prisma.importSourceObject.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'src-1', sourceUid: 'uid-1' }]);

    await service.registerExternalArchiveFiles({
      batchJobId: 'batch-1',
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

    const finalUpdateCall = prisma.importBatchJob.update.mock.calls.at(
      -1,
    )?.[0] as {
      data: { status: string };
    };
    expect(finalUpdateCall.data.status).toBe('POST_PROCESSING');
  });

  it('batch filters queueable external archive sources across empty, mixed, and large chunked inputs', async () => {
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

    // Mixed state: running, done+active, done+inactive (deleted), and brand new.
    prisma.importItemJob.findMany.mockResolvedValueOnce([
      { sourceUid: 'uid-running', status: 'NORMALIZING' },
      { sourceUid: 'uid-done-active', status: 'DONE' },
      { sourceUid: 'uid-done-deleted', status: 'DONE' },
    ] as never);
    prisma.activitySource.findMany.mockResolvedValueOnce([
      { sourceUid: 'uid-done-active' },
    ] as never);

    await expect(
      service.filterQueueableExternalArchiveSources({
        userId: 'user-1',
        sourceKind: 'GARMIN' as never,
        sourceUids: [
          'uid-new',
          'uid-running',
          'uid-done-active',
          'uid-done-deleted',
          'uid-new',
        ],
      }),
    ).resolves.toEqual(['uid-new', 'uid-done-deleted']);

    // Large input chunks queries into bounded IN lists.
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
});
