import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { type Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  ExternalArchiveRegistrationError,
  ImportBatchService,
} from '../import-batch.service';
import { ImportingJobService } from '../importing-job.service';
import { UserPostProcessWorkerService } from '../user-post-process.worker';
import { ImportItemWorkerService } from '../import-item.worker';
import { ExternalActivitySourceRouter } from '../external-activity-source-router.service';

const url = process.env.COACH_FACT_TEST_DATABASE_URL;
const databaseTests = url ? describe : describe.skip;

databaseTests('External archive registration on PostgreSQL', () => {
  const db = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  const userId = `archive-pg-test-${randomUUID()}`;
  const jobs = new ImportingJobService(importingJobRepository(db as never));
  const second = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  function services(db: PrismaClient) {
    const jobs = new ImportingJobService(importingJobRepository(db as never));
    return new ImportBatchService(
      db as never,
      {} as never,
      { t: (key: string) => key } as never,
      jobs,
      { users: () => db.t_user } as never,
      new ExternalActivitySourceRouter(db as never, jobs),
    );
  }
  const batches = services(db);
  const secondBatches = services(second);
  function archiveFiles(prefix: string, count: number) {
    return Array.from({ length: count }, (_, index) => ({
      sourceUid: `archive:${userId}:${prefix}-${index}`,
      fileName: `${prefix}-${index}.fit`,
      fileKey: `2026/12/21/${randomUUID()}.fit`,
      checksum: `checksum-${prefix}-${index}`,
      size: 1024,
      archivePath: `DI_CONNECT/${prefix}-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));
  }
  function registration(
    batchJobId: string,
    files: ReturnType<typeof archiveFiles>,
  ) {
    return {
      batchJobId,
      userId,
      sourceKind: 'FILE' as const,
      provider: 'intervals_icu' as const,
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    };
  }
  async function materialize(sourceObjectId: string, sourceUid: string) {
    const activity = await db.activity.create({
      data: {
        hashId: randomUUID(),
        userId,
        sportType: 'RUN',
        activityName: 'Fanout',
        startTime: new Date('2026-12-20T06:00:00Z'),
        endTime: new Date('2026-12-20T06:30:00Z'),
        elapsedTime: 1800,
        distance: 5000,
        state: 1,
      },
    });
    await db.activitySource.create({
      data: {
        userId,
        sourceKind: 'FILE',
        sourceObjectId,
        sourceUid,
        activityId: activity.id,
        isActive: true,
      },
    });
  }

  async function finish(batchJobId: string) {
    await db.importItemJob.updateMany({
      where: { batchJobId },
      data: { status: 'DONE', completedAt: new Date() },
    });
    await db.importBatchJob.update({
      where: { id: batchJobId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
  }
  function claim(limit: number) {
    return (
      worker as unknown as {
        claimBatch(limit: number): Promise<Array<{ batchJobId: string }>>;
      }
    ).claimBatch(limit);
  }
  const worker = new ImportItemWorkerService(
    db as never,
    { get: () => undefined } as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    batches,
    {} as never,
    {} as never,
    undefined,
    jobs,
    {} as never,
    new ExternalActivitySourceRouter(db as never, jobs),
  );

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !target.pathname.startsWith('/coach_fact_test')
    ) {
      throw new Error('A dedicated local coach_fact_test database is required');
    }
    await db.$connect();
    const [server] = await db.$queryRaw<
      Array<{ version: string }>
    >`SELECT current_setting('server_version') AS version`;
    console.info('PostgreSQL', server.version);
    expect(server.version.split('.')[0]).toBe('17');
    await db.t_user.create({
      data: {
        id: userId,
        email: `${userId}@example.invalid`,
        name: 'Archive PG Test',
        emailVerified: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await db.t_user.deleteMany({ where: { id: userId } });
    await second.$disconnect();
    await db.$disconnect();
  }, 60_000);

  it.each([2500, 30_000])(
    'registers %i archive files on real PostgreSQL with zero P2028 and 1 redacted summary event',
    async (count) => {
      const batch = await batches.createExternalArchiveImportBatch({
        userId,
        sourceKind: 'FILE',
        requestContext: { source: 'archive_pg_bulk' },
        summary: { stage: 'SCANNING' },
      });

      const files = Array.from({ length: count }, (_, index) => ({
        sourceUid: `archive:${userId}:bulk-${count}-${index}`,
        externalId: `bulk-${index}`,
        fileName:
          index % 2 === 0
            ? `13800138000_bulk_${index}.fit`
            : `alice.runner@example.com_bulk_${index}.fit`,
        fileKey: `2026/12/21/${randomUUID()}.fit`,
        checksum: `checksum-bulk-${index}`,
        size: 2048,
        archivePath: `DI_CONNECT/bulk_${index}.fit`,
        objectType: 'third_party_activity_file' as const,
        metadata: { index },
      }));

      const result = await batches.registerExternalArchiveFiles({
        batchJobId: batch.id,
        userId,
        sourceKind: 'FILE',
        provider: 'intervals_icu',
        files,
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING', queuedCount: count },
      });

      expect(result).toMatchObject({
        published: true,
        status: 'RUNNING',
        newlyQueuedCount: count,
        unusedFileKeys: [],
      });
      expect(result.totalCount).toBe(count);
      expect((result.summary as Record<string, unknown>).stage).toBe(
        'IMPORTING',
      );

      const [sourceCount, itemCount, eventLogs] = await Promise.all([
        db.importSourceObject.count({
          where: {
            userId,
            sourceUid: { startsWith: `archive:${userId}:bulk-${count}-` },
          },
        }),
        db.importItemJob.count({ where: { batchJobId: batch.id } }),
        db.importEventLog.findMany({ where: { batchJobId: batch.id } }),
      ]);

      expect(sourceCount).toBe(count);
      expect(itemCount).toBe(count);
      expect(eventLogs).toHaveLength(1);
      const serializedLog = JSON.stringify(eventLogs);
      expect(serializedLog).not.toContain('13800138000');
      expect(serializedLog).not.toContain('alice.runner@example.com');

      await finish(batch.id);
    },
    180_000,
  );

  async function interruptRegistration(
    prefix: string,
    requestContext: Prisma.InputJsonObject = { source: 'archive_pg_recovery' },
  ) {
    const batch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 0,
        requestContext,
        summary: { stage: 'SCANNING', registrationPublished: false },
      },
    });

    const files = archiveFiles(prefix, 202);

    // Simulate interruption on chunk 2 by wrapping $transaction once.
    const originalTx = db.$transaction.bind(db);
    let chunkTxSeen = 0;
    db.$transaction = (async (arg: any, options?: any) => {
      if (options?.timeout === 30_000) {
        chunkTxSeen += 1;
        if (chunkTxSeen === 2) {
          throw Object.assign(new Error('Transaction not found'), {
            code: 'P2028',
          });
        }
      }
      return originalTx(arg, options);
    }) as typeof db.$transaction;

    let caught: unknown;
    try {
      await batches.registerExternalArchiveFiles(registration(batch.id, files));
    } catch (error) {
      caught = error;
    } finally {
      db.$transaction = originalTx;
    }

    expect(caught).toBeInstanceOf(ExternalArchiveRegistrationError);
    const regError = caught as ExternalArchiveRegistrationError;
    expect(regError.code).toBe('P2028');
    expect(regError.committedFileKeys).toHaveLength(200);

    return { batch, files, regError };
  }

  async function failRegistration({
    batch,
    regError,
  }: Awaited<ReturnType<typeof interruptRegistration>>) {
    expect(
      await batches.failExternalArchiveRegistration({
        batchJobId: batch.id,
        userId,
        registrationToken: regError.registrationToken!,
        summary: { retryable: true },
      }),
    ).toBe(true);
    const failed = await db.importBatchJob.findUniqueOrThrow({
      where: { id: batch.id },
    });
    expect(failed).toMatchObject({
      status: 'FAILED',
      totalCount: 202,
      summary: {
        stage: 'FAILED',
        registrationPublished: false,
        registrationExpectedCount: 202,
        registrationToken: expect.any(String),
      },
    });
    return failed;
  }

  it('isolates consumers and batch recovery during REGISTERING, recovers cleanly after chunk-2 interruption, and publishes all 202 after failure', async () => {
    const interrupted = await interruptRegistration('recovery');
    const { batch, files, regError } = interrupted;
    // Real DB reference check distinguishes committed 200 keys vs uncommitted 2 keys.
    const referenced = await batches.findReferencedStorageKeys({
      userId,
      fileKeys: files.map((f) => f.fileKey),
    });
    expect(referenced).toHaveLength(200);
    expect(referenced).not.toContain(files[200]!.fileKey);
    expect(referenced).not.toContain(files[201]!.fileKey);

    // While batch remains in REGISTERING barrier, consumer claimBatch cannot claim any item.
    const claimedDuringRegistering = await claim(50);
    expect(
      claimedDuringRegistering.filter((row) => row.batchJobId === batch.id),
    ).toHaveLength(0);

    // Nor can recoverFinishedBatches close it.
    expect(await jobs.recoverFinishedBatches()).toBe(0);

    const failed = await failRegistration(interrupted);
    expect(await claim(202)).toHaveLength(0);
    await jobs.refreshBatchProgress(batch.id);
    await jobs.createPostProcessJob(batch.id);
    expect(await jobs.recoverFinishedBatches()).toBe(0);
    expect(
      await db.userPostProcessJob.count({ where: { batchJobId: batch.id } }),
    ).toBe(0);
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } }),
    ).toEqual(failed);
    const replay = registration(batch.id, files);
    for (const subset of [
      [],
      files.slice(0, 200),
      [...files.slice(0, 201), { ...files[201]!, sourceUid: 'replacement' }],
    ]) {
      expect(
        await batches.registerExternalArchiveFiles({
          ...replay,
          files: subset,
        }),
      ).toMatchObject({
        ...failed,
        published: false,
        unpublishedReason: subset.length
          ? 'MANIFEST_MISMATCH'
          : 'EMPTY_REPLAY_IGNORED',
        unusedFileKeys: subset.map((file) => file.fileKey),
      });
    }
    const retryFiles = archiveFiles('recovery', 202);
    const recovered = await secondBatches.registerExternalArchiveFiles({
      ...replay,
      files: retryFiles,
    });
    expect(recovered.unusedFileKeys).toEqual(
      retryFiles.slice(0, 200).map((file) => file.fileKey),
    );
    expect(recovered).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      queuedCount: 202,
      newlyQueuedCount: 2,
      summary: {
        registrationPublished: true,
        stage: 'IMPORTING',
        queuedCount: 202,
        alreadyRegisteredCount: 200,
        newlyQueuedCount: 2,
      },
    });
    expect(
      await batches.failExternalArchiveRegistration({
        batchJobId: batch.id,
        userId,
        registrationToken: regError.registrationToken!,
      }),
    ).toBe(false);
    expect(await claim(202)).toHaveLength(202);
    await finish(batch.id);
  }, 60_000);

  it('recovers the full 202-file manifest after another batch materializes file 201', async () => {
    const prefix = 'manifest-recovery';
    const interrupted = await interruptRegistration(prefix);
    const failed = await failRegistration(interrupted);
    const other = await second.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const taken = archiveFiles(prefix, 201)[200]!;
    expect(
      await secondBatches.registerExternalArchiveFiles(
        registration(other.id, [taken]),
      ),
    ).toMatchObject({ published: true, newlyQueuedCount: 1 });
    const item = await db.importItemJob.findFirstOrThrow({
      where: { batchJobId: other.id },
    });
    await materialize(item.sourceObjectId, taken.sourceUid + '#0');
    await finish(other.id);

    const retry = archiveFiles(prefix, 202);
    const replay = registration(failed.id, retry);
    const recovered = await batches.registerExternalArchiveFiles(replay);
    expect(recovered).toMatchObject({
      published: true,
      totalCount: 201,
      newlyQueuedCount: 1,
      summary: {
        registrationPublished: true,
        registrationExpectedCount: 202,
        registeredCount: 201,
      },
      unusedFileKeys: retry.slice(0, 201).map((file) => file.fileKey),
    });
    expect(
      await db.importItemJob.findMany({
        where: { userId, sourceUid: taken.sourceUid },
        select: {
          batchJobId: true,
          sourceObject: { select: { fileKey: true } },
        },
      }),
    ).toEqual([
      { batchJobId: other.id, sourceObject: { fileKey: taken.fileKey } },
    ]);
    expect(
      await db.importItemJob.count({
        where: { batchJobId: failed.id, status: 'QUEUED' },
      }),
    ).toBe(201);
    expect(
      await secondBatches.registerExternalArchiveFiles({
        ...replay,
        files: [taken, taken, { ...taken, fileKey: '' }],
      }),
    ).toMatchObject({
      published: false,
      unpublishedReason: 'ALREADY_PUBLISHED',
      unusedFileKeys: [taken.fileKey],
    });
    await finish(failed.id);
  }, 60_000);

  it('does not reactivate a first-chunk reservation taken by another batch while the original was failed', async () => {
    const prefix = 'reclaimed';
    const interrupted = await interruptRegistration(prefix);
    const failed = await failRegistration(interrupted);
    const other = await second.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const [taken] = archiveFiles(prefix, 1);
    expect(
      await secondBatches.registerExternalArchiveFiles(
        registration(other.id, [taken]),
      ),
    ).toMatchObject({
      published: true,
      newlyQueuedCount: 1,
    });
    const retry = archiveFiles(prefix, 202);
    const recovered = await batches.registerExternalArchiveFiles(
      registration(failed.id, retry),
    );
    expect(recovered).toMatchObject({
      published: true,
      newlyQueuedCount: 2,
      skippedCount: 1,
      totalCount: 202,
      unusedFileKeys: retry.slice(0, 200).map((file) => file.fileKey),
    });
    expect(
      await db.importItemJob.findMany({
        where: { userId, sourceUid: taken.sourceUid, status: 'QUEUED' },
        select: {
          batchJobId: true,
          sourceObject: { select: { fileKey: true } },
        },
      }),
    ).toEqual([
      { batchJobId: other.id, sourceObject: { fileKey: taken.fileKey } },
    ]);
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failed.id, sourceUid: taken.sourceUid },
      }),
    ).toMatchObject({ status: 'SKIPPED', outcome: 'SUPERSEDED' });
    expect(
      await db.importItemJob.count({
        where: { batchJobId: failed.id, status: 'QUEUED' },
      }),
    ).toBe(201);
    await finish(failed.id);
    await finish(other.id);
  }, 60_000);

  it('releases all 200 stranded UIDs before and after explicit abandonment and cannot resurrect them', async () => {
    const interrupted = await interruptRegistration('abandon-explicit');
    const failed = await failRegistration(interrupted);
    const sourceUids = interrupted.files
      .slice(0, 200)
      .map((file) => file.sourceUid);
    const queueable = () =>
      secondBatches.filterQueueableExternalArchiveSources({
        userId,
        sourceKind: 'FILE',
        sourceUids,
      });
    expect(await queueable()).toEqual(sourceUids);
    const args = { userId, batchJobId: failed.id };
    const unchanged = { abandoned: false, cancelledItemCount: 0 };
    for (const stale of [
      { userId: 'different-user' },
      { expectedSummaryPatch: { registrationToken: 'stale' } },
      { expectedRequestContextPatch: { source: 'stale' } },
    ]) {
      expect(
        await batches.abandonUnpublishedExternalArchiveBatch({
          ...args,
          ...stale,
        }),
      ).toEqual(unchanged);
    }
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: failed.id } }),
    ).toEqual(failed);
    expect(
      await batches.abandonUnpublishedExternalArchiveBatch({
        ...args,
        expectedSummaryPatch: {
          registrationToken: interrupted.regError.registrationToken,
        },
        expectedRequestContextPatch: { source: 'archive_pg_recovery' },
      }),
    ).toEqual({ abandoned: true, cancelledItemCount: 200 });
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: failed.id } }),
    ).toMatchObject({
      status: 'FAILED',
      skippedCount: 200,
      summary: { registrationAbandoned: true, registrationPublished: false },
    });
    expect(
      await db.importItemJob.count({
        where: { batchJobId: failed.id, status: 'SKIPPED' },
      }),
    ).toBe(200);
    expect(await queueable()).toEqual(sourceUids);
    expect(
      await secondBatches.abandonUnpublishedExternalArchiveBatch(args),
    ).toEqual(unchanged);
    expect(
      await batches.registerExternalArchiveFiles(
        registration(failed.id, interrupted.files),
      ),
    ).toMatchObject({
      published: false,
      alreadyTerminal: true,
      unpublishedReason: 'ALREADY_TERMINAL',
      unusedFileKeys: interrupted.files.map((file) => file.fileKey),
    });
    const replacement = await db.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    expect(
      await secondBatches.registerExternalArchiveFiles(
        registration(replacement.id, archiveFiles('abandon-explicit', 200)),
      ),
    ).toMatchObject({
      published: true,
      totalCount: 200,
      newlyQueuedCount: 200,
    });
    expect(
      await batches.abandonUnpublishedExternalArchiveBatch({
        userId,
        batchJobId: replacement.id,
      }),
    ).toEqual(unchanged);
    expect(await queueable()).toEqual([]);
    await finish(replacement.id);
  }, 60_000);

  it('protects legacy, completed, leased and newly claimed batches against stale abandonment', async () => {
    const leased = {
      registrationPublished: false,
      registrationToken: randomUUID(),
      registrationLeaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    for (const data of [
      { status: 'FAILED', summary: { stage: 'FAILED' } },
      { status: 'COMPLETED', summary: { registrationPublished: false } },
      { status: 'RUNNING', summary: leased },
      { status: 'FAILED', summary: { registrationPublished: true } },
    ] as const) {
      const batch = await db.importBatchJob.create({
        data: { userId, sourceKind: 'FILE', ...data },
      });
      expect(
        await batches.abandonUnpublishedExternalArchiveBatch({
          userId,
          batchJobId: batch.id,
        }),
      ).toEqual({ abandoned: false, cancelledItemCount: 0 });
      expect(
        await db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } }),
      ).toEqual(batch);
    }
    const expired = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        summary: {
          ...leased,
          registrationLeaseExpiresAt: new Date(0).toISOString(),
        },
        requestContext: {
          archive: { workerClaimUntil: 'current', stage: 'SCANNING' },
        },
      },
    });
    const abandon = (workerClaimUntil: string) =>
      batches.abandonUnpublishedExternalArchiveBatch({
        userId,
        batchJobId: expired.id,
        expectedRequestContextPatch: { archive: { workerClaimUntil } },
      });
    expect(await abandon('stale')).toEqual({
      abandoned: false,
      cancelledItemCount: 0,
    });
    expect(await abandon('current')).toEqual({
      abandoned: true,
      cancelledItemCount: 0,
    });
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: expired.id } }),
    ).toMatchObject({
      requestContext: expired.requestContext,
      status: 'FAILED',
      summary: { registrationAbandoned: true, registrationPublished: false },
    });
  });

  it('isolates concurrent empty and subset replays before and after chunk one and relocates derived collisions', async () => {
    const batch = await db.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const files = archiveFiles('overlap', 202);
    const args = registration(batch.id, files);
    const originalTx = db.$transaction.bind(db);
    let chunks = 0;
    db.$transaction = (async (work: any, options?: any) => {
      if (options?.timeout === 30_000) {
        const before = await second.importBatchJob.findUniqueOrThrow({
          where: { id: batch.id },
        });
        expect(before).toMatchObject({
          status: 'RUNNING',
          totalCount: 202,
          summary: {
            stage: 'REGISTERING',
            registrationPublished: false,
            registrationExpectedCount: 202,
            registrationToken: expect.any(String),
            registrationLeaseExpiresAt: expect.any(String),
          },
        });
        expect(
          await second.importItemJob.count({ where: { batchJobId: batch.id } }),
        ).toBe(chunks * 200);
        for (const subset of [[], files.slice(0, 1), files]) {
          expect(
            await secondBatches.registerExternalArchiveFiles({
              ...args,
              files: subset,
            }),
          ).toMatchObject({
            ...before,
            published: false,
            unpublishedReason: subset.length
              ? 'LOST_OWNERSHIP'
              : 'EMPTY_REPLAY_IGNORED',
            unusedFileKeys: subset.map((file) => file.fileKey),
          });
          expect(
            await second.importBatchJob.findUniqueOrThrow({
              where: { id: batch.id },
            }),
          ).toEqual(before);
          expect(await claim(1)).toHaveLength(0);
        }
        chunks++;
        if (chunks === 2) {
          // Inject two derived child items occupying positions 200 and 201 to exercise defense-in-depth relocation.
          const firstSource = await db.importSourceObject.findFirstOrThrow({
            where: { userId, sourceUid: files[0]!.sourceUid },
          });
          await db.importItemJob.createMany({
            data: [
              {
                batchJobId: batch.id,
                userId,
                sourceObjectId: firstSource.id,
                sourceKind: 'FILE',
                sourceUid: `${files[0]!.sourceUid}#0`,
                position: 200,
                status: 'QUEUED',
              },
              {
                batchJobId: batch.id,
                userId,
                sourceObjectId: firstSource.id,
                sourceKind: 'FILE',
                sourceUid: `${files[0]!.sourceUid}#1`,
                position: 201,
                status: 'QUEUED',
              },
            ],
          });
        }
      }
      return originalTx(work, options);
    }) as typeof db.$transaction;
    let recovered;
    try {
      recovered = await batches.registerExternalArchiveFiles(args);
    } finally {
      db.$transaction = originalTx;
    }
    expect(chunks).toBe(2);
    expect(recovered).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 204,
    });
    expect((recovered.summary as Record<string, unknown>).stage).toBe(
      'IMPORTING',
    );

    const [item200, item201, totalBatchItems] = await Promise.all([
      db.importItemJob.findFirst({
        where: { batchJobId: batch.id, sourceUid: files[200]!.sourceUid },
      }),
      db.importItemJob.findFirst({
        where: { batchJobId: batch.id, sourceUid: files[201]!.sourceUid },
      }),
      db.importItemJob.count({ where: { batchJobId: batch.id } }),
    ]);
    expect(item200?.position).toBe(202);
    expect(item201?.position).toBe(203);
    expect(totalBatchItems).toBe(204);

    // Once released from REGISTERING, consumer claimBatch immediately claims items.
    const claimedAfterRelease = await claim(10);
    expect(
      claimedAfterRelease.filter((row) => row.batchJobId === batch.id).length,
    ).toBeGreaterThan(0);

    // Terminal replay protection: mark POST_PROCESSING and verify replay does not regress it.
    await db.importBatchJob.update({
      where: { id: batch.id },
      data: { status: 'POST_PROCESSING' },
    });
    const replayedTerminal = await batches.registerExternalArchiveFiles(args);
    expect(replayedTerminal).toMatchObject({
      status: 'POST_PROCESSING',
      published: false,
      alreadyTerminal: true,
      unpublishedReason: 'ALREADY_TERMINAL',
      unusedFileKeys: files.map((file) => file.fileKey),
    });

    await finish(batch.id);
  }, 60_000);

  it.each(['chunk', 'publication'])(
    'fences a stale writer at %s after a lease takeover',
    async (phase) => {
      const batch = await db.importBatchJob.create({
        data: { userId, sourceKind: 'FILE' },
      });
      const args = registration(batch.id, archiveFiles(phase, 2));
      const original = db.$transaction.bind(db);
      let entered = false;
      let tookOver = false;
      const originalSecond = second.$transaction.bind(second);
      // Pause the new owner before writing, so only the token distinguishes the two.
      let resume!: () => void;
      let ready!: () => void;
      const paused = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const continuing = new Promise<void>((resolve) => {
        resume = resolve;
      });
      second.$transaction = (async (work: any, options?: any) => {
        if (options?.timeout === 30_000) {
          ready();
          await continuing;
        }
        return originalSecond(work, options);
      }) as typeof second.$transaction;
      let winner:
        | ReturnType<typeof secondBatches.registerExternalArchiveFiles>
        | undefined;
      db.$transaction = (async (work: any, options?: any) => {
        if (
          entered &&
          !tookOver &&
          (options.timeout === 30_000) === (phase === 'chunk')
        ) {
          const now = Date.now();
          const clock = jest
            .spyOn(Date, 'now')
            .mockReturnValue(now + 60 * 60_000);
          try {
            winner = secondBatches.registerExternalArchiveFiles(args);
            await Promise.race([paused, winner]);
            tookOver = true;
          } finally {
            clock.mockRestore();
          }
        }
        entered = true;
        return original(work, options);
      }) as typeof db.$transaction;
      try {
        expect(await batches.registerExternalArchiveFiles(args)).toMatchObject({
          published: false,
          unpublishedReason: 'LOST_OWNERSHIP',
          unusedFileKeys: args.files.map((file) => file.fileKey),
          totalCount: 2,
        });
        expect(
          await db.importItemJob.count({ where: { batchJobId: batch.id } }),
        ).toBe(phase === 'chunk' ? 0 : 2);
        expect(
          await db.importEventLog.count({ where: { batchJobId: batch.id } }),
        ).toBe(0);
      } finally {
        db.$transaction = original;
        second.$transaction = originalSecond;
        resume();
      }
      expect(tookOver).toBe(true);
      expect(await winner).toMatchObject({ published: true, totalCount: 2 });
      expect(
        await db.importEventLog.count({ where: { batchJobId: batch.id } }),
      ).toBe(1);
      expect(
        await db.importItemJob.count({ where: { batchJobId: batch.id } }),
      ).toBe(2);
      await finish(batch.id);
    },
  );

  it.each(['SCANNING', 'FAILED', 'REGISTERING'])(
    'blocks stale claims, completion and post-processing at %s',
    async (stage) => {
      const status = stage === 'FAILED' ? 'FAILED' : 'RUNNING';
      const summary =
        stage === 'REGISTERING'
          ? { stage }
          : { stage, registrationPublished: false };
      const batch = await db.importBatchJob.create({
        data: { userId, sourceKind: 'FILE', summary, status, totalCount: 1 },
      });
      const sourceUid = `archive:${userId}:stale-${stage}`;
      const source = await db.importSourceObject.create({
        data: { userId, sourceUid, sourceKind: 'FILE' },
      });
      const item = await db.importItemJob.create({
        data: {
          batchJobId: batch.id,
          userId,
          sourceObjectId: source.id,
          sourceKind: 'FILE',
          sourceUid,
          status: 'DEDUPING',
          leaseExpiresAt: new Date(0),
        },
      });
      expect(await claim(1)).toHaveLength(0);
      await db.importItemJob.update({
        where: { id: item.id },
        data: { status: 'DONE' },
      });
      expect(await jobs.recoverFinishedBatches()).toBe(0);
      await jobs.refreshBatchProgress(batch.id);
      expect(
        await db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } }),
      ).toEqual(batch);
      const post = await db.userPostProcessJob.create({
        data: {
          batchJobId: batch.id,
          userId,
          createdAt: new Date(0),
          availableAt: new Date(0),
        },
      });
      const scheduler = new UserPostProcessWorkerService(
        db as never,
        { get: () => undefined } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        jobs,
        {} as never,
      );
      expect(
        await (
          scheduler as unknown as {
            claimBatch(limit: number): Promise<unknown[]>;
          }
        ).claimBatch(1),
      ).toEqual([]);
      await db.userPostProcessJob.delete({ where: { id: post.id } });
      await finish(batch.id);
    },
  );

  it('publishes an empty archive only once', async () => {
    const batch = await db.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const args = registration(batch.id, []);
    expect(await batches.registerExternalArchiveFiles(args)).toMatchObject({
      published: true,
      status: 'COMPLETED',
      totalCount: 0,
    });
    expect(
      await secondBatches.registerExternalArchiveFiles(args),
    ).toMatchObject({
      published: false,
      alreadyTerminal: true,
      status: 'COMPLETED',
    });
  });

  it('retries a partial fan-out until all children of the latest revision materialize', async () => {
    const sourceUid = `archive:${userId}:fanout`;
    const source = await db.importSourceObject.create({
      data: { userId, sourceUid, sourceKind: 'FILE' },
    });
    const common = {
      userId,
      sourceObjectId: source.id,
      sourceKind: 'FILE' as const,
    };
    async function revision(sourceRevision: string, failed: boolean) {
      const batch = await db.importBatchJob.create({
        data: {
          userId,
          sourceKind: 'FILE',
          status: failed ? 'PARTIAL_FAILED' : 'COMPLETED',
          totalCount: 3,
        },
      });
      const item = { ...common, sourceRevision, batchJobId: batch.id };
      await db.importItemJob.createMany({
        data: [
          {
            ...item,
            sourceUid,
            position: 0,
            status: 'SKIPPED',
            lastErrorCode: 'spawned_child_items',
          },
          { ...item, sourceUid: sourceUid + '#0', position: 1, status: 'DONE' },
          {
            ...item,
            sourceUid: sourceUid + '#1',
            position: 2,
            status: failed ? 'DEAD' : 'DONE',
          },
        ],
      });
      await db.importSourceObject.update({
        where: { id: source.id },
        data: { importRevision: sourceRevision },
      });
    }
    const queueable = () =>
      batches.filterQueueableExternalArchiveSources({
        ...common,
        sourceUids: [sourceUid],
      });
    await revision('v1', true);
    await materialize(source.id, sourceUid + '#0');
    expect(await queueable()).toEqual([sourceUid]);
    await revision('v2', false);
    expect(await queueable()).toEqual([sourceUid]);
    await materialize(source.id, sourceUid + '#1');
    expect(await queueable()).toEqual([]);
    await db.importItemJob.deleteMany({
      where: { ...common, sourceRevision: 'v1' },
    });
    expect(await queueable()).toEqual([]);
    await db.importItemJob.deleteMany({
      where: { ...common, sourceUid: sourceUid + '#1' },
    });
    expect(await queueable()).toEqual([sourceUid]);
  });

  it('rechecks a source claimed by another batch after discovery without mixing file references', async () => {
    const [file] = archiveFiles('deduping', 1);
    const next = await db.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    expect(
      await batches.filterQueueableExternalArchiveSources({
        userId,
        sourceKind: 'FILE',
        sourceUids: [file.sourceUid],
      }),
    ).toEqual([file.sourceUid]);
    const first = await second.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    await secondBatches.registerExternalArchiveFiles(
      registration(first.id, [{ ...file, fileKey: 'old.fit' }]),
    );
    await second.importItemJob.updateMany({
      where: { batchJobId: first.id },
      data: { status: 'DEDUPING' },
    });
    const result = await batches.registerExternalArchiveFiles(
      registration(next.id, [{ ...file, fileKey: 'new.fit' }]),
    );
    expect(result).toMatchObject({
      published: true,
      status: 'COMPLETED',
      totalCount: 0,
      newlyQueuedCount: 0,
      unusedFileKeys: ['new.fit'],
      summary: { newlyQueuedCount: 0 },
    });
    const rows = await db.importItemJob.findMany({
      where: { userId, sourceUid: file.sourceUid },
      include: { sourceObject: true },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      batchJobId: first.id,
      status: 'DEDUPING',
      sourceRef: { fileKey: 'old.fit' },
      sourceObject: { fileKey: 'old.fit', rawStorageKey: 'old.fit' },
    });
    await finish(first.id);
  });

  it('serializes concurrent registration of a new source and reports only the redundant upload', async () => {
    const [file] = archiveFiles('race', 1);
    const [a, b] = await Promise.all(
      [db, second].map((client) =>
        client.importBatchJob.create({ data: { userId, sourceKind: 'FILE' } }),
      ),
    );
    const results = await Promise.all([
      batches.registerExternalArchiveFiles(
        registration(a.id, [{ ...file, fileKey: 'a.fit' }]),
      ),
      secondBatches.registerExternalArchiveFiles(
        registration(b.id, [{ ...file, fileKey: 'b.fit' }]),
      ),
    ]);
    const rows = await db.importItemJob.findMany({
      where: { userId, sourceUid: file.sourceUid },
      include: { sourceObject: true },
    });
    expect(rows).toHaveLength(1);
    const key = rows[0].sourceObject.fileKey;
    expect(rows[0].sourceRef).toMatchObject({ fileKey: key });
    expect(results.map((r) => r.newlyQueuedCount).sort()).toEqual([0, 1]);
    expect(results.flatMap((r) => r.unusedFileKeys)).toEqual([
      key === 'a.fit' ? 'b.fit' : 'a.fit',
    ]);
    await finish(rows[0].batchJobId);
  });

  it('projects public batch progress without private recovery data and source keys', async () => {
    const secret = 'runner13800138000.fit';
    const archive = {
      stage: 'FAILED',
      retryable: true,
      fileKey: secret,
      originalName: secret,
      fileName: secret,
      rawStorageKey: secret,
    };
    const requestContext = {
      source: 'external',
      region: 'china',
      archive,
      archiveFileKey: secret,
      privateContext: [{ storageKey: secret }],
    };
    const batch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        requestContext,
        summary: {
          ...archive,
          registrationToken: secret,
          registrationManifestHash: secret,
        },
      },
    });
    const receipt = await batches.getBatchSummary(batch.id, userId);
    expect(JSON.stringify(receipt)).not.toContain(secret);
    expect(receipt.requestContext).toEqual({
      source: 'external',
      region: 'china',
      archive: { stage: 'FAILED', retryable: true },
    });
    expect(receipt.summary).toMatchObject({ stage: 'FAILED', retryable: true });
    expect(
      (await db.importBatchJob.findUniqueOrThrow({ where: { id: batch.id } }))
        .requestContext,
    ).toEqual(requestContext);
    await batches.registerExternalArchiveFiles(
      registration(batch.id, [
        { ...archiveFiles('private', 1)[0], fileName: secret, fileKey: secret },
      ]),
    );
    expect(
      JSON.stringify(await batches.getBatchItems(batch.id, userId)),
    ).not.toContain(secret);
    await finish(batch.id);
  });

  it('filters out UID#0 materialized activities, DEDUPING items, and retrying FAILED items on real PostgreSQL', async () => {
    const batch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'COMPLETED',
        totalCount: 3,
      },
    });
    const activity = await db.activity.create({
      data: {
        hashId: `hash-${randomUUID()}`,
        userId,
        sportType: 'RUN',
        activityName: 'PG Discovery Test',
        startTime: new Date('2026-12-20T06:00:00Z'),
        endTime: new Date('2026-12-20T06:30:00Z'),
        elapsedTime: 1800,
        distance: 5000,
        state: 1,
      },
    });

    const uidDoneZero = `archive:${userId}:disc-done-zero`;
    const uidFailedRetry = `archive:${userId}:disc-failed-retry`;
    const uidDeduping = `archive:${userId}:disc-deduping`;
    const uidBrandNew = `archive:${userId}:disc-brand-new`;

    const [srcDone, srcFailed, srcDeduping] = await Promise.all([
      db.importSourceObject.create({
        data: { userId, sourceKind: 'FILE', sourceUid: uidDoneZero },
      }),
      db.importSourceObject.create({
        data: { userId, sourceKind: 'FILE', sourceUid: uidFailedRetry },
      }),
      db.importSourceObject.create({
        data: { userId, sourceKind: 'FILE', sourceUid: uidDeduping },
      }),
    ]);

    await db.importItemJob.createMany({
      data: [
        {
          batchJobId: batch.id,
          userId,
          sourceObjectId: srcDone.id,
          sourceKind: 'FILE',
          sourceUid: uidDoneZero,
          position: 0,
          status: 'DONE',
        },
        {
          batchJobId: batch.id,
          userId,
          sourceObjectId: srcFailed.id,
          sourceKind: 'FILE',
          sourceUid: `${uidFailedRetry}#0`,
          position: 1,
          status: 'FAILED',
        },
        {
          batchJobId: batch.id,
          userId,
          sourceObjectId: srcDeduping.id,
          sourceKind: 'FILE',
          sourceUid: `${uidDeduping}#0`,
          position: 2,
          status: 'DEDUPING',
        },
      ],
    });

    await db.activitySource.create({
      data: {
        userId,
        activityId: activity.id,
        sourceObjectId: srcDone.id,
        sourceKind: 'FILE',
        sourceUid: `${uidDoneZero}#0`,
        isActive: true,
        isPrimary: true,
      },
    });

    const queueable = await batches.filterQueueableExternalArchiveSources({
      userId,
      sourceKind: 'FILE',
      sourceUids: [uidDoneZero, uidFailedRetry, uidDeduping, uidBrandNew],
    });

    expect(queueable).toEqual([uidBrandNew]);
    await finish(batch.id);
  }, 30_000);

  it('atomically terminates chunk-1 QUEUED items on terminal abandonment, releases all 200 sourceUids for re-upload, and preserves unpublished isolation for recoverable batches', async () => {
    const {
      batch: abandonedBatch,
      files,
      regError,
    } = await interruptRegistration('abandon', {
      source: 'archive_pg_abandon',
      pendingOrphanCleanup: {
        keys: ['2026/12/21/prior-orphan.fit'],
        attempts: 1,
        nextRetryAt: '2026-12-22T00:00:00.000Z',
      },
      archive: {
        stage: 'SCANNING',
        fileKey: '2026/12/21/retained.zip',
        archiveCleanupPending: true,
        archiveCleanupAttempts: 1,
        archiveRetainedUntil: '2026-12-22T00:00:00.000Z',
      },
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === abandonedBatch.id),
    ).toHaveLength(0);

    // Terminal failure atomically moves all 200 chunk-1 QUEUED items to DEAD.
    expect(
      await batches.failExternalArchiveRegistration({
        batchJobId: abandonedBatch.id,
        userId,
        registrationToken: regError.registrationToken!,
        summary: { retryable: false, error: 'DATABASE_ERROR' },
        requestContext: {
          source: 'archive_pg_abandon',
          archive: { stage: 'FAILED', retryable: false },
        },
      }),
    ).toBe(true);

    const [abandonedRow, deadCount, activeCount] = await Promise.all([
      db.importBatchJob.findUniqueOrThrow({ where: { id: abandonedBatch.id } }),
      db.importItemJob.count({
        where: { batchJobId: abandonedBatch.id, status: 'DEAD' },
      }),
      db.importItemJob.count({
        where: { batchJobId: abandonedBatch.id, status: 'QUEUED' },
      }),
    ]);
    expect(deadCount).toBe(200);
    expect(activeCount).toBe(0);
    expect(abandonedRow).toMatchObject({
      status: 'FAILED',
      failedCount: 200,
      requestContext: {
        source: 'archive_pg_abandon',
        pendingOrphanCleanup: {
          keys: ['2026/12/21/prior-orphan.fit'],
          attempts: 1,
          nextRetryAt: '2026-12-22T00:00:00.000Z',
        },
        archive: {
          stage: 'FAILED',
          retryable: false,
          archiveCleanupPending: true,
          fileKey: '2026/12/21/retained.zip',
          archiveCleanupAttempts: 1,
          archiveRetainedUntil: '2026-12-22T00:00:00.000Z',
        },
      },
      summary: {
        stage: 'FAILED',
        retryable: false,
        registrationPublished: false,
        registrationAbandoned: true,
      },
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === abandonedBatch.id),
    ).toHaveLength(0);
    expect(await jobs.recoverFinishedBatches()).toBe(0);
    expect(await jobs.createPostProcessJob(abandonedBatch.id)).toBeNull();
    expect(
      await db.userPostProcessJob.count({
        where: { batchJobId: abandonedBatch.id },
      }),
    ).toBe(0);

    // All 202 sources are fully released for subsequent re-uploads.
    expect(
      await batches.filterQueueableExternalArchiveSources({
        userId,
        sourceKind: 'FILE',
        sourceUids: files.map((f) => f.sourceUid),
      }),
    ).toHaveLength(202);

    const freshBatch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 0,
        requestContext: {
          source: 'archive_pg_reupload',
          pendingOrphanCleanup: {
            keys: ['2026/12/21/pending-before-publish.fit'],
            attempts: 0,
          },
        },
        summary: { stage: 'SCANNING', registrationPublished: false },
      },
    });
    const reuploadFiles = archiveFiles('abandon', 202);
    const reupload = await batches.registerExternalArchiveFiles(
      registration(freshBatch.id, reuploadFiles),
    );
    expect(reupload).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      newlyQueuedCount: 202,
      unusedFileKeys: [],
      requestContext: {
        archive: { stage: 'COMPLETED' },
        pendingOrphanCleanup: {
          keys: ['2026/12/21/pending-before-publish.fit'],
          attempts: 0,
        },
      },
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === freshBatch.id),
    ).toHaveLength(202);
    await finish(freshBatch.id);
  }, 60_000);

  it('publishes a full-manifest recovery replay when one source was claimed by another batch and enables callers to verify every rejected key', async () => {
    const interrupted = await interruptRegistration('claimed-replay');
    const { batch, files } = interrupted;
    await failRegistration(interrupted);

    // Another batch claims file #201 before recovery replay.
    const otherBatch = await second.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const otherFileKey = `2026/12/21/other-claimed-${randomUUID()}.fit`;
    await secondBatches.registerExternalArchiveFiles(
      registration(otherBatch.id, [{ ...files[201]!, fileKey: otherFileKey }]),
    );

    // All keys are candidates on rejection. Recheck references before deleting.
    const orphanRejectKey = `2026/12/21/rejected-orphan-${randomUUID()}.fit`;
    const rejectedSubset = await batches.registerExternalArchiveFiles(
      registration(batch.id, [
        files[0]!,
        { ...files[200]!, fileKey: orphanRejectKey },
        { ...files[201]!, fileKey: otherFileKey },
      ]),
    );
    expect(rejectedSubset).toMatchObject({
      published: false,
      unpublishedReason: 'MANIFEST_MISMATCH',
      unusedFileKeys: [files[0]!.fileKey, orphanRejectKey, otherFileKey],
    });
    const referenced = await batches.findReferencedStorageKeys({
      userId,
      fileKeys: rejectedSubset.unusedFileKeys,
    });
    expect(
      rejectedSubset.unusedFileKeys.filter((key) => !referenced.includes(key)),
    ).toEqual([orphanRejectKey]);

    // Full-manifest replay succeeds even though file #201 was claimed by otherBatch (and skips uploading #201 with empty fileKey).
    const retryFile200Key = `2026/12/21/retry-200-${randomUUID()}.fit`;
    const replayFiles = [
      ...files.slice(0, 200),
      { ...files[200]!, fileKey: retryFile200Key },
      { ...files[201]!, fileKey: '' },
    ];
    const recovered = await secondBatches.registerExternalArchiveFiles(
      registration(batch.id, replayFiles),
    );
    expect(recovered).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 201,
      newlyQueuedCount: 1,
      unusedFileKeys: [],
    });

    const claimedSource = await db.importSourceObject.findUniqueOrThrow({
      where: {
        import_source_object_identity_unique: {
          userId,
          sourceKind: 'FILE',
          sourceUid: files[201]!.sourceUid,
        },
      },
    });
    expect(claimedSource.fileKey).toBe(otherFileKey);

    await finish(batch.id);
    await finish(otherBatch.id);
  }, 60_000);

  it('prevents silent loss of source X when batch B holds an unpublished reservation during batch A replay and later abandons', async () => {
    const prefix = 'interleave-unpublished';
    // 1. Batch A commits chunk 1 (200 items including X = files[0]) and fails chunk 2 recoverably.
    const interruptedA = await interruptRegistration(prefix);
    const failedA = await failRegistration(interruptedA);
    const sourceX = interruptedA.files[0]!;

    // 2. Batch B takes over X and commits its own chunk 1, but stays unpublished (REGISTERING).
    const batchB = await second.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 0,
        requestContext: { source: 'archive_pg_interleave_b' },
        summary: { stage: 'SCANNING', registrationPublished: false },
      },
    });
    const filesB = [
      {
        ...sourceX,
        fileKey: `2026/12/21/b-x-${randomUUID()}.fit`,
      },
      ...archiveFiles(`${prefix}-b`, 201),
    ];
    const originalSecondTx = second.$transaction.bind(second);
    let bChunkTx = 0;
    second.$transaction = (async (arg: any, options?: any) => {
      if (options?.timeout === 30_000) {
        bChunkTx += 1;
        if (bChunkTx === 2) {
          throw Object.assign(new Error('Transaction not found'), {
            code: 'P2028',
          });
        }
      }
      return originalSecondTx(arg, options);
    }) as typeof second.$transaction;

    let regErrorB: ExternalArchiveRegistrationError | undefined;
    try {
      await secondBatches.registerExternalArchiveFiles(
        registration(batchB.id, filesB),
      );
    } catch (error) {
      regErrorB = error as ExternalArchiveRegistrationError;
    } finally {
      second.$transaction = originalSecondTx;
    }
    expect(regErrorB).toBeInstanceOf(ExternalArchiveRegistrationError);

    // Batch B is currently RUNNING / REGISTERING with registrationPublished=false and owns a QUEUED item for X.
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: batchB.id } }),
    ).toMatchObject({
      status: 'RUNNING',
      summary: { stage: 'REGISTERING', registrationPublished: false },
    });

    // 3. Batch A replays while B is still unpublished: A must NOT retire X to SKIPPED/SUPERSEDED
    //    and must NOT publish.
    const replayFilesA = archiveFiles(prefix, 202);
    let conflictErrorA: ExternalArchiveRegistrationError | undefined;
    try {
      await batches.registerExternalArchiveFiles(
        registration(failedA.id, replayFilesA),
      );
    } catch (error) {
      conflictErrorA = error as ExternalArchiveRegistrationError;
    }
    expect(conflictErrorA).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(conflictErrorA!.code).toBe('IMPORT_SOURCE_UNPUBLISHED_CONFLICT');
    expect((conflictErrorA!.cause as Error).message).toBe(
      'IMPORT_SOURCE_UNPUBLISHED_CONFLICT',
    );
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({ status: 'QUEUED', outcome: null });
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: failedA.id } }),
    ).toMatchObject({
      status: 'RUNNING',
      summary: { registrationPublished: false },
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === failedA.id),
    ).toHaveLength(0);

    // Return A to recoverable FAILED so it can retry after B settles.
    expect(
      await batches.failExternalArchiveRegistration({
        batchJobId: failedA.id,
        userId,
        registrationToken: conflictErrorA!.registrationToken!,
        summary: { retryable: true },
      }),
    ).toBe(true);

    // 4. Batch B fails terminally and abandons, releasing B's X (DEAD).
    expect(
      await secondBatches.failExternalArchiveRegistration({
        batchJobId: batchB.id,
        userId,
        registrationToken: regErrorB!.registrationToken!,
        summary: { retryable: false },
      }),
    ).toBe(true);
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: batchB.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({ status: 'DEAD', outcome: 'REGISTRATION_ABANDONED' });

    // 5. Batch A replays again: X stays QUEUED and A publishes all 202 consumable items.
    const publishedA = await batches.registerExternalArchiveFiles(
      registration(failedA.id, replayFilesA),
    );
    expect(publishedA).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      newlyQueuedCount: 2,
      skippedCount: 0,
    });
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({ status: 'QUEUED' });
    const claimedA = (await claim(202)).filter(
      (row) => row.batchJobId === failedA.id,
    );
    expect(claimedA).toHaveLength(202);
    await finish(failedA.id);
  }, 60_000);

  it('protects legacy RUNNING batches lacking registrationPublished=false in abandonExternalArchiveRegistration while abandoning explicit unpublished batches', async () => {
    const [legacyFileNull, legacyFileImporting, unpublishedFile] = archiveFiles(
      'legacy-abandon-guard',
      3,
    );
    const createSeededBatch = async (
      file: NonNullable<typeof legacyFileNull>,
      status: 'RUNNING' | 'FAILED',
      summary: Record<string, unknown> | null,
    ) => {
      const batch = await db.importBatchJob.create({
        data: {
          userId,
          sourceKind: 'FILE',
          status,
          totalCount: 1,
          ...(summary ? { summary } : {}),
        },
      });
      const source = await db.importSourceObject.create({
        data: {
          userId,
          sourceKind: 'FILE',
          sourceUid: file.sourceUid,
          fileKey: file.fileKey,
          rawStorageKey: file.fileKey,
        },
      });
      const item = await db.importItemJob.create({
        data: {
          batchJobId: batch.id,
          userId,
          sourceObjectId: source.id,
          sourceKind: 'FILE',
          sourceUid: file.sourceUid,
          position: 0,
          status: 'QUEUED',
        },
      });
      return { batch, item };
    };

    const legacyNull = await createSeededBatch(
      legacyFileNull!,
      'RUNNING',
      null,
    );
    const legacyImporting = await createSeededBatch(
      legacyFileImporting!,
      'RUNNING',
      { stage: 'IMPORTING' },
    );
    const explicitUnpublished = await createSeededBatch(
      unpublishedFile!,
      'FAILED',
      { stage: 'FAILED', retryable: true, registrationPublished: false },
    );

    // Legacy RUNNING batches without explicit registrationPublished=false must NOT be abandoned or marked DEAD.
    expect(
      await batches.abandonExternalArchiveRegistration({
        batchJobId: legacyNull.batch.id,
        userId,
      }),
    ).toEqual({ abandoned: false, terminatedItemCount: 0 });
    expect(
      await batches.abandonExternalArchiveRegistration({
        batchJobId: legacyImporting.batch.id,
        userId,
      }),
    ).toEqual({ abandoned: false, terminatedItemCount: 0 });

    expect(
      await db.importItemJob.findUniqueOrThrow({
        where: { id: legacyNull.item.id },
      }),
    ).toMatchObject({ status: 'QUEUED' });
    expect(
      await db.importItemJob.findUniqueOrThrow({
        where: { id: legacyImporting.item.id },
      }),
    ).toMatchObject({ status: 'QUEUED' });

    // Explicit unpublished batch IS atomically abandoned and its UID is released.
    expect(
      await batches.abandonExternalArchiveRegistration({
        batchJobId: explicitUnpublished.batch.id,
        userId,
      }),
    ).toEqual({ abandoned: true, terminatedItemCount: 1 });
    expect(
      await db.importItemJob.findUniqueOrThrow({
        where: { id: explicitUnpublished.item.id },
      }),
    ).toMatchObject({ status: 'DEAD', outcome: 'REGISTRATION_ABANDONED' });
    expect(
      await batches.filterQueueableExternalArchiveSources({
        userId,
        sourceKind: 'FILE',
        sourceUids: [
          legacyFileNull!.sourceUid,
          legacyFileImporting!.sourceUid,
          unpublishedFile!.sourceUid,
        ],
      }),
    ).toEqual([unpublishedFile!.sourceUid]);

    await finish(legacyNull.batch.id);
    await finish(legacyImporting.batch.id);
  }, 30_000);

  it('atomically restores SKIPPED/SUPERSEDED items to QUEUED and resets skippedCount after a second interruption when the competing batch dies without materializing', async () => {
    const prefix = 'restore-superseded';
    // 1. Batch A commits chunk 1 (200 items including X = files[0]) and fails chunk 2 recoverably.
    const interruptedA = await interruptRegistration(prefix);
    const failedA = await failRegistration(interruptedA);
    const sourceX = interruptedA.files[0]!;

    // 2. Batch B claims X and publishes cleanly.
    const batchB = await second.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const fileBX = {
      ...sourceX,
      fileKey: `2026/12/21/b-published-x-${randomUUID()}.fit`,
    };
    expect(
      await secondBatches.registerExternalArchiveFiles(
        registration(batchB.id, [fileBX]),
      ),
    ).toMatchObject({ published: true, newlyQueuedCount: 1 });

    // 3. Batch A's first recovery marks A's X as SKIPPED/SUPERSEDED in chunk 1, then fails chunk 2 again!
    const originalTx = db.$transaction.bind(db);
    let recoveryChunkTx = 0;
    db.$transaction = (async (arg: any, options?: any) => {
      if (options?.timeout === 30_000) {
        recoveryChunkTx += 1;
        if (recoveryChunkTx === 2) {
          throw Object.assign(new Error('Transaction not found'), {
            code: 'P2028',
          });
        }
      }
      return originalTx(arg, options);
    }) as typeof db.$transaction;

    const firstReplayFiles = archiveFiles(prefix, 202);
    let secondInterruptErr: ExternalArchiveRegistrationError | undefined;
    try {
      await batches.registerExternalArchiveFiles(
        registration(failedA.id, firstReplayFiles),
      );
    } catch (error) {
      secondInterruptErr = error as ExternalArchiveRegistrationError;
    } finally {
      db.$transaction = originalTx;
    }
    expect(secondInterruptErr).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(
      await batches.failExternalArchiveRegistration({
        batchJobId: failedA.id,
        userId,
        registrationToken: secondInterruptErr!.registrationToken!,
        summary: { retryable: true },
      }),
    ).toBe(true);

    // Verify A's X is currently SKIPPED/SUPERSEDED and batch A has skippedCount=1.
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({ status: 'SKIPPED', outcome: 'SUPERSEDED' });
    expect(
      await db.importBatchJob.findUniqueOrThrow({ where: { id: failedA.id } }),
    ).toMatchObject({ skippedCount: 1 });

    // 4. Batch B's X fails terminally (DEAD) without materializing any ActivitySource.
    await db.importItemJob.updateMany({
      where: { batchJobId: batchB.id },
      data: { status: 'DEAD', completedAt: new Date() },
    });
    await db.importBatchJob.update({
      where: { id: batchB.id },
      data: { status: 'FAILED', failedCount: 1, completedAt: new Date() },
    });

    // 5. Batch A replays again: A's X must be atomically restored to QUEUED,
    //    skippedCount reset to 0, and all 202 items published & claimable.
    const secondReplayFiles = archiveFiles(prefix, 202);
    const recoveredA = await batches.registerExternalArchiveFiles(
      registration(failedA.id, secondReplayFiles),
    );
    expect(recoveredA).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      skippedCount: 0,
      newlyQueuedCount: 2,
    });
    expect(recoveredA.unusedFileKeys).not.toContain(
      secondReplayFiles[0]!.fileKey,
    );
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({
      status: 'QUEUED',
      outcome: null,
      completedAt: null,
      sourceRef: { fileKey: secondReplayFiles[0]!.fileKey },
    });
    expect(
      await db.importSourceObject.findUniqueOrThrow({
        where: {
          import_source_object_identity_unique: {
            userId,
            sourceKind: 'FILE',
            sourceUid: sourceX.sourceUid,
          },
        },
      }),
    ).toMatchObject({
      fileKey: secondReplayFiles[0]!.fileKey,
      rawStorageKey: secondReplayFiles[0]!.fileKey,
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === failedA.id),
    ).toHaveLength(202);

    await finish(failedA.id);
  }, 60_000);

  it('verifies rawChecksum for QUEUED reservations after a competitor overwrites the shared source with a different checksum and abandons', async () => {
    const prefix = 'queued-diff-checksum';
    // 1. Batch A commits chunk 1 (200 items including X = files[0], checksum = sum-a) and fails chunk 2 recoverably.
    const interruptedA = await interruptRegistration(prefix);
    const failedA = await failRegistration(interruptedA);
    const sourceX = interruptedA.files[0]!;

    // 2. Batch B takes over X with a DIFFERENT rawChecksum and different fileKey, then abandons!
    const batchB = await second.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 0,
        requestContext: { source: 'archive_pg_diff_checksum_b' },
        summary: { stage: 'SCANNING', registrationPublished: false },
      },
    });
    const fileBX = {
      ...sourceX,
      fileKey: `2026/12/21/b-diff-checksum-${randomUUID()}.fit`,
      checksum: `different-checksum-${randomUUID()}`,
    };
    const filesB = [fileBX, ...archiveFiles(`${prefix}-b`, 201)];
    const originalSecondTx = second.$transaction.bind(second);
    let bChunkTx = 0;
    second.$transaction = (async (arg: any, options?: any) => {
      if (options?.timeout === 30_000) {
        bChunkTx += 1;
        if (bChunkTx === 2) {
          throw Object.assign(new Error('Transaction not found'), {
            code: 'P2028',
          });
        }
      }
      return originalSecondTx(arg, options);
    }) as typeof second.$transaction;

    let regErrorB: ExternalArchiveRegistrationError | undefined;
    try {
      await secondBatches.registerExternalArchiveFiles(
        registration(batchB.id, filesB),
      );
    } catch (error) {
      regErrorB = error as ExternalArchiveRegistrationError;
    } finally {
      second.$transaction = originalSecondTx;
    }
    expect(regErrorB).toBeInstanceOf(ExternalArchiveRegistrationError);
    expect(
      await secondBatches.failExternalArchiveRegistration({
        batchJobId: batchB.id,
        userId,
        registrationToken: regErrorB!.registrationToken!,
        summary: { retryable: false },
      }),
    ).toBe(true);

    // Shared ImportSourceObject now carries B's wrong fileKey and different rawChecksum,
    // while batch A's item for X is still QUEUED!
    expect(
      await db.importSourceObject.findUniqueOrThrow({
        where: {
          import_source_object_identity_unique: {
            userId,
            sourceKind: 'FILE',
            sourceUid: sourceX.sourceUid,
          },
        },
      }),
    ).toMatchObject({
      fileKey: fileBX.fileKey,
      rawChecksum: fileBX.checksum,
    });
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({ status: 'QUEUED' });

    // 3. Batch A replays echoing B's mismatched shared fileKey: because A's original QUEUED
    //    sourceRef carries A's verified checksum, A MUST restore its own original fileKey &
    //    rawChecksum rather than binding B's file or mutating B's checksum in place.
    const replayFilesA = [
      { ...sourceX, fileKey: fileBX.fileKey },
      ...interruptedA.files.slice(1, 200),
      ...archiveFiles(prefix, 202).slice(200),
    ];
    const publishedA = await batches.registerExternalArchiveFiles(
      registration(failedA.id, replayFilesA),
    );
    expect(publishedA).toMatchObject({
      published: true,
      status: 'RUNNING',
      totalCount: 202,
      queuedCount: 202,
      newlyQueuedCount: 2,
      summary: {
        queuedCount: 202,
        newlyQueuedCount: 2,
      },
    });
    expect(
      await db.importSourceObject.findUniqueOrThrow({
        where: {
          import_source_object_identity_unique: {
            userId,
            sourceKind: 'FILE',
            sourceUid: sourceX.sourceUid,
          },
        },
      }),
    ).toMatchObject({
      fileKey: sourceX.fileKey,
      rawStorageKey: sourceX.fileKey,
      rawChecksum: sourceX.checksum,
    });
    expect(
      await db.importItemJob.findFirstOrThrow({
        where: { batchJobId: failedA.id, sourceUid: sourceX.sourceUid },
      }),
    ).toMatchObject({
      status: 'QUEUED',
      sourceRef: {
        fileKey: sourceX.fileKey,
        checksum: sourceX.checksum,
      },
    });
    expect(
      (await claim(202)).filter((row) => row.batchJobId === failedA.id),
    ).toHaveLength(202);
    await finish(failedA.id);
  }, 60_000);
});
