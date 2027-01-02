import { describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { ImportingJobModule } from '../importing-job.module';
import { PrismaService } from '@/prisma/prisma.service';
import { ImportingJobRepository } from '../persistence/importing-job.repository';

type AsyncFn = (...args: unknown[]) => Promise<unknown>;

function uniqueConflict(target: unknown) {
  return {
    code: 'P2002',
    meta: { target },
  };
}

async function createRepository(postProcessJobs: {
  findUnique: jest.Mock<AsyncFn>;
  upsert: jest.Mock<AsyncFn>;
}) {
  const moduleRef = await Test.createTestingModule({
    imports: [ImportingJobModule],
  })
    .overrideProvider(PrismaService)
    .useValue({ userPostProcessJob: postProcessJobs })
    .compile();
  return moduleRef.get(ImportingJobRepository);
}

describe('ImportingJobRepository.ensurePostProcessJob', () => {
  it('returns the single winning row to concurrent callers', async () => {
    const winningJob = {
      id: 'post-process-1',
      batchJobId: 'batch-1',
      status: 'PENDING',
    };
    let attempts = 0;
    let releaseBoth!: () => void;
    let markWinnerCommitted!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      releaseBoth = resolve;
    });
    const winnerCommitted = new Promise<void>((resolve) => {
      markWinnerCommitted = resolve;
    });
    const postProcessJobs = {
      findUnique: jest.fn<AsyncFn>(async () => winningJob),
      upsert: jest.fn<AsyncFn>(async () => {
        const attempt = ++attempts;
        if (attempts === 2) releaseBoth();
        await bothStarted;
        if (attempt === 1) {
          markWinnerCommitted();
          return winningJob;
        }
        await winnerCommitted;
        throw uniqueConflict(['batch_job_id']);
      }),
    };
    const repository = await createRepository(postProcessJobs);
    const options = {
      batchJobId: 'batch-1',
      create: {
        userId: 'user-1',
        batchJobId: 'batch-1',
        status: 'PENDING' as const,
      },
    };

    const jobs = await Promise.all([
      repository.ensurePostProcessJob(options),
      repository.ensurePostProcessJob(options),
    ]);

    expect(jobs).toEqual([winningJob, winningJob]);
    expect(postProcessJobs.upsert).toHaveBeenCalledTimes(2);
    expect(postProcessJobs.findUnique).toHaveBeenCalledTimes(1);
    expect(new Set(jobs.map((job) => job.id))).toEqual(
      new Set(['post-process-1']),
    );
  });

  it('does not swallow a unique conflict on another field', async () => {
    const conflict = uniqueConflict(['another_unique_field']);
    const postProcessJobs = {
      findUnique: jest.fn<AsyncFn>(),
      upsert: jest.fn<AsyncFn>(async () => {
        throw conflict;
      }),
    };
    const repository = await createRepository(postProcessJobs);

    await expect(
      repository.ensurePostProcessJob({
        batchJobId: 'batch-1',
        create: {
          userId: 'user-1',
          batchJobId: 'batch-1',
          status: 'PENDING',
        },
      }),
    ).rejects.toBe(conflict);
    expect(postProcessJobs.findUnique).not.toHaveBeenCalled();
  });

  it('rethrows the original conflict when the winning row cannot be read', async () => {
    const conflict = uniqueConflict('t_user_post_process_job_batch_job_id_key');
    const postProcessJobs = {
      findUnique: jest.fn<AsyncFn>(async () => null),
      upsert: jest.fn<AsyncFn>(async () => {
        throw conflict;
      }),
    };
    const repository = await createRepository(postProcessJobs);

    await expect(
      repository.ensurePostProcessJob({
        batchJobId: 'batch-1',
        create: {
          userId: 'user-1',
          batchJobId: 'batch-1',
          status: 'PENDING',
        },
      }),
    ).rejects.toBe(conflict);
  });
});

