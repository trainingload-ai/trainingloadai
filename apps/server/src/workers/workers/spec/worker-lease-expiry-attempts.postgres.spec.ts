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
import { PrismaClient } from '@prisma/client';
import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { ImportingJobService } from '@/importing/importing-job.service';
import { UserPostProcessWorkerService } from '@/importing/user-post-process.worker';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { NotificationRepository } from '@/notification/persistence/notification.repository';
import { ActivityRecomputeWorkerService } from '../activity-recompute.worker';

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class {},
  ActivityAnalyzeMode: { LIGHT: 'LIGHT' },
}));

const postgres = process.env.CORE_MIGRATION_TEST_POSTGRES_URL
  ? describe
  : describe.skip;

const at = (base: Date, deltaMs: number) => new Date(base.getTime() + deltaMs);

type PostProcessClaim = {
  id: string;
  userId: string;
  batchJobId: string;
  lockToken: string;
};

type RecomputeClaim = {
  id: string;
  userId: string;
  lockToken: string;
};

postgres(
  'worker expired RUNNING lease attempts and DEAD reaping / real PostgreSQL',
  () => {
    let database: ChildProcess;
    let db: PrismaClient;
    let importingJobs: ImportingJobService;
    let sequence = 0;

    beforeAll(async () => {
      database = fork(
        resolve(
          __dirname,
          '../../../analyze/spec/activity-recompute-postgres.mjs',
        ),
        [],
        {
          execArgv: [],
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        },
      );
      const url = await new Promise<string>((done, fail) => {
        database.once('message', (value: { databaseUrl: string }) =>
          done(value.databaseUrl),
        );
        database.once('error', fail);
        database.once('exit', (code) =>
          fail(new Error(`Test PostgreSQL exited: ${code}`)),
        );
      });
      const target = new URL(url);
      target.searchParams.set('connection_limit', '8');
      db = new PrismaClient({ datasourceUrl: target.href });
      await db.$connect();
      await db.$executeRawUnsafe(
        'DROP INDEX IF EXISTS t_user_single_owner_key',
      );
      importingJobs = new ImportingJobService(
        importingJobRepository(db as never),
      );
    }, 30_000);

    beforeEach(async () => {
      await db.$executeRaw`DELETE FROM t_user`;
      const now = new Date();
      await db.t_user.create({
        data: {
          id: 'poison-owner',
          name: 'Poison Pill Owner',
          email: 'poison-owner@example.invalid',
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
      });
    });

    afterAll(async () => {
      await db?.$disconnect();
      if (database && database.exitCode === null) {
        await new Promise<void>((done) => {
          database.once('exit', () => done());
          database.send('close');
        });
      }
    }, 30_000);

    function createPostProcessWorker(maxAttempts = 3) {
      const notifications = new NotificationDomainService(
        new NotificationRepository(db as never),
      );
      const service = new UserPostProcessWorkerService(
        db as never,
        {
          get: (key: string) =>
            key === 'userPostProcessWorker.maxAttempts'
              ? maxAttempts
              : undefined,
        } as never,
        {} as never,
        { emitAsync: jest.fn(async () => []), emit: jest.fn() } as never,
        notifications,
        {} as never,
        { t: (key: string) => key } as never,
        {
          getPreferredLocale: async () => 'en',
          getPreferredTimezone: async () => 'UTC',
        } as never,
        importingJobs,
        {} as never,
      );
      Object.assign(service, {
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      });
      return service as unknown as {
        claimBatch(limit: number, now?: Date): Promise<PostProcessClaim[]>;
      };
    }

    function createRecomputeWorker(defaultMaxAttempts = 3) {
      const service = new ActivityRecomputeWorkerService(
        db as never,
        {
          get: (key: string) =>
            key === 'activityRecomputeWorker.maxAttempts'
              ? defaultMaxAttempts
              : undefined,
        } as never,
        {} as never,
      );
      Object.assign(service, {
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      });
      return service as unknown as {
        claimBatch(limit: number, now?: Date): Promise<RecomputeClaim[]>;
      };
    }

    async function seedPostProcessJob(args: {
      status: 'PENDING' | 'FAILED' | 'RUNNING';
      attempts?: number;
      leaseExpiresAt?: Date | null;
      successCount?: number;
      now: Date;
    }) {
      const suffix = ++sequence;
      const batch = await db.importBatchJob.create({
        data: {
          userId: 'poison-owner',
          sourceKind: 'FILE',
          totalCount: 1,
          successCount: args.successCount ?? 0,
          status: 'POST_PROCESSING',
          requestContext: { suppressAthleteStateReassessment: true },
        },
      });
      const activity = await db.activity.create({
        data: {
          userId: 'poison-owner',
          hashId: `lease-expiry-activity-${suffix}`,
          sportType: 'CYCLING',
          startTime: new Date('2026-06-01T10:00:00.000Z'),
          processingStatus: 'ANALYZING',
          readyAt: null,
          createdByBatchJobId: batch.id,
        },
      });
      const source = await db.importSourceObject.create({
        data: {
          userId: 'poison-owner',
          sourceKind: 'FILE',
          sourceUid: `lease-expiry-source-${suffix}`,
        },
      });
      await db.importItemJob.create({
        data: {
          batchJobId: batch.id,
          userId: 'poison-owner',
          sourceObjectId: source.id,
          activityId: activity.id,
          sourceKind: 'FILE',
          sourceUid: source.sourceUid,
          status: 'DONE',
          analysisRequired: true,
        },
      });
      const postJob = await db.userPostProcessJob.create({
        data: {
          userId: 'poison-owner',
          batchJobId: batch.id,
          status: args.status,
          attempts: args.attempts ?? 0,
          availableAt: at(args.now, -60_000),
          createdAt: at(args.now, -60_000),
          lockToken: args.status === 'RUNNING' ? 'crashed-worker-token' : null,
          leaseExpiresAt: args.leaseExpiresAt ?? null,
          recomputeFrom: activity.startTime,
          recomputeTo: activity.startTime,
        },
      });
      return { batch, activity, postJob };
    }

    it('UserPostProcessWorkerService increments attempts 0 -> 1 -> 2 on expired RUNNING lease takeovers and transitions to DEAD at maxAttempts=3 with FAILED batch/activity', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      const { batch, activity, postJob } = await seedPostProcessJob({
        status: 'RUNNING',
        attempts: 0,
        leaseExpiresAt: at(now, -1_000),
        successCount: 0,
        now,
      });
      const worker = createPostProcessWorker(3);

      // Takeover #1: expired RUNNING (attempts=0) -> claimed with attempts=1
      const first = await worker.claimBatch(5, now);
      expect(first).toHaveLength(1);
      expect(first[0].id).toBe(postJob.id);
      const afterFirst = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: postJob.id },
      });
      expect(afterFirst.status).toBe('RUNNING');
      expect(afterFirst.attempts).toBe(1);
      expect(afterFirst.lockToken).toBe(first[0].lockToken);

      // Simulate worker OOM crash: expire the lease again
      const t2 = at(now, 20 * 60_000);
      // Takeover #2: expired RUNNING (attempts=1) -> claimed with attempts=2
      const second = await worker.claimBatch(5, t2);
      expect(second).toHaveLength(1);
      expect(second[0].id).toBe(postJob.id);
      expect(second[0].lockToken).not.toBe(first[0].lockToken);
      const afterSecond = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: postJob.id },
      });
      expect(afterSecond.status).toBe('RUNNING');
      expect(afterSecond.attempts).toBe(2);

      // Simulate worker OOM crash #3: lease expires at attempts=2 (attempts+1 === maxAttempts=3)
      const t3 = at(t2, 20 * 60_000);
      const third = await worker.claimBatch(5, t3);
      expect(third).toEqual([]);

      const finalJob = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: postJob.id },
      });
      expect(finalJob.status).toBe('DEAD');
      expect(finalJob.attempts).toBe(3);
      expect(finalJob.lockToken).toBeNull();
      expect(finalJob.leaseExpiresAt).toBeNull();
      expect(finalJob.completedAt).not.toBeNull();
      expect(finalJob.lastError).toContain('lease expired');

      const finalBatch = await db.importBatchJob.findUniqueOrThrow({
        where: { id: batch.id },
      });
      expect(finalBatch.status).toBe('FAILED');
      expect(finalBatch.completedAt).not.toBeNull();

      const finalActivity = await db.activity.findUniqueOrThrow({
        where: { id: activity.id },
      });
      expect(finalActivity.processingStatus).toBe('FAILED');
      expect(finalActivity.readyAt).toBeNull();

      // Subsequent polls must never reclaim the DEAD job.
      expect(await worker.claimBatch(5, at(t3, 60_000))).toEqual([]);
    });

    it('UserPostProcessWorkerService does not increment attempts when claiming normal PENDING or FAILED jobs', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      const pending = await seedPostProcessJob({
        status: 'PENDING',
        attempts: 0,
        now,
      });
      const worker = createPostProcessWorker(3);

      const [claimedPending] = await worker.claimBatch(5, now);
      expect(claimedPending.id).toBe(pending.postJob.id);
      const rowPending = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: pending.postJob.id },
      });
      expect(rowPending.status).toBe('RUNNING');
      expect(rowPending.attempts).toBe(0);

      // Mark as FAILED with attempts=1 and available now -> claiming must keep attempts=1.
      await db.userPostProcessJob.update({
        where: { id: pending.postJob.id },
        data: {
          status: 'FAILED',
          attempts: 1,
          availableAt: at(now, -1_000),
          lockToken: null,
          leaseExpiresAt: null,
        },
      });
      const [claimedRetry] = await worker.claimBatch(5, now);
      expect(claimedRetry.id).toBe(pending.postJob.id);
      const rowRetry = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: pending.postJob.id },
      });
      expect(rowRetry.status).toBe('RUNNING');
      expect(rowRetry.attempts).toBe(1);
    });

    it('ActivityRecomputeWorkerService increments attempts 0 -> 1 -> 2 on expired RUNNING lease takeovers and transitions to DEAD at max_attempts=3', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      const created = await db.activityRecomputeJob.create({
        data: {
          userId: 'poison-owner',
          dedupeKey: 'poison-recompute-lease-expiry',
          metricType: 'FTP',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-12-27T00:00:00.000Z'),
          lookbackDays: 60,
          status: 'RUNNING',
          availableAt: at(now, -60_000),
          attempts: 0,
          maxAttempts: 3,
          lockToken: 'crashed-recompute-worker',
          leaseExpiresAt: at(now, -1_000),
        },
      });
      const worker = createRecomputeWorker(3);

      // Takeover #1: attempts 0 -> 1
      const first = await worker.claimBatch(5, now);
      expect(first).toHaveLength(1);
      expect(first[0].id).toBe(created.id);
      expect(
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: created.id },
        }),
      ).toMatchObject({ status: 'RUNNING', attempts: 1 });

      // Takeover #2 after lease expires: attempts 1 -> 2
      const t2 = at(now, 10 * 60_000);
      const second = await worker.claimBatch(5, t2);
      expect(second).toHaveLength(1);
      expect(second[0].id).toBe(created.id);
      expect(
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: created.id },
        }),
      ).toMatchObject({ status: 'RUNNING', attempts: 2 });

      // Takeover #3 after lease expires: attempts+1 === max_attempts (3) -> atomic DEAD, not claimed
      const t3 = at(t2, 10 * 60_000);
      const third = await worker.claimBatch(5, t3);
      expect(third).toEqual([]);

      const finalRow = await db.activityRecomputeJob.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(finalRow.status).toBe('DEAD');
      expect(finalRow.attempts).toBe(3);
      expect(finalRow.lockToken).toBeNull();
      expect(finalRow.leaseExpiresAt).toBeNull();
      expect(finalRow.completedAt).not.toBeNull();
      expect(finalRow.lastErrorCode).toBe('ACTIVITY_RECOMPUTE_LEASE_EXPIRED');
      expect(finalRow.lastError).toContain('lease expired');

      // Subsequent polls must never reclaim the DEAD job.
      expect(await worker.claimBatch(5, at(t3, 60_000))).toEqual([]);
    });

    it('ActivityRecomputeWorkerService does not increment attempts when claiming normal SCHEDULED or FAILED jobs', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      const job = await db.activityRecomputeJob.create({
        data: {
          userId: 'poison-owner',
          dedupeKey: 'normal-recompute-claim',
          metricType: 'MHR',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-12-27T00:00:00.000Z'),
          lookbackDays: 60,
          status: 'SCHEDULED',
          availableAt: at(now, -60_000),
          attempts: 0,
          maxAttempts: 3,
        },
      });
      const worker = createRecomputeWorker(3);

      const [claimedScheduled] = await worker.claimBatch(5, now);
      expect(claimedScheduled.id).toBe(job.id);
      expect(
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: job.id },
        }),
      ).toMatchObject({ status: 'RUNNING', attempts: 0 });

      await db.activityRecomputeJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          attempts: 1,
          availableAt: at(now, -1_000),
          lockToken: null,
          leaseExpiresAt: null,
        },
      });
      const [claimedRetry] = await worker.claimBatch(5, now);
      expect(claimedRetry.id).toBe(job.id);
      expect(
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: job.id },
        }),
      ).toMatchObject({ status: 'RUNNING', attempts: 1 });
    });

    it('UserPostProcessWorkerService protects RUNNING jobs with an active t_activity_analysis_lease from reaping and stealing', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      const { postJob } = await seedPostProcessJob({
        status: 'RUNNING',
        attempts: 2, // attempts + 1 === maxAttempts (3)
        leaseExpiresAt: at(now, -5_000),
        successCount: 0,
        now,
      });
      await db.activityAnalysisLease.create({
        data: {
          userId: 'poison-owner',
          ownerToken: 'active-analysis-owner',
          sourceJobType: 'USER_POST_PROCESS',
          sourceJobId: postJob.id,
          leaseExpiresAt: at(now, 5 * 60_000),
        },
      });

      const worker = createPostProcessWorker(3);
      expect(await worker.claimBatch(5, now)).toEqual([]);

      // Active analysis lease prevented both DEAD reaping and premature takeover.
      const intact = await db.userPostProcessJob.findUniqueOrThrow({
        where: { id: postJob.id },
      });
      expect(intact.status).toBe('RUNNING');
      expect(intact.attempts).toBe(2);
      expect(intact.lockToken).toBe('crashed-worker-token');
      expect(
        await db.activityAnalysisLease.count({
          where: { sourceJobId: postJob.id },
        }),
      ).toBe(1);

      // Also verify non-exhausted (attempts=0) RUNNING job with active lease is not stolen.
      await db.userPostProcessJob.update({
        where: { id: postJob.id },
        data: { attempts: 0 },
      });
      expect(await worker.claimBatch(5, now)).toEqual([]);
      expect(
        await db.userPostProcessJob.findUniqueOrThrow({
          where: { id: postJob.id },
        }),
      ).toMatchObject({ status: 'RUNNING', attempts: 0 });
    });

    it('both workers atomically delete expired t_activity_analysis_lease rows on DEAD reaping without touching other active leases', async () => {
      const now = new Date('2026-12-27T12:00:00.000Z');
      await db.t_user.createMany({
        data: [
          {
            id: 'recompute-owner',
            name: 'Recompute Owner',
            email: 'recompute-owner@example.invalid',
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'healthy-owner',
            name: 'Healthy Owner',
            email: 'healthy-owner@example.invalid',
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
          },
        ],
      });

      // 1. Exhausted expired UserPostProcessJob + its expired analysis lease.
      const { postJob } = await seedPostProcessJob({
        status: 'RUNNING',
        attempts: 2,
        leaseExpiresAt: at(now, -10_000),
        successCount: 0,
        now,
      });
      await db.activityAnalysisLease.create({
        data: {
          userId: 'poison-owner',
          ownerToken: 'expired-post-lease',
          sourceJobType: 'USER_POST_PROCESS',
          sourceJobId: postJob.id,
          leaseExpiresAt: at(now, -5_000),
        },
      });

      // 2. Exhausted expired ActivityRecomputeJob + its expired analysis lease.
      const recomputeJob = await db.activityRecomputeJob.create({
        data: {
          userId: 'recompute-owner',
          dedupeKey: 'dead-reap-lease-cleanup',
          metricType: 'FTP',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-12-27T00:00:00.000Z'),
          lookbackDays: 60,
          status: 'RUNNING',
          availableAt: at(now, -60_000),
          attempts: 2,
          maxAttempts: 3,
          lockToken: 'crashed-recompute',
          leaseExpiresAt: at(now, -10_000),
        },
      });
      await db.activityAnalysisLease.create({
        data: {
          userId: 'recompute-owner',
          ownerToken: 'expired-recompute-lease',
          sourceJobType: 'ACTIVITY_RECOMPUTE',
          sourceJobId: recomputeJob.id,
          leaseExpiresAt: at(now, -5_000),
        },
      });

      // 3. Unrelated user's active lease that must remain untouched.
      await db.activityAnalysisLease.create({
        data: {
          userId: 'healthy-owner',
          ownerToken: 'healthy-active-lease',
          sourceJobType: 'USER_POST_PROCESS',
          sourceJobId: 'healthy-job-id',
          leaseExpiresAt: at(now, 10 * 60_000),
        },
      });

      expect(await createPostProcessWorker(3).claimBatch(5, now)).toEqual([]);
      expect(await createRecomputeWorker(3).claimBatch(5, now)).toEqual([]);

      expect(
        await db.userPostProcessJob.findUniqueOrThrow({
          where: { id: postJob.id },
        }),
      ).toMatchObject({ status: 'DEAD', attempts: 3 });
      expect(
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: recomputeJob.id },
        }),
      ).toMatchObject({ status: 'DEAD', attempts: 3 });

      expect(
        await db.activityAnalysisLease.count({
          where: { sourceJobId: postJob.id },
        }),
      ).toBe(0);
      expect(
        await db.activityAnalysisLease.count({
          where: { sourceJobId: recomputeJob.id },
        }),
      ).toBe(0);
      expect(
        await db.activityAnalysisLease.count({
          where: {
            userId: 'healthy-owner',
            ownerToken: 'healthy-active-lease',
          },
        }),
      ).toBe(1);
    });
  },
);
