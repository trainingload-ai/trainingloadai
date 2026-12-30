import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  importPostProcessPolicy,
  UserPostProcessWorkerService,
} from '../user-post-process.worker';
import { FitnessEvidenceRevisionDriftError } from '@/analyze/chronological-activity-replay.service';
import { ImportingJobService } from '../importing-job.service';

function createImportingJobs(prisma: unknown) {
  const jobs = new ImportingJobService(importingJobRepository(prisma as never));
  jest.spyOn(jobs, 'rejectFutureActivities').mockResolvedValue({
    rejectedItemCount: 0,
    failedActivityCount: 0,
    softDeletedActivityCount: 0,
  });
  return jobs;
}

function userQueries(prisma: Record<string, unknown>) {
  return {
    users: () => prisma.t_user,
    settings: () => prisma.userSetting,
  };
}

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class ActivityService {},
}));

describe('post-process worker polling', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const row = (id: string) => ({
    id,
    user_id: 'user-' + id,
    batch_job_id: 'batch-' + id,
    lock_token: 'token-' + id,
  });

  function polling() {
    const claim = jest
      .fn<(...args: unknown[]) => Promise<ReturnType<typeof row>[]>>()
      .mockResolvedValue([]);
    const findUnique = jest.fn<() => Promise<null>>().mockResolvedValue(null);
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const prisma = {
      $queryRawUnsafe: claim,
      $queryRaw: async () => [],
      $transaction: async () => {
        throw new Error('failure could not be recorded');
      },
      userPostProcessJob: { count: async () => 0, findUnique, updateMany },
    };
    const jobs = createImportingJobs(prisma);
    jest.spyOn(jobs, 'recoverFinishedBatches').mockResolvedValue(0);
    const config: Record<string, number> = {
      'userPostProcessWorker.concurrency': 2,
      'userPostProcessWorker.leaseMs': 60_000,
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: (key: string) => config[key] } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      jobs,
      userQueries(prisma) as never,
    );
    Object.assign(service, { logger });
    return { service, claim, logger, findUnique, updateMany };
  }

  it('handles the first claim failure and keeps just one poll timer', async () => {
    const { service, claim, logger } = polling();
    claim.mockRejectedValueOnce(new Error('temporary failure'));
    service.onModuleInit();
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(1001);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledTimes(1);
    await service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('limits claims to free slots and keeps renewing a sibling after one job fails', async () => {
    const { service, claim, logger, findUnique, updateMany } = polling();
    claim.mockResolvedValueOnce([row('a'), row('b')]);
    let finish!: () => void;
    findUnique
      .mockRejectedValueOnce(new Error('read failed'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(null);
          }),
      );
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(32_000);
    expect(claim.mock.calls.map((call) => call[2])).toEqual([2]);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'b', status: 'RUNNING', lockToken: 'token-b' },
      data: { leaseExpiresAt: expect.any(Date) },
    });
    let stopped = false;
    const shutdown = Promise.resolve(service.onModuleDestroy()).then(() => {
      stopped = true;
    });
    await jest.advanceTimersByTimeAsync(1);
    expect(stopped).toBe(false);
    finish();
    await shutdown;
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('releases a claim racing shutdown without starting replay or spending an attempt', async () => {
    const { service, claim, findUnique, updateMany } = polling();
    let claimed!: () => void;
    claim.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          claimed = () => resolve([row('a')]);
        }),
    );
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(1);
    const stopping = service.onModuleDestroy();
    claimed();
    await stopping;
    expect(findUnique).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'a',
        userId: 'user-a',
        status: 'RUNNING',
        lockToken: 'token-a',
      },
      data: {
        status: 'PENDING',
        availableAt: expect.any(Date),
        lockToken: null,
        leaseExpiresAt: null,
      },
    });
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('UserPostProcessWorkerService', () => {
  it('only suppresses user-facing side effects when maintenance flags are explicitly true', () => {
    expect(importPostProcessPolicy(undefined)).toEqual({
      suppressAthleteStateReassessment: false,
      suppressThirdPartyExport: false,
    });
    expect(
      importPostProcessPolicy({
        suppressAthleteStateReassessment: true,
        suppressThirdPartyExport: true,
      }),
    ).toEqual({
      suppressAthleteStateReassessment: true,
      suppressThirdPartyExport: true,
    });
    expect(
      importPostProcessPolicy({
        suppressAthleteStateReassessment: 'true',
        suppressThirdPartyExport: 1,
      }),
    ).toEqual({
      suppressAthleteStateReassessment: false,
      suppressThirdPartyExport: false,
    });
  });

  it('keeps metric refresh but skips AI review and third-party export for maintenance batches', async () => {
    const recomputeFrom = new Date('2026-08-01T00:00:00.000Z');
    const replay = jest.fn(async () => ({
      runId: 'run-1',
      processedActivities: 1,
      completed: true,
      nextCheckpoint: null,
    }));
    const prisma = {
      userPostProcessJob: {
        findUnique: jest.fn(async () => ({
          recomputeFrom,
          recomputeTo: recomputeFrom,
          affectedSportTypes: ['RUN'],
          replayCheckpoint: null,
        })),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => ({})),
      },
      importItemJob: { findMany: jest.fn(async () => [{ activityId: 42 }]) },
      activity: {
        aggregate: jest.fn(async () => ({
          _min: { startTime: recomputeFrom },
          _max: { startTime: recomputeFrom },
        })),
      },
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          requestContext: {
            source: 'fit_activity_data_repair',
            suppressCompletionNotification: true,
            suppressAthleteStateReassessment: true,
            suppressThirdPartyExport: true,
          },
        })),
      },
    };
    const emit = jest.fn();
    const emitAsync = jest.fn(async () => []);
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      { replay } as never,
      { emitAsync, emit } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    const runBatchThirdPartyExports = jest.fn(async () => ({
      failedProviders: [],
      failedCount: 0,
    }));
    const completeClaimedJob = jest.fn(async () => undefined);
    const resolveFinalBatchStatus = jest.fn(async () => 'COMPLETED');
    Object.assign(service as object, {
      runBatchThirdPartyExports,
      completeClaimedJob,
      resolveFinalBatchStatus,
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    });

    await (
      service as unknown as { processJob: (...args: unknown[]) => unknown }
    ).processJob({
      id: 'post-maintenance',
      userId: 'user-1',
      batchJobId: 'batch-maintenance',
    });

    expect(replay).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        effectiveFrom: recomputeFrom,
        includeActivityIds: [42],
        suppressAthleteStateReassessment: true,
      }),
    );
    expect(emit).not.toHaveBeenCalled();
    expect(emitAsync).not.toHaveBeenCalled();
    expect(runBatchThirdPartyExports).not.toHaveBeenCalled();
    expect(completeClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({
        batchJobId: 'batch-maintenance',
        userId: 'user-1',
      }),
      'COMPLETED',
      { failedProviders: [], failedCount: 0 },
    );
  });

  it('claims expired RUNNING jobs with a fresh lease token', async () => {
    const $queryRawUnsafe = jest.fn(async (..._args: unknown[]) => [
      {
        id: 'post-lease',
        user_id: 'user-1',
        batch_job_id: 'batch-1',
        lock_token: 'claimed-token',
      },
    ]);
    const $queryRaw = jest.fn(async () => []);
    const prisma = { $queryRawUnsafe, $queryRaw };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => 60_000) } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );

    await expect(
      (
        service as unknown as { claimBatch: (...args: unknown[]) => unknown }
      ).claimBatch(3),
    ).resolves.toEqual([
      {
        id: 'post-lease',
        userId: 'user-1',
        batchJobId: 'batch-1',
        lockToken: 'claimed-token',
      },
    ]);
    const [sql, now, limit, token, leaseExpiresAt, , , maxAttempts] =
      $queryRawUnsafe.mock.calls[0];
    expect(sql).toContain("status='RUNNING'");
    expect(sql).toContain(
      "attempts=CASE WHEN j.status = 'RUNNING' THEN j.attempts + 1 ELSE j.attempts END",
    );
    expect(sql).toContain('attempts < $7');
    expect(sql).toContain('attempts + 1 < $7');
    expect(sql).toContain('FROM t_activity_analysis_lease lease');
    expect(sql).toContain("lease.source_job_type = 'USER_POST_PROCESS'");
    expect(sql).toContain('lease_expires_at IS NULL');
    expect(sql).toContain('started_at=COALESCE(j.started_at, ($1::timestamptz');
    expect(sql).toContain('updated_at=($1::timestamptz');
    expect(sql).not.toContain('NOW()');
    expect(sql).toContain('>= b.total_count');
    expect(sql).toContain("i.status NOT IN ('DONE','SKIPPED','DEAD')");
    expect(now).toBeInstanceOf(Date);
    expect(limit).toBe(3);
    expect(typeof token).toBe('string');
    expect(leaseExpiresAt).toBeInstanceOf(Date);
    expect(maxAttempts).toBe(60_000);
  });

  it('does not claim a user who already has a live RUNNING post-process job', async () => {
    const $queryRawUnsafe = jest.fn(async (..._args: unknown[]) => []);
    const $queryRaw = jest.fn(async () => []);
    const prisma = { $queryRawUnsafe, $queryRaw };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => 60_000) } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );

    await (
      service as unknown as { claimBatch: (...args: unknown[]) => unknown }
    ).claimBatch(5);

    const [sql] = $queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('running.user_id = j.user_id');
    expect(sql).toContain('running.id <> j.id');
    expect(sql).toContain("running.status = 'RUNNING'");
    expect(sql).toContain('running.lease_expires_at IS NOT NULL');
    expect(sql).toContain('running.lease_expires_at > ($1::timestamptz');
    expect(sql).toContain('lease_expires_at IS NULL');
    expect(sql).toContain('lease_expires_at <= ($1::timestamptz');
    expect(sql).not.toContain('NOW()');
  });

  it('still claims different users in one batch while taking only the earliest job per user', async () => {
    const $queryRawUnsafe = jest.fn(async (..._args: unknown[]) => [
      {
        id: 'post-a',
        user_id: 'user-a',
        batch_job_id: 'batch-a',
        lock_token: 'token-a',
      },
      {
        id: 'post-b',
        user_id: 'user-b',
        batch_job_id: 'batch-b',
        lock_token: 'token-b',
      },
    ]);
    const $queryRaw = jest.fn(async () => []);
    const prisma = { $queryRawUnsafe, $queryRaw };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => 60_000) } as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );

    await expect(
      (
        service as unknown as { claimBatch: (...args: unknown[]) => unknown }
      ).claimBatch(5),
    ).resolves.toEqual([
      {
        id: 'post-a',
        userId: 'user-a',
        batchJobId: 'batch-a',
        lockToken: 'token-a',
      },
      {
        id: 'post-b',
        userId: 'user-b',
        batchJobId: 'batch-b',
        lockToken: 'token-b',
      },
    ]);
    const [sql, , limit] = $queryRawUnsafe.mock.calls[0];
    expect(limit).toBe(5);
    expect(sql).toContain('LIMIT $2');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(sql).toContain('running.user_id = j.user_id');
    expect(sql).toContain('earlier.user_id = j.user_id');
    expect(sql).toContain('earlier.created_at < j.created_at');
    expect(sql).toContain('ORDER BY j.created_at ASC, j.id ASC');
    expect(sql).not.toMatch(
      /NOT EXISTS \(\s*SELECT 1\s+FROM t_user_post_process_job running\s+WHERE running\.status = 'RUNNING'\s*\)/,
    );
  });

  it('replays the earliest same-user window once and lets the sibling skip replay', async () => {
    const earlier = new Date('2026-07-01T00:00:00.000Z');
    const later = new Date('2026-08-01T00:00:00.000Z');
    const openFrom = new Date('2026-06-01T00:00:00.000Z');
    const pagingFrom = new Date('2026-05-01T00:00:00.000Z');
    const checkpoints = new Map<string, unknown>();
    const rows: Record<
      string,
      {
        recomputeFrom: Date;
        recomputeTo: Date;
        affectedSportTypes: string[];
        replayCheckpoint: unknown;
      }
    > = {
      'post-later': {
        recomputeFrom: later,
        recomputeTo: later,
        affectedSportTypes: ['RUN'],
        replayCheckpoint: null,
      },
      'post-earlier': {
        recomputeFrom: earlier,
        recomputeTo: earlier,
        affectedSportTypes: ['CYCLING'],
        replayCheckpoint: null,
      },
    };
    const updateMany = jest.fn(
      async (args: {
        where: { id?: string };
        data: { replayCheckpoint?: unknown };
      }) => {
        if (args.where.id && args.data.replayCheckpoint) {
          checkpoints.set(args.where.id, args.data.replayCheckpoint);
        }
        return { count: 1 };
      },
    );
    const replay = jest.fn(async () => ({
      runId: 'run-1',
      processedActivities: 2,
      completed: true,
      nextCheckpoint: null,
    }));
    const prisma = {
      userPostProcessJob: {
        findUnique: jest.fn(async (args: { where: { id: string } }) => {
          const row = rows[args.where.id];
          if (!row) return null;
          return {
            ...row,
            replayCheckpoint:
              checkpoints.get(args.where.id) ?? row.replayCheckpoint,
          };
        }),
        findMany: jest.fn(async () => [
          {
            id: 'post-paging',
            batchJobId: 'batch-paging',
            recomputeFrom: pagingFrom,
            recomputeTo: pagingFrom,
            replayCheckpoint: {
              nextEffectiveFrom: '2026-05-02T00:00:00.000Z',
            },
            batchJob: {
              totalCount: 1,
              _count: { items: 1 },
              items: [],
            },
          },
          {
            id: 'post-open',
            batchJobId: 'batch-open',
            recomputeFrom: openFrom,
            recomputeTo: openFrom,
            replayCheckpoint: null,
            batchJob: {
              totalCount: 2,
              _count: { items: 1 },
              items: [{ id: 'item-open' }],
            },
          },
          {
            id: 'post-earlier',
            batchJobId: 'batch-earlier',
            recomputeFrom: earlier,
            recomputeTo: earlier,
            replayCheckpoint: null,
            batchJob: {
              totalCount: 1,
              _count: { items: 1 },
              items: [],
            },
          },
        ]),
        updateMany,
      },
      importItemJob: {
        findMany: jest.fn(
          async (args?: { where?: { batchJobId?: string } }) => {
            switch (args?.where?.batchJobId) {
              case 'batch-later':
                return [{ activityId: 42 }];
              case 'batch-earlier':
                return [{ activityId: 7 }];
              case 'batch-open':
                return [{ activityId: 99 }];
              case 'batch-paging':
                return [{ activityId: 100 }];
              default:
                return [];
            }
          },
        ),
      },
      activity: {
        aggregate: jest.fn(async () => ({
          _min: { startTime: later },
          _max: { startTime: later },
        })),
      },
      importBatchJob: {
        findUnique: jest.fn(async () => ({ requestContext: {} })),
      },
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      { replay } as never,
      { emitAsync: jest.fn(async () => []) } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    const runBatchThirdPartyExports = jest.fn(async () => ({
      failedProviders: [],
      failedCount: 0,
    }));
    const completeClaimedJob = jest.fn(async () => undefined);
    const resolveFinalBatchStatus = jest.fn(async () => 'COMPLETED');
    Object.assign(service as object, {
      runBatchThirdPartyExports,
      completeClaimedJob,
      resolveFinalBatchStatus,
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    });
    const processJob = (
      service as unknown as {
        processJob: (...args: unknown[]) => Promise<void>;
      }
    ).processJob.bind(service);

    await processJob({
      id: 'post-later',
      userId: 'user-1',
      batchJobId: 'batch-later',
      lockToken: 'lock-later',
    });

    expect(replay).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        sourceJobId: 'post-later',
        effectiveFrom: earlier,
        includeActivityIds: [42, 7],
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'post-earlier',
          userId: 'user-1',
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: {
          replayCheckpoint: expect.objectContaining({
            replaySatisfiedFrom: earlier.toISOString(),
            replaySatisfiedThrough: expect.any(String),
            replaySatisfiedBy: 'post-later',
          }),
        },
      }),
    );
    expect(updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'post-open' }),
      }),
    );
    expect(updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'post-paging' }),
      }),
    );
    expect(runBatchThirdPartyExports).toHaveBeenCalledWith(
      expect.objectContaining({
        batchJobId: 'batch-later',
        activityIds: [42],
      }),
    );
    expect(completeClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({ batchJobId: 'batch-later', userId: 'user-1' }),
      'COMPLETED',
      expect.any(Object),
    );

    await processJob({
      id: 'post-earlier',
      userId: 'user-1',
      batchJobId: 'batch-earlier',
      lockToken: 'lock-earlier',
    });

    expect(replay).toHaveBeenCalledTimes(1);
    expect(runBatchThirdPartyExports).toHaveBeenCalledWith(
      expect.objectContaining({
        batchJobId: 'batch-earlier',
        activityIds: [7],
      }),
    );
    expect(completeClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({
        batchJobId: 'batch-earlier',
        userId: 'user-1',
      }),
      'COMPLETED',
      expect.any(Object),
    );
    expect(completeClaimedJob).toHaveBeenCalledTimes(2);
  });

  it('fences final batch publication after the lease moves to another worker', async () => {
    const updateBatch = jest.fn(async () => ({}));
    const prisma = {
      $transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          $queryRaw: jest.fn(async () => []),
          userPostProcessJob: {
            updateMany: jest.fn(async () => ({ count: 0 })),
          },
          importBatchJob: { update: updateBatch },
        }),
      ),
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );

    await expect(
      (
        service as unknown as {
          completeClaimedJob: (...args: unknown[]) => unknown;
        }
      ).completeClaimedJob(
        {
          id: 'post-1',
          batchJobId: 'batch-1',
          lockToken: 'old-token',
        },
        'COMPLETED',
      ),
    ).rejects.toThrow('lease lost');
    expect(updateBatch).not.toHaveBeenCalled();
  });

  it('skips replay side effects when the batch has no analyzable activity', async () => {
    const refreshUserFitnessProfilePre = jest.fn();
    const refreshUserFitnessProfilePost = jest.fn();
    const emitAsync = jest.fn();
    const emit = jest.fn();
    const prisma = {
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
        callback(prisma as never),
      ),
      userPostProcessJob: {
        findUnique: jest.fn(async () => ({
          recomputeFrom: null,
          recomputeTo: null,
          affectedSportTypes: [],
        })),
        update: jest.fn(async () => ({ attempts: 0 })),
      },
      importItemJob: { findMany: jest.fn(async () => []) },
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          status: 'POST_PROCESSING',
          sourceKind: 'FILE',
          totalCount: 1,
          successCount: 1,
          failedCount: 0,
          skippedCount: 0,
          requestContext: { suppressCompletionNotification: true },
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      {
        refreshUserFitnessProfilePre,
        refreshUserFitnessProfilePost,
      } as never,
      { emitAsync, emit } as never,
      {} as never,
      { run: jest.fn() } as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    (service as unknown as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    await (
      service as unknown as { processJob: (...args: unknown[]) => unknown }
    ).processJob({
      id: 'post-old-only',
      userId: 'user-1',
      batchJobId: 'batch-old-only',
    });

    expect(refreshUserFitnessProfilePre).not.toHaveBeenCalled();
    expect(refreshUserFitnessProfilePost).not.toHaveBeenCalled();
    expect(emitAsync).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('importing.batch.settled', {
      userId: 'user-1',
      sourceKind: 'FILE',
      outcome: 'success',
    });
    expect(prisma.userPostProcessJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'post-old-only' },
        data: expect.objectContaining({ status: 'COMPLETED' }),
      }),
    );
  });

  it('does not start correctness replay when a maintenance batch has no analysis items', async () => {
    const recomputeFrom = new Date('2026-08-01T00:00:00.000Z');
    const replay = jest.fn(async () => ({
      runId: 'run-1',
      processedActivities: 0,
      completed: true,
      nextCheckpoint: null,
    }));
    const emitAsync = jest.fn(async () => []);
    const prisma = {
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
        callback(prisma as never),
      ),
      userPostProcessJob: {
        findUnique: jest.fn(async () => ({
          recomputeFrom,
          recomputeTo: recomputeFrom,
          affectedSportTypes: ['RUN'],
        })),
        update: jest.fn(async () => ({ attempts: 0 })),
      },
      importItemJob: { findMany: jest.fn(async () => []) },
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          status: 'POST_PROCESSING',
          totalCount: 0,
          successCount: 0,
          failedCount: 0,
          skippedCount: 0,
          requestContext: { suppressCompletionNotification: true },
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      { replay } as never,
      { emitAsync } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    (service as unknown as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    await (
      service as unknown as { processJob: (...args: unknown[]) => unknown }
    ).processJob({
      id: 'post-maintenance',
      userId: 'user-1',
      batchJobId: 'batch-maintenance',
    });

    expect(replay).not.toHaveBeenCalled();
  });

  it.each([
    'upload',
    'fit_activity_data_repair',
    'activity_source_primary_reselected',
  ])('settles only a user batch on DEAD for %s', async (source) => {
    const emit = jest.fn();
    const createdAt = new Date('2026-07-01T00:00:00.000Z');
    const ensureNotification = jest.fn(async () => ({ created: true }));
    const prisma = {
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
        callback(prisma),
      ),
      userPostProcessJob: {
        findUnique: jest.fn(async () => ({
          recomputeFrom: new Date(),
          recomputeTo: new Date(),
          affectedSportTypes: ['RUN'],
        })),
        findFirst: jest.fn(async () => ({ attempts: 0 })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          requestContext: {
            source,
            trigger: source,
            suppressCompletionNotification: source !== 'upload',
          },
          status: 'PARTIAL_FAILED',
          successCount: 1,
          createdAt,
          sourceKind: 'FILE',
        })),
        update: jest.fn(async () => ({})),
      },
      importItemJob: {
        findMany: jest.fn(async () => [{ activityId: 42 }]),
      },
      activity: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      {
        get: jest.fn((key: string) =>
          key === 'userPostProcessWorker.maxAttempts' ? 1 : undefined,
        ),
      } as never,
      {
        replay: jest.fn(async () => {
          throw new Error('fitness unavailable');
        }),
      } as never,
      { emit } as never,
      { ensureImportBatchFailureNotification: ensureNotification } as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    (service as unknown as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    await (
      service as unknown as { processJob: (...args: unknown[]) => unknown }
    ).processJob({
      id: 'post-dead',
      userId: 'user-1',
      batchJobId: 'batch-dead',
    });

    expect(prisma.userPostProcessJob.updateMany).toHaveBeenCalledWith({
      where: { id: 'post-dead', userId: 'user-1', status: 'RUNNING' },
      data: expect.objectContaining({ status: 'DEAD' }),
    });
    expect(prisma.importBatchJob.update).toHaveBeenCalledWith({
      where: { id: 'batch-dead' },
      data: expect.objectContaining({
        status: 'PARTIAL_FAILED',
        completedAt: expect.any(Date),
      }),
    });
    expect(prisma.activity.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        importItemJobs: {
          some: {
            batchJobId: 'batch-dead',
            userId: 'user-1',
            status: 'DONE',
            analysisRequired: true,
          },
          none: {
            userId: 'user-1',
            status: { notIn: ['SKIPPED', 'DEAD'] },
            analysisRequired: true,
            batchJob: { createdAt: { gt: createdAt } },
          },
        },
        processingStatus: { not: 'READY' },
        readyAt: null,
      },
      data: expect.objectContaining({ processingStatus: 'FAILED' }),
    });
    if (source !== 'upload') expect(emit).not.toHaveBeenCalled();
    else
      expect(emit).toHaveBeenCalledWith('importing.batch.settled', {
        userId: 'user-1',
        sourceKind: 'FILE',
        outcome: 'processing_failed',
      });
    if (source !== 'upload') expect(ensureNotification).not.toHaveBeenCalled();
    else
      expect(ensureNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ batchStatus: 'PARTIAL_FAILED' }),
        }),
        prisma,
      );
  });

  it('delegates automatic activity exports to the provider registry', async () => {
    const run = jest.fn(async () => ({
      results: {
        intervalsIcu: { skippedCount: 1 },
        strava: { skippedCount: 1 },
        wahoo: { exportedCount: 1 },
        suunto: { exportedCount: 1 },
      },
      providerLabels: {
        intervalsIcu: 'Intervals.icu',
        strava: 'Strava',
        wahoo: 'Wahoo',
        suunto: 'Suunto',
      },
      failures: [],
    }));
    const prisma = {};
    const service = new UserPostProcessWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { run } as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    (service as unknown as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const outcome = await (
      service as unknown as {
        runBatchThirdPartyExports: (...args: unknown[]) => unknown;
      }
    ).runBatchThirdPartyExports({
      batchJobId: 'batch-1',
      postProcessJobId: 'post-process-1',
      userId: 'user-1',
      activityIds: [1367],
    });

    expect(run).toHaveBeenCalledWith({
      userId: 'user-1',
      activityIds: [1367],
    });
    expect(outcome).toEqual({ failedProviders: [], failedCount: 0 });
  });

  it('marks automatic provider export failures for the batch notification', async () => {
    const prisma = {};
    const service = new UserPostProcessWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        run: jest.fn(async () => ({
          results: {
            wahoo: {
              exportedCount: 0,
              pendingCount: 0,
              failedCount: 1,
              skippedCount: 0,
              results: [{ activityId: 1367, status: 'FAILED' }],
            },
          },
          providerLabels: { wahoo: 'Wahoo', suunto: 'Suunto' },
          failures: [
            {
              provider: 'suunto',
              displayName: 'Suunto',
              error: 'Suunto unavailable',
            },
          ],
        })),
      } as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );
    (service as unknown as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    await expect(
      (
        service as unknown as {
          runBatchThirdPartyExports: (...args: unknown[]) => unknown;
        }
      ).runBatchThirdPartyExports({
        batchJobId: 'batch-1',
        postProcessJobId: 'post-process-1',
        userId: 'user-1',
        activityIds: [1367],
      }),
    ).resolves.toEqual({
      failedProviders: ['Wahoo', 'Suunto'],
      failedCount: 2,
    });
  });

  it('includes automatic provider export failures in the batch notification', async () => {
    const ensureNotification = jest.fn(async () => ({
      notificationId: 'notification-1',
      created: true,
    }));
    const prisma = {
      importBatchJob: {
        findUnique: jest.fn(async () => ({
          status: 'COMPLETED',
          totalCount: 1,
          successCount: 1,
          failedCount: 0,
          skippedCount: 0,
          requestContext: {},
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const service = new UserPostProcessWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { ensureNotification } as never,
      {} as never,
      undefined,
      undefined,
      createImportingJobs(prisma),
      userQueries(prisma) as never,
    );

    await (
      service as unknown as {
        sendBatchNotification: (...args: unknown[]) => unknown;
      }
    ).sendBatchNotification(
      {
        batchJobId: 'batch-1',
        userId: 'user-1',
        lang: 'en',
        exportOutcome: {
          failedProviders: ['Wahoo', 'Suunto'],
          failedCount: 2,
        },
      },
      prisma,
    );

    expect(ensureNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'IMPORT_BATCH_PARTIAL_FAILED',
        bodyMarkdown: expect.stringContaining(
          'Third-party upload failed for Wahoo, Suunto',
        ),
        data: expect.objectContaining({
          thirdPartyExportFailedProviders: ['Wahoo', 'Suunto'],
          thirdPartyExportFailedCount: 2,
        }),
      }),
      prisma,
    );
  });

  it('logs retryable FITNESS_EVIDENCE_REVISION_DRIFT at WARN and exhausted DEAD drift at ERROR', async () => {
    const runCase = async (attempts: number) => {
      const recomputeFrom = new Date('2026-12-14T00:00:00.000Z');
      const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
      const tx = {
        $executeRaw: jest.fn(async () => 1),
        $queryRaw: jest.fn(async () => []),
        userPostProcessJob: {
          findFirst: jest.fn(async () => ({ attempts })),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        importBatchJob: {
          findUnique: jest.fn(async () => null),
        },
        activity: {
          findMany: jest.fn(async () => []),
          updateMany: jest.fn(async () => ({ count: 0 })),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        ),
        userPostProcessJob: {
          findUnique: jest.fn(async () => ({
            recomputeFrom,
            recomputeTo: recomputeFrom,
            affectedSportTypes: ['RUN'],
            replayCheckpoint: { evidenceDriftDeferrals: 3 },
          })),
          findFirst: jest.fn(async () => ({
            replayCheckpoint: { evidenceDriftDeferrals: 3 },
          })),
          findMany: jest.fn(async () => []),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        importItemJob: { findMany: jest.fn(async () => [{ activityId: 77 }]) },
        activity: {
          aggregate: jest.fn(async () => ({
            _min: { startTime: recomputeFrom },
            _max: { startTime: recomputeFrom },
          })),
        },
        importBatchJob: {
          findUnique: jest.fn(async () => ({ requestContext: {} })),
        },
      };
      const emit = jest.fn();
      const service = new UserPostProcessWorkerService(
        prisma as never,
        { get: jest.fn(() => undefined) } as never,
        {
          replay: jest.fn(async () => {
            throw new FitnessEvidenceRevisionDriftError();
          }),
        } as never,
        { emit, emitAsync: jest.fn(async () => []) } as never,
        {} as never,
        {} as never,
        undefined,
        undefined,
        createImportingJobs(prisma),
        userQueries(prisma) as never,
      );
      Object.assign(service as object, { logger });
      await (
        service as unknown as {
          processJob: (job: Record<string, unknown>) => Promise<void>;
        }
      ).processJob({
        id: 'post-drift-1',
        batchJobId: 'batch-drift-1',
        userId: 'user-1',
        lockToken: 'token-1',
      });
      if (attempts === 0) expect(emit).not.toHaveBeenCalled();
      return logger;
    };

    const retryableLogger = await runCase(0);
    expect(retryableLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('FITNESS_EVIDENCE_REVISION_DRIFT'),
    );
    expect(retryableLogger.error).not.toHaveBeenCalled();

    const exhaustedLogger = await runCase(5);
    expect(exhaustedLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('FITNESS_EVIDENCE_REVISION_DRIFT'),
    );
  });

  describe('sendBatchNotification ASSOCIATED_NO_REBUILD suppression', () => {
    async function runBatchNotificationCase(args: {
      batch: {
        sourceKind?: string;
        status: string;
        totalCount: number;
        successCount: number;
        failedCount: number;
        skippedCount: number;
        requestContext?: Record<string, unknown>;
      };
      items: Array<{ status: string; outcome: string | null }>;
      exportOutcome?: { failedProviders: string[]; failedCount: number };
      postProcessingFailed?: boolean;
    }) {
      const ensureNotification = jest.fn(async () => ({
        notificationId: 'notification-1',
        created: true,
      }));
      const ensureImportBatchFailureNotification = jest.fn(async () => ({
        notificationId: 'notification-fail-1',
        created: true,
      }));
      const updateBatch = jest.fn(async () => ({}));
      const findManyItems = jest.fn(async () => args.items);
      const prisma = {
        importBatchJob: {
          findUnique: jest.fn(async () => ({
            sourceKind: 'APPLE_HEALTH',
            requestContext: {},
            ...args.batch,
          })),
          update: updateBatch,
        },
        importItemJob: {
          findMany: findManyItems,
        },
      };
      const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
      const service = new UserPostProcessWorkerService(
        prisma as never,
        {} as never,
        {} as never,
        {} as never,
        {
          ensureNotification,
          ensureImportBatchFailureNotification,
        } as never,
        {} as never,
        undefined,
        undefined,
        createImportingJobs(prisma),
        userQueries(prisma) as never,
      );
      Object.assign(service as object, { logger });

      await (
        service as unknown as {
          sendBatchNotification: (...params: unknown[]) => Promise<void>;
        }
      ).sendBatchNotification(
        {
          batchJobId: 'batch-assoc-test',
          userId: 'user-1',
          lang: 'en',
          exportOutcome: args.exportOutcome,
          postProcessingFailed: args.postProcessingFailed,
        },
        prisma,
      );

      return {
        ensureNotification,
        ensureImportBatchFailureNotification,
        updateBatch,
        findManyItems,
        logger,
      };
    }

    it('suppresses IMPORT_BATCH_COMPLETED and marks notificationSentAt for single, multi, and skipped-mixed ASSOCIATED_NO_REBUILD batches', async () => {
      const cases = [
        {
          batch: {
            status: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [{ status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' }],
        },
        {
          batch: {
            status: 'COMPLETED',
            totalCount: 4,
            successCount: 4,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
          ],
        },
        {
          batch: {
            status: 'COMPLETED',
            totalCount: 3,
            successCount: 2,
            failedCount: 0,
            skippedCount: 1,
          },
          items: [
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'SKIPPED', outcome: 'DUPLICATE' },
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
          ],
        },
      ];

      for (const testCase of cases) {
        const result = await runBatchNotificationCase(testCase);
        expect(result.ensureNotification).not.toHaveBeenCalled();
        expect(
          result.ensureImportBatchFailureNotification,
        ).not.toHaveBeenCalled();
        expect(result.updateBatch).toHaveBeenCalledWith({
          where: { id: 'batch-assoc-test' },
          data: { notificationSentAt: expect.any(Date) },
        });
        expect(result.logger.log).toHaveBeenCalledWith(
          expect.stringContaining('Suppressed completion notification'),
        );
      }
    });

    it('still sends notifications for CREATED, PRIMARY_REBUILT, mixed, unknown-outcome, DEAD, or export-failed batches', async () => {
      const notifyingCases = [
        {
          label: 'single CREATED',
          expectedKind: 'IMPORT_BATCH_COMPLETED',
          batch: {
            status: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [{ status: 'DONE', outcome: 'CREATED' }],
        },
        {
          label: 'single PRIMARY_REBUILT',
          expectedKind: 'IMPORT_BATCH_COMPLETED',
          batch: {
            status: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [{ status: 'DONE', outcome: 'PRIMARY_REBUILT' }],
        },
        {
          label: 'mixed ASSOCIATED_NO_REBUILD + CREATED',
          expectedKind: 'IMPORT_BATCH_COMPLETED',
          batch: {
            status: 'COMPLETED',
            totalCount: 2,
            successCount: 2,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'DONE', outcome: 'CREATED' },
          ],
        },
        {
          label: 'null outcome DONE',
          expectedKind: 'IMPORT_BATCH_COMPLETED',
          batch: {
            status: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [{ status: 'DONE', outcome: null }],
        },
        {
          label: 'ASSOCIATED_NO_REBUILD with DEAD failure',
          expectedKind: 'IMPORT_BATCH_PARTIAL_FAILED',
          batch: {
            status: 'PARTIAL_FAILED',
            totalCount: 2,
            successCount: 1,
            failedCount: 1,
            skippedCount: 0,
          },
          items: [
            { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' },
            { status: 'DEAD', outcome: null },
          ],
        },
        {
          label: 'ASSOCIATED_NO_REBUILD with export failure',
          expectedKind: 'IMPORT_BATCH_PARTIAL_FAILED',
          batch: {
            status: 'COMPLETED',
            totalCount: 1,
            successCount: 1,
            failedCount: 0,
            skippedCount: 0,
          },
          items: [{ status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD' }],
          exportOutcome: { failedProviders: ['Strava'], failedCount: 1 },
        },
      ];

      for (const testCase of notifyingCases) {
        const result = await runBatchNotificationCase(testCase);
        expect(result.ensureNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: testCase.expectedKind,
          }),
          expect.anything(),
        );
        expect(result.updateBatch).toHaveBeenCalledWith({
          where: { id: 'batch-assoc-test' },
          data: { notificationSentAt: expect.any(Date) },
        });
      }
    });
  });
});
