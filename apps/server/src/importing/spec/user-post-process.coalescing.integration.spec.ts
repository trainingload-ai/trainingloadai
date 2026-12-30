import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { Prisma, PrismaClient, type ImportSourceKind } from '@prisma/client';
import { ImportingJobService } from '../importing-job.service';
import { ImportBatchService } from '../import-batch.service';
import {
  CLAIM_LOCK_USERS_SQL,
  CLAIM_LOCKED_USERS_ITEMS_SQL,
  ImportItemWorkerService,
} from '../import-item.worker';
import { UserPostProcessWorkerService } from '../user-post-process.worker';
import { FitnessEvidenceRevisionDriftError } from '@/analyze/chronological-activity-replay.service';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { NotificationRepository } from '@/notification/persistence/notification.repository';
import { ActivityImportDraftService } from '@/api/activity/activity-import-draft.service';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class {},
  ActivityAnalyzeMode: { LIGHT: 'LIGHT' },
}));

type Claimed = {
  id: string;
  userId: string;
  batchJobId: string;
  lockToken: string;
};
type Scheduler = {
  drain(): Promise<void>;
  claimBatch(limit: number, now?: Date): Promise<Claimed[]>;
  processJob(job: Claimed): Promise<void>;
};
type ItemCompletion = {
  activeLeaseTokens: Map<string, string>;
  claimBatch(limit: number): Promise<ItemClaim[]>;
  processJob(job: ItemClaim): Promise<void>;
  completeActivityItem(jobId: string, batchJobId: string): Promise<void>;
};
type ItemClaim = {
  id: string;
  userId: string;
  batchJobId: string;
  sourceObjectId: string;
  sourceKind: ImportSourceKind;
  lockToken: string;
};
const at = (time: Date, delta: number) => new Date(time.getTime() + delta);
const trainingTime = (day: number) => new Date(Date.UTC(2025, 0, day));
function lockSignal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const nativePostgres = Boolean(process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN);
const realPostgres =
  nativePostgres || Boolean(process.env.CORE_MIGRATION_TEST_POSTGRES_URL);
const concurrent = realPostgres ? it : it.skip;
// The disposable Core database contains only the shared notification fields.
const notificationSelect = {
  id: true,
  kind: true,
  dedupeKey: true,
  bodyMarkdown: true,
  data: true,
  cancelledAt: true,
} satisfies Prisma.NotificationSelect;

