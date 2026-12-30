import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { NotificationRepository } from '@/notification/persistence/notification.repository';
import { ImportItemWorkerService } from '../import-item.worker';
import { UserPostProcessWorkerService } from '../user-post-process.worker';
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
        upsert: jest.fn(async (args: any) => ({
          id: `source-${args.create.sourceUid}`,
        })),
      },
      importItemJob: {
        findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        findMany: jest.fn(async () => []),
        groupBy: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
        create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      },
      activitySource: {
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

  it('hashes external identifiers only at the log boundary', async () => {
    const { prisma, service } = createService();
    const log = jest.fn();
    Object.assign(service, { logger: { log } });
    const externalId = 'alice@example.com_12345.fit';
    const sourceUid = 'provider:13800138000_ACTIVITY.fit';
    prisma.importBatchJob.create.mockResolvedValueOnce({ id: 'batch' });
    prisma.importItemJob.create.mockResolvedValueOnce({ id: 'item' });
    await service.createExternalProviderImportBatch({
      userId: 'user-1',
      sourceKind: 'FILE',
      provider: 'upload',
      candidates: [{ sourceUid, externalId, objectType: 'FILE' }],
      requestContext: {},
    });
    expect(prisma.importSourceObject.upsert.mock.calls[0][0]).toMatchObject({
      create: { sourceUid, externalId },
      update: { externalId },
    });
    const lines = JSON.stringify(log.mock.calls);
    expect(lines).not.toMatch(/13800138000|alice@example\.com/);
    for (const id of [sourceUid, externalId]) {
      expect(lines).toContain(
        `uid:${createHash('sha256').update(id).digest('hex').slice(0, 12)}`,
      );
    }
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
            originalname: '13800138000_ACTIVITY.fit',
            buffer: Buffer.from('first'),
            size: 5,
            mimetype: 'application/octet-stream',
          },
          {
            originalname: 'alice@example.com_12345.fit',
            buffer: Buffer.from('second'),
            size: 6,
            mimetype: 'application/octet-stream',
          },
        ] as Express.Multer.File[],
      });

      expect(storage.uploadFile).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(logSpy.mock.calls)).not.toMatch(
        /13800138000|alice@example\.com/,
      );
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

  it.each(['', '  '])(
    'resumes by file key when scanId is %j',
    async (scanId) => {
      const { service, prisma } = createService();
      const batch = await service.createExternalArchiveImportBatch({
        userId: 'user-1',
        sourceKind: 'FILE',
        requestContext: { archive: { scanId, fileKey: 'archive-a' } },
        summary: {},
      });
      expect(batch).toMatchObject({ id: 'batch-1' });
      expect(prisma.importBatchJob.create).not.toHaveBeenCalled();
    },
  );

  it('yields between bounded archive pages even when all items are duplicates', async () => {
    const { service, prisma } = createService();
    prisma.importBatchJob.findFirst.mockResolvedValue({
      id: 'batch-1',
      userId: 'user-1',
      sourceKind: 'FILE',
      status: 'RUNNING',
      totalCount: 3001,
      summary: { archiveScanInProgress: true },
    } as never);
    let yielded = true;
    const sizes: number[] = [];
    prisma.$queryRaw.mockImplementation(async (...params: unknown[]) => {
      const uids = params[1];
      if (!Array.isArray(uids)) return []; // Batch row lock
      expect(yielded).toBe(true);
      yielded = false;
      setImmediate(() => {
        yielded = true;
      });
      sizes.push(uids.length);
      return uids.map((uid) => ({ uid })) as never;
    });
    const result = await service.registerExternalArchiveFiles({
      userId: 'user-1',
      batchJobId: 'batch-1',
      sourceKind: 'FILE',
      provider: 'garmin',
      archiveScanInProgress: true,
      files: Array.from({ length: 3001 }, (_, i) => ({
        sourceUid: String(i),
        fileName: 'f.fit',
        fileKey: 'key',
        checksum: 'abc',
        size: 1,
        archivePath: 'fixture',
        objectType: 'third_party_activity_file' as const,
      })),
    });
    expect(sizes).toEqual([...Array(15).fill(200), 1]);
    expect(prisma.$transaction).toHaveBeenCalledTimes(sizes.length);
    expect(result).toMatchObject({
      queuedCount: 3001,
      newlyQueuedCount: 0,
      skippedCount: 3001,
    });
    expect(prisma.importBatchJob.update).not.toHaveBeenCalled();
  });

  it('publishes terminal counts during a scan without closing the batch', async () => {
    const { service, prisma } = createService();
    prisma.importBatchJob.findUnique.mockResolvedValueOnce({
      id: 'batch-1',
      totalCount: 200,
      summary: { archiveScanInProgress: true },
    });
    prisma.importItemJob.groupBy.mockResolvedValueOnce([
      { status: 'DONE', _count: { _all: 198 } },
      { status: 'SKIPPED', _count: { _all: 1 } },
      { status: 'DEAD', _count: { _all: 1 } },
    ]);
    await service.refreshBatchProgress('batch-1');
    expect(prisma.importBatchJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'RUNNING',
          completedAt: null,
          successCount: 198,
          skippedCount: 1,
          failedCount: 1,
        }),
      }),
    );
    expect(prisma.userPostProcessJob.upsert).not.toHaveBeenCalled();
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
    prisma.importSourceObject.findMany
      .mockResolvedValueOnce([
        {
          id: 'source-object-done',
          sourceUid: 'intervals_icu:user-1:done-activity',
          rawChecksum: null,
          metadata: {
            listChecksum: stableChecksum(unchangedActivity),
          },
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'source-intervals_icu:user-1:running-activity',
          sourceUid: 'intervals_icu:user-1:running-activity',
          importRevision: 'rev-running',
          completedImportRevision: null,
          importRevokedAt: null,
        },
      ]);
    prisma.importItemJob.findMany
      .mockResolvedValueOnce([
        {
          sourceUid: 'intervals_icu:user-1:done-activity',
          status: 'DONE',
        },
        {
          sourceUid: 'intervals_icu:user-1:running-activity',
          status: 'NORMALIZING',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'running-item',
          sourceObjectId: 'source-intervals_icu:user-1:running-activity',
          sourceUid: 'intervals_icu:user-1:running-activity',
          status: 'NORMALIZING',
          batchJob: { id: 'running-batch' },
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
});

const postgres = process.env.CORE_MIGRATION_TEST_POSTGRES_URL
  ? describe
  : describe.skip;
const userId = 'archive-test';
const identity = { userId, sourceKind: 'FILE', provider: 'garmin' } as const;
const completion = {
  userId,
  completedRequestContext: { suppressThirdPartyExport: true },
  runningSummary: { scanned: true },
  emptySummary: { empty: true },
};
function files(count: number, start = 0) {
  return Array.from({ length: count }, (_, i) => ({
    sourceUid: `private-uid-${start + i}`,
    fileKey: `storage-${start + i}`,
    fileName: 'private-name.fit',
    externalId: 'private-external',
    checksum: String(start + i),
    archivePath: 'fixture',
    size: 123,
    objectType: 'third_party_activity_file' as const,
  }));
}

postgres('external archive registration', () => {
  let progressScans = 0;
  let database: ChildProcess;
  let db: PrismaClient;
  let repository: ReturnType<typeof importingJobRepository>;
  let jobs: ImportingJobService;
  let service: ImportBatchService;
  let batchJobId: string;
  const translate = { t: (key: string) => key };
  const append = (page: ReturnType<typeof files>, id = batchJobId) =>
    service.registerExternalArchiveFiles({
      ...identity,
      batchJobId: id,
      files: page,
      archiveScanInProgress: true,
    });
  const finalize = () =>
    service.finalizeExternalArchiveScan({ batchJobId, ...completion });
  const read = () =>
    db.importBatchJob.findUniqueOrThrow({ where: { id: batchJobId } });
  const create = (fileKey = 'archive-a') =>
    service.createExternalArchiveImportBatch({
      ...identity,
      requestContext: fileKey ? { archive: { fileKey } } : {},
      summary: {},
    });

  beforeAll(async () => {
    database = fork(
      resolve(__dirname, '../../analyze/spec/activity-recompute-postgres.mjs'),
      [],
      {
        execArgv: [],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      },
    );
    const datasourceUrl = await new Promise<string>((done, fail) => {
      database.once('message', (message: { databaseUrl: string }) =>
        done(message.databaseUrl),
      );
      database.once('error', fail);
      database.once('exit', (code) =>
        fail(new Error(`Test database exited: ${code}`)),
      );
    });
    const client = new PrismaClient({
      datasourceUrl,
      log: [{ level: 'query', emit: 'event' }],
    });
    client.$on('query', ({ query }) => {
      if (query.includes('t_import_item_job') && query.includes('GROUP BY'))
        progressScans++;
    });
    db = client;
    repository = importingJobRepository(db as never);
    jobs = new ImportingJobService(repository);
    service = new ImportBatchService(
      db as never,
      {} as never,
      translate as never,
      jobs,
      { users: () => db.t_user } as never,
      {} as never,
    );
  }, 30_000);

  afterAll(async () => {
    await db?.$disconnect();
    if (database && database.exitCode === null) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  beforeEach(async () => {
    await db.t_user.deleteMany({ where: { id: userId } });
    await db.t_user.create({
      data: {
        id: userId,
        name: 'Fixture',
        email: 'archive@example.invalid',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    batchJobId = (await create()).id;
  });

  it('only resumes the same open archive and rejects unregistered files after EOF', async () => {
    await append(files(1));
    const [b, replayB] = await Promise.all([
      create('archive-b'),
      create('archive-b'),
    ]);
    expect(b.id).not.toBe(batchJobId);
    expect(replayB.id).toBe(b.id);
    expect((await create()).id).toBe(batchJobId);
    expect(
      await service.finalizeExternalArchiveScan({
        ...completion,
        batchJobId,
        completedRequestContext: { archive: { fileKey: 'archive-a' } },
      }),
    ).toMatchObject({ status: 'RUNNING' });
    expect(await append(files(1, 1), b.id)).toMatchObject({
      newlyQueuedCount: 1,
    });
    expect(await append(files(1))).toMatchObject({ newlyQueuedCount: 0 });
    // The second UID exists in a different batch. It was never registered in A.
    await expect(append(files(2))).rejects.toThrow('ARCHIVE_SCAN_CLOSED');
    await expect(append(files(1, 2))).rejects.toThrow('ARCHIVE_SCAN_CLOSED');
    expect(await read()).toMatchObject({
      totalCount: 1,
      summary: { archiveScanInProgress: false },
    });
    const next = await create();
    expect(next.id).not.toBe(batchJobId);
    expect(next.id).not.toBe(b.id);
    expect(await append(files(1, 2), next.id)).toMatchObject({
      newlyQueuedCount: 1,
    });
    expect((await create('')).id).not.toBe((await create('')).id);
  });

  it.each([true, false])(
    'closes and notifies once with finalize first = %s',
    async (finalizeFirst) => {
      const close = jest.spyOn(repository, 'createPostProcessJob');
      await append(files(200));
      const args: unknown[] = Array.from({ length: 19 }, () => ({}));
      args[0] = db;
      args[1] = { get: () => undefined };
      args[5] = {
        supportsPreprocess: () => true,
        preprocess: async () => ({ finished: true }),
      };
      args[12] = service;
      args[16] = jobs;
      const importer = new ImportItemWorkerService(
        ...(args as ConstructorParameters<typeof ImportItemWorkerService>),
      );
      const finish = async () => {
        let processed = 0;
        while (true) {
          const items = await importer['claimBatch'](200);
          expect(items.length).toBeLessThanOrEqual(1);
          if (!items.length) break;
          await importer['processJob'](items[0]!);
          processed += 1;
          if (processed === 4) {
            expect((await read()).successCount).toBe(4);
            expect(progressScans).toBe(0);
          }
        }
      };
      progressScans = 0;
      await finish();
      expect(progressScans).toBe(1);
      expect(await jobs.recoverFinishedBatches()).toBe(0);
      expect(await read()).toMatchObject({
        status: 'RUNNING',
        successCount: 200,
        completedAt: null,
        notificationSentAt: null,
      });
      expect(await db.userPostProcessJob.count()).toBe(0);
      expect(await db.notification.count()).toBe(0);

      expect(await append(files(2, 199))).toMatchObject({
        queuedCount: 201,
        newlyQueuedCount: 1,
        skippedCount: 1,
      });
      if (finalizeFirst) await finalize();
      else await finish();
      expect(await db.userPostProcessJob.count()).toBe(0);
      if (finalizeFirst) await finish();
      else await finalize();
      expect(progressScans).toBe(3);
      await Promise.all([finalize(), jobs.refreshBatchProgress(batchJobId)]);
      expect(await db.userPostProcessJob.count()).toBe(1);
      expect(await read()).toMatchObject({
        status: 'POST_PROCESSING',
        totalCount: 201,
        summary: {
          archiveScanInProgress: false,
          queuedCount: 201,
          scanned: true,
        },
      });
      const notices = new NotificationDomainService(
        new NotificationRepository(db as never),
      );
      const send = jest.spyOn(notices, 'ensureNotification');
      const worker = new UserPostProcessWorkerService(
        db as never,
        { get: () => undefined } as never,
        {} as never,
        {} as never,
        notices,
        {} as never,
        translate as never,
        { getPreferredLocale: async () => 'en' } as never,
        jobs,
        {} as never,
      );
      await db.userPostProcessJob.updateMany({
        data: {
          createdAt: new Date(Date.now() - 60_000),
          availableAt: new Date(0),
        },
      });
      await worker['drain']();
      await finalize();
      await worker['drain']();
      expect(close).toHaveBeenCalledTimes(1);
      close.mockRestore();
      expect(send).toHaveBeenCalledTimes(1);
      expect(await db.notification.count()).toBe(1);
      expect(await read()).toMatchObject({
        status: 'COMPLETED',
        notificationSentAt: expect.any(Date),
      });
      expect(await append(files(201))).toMatchObject({
        newlyQueuedCount: 0,
        queuedCount: 201,
        skippedCount: 201,
        status: 'COMPLETED',
      });
    },
    20_000,
  );

  it('allocates distinct positions during fan-out and matches successful children to their own mappings', async () => {
    const args: unknown[] = Array.from({ length: 19 }, () => ({}));
    args[0] = db;
    args[1] = { get: () => undefined };
    args[12] = service;
    args[16] = jobs;
    const worker = new ImportItemWorkerService(
      ...(args as ConstructorParameters<typeof ImportItemWorkerService>),
    );
    const [file] = files(1);
    await append([file]);
    const [parent] = await worker['claimBatch'](1);
    worker['activeLeaseTokens'].set(parent.id, parent.lockToken);
    await Promise.all([
      worker['fanOutCanonicalPayloads']({
        jobId: parent.id,
        batchJobId,
        userId,
        sourceObjectId: parent.sourceObjectId,
        payloads: [`${file.sourceUid}#0`, `${file.sourceUid}#1`].map(
          (sourceUid) => ({
            source: { kind: 'FILE', sourceUid },
          }),
        ) as never,
      }),
      append(files(200, 1)),
    ]);
    expect(await finalize()).toMatchObject({
      status: 'RUNNING',
      totalCount: 203,
      summary: { queuedCount: 201 },
    });
    expect(
      await db.importItemJob.count({ where: { batchJobId, status: 'QUEUED' } }),
    ).toBe(202);
    const other = await create('archive-b');
    const replay = () =>
      append([{ ...file, fileKey: 'replacement' }], other.id);
    expect(await replay()).toMatchObject({ newlyQueuedCount: 0 });
    const activity = await db.activity.create({
      data: { userId, hashId: 'split', sportType: 'RUN' },
    });
    // Even two children of the same activity need their own successful item.
    for (const index of [0, 1]) {
      const sourceUid = `${file.sourceUid}#${index}`;
      await db.activitySource.create({
        data: {
          ...identity,
          batchJobId,
          sourceUid,
          sourceObjectId: parent.sourceObjectId,
          activityId: activity.id,
        },
      });
      await db.importItemJob.updateMany({
        where: { batchJobId, sourceUid },
        data: {
          status: index === 0 ? 'DONE' : 'DEAD',
          activityId: activity.id,
        },
      });
    }
    expect(await replay()).toMatchObject({ newlyQueuedCount: 0 });
    expect(
      await db.importSourceObject.findUniqueOrThrow({
        where: { id: parent.sourceObjectId },
      }),
    ).toMatchObject({
      fileKey: file.fileKey,
      rawStorageKey: file.fileKey,
    });
    await db.activitySource.updateMany({
      where: { batchJobId, sourceUid: `${file.sourceUid}#0` },
      data: { isActive: false },
    });
    expect(await replay()).toMatchObject({ newlyQueuedCount: 1 });
  }, 15_000);

  it('deduplicates concurrent overlapping scans without replacing live file pointers', async () => {
    const other = await create('archive-b');
    const [left, right] = await Promise.all([
      append(files(200)),
      append(files(200, 100).reverse(), other.id),
    ]);
    expect(left.newlyQueuedCount + right.newlyQueuedCount).toBe(300);
    expect(await db.importItemJob.count()).toBe(300);
    await db.importItemJob.updateMany({ data: { status: 'FAILED' } });
    expect(
      await append(
        files(300).map((file) => ({ ...file, fileKey: 'replacement' })),
      ),
    ).toMatchObject({ newlyQueuedCount: 0, skippedCount: 300 });
    expect(
      await db.importSourceObject.count({ where: { fileKey: 'replacement' } }),
    ).toBe(0);
  }, 15_000);

  it('keeps committed pages after an interrupted call and resumes from a full replay', async () => {
    const page = files(3001);
    const bad = [...page];
    bad[201] = { ...bad[201], sourceUid: null as never };
    await expect(append(bad)).rejects.toThrow();
    expect(await db.importItemJob.count()).toBe(200);
    expect(await db.importSourceObject.count()).toBe(200);
    expect((await create()).id).toBe(batchJobId);
    await db.importItemJob.updateMany({ data: { status: 'DEAD' } });
    const resumed = await append([
      ...page,
      { ...page[3000], fileKey: 'duplicate' },
    ]);
    expect(resumed).toMatchObject({
      queuedCount: 3001,
      newlyQueuedCount: 2801,
      skippedCount: 201,
    });
    expect(await append(page)).toMatchObject({
      newlyQueuedCount: 0,
      skippedCount: 3001,
    });
    expect(await db.importItemJob.count()).toBe(3001);
    const items = await db.importItemJob.findMany({
      where: { batchJobId },
      orderBy: { position: 'asc' },
      select: { sourceUid: true },
    });
    expect(items.map((item) => item.sourceUid)).toEqual(
      page.map((file) => file.sourceUid),
    );
    expect(await db.importSourceObject.count()).toBe(3001);
    expect(
      await db.importSourceObject.count({ where: { fileKey: 'duplicate' } }),
    ).toBe(0);
    const logs = await db.importEventLog.findMany({ take: 1 });
    expect(JSON.stringify(logs)).not.toContain('private-');
    expect(logs[0].data).toMatchObject({
      sourceUids: expect.arrayContaining([expect.stringMatching(/^uid:/)]),
    });
  }, 30_000);

  it.each([false, true])(
    'retries after deactivation and a failed reactivation (mapped = %s)',
    async (mapped) => {
      const [file] = files(1);
      await append([file]);
      const activity = await db.activity.create({
        data: { userId, hashId: 'archive-fixture', sportType: 'RUN' },
      });
      await db.importItemJob.updateMany({
        data: { status: 'DONE', activityId: activity.id },
      });
      const item = await db.importItemJob.findFirstOrThrow({
        where: { batchJobId },
      });
      const mapping = await db.activitySource.create({
        data: {
          ...identity,
          sourceUid: mapped ? `${file.sourceUid}#0` : file.sourceUid,
          sourceObjectId: mapped ? item.sourceObjectId : null,
          activityId: activity.id,
        },
      });
      const other = await create('archive-b');
      const changed = [{ ...file, fileKey: 'reuploaded' }];
      const shouldQueue = () =>
        service.shouldQueueExternalArchiveSource({
          ...identity,
          sourceUid: file.sourceUid,
        });
      expect(await shouldQueue()).toBe(false);
      expect(await append(changed, other.id)).toMatchObject({
        newlyQueuedCount: 0,
        skippedCount: 1,
      });
      await db.activitySource.update({
        where: { id: mapping.id },
        data: { isActive: false },
      });
      expect(await shouldQueue()).toBe(true);
      expect(await append(changed, other.id)).toMatchObject({
        newlyQueuedCount: 1,
        queuedCount: 1,
      });
      expect(await db.importSourceObject.findMany()).toMatchObject([
        { fileKey: 'reuploaded', rawStorageKey: 'reuploaded' },
      ]);

      // B reactivates A's mapping for the same activity, then its dataset build fails.
      await db.activitySource.update({
        where: { id: mapping.id },
        data: { isActive: true, batchJobId: other.id },
      });
      await db.importItemJob.updateMany({
        where: { batchJobId: other.id },
        data: { status: 'DEAD', activityId: activity.id },
      });
      expect(await shouldQueue()).toBe(true);
      const retry = await create('archive-c');
      expect(await append([file], retry.id)).toMatchObject({
        newlyQueuedCount: 1,
      });
    },
  );

  it('retries a DEAD item with an early active mapping but keeps DONE health files deduplicated', async () => {
    const [file, health] = files(2);
    await append([file]);
    await service.registerExternalArchiveFiles({
      ...identity,
      batchJobId,
      archiveScanInProgress: true,
      files: [{ ...health, objectType: 'third_party_health_file' }],
    });
    const item = await db.importItemJob.findFirstOrThrow({
      where: { sourceUid: file.sourceUid },
    });
    const activity = await db.activity.create({
      data: { userId, hashId: 'early', sportType: 'RUN' },
    });
    await db.activitySource.create({
      data: {
        ...identity,
        sourceUid: file.sourceUid,
        sourceObjectId: item.sourceObjectId,
        activityId: activity.id,
      },
    });
    await db.importItemJob.update({
      where: { id: item.id },
      data: { status: 'DEAD' },
    });
    await db.importItemJob.updateMany({
      where: { sourceUid: health.sourceUid },
      data: { status: 'DONE' },
    });
    expect(await append([file])).toMatchObject({ newlyQueuedCount: 0 });
    expect(
      await service.shouldQueueExternalArchiveSource({
        ...identity,
        sourceUid: file.sourceUid,
      }),
    ).toBe(true);
    expect(
      await service.shouldQueueExternalArchiveSource({
        ...identity,
        sourceUid: health.sourceUid,
      }),
    ).toBe(false);
    const other = await create('archive-b');
    expect(await append([file, health], other.id)).toMatchObject({
      newlyQueuedCount: 1,
      skippedCount: 1,
    });
    expect(
      await db.importItemJob.findMany({ where: { batchJobId: other.id } }),
    ).toMatchObject([{ sourceUid: file.sourceUid, status: 'QUEUED' }]);
  });

  it('automatically closes an empty one-shot registration without notifying', async () => {
    expect(
      await service.registerExternalArchiveFiles({
        ...identity,
        ...completion,
        batchJobId,
        files: [],
      }),
    ).toMatchObject({
      status: 'COMPLETED',
      queuedCount: 0,
      newlyQueuedCount: 0,
      skippedCount: 0,
      summary: { empty: true },
    });
    expect(await db.userPostProcessJob.count()).toBe(0);
  });

  it('allocates fan-out child positions past reserved totalCount so unregistered files never collide and batch closes cleanly', async () => {
    const args: unknown[] = Array.from({ length: 19 }, () => ({}));
    args[0] = db;
    args[1] = { get: () => undefined };
    args[12] = service;
    args[16] = jobs;
    const worker = new ImportItemWorkerService(
      ...(args as ConstructorParameters<typeof ImportItemWorkerService>),
    );
    const reservedBatch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'QUEUED',
        totalCount: 5,
      },
    });
    const source0 = await db.importSourceObject.create({
      data: { userId, sourceKind: 'FILE', sourceUid: 'reserved-file-0' },
    });
    await db.importItemJob.create({
      data: {
        batchJobId: reservedBatch.id,
        userId,
        sourceKind: 'FILE',
        sourceUid: source0.sourceUid,
        sourceObjectId: source0.id,
        position: 0,
        status: 'QUEUED',
      },
    });
    const [parent] = await worker['claimBatch'](1);
    worker['activeLeaseTokens'].set(parent.id, parent.lockToken);

    // Fan out while positions 1..4 are still unregistered.
    await worker['fanOutCanonicalPayloads']({
      jobId: parent.id,
      batchJobId: reservedBatch.id,
      userId,
      sourceObjectId: parent.sourceObjectId,
      payloads: ['reserved-file-0#0', 'reserved-file-0#1'].map((sourceUid) => ({
        source: { kind: 'FILE', sourceUid },
      })) as never,
    });

    const children = await db.importItemJob.findMany({
      where: { batchJobId: reservedBatch.id, status: 'QUEUED' },
      orderBy: { position: 'asc' },
      select: { position: true },
    });
    expect(children.map((c) => c.position)).toEqual([5, 6]);

    // Now register remaining files at reserved positions 1..4 -> zero unique-key collision.
    for (let position = 1; position <= 4; position += 1) {
      const source = await db.importSourceObject.create({
        data: {
          userId,
          sourceKind: 'FILE',
          sourceUid: `reserved-file-${position}`,
        },
      });
      await db.importItemJob.create({
        data: {
          batchJobId: reservedBatch.id,
          userId,
          sourceKind: 'FILE',
          sourceUid: source.sourceUid,
          sourceObjectId: source.id,
          position,
          status: 'DONE',
          completedAt: new Date(),
        },
      });
    }
    await db.importItemJob.updateMany({
      where: { batchJobId: reservedBatch.id, status: 'QUEUED' },
      data: { status: 'DONE', completedAt: new Date() },
    });

    await jobs.refreshBatchProgress(reservedBatch.id);
    const closed = await db.importBatchJob.findUniqueOrThrow({
      where: { id: reservedBatch.id },
    });
    expect(closed).toMatchObject({
      totalCount: 7,
      successCount: 6,
      skippedCount: 1,
      failedCount: 0,
      status: 'POST_PROCESSING',
    });
  });

  it('registers 30,000 files in bounded transactions and replays without duplicates', async () => {
    const all = files(30_000);
    const pages = jest.spyOn(jobs, 'withSourceLocks');
    const result = await service.registerExternalArchiveFiles({
      ...identity,
      ...completion,
      batchJobId,
      files: all,
    });
    expect(pages.mock.calls.map(([page]) => page.sourceUids.length)).toEqual(
      Array(150).fill(200),
    );
    pages.mockRestore();
    expect(result).toMatchObject({
      status: 'RUNNING',
      totalCount: 30000,
      queuedCount: 30000,
      newlyQueuedCount: 30000,
      skippedCount: 0,
      summary: { archiveScanInProgress: false },
    });
    expect(await append(all)).toMatchObject({
      queuedCount: 30000,
      newlyQueuedCount: 0,
      skippedCount: 30000,
    });
    expect(await db.importItemJob.count({ where: { status: 'QUEUED' } })).toBe(
      30000,
    );
    expect(await db.importSourceObject.count()).toBe(30000);
    expect(await db.importEventLog.count()).toBe(150);
  }, 120_000);
});
