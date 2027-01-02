import { Inject, Injectable, Optional } from '@nestjs/common';
import { UserQueryService } from '@/api/user/user-query.service';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import { PrismaService } from '@/prisma/prisma.service';
import { unlinkActivePlanLinksForHiddenActivities } from '@/api/plan/persistence/plan-activity-link.repository';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { prismaModel, type PrismaClientSlice } from '@/prisma/prisma-db';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import {
  type ImportSourceKind,
  type ImportBatchJobStatus,
  ImportItemJobStatus,
  Prisma,
} from '@prisma/client';
import {
  assertImportPublicationAuthorized,
  IMPORT_PUBLICATION_AUTHORIZATION,
  type ImportPublicationAuthorizationExtension,
} from '../import-publication-authorization';
import {
  asImportJsonRecord,
  IMPORT_ACTIVITY_START_IN_FUTURE,
  IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
  type ImportJsonRecord,
} from '../import-item-job.types';

export type RejectFutureActivitiesResult = {
  rejectedItemCount: number;
  failedActivityCount: number;
  softDeletedActivityCount: number;
};

const SOURCE_OBJECT_REVISION_SELECT =
  Prisma.validator<Prisma.ImportSourceObjectSelect>()({
    id: true,
    sourceUid: true,
    importRevision: true,
    importRevokedAt: true,
    completedImportRevision: true,
    importRequest: true,
    provider: true,
    accountRef: true,
  });

const SOURCE_OBJECT_PUBLICATION_SELECT =
  Prisma.validator<Prisma.ImportSourceObjectSelect>()({
    id: true,
    userId: true,
    sourceKind: true,
    provider: true,
    accountRef: true,
    externalId: true,
    sourceUid: true,
    objectType: true,
    fileName: true,
    fileKey: true,
    rawStorageKey: true,
    rawChecksum: true,
    metadata: true,
    timelineTitle: true,
    timelineStartTime: true,
    importRevision: true,
    completedImportRevision: true,
    importRevokedAt: true,
    importRequest: true,
    discoveredAt: true,
    sourceUpdatedAt: true,
    createdAt: true,
    updatedAt: true,
    originSyncRequestId: true,
    resolvedAt: true,
    resolutionStatus: true,
    resolutionReason: true,
    resolvedActivityId: true,
    lastSeenAt: true,
    originProvider: true,
    suggestedProvider: true,
  });

const ACTIVE_REVISION_STATUSES = [
  'QUEUED',
  'NORMALIZING',
  'DEDUPING',
  'MATERIALIZING',
  'PARQUET_BUILDING',
  'ANALYZING',
  'FAILED',
] as const;

type PrismaUniqueConstraintError = {
  code?: unknown;
  meta?: { target?: unknown };
};

function isBatchJobIdUniqueConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const prismaError = error as PrismaUniqueConstraintError;
  if (prismaError.code !== 'P2002') return false;

  const target = prismaError.meta?.target;
  const fields = (Array.isArray(target) ? target : [target])
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.toLowerCase());
  return fields.some(
    (field) =>
      field === 'batchjobid' ||
      field === 'batch_job_id' ||
      field.endsWith('_batchjobid_key') ||
      field.endsWith('_batch_job_id_key'),
  );
}

function summarizeBatchStatus(args: {
  totalCount: number;
  successCount: number;
  failedCount: number;
  skippedCount: number;
}): ImportBatchJobStatus {
  // item job 是异步完成的，批次状态由三类终态计数汇总得到。
  const completedCount =
    args.successCount + args.failedCount + args.skippedCount;
  if (completedCount < args.totalCount) return 'RUNNING';
  if (args.failedCount > 0 && args.successCount > 0) return 'PARTIAL_FAILED';
  if (args.failedCount > 0 && args.successCount === 0) return 'FAILED';
  return 'COMPLETED';
}

