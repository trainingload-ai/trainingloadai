import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  ExternalArchiveRegistrationError,
  ImportBatchService,
} from '../import-batch.service';
import { ImportingJobService } from '../importing-job.service';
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
  const batches = new ImportBatchService(
    db as never,
    {} as never,
    { t: (key: string) => key } as never,
    jobs,
    { users: () => db.t_user } as never,
    new ExternalActivitySourceRouter(db as never, jobs),
  );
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
    await db.$connect();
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
    await db.$disconnect();
  });

  it('registers 2,500 archive files on real PostgreSQL with zero P2028 and 1 redacted summary event', async () => {
    const batch = await batches.createExternalArchiveImportBatch({
      userId,
      sourceKind: 'FILE',
      requestContext: { source: 'archive_pg_2500' },
      summary: { stage: 'SCANNING' },
    });

    const files = Array.from({ length: 2500 }, (_, index) => ({
      sourceUid: `archive:${userId}:bulk-${index}`,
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
      runningSummary: { stage: 'IMPORTING', queuedCount: 2500 },
    });

    expect(result.status).toBe('RUNNING');
    expect(result.totalCount).toBe(2500);
    expect((result.summary as Record<string, unknown>).stage).toBe('IMPORTING');

    const [sourceCount, itemCount, eventLogs] = await Promise.all([
      db.importSourceObject.count({
        where: { userId, sourceUid: { startsWith: `archive:${userId}:bulk-` } },
      }),
      db.importItemJob.count({ where: { batchJobId: batch.id } }),
      db.importEventLog.findMany({ where: { batchJobId: batch.id } }),
    ]);

    expect(sourceCount).toBe(2500);
    expect(itemCount).toBe(2500);
    expect(eventLogs).toHaveLength(1);
    const serializedLog = JSON.stringify(eventLogs);
    expect(serializedLog).not.toContain('13800138000');
    expect(serializedLog).not.toContain('alice.runner@example.com');

    // Mark batch completed so subsequent tests have an isolated active batch.
    await db.importBatchJob.update({
      where: { id: batch.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await db.importItemJob.updateMany({
      where: { batchJobId: batch.id },
      data: { status: 'DONE', completedAt: new Date() },
    });
  }, 60_000);

  it('isolates consumers and batch recovery during REGISTERING, recovers cleanly after chunk-2 interruption, and relocates derived position collisions', async () => {
    const batch = await db.importBatchJob.create({
      data: {
        userId,
        sourceKind: 'FILE',
        status: 'RUNNING',
        totalCount: 0,
        requestContext: { source: 'archive_pg_recovery' },
        summary: { stage: 'SCANNING' },
      },
    });

    const files = Array.from({ length: 202 }, (_, index) => ({
      sourceUid: `archive:${userId}:rec-${index}`,
      externalId: `rec-${index}`,
      fileName: `rec-${index}.fit`,
      fileKey: `2026/12/21/rec-${randomUUID()}.fit`,
      checksum: `checksum-rec-${index}`,
      size: 1024,
      archivePath: `DI_CONNECT/rec-${index}.fit`,
      objectType: 'third_party_activity_file' as const,
    }));

    // Simulate interruption on chunk 2 by wrapping $transaction once.
    const originalTx = db.$transaction.bind(db);
    let chunkTxSeen = 0;
    (db as unknown as { $transaction: typeof db.$transaction }).$transaction = (
      async (arg: any, options?: any) => {
        if (options?.timeout === 30_000) {
          chunkTxSeen += 1;
          if (chunkTxSeen === 2) {
            throw Object.assign(new Error('Transaction not found'), {
              code: 'P2028',
            });
          }
        }
        return originalTx(arg, options);
      }
    ) as typeof db.$transaction;

    let caught: unknown;
    try {
      await batches.registerExternalArchiveFiles({
        batchJobId: batch.id,
        userId,
        sourceKind: 'FILE',
        provider: 'intervals_icu',
        files,
        completedRequestContext: { archive: { stage: 'COMPLETED' } },
        emptySummary: { stage: 'COMPLETED' },
        runningSummary: { stage: 'IMPORTING' },
      });
    } catch (error) {
      caught = error;
    } finally {
      (db as unknown as { $transaction: typeof db.$transaction }).$transaction =
        originalTx;
    }

    expect(caught).toBeInstanceOf(ExternalArchiveRegistrationError);
    const regError = caught as ExternalArchiveRegistrationError;
    expect(regError.code).toBe('P2028');
    expect(regError.committedFileKeys).toHaveLength(200);

    // Real DB reference check distinguishes committed 200 keys vs uncommitted 2 keys.
    const referenced = await batches.findReferencedStorageKeys({
      userId,
      fileKeys: files.map((f) => f.fileKey),
    });
    expect(referenced).toHaveLength(200);
    expect(referenced).not.toContain(files[200]!.fileKey);
    expect(referenced).not.toContain(files[201]!.fileKey);

    // While batch remains in REGISTERING barrier, consumer claimBatch cannot claim any item.
    const claimedDuringRegistering = await (
      worker as unknown as { claimBatch(limit: number): Promise<Array<{ batchJobId: string }>> }
    ).claimBatch(50);
    expect(
      claimedDuringRegistering.filter((row) => row.batchJobId === batch.id),
    ).toHaveLength(0);

    // Nor can recoverFinishedBatches close it.
    expect(await jobs.recoverFinishedBatches()).toBe(0);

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

    // Empty replay must NOT zero out existing 202 items.
    const afterEmptyReplay = await batches.registerExternalArchiveFiles({
      batchJobId: batch.id,
      userId,
      sourceKind: 'FILE',
      provider: 'intervals_icu',
      files: [],
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });
    expect(afterEmptyReplay.totalCount).toBeGreaterThanOrEqual(202);
    expect(afterEmptyReplay.status).toBe('RUNNING');

    // Retry full 202-file registration: first 200 are idempotent, files 201 & 202 relocate cleanly.
    const recovered = await batches.registerExternalArchiveFiles({
      batchJobId: batch.id,
      userId,
      sourceKind: 'FILE',
      provider: 'intervals_icu',
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });
    expect(recovered.status).toBe('RUNNING');
    expect((recovered.summary as Record<string, unknown>).stage).toBe('IMPORTING');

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
    const claimedAfterRelease = await (
      worker as unknown as { claimBatch(limit: number): Promise<Array<{ batchJobId: string }>> }
    ).claimBatch(10);
    expect(
      claimedAfterRelease.filter((row) => row.batchJobId === batch.id).length,
    ).toBeGreaterThan(0);

    // Terminal replay protection: mark POST_PROCESSING and verify replay does not regress it.
    await db.importBatchJob.update({
      where: { id: batch.id },
      data: { status: 'POST_PROCESSING' },
    });
    const replayedTerminal = await batches.registerExternalArchiveFiles({
      batchJobId: batch.id,
      userId,
      sourceKind: 'FILE',
      provider: 'intervals_icu',
      files,
      completedRequestContext: { archive: { stage: 'COMPLETED' } },
      emptySummary: { stage: 'COMPLETED' },
      runningSummary: { stage: 'IMPORTING' },
    });
    expect(replayedTerminal.status).toBe('POST_PROCESSING');

    // Clean up active items so subsequent tests see clean queue.
    await db.importItemJob.updateMany({
      where: { batchJobId: batch.id },
      data: { status: 'DONE', completedAt: new Date() },
    });
    await db.importBatchJob.update({
      where: { id: batch.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
  }, 60_000);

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
  }, 30_000);
});