describe('durable user post-process coalescing', () => {
  let database: ChildProcess;
  let db: PrismaClient;
  let jobs: ImportingJobService;
  let repository: ReturnType<typeof importingJobRepository>;
  let batches: ImportBatchService;
  let sequence = 0;
  const translate = { t: (key: string) => key };
  const users = { getPreferredLocale: async () => 'en' };

  beforeAll(async () => {
    const databaseFixture = nativePostgres
      ? '../../api/plan/spec/plan-sync-native-postgres.mjs'
      : realPostgres
        ? '../../analyze/spec/activity-recompute-postgres.mjs'
        : '../../api/ai/core/spec/coach-run-postgres.mjs';
    database = fork(resolve(__dirname, databaseFixture), [], {
      execArgv: [],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const address = await new Promise<string>((done, fail) => {
      database.once(
        'message',
        (value: { address?: string; databaseUrl?: string }) =>
          done(
            value.databaseUrl ??
              `postgresql://postgres:postgres@${value.address}/postgres?sslmode=disable`,
          ),
      );
      database.once('error', fail);
      database.once('exit', (code) =>
        fail(new Error(`Test database exited: ${code}`)),
      );
    });
    const url = new URL(address);
    url.searchParams.set('connection_limit', realPostgres ? '8' : '1');
    db = new PrismaClient({ datasourceUrl: url.href });
    await db.$connect();
    // This isolated domain fixture also covers Managed's multiple athletes.
    await db.$executeRawUnsafe('DROP INDEX IF EXISTS t_user_single_owner_key');
    // The shared PGLite helper adds convenience defaults. Restore the migrated
    // identity requirements so both database modes exercise the same fixture.
    await db.$executeRaw`ALTER TABLE t_user
      ALTER COLUMN name DROP DEFAULT,
      ALTER COLUMN email DROP DEFAULT,
      ALTER COLUMN email_verified DROP DEFAULT,
      ALTER COLUMN created_at DROP DEFAULT,
      ALTER COLUMN updated_at DROP DEFAULT`;
    repository = importingJobRepository(db as never);
    jobs = new ImportingJobService(repository);
    batches = new ImportBatchService(
      db as never,
      {} as never,
      translate as never,
      jobs,
      {} as never,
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
    await db.$executeRaw`DELETE FROM t_user`;
    const now = new Date();
    await db.t_user.createMany({
      data: ['athlete-a', 'athlete-b'].map((id) => ({
        id,
        name: 'Synthetic athlete',
        email: `${id}@example.invalid`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    });
  });

  async function seed(args: {
    user?: string;
    createdAt: Date;
    from?: Date;
    pendingItem?: boolean;
    checkpoint?: Prisma.InputJsonValue;
  }) {
    const suffix = ++sequence;
    const userId = args.user ?? 'athlete-a';
    const batch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        totalCount: 1,
        successCount: args.pendingItem ? 0 : 1,
        status: args.pendingItem ? 'RUNNING' : 'POST_PROCESSING',
        requestContext: { suppressAthleteStateReassessment: true },
      },
    });
    const activity = await db.activity.create({
      data: {
        userId,
        hashId: `coalescing-activity-${suffix}`,
        sportType: 'RUN',
        startTime: args.from ?? trainingTime(20),
        processingStatus: 'ANALYZING',
        createdByBatchJobId: batch.id,
      },
    });
    const source = await db.importSourceObject.create({
      data: {
        userId,
        sourceKind: 'FILE',
        sourceUid: `coalescing-source-${suffix}`,
      },
    });
    const item = await db.importItemJob.create({
      data: {
        batchJobId: batch.id,
        userId,
        sourceObjectId: source.id,
        activityId: activity.id,
        sourceKind: 'FILE',
        sourceUid: source.sourceUid,
        status: args.pendingItem ? 'ANALYZING' : 'DONE',
        lockToken: args.pendingItem ? 'item-owner' : null,
      },
    });
    const post = args.pendingItem
      ? null
      : await db.userPostProcessJob.create({
          data: {
            userId,
            batchJobId: batch.id,
            createdAt: args.createdAt,
            availableAt: at(new Date(), -60_000),
            recomputeFrom: activity.startTime,
            recomputeTo: activity.startTime,
            replayCheckpoint: args.checkpoint ?? Prisma.DbNull,
          },
        });
    return { batch, activity, item, post };
  }

  function scheduler(
    replay = jest.fn(async (_request: Record<string, unknown>) => ({
      runId: 'synthetic-run',
      completed: true,
      nextCheckpoint: null,
    })),
  ) {
    const runBatchThirdPartyExports = jest.fn(async () => ({
      failedProviders: [],
      failedCount: 0,
    }));
    const notifications = new NotificationDomainService(
      new NotificationRepository(db as never),
    );
    const service = new UserPostProcessWorkerService(
      db as never,
      { get: () => undefined } as never,
      { replay } as never,
      { emitAsync: async () => [] } as never,
      notifications,
      {} as never,
      translate as never,
      users as never,
      jobs,
      {} as never,
    );
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    Object.assign(service, {
      runBatchThirdPartyExports,
      logger,
    });
    return {
      service,
      worker: service as unknown as Scheduler,
      logger,
      replay,
      notifications,
      runBatchThirdPartyExports,
    };
  }

  function completion(database: Prisma.TransactionClient = db) {
    const service = new ImportItemWorkerService(
      database as never,
      { get: () => undefined } as never,
      { getFileWithKey: async () => Buffer.from('synthetic fit') } as never,
      {} as never,
      {} as never,
      undefined,
      {} as never,
      {} as never,
      {} as never,
      { normalize: async () => ({ payloads: [] }) } as never,
      {} as never,
      {} as never,
      batches,
      {} as never,
      {} as never,
      undefined,
      jobs,
      {} as never,
      {} as never,
    );
    return service as unknown as ItemCompletion;
  }

  it.each(['UTC', 'Asia/Shanghai', 'America/Los_Angeles'])(
    'keeps active import leases and retry times in UTC in database timezone %s',
    async (timezone) => {
      const now = new Date();
      const inline = await seed({
        user: 'athlete-a',
        createdAt: now,
        pendingItem: true,
      });
      const expired = await seed({
        user: 'athlete-b',
        createdAt: now,
        pendingItem: true,
      });
      const retry = await seed({
        user: 'athlete-b',
        createdAt: now,
        pendingItem: true,
      });
      await db.importItemJob.update({
        where: { id: inline.item.id },
        data: {
          status: 'MATERIALIZING',
          lockToken: 'draft-inline:active',
          leaseExpiresAt: at(now, 15 * 60_000),
        },
      });
      await db.importItemJob.update({
        where: { id: expired.item.id },
        data: { leaseExpiresAt: at(now, -60_000) },
      });
      await db.importItemJob.update({
        where: { id: retry.item.id },
        data: { status: 'FAILED', availableAt: at(now, 60_000) },
      });

      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('TimeZone', ${timezone}, true)`;
        const queuedItem = {
          batchJobId: expired.batch.id,
          userId: expired.batch.userId,
          sourceObjectId: expired.item.sourceObjectId,
          sourceKind: 'FILE' as const,
          sourceUid: expired.item.sourceUid,
        };
        const queued = await tx.importItemJob.create({
          data: { ...queuedItem, position: 1 },
        });
        const bulkItemId = 'bulk-queued-item';
        await tx.importItemJob.createMany({
          data: [{ ...queuedItem, id: bulkItemId, position: 2 }],
        });

        const claimStartedAt = Date.now();
        const firstClaims = await completion(tx).claimBatch(10);
        const claimFinishedAt = Date.now();
        expect(firstClaims.map(({ id }) => id)).toEqual([expired.item.id]);
        const claimed = await tx.importItemJob.findUniqueOrThrow({
          where: { id: expired.item.id },
        });
        expect(claimed.startedAt).toEqual(claimed.updatedAt);
        expect(claimed.updatedAt.getTime()).toBeGreaterThanOrEqual(
          claimStartedAt,
        );
        expect(claimed.updatedAt.getTime()).toBeLessThanOrEqual(
          claimFinishedAt,
        );
        expect(claimed.leaseExpiresAt).toEqual(
          at(claimed.updatedAt, 15 * 60_000),
        );

        // Mark each item DONE sequentially to verify create & createMany UTC available_at defaults.
        await tx.importItemJob.update({
          where: { id: expired.item.id },
          data: { status: 'DONE', completedAt: new Date() },
        });
        const secondClaims = await completion(tx).claimBatch(10);
        expect(secondClaims.map(({ id }) => id)).toEqual([queued.id]);
        await tx.importItemJob.update({
          where: { id: queued.id },
          data: { status: 'DONE', completedAt: new Date() },
        });
        const thirdClaims = await completion(tx).claimBatch(10);
        expect(thirdClaims.map(({ id }) => id)).toEqual([bulkItemId]);
        await tx.importItemJob.update({
          where: { id: bulkItemId },
          data: { status: 'DONE', completedAt: new Date() },
        });
        // Future retry and athlete-a's active inline lease must remain unclaimed.
        expect(await completion(tx).claimBatch(10)).toEqual([]);
      });
    },
  );

  it.each(['UTC', 'Asia/Shanghai', 'America/Los_Angeles'])(
    'waits for quiet and unfinished imports in database timezone %s',
    async (timezone) => {
      await db.$executeRawUnsafe(`SET TIME ZONE '${timezone}'`);
      const now = new Date();
      const first = await seed({ createdAt: now });
      const incoming = await seed({
        createdAt: at(now, 2_000),
        pendingItem: true,
        from: trainingTime(10),
      });
      const { worker } = scheduler();
      expect(await worker.claimBatch(5, at(now, 1_000))).toEqual([]);
      expect(await worker.claimBatch(5, at(now, 4_000))).toEqual([]);
      const done = completion();
      done.activeLeaseTokens.set(incoming.item.id, 'item-owner');
      await done.completeActivityItem(incoming.item.id, incoming.batch.id);
      const enqueued = await db.userPostProcessJob.findUniqueOrThrow({
        where: { batchJobId: incoming.batch.id },
      });
      expect(Math.abs(enqueued.createdAt.getTime() - Date.now())).toBeLessThan(
        3_000,
      );
      // Simulate the committed second request arriving three seconds later.
      await db.userPostProcessJob.update({
        where: { batchJobId: incoming.batch.id },
        data: { createdAt: at(now, 3_000) },
      });
      expect(await worker.claimBatch(5, at(now, 5_000))).toEqual([]);
      const claimed = await worker.claimBatch(5, at(now, 6_001));
      expect(claimed.map((job) => job.id)).toEqual([first.post!.id]);
    },
  );

  it('caps waiting despite continuous input and does not delay another user', async () => {
    const now = new Date();
    const first = await seed({ createdAt: now });
    await seed({ createdAt: at(now, 14_000) });
    await seed({ createdAt: now, pendingItem: true });
    const other = await seed({
      createdAt: at(now, -20_000),
      user: 'athlete-b',
    });
    const { worker } = scheduler();
    const early = await worker.claimBatch(5, at(now, 1_000));
    expect(early.map((job) => job.id)).toEqual([other.post!.id]);
    const bounded = await worker.claimBatch(5, at(now, 15_001));
    expect(bounded.map((job) => job.id)).toEqual([first.post!.id]);
    expect(await worker.claimBatch(5, at(now, 20_000))).toEqual([]);
  });

  it.each([
    { nextEffectiveFrom: '2025-01-10T00:00:00.000Z' },
    { pendingPmcRecomputeFrom: '2025-01-10T00:00:00.000Z' },
    { replaySatisfiedThrough: '2025-01-21T00:00:00.000Z' },
  ])(
    'resumes checkpoint work without another coalescing delay: %j',
    async (checkpoint) => {
      const now = new Date();
      // An older fresh request must not hold up an existing replay cursor.
      await seed({ createdAt: at(now, -1_000) });
      const resumed = await seed({ createdAt: now, checkpoint });
      await seed({ createdAt: now, pendingItem: true });
      const { worker } = scheduler();
      expect(
        (await worker.claimBatch(5, at(now, 1))).map((job) => job.id),
      ).toEqual([resumed.post!.id]);
    },
  );

  it('reclaims an expired lease while retaining pending PMC work', async () => {
    const now = new Date();
    const original = await seed({
      createdAt: now,
      checkpoint: { pendingPmcRecomputeFrom: '2025-01-10T00:00:00.000Z' },
    });
    await db.userPostProcessJob.update({
      where: { id: original.post!.id },
      data: {
        status: 'RUNNING',
        lockToken: 'expired-owner',
        leaseExpiresAt: at(now, -1),
      },
    });
    const { worker } = scheduler();
    const [claimed] = await worker.claimBatch(5, now);
    expect(claimed.id).toBe(original.post!.id);
    expect(claimed.lockToken).not.toBe('expired-owner');
    expect(
      (
        await db.userPostProcessJob.findUniqueOrThrow({
          where: { id: claimed.id },
        })
      ).replayCheckpoint,
    ).toEqual({ pendingPmcRecomputeFrom: '2025-01-10T00:00:00.000Z' });
  });

  it('coalesces an earlier late arrival once and preserves a new request created during replay', async () => {
    const now = new Date();
    const later = await seed({
      createdAt: at(now, -10_000),
      from: trainingTime(20),
    });
    const earlier = await seed({
      createdAt: at(now, -5_000),
      from: trainingTime(10),
    });
    let arrived: Awaited<ReturnType<typeof seed>> | undefined;
    const replay = jest.fn(async (_request: Record<string, unknown>) => {
      if (!arrived)
        arrived = await seed({ createdAt: now, from: trainingTime(1) });
      return { runId: 'synthetic-run', completed: true, nextCheckpoint: null };
    });
    const { worker, runBatchThirdPartyExports } = scheduler(replay);
    const [leader] = await worker.claimBatch(5, now);
    await worker.processJob(leader);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveFrom: trainingTime(10),
        includeActivityIds: [later.activity.id, earlier.activity.id],
      }),
    );
    expect(
      (
        await db.userPostProcessJob.findUniqueOrThrow({
          where: { id: arrived!.post!.id },
        })
      ).status,
    ).toBe('PENDING');
    const [sibling] = await worker.claimBatch(5, at(now, 1));
    expect(sibling.id).toBe(earlier.post!.id);
    await worker.processJob(sibling);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(await db.notification.count()).toBe(2);
    expect(await db.activityAiReview.count()).toBe(0);
    expect(runBatchThirdPartyExports).toHaveBeenCalledTimes(2);
    const [next] = await worker.claimBatch(5, at(now, 4_000));
    expect(next.id).toBe(arrived!.post!.id);
    await worker.processJob(next);
    expect(replay).toHaveBeenCalledTimes(2);
    expect(replay.mock.calls[1][0]).toMatchObject({
      effectiveFrom: trainingTime(1),
    });
    expect(await db.notification.count()).toBe(3);
  });

  it('rolls back DONE if creation of the durable replay request fails', async () => {
    const row = await seed({ createdAt: new Date(), pendingItem: true });
    const done = completion();
    done.activeLeaseTokens.set(row.item.id, 'item-owner');
    const broken = jest
      .spyOn(repository, 'createPostProcessJob')
      .mockRejectedValueOnce(new Error('queue unavailable'));
    await expect(
      done.completeActivityItem(row.item.id, row.batch.id),
    ).rejects.toThrow('queue unavailable');
    broken.mockRestore();
    expect(
      (await db.importItemJob.findUniqueOrThrow({ where: { id: row.item.id } }))
        .status,
    ).toBe('ANALYZING');
    expect(await db.userPostProcessJob.count()).toBe(0);
    await done.completeActivityItem(row.item.id, row.batch.id);
    expect(
      (await db.importItemJob.findUniqueOrThrow({ where: { id: row.item.id } }))
        .status,
    ).toBe('DONE');
    expect(await db.userPostProcessJob.count()).toBe(1);
    expect(
      await db.importBatchJob.findUnique({ where: { id: row.batch.id } }),
    ).toMatchObject({ status: 'POST_PROCESSING', successCount: 1 });
  });

  it('replays through the last accepted activity and rejects imports beyond 24 hours across retry and pagination', async () => {
    const now = new Date('2026-01-15T12:00:00.000Z');
    const boundary = at(now, 86_400_000);
    const row = await seed({ createdAt: at(new Date(), -30_000), from: now });
    const addActivity = async (position: number, startTime: Date) => {
      const activity = await db.activity.create({
        data: {
          userId: 'athlete-a',
          hashId: `future-import-${position}`,
          sportType: 'RUN',
          startTime,
          processingStatus: 'ANALYZING',
          createdByBatchJobId: row.batch.id,
        },
      });
      await db.importItemJob.create({
        data: {
          batchJobId: row.batch.id,
          userId: 'athlete-a',
          sourceObjectId: row.item.sourceObjectId,
          sourceKind: 'FILE',
          sourceUid: `future-import-${position}`,
          activityId: activity.id,
          position,
          status: 'DONE',
        },
      });
      return activity.id;
    };
    const near = await addActivity(1, at(now, 2 * 3_600_000));
    const exact = await addActivity(2, boundary);
    const invalid = await addActivity(3, at(boundary, 1));
    await db.importItemJob.create({
      data: {
        batchJobId: row.batch.id,
        userId: 'athlete-a',
        sourceObjectId: row.item.sourceObjectId,
        sourceKind: 'FILE',
        sourceUid: 'reused-future-activity',
        activityId: invalid,
        position: 4,
        status: 'DONE',
        analysisRequired: false,
      },
    });
    await db.importBatchJob.update({
      where: { id: row.batch.id },
      data: { totalCount: 5, successCount: 5 },
    });
    await db.userPostProcessJob.update({
      where: { id: row.post!.id },
      data: { recomputeFrom: at(now, 1_000), recomputeTo: at(boundary, 1) },
    });

    const replay = jest
      .fn(async (request: Record<string, unknown>) => {
        await db.activity.updateMany({
          where: { id: { in: request.includeActivityIds as number[] } },
          data: { processingStatus: 'READY' },
        });
        return {
          runId: 'future-replay',
          completed: true,
          nextCheckpoint: null,
        };
      })
      .mockRejectedValueOnce(new Error('retry the replay'))
      .mockImplementationOnce(async () => {
        await db.activity.updateMany({
          where: { id: { in: [row.activity.id, near] } },
          data: { processingStatus: 'READY' },
        });
        const nextCheckpoint = {
          nextEffectiveFrom: boundary.toISOString(),
          lastActivityId: near,
        };
        await db.userPostProcessJob.update({
          where: { id: row.post!.id },
          data: { replayCheckpoint: nextCheckpoint },
        });
        return {
          runId: 'future-replay',
          completed: false,
          nextCheckpoint: null,
        };
      });
    const { worker, logger } = scheduler(replay);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
    try {
      const [first] = await worker.claimBatch(1);
      await worker.processJob(first);
      expect(replay).toHaveBeenCalledWith(
        expect.objectContaining({
          effectiveFrom: now,
          effectiveTo: boundary,
          includeActivityIds: expect.arrayContaining([
            row.activity.id,
            near,
            exact,
          ]),
        }),
      );
      expect(replay.mock.calls[0][0].includeActivityIds).not.toContain(invalid);
      expect(
        await db.importItemJob.count({
          where: {
            activityId: invalid,
            status: 'DEAD',
            outcome: 'REJECTED',
            lastErrorCode: 'IMPORT_ACTIVITY_START_IN_FUTURE',
          },
        }),
      ).toBe(2);
      expect(
        await db.activity.findUnique({ where: { id: invalid } }),
      ).toMatchObject({ processingStatus: 'FAILED', state: 0, readyAt: null });
      expect(
        await db.userPostProcessJob.findUnique({ where: { id: row.post!.id } }),
      ).toMatchObject({
        summary: expect.objectContaining({
          batchStatus: 'PARTIAL_FAILED',
          totalCount: 5,
          successCount: 3,
          failedCount: 2,
          skippedCount: 0,
        }),
      });
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('IMPORT_ACTIVITY_START_IN_FUTURE'),
      );
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('"rejectedItemCount":2'),
      );

      clock.mockReturnValue(now.getTime() + 1_000);
      const [second] = await worker.claimBatch(1);
      await worker.processJob(second);
      expect(replay.mock.calls[1][0]).toMatchObject({ effectiveTo: boundary });
      expect(replay.mock.calls[1][0].includeActivityIds).not.toContain(invalid);
      const [third] = await worker.claimBatch(1);
      await worker.processJob(third);
      expect(replay.mock.calls[2][0]).toMatchObject({
        effectiveFrom: boundary,
        effectiveTo: boundary,
      });
      expect(replay.mock.calls[2][0].includeActivityIds).not.toContain(invalid);
      expect(
        await db.activity.count({
          where: {
            id: { in: [row.activity.id, near, exact] },
            processingStatus: 'READY',
          },
        }),
      ).toBe(3);
      expect(
        await db.importBatchJob.findUnique({ where: { id: row.batch.id } }),
      ).toMatchObject({
        status: 'PARTIAL_FAILED',
        successCount: 3,
        failedCount: 2,
      });
      expect(
        await batches.getBatchSummary(row.batch.id, 'athlete-a'),
      ).toMatchObject({
        counts: {
          readyActivities: 3,
          processingActivities: 0,
          analysisFailedActivities: 0,
        },
      });
      expect(
        await db.notification.findMany({ select: notificationSelect }),
      ).toMatchObject([{ kind: 'IMPORT_BATCH_PARTIAL_FAILED' }]);
      expect(
        (await batches.getBatchItems(row.batch.id, 'athlete-a')).items[3],
      ).toMatchObject({
        lastError: 'common.error.import_activity_start_in_future',
      });
    } finally {
      clock.mockRestore();
    }
  });

  it('preserves READY activities and activities with other active sources when post-process rejects future items', async () => {
    const now = new Date('2026-01-15T12:00:00.000Z');
    const future = at(now, 48 * 3_600_000);
    const row = await seed({ createdAt: at(new Date(), -30_000), from: now });

    const readyActivity = await db.activity.create({
      data: {
        userId: 'athlete-a',
        hashId: 'future-ready-activity',
        sportType: 'RUN',
        startTime: future,
        state: 1,
        processingStatus: 'READY',
        readyAt: now,
      },
    });
    const sharedSourceActivity = await db.activity.create({
      data: {
        userId: 'athlete-a',
        hashId: 'future-shared-source-activity',
        sportType: 'RUN',
        startTime: future,
        state: 1,
        processingStatus: 'ANALYZING',
        readyAt: null,
      },
    });
    const otherSource = await db.importSourceObject.create({
      data: {
        userId: 'athlete-a',
        sourceKind: 'FILE',
        sourceUid: 'other-active-source',
      },
    });
    await db.activitySource.create({
      data: {
        activityId: sharedSourceActivity.id,
        userId: 'athlete-a',
        sourceObjectId: otherSource.id,
        sourceKind: 'FILE',
        sourceUid: otherSource.sourceUid,
        isActive: true,
      },
    });

    await db.importItemJob.createMany({
      data: [
        {
          batchJobId: row.batch.id,
          userId: 'athlete-a',
          sourceObjectId: row.item.sourceObjectId,
          sourceKind: 'FILE',
          sourceUid: 'ready-future-item',
          activityId: readyActivity.id,
          position: 1,
          status: 'DONE',
        },
        {
          batchJobId: row.batch.id,
          userId: 'athlete-a',
          sourceObjectId: row.item.sourceObjectId,
          sourceKind: 'FILE',
          sourceUid: 'shared-future-item',
          activityId: sharedSourceActivity.id,
          position: 2,
          status: 'DONE',
        },
      ],
    });
    await db.importBatchJob.update({
      where: { id: row.batch.id },
      data: { totalCount: 3, successCount: 3 },
    });

    const { worker } = scheduler();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
    try {
      const [claimed] = await worker.claimBatch(1);
      await worker.processJob(claimed);

      expect(
        await db.activity.findUnique({ where: { id: readyActivity.id } }),
      ).toMatchObject({
        state: 1,
        processingStatus: 'READY',
        readyAt: now,
      });
      expect(
        await db.activity.findUnique({
          where: { id: sharedSourceActivity.id },
        }),
      ).toMatchObject({
        state: 1,
        processingStatus: 'FAILED',
        readyAt: null,
      });
    } finally {
      clock.mockRestore();
    }
  });

  it('does not claim coverage for a sibling whose activity moved into the future', async () => {
    const now = new Date();
    const later = at(now, 6 * 3_600_000);
    const earlier = at(now, 2 * 3_600_000);
    const leader = await seed({ createdAt: at(now, -10_000), from: later });
    const sibling = await seed({
      createdAt: at(now, -5_000),
      from: at(now, -30_000),
    });
    await db.activity.update({
      where: { id: sibling.activity.id },
      data: { startTime: earlier },
    });
    const { worker, replay } = scheduler();
    const [first] = await worker.claimBatch(1, now);
    expect(first.id).toBe(leader.post!.id);
    await worker.processJob(first);
    expect(replay.mock.calls[0][0]).toMatchObject({
      effectiveTo: later,
      includeActivityIds: [leader.activity.id],
    });
    const [second] = await worker.claimBatch(1, now);
    expect(second.id).toBe(sibling.post!.id);
    await worker.processJob(second);
    expect(replay.mock.calls[1][0]).toMatchObject({
      effectiveTo: earlier,
      includeActivityIds: [sibling.activity.id],
    });
  });

  concurrent(
    'takes the fitness lock before writing an out-of-range activity',
    async () => {
      const now = new Date();
      const row = await seed({
        createdAt: at(now, -30_000),
        from: at(now, 2 * 86_400_000),
      });
      const [job] = await scheduler().worker.claimBatch(1, now);
      const locked = lockSignal();
      const release = lockSignal();
      const replay = db.$transaction(async (tx) => {
        await lockFitnessUser(tx, job.userId);
        locked.resolve();
        await release.promise;
        await tx.$queryRaw`SELECT id FROM t_activity WHERE id = ${row.activity.id} FOR UPDATE NOWAIT`;
      });
      await Promise.race([locked.promise, replay]);
      const rejection = jobs.rejectFutureActivities({
        ...job,
        jobId: job.id,
        cutoff: at(now, 86_400_000),
      });
      try {
        let waitingForLock = false;
        for (let attempt = 0; attempt < 50 && !waitingForLock; attempt++) {
          const [lock] = await db.$queryRaw<Array<{ waiting: boolean }>>`
          SELECT EXISTS(SELECT 1 FROM pg_locks
            WHERE locktype = 'advisory' AND NOT granted) AS waiting
        `;
          waitingForLock = lock.waiting;
          if (!waitingForLock)
            await new Promise((done) => setTimeout(done, 10));
        }
        expect(waitingForLock).toBe(true);
      } finally {
        release.resolve();
        await Promise.all([replay, rejection]);
      }
      expect(
        await db.activity.findUnique({ where: { id: row.activity.id } }),
      ).toMatchObject({ processingStatus: 'FAILED' });
    },
  );

  it('recovers a historical terminal batch at startup and respects the recovery interval', async () => {
    const now = new Date();
    const finished = await seed({ createdAt: now, pendingItem: true });
    const registering = await seed({ createdAt: now, pendingItem: true });
    const retrying = await seed({ createdAt: now, pendingItem: true });
    await db.importItemJob.updateMany({
      where: { id: { in: [finished.item.id, registering.item.id] } },
      data: { status: 'DONE', lockToken: null, completedAt: now },
    });
    await db.importBatchJob.update({
      where: { id: registering.batch.id },
      data: { totalCount: 2 },
    });
    await db.importItemJob.update({
      where: { id: retrying.item.id },
      data: { status: 'FAILED', lockToken: null },
    });

    const replay = jest.fn(async (_request: Record<string, unknown>) => {
      await db.activity.update({
        where: { id: finished.activity.id },
        data: { processingStatus: 'READY', readyAt: now },
      });
      return { runId: 'recovered-run', completed: true, nextCheckpoint: null };
    });
    const { worker } = scheduler(replay);
    const recover = jest.spyOn(jobs, 'recoverFinishedBatches');
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
    try {
      await worker.drain();
      const [recovered] = await worker.claimBatch(5, at(now, 60_000));
      expect(recovered?.batchJobId).toBe(finished.batch.id);
      await worker.processJob(recovered);
      expect(await db.userPostProcessJob.findMany()).toMatchObject([
        { batchJobId: finished.batch.id, status: 'COMPLETED' },
      ]);
      expect(
        await db.importBatchJob.findUnique({
          where: { id: finished.batch.id },
        }),
      ).toMatchObject({ status: 'COMPLETED', successCount: 1 });
      expect(await db.notification.count()).toBe(1);
      expect(
        await db.activity.findUnique({ where: { id: finished.activity.id } }),
      ).toMatchObject({ processingStatus: 'READY' });
      expect(replay).toHaveBeenCalledWith(
        expect.objectContaining({ includeActivityIds: [finished.activity.id] }),
      );

      clock.mockReturnValue(now.getTime() + 5 * 60_000 - 1);
      await worker.drain();
      expect(recover).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(now.getTime() + 5 * 60_000);
      await worker.drain();
      expect(recover).toHaveBeenCalledTimes(2);
      expect(await db.userPostProcessJob.count()).toBe(1);
      expect(
        await db.importBatchJob.count({ where: { status: 'RUNNING' } }),
      ).toBe(2);
    } finally {
      clock.mockRestore();
      recover.mockRestore();
    }
  });

  concurrent(
    'recovers after terminal item publication across two workers and skips a locked batch',
    async () => {
      const now = new Date();
      const locked = await seed({ createdAt: now, pendingItem: true });
      const available = await seed({ createdAt: now, pendingItem: true });
      await db.importBatchJob.updateMany({
        where: { id: { in: [locked.batch.id, available.batch.id] } },
        data: { status: 'QUEUED' },
      });
      await db.importItemJob.update({
        where: { id: locked.item.id },
        data: { status: 'DEAD', lockToken: null, completedAt: now },
      });
      await db.importItemJob.update({
        where: { id: available.item.id },
        data: {
          status: 'QUEUED',
          lockToken: null,
          activityId: null,
          sourceRef: { fileKey: 'synthetic.fit' },
        },
      });
      const importer = completion();
      const [claimed] = await importer.claimBatch(1);
      expect(claimed.id).toBe(available.item.id);
      const interrupted = jest
        .spyOn(batches, 'refreshBatchProgress')
        .mockRejectedValueOnce(new Error('worker stopped before aggregation'));
      try {
        await importer.processJob(claimed);
        expect(
          await db.importItemJob.findUnique({ where: { id: claimed.id } }),
        ).toMatchObject({
          status: 'FAILED',
          attempts: 1,
          completedAt: null,
        });
      } finally {
        interrupted.mockRestore();
      }
      // Simulate a legacy writer that committed the item before its counter.
      await db.importItemJob.update({
        where: { id: available.item.id },
        data: {
          status: 'SKIPPED',
          lastErrorCode: 'no_payloads',
          completedAt: now,
        },
      });
      expect(
        await db.importBatchJob.findUnique({
          where: { id: available.batch.id },
        }),
      ).toMatchObject({ status: 'QUEUED' });
      expect(await db.userPostProcessJob.count()).toBe(0);

      const first = scheduler().worker;
      const second = scheduler().worker;
      const lockAcquired = lockSignal();
      const release = lockSignal();
      const holdingLock = db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM t_import_batch_job
        WHERE id = ${locked.batch.id} FOR UPDATE`;
        lockAcquired.resolve();
        await release.promise;
      });
      try {
        await Promise.race([lockAcquired.promise, holdingLock]);
        await Promise.all([first.drain(), second.drain()]);
        expect(await db.userPostProcessJob.findMany()).toMatchObject([
          { batchJobId: available.batch.id },
        ]);
      } finally {
        release.resolve();
        await holdingLock;
      }
      const [recovered] = await first.claimBatch(5, at(now, 60_000));
      expect(recovered.batchJobId).toBe(available.batch.id);
      await first.processJob(recovered);
      expect(
        await db.importBatchJob.findUnique({
          where: { id: available.batch.id },
        }),
      ).toMatchObject({ status: 'COMPLETED', skippedCount: 1 });
      await expect(jobs.recoverFinishedBatches()).resolves.toBe(1);
      await expect(jobs.recoverFinishedBatches()).resolves.toBe(0);
      expect(await db.userPostProcessJob.count()).toBe(2);
      expect(
        await db.importBatchJob.findUnique({
          where: { id: locked.batch.id },
        }),
      ).toMatchObject({ status: 'POST_PROCESSING', failedCount: 1 });
    },
  );

  async function draftWriter(
    interrupt?: (args: { draftId: string; itemJobId: string }) => Promise<void>,
  ) {
    const userId = 'athlete-a';
    const source = await db.importSourceObject.create({
      data: { userId, sourceKind: 'FILE', sourceUid: 'draft-source' },
    });
    const draft = await db.activityImportDraft.create({
      data: {
        userId,
        sourceObjectId: source.id,
        sourceUid: source.sourceUid,
        payload: {
          identity: { dedupeKey: 'draft-dedupe' },
          summary: {},
          records: [],
          laps: [],
        },
      },
    });
    const service = new ActivityImportDraftService(
      db as never,
      {} as never,
      {} as never,
      {
        materialize: async (args: {
          batchJobId: string;
          itemJobId: string;
        }) => {
          await interrupt?.({ ...args, draftId: draft.id });
          const activity = await db.activity.create({
            data: {
              userId,
              hashId: `draft-${args.batchJobId}`,
              sportType: 'RUN',
              startTime: trainingTime(20),
              createdByBatchJobId: args.batchJobId,
            },
          });
          return { activity };
        },
      } as never,
      { generateParquetFileByCanonicalPayload: async () => undefined } as never,
      {} as never,
      batches,
      translate as never,
      jobs,
      { scheduleAfterCanonicalCommit: async () => undefined } as never,
      { emit: jest.fn() } as never,
    );
    return {
      service,
      request: { draftId: draft.id, userId, sessionRpe: null },
    };
  }

  it('rolls back draft completion and replay publication together before a successful retry', async () => {
    const { service, request } = await draftWriter();
    const createPostProcessJob =
      repository.createPostProcessJob.bind(repository);
    const interrupted = jest
      .spyOn(repository, 'createPostProcessJob')
      .mockImplementationOnce(async (batchId, tx) => {
        await createPostProcessJob(batchId, tx);
        throw new Error('interrupted before draft completion');
      });
    try {
      await expect(service.commitDraft(request)).rejects.toThrow(
        'interrupted before draft completion',
      );
    } finally {
      interrupted.mockRestore();
    }
    expect(await db.userPostProcessJob.count()).toBe(0);
    expect(await db.importItemJob.findMany()).toMatchObject([
      { status: 'DEAD', activityId: null },
    ]);
    expect(await db.importBatchJob.findMany()).toMatchObject([
      { status: 'CANCELLED', failedCount: 1 },
    ]);
    await expect(completion().claimBatch(1)).resolves.toEqual([]);
    expect(
      await db.activityImportDraft.findUnique({
        where: { id: request.draftId },
      }),
    ).toMatchObject({ status: 'READY', committedActivityId: null });

    const committed = await service.commitDraft(request);
    expect(committed.preview).toMatchObject({ status: 'COMMITTED' });
    expect(
      await db.importItemJob.findUnique({
        where: { id: committed.importItemId },
      }),
    ).toMatchObject({ status: 'DONE', activityId: committed.activityId });
    expect(
      await db.importBatchJob.findUnique({ where: { id: committed.batchId } }),
    ).toMatchObject({ status: 'POST_PROCESSING', successCount: 1 });
    expect(await db.userPostProcessJob.findMany()).toMatchObject([
      { batchJobId: committed.batchId, status: 'PENDING' },
    ]);
  });

  it.each(['draft', 'item'])(
    'does not overwrite a reclaimed inline %s lease',
    async (reclaimed) => {
      const newClaimAt = at(new Date(), 1_000);
      const { service, request } = await draftWriter(
        async ({ draftId, itemJobId }) => {
          if (reclaimed === 'draft') {
            await db.activityImportDraft.update({
              where: { id: draftId },
              data: { updatedAt: newClaimAt },
            });
          } else {
            await db.importItemJob.update({
              where: { id: itemJobId },
              data: { status: 'NORMALIZING', lockToken: 'background-owner' },
            });
          }
        },
      );
      await expect(service.commitDraft(request)).rejects.toThrow(
        reclaimed === 'draft' ? 'already being committed' : 'lease lost',
      );
      expect(await db.userPostProcessJob.count()).toBe(0);
      if (reclaimed === 'draft') {
        expect(
          await db.activityImportDraft.findUnique({
            where: { id: request.draftId },
          }),
        ).toMatchObject({ status: 'COMMITTING', updatedAt: newClaimAt });
      } else {
        expect(await db.importItemJob.findMany()).toMatchObject([
          { status: 'NORMALIZING', lockToken: 'background-owner' },
        ]);
      }
    },
  );

  it('does not publish completion after the import item lease is replaced', async () => {
    const row = await seed({ createdAt: new Date(), pendingItem: true });
    const done = completion();
    done.activeLeaseTokens.set(row.item.id, 'old-owner');
    await expect(
      done.completeActivityItem(row.item.id, row.batch.id),
    ).rejects.toThrow('lease lost');
    expect(await db.userPostProcessJob.count()).toBe(0);
    expect(
      (await db.importItemJob.findUniqueOrThrow({ where: { id: row.item.id } }))
        .status,
    ).toBe('ANALYZING');
  });

  it('bounds short drift deferrals and retains checkpoint work before normal failure escalation', async () => {
    const now = new Date();
    const row = await seed({
      createdAt: at(now, -20_000),
      checkpoint: { pendingPmcRecomputeFrom: '2025-01-01T00:00:00.000Z' },
    });
    const replay = jest.fn(
      async (_request: Record<string, unknown>): Promise<never> => {
        throw new FitnessEvidenceRevisionDriftError();
      },
    );
    const { worker } = scheduler(replay);
    for (let turn = 0; turn < 4; turn += 1) {
      const [claimed] = await worker.claimBatch(1, at(now, (turn + 1) * 5_000));
      expect(claimed).toBeDefined();
      await worker.processJob(claimed);
      const stored = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: row.post!.id },
      });
      expect(stored.replayCheckpoint).toMatchObject({
        pendingPmcRecomputeFrom: '2025-01-01T00:00:00.000Z',
        evidenceDriftDeferrals: Math.min(turn + 1, 3),
      });
      expect(stored.status).toBe(turn < 3 ? 'PENDING' : 'FAILED');
      expect(stored.attempts).toBe(turn < 3 ? 0 : 1);
      expect(stored.lockToken).toBeNull();
    }
  });

  it.each(['UTC', 'Asia/Shanghai', 'America/Los_Angeles'])(
    'honors retry availability and round-trips lease instants in %s',
    async (timezone) => {
      await db.$executeRawUnsafe(`SET TIME ZONE '${timezone}'`);
      const now = new Date();
      const row = await seed({ createdAt: now });
      await db.userPostProcessJob.update({
        where: { id: row.post!.id },
        data: {
          status: 'FAILED',
          attempts: 1,
          availableAt: at(now, 60_000),
        },
      });
      const { worker } = scheduler();
      expect(await worker.claimBatch(1, at(now, 30_000))).toEqual([]);
      const claimedAt = at(now, 61_000);
      const [claimed] = await worker.claimBatch(1, claimedAt);
      const stored = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: claimed.id },
      });
      expect(stored.startedAt).toEqual(claimedAt);
      expect(stored.leaseExpiresAt).toEqual(at(claimedAt, 15 * 60_000));
    },
  );

  it('keeps completed checkpoint and notification deduplication after final publication fails', async () => {
    const now = new Date();
    const row = await seed({
      createdAt: at(now, -20_000),
      checkpoint: {
        completedAt: now.toISOString(),
        runId: 'completed-run',
      },
    });
    const { worker, service } = scheduler();
    const complete = jest
      .spyOn(
        service as unknown as {
          completeClaimedJob(...args: unknown[]): Promise<void>;
        },
        'completeClaimedJob',
      )
      .mockRejectedValueOnce(new Error('synthetic process interruption'));
    const [first] = await worker.claimBatch(1, now);
    await worker.processJob(first);
    expect(await db.notification.count()).toBe(0);
    const failed = await db.userPostProcessJob.findUniqueOrThrow({
      where: { id: row.post!.id },
    });
    expect(failed.status).toBe('FAILED');
    expect(failed.attempts).toBe(1);
    expect(failed.replayCheckpoint).toMatchObject({ runId: 'completed-run' });
    complete.mockRestore();
    const [retry] = await worker.claimBatch(1, at(now, 121_000));
    await worker.processJob(retry);
    expect(
      (
        await db.userPostProcessJob.findUniqueOrThrow({
          where: { id: row.post!.id },
        })
      ).status,
    ).toBe('COMPLETED');
    expect(await db.notification.count()).toBe(1);
  });

  it('commits a DEAD job, partial failure and one notification together after worker reclaim', async () => {
    const now = new Date();
    const row = await seed({ createdAt: at(now, -20_000) });
    const ready = await seed({
      createdAt: at(now, -19_000),
      pendingItem: true,
    });
    const legacyReady = await seed({
      createdAt: at(now, -18_000),
      pendingItem: true,
    });
    for (const [index, entry] of [ready, legacyReady].entries()) {
      await db.activity.update({
        where: { id: entry.activity.id },
        data: {
          processingStatus: index === 0 ? 'READY' : 'ANALYZING',
          readyAt: now,
        },
      });
      await db.importItemJob.update({
        where: { id: entry.item.id },
        data: {
          batchJobId: row.batch.id,
          position: index + 1,
          status: 'DONE',
          lockToken: null,
        },
      });
    }
    await db.importBatchJob.update({
      where: { id: row.batch.id },
      data: { totalCount: 3, successCount: 3 },
    });
    await db.userPostProcessJob.update({
      where: { id: row.post!.id },
      data: { attempts: 5 },
    });

    const failedReplay = jest.fn(
      async (_request: Record<string, unknown>): Promise<never> => {
        throw new Error('synthetic post-processing failure');
      },
    );
    const first = scheduler(failedReplay);
    const publish = first.notifications.ensureNotification.bind(
      first.notifications,
    );
    jest
      .spyOn(first.notifications, 'ensureNotification')
      .mockImplementationOnce(async (...args) => {
        await publish(...args);
        throw new Error('synthetic interruption after notification insertion');
      });
    const [original] = await first.worker.claimBatch(1, now);
    await expect(first.worker.processJob(original)).rejects.toThrow(
      'synthetic interruption',
    );
    expect(
      await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: original.id },
      }),
    ).toMatchObject({
      status: 'RUNNING',
      attempts: 5,
      lockToken: original.lockToken,
    });
    expect(
      await db.importBatchJob.findUniqueOrThrow({
        where: { id: row.batch.id },
      }),
    ).toMatchObject({ status: 'POST_PROCESSING', notificationSentAt: null });
    expect(
      await db.activity.findUniqueOrThrow({ where: { id: row.activity.id } }),
    ).toMatchObject({ processingStatus: 'ANALYZING' });
    expect(await db.notification.count()).toBe(0);

    const second = scheduler(failedReplay);
    // The expired final-attempt lease (attempts=5, maxAttempts=6) is reaped
    // atomically to DEAD and finalized without being re-claimed.
    expect(await second.worker.claimBatch(1, at(now, 16 * 60_000))).toEqual([]);
    await first.worker.processJob(original);
    await scheduler().worker.drain();
    await jobs.refreshBatchProgress(row.batch.id);

    expect(
      await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: original.id },
      }),
    ).toMatchObject({ status: 'DEAD', attempts: 6 });
    expect(
      await db.importBatchJob.findUniqueOrThrow({
        where: { id: row.batch.id },
      }),
    ).toMatchObject({
      status: 'PARTIAL_FAILED',
      successCount: 3,
      failedCount: 0,
      notificationSentAt: expect.any(Date),
    });
    expect(
      await db.activity.findUniqueOrThrow({ where: { id: row.activity.id } }),
    ).toMatchObject({ processingStatus: 'FAILED' });
    expect(
      await db.activity.findUniqueOrThrow({ where: { id: ready.activity.id } }),
    ).toMatchObject({ processingStatus: 'READY', readyAt: now });
    expect(
      await db.activity.findUniqueOrThrow({
        where: { id: legacyReady.activity.id },
      }),
    ).toMatchObject({ processingStatus: 'ANALYZING', readyAt: now });
    expect(
      await db.notification.findMany({ select: notificationSelect }),
    ).toEqual([
      expect.objectContaining({
        kind: 'IMPORT_BATCH_PARTIAL_FAILED',
        dedupeKey: `import-batch:${row.batch.id}`,
        bodyMarkdown: expect.stringContaining(
          'Activity analysis could not finish',
        ),
        data: expect.objectContaining({
          batchStatus: 'PARTIAL_FAILED',
          postProcessingFailed: true,
        }),
      }),
    ]);
  });

  concurrent(
    'waits on the fitness lock before locking a failed batch or its activities',
    async () => {
      const now = new Date();
      const row = await seed({ createdAt: at(now, -20_000) });
      await db.userPostProcessJob.update({
        where: { id: row.post!.id },
        data: { attempts: 5 },
      });
      const { worker } = scheduler(
        jest.fn(async (): Promise<never> => {
          throw new Error('synthetic post-processing failure');
        }),
      );
      const [job] = await worker.claimBatch(1, now);

      const locked = lockSignal();
      const release = lockSignal();
      const replay = db.$transaction(async (tx) => {
        await lockFitnessUser(tx, job.userId);
        locked.resolve();
        await release.promise;
        await tx.$queryRaw`SELECT id FROM t_import_batch_job WHERE id = ${row.batch.id} FOR UPDATE NOWAIT`;
        await tx.$queryRaw`SELECT id FROM t_activity WHERE id = ${row.activity.id} FOR UPDATE NOWAIT`;
      });
      await Promise.race([locked.promise, replay]);
      const failure = worker.processJob(job);
      try {
        let waitingForLock = false;
        for (let attempt = 0; attempt < 50 && !waitingForLock; attempt++) {
          const [lock] = await db.$queryRaw<Array<{ waiting: boolean }>>`
          SELECT EXISTS(SELECT 1 FROM pg_locks
            WHERE locktype = 'advisory' AND NOT granted) AS waiting
        `;
          waitingForLock = lock.waiting;
          if (!waitingForLock)
            await new Promise((done) => setTimeout(done, 10));
        }
        expect(waitingForLock).toBe(true);
      } finally {
        release.resolve();
        await Promise.all([replay, failure]);
      }
      expect(
        await db.activity.findUniqueOrThrow({ where: { id: row.activity.id } }),
      ).toMatchObject({ processingStatus: 'FAILED' });
    },
  );

  it('recovers old unpublished DEAD batches, retaining the maintenance silence policy', async () => {
    const now = new Date();
    const failed = await seed({ createdAt: at(now, -20_000) });
    const silent = await seed({ createdAt: at(now, -19_000) });
    await db.userPostProcessJob.updateMany({
      where: { id: { in: [failed.post!.id, silent.post!.id] } },
      data: { status: 'DEAD', completedAt: now },
    });
    await db.importBatchJob.update({
      where: { id: failed.batch.id },
      data: { successCount: 0, failedCount: 1 },
    });
    await db.importBatchJob.update({
      where: { id: silent.batch.id },
      data: { requestContext: { suppressCompletionNotification: true } },
    });

    await scheduler().worker.drain();
    await scheduler().worker.drain();
    expect(
      await db.importBatchJob.findUniqueOrThrow({
        where: { id: failed.batch.id },
      }),
    ).toMatchObject({
      status: 'FAILED',
      failedCount: 1,
      notificationSentAt: expect.any(Date),
    });
    expect(
      await db.importBatchJob.findUniqueOrThrow({
        where: { id: silent.batch.id },
      }),
    ).toMatchObject({
      status: 'PARTIAL_FAILED',
      notificationSentAt: expect.any(Date),
    });
    expect(
      await db.notification.findMany({ select: notificationSelect }),
    ).toEqual([
      expect.objectContaining({
        dedupeKey: `import-batch:${failed.batch.id}`,
        data: expect.objectContaining({ batchStatus: 'FAILED' }),
      }),
    ]);
  });

  it('does not fail an activity already queued for analysis in a newer batch', async () => {
    const now = new Date();
    const failed = await seed({ createdAt: at(now, -20_000) });
    await db.importBatchJob.update({
      where: { id: failed.batch.id },
      data: { createdAt: at(now, -86_400_000) },
    });
    await db.userPostProcessJob.update({
      where: { id: failed.post!.id },
      data: { status: 'DEAD', completedAt: now },
    });
    const newer = await seed({ createdAt: now, pendingItem: true });
    await db.importItemJob.update({
      where: { id: newer.item.id },
      data: { activityId: failed.activity.id },
    });
    await scheduler().worker.drain();
    expect(
      await db.activity.findUniqueOrThrow({
        where: { id: failed.activity.id },
      }),
    ).toMatchObject({ processingStatus: 'ANALYZING' });
    expect(
      await db.importBatchJob.findUniqueOrThrow({
        where: { id: failed.batch.id },
      }),
    ).toMatchObject({
      status: 'PARTIAL_FAILED',
      notificationSentAt: expect.any(Date),
    });
  });

  it.each([false, true])(
    'corrects a legacy success notice for a DEAD job (marker written: %s)',
    async (markerWritten) => {
      const now = new Date();
      const row = await seed({ createdAt: at(now, -20_000) });
      await db.userPostProcessJob.update({
        where: { id: row.post!.id },
        data: { status: 'DEAD', completedAt: now },
      });
      await db.importBatchJob.update({
        where: { id: row.batch.id },
        data: {
          status: 'PARTIAL_FAILED',
          notificationSentAt: markerWritten ? now : null,
        },
      });
      const previous = await db.notification.create({
        select: { id: true },
        data: {
          userId: row.batch.userId,
          kind: 'IMPORT_BATCH_COMPLETED',
          dedupeKey: `import-batch:${row.batch.id}`,
          title: 'Old success notice',
        },
      });
      await scheduler().worker.drain();
      await scheduler().worker.drain();
      expect(
        await db.notification.findMany({ select: notificationSelect }),
      ).toEqual([
        expect.objectContaining({
          id: previous.id,
          kind: 'IMPORT_BATCH_PARTIAL_FAILED',
          cancelledAt: null,
          data: expect.objectContaining({
            batchStatus: 'PARTIAL_FAILED',
            postProcessingFailed: true,
          }),
        }),
      ]);
    },
  );

  describe('source-specific authorization skip notifications', () => {
    function drain() {
      const { worker, service } = scheduler();
      Object.assign(service, {
        importCompletionPresenter: {
          silentAuthorizationSkipSources: ['FILE'],
          resolve: () => null,
        },
      });
      return worker.drain();
    }

    async function skippedBatch() {
      const row = await seed({ createdAt: at(new Date(), -20_000) });
      await db.importItemJob.update({
        where: { id: row.item.id },
        data: {
          activityId: null,
          status: 'SKIPPED',
          outcome: 'AUTHORIZATION_CHANGED',
        },
      });
      await db.importBatchJob.update({
        where: { id: row.batch.id },
        data: { successCount: 0, skippedCount: 1 },
      });
      return row;
    }

    it('finishes an entirely unauthorized batch silently only when the deployment opts in', async () => {
      const { batch, item } = await skippedBatch();
      await db.importItemJob.create({
        data: {
          batchJobId: batch.id,
          position: 1,
          userId: batch.userId,
          sourceObjectId: item.sourceObjectId,
          sourceKind: item.sourceKind,
          sourceUid: item.sourceUid,
          status: 'SKIPPED',
          outcome: 'AUTHORIZATION_CHANGED',
        },
      });
      await jobs.refreshBatchProgress(batch.id);
      await drain();
      expect(
        await db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } }),
      ).toMatchObject({
        status: 'COMPLETED',
        notificationSentAt: expect.any(Date),
      });
      expect(await db.notification.count()).toBe(0);

      const standard = await skippedBatch();
      await scheduler().worker.drain();
      expect(
        await db.notification.findMany({ select: notificationSelect }),
      ).toEqual([
        expect.objectContaining({
          dedupeKey: `import-batch:${standard.batch.id}`,
        }),
      ]);
    });

    it.each(['linked activity', 'another source'])(
      'keeps a summary for authorization skips with %s',
      async (reason) => {
        const { batch, item, activity } = await skippedBatch();
        await db.importItemJob.update({
          where: { id: item.id },
          data:
            reason === 'linked activity'
              ? { activityId: activity.id }
              : { sourceKind: 'INTERVALS_ICU' },
        });
        await drain();
        expect(
          await db.notification.findMany({ select: notificationSelect }),
        ).toEqual([
          expect.objectContaining({ dedupeKey: `import-batch:${batch.id}` }),
        ]);
      },
    );

    it.each([
      ['DONE', 'CREATED'],
      ['DEAD', null],
      ['SKIPPED', 'SUPERSEDED'],
      ['SKIPPED', null],
    ] as const)(
      'preserves the summary when a second item is %s (%s)',
      async (status, outcome) => {
        const { batch, item } = await skippedBatch();
        await db.importItemJob.create({
          data: {
            batchJobId: batch.id,
            position: 1,
            userId: batch.userId,
            sourceObjectId: item.sourceObjectId,
            sourceKind: item.sourceKind,
            sourceUid: item.sourceUid,
            status,
            outcome,
          },
        });
        await jobs.refreshBatchProgress(batch.id);
        await drain();
        expect(
          await db.notification.findMany({ select: notificationSelect }),
        ).toEqual([
          expect.objectContaining({
            dedupeKey: `import-batch:${batch.id}`,
            data: expect.objectContaining({
              totalCount: 2,
              skippedCount: status === 'SKIPPED' ? 2 : 1,
            }),
          }),
        ]);
      },
    );

    it('retires a DEAD recovery without modifying a legacy notification or hiding a later mixed outcome', async () => {
      const { batch, post, item } = await skippedBatch();
      await db.userPostProcessJob.update({
        where: { id: post!.id },
        data: { status: 'DEAD', completedAt: new Date() },
      });
      const previous = await db.notification.create({
        select: notificationSelect,
        data: {
          userId: batch.userId,
          kind: 'IMPORT_BATCH_COMPLETED',
          dedupeKey: `import-batch:${batch.id}`,
          title: 'Legacy notice',
        },
      });
      const read = () =>
        db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } });
      await drain();
      const handled = await read();
      expect(handled.requestContext).toMatchObject({
        authorizationSkipNoticeHandled: true,
        suppressAthleteStateReassessment: true,
      });
      await drain();
      expect(await read()).toEqual(handled);
      expect(
        await db.notification.findMany({ select: notificationSelect }),
      ).toEqual([previous]);

      await db.importItemJob.update({
        where: { id: item.id },
        data: { outcome: null },
      });
      await drain();
      expect(
        await db.notification.findMany({ select: notificationSelect }),
      ).toEqual([
        expect.objectContaining({ kind: 'IMPORT_BATCH_PARTIAL_FAILED' }),
      ]);
    });
  });

  concurrent('claims each user once across competing schedulers', async () => {
    const now = new Date();
    await seed({ createdAt: at(now, -20_000) });
    await seed({ createdAt: at(now, -19_000) });
    await seed({ createdAt: at(now, -18_000), user: 'athlete-b' });
    const [first, second] = await Promise.all([
      scheduler().worker.claimBatch(1, now),
      scheduler().worker.claimBatch(1, now),
    ]);
    const claimed = [...first, ...second];
    expect(claimed).toHaveLength(2);
    expect(new Set(claimed.map((job) => job.userId)).size).toBe(2);
    expect(
      await db.userPostProcessJob.count({
        where: { userId: 'athlete-a', status: 'RUNNING' },
      }),
    ).toBe(1);
  });

  concurrent(
    'serializes simultaneous item completions with batch counts and a single replay request',
    async () => {
      const row = await seed({ createdAt: new Date(), pendingItem: true });
      await db.importBatchJob.update({
        where: { id: row.batch.id },
        data: { totalCount: 2 },
      });
      const earlier = await db.activity.create({
        data: {
          userId: 'athlete-a',
          hashId: 'concurrent-earlier',
          sportType: 'RUN',
          startTime: trainingTime(10),
          processingStatus: 'ANALYZING',
        },
      });
      const second = await db.importItemJob.create({
        data: {
          batchJobId: row.batch.id,
          userId: 'athlete-a',
          sourceObjectId: row.item.sourceObjectId,
          sourceKind: 'FILE',
          sourceUid: 'concurrent-second',
          position: 1,
          activityId: earlier.id,
          status: 'ANALYZING',
          lockToken: 'second-owner',
        },
      });
      const firstWorker = completion();
      const secondWorker = completion();
      firstWorker.activeLeaseTokens.set(row.item.id, 'item-owner');
      secondWorker.activeLeaseTokens.set(second.id, 'second-owner');
      await Promise.all([
        firstWorker.completeActivityItem(row.item.id, row.batch.id),
        secondWorker.completeActivityItem(second.id, row.batch.id),
      ]);
      const batch = await db.importBatchJob.findUniqueOrThrow({
        where: { id: row.batch.id },
      });
      expect(batch).toMatchObject({
        status: 'POST_PROCESSING',
        totalCount: 2,
        successCount: 2,
      });
      expect(
        await db.userPostProcessJob.count({ where: { batchJobId: batch.id } }),
      ).toBe(1);
      expect(
        (
          await db.userPostProcessJob.findUniqueOrThrow({
            where: { batchJobId: batch.id },
          })
        ).recomputeFrom,
      ).toEqual(trainingTime(10));
    },
  );

  it('enforces strict per-user serialization across claimBatch slots, active leases, and expiry', async () => {
    const batchA = await db.importBatchJob.create({
      data: {
        userId: 'athlete-a',
        sourceKind: 'FILE',
        status: 'QUEUED',
        totalCount: 3,
      },
    });
    const batchB = await db.importBatchJob.create({
      data: {
        userId: 'athlete-b',
        sourceKind: 'FILE',
        status: 'QUEUED',
        totalCount: 1,
      },
    });
    const sourceA = await db.importSourceObject.create({
      data: { userId: 'athlete-a', sourceKind: 'FILE', sourceUid: 'serial-a' },
    });
    const sourceB = await db.importSourceObject.create({
      data: { userId: 'athlete-b', sourceKind: 'FILE', sourceUid: 'serial-b' },
    });
    const itemsA = await Promise.all(
      [0, 1, 2].map((position) =>
        db.importItemJob.create({
          data: {
            batchJobId: batchA.id,
            userId: 'athlete-a',
            sourceObjectId: sourceA.id,
            sourceKind: 'FILE',
            sourceUid: `serial-a-${position}`,
            position,
            status: 'QUEUED',
          },
        }),
      ),
    );
    const itemB = await db.importItemJob.create({
      data: {
        batchJobId: batchB.id,
        userId: 'athlete-b',
        sourceObjectId: sourceB.id,
        sourceKind: 'FILE',
        sourceUid: 'serial-b-0',
        position: 0,
        status: 'QUEUED',
      },
    });

    // Claiming 3 slots concurrently across two workers returns at most 1 item for athlete-a + 1 item for athlete-b.
    const [batchOne, batchTwo] = await Promise.all([
      completion().claimBatch(3),
      completion().claimBatch(3),
    ]);
    const firstBatch = [...batchOne, ...batchTwo];
    expect(firstBatch).toHaveLength(2);
    expect(firstBatch.map((row) => row.id).sort()).toEqual(
      [itemsA[0]!.id, itemB.id].sort(),
    );

    // While athlete-a's first item holds an active lease, another claimBatch must NOT claim item 2.
    expect(await completion().claimBatch(3)).toEqual([]);

    // Completing item 1 allows item 2 to be claimed (still at most 1 for athlete-a).
    await db.importItemJob.update({
      where: { id: itemsA[0]!.id },
      data: { status: 'DONE', completedAt: new Date(), lockToken: null },
    });
    const secondBatch = await completion().claimBatch(3);
    expect(secondBatch.map((row) => row.id)).toEqual([itemsA[1]!.id]);

    // Expiring item 2's lease allows reclaiming item 2, without claiming item 3 concurrently.
    await db.importItemJob.update({
      where: { id: itemsA[1]!.id },
      data: { leaseExpiresAt: new Date(Date.now() - 60_000) },
    });
    const reclaimed = await completion().claimBatch(3);
    expect(reclaimed.map((row) => row.id)).toEqual([itemsA[1]!.id]);
    await db.importItemJob.update({
      where: { id: itemsA[1]!.id },
      data: { status: 'DONE', completedAt: new Date(), lockToken: null },
    });
    const thirdBatch = await completion().claimBatch(3);
    expect(thirdBatch.map((row) => row.id)).toEqual([itemsA[2]!.id]);
  });

  it('prioritizes realtime uploads and webhooks ahead of earlier historical archive batches', async () => {
    const earlier = new Date('2026-06-01T00:00:00.000Z');
    const later = new Date('2026-06-01T01:00:00.000Z');
    const archiveBatch = await db.importBatchJob.create({
      data: {
        userId: 'athlete-a',
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 2,
        requestContext: {
          source: 'garmin_history',
          archive: { fileKey: 'history.zip' },
        },
        summary: { archiveScanInProgress: false },
        createdAt: earlier,
      },
    });
    const realtimeUploadBatch = await db.importBatchJob.create({
      data: {
        userId: 'athlete-b',
        sourceKind: 'FILE',
        status: 'QUEUED',
        totalCount: 1,
        requestContext: { source: 'upload', fileCount: 1 },
        createdAt: later,
      },
    });
    const realtimeWebhookBatch = await db.importBatchJob.create({
      data: {
        userId: 'athlete-a',
        sourceKind: 'INTERVALS_ICU',
        status: 'QUEUED',
        totalCount: 1,
        requestContext: { source: 'webhook' },
        createdAt: later,
      },
    });
    const archiveSource = await db.importSourceObject.create({
      data: { userId: 'athlete-a', sourceKind: 'FILE', sourceUid: 'hist-1' },
    });
    const uploadSource = await db.importSourceObject.create({
      data: { userId: 'athlete-b', sourceKind: 'FILE', sourceUid: 'upload-1' },
    });
    const webhookSource = await db.importSourceObject.create({
      data: {
        userId: 'athlete-a',
        sourceKind: 'INTERVALS_ICU',
        sourceUid: 'webhook-1',
      },
    });
    const archiveItem = await db.importItemJob.create({
      data: {
        batchJobId: archiveBatch.id,
        userId: 'athlete-a',
        sourceObjectId: archiveSource.id,
        sourceKind: 'FILE',
        sourceUid: 'hist-1',
        position: 0,
        status: 'QUEUED',
        createdAt: earlier,
      },
    });
    const uploadItem = await db.importItemJob.create({
      data: {
        batchJobId: realtimeUploadBatch.id,
        userId: 'athlete-b',
        sourceObjectId: uploadSource.id,
        sourceKind: 'FILE',
        sourceUid: 'upload-1',
        position: 5,
        status: 'QUEUED',
        createdAt: later,
      },
    });
    const webhookItem = await db.importItemJob.create({
      data: {
        batchJobId: realtimeWebhookBatch.id,
        userId: 'athlete-a',
        sourceObjectId: webhookSource.id,
        sourceKind: 'INTERVALS_ICU',
        sourceUid: 'webhook-1',
        position: 10,
        status: 'QUEUED',
        createdAt: later,
      },
    });

    // Even with a single worker slot (limit=1), realtime items jump ahead of the earlier archive item.
    const first = await completion().claimBatch(1);
    expect(first.map((row) => row.id)).toEqual([uploadItem.id]);

    // For athlete-a, the later realtime webhook jumps ahead of athlete-a's own earlier historical archive item.
    const second = await completion().claimBatch(1);
    expect(second.map((row) => row.id)).toEqual([webhookItem.id]);

    // Complete athlete-a's realtime webhook -> now athlete-a's historical archive item is claimed.
    await db.importItemJob.update({
      where: { id: webhookItem.id },
      data: { status: 'DONE', completedAt: new Date(), lockToken: null },
    });
    const third = await completion().claimBatch(1);
    expect(third.map((row) => row.id)).toEqual([archiveItem.id]);
  });

  it('materializes ordered_users in Statement 1 without an outer join so EXPLAIN enforces Limit -> CTE Scan -> pg_try_advisory_xact_lock', async () => {
    const now = new Date();
    const planRows = await db.$queryRawUnsafe<
      Array<{ 'QUERY PLAN': Array<{ Plan: Record<string, unknown> }> }>
    >(`EXPLAIN (FORMAT JSON) ${CLAIM_LOCK_USERS_SQL}`, now, 1);

    const rootPlan = planRows[0]?.['QUERY PLAN']?.[0]?.Plan as {
      'Node Type'?: string;
      Plans?: Array<Record<string, unknown>>;
    };
    expect(rootPlan?.['Node Type']).toBe('Limit');
    const children = rootPlan?.Plans ?? [];
    const outerScan = children.find(
      (node) => node['Parent Relationship'] === 'Outer',
    );
    expect(outerScan?.['Node Type']).toBe('CTE Scan');
    expect(outerScan?.['CTE Name']).toBe('ordered_users');
    expect(String(outerScan?.Filter ?? '')).toContain(
      'pg_try_advisory_xact_lock',
    );
    // Verify ordered_users itself is materialized with its Sort subplan intact.
    const serializedPlan = JSON.stringify(rootPlan);
    expect(serializedPlan).toContain('"Subplan Name":"CTE ordered_users"');
    expect(serializedPlan).toContain('"Node Type":"Sort"');
  });

  concurrent(
    'prevents cross-row READ COMMITTED TOCTOU and concurrent multi-worker double claims for the same user on PostgreSQL',
    async () => {
      const earlier = new Date('2026-01-01T00:00:00.000Z');
      const later = new Date('2026-01-02T00:00:00.000Z');
      const archiveBatch = await db.importBatchJob.create({
        data: {
          userId: 'athlete-a',
          sourceKind: 'FILE',
          status: 'RUNNING',
          totalCount: 6,
          requestContext: {
            source: 'garmin_history',
            archive: { fileKey: 'history.zip' },
          },
          summary: { archiveScanInProgress: false },
          createdAt: earlier,
        },
      });
      const realtimeBatch = await db.importBatchJob.create({
        data: {
          userId: 'athlete-a',
          sourceKind: 'FILE',
          status: 'QUEUED',
          totalCount: 1,
          requestContext: { source: 'upload', fileCount: 1 },
          createdAt: later,
        },
      });
      const archiveSource = await db.importSourceObject.create({
        data: {
          userId: 'athlete-a',
          sourceKind: 'FILE',
          sourceUid: 'toctou-hist-a',
        },
      });
      const realtimeSource = await db.importSourceObject.create({
        data: {
          userId: 'athlete-a',
          sourceKind: 'FILE',
          sourceUid: 'toctou-rt-b',
        },
      });
      const itemA = await db.importItemJob.create({
        data: {
          batchJobId: archiveBatch.id,
          userId: 'athlete-a',
          sourceObjectId: archiveSource.id,
          sourceKind: 'FILE',
          sourceUid: 'toctou-hist-a',
          position: 0,
          status: 'QUEUED',
          createdAt: earlier,
        },
      });
      const itemB = await db.importItemJob.create({
        data: {
          batchJobId: realtimeBatch.id,
          userId: 'athlete-a',
          sourceObjectId: realtimeSource.id,
          sourceKind: 'FILE',
          sourceUid: 'toctou-rt-b',
          position: 0,
          status: 'QUEUED',
          createdAt: later,
        },
      });

      // Part 1: Deterministic cross-row TOCTOU interleaving.
      // Session 2 executes Statement 1 before Session 1 commits sibling row B
      // into NORMALIZING with a live lease. Because Statement 2 acquires a
      // fresh READ COMMITTED snapshot after the advisory lock is held, it sees
      // committed row B and refuses to claim row A.
      const now = new Date();
      const liveLease = new Date(now.getTime() + 5 * 60_000);
      const session2Claimed = await db.$transaction(
        async (tx2) => {
          const lockedUsers = await tx2.$queryRawUnsafe<
            Array<{ user_id: string }>
          >(CLAIM_LOCK_USERS_SQL, now, 4);
          expect(lockedUsers.map((row) => row.user_id)).toEqual(['athlete-a']);

          // Session 1 commits sibling row B as NORMALIZING on a separate connection.
          await db.importItemJob.update({
            where: { id: itemB.id },
            data: {
              status: 'NORMALIZING',
              lockToken: 'session-1-token',
              leaseExpiresAt: liveLease,
              startedAt: now,
            },
          });

          // Session 2 runs Statement 2 in the same transaction: fresh snapshot sees B!
          return tx2.$queryRawUnsafe<Array<{ id: string }>>(
            CLAIM_LOCKED_USERS_ITEMS_SQL,
            now,
            lockedUsers.map((row) => row.user_id),
            'session-2-token',
            liveLease,
          );
        },
        { timeout: 15_000 },
      );

      expect(session2Claimed).toEqual([]);
      expect(
        (await db.importItemJob.findUniqueOrThrow({ where: { id: itemA.id } }))
          .status,
      ).toBe('QUEUED');
      expect(
        await db.importItemJob.count({
          where: {
            userId: 'athlete-a',
            status: {
              in: [
                'NORMALIZING',
                'DEDUPING',
                'MATERIALIZING',
                'PARQUET_BUILDING',
                'ANALYZING',
              ],
            },
          },
        }),
      ).toBe(1);

      // Part 2: Reset both rows plus extra archive siblings to QUEUED and hammer
      // claimBatch with 8 concurrent workers simultaneously.
      await db.importItemJob.update({
        where: { id: itemB.id },
        data: {
          status: 'QUEUED',
          lockToken: null,
          leaseExpiresAt: null,
          startedAt: null,
        },
      });
      for (let i = 1; i <= 5; i += 1) {
        const extraSource = await db.importSourceObject.create({
          data: {
            userId: 'athlete-a',
            sourceKind: 'FILE',
            sourceUid: `toctou-hist-extra-${i}`,
          },
        });
        await db.importItemJob.create({
          data: {
            batchJobId: archiveBatch.id,
            userId: 'athlete-a',
            sourceObjectId: extraSource.id,
            sourceKind: 'FILE',
            sourceUid: `toctou-hist-extra-${i}`,
            position: i,
            status: 'QUEUED',
            createdAt: earlier,
          },
        });
      }

      const concurrentResults = await Promise.all(
        Array.from({ length: 8 }, () => completion().claimBatch(4)),
      );
      const allClaimed = concurrentResults.flat();
      expect(allClaimed).toHaveLength(1);
      expect(allClaimed[0]?.id).toBe(itemB.id);
      expect(
        await db.importItemJob.count({
          where: {
            userId: 'athlete-a',
            status: {
              in: [
                'NORMALIZING',
                'DEDUPING',
                'MATERIALIZING',
                'PARQUET_BUILDING',
                'ANALYZING',
              ],
            },
          },
        }),
      ).toBe(1);
    },
  );
});