@Injectable()
export class ImportingJobRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserQueryService,
    private readonly connections: ExternalProviderConnectionService,
    @Optional()
    @Inject(IMPORT_PUBLICATION_AUTHORIZATION)
    private readonly publicationAuthorization?: ImportPublicationAuthorizationExtension,
  ) {}

  /** Serialize discovery and completion for each stable source identity. */
  async withSourceLocks<T>(
    identity: {
      userId: string;
      sourceKind: ImportSourceKind;
      sourceUids: string[];
    },
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    transaction?: Prisma.TransactionClient,
  ): Promise<T> {
    const run = async (tx: Prisma.TransactionClient) => {
      // Keep the same deterministic lock order in one database round trip.
      const keys = [...new Set(identity.sourceUids)]
        .sort()
        .map((uid) =>
          JSON.stringify([identity.userId, identity.sourceKind, uid]),
        );
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(key, 0))
        FROM unnest(${keys}::text[]) AS locks(key)`;
      return work(tx);
    };
    return transaction
      ? run(transaction)
      : withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 15_000 }),
        );
  }

  /** Terminal work and a pending newer discovery commit under the same source lock. */
  async finishRevisionedItem(
    args: {
      id: string;
      lockToken: string;
      data: Prisma.ImportItemJobUncheckedUpdateInput;
    },
    transaction?: Prisma.TransactionClient,
  ) {
    const db = transaction ?? this.prisma;
    const identity = await db.importItemJob.findUnique({
      where: { id: args.id },
      select: {
        userId: true,
        sourceKind: true,
        sourceUid: true,
        sourceObject: { select: { sourceUid: true } },
      },
    });
    if (!identity) throw new Error('IMPORT_ITEM_NOT_FOUND');
    return this.withSourceLocks(
      { ...identity, sourceUids: [identity.sourceObject.sourceUid] },
      async (tx) => {
        const item = await tx.importItemJob.findFirst({
          where: { id: args.id, lockToken: args.lockToken },
          include: {
            sourceObject: { select: SOURCE_OBJECT_REVISION_SELECT },
          },
        });
        if (!item) throw new Error('IMPORT_ITEM_LEASE_LOST');
        const source = item.sourceObject;
        const changed =
          source?.importRevision &&
          source.importRevision !== item.sourceRevision;
        const others = await tx.importItemJob.count({
          where: {
            sourceObjectId: source.id,
            id: { not: item.id },
            status: { in: [...ACTIVE_REVISION_STATUSES] },
          },
        });
        let successorItemId: string | undefined;
        if (
          changed &&
          !source.importRevokedAt &&
          source.completedImportRevision !== source.importRevision &&
          others === 0
        ) {
          const batch = await tx.importBatchJob.create({
            data: {
              userId: item.userId,
              sourceKind: item.sourceKind,
              status: 'QUEUED',
              totalCount: 1,
              requestContext: {
                source: 'source_revision_handoff',
                previousBatchJobId: item.batchJobId,
              },
            },
          });
          const successor = await tx.importItemJob.create({
            data: {
              userId: item.userId,
              sourceKind: item.sourceKind,
              sourceUid: source.sourceUid,
              sourceObjectId: item.sourceObjectId,
              sourceRevision: source.importRevision,
              batchJobId: batch.id,
              position: 0,
              sourceRef: source.importRequest ?? undefined,
              status: 'QUEUED',
            },
          });
          successorItemId = successor.id;
        }
        const result = await tx.importItemJob.updateMany({
          where: { id: item.id, lockToken: args.lockToken },
          data:
            changed && args.data.status !== 'DONE'
              ? {
                  status: 'SKIPPED',
                  outcome: 'SUPERSEDED',
                  completedAt: new Date(),
                  lockToken: null,
                  leaseExpiresAt: null,
                }
              : args.data,
        });
        if (result.count !== 1) throw new Error('IMPORT_ITEM_LEASE_LOST');
        if (
          !changed &&
          !source.importRevokedAt &&
          source.importRevision &&
          args.data.status === 'DONE'
        ) {
          const pendingRevision = await tx.importItemJob.count({
            where: {
              sourceObjectId: source.id,
              batchJobId: item.batchJobId,
              sourceRevision: item.sourceRevision,
              id: { not: item.id },
              NOT: {
                OR: [
                  { status: 'DONE' },
                  { status: 'SKIPPED', lastErrorCode: 'spawned_child_items' },
                ],
              },
            },
          });
          if (pendingRevision === 0)
            await tx.importSourceObject.update({
              where: { id: source.id },
              data: { completedImportRevision: source.importRevision },
            });
        }
        const status =
          changed && args.data.status !== 'DONE'
            ? 'SKIPPED'
            : typeof args.data.status === 'string'
              ? args.data.status
              : args.data.status?.set;
        if (status === 'DONE' || status === 'SKIPPED' || status === 'DEAD') {
          await this.refreshBatchProgress(item.batchJobId, tx, status);
        }
        return { requeued: Boolean(changed), successorItemId };
      },
      transaction,
    );
  }

  /** Publish only while this lease still owns the current, visible source input. */
  async withCurrentImport<T>(
    args: { itemJobId: string; userId: string; lockToken: string },
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    transaction?: Prisma.TransactionClient,
  ): Promise<T> {
    const db = transaction ?? this.prisma;
    const identity = await db.importItemJob.findUnique({
      where: { id: args.itemJobId },
      select: {
        userId: true,
        sourceKind: true,
        sourceObject: { select: { sourceUid: true } },
      },
    });
    if (!identity || identity.userId !== args.userId)
      throw new Error('IMPORT_ITEM_LEASE_LOST');
    return this.withSourceLocks(
      {
        userId: args.userId,
        sourceKind: identity.sourceKind,
        sourceUids: [identity.sourceObject.sourceUid],
      },
      async (tx) => {
        const item = await tx.importItemJob.findFirst({
          where: {
            id: args.itemJobId,
            userId: args.userId,
            lockToken: args.lockToken,
            leaseExpiresAt: { gt: new Date() },
            status: { in: [...ACTIVE_REVISION_STATUSES] },
          },
          include: {
            sourceObject: { select: SOURCE_OBJECT_PUBLICATION_SELECT },
          },
        });
        if (!item) throw new Error('IMPORT_ITEM_LEASE_LOST');
        if (item.sourceObject.importRevokedAt)
          throw new Error('IMPORT_SOURCE_REVOKED');
        if (
          item.sourceObject.importRevision &&
          item.sourceObject.importRevision !== item.sourceRevision
        )
          throw new Error('IMPORT_SOURCE_REVISION_CHANGED');
        await assertImportPublicationAuthorized(
          tx,
          item,
          this.users,
          this.connections,
          this.publicationAuthorization,
        );
        // A Serializable withdrawal that started before this publication must retry.
        await tx.importSourceObject.update({
          where: { id: item.sourceObjectId },
          data: { updatedAt: new Date() },
        });
        return work(tx);
      },
      transaction,
    );
  }

  batchJobs(tx?: PrismaClientSlice<'importBatchJob'>) {
    return prismaModel(this.prisma, tx).importBatchJob;
  }

  itemJobs(tx?: PrismaClientSlice<'importItemJob'>) {
    return prismaModel(this.prisma, tx).importItemJob;
  }

  sourceObjects(tx?: PrismaClientSlice<'importSourceObject'>) {
    return prismaModel(this.prisma, tx).importSourceObject;
  }

  postProcessJobs(tx?: PrismaClientSlice<'userPostProcessJob'>) {
    return prismaModel(this.prisma, tx).userPostProcessJob;
  }

  /**
   * Prisma upsert 在两个 worker 同时创建同一 batch job 时仍可能竞争。
   * 唯一约束决定胜者；败者只在确认冲突字段后回读同一行并视为成功。
   */
  async ensurePostProcessJob(
    options: {
      batchJobId: string;
      create: Prisma.UserPostProcessJobUncheckedCreateInput;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const jobs = this.postProcessJobs(tx);
    try {
      return await jobs.upsert({
        where: { batchJobId: options.batchJobId },
        update: {},
        create: options.create,
      });
    } catch (error) {
      // A statement failure aborts a PostgreSQL transaction; let its owner retry.
      if (tx || !isBatchJobIdUniqueConflict(error)) throw error;

      const concurrentJob = await jobs.findUnique({
        where: { batchJobId: options.batchJobId },
      });
      if (!concurrentJob) throw error;
      return concurrentJob;
    }
  }
  /** Ensure one postprocess job after terminal item publication. */
  async createPostProcessJob(
    batchJobId: string,
    tx?: Prisma.TransactionClient,
  ) {
    if (!tx)
      return this.prisma.$transaction(
        (transaction) => this.createPostProcessJob(batchJobId, transaction),
        { timeout: 15_000 },
      );
    await this.lockBatch(batchJobId, tx);
    // Read committed terminal item counts and correctness replay candidates.
    const batch = await this.batchJobs(tx).findUnique({
      where: { id: batchJobId },
      include: {
        items: {
          where: {
            activityId: { not: null },
            analysisRequired: true,
            status: ImportItemJobStatus.DONE,
          },
          select: {
            activity: { select: { sportType: true, startTime: true } },
          },
        },
      },
    });
    if (!batch) throw new Error(`Import batch not found: ${batchJobId}`);

    if (asImportJsonRecord(batch.summary).archiveScanInProgress === true)
      throw new Error('ARCHIVE_SCAN_IN_PROGRESS');

    // 获取请求上下文
    const requestContext = (batch.requestContext ?? {}) as Record<
      string,
      unknown
    >;

    const forcedCandidates = Array.isArray(
      requestContext.globalRefreshCandidates,
    )
      ? (requestContext.globalRefreshCandidates as Array<{
          sportType?: string | null;
          startTime?: Date | string | null;
        }>)
      : [];
    const correctnessCandidates = [
      ...batch.items.map((item) => ({
        sportType: item.activity?.sportType,
        startTime: item.activity?.startTime,
      })),
      ...forcedCandidates,
    ]
      .map((candidate) => ({
        sportType: candidate.sportType,
        startTime:
          candidate.startTime instanceof Date
            ? candidate.startTime
            : candidate.startTime
              ? new Date(candidate.startTime)
              : null,
      }))
      .filter(
        (
          candidate,
        ): candidate is {
          sportType: string | null | undefined;
          startTime: Date;
        } =>
          candidate.startTime instanceof Date &&
          Number.isFinite(candidate.startTime.getTime()),
      )
      .sort(
        (left, right) => left.startTime.getTime() - right.startTime.getTime(),
      );
    const sportTypes = Array.from(
      new Set(
        correctnessCandidates
          .map((candidate) => candidate.sportType)
          .filter((value): value is string => Boolean(value)),
      ),
    );

    const job = await this.ensurePostProcessJob(
      {
        batchJobId: batch.id,
        create: {
          userId: batch.userId,
          batchJobId: batch.id,
          status: 'PENDING',
          recomputeFrom: correctnessCandidates[0]?.startTime,
          recomputeTo: correctnessCandidates.at(-1)?.startTime,
          affectedSportTypes: sportTypes as Prisma.InputJsonValue,
          summary: {
            batchStatus: batch.status,
            totalCount: batch.totalCount,
            successCount: batch.successCount,
            failedCount: batch.failedCount,
            skippedCount: batch.skippedCount,
            correctnessReplayActivityCount: correctnessCandidates.length,
          } as Prisma.InputJsonValue,
        } satisfies Prisma.UserPostProcessJobUncheckedCreateInput,
      },
      tx,
    );

    if (job.status !== 'COMPLETED' && job.status !== 'DEAD') {
      await this.batchJobs(tx).update({
        where: { id: batch.id },
        data: { status: 'POST_PROCESSING' },
      });
    }

    return job;
  }
  async recoverFinishedBatches() {
    return this.prisma.$transaction(
      async (tx) => {
        const batches = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT b.id
          FROM t_import_batch_job b
          WHERE b.status IN ('QUEUED', 'RUNNING')
            AND b.summary->'archiveScanInProgress' IS DISTINCT FROM 'true'::jsonb
            AND (SELECT COUNT(*) FROM t_import_item_job i
              WHERE i.batch_job_id = b.id) >= GREATEST(b.total_count, 1)
            AND NOT EXISTS (
              SELECT 1 FROM t_import_item_job i
              WHERE i.batch_job_id = b.id
                AND i.status NOT IN ('DONE', 'SKIPPED', 'DEAD')
            )
          ORDER BY b.created_at, b.id
          LIMIT 50
          FOR UPDATE OF b SKIP LOCKED
        `;
        for (const batch of batches) {
          await this.refreshBatchProgress(batch.id, tx);
        }
        return batches.length;
      },
      { timeout: 15_000 },
    );
  }

  async lockBatch(batchJobId: string, tx: Prisma.TransactionClient) {
    await tx.$queryRaw`SELECT id FROM t_import_batch_job
      WHERE id = ${batchJobId} FOR UPDATE`;
  }

  async rejectFutureActivities(args: {
    jobId: string;
    batchJobId: string;
    userId: string;
    lockToken?: string;
    cutoff: Date;
  }): Promise<RejectFutureActivitiesResult> {
    const emptyResult: RejectFutureActivitiesResult = {
      rejectedItemCount: 0,
      failedActivityCount: 0,
      softDeletedActivityCount: 0,
    };
    const futureItems = {
      batchJobId: args.batchJobId,
      userId: args.userId,
      status: 'DONE',
      activity: { userId: args.userId, startTime: { gt: args.cutoff } },
    } satisfies Prisma.ImportItemJobWhereInput;
    const hasFutureItem = await this.itemJobs().findFirst({
      where: futureItems,
      select: { id: true },
    });
    if (!hasFutureItem) return emptyResult;

    return this.prisma.$transaction(async (tx) => {
      await lockFitnessUser(tx, args.userId);
      await this.lockBatch(args.batchJobId, tx);
      const lease = await tx.$queryRaw<
        Array<{ id: string; summary: Prisma.JsonValue | null }>
      >`
        SELECT id, summary FROM t_user_post_process_job
        WHERE id = ${args.jobId} AND batch_job_id = ${args.batchJobId}
          AND user_id = ${args.userId} AND status = 'RUNNING'
          ${args.lockToken ? Prisma.sql`AND lock_token = ${args.lockToken}` : Prisma.empty}
        FOR UPDATE
      `;
      if (!lease.length) {
        throw new Error(`User post-process lease lost: ${args.jobId}`);
      }

      const rejected = await this.itemJobs(tx).findMany({
        where: futureItems,
        select: {
          id: true,
          sourceObjectId: true,
          activity: { select: { id: true } },
        },
      });
      if (!rejected.length) return emptyResult;

      const rejectedItemIds = rejected.map((item) => item.id);
      const rejectedSourceObjectIds = Array.from(
        new Set(rejected.map((item) => item.sourceObjectId)),
      );
      const candidateActivityIds = Array.from(
        new Set(
          rejected.flatMap((item) => (item.activity ? [item.activity.id] : [])),
        ),
      );
      const now = new Date();

      await this.itemJobs(tx).updateMany({
        where: { id: { in: rejectedItemIds }, status: 'DONE' },
        data: {
          status: 'DEAD',
          outcome: 'REJECTED',
          lastErrorCode: IMPORT_ACTIVITY_START_IN_FUTURE,
          lastError: IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
        },
      });

      let failedActivityCount = 0;
      let softDeletedActivityCount = 0;
      if (candidateActivityIds.length > 0) {
        const failed = await tx.activity.updateMany({
          where: {
            userId: args.userId,
            startTime: { gt: args.cutoff },
            id: { in: candidateActivityIds },
            processingStatus: { not: 'READY' },
            readyAt: null,
          },
          data: {
            processingStatus: 'FAILED',
            processingUpdatedAt: now,
            readyAt: null,
          },
        });
        failedActivityCount = failed.count;

        // Soft-delete only newly-created non-READY orphan activities that have
        // no remaining non-rejected import items or other active sources.
        const softDeleted = await tx.activity.updateMany({
          where: {
            userId: args.userId,
            startTime: { gt: args.cutoff },
            id: { in: candidateActivityIds },
            state: 1,
            processingStatus: { not: 'READY' },
            readyAt: null,
            importItemJobs: {
              none: {
                id: { notIn: rejectedItemIds },
                status: { notIn: ['DEAD', 'SKIPPED'] },
              },
            },
            activitySources: {
              none: {
                isActive: true,
                OR: [
                  { sourceObjectId: null },
                  { sourceObjectId: { notIn: rejectedSourceObjectIds } },
                ],
              },
            },
          },
          data: {
            state: 0,
          },
        });
        softDeletedActivityCount = softDeleted.count;
        if (softDeletedActivityCount > 0) {
          await unlinkActivePlanLinksForHiddenActivities(
            tx,
            candidateActivityIds,
            now,
            { onlyStateZero: true },
          );
        }
      }

      const refreshedBatch = await this.refreshBatchProgress(
        args.batchJobId,
        tx,
      );
      const existingSummary = asImportJsonRecord(lease[0]?.summary);
      const refreshedSummary: ImportJsonRecord = {
        ...existingSummary,
        batchStatus: summarizeBatchStatus({
          totalCount: refreshedBatch.totalCount,
          successCount: refreshedBatch.successCount,
          failedCount: refreshedBatch.failedCount,
          skippedCount: refreshedBatch.skippedCount,
        }),
        totalCount: refreshedBatch.totalCount,
        successCount: refreshedBatch.successCount,
        failedCount: refreshedBatch.failedCount,
        skippedCount: refreshedBatch.skippedCount,
        ...(existingSummary.correctnessReplayActivityCount !== undefined
          ? {
              correctnessReplayActivityCount: await this.itemJobs(tx).count({
                where: {
                  batchJobId: args.batchJobId,
                  activityId: { not: null },
                  analysisRequired: true,
                  status: ImportItemJobStatus.DONE,
                },
              }),
            }
          : {}),
      };
      await this.postProcessJobs(tx).update({
        where: { id: args.jobId },
        data: { summary: refreshedSummary as Prisma.InputJsonValue },
      });

      return {
        rejectedItemCount: rejected.length,
        failedActivityCount,
        softDeletedActivityCount,
      };
    });
  }

  /** Supply a delta only in the transaction that won the item's lease fence. */
  async refreshBatchProgress(
    batchJobId: string,
    tx?: Prisma.TransactionClient,
    completed?: 'DONE' | 'SKIPPED' | 'DEAD',
  ) {
    if (!tx) {
      return this.prisma.$transaction(
        (transaction) => this.refreshBatchProgress(batchJobId, transaction),
        { timeout: 15_000 },
      );
    }
    // Serialize count publication with terminal item writes and job creation.
    await this.lockBatch(batchJobId, tx);
    const batch = await this.batchJobs(tx).findUnique({
      where: { id: batchJobId },
      select: {
        id: true,
        userId: true,
        status: true,
        totalCount: true,
        successCount: true,
        skippedCount: true,
        failedCount: true,
        summary: true,
        startedAt: true,
        completedAt: true,
        postProcessJobs: { select: { status: true }, take: 1 },
      },
    });
    if (!batch) throw new Error(`Import batch not found: ${batchJobId}`);
    if (batch.status === 'CANCELLED') {
      return batch;
    }

    // Probe the (batchJobId, status) index instead of counting every item.
    // Do not rely on the cached totals to detect closure after a restart.
    if (completed && !batch.postProcessJobs?.length) {
      const active = await this.itemJobs(tx).findFirst({
        where: { batchJobId, status: { in: [...ACTIVE_REVISION_STATUSES] } },
        select: { status: true },
        orderBy: { status: 'asc' },
      });
      if (active) {
        return this.batchJobs(tx).update({
          where: { id: batchJobId },
          data: {
            status: 'RUNNING',
            startedAt: batch.startedAt ?? new Date(),
            successCount: batch.successCount + Number(completed === 'DONE'),
            skippedCount: batch.skippedCount + Number(completed === 'SKIPPED'),
            failedCount: batch.failedCount + Number(completed === 'DEAD'),
          },
        });
      }
    }

    const statuses = await this.itemJobs(tx).groupBy({
      by: ['status'],
      where: { batchJobId },
      _count: { _all: true },
    });
    const actualTotalCount = statuses.reduce(
      (total, row) => total + row._count._all,
      0,
    );

    const countOf = (status: ImportItemJobStatus) =>
      statuses.find((row) => row.status === status)?._count._all ?? 0;

    const successCount = countOf('DONE');
    // FAILED 仍在指数退避重试，不是终态；只有 DEAD 才计入批次失败数。
    const failedCount = countOf('DEAD');
    const skippedCount = countOf('SKIPPED');
    // Items are registered while workers are already consuming the batch.
    // Never shrink the declared count to the few items registered so far:
    // doing so can start post-processing before the remaining files exist.
    const totalCount = Math.max(batch.totalCount, actualTotalCount);
    const counts = { totalCount, successCount, failedCount, skippedCount };
    const scan = asImportJsonRecord(batch.summary).archiveScanInProgress;
    const postProcess = batch.postProcessJobs?.[0];
    // Sealed 0-item batches have nothing to post-process; keep terminal COMPLETED.
    if (totalCount === 0 && scan !== true) {
      if (batch.status === 'COMPLETED') {
        return batch;
      }
      return this.batchJobs(tx).update({
        where: { id: batchJobId },
        data: {
          ...counts,
          status: 'COMPLETED',
          completedAt: batch.completedAt ?? new Date(),
        },
      });
    }
    // A worker's final refresh can follow the one that already closed this scan.
    if (scan === false && postProcess && postProcess.status !== 'DEAD') {
      return this.batchJobs(tx).update({
        where: { id: batchJobId },
        data: counts,
      });
    }
    const postProcessDead = postProcess?.status === 'DEAD';
    const nextStatus =
      scan === true
        ? 'RUNNING'
        : postProcessDead
          ? successCount > 0
            ? 'PARTIAL_FAILED'
            : 'FAILED'
          : summarizeBatchStatus(counts);
    const isTerminal =
      nextStatus === 'COMPLETED' ||
      nextStatus === 'PARTIAL_FAILED' ||
      nextStatus === 'FAILED';

    const updated = await this.batchJobs(tx).update({
      where: { id: batchJobId },
      data: {
        ...counts,
        status: nextStatus,
        startedAt:
          nextStatus === 'RUNNING'
            ? (batch.startedAt ?? new Date())
            : batch.startedAt,
        completedAt: isTerminal
          ? postProcessDead && batch.completedAt
            ? batch.completedAt
            : new Date()
          : null,
      },
    });

    if (isTerminal && !postProcessDead) {
      await this.createPostProcessJob(batchJobId, tx);
    }

    return updated;
  }
}