describe('ImportingJobRepository.refreshBatchProgress', () => {
  async function createRefreshHarness(batchRow: Record<string, unknown>) {
    const batchFindUnique = jest.fn<AsyncFn>(async () => batchRow);
    const batchUpdate = jest.fn<AsyncFn>(
      async ({ data }: { data: unknown }) => ({
        ...batchRow,
        ...(data as Record<string, unknown>),
      }),
    );
    const itemFindFirst = jest.fn<AsyncFn>(async () => ({ status: 'QUEUED' }));
    const itemGroupBy = jest.fn<AsyncFn>(async () => []);
    const postProcessUpsert = jest.fn<AsyncFn>(async () => ({
      id: 'post-1',
      status: 'PENDING',
    }));
    const tx = {
      $queryRaw: jest.fn<AsyncFn>(async () => [{ id: batchRow.id }]),
      importBatchJob: { findUnique: batchFindUnique, update: batchUpdate },
      importItemJob: { findFirst: itemFindFirst, groupBy: itemGroupBy },
      userPostProcessJob: { upsert: postProcessUpsert },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(
        async (work: (client: unknown) => Promise<unknown>) => work(tx),
      ),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ImportingJobModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    return {
      repository: moduleRef.get(ImportingJobRepository),
      tx,
      batchUpdate,
      itemFindFirst,
      itemGroupBy,
      postProcessUpsert,
    };
  }

  it('preserves terminal CANCELLED status on both fast-path and full late refreshes without creating postProcess', async () => {
    const batch = {
      id: 'batch-cancelled',
      userId: 'user-1',
      status: 'CANCELLED',
      totalCount: 5,
      successCount: 1,
      skippedCount: 0,
      failedCount: 1,
      summary: { archiveScanInProgress: false },
      startedAt: new Date('2026-08-01T00:00:00.000Z'),
      completedAt: new Date('2026-08-01T00:05:00.000Z'),
      postProcessJobs: [],
    };
    const {
      repository,
      tx,
      batchUpdate,
      itemFindFirst,
      itemGroupBy,
      postProcessUpsert,
    } = await createRefreshHarness(batch);

    await expect(
      repository.refreshBatchProgress('batch-cancelled', tx as never, 'DONE'),
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    await expect(
      repository.refreshBatchProgress('batch-cancelled', tx as never),
    ).resolves.toMatchObject({ status: 'CANCELLED' });

    expect(batchUpdate).not.toHaveBeenCalled();
    expect(itemFindFirst).not.toHaveBeenCalled();
    expect(itemGroupBy).not.toHaveBeenCalled();
    expect(postProcessUpsert).not.toHaveBeenCalled();
  });

  it('preserves a sealed empty 0-item COMPLETED batch without triggering postProcess', async () => {
    const completedAt = new Date('2026-08-01T00:05:00.000Z');
    const batch = {
      id: 'batch-empty-sealed',
      userId: 'user-1',
      status: 'COMPLETED',
      totalCount: 0,
      successCount: 0,
      skippedCount: 0,
      failedCount: 0,
      summary: { archiveScanInProgress: false, empty: true },
      startedAt: null,
      completedAt,
      postProcessJobs: [],
    };
    const { repository, tx, batchUpdate, postProcessUpsert } =
      await createRefreshHarness(batch);

    await expect(
      repository.refreshBatchProgress('batch-empty-sealed', tx as never),
    ).resolves.toMatchObject({ status: 'COMPLETED', completedAt });

    expect(batchUpdate).not.toHaveBeenCalled();
    expect(postProcessUpsert).not.toHaveBeenCalled();
  });

  it('closes an unsealed 0-item batch as COMPLETED without creating a postProcess job', async () => {
    const batch = {
      id: 'batch-empty-running',
      userId: 'user-1',
      status: 'RUNNING',
      totalCount: 0,
      successCount: 0,
      skippedCount: 0,
      failedCount: 0,
      summary: { archiveScanInProgress: false },
      startedAt: new Date('2026-08-01T00:00:00.000Z'),
      completedAt: null,
      postProcessJobs: [],
    };
    const { repository, tx, batchUpdate, postProcessUpsert } =
      await createRefreshHarness(batch);

    await expect(
      repository.refreshBatchProgress('batch-empty-running', tx as never),
    ).resolves.toMatchObject({ status: 'COMPLETED', totalCount: 0 });

    expect(batchUpdate).toHaveBeenCalledWith({
      where: { id: 'batch-empty-running' },
      data: expect.objectContaining({
        status: 'COMPLETED',
        totalCount: 0,
        completedAt: expect.any(Date),
      }),
    });
    expect(postProcessUpsert).not.toHaveBeenCalled();
  });
});

describe('ImportingJobRepository.rejectFutureActivities', () => {
  it('refreshes userPostProcessJob.summary and safely soft-deletes only non-READY orphan activities', async () => {
    const cutoff = new Date('2026-12-30T15:18:10.000Z');
    const itemFindFirst = jest.fn<AsyncFn>(async () => ({ id: 'item-future' }));
    const itemFindMany = jest.fn<AsyncFn>(async () => [
      {
        id: 'item-future',
        sourceObjectId: 'source-future',
        activity: { id: 501 },
      },
    ]);
    const itemUpdateMany = jest.fn<AsyncFn>(async () => ({ count: 1 }));
    const itemCount = jest.fn<AsyncFn>(async () => 0);
    const activityUpdateMany = jest
      .fn<AsyncFn>()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });
    const postProcessUpdate = jest.fn<AsyncFn>(async () => ({}));
    const queryRaw = jest
      .fn<AsyncFn>()
      .mockResolvedValueOnce([]) // lockFitnessUser
      .mockResolvedValueOnce([{ id: 'batch-1' }]) // lockBatch
      .mockResolvedValueOnce([
        {
          id: 'post-1',
          summary: {
            batchStatus: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
            correctnessReplayActivityCount: 1,
          },
        },
      ]);

    const tx = {
      $queryRaw: queryRaw,
      importItemJob: {
        findFirst: itemFindFirst,
        findMany: itemFindMany,
        updateMany: itemUpdateMany,
        count: itemCount,
      },
      activity: {
        updateMany: activityUpdateMany,
      },
      userPostProcessJob: {
        update: postProcessUpdate,
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(
        async (work: (client: unknown) => Promise<unknown>) => work(tx),
      ),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ImportingJobModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    const repository = moduleRef.get(ImportingJobRepository);
    jest.spyOn(repository, 'refreshBatchProgress').mockResolvedValue({
      id: 'batch-1',
      status: 'FAILED',
      totalCount: 1,
      successCount: 0,
      failedCount: 1,
      skippedCount: 0,
    } as never);

    const result = await repository.rejectFutureActivities({
      jobId: 'post-1',
      batchJobId: 'batch-1',
      userId: 'user-1',
      lockToken: 'lease-1',
      cutoff,
    });

    expect(result).toEqual({
      rejectedItemCount: 1,
      failedActivityCount: 1,
      softDeletedActivityCount: 1,
    });
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['item-future'] }, status: 'DONE' },
      data: {
        status: 'DEAD',
        outcome: 'REJECTED',
        lastErrorCode: 'IMPORT_ACTIVITY_START_IN_FUTURE',
        lastError: 'Activity start time is more than 24 hours ahead',
      },
    });
    expect(activityUpdateMany).toHaveBeenNthCalledWith(1, {
      where: {
        userId: 'user-1',
        startTime: { gt: cutoff },
        id: { in: [501] },
        processingStatus: { not: 'READY' },
        readyAt: null,
      },
      data: expect.objectContaining({
        processingStatus: 'FAILED',
        readyAt: null,
      }),
    });
    expect(activityUpdateMany).toHaveBeenNthCalledWith(2, {
      where: {
        userId: 'user-1',
        startTime: { gt: cutoff },
        id: { in: [501] },
        state: 1,
        processingStatus: { not: 'READY' },
        readyAt: null,
        importItemJobs: {
          none: {
            id: { notIn: ['item-future'] },
            status: { notIn: ['DEAD', 'SKIPPED'] },
          },
        },
        activitySources: {
          none: {
            isActive: true,
            OR: [
              { sourceObjectId: null },
              { sourceObjectId: { notIn: ['source-future'] } },
            ],
          },
        },
      },
      data: { state: 0 },
    });
    expect(postProcessUpdate).toHaveBeenCalledWith({
      where: { id: 'post-1' },
      data: {
        summary: {
          batchStatus: 'FAILED',
          totalCount: 1,
          successCount: 0,
          failedCount: 1,
          skippedCount: 0,
          correctnessReplayActivityCount: 0,
        },
      },
    });
  });

  it('unlinks active plan links for soft-deleted future orphan activities inside the same transaction', async () => {
    const cutoff = new Date('2026-12-30T15:18:10.000Z');
    const linkFindMany = jest
      .fn<AsyncFn>()
      .mockResolvedValueOnce([{ planWorkoutId: 'w-future-orphan' }])
      .mockResolvedValueOnce([]);
    const linkUpdateMany = jest.fn<AsyncFn>(async () => ({ count: 1 }));
    const workoutUpdateMany = jest.fn<AsyncFn>(async () => ({ count: 1 }));
    const queryRaw = jest
      .fn<AsyncFn>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'batch-1' }])
      .mockResolvedValueOnce([
        {
          id: 'post-1',
          summary: {
            batchStatus: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
        },
      ]);

    const tx = {
      $queryRaw: queryRaw,
      importItemJob: {
        findFirst: jest.fn<AsyncFn>(async () => ({ id: 'item-future' })),
        findMany: jest.fn<AsyncFn>(async () => [
          {
            id: 'item-future',
            sourceObjectId: 'source-future',
            activity: { id: 502 },
          },
        ]),
        updateMany: jest.fn<AsyncFn>(async () => ({ count: 1 })),
        count: jest.fn<AsyncFn>(async () => 0),
      },
      activity: {
        updateMany: jest
          .fn<AsyncFn>()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 1 }),
      },
      planWorkoutActivityLink: {
        findMany: linkFindMany,
        updateMany: linkUpdateMany,
      },
      planWorkout: {
        updateMany: workoutUpdateMany,
      },
      userPostProcessJob: {
        update: jest.fn<AsyncFn>(async () => ({})),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(
        async (work: (client: unknown) => Promise<unknown>) => work(tx),
      ),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ImportingJobModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    const repository = moduleRef.get(ImportingJobRepository);
    jest.spyOn(repository, 'refreshBatchProgress').mockResolvedValue({
      id: 'batch-1',
      status: 'FAILED',
      totalCount: 1,
      successCount: 0,
      failedCount: 1,
      skippedCount: 0,
    } as never);

    await repository.rejectFutureActivities({
      jobId: 'post-1',
      batchJobId: 'batch-1',
      userId: 'user-1',
      lockToken: 'lease-1',
      cutoff,
    });

    expect(linkUpdateMany).toHaveBeenCalledWith({
      where: {
        activityId: { in: [502] },
        unlinkedAt: null,
        activity: { state: 0 },
      },
      data: { unlinkedAt: expect.any(Date) },
    });
    expect(workoutUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['w-future-orphan'] }, status: 'DONE' },
      data: {
        status: 'PLANNED',
        completedAt: null,
        revision: { increment: 1 },
      },
    });
  });
});
