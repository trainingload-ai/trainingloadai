import { OnEvent } from '@nestjs/event-emitter';
import { IMPORT_ITEM_WAKE_EVENT } from './importing.events';
import { acquireActivityWriteLock } from '@/prisma/activity-write-lock';
import { isHealthUserLockBusy } from '@/health-data/persistence/health-data.repository';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import { inheritedImportAuthorization } from './import-publication-authorization';
import { matchesIntervalsAuthorization } from '@/integrations/intervals-icu/intervals-icu-authorization';
import { ImportIdentityConflictError } from './import-identity-conflict.error';
import { mapTrackFileRequestError } from './track-file-request-error';
import { executeCanonicalDatasetCommit } from './canonical-dataset-commit';
import {
  Injectable,
  Inject,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { ImportingJobService } from './importing-job.service';
import type { ActivityDatasetRepair } from './activity-dataset-repair';
import { STORAGE_PORT, type StoragePort } from '@/storage/storage.port';
import {
  reportServerErrorSafely,
  SERVER_ERROR_REPORTER,
  type ServerErrorReporterPort,
} from '@/observability/server-error-reporter.port';
import {
  ActivityAnalyzeMode,
  ActivityService,
} from '@/api/activity/activity.service';
import { ActivityMapDerivationService } from '@/api/activity/activity-map-derivation.service';
import {
  IntervalsIcuApiError,
  IntervalsIcuClient,
} from '@/integrations/intervals-icu/intervals-icu.client';
import { IntervalsIcuCredentialService } from '@/integrations/intervals-icu/intervals-icu-credential.service';
import { ThirdPartyActivityService } from '@/sync/third-party-activity.service';
import {
  $Enums,
  Prisma,
  type Activity,
  type ImportItemJobStatus,
  type ImportPipelineStage,
  type ImportSourceKind,
} from '@prisma/client';
import type { CanonicalActivityPayload } from './canonical-activity.types';
import {
  CanonicalActivityMaterializer,
  type CanonicalDatasetCommitToken,
} from './canonical-activity.materializer';
import { ThirdPartyActivityProjectorService } from './third-party-activity-projector.service';
import { ImportBatchService } from './import-batch.service';
import {
  importErrorId,
  importLogCode,
  importLogId,
  importReportError,
} from './import-log-id';
import { RemoteActivityFileService } from './remote-activity-file.service';
import { ExternalActivityMirrorService } from './external-activity-mirror.service';
import { ExternalActivitySourceRouter } from './external-activity-source-router.service';
import { getExternalActivityOriginRoutingExtension } from './external-activity-origin-routing.port';
import {
  asImportItemSourceRef,
  asImportJsonRecordOrUndefined,
  asImportSourceObjectMeta,
  IMPORT_ACTIVITY_START_IN_FUTURE,
  IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
  importJsonValue,
  MAX_FUTURE_ACTIVITY_START_MS,
  pickImportField,
  readImportString,
  type ImportItemJobStatusExtra,
  type ImportItemJobWithSource,
  type ImportItemJobWithSourceObject,
  type ImportItemSourceRef,
  type ImportJobJsonFields,
  type ImportJsonRecord,
} from './import-item-job.types';
import {
  startWorkerPolling,
  WorkerDrainProgress,
} from '@/workers/worker-drain-progress';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import type { FileType } from 'trackswap';
import { SourceAdapterRegistry } from './source-adapters/source-adapter.registry';
import type {
  FileNormalizeInput,
  ExternalFileNormalizeInput,
  SourceNormalizeInput,
} from './source-adapters/source-adapter.interface';
import { ActivityWeatherService } from '@/weather/activity-weather.service';
import {
  IMPORT_ITEM_EXTENSION,
  ImportSourceDataUnavailableError,
  ImportSourceFetchError,
  type ImportItemExtension,
} from './import-item-provider.port';

const IMPORT_SOURCE_KIND_VALUES = new Set<string>(
  Object.values($Enums.ImportSourceKind),
);
// Prisma binds Dates as timestamptz; import job columns store UTC without a timezone.
const IMPORT_ITEM_NOW_SQL = "($1::timestamptz AT TIME ZONE 'UTC')";

function asImportSourceKind(value: string): ImportSourceKind {
  if (!IMPORT_SOURCE_KIND_VALUES.has(value)) {
    throw new Error(`Unknown import source kind: ${value}`);
  }
  return value as ImportSourceKind;
}

function parseActivityStartTimeMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export const HEALTH_LOCK_BUSY_MAX_WAIT_MS = 20 * 60_000;

const CLAIM_PRIORITY_TIER_SQL = `CASE
  WHEN b.request_context->>'source' = 'garmin_history'
    OR b.request_context->'archive' IS NOT NULL
    OR b.summary->'archiveScanInProgress' IS NOT NULL
  THEN 1
  ELSE 0
END`;

const CLAIMABLE_ITEM_PREDICATE_SQL = `(
  (j.status IN ('QUEUED','FAILED') AND j.available_at <= ${IMPORT_ITEM_NOW_SQL})
  OR (
    j.status IN ('NORMALIZING','DEDUPING','MATERIALIZING','PARQUET_BUILDING','ANALYZING')
    AND (j.lease_expires_at IS NULL OR j.lease_expires_at <= ${IMPORT_ITEM_NOW_SQL})
  )
)`;

const NO_ACTIVE_USER_ITEM_SQL = `NOT EXISTS (
  SELECT 1
  FROM t_import_item_job active
  WHERE active.user_id = j.user_id
    AND active.status IN ('NORMALIZING','DEDUPING','MATERIALIZING','PARQUET_BUILDING','ANALYZING')
    AND active.lease_expires_at IS NOT NULL
    AND active.lease_expires_at > ${IMPORT_ITEM_NOW_SQL}
)`;

/**
 * Statement 1 of claimBatch: materialize candidate users in strict priority
 * order and acquire per-user transaction-scoped advisory locks without joining
 * in the outer query, preventing planner re-ordering or excess lock calls.
 */
export const CLAIM_LOCK_USERS_SQL = `
WITH eligible AS (
  SELECT
    j.id,
    j.user_id,
    j.position,
    j.created_at,
    ${CLAIM_PRIORITY_TIER_SQL} AS priority_tier
  FROM t_import_item_job j
  JOIN t_import_batch_job b ON b.id = j.batch_job_id
  WHERE ${CLAIMABLE_ITEM_PREDICATE_SQL}
    AND ${NO_ACTIVE_USER_ITEM_SQL}
),
per_user AS (
  SELECT DISTINCT ON (user_id)
    id,
    user_id,
    priority_tier,
    position,
    created_at
  FROM eligible
  ORDER BY user_id, priority_tier ASC, position ASC, created_at ASC, id ASC
),
ordered_users AS MATERIALIZED (
  SELECT user_id
  FROM per_user
  ORDER BY priority_tier ASC, position ASC, created_at ASC, id ASC
)
SELECT user_id
FROM ordered_users
WHERE pg_try_advisory_xact_lock(
  hashtextextended('trainingload:import-item-claim:' || user_id, 0)
)
LIMIT $2;
`;

/**
 * Statement 2 of claimBatch (same transaction): executes under a fresh
 * READ COMMITTED snapshot taken AFTER Statement 1 holds each user's advisory
 * lock, re-verifying NO active item across all rows for each locked user before
 * locking and claiming the highest-priority item.
 */
export const CLAIM_LOCKED_USERS_ITEMS_SQL = `
WITH eligible AS (
  SELECT
    j.id,
    j.user_id,
    j.position,
    j.created_at,
    ${CLAIM_PRIORITY_TIER_SQL} AS priority_tier
  FROM t_import_item_job j
  JOIN t_import_batch_job b ON b.id = j.batch_job_id
  WHERE j.user_id = ANY($2::text[])
    AND ${CLAIMABLE_ITEM_PREDICATE_SQL}
    AND ${NO_ACTIVE_USER_ITEM_SQL}
),
chosen AS (
  SELECT DISTINCT ON (user_id)
    id
  FROM eligible
  ORDER BY user_id, priority_tier ASC, position ASC, created_at ASC, id ASC
),
picked AS (
  SELECT j.id
  FROM chosen c
  JOIN t_import_item_job j ON j.id = c.id
  WHERE ${CLAIMABLE_ITEM_PREDICATE_SQL}
  FOR UPDATE OF j SKIP LOCKED
)
UPDATE t_import_item_job j
SET status='NORMALIZING',
    started_at=COALESCE(j.started_at, ${IMPORT_ITEM_NOW_SQL}),
    lock_token=$3,
    lease_expires_at=($4::timestamptz AT TIME ZONE 'UTC'),
    source_revision=COALESCE(source_revision, CASE WHEN source_ref->>'kind'='canonical_payload'
      THEN 'legacy-unversioned-canonical' ELSE (SELECT import_revision FROM t_import_source_object s WHERE s.id=j.source_object_id) END),
    updated_at=${IMPORT_ITEM_NOW_SQL}
FROM picked
WHERE j.id = picked.id
RETURNING j.id, j.batch_job_id, j.user_id, j.source_object_id, j.source_kind, j.lock_token, j.source_revision, j.started_at;
`;

type ClaimedImportItemRow = {
  id: string;
  batch_job_id: string;
  user_id: string;
  source_object_id: string;
  source_kind: string;
  lock_token: string;
  source_revision: string | null;
  started_at?: Date | string | null;
};

/** claimBatch 原生 SQL 领到的一行。sourceKind 在映射时收成枚举。 */
type ClaimedImportItemJob = {
  id: string;
  batchJobId: string;
  userId: string;
  sourceObjectId: string;
  sourceKind: ImportSourceKind;
  lockToken?: string;
  sourceRevision?: string;
  startedAt?: Date;
};

function backoffMs(attempts: number) {
  const base = 30_000;
  const max = 30 * 60_000;
  const pow = Math.min(10, Math.max(0, attempts));
  return Math.min(max, base * Math.pow(2, pow));
}

@Injectable()
export class ImportItemWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImportItemWorkerService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private activeDrain: Promise<void> | null = null;
  private readonly activeLeaseTokens = new Map<string, string>();
  private readonly revisionedItems = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly activityService: ActivityService,
    private readonly activityMapDerivation: ActivityMapDerivationService,
    @Optional()
    @Inject(IMPORT_ITEM_EXTENSION)
    private readonly extension: ImportItemExtension | undefined,
    private readonly intervalsIcuClient: IntervalsIcuClient,
    private readonly intervalsIcuCredentials: IntervalsIcuCredentialService,
    private readonly thirdPartyActivityService: ThirdPartyActivityService,
    private readonly adapterRegistry: SourceAdapterRegistry,
    private readonly materializer: CanonicalActivityMaterializer,
    private readonly thirdPartyProjector: ThirdPartyActivityProjectorService,
    private readonly importBatchService: ImportBatchService,
    private readonly remoteActivityFiles: RemoteActivityFileService,
    private readonly externalConnections: ExternalProviderConnectionService,
    @Optional()
    private readonly activityWeather: ActivityWeatherService | undefined,
    private readonly importJobs: ImportingJobService,
    private readonly externalActivityMirrors: ExternalActivityMirrorService,
    private readonly externalActivityRouter: ExternalActivitySourceRouter,
    @Optional()
    @Inject(SERVER_ERROR_REPORTER)
    private readonly errorReporter?: ServerErrorReporterPort,
  ) {}

  /**
   * 是否启用导入项任务。
   * @returns 是否启用导入项任务。
   */
  private enabled() {
    return this.configService.get<boolean>('importItemWorker.enabled') ?? true;
  }

  /**
   * 初始化导入项任务。
   */
  onModuleInit() {
    if (this.timer || !this.enabled()) return;
    this.stopping = false;
    const pollMs =
      this.configService.get<number>('importItemWorker.pollMs') ?? 1000;
    this.timer = startWorkerPolling(this.logger, pollMs, () => this.drain());
  }

  @OnEvent(IMPORT_ITEM_WAKE_EVENT, { suppressErrors: true })
  handleImportItemWake() {
    if (this.stopping || !this.enabled()) return;
    void this.drain().catch(() => undefined);
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // The poller reports failures. Keep the database available until all jobs settle.
    await this.activeDrain?.catch(() => undefined);
  }

  private logImportPipelineEvent(args: {
    batchJobId?: string | null;
    itemJobId?: string | null;
    userId?: string | null;
    stage: ImportPipelineStage;
    message: string;
    data?: Record<string, unknown>;
    level?: 'INFO' | 'WARN' | 'ERROR';
  }) {
    const ctx = [
      `stage=${args.stage}`,
      args.batchJobId ? `batch=${args.batchJobId}` : null,
      args.itemJobId ? `item=${args.itemJobId}` : null,
      args.userId ? `user=${args.userId}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const dataSuffix =
      args.data != null && Object.keys(args.data).length > 0
        ? ` data=${JSON.stringify(args.data)}`
        : '';
    const line = `[导入项] ${ctx} ${args.message}${dataSuffix}`;
    switch (args.level ?? 'INFO') {
      case 'ERROR':
        this.logger.error(line);
        break;
      case 'WARN':
        this.logger.warn(line);
        break;
      default:
        this.logger.log(line);
    }
  }

  /**
   * 从数据库中获取待处理的导入项任务
   * @param batchSize 一次获取的任务数量
   * @returns 待处理的导入项任务列表
   */
  private async claimBatch(batchSize: number) {
    if (batchSize <= 0) return [];
    const now = new Date();
    const lockToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + this.itemLeaseMs());
    // Two-statement claim inside one short READ COMMITTED transaction:
    // 1) Materialize candidate users in strict priority order and acquire
    //    per-user advisory xact locks without joining in the outer query.
    // 2) Take a fresh post-lock snapshot to re-verify NOT EXISTS (active)
    //    across all rows for each locked user (preventing cross-row TOCTOU
    //    where PostgreSQL EPQ cannot recheck a sibling row), then claim the
    //    highest-priority eligible item per locked user.
    const runClaim = async (
      client: PrismaService | Prisma.TransactionClient,
    ): Promise<ClaimedImportItemRow[]> => {
      const lockedUsers = await client.$queryRawUnsafe<
        Array<{ user_id: string }>
      >(CLAIM_LOCK_USERS_SQL, now, batchSize);
      const lockedUserIds = lockedUsers.map((row) => row.user_id);
      if (!lockedUserIds.length) return [];
      const claimed = await client.$queryRawUnsafe<ClaimedImportItemRow[]>(
        CLAIM_LOCKED_USERS_ITEMS_SQL,
        now,
        lockedUserIds,
        lockToken,
        leaseExpiresAt,
      );
      const order = new Map<string, number>(
        lockedUserIds.map((userId, index) => [userId, index]),
      );
      return [...claimed].sort(
        (left, right) =>
          (order.get(left.user_id) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(right.user_id) ?? Number.MAX_SAFE_INTEGER),
      );
    };
    const rows =
      typeof this.prisma.$transaction === 'function'
        ? await this.prisma.$transaction((tx) => runClaim(tx), {
            timeout: 15_000,
          })
        : await runClaim(this.prisma);

    return rows.map(
      (row): ClaimedImportItemJob => ({
        id: row.id,
        batchJobId: row.batch_job_id,
        userId: row.user_id,
        sourceObjectId: row.source_object_id,
        sourceKind: asImportSourceKind(row.source_kind),
        lockToken: row.lock_token,
        ...(row.source_revision ? { sourceRevision: row.source_revision } : {}),
        ...(row.started_at != null
          ? {
              startedAt:
                row.started_at instanceof Date
                  ? row.started_at
                  : new Date(row.started_at),
            }
          : {}),
      }),
    );
  }

  private healthLockBusyMaxWaitMs() {
    const configured = this.configService?.get?.<number>(
      'importItemWorker.healthLockBusyMaxWaitMs',
    );
    return typeof configured === 'number' &&
      Number.isFinite(configured) &&
      configured >= 0
      ? configured
      : HEALTH_LOCK_BUSY_MAX_WAIT_MS;
  }

  private itemLeaseMs() {
    const configured =
      this.configService.get<number>('importItemWorker.leaseMs') ?? 15 * 60_000;
    return Math.max(60_000, configured);
  }

  private async renewItemLease(job: { id: string; lockToken?: string }) {
    if (!job.lockToken) return;
    const result = await this.importJobs.itemJobs().updateMany({
      where: { id: job.id, lockToken: job.lockToken },
      data: { leaseExpiresAt: new Date(Date.now() + this.itemLeaseMs()) },
    });
    if (result.count !== 1) {
      this.logger.warn(`[导入项] 租约续期失败，item=${job.id}`);
    }
  }

  private async updateClaimedItem(
    id: string,
    data: Prisma.ImportItemJobUncheckedUpdateInput,
    tx?: Prisma.TransactionClient,
  ) {
    const lockToken = this.activeLeaseTokens.get(id);
    if (!lockToken) {
      await this.importJobs.itemJobs(tx).update({
        where: { id },
        data,
      });
      return;
    }
    const result = await this.importJobs.itemJobs(tx).updateMany({
      where: { id, lockToken },
      data,
    });
    if (result.count !== 1) {
      throw new Error(`Import item lease lost: ${id}`);
    }
  }

  private async markStatus(id: string, status: ImportItemJobStatus) {
    await this.updateClaimedItem(id, { status });
  }

  private async finishItem(
    id: string,
    batchJobId: string,
    status: 'DONE' | 'SKIPPED',
    extra: ImportItemJobStatusExtra,
    tx?: Prisma.TransactionClient,
  ) {
    const lockToken = this.activeLeaseTokens.get(id);
    const data = { status, ...extra, lockToken: null, leaseExpiresAt: null };
    if (lockToken && this.revisionedItems.has(id)) {
      await this.importJobs.finishRevisionedItem({ id, lockToken, data }, tx);
      return;
    }
    const publish = async (transaction: Prisma.TransactionClient) => {
      await this.updateClaimedItem(id, data, transaction);
      await this.importBatchService.refreshBatchProgress(
        batchJobId,
        transaction,
        lockToken ? status : undefined,
      );
    };
    if (tx) return publish(tx);
    if (!lockToken) return this.updateClaimedItem(id, data);
    return this.prisma.$transaction(publish, { timeout: 15_000 });
  }

  // A direct importer can lose its lease after persisting the input but before
  // saving the rating. Fill only the missing value, under publication authority,
  // before either analysis path receives the activity.
  private async restoreSessionRpe(
    job: ImportItemJobWithSource | undefined,
    activity: Pick<
      Activity,
      | 'id'
      | 'userId'
      | 'sessionRpe'
      | 'readyAt'
      | 'updatedAt'
      | 'processingStatus'
    >,
    payload: CanonicalActivityPayload,
  ) {
    if (
      !job ||
      job.activityId != null ||
      activity.sessionRpe != null ||
      activity.processingStatus !== 'MATERIALIZED' ||
      activity.readyAt != null
    )
      return;
    const ref = asImportJsonRecordOrUndefined(job.sourceRef);
    const rating = ref?.fallbackSessionRpe;
    if (
      ref?.kind !== 'canonical_payload' ||
      typeof rating !== 'number' ||
      !Number.isFinite(rating) ||
      rating < 1 ||
      rating > 10
    )
      return;
    const lockToken = this.activeLeaseTokens.get(job.id);
    if (!lockToken || job.lockToken !== lockToken)
      throw new Error('IMPORT_ITEM_LEASE_LOST');
    const source = job.sourceObject;
    if (
      !source ||
      source.id !== job.sourceObjectId ||
      activity.userId !== job.userId ||
      source.userId !== job.userId ||
      source.sourceKind !== job.sourceKind ||
      source.sourceUid !== job.sourceUid ||
      payload.source.kind !== job.sourceKind ||
      payload.source.sourceUid !== job.sourceUid ||
      payload.identity.sourceUid !== job.sourceUid ||
      (source.rawChecksum &&
        source.rawChecksum !== payload.identity.datasetChecksum)
    )
      throw new Error('IMPORT_SOURCE_MISMATCH');

    activity.sessionRpe = await this.importJobs.withCurrentImport(
      { itemJobId: job.id, userId: job.userId, lockToken },
      async (tx) => {
        const where = {
          id: activity.id,
          userId: job.userId,
          state: 1,
          mergedIntoActivityId: null,
        };
        const updated = await tx.activity.updateMany({
          where: {
            ...where,
            sessionRpe: null,
            processingStatus: 'MATERIALIZED',
            readyAt: null,
            updatedAt: activity.updatedAt,
            activitySources: {
              some: {
                userId: job.userId,
                sourceKind: job.sourceKind,
                sourceUid: job.sourceUid,
                sourceObjectId: job.sourceObjectId,
                isPrimary: true,
                isActive: true,
              },
            },
          },
          data: { sessionRpe: rating },
        });
        if (updated.count === 1) return rating;
        // A concurrent manual edit wins. Pass its value to analysis as well.
        const current = await tx.activity.findFirstOrThrow({
          where,
          select: { sessionRpe: true },
        });
        return current.sessionRpe;
      },
    );
  }

  private async completionData(
    tx: Prisma.TransactionClient,
    job?: ImportItemJobWithSource,
  ) {
    const done = {
      completedAt: new Date(),
      lastError: null,
      lastErrorCode: null,
    };
    if (!job) return done;
    const ref = asImportJsonRecordOrUndefined(job.sourceRef);
    if (ref?.kind !== 'canonical_payload' || ref.compactOnCompletion !== true)
      return done;
    const {
      payload,
      compactOnCompletion: _compact,
      fallbackSessionRpe: _rpe,
      ...retained
    } = ref;
    const { identity } = payload as CanonicalActivityPayload;
    // Keep legacy workers able to resume any unfinished lease. Only replace
    // the duplicate payload in the transaction that publishes DONE.
    const snapshot = await tx.canonicalActivitySnapshot.findUnique({
      where: {
        itemJobId: job.id,
        userId: job.userId,
        batchJobId: job.batchJobId,
        sourceObjectId: job.sourceObjectId,
        schemaVersion: 'v1',
        dedupeKey: identity.dedupeKey,
        payload: {
          path: ['identity', 'datasetChecksum'],
          equals: identity.datasetChecksum,
        },
      },
      select: { id: true },
    });
    // A normalizer may have revised the dataset. Keep the original in that case.
    if (!snapshot) return done;
    return {
      ...done,
      sourceRef: importJsonValue({
        ...retained,
        kind: 'canonical_snapshot',
        snapshotId: snapshot.id,
        sourceRevision: job.sourceRevision,
        datasetChecksum: identity.datasetChecksum,
      }),
    };
  }

  private async completeActivityItem(
    jobId: string,
    batchJobId: string,
    tx?: Prisma.TransactionClient,
    directInput?: ImportItemJobWithSource,
  ) {
    const finish = async (transaction: Prisma.TransactionClient) => {
      await this.finishItem(
        jobId,
        batchJobId,
        'DONE',
        await this.completionData(transaction, directInput),
        transaction,
      );
    };
    return tx
      ? finish(tx)
      : this.prisma.$transaction(finish, { timeout: 15_000 });
  }

  private async withCurrentDataset<T>(
    args: { jobId: string; userId: string },
    token: CanonicalDatasetCommitToken,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const publish = async (tx: Prisma.TransactionClient) => {
      // Match replay lock order (fitness:<userId> -> activityWriteLock) so
      // fitness_revision triggers on activity/lap/parquet writes cannot AB-BA deadlock.
      if (typeof tx.$queryRaw === 'function') {
        await lockFitnessUser(tx, args.userId);
      }
      await acquireActivityWriteLock(tx, token.activityId);
      const primary = await tx.activitySource.findFirst({
        where: {
          activityId: token.activityId,
          userId: args.userId,
          isPrimary: true,
          isActive: true,
        },
        select: { canonicalSnapshotId: true },
      });
      if (primary?.canonicalSnapshotId !== token.canonicalSnapshotId)
        throw new Error('IMPORT_DATASET_CHANGED');
      return work(tx);
    };
    const lockToken = this.activeLeaseTokens.get(args.jobId);
    return lockToken
      ? this.importJobs.withCurrentImport(
          { itemJobId: args.jobId, userId: args.userId, lockToken },
          publish,
        )
      : withSerializableRetry(() =>
          this.prisma.$transaction(publish, { timeout: 15_000 }),
        );
  }

  private extractThirdPartyActivityId(job: ImportJobJsonFields) {
    const fields = pickImportField(
      asImportItemSourceRef(job.sourceRef) as ImportJsonRecord,
      asImportSourceObjectMeta(job.sourceObject?.metadata),
      asImportSourceObjectMeta(job.sourceObject?.rawPayload),
    );
    return fields.number('thirdPartyActivityId');
  }

  private extractIntervalsIcuConnectionId(job: ImportJobJsonFields) {
    const fields = pickImportField(
      asImportItemSourceRef(job.sourceRef) as ImportJsonRecord,
      asImportSourceObjectMeta(job.sourceObject?.metadata),
      asImportSourceObjectMeta(job.sourceObject?.rawPayload),
    );
    return fields.string('connectionId');
  }

  private async buildIntervalsIcuNormalizeInput(
    job: ImportItemJobWithSourceObject,
  ): Promise<ExternalFileNormalizeInput> {
    if (!job.sourceObject) {
      throw new Error(`导入任务缺少源对象：任务=${job.id}`);
    }

    const sourceRef = asImportItemSourceRef(job.sourceRef);
    const metadata = asImportSourceObjectMeta(job.sourceObject.metadata);
    const externalId =
      job.sourceObject.externalId ?? readImportString(sourceRef.externalId);
    if (!externalId) {
      throw new Error(
        `Intervals.icu 源对象缺少远端活动 ID：源对象=${job.sourceObject.id}`,
      );
    }

    const connectionId = this.extractIntervalsIcuConnectionId(job);
    if (!connectionId) {
      throw new Error(
        `Intervals.icu 源对象缺少连接 ID：源对象=${job.sourceObject.id}`,
      );
    }
    const resolved = await this.remoteActivityFiles.resolve({
      capability: 'intervals-icu-api-key',
      sourceRevision: job.sourceRevision ?? null,
      sourceObject: {
        ...job.sourceObject,
        fileKey:
          job.sourceObject.fileKey ?? readImportString(sourceRef.fileKey),
        fileName:
          job.sourceObject.fileName ?? readImportString(sourceRef.fileName),
      },
      fallbackFileName:
        readImportString(sourceRef.fileName) ?? `${externalId}.fit`,
      metadata,
      download: async () => {
        const connection = await this.externalConnections.findActiveById(
          connectionId,
          job.userId,
          'intervals_icu',
        );
        if (
          !connection ||
          !matchesIntervalsAuthorization(sourceRef.authorization, connection)
        ) {
          throw new Error('INTERVALS_IMPORT_AUTHORIZATION_CHANGED');
        }
        try {
          const apiKey =
            this.intervalsIcuCredentials.resolveConnectionCredential(
              connection,
            );
          const downloaded = await this.intervalsIcuClient.downloadActivityFile(
            apiKey,
            String(externalId),
            ...(job.sourceRevision ? [{ preferEdited: true }] : []),
          );
          return { ...downloaded, metadata: { connectionId } };
        } catch (error) {
          if (
            error instanceof IntervalsIcuApiError &&
            (error.status === 401 || error.status === 403)
          ) {
            await this.externalConnections.model().updateMany({
              where: {
                id: connectionId,
                userId: job.userId,
                status: 'ACTIVE',
                credentialCiphertext: connection.credentialCiphertext,
                metadata: { equals: connection.metadata ?? Prisma.DbNull },
              },
              data: {
                status: 'INVALID',
                lastError: 'Intervals.icu API 密钥无效或未授权',
              },
            });
          }
          throw error;
        }
      },
    });

    return {
      kind: 'INTERVALS_ICU',
      provider: 'intervals_icu',
      sourceUid: job.sourceUid,
      accountRef: job.sourceObject.accountRef ?? '0',
      externalId: String(externalId),
      activityFile: {
        buffer: resolved.buffer,
        originalname: resolved.fileName,
        mimetype: 'application/octet-stream',
        size: resolved.buffer.length,
      } as Express.Multer.File,
      fileKey: resolved.fileKey,
      rawStorageKey: resolved.rawStorageKey,
      sourceChecksum: resolved.sourceChecksum,
      rawPayload: job.sourceObject.rawPayload ?? undefined,
      metadata: {
        ...metadata,
        source: 'intervals_icu',
      },
    };
  }

  private async restoreSnapshot(job: ImportItemJobWithSource) {
    const ref = asImportJsonRecordOrUndefined(job.sourceRef);
    const lockToken = this.activeLeaseTokens.get(job.id);
    if (!lockToken || job.lockToken !== lockToken)
      throw new Error('IMPORT_ITEM_LEASE_LOST');
    const snapshotId = ref?.snapshotId;
    if (
      typeof snapshotId !== 'string' ||
      !job.dedupeKey ||
      ref?.sourceRevision !== job.sourceRevision ||
      typeof ref?.datasetChecksum !== 'string'
    )
      throw new Error('IMPORT_SNAPSHOT_MISMATCH');
    return this.importJobs.withCurrentImport(
      { itemJobId: job.id, userId: job.userId, lockToken },
      async (tx) => {
        const snapshot = await tx.canonicalActivitySnapshot.findUnique({
          where: {
            id: snapshotId,
            itemJobId: job.id,
            userId: job.userId,
            batchJobId: job.batchJobId,
            sourceObjectId: job.sourceObjectId,
            schemaVersion: 'v1',
            dedupeKey: job.dedupeKey!,
          },
          select: { payload: true },
        });
        const payload =
          snapshot?.payload as unknown as CanonicalActivityPayload;
        if (
          payload?.source?.kind !== job.sourceKind ||
          payload.source.sourceUid !== job.sourceUid ||
          payload.identity?.sourceUid !== job.sourceUid ||
          payload.identity.dedupeKey !== job.dedupeKey ||
          payload.identity.datasetChecksum !== ref.datasetChecksum
        )
          throw new Error('IMPORT_SNAPSHOT_MISMATCH');
        return payload;
      },
    );
  }

  /** 按 Core 内建来源或可选扩展准备标准化输入。 */
  private async buildNormalizeInput(jobId: string): Promise<{
    job: ImportItemJobWithSource;
    input?: SourceNormalizeInput;
    directPayload?: CanonicalActivityPayload;
    thirdPartyActivityId?: number;
  }> {
    const job = (await this.importJobs.itemJobs().findUnique({
      where: { id: jobId },
      include: {
        sourceObject: {
          select: {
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
          },
        },
      },
    })) as ImportItemJobWithSource | null;
    if (!job) throw new Error(`Import item job not found: ${jobId}`);

    const sourceRef = asImportItemSourceRef(job.sourceRef);
    if (sourceRef.kind === 'canonical_snapshot') {
      return {
        job,
        directPayload: await this.restoreSnapshot(job),
        thirdPartyActivityId: this.extractThirdPartyActivityId(job),
      };
    }
    if (sourceRef.kind === 'canonical_payload' && sourceRef.payload) {
      return {
        job,
        directPayload: sourceRef.payload,
        thirdPartyActivityId: this.extractThirdPartyActivityId(job),
      };
    }
    if (!job.sourceObject) {
      throw new Error(`Source object missing for item job: ${job.id}`);
    }
    let hydratedSourceObject = job.sourceObject;
    const needsRawPayload =
      job.sourceKind !== 'FILE' &&
      job.sourceKind !== 'GARMIN_PERSONAL_API' &&
      job.sourceKind !== 'COROS_MCP' &&
      hydratedSourceObject.rawPayload === undefined &&
      typeof this.importJobs.sourceObjects?.().findUnique === 'function';
    if (needsRawPayload) {
      const payloadRow = await this.importJobs.sourceObjects().findUnique({
        where: { id: hydratedSourceObject.id },
        select: { rawPayload: true },
      });
      if (payloadRow) {
        hydratedSourceObject = {
          ...hydratedSourceObject,
          rawPayload: payloadRow.rawPayload,
        };
      }
    }
    const jobWithSource: ImportItemJobWithSourceObject = {
      ...job,
      sourceObject: hydratedSourceObject,
    };

    if (job.sourceKind === 'FILE') {
      const fileKey =
        job.sourceObject.fileKey ?? readImportString(sourceRef.fileKey);
      if (!fileKey) {
        throw new Error(
          `fileKey missing for source object ${job.sourceObject.id}`,
        );
      }
      const buffer = await this.storage.getFileWithKey(fileKey);
      if (!buffer) throw new Error(`Failed to read file content: ${fileKey}`);
      const file = {
        buffer,
        originalname:
          job.sourceObject.fileName ??
          readImportString(sourceRef.fileName) ??
          `${job.sourceObject.sourceUid}.fit`,
        mimetype: 'application/octet-stream',
        size: buffer.length,
      } as Express.Multer.File;
      const input: FileNormalizeInput = {
        kind: 'FILE',
        sourceUid: job.sourceUid,
        file,
        fileKey,
        rawStorageKey: job.sourceObject.rawStorageKey ?? undefined,
        sourceChecksum: createHash('sha256').update(buffer).digest('hex'),
        metadata: asImportJsonRecordOrUndefined(job.sourceObject.metadata),
      };
      return { job, input };
    }

    if (job.sourceKind === 'INTERVALS_ICU') {
      return {
        job,
        input: await this.buildIntervalsIcuNormalizeInput(jobWithSource),
      };
    }

    if (
      job.sourceKind === 'GARMIN_PERSONAL_API' ||
      job.sourceKind === 'COROS_MCP'
    ) {
      // The personal worker registers a cached file only after download succeeds.
      const fileKey =
        job.sourceObject.fileKey ?? readImportString(sourceRef.fileKey);
      if (!fileKey) throw new Error('Personal provider file missing');
      const buffer = await this.storage.getFileWithKey(fileKey);
      if (!buffer) throw new Error('Personal provider file unavailable');
      const fileName =
        job.sourceObject.fileName ??
        readImportString(sourceRef.fileName) ??
        `${job.sourceObject.externalId}.fit`;
      return {
        job,
        input: {
          kind: job.sourceKind,
          sourceUid: job.sourceUid,
          provider: job.sourceObject.provider,
          accountRef: job.sourceObject.accountRef ?? undefined,
          externalId: job.sourceObject.externalId ?? undefined,
          activityFile: {
            buffer,
            originalname: fileName,
            size: buffer.length,
            mimetype: 'application/octet-stream',
          } as Express.Multer.File,
          fileKey,
          rawStorageKey: fileKey,
          sourceChecksum: createHash('sha256').update(buffer).digest('hex'),
          rawPayload: job.sourceObject.rawPayload ?? undefined,
          metadata: asImportJsonRecordOrUndefined(job.sourceObject.metadata),
        },
      };
    }

    if (this.extension?.supportsNormalize(job.sourceKind)) {
      const prepared =
        await this.extension.prepareNormalizeInput(jobWithSource);
      return { job, ...prepared };
    }

    throw new Error(`Unsupported import source kind: ${job.sourceKind}`);
  }

  /**
   * 分发导入项任务
   * @param args 分发导入项任务的参数
   * 逻辑：
   * 如果有多个子活动，每个子活动都需要创建一个导入项任务
   * 跳过当前父任务，只处理子活动任务
   * 标记当前父任务为已跳过
   *
   */
  private async fanOutCanonicalPayloads(args: {
    jobId: string;
    batchJobId: string;
    userId: string;
    sourceObjectId: string;
    payloads: CanonicalActivityPayload[];
  }) {
    const lockToken = this.activeLeaseTokens.get(args.jobId);
    const work = async (tx?: Prisma.TransactionClient) => {
      const parent = lockToken
        ? await this.importJobs
            .itemJobs(tx)
            .findUnique({ where: { id: args.jobId } })
        : null;
      // Archive and multi-file producers may still register remaining files while this item fans out.
      if (tx) await this.importJobs.lockBatch(args.batchJobId, tx);
      const batch = await this.importJobs.batchJobs(tx)?.findUnique({
        where: { id: args.batchJobId },
        select: { totalCount: true },
      });
      const maxPositionRow = await this.importJobs.itemJobs(tx).aggregate({
        where: { batchJobId: args.batchJobId },
        _max: { position: true },
      });
      const firstPosition = Math.max(
        batch?.totalCount ?? 0,
        (maxPositionRow._max.position ?? -1) + 1,
      );
      if (args.payloads.length)
        await this.importJobs.itemJobs(tx).createMany({
          data: args.payloads.map((payload, index) => ({
            batchJobId: args.batchJobId,
            userId: args.userId,
            sourceObjectId: args.sourceObjectId,
            sourceKind: payload.source.kind,
            sourceUid: payload.source.sourceUid,
            ...(parent?.sourceRevision
              ? { sourceRevision: parent.sourceRevision }
              : {}),
            position: firstPosition + index,
            status: 'QUEUED',
            sourceRef: importJsonValue({
              ...inheritedImportAuthorization(parent?.sourceRef),
              kind: 'canonical_payload',
              payload,
            } as ImportItemSourceRef),
          })),
        });
      if (tx && args.payloads.length) {
        await this.importJobs.batchJobs(tx).update({
          where: { id: args.batchJobId },
          data: { totalCount: { increment: args.payloads.length } },
        });
      }
      await this.finishItem(
        args.jobId,
        args.batchJobId,
        'SKIPPED',
        {
          completedAt: new Date(),
          lastErrorCode: 'spawned_child_items',
          lastError: `Spawned ${args.payloads.length} canonical item jobs`,
        },
        tx,
      );
    };
    if (lockToken)
      await this.importJobs.withCurrentImport(
        { itemJobId: args.jobId, userId: args.userId, lockToken },
        work,
      );
    else await work();
  }

  /**
   * Reject an item whose normalized startTime is more than 24h in the future
   * before materialization, Parquet persistence, map thumbnails, or weather
   * scheduling run.
   */
  private async rejectFutureStartItem(args: {
    jobId: string;
    batchJobId: string;
    userId: string;
    sourceObjectId: string;
    sourceKind: ImportSourceKind;
    thirdPartyActivityId?: number;
    futureAheadHours: number;
    garminStartTimeDivergenceGt24h: boolean;
  }) {
    const lockToken = this.activeLeaseTokens.get(args.jobId);
    const data: Prisma.ImportItemJobUncheckedUpdateInput = {
      status: $Enums.ImportItemJobStatus.DEAD,
      outcome: 'REJECTED',
      analysisRequired: false,
      lastErrorCode: IMPORT_ACTIVITY_START_IN_FUTURE,
      lastError: IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
      completedAt: new Date(),
      lockToken: null,
      leaseExpiresAt: null,
    };

    let requeued = false;
    if (lockToken && this.revisionedItems.has(args.jobId)) {
      const result = await this.importJobs.finishRevisionedItem({
        id: args.jobId,
        lockToken,
        data,
      });
      requeued = result.requeued;
      if (!requeued) {
        if (args.thirdPartyActivityId) {
          await this.thirdPartyActivityService.markImportFailed(
            args.thirdPartyActivityId,
            IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
          );
        }
        if (this.extension) {
          await this.extension.afterTerminalFailure({
            userId: args.userId,
            sourceObjectId: args.sourceObjectId,
            sourceKind: args.sourceKind,
          });
        }
      }
    } else {
      const publish = async (tx: Prisma.TransactionClient) => {
        await this.updateClaimedItem(args.jobId, data, tx);
        if (args.thirdPartyActivityId) {
          await this.thirdPartyActivityService.markImportFailed(
            args.thirdPartyActivityId,
            IMPORT_ACTIVITY_START_IN_FUTURE_MESSAGE,
            tx,
          );
        }
        await this.importBatchService.refreshBatchProgress(
          args.batchJobId,
          tx,
          lockToken ? 'DEAD' : undefined,
        );
      };
      await this.prisma.$transaction(publish, { timeout: 15_000 });
      if (this.extension) {
        await this.extension.afterTerminalFailure({
          userId: args.userId,
          sourceObjectId: args.sourceObjectId,
          sourceKind: args.sourceKind,
        });
      }
    }

    if (!requeued) {
      this.logImportPipelineEvent({
        batchJobId: args.batchJobId,
        itemJobId: args.jobId,
        userId: args.userId,
        stage: $Enums.ImportPipelineStage.FAILED,
        level: 'WARN',
        message:
          'Rejected activity with future start time before materialization',
        data: {
          errorCode: IMPORT_ACTIVITY_START_IN_FUTURE,
          sourceKind: args.sourceKind,
          futureAheadHours: args.futureAheadHours,
          garminStartTimeDivergenceGt24h: args.garminStartTimeDivergenceGt24h,
        },
      });
    }
  }

  /**
   * 核心导入处理逻辑：
   * @param args 处理导入项任务的参数
   * 逻辑：
   * 1. 从数据库中获取导入项任务
   * 2. 处理导入项任务
   * 3. 更新导入项任务状态
   */
  private async processCanonicalPayload(args: {
    jobId: string;
    batchJobId: string;
    userId: string;
    sourceObjectId: string;
    payload: CanonicalActivityPayload;
    thirdPartyActivityId?: number;
    repair?: ActivityDatasetRepair;
    directInput?: ImportItemJobWithSource;
    sourceMetadata?: ImportJsonRecord;
  }): Promise<boolean> {
    const payload = args.payload;
    const startTimeMs = parseActivityStartTimeMs(payload.summary?.startTime);
    const nowMs = Date.now();
    if (
      startTimeMs !== null &&
      startTimeMs > nowMs + MAX_FUTURE_ACTIVITY_START_MS
    ) {
      const garminStartTimeInSeconds = pickImportField(
        asImportJsonRecordOrUndefined(payload.metadata),
        args.sourceMetadata,
        asImportJsonRecordOrUndefined(args.directInput?.sourceObject?.metadata),
      ).number('garminStartTimeInSeconds');
      const garminStartTimeDivergenceGt24h =
        garminStartTimeInSeconds !== undefined &&
        Math.abs(startTimeMs - garminStartTimeInSeconds * 1000) >
          MAX_FUTURE_ACTIVITY_START_MS;
      const futureAheadHours = Math.round((startTimeMs - nowMs) / 3_600_000);
      await this.rejectFutureStartItem({
        jobId: args.jobId,
        batchJobId: args.batchJobId,
        userId: args.userId,
        sourceObjectId: args.sourceObjectId,
        sourceKind: payload.source.kind,
        thirdPartyActivityId: args.thirdPartyActivityId,
        futureAheadHours,
        garminStartTimeDivergenceGt24h,
      });
      return false;
    }

    const thirdPartyActivity = await this.thirdPartyProjector.project({
      itemJobId: args.jobId,
      itemLockToken: this.activeLeaseTokens.get(args.jobId),
      userId: args.userId,
      sourceObjectId: args.sourceObjectId,
      batchJobId: args.batchJobId,
      payload,
      preferredThirdPartyActivityId: args.thirdPartyActivityId,
    });
    const thirdPartyActivityId =
      thirdPartyActivity?.id ?? args.thirdPartyActivityId;
    try {
      this.logImportPipelineEvent({
        batchJobId: args.batchJobId,
        itemJobId: args.jobId,
        userId: args.userId,
        stage: $Enums.ImportPipelineStage.MATERIALIZING,
        message: '正在将标准活动载荷实体化为活动聚合',
        data: {
          sourceUid: importLogId(payload.source.sourceUid),
          dedupeKey: importLogId(payload.identity.dedupeKey),
        },
      });

      await this.markStatus(
        args.jobId,
        $Enums.ImportItemJobStatus.MATERIALIZING,
      );
      // 将 canonical payload 物化成 Activity
      const materialized = await this.materializer.materialize({
        itemLockToken: this.activeLeaseTokens.get(args.jobId),
        itemJobId: args.jobId,
        userId: args.userId,
        batchJobId: args.batchJobId,
        sourceObjectId: args.sourceObjectId,
        payload,
        thirdPartyActivityId,
        repair: args.repair,
      });

      await this.restoreSessionRpe(
        args.directInput,
        materialized.activity,
        payload,
      );

      // Activity 已经由任意 Provider 正式物化后，再尝试解析影子。影子本身从不
      // 进入 materializer；匹配成功只是添加次级来源并将来源对象标记 RESOLVED。
      await this.externalActivityMirrors.resolveForImportedActivity({
        itemJobId: args.jobId,
        itemLockToken: this.activeLeaseTokens.get(args.jobId),
        userId: args.userId,
        activityId: materialized.activity.id,
        provider: payload.source.provider,
        sourceObjectId: args.sourceObjectId,
      });

      await this.updateClaimedItem(args.jobId, {
        activityId: materialized.activity.id,
        dedupeKey: payload.identity.dedupeKey,
        outcome: materialized.outcome,
        analysisRequired: materialized.shouldRebuild,
      });

      const extensionNotices = this.extension
        ? await this.extension.afterMaterialize({
            userId: args.userId,
            activityId: materialized.activity.id,
            payload,
          })
        : [];
      for (const notice of extensionNotices) {
        this.logImportPipelineEvent({
          batchJobId: args.batchJobId,
          itemJobId: args.jobId,
          userId: args.userId,
          stage: $Enums.ImportPipelineStage.MATERIALIZING,
          message: 'Post-materialization extension notice',
          data: { noticeId: importLogId(notice.message) },
        });
      }

      this.logImportPipelineEvent({
        batchJobId: args.batchJobId,
        itemJobId: args.jobId,
        userId: args.userId,
        stage: materialized.shouldRebuild
          ? $Enums.ImportPipelineStage.PARQUET_BUILDING
          : $Enums.ImportPipelineStage.COMPLETED,
        message: materialized.shouldRebuild
          ? '正在生成活动分析数据并执行首轮分析'
          : '已关联补充数据，无需重新生成分析',
        data: {
          activityId: materialized.activity.id,
          reusedReason: materialized.reusedReason,
          outcome: materialized.outcome,
          shouldRebuild: materialized.shouldRebuild,
          primaryChanged: materialized.primaryChanged,
          primaryDatasetChanged: materialized.primaryDatasetChanged,
          // Selection evidence can contain arbitrary provider metadata.
          selection: materialized.selection?.reason,
        },
      });

      if (!materialized.shouldRebuild) {
        const finish = async (tx: Prisma.TransactionClient) => {
          if (thirdPartyActivityId)
            await this.thirdPartyActivityService.markImportCompleted(
              thirdPartyActivityId,
              tx,
            );
          await this.finishItem(
            args.jobId,
            args.batchJobId,
            'DONE',
            await this.completionData(tx, args.directInput),
            tx,
          );
        };
        const lockToken = this.activeLeaseTokens.get(args.jobId);
        if (lockToken)
          await this.importJobs.withCurrentImport(
            { itemJobId: args.jobId, userId: args.userId, lockToken },
            finish,
          );
        else await this.prisma.$transaction(finish, { timeout: 15_000 });
        return true;
      }

      await this.markStatus(
        args.jobId,
        $Enums.ImportItemJobStatus.PARQUET_BUILDING,
      );
      if (thirdPartyActivityId) {
        await this.thirdPartyActivityService.markImportProcessing(
          thirdPartyActivityId,
        );
      }
      await executeCanonicalDatasetCommit(
        {
          materializer: this.materializer,
          activityService: this.activityService,
          activityMapDerivation: this.activityMapDerivation,
        },
        {
          materialized,
          payload,
          userId: args.userId,
          batchJobId: args.batchJobId,
          sourceObjectId: args.sourceObjectId,
          itemJobId: args.jobId,
          itemLockToken: this.activeLeaseTokens.get(args.jobId),
          analysisMode: ActivityAnalyzeMode.LIGHT,
          publishStagedLightMetrics: materialized.pendingCommit
            ? (work) =>
                this.withCurrentDataset(args, materialized.pendingCommit!, work)
            : undefined,
        },
      );
      // Parquet 一旦成为 canonical 数据集即可异步排队。天气失败不能阻塞
      // 活动进入 ANALYZING/READY，也不能延长主导入链路。
      await this.activityWeather
        ?.schedule({
          activityId: materialized.activity.id,
          userId: args.userId,
          force: materialized.primaryChanged,
        })
        .catch(() => {
          this.logger.warn(
            `[活动天气排队] 失败 activityId=${materialized.activity.id} code=SCHEDULE_FAILED`,
          );
        });
      const finish = async (tx: Prisma.TransactionClient) => {
        await tx.activity.update({
          where: { id: materialized.activity.id },
          data: {
            status: $Enums.ActivityStatus.FINISHED,
            processingStatus: 'ANALYZING',
            processingUpdatedAt: new Date(),
            readyAt: null,
          },
        });
        if (thirdPartyActivityId)
          await this.thirdPartyActivityService.markImportCompleted(
            thirdPartyActivityId,
            tx,
          );
        await this.completeActivityItem(
          args.jobId,
          args.batchJobId,
          tx,
          args.directInput,
        );
      };
      if (materialized.pendingCommit)
        await this.withCurrentDataset(args, materialized.pendingCommit, finish);
      else await this.prisma.$transaction(finish, { timeout: 15_000 });
      return true;
    } catch (error) {
      if (thirdPartyActivityId && !args.thirdPartyActivityId) {
        const lockToken = this.activeLeaseTokens.get(args.jobId);
        if (lockToken)
          await this.importJobs
            .withCurrentImport(
              { itemJobId: args.jobId, userId: args.userId, lockToken },
              (tx) =>
                this.thirdPartyActivityService.markImportFailed(
                  thirdPartyActivityId,
                  error instanceof Error ? error.message : String(error),
                  tx,
                ),
            )
            .catch(() => undefined);
      }
      throw error;
    }
  }

  /**
   * 处理一条已领取的导入项。
   * 顺序：续租 → 可选来源扩展前处理 → 标准化并物化活动 → 刷新批次进度。
   * 失败走退避重试；租约被别人抢走则不再写状态。
   */
  private async processJob(job: ClaimedImportItemJob) {
    const startedAt = Date.now();
    let thirdPartyActivityId: number | undefined;
    if (job.lockToken) this.activeLeaseTokens.set(job.id, job.lockToken);
    if (
      job.sourceRevision ||
      ['STRAVA', 'GARMIN', 'GARMIN_PERSONAL_API', 'INTERVALS_ICU'].includes(
        job.sourceKind,
      )
    )
      this.revisionedItems.add(job.id);
    const heartbeat = setInterval(
      () => void this.renewItemLease(job).catch(() => undefined),
      Math.max(30_000, Math.floor(this.itemLeaseMs() / 3)),
    );
    heartbeat.unref?.();
    try {
      const preprocessing = this.extension?.supportsPreprocess(job.sourceKind)
        ? await this.extension.preprocess(job)
        : null;
      if (preprocessing?.notice) {
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          itemJobId: job.id,
          userId: job.userId,
          stage: $Enums.ImportPipelineStage.MATERIALIZING,
          message: 'Preprocessing extension notice',
          data: { noticeId: importLogId(preprocessing.notice.message) },
        });
      }
      if (preprocessing?.finished) {
        await this.finishItem(
          job.id,
          job.batchJobId,
          $Enums.ImportItemJobStatus.DONE,
          {
            completedAt: new Date(),
            lastError: null,
            lastErrorCode: null,
          },
        );
        return;
      }

      thirdPartyActivityId = await this.importNormalizedActivity({
        job,
        parsedExtensionFile: preprocessing?.parsedFile,
        startedAt,
      });
    } catch (error) {
      // A competing publisher owns the user lock. Return only our lease and
      // leave the failure budget intact while within the independent lock-wait
      // window; once exceeded, warn and fall back to failClaimedItem.
      if (job.lockToken && isHealthUserLockBusy(error)) {
        const startedAtMs = job.startedAt?.getTime();
        const maxWaitMs = this.healthLockBusyMaxWaitMs();
        const waitedMs =
          typeof startedAtMs === 'number' && Number.isFinite(startedAtMs)
            ? Math.max(0, Date.now() - startedAtMs)
            : 0;
        if (waitedMs < maxWaitMs) {
          await this.importJobs.itemJobs().updateMany({
            where: { id: job.id, userId: job.userId, lockToken: job.lockToken },
            data: {
              status: 'QUEUED',
              availableAt: new Date(
                Date.now() + 1000 + Math.floor(Math.random() * 2000),
              ),
              lockToken: null,
              leaseExpiresAt: null,
            },
          });
          return;
        }
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          itemJobId: job.id,
          userId: job.userId,
          stage: $Enums.ImportPipelineStage.FAILED,
          level: 'WARN',
          message:
            'Health user lock wait budget exceeded; falling back to item failure handling',
          data: { waitedMs, maxWaitMs },
        });
      }
      // 失败时重试
      await this.failClaimedItem(job, error, thirdPartyActivityId);
    } finally {
      // 清理心跳定时器
      clearInterval(heartbeat);
      this.activeLeaseTokens.delete(job.id);
      this.revisionedItems.delete(job.id);
    }
  }

  /**
   * 把源对象变成 Activity。
   *
   * - 已有 canonical payload（fan-out 子任务）：直接物化
   * - 否则按 sourceKind 走 adapter.normalize
   *   Core 内建来源由 Core adapter 处理，其他来源由可选扩展提供 adapter input。
   *   0 条 → SKIPPED；多条 → 拆成子 item；1 条 → 物化
   */
  private async importNormalizedActivity(args: {
    job: ClaimedImportItemJob;
    parsedExtensionFile?: FileType;
    startedAt: number;
  }): Promise<number | undefined> {
    const { job } = args;

    // 标准化 input 构建
    const resolved = await this.buildNormalizeInput(job.id);
    const thirdPartyActivityId = resolved.thirdPartyActivityId;
    const sourceMetadata = asImportJsonRecordOrUndefined(
      resolved.job.sourceObject?.metadata,
    );
    let completedNormally = true;
    // 已有 canonical payload（fan-out 子任务）：直接物化
    if (resolved.directPayload) {
      completedNormally = await this.processCanonicalPayload({
        jobId: job.id,
        batchJobId: job.batchJobId,
        userId: job.userId,
        sourceObjectId: job.sourceObjectId,
        payload: resolved.directPayload,
        directInput: resolved.job,
        sourceMetadata,
        thirdPartyActivityId,
        repair: asImportItemSourceRef(resolved.job.sourceRef).repair,
      });
    } else if (resolved.input) {
      if ('activityFile' in resolved.input && args.parsedExtensionFile) {
        (
          resolved.input as SourceNormalizeInput & { parsedFile?: FileType }
        ).parsedFile = args.parsedExtensionFile;
      }
      // 记录标准化事件
      this.logImportPipelineEvent({
        batchJobId: job.batchJobId,
        itemJobId: job.id,
        userId: job.userId,
        stage: $Enums.ImportPipelineStage.NORMALIZING,
        message: `开始标准化源对象，适配器=${resolved.input.kind}`,
      });

      // 开始根据 sourceKind 走 adapter.normalize
      const normalized = await this.adapterRegistry.normalize(resolved.input);

      // 0 条 → SKIPPED；多条 → 拆成子 item；1 条 → 物化
      if (normalized.payloads.length === 0) {
        await this.finishItem(
          job.id,
          job.batchJobId,
          $Enums.ImportItemJobStatus.SKIPPED,
          {
            completedAt: new Date(),
            lastErrorCode: 'no_payloads',
            lastError: '适配器未返回标准活动载荷',
          },
        );
      } else if (normalized.payloads.length > 1) {
        // 多条 → 拆成子 item
        await this.fanOutCanonicalPayloads({
          jobId: job.id,
          batchJobId: job.batchJobId,
          userId: job.userId,
          sourceObjectId: job.sourceObjectId,
          payloads: normalized.payloads,
        });
      } else {
        // 如果只有一条，则物化
        completedNormally = await this.processCanonicalPayload({
          jobId: job.id,
          batchJobId: job.batchJobId,
          userId: job.userId,
          sourceObjectId: job.sourceObjectId,
          payload: normalized.payloads[0]!,
          sourceMetadata,
          thirdPartyActivityId,
        });
      }
    } else {
      throw new Error('No normalization input or direct payload resolved');
    }

    if (completedNormally) {
      this.logImportPipelineEvent({
        batchJobId: job.batchJobId,
        itemJobId: job.id,
        userId: job.userId,
        stage: $Enums.ImportPipelineStage.COMPLETED,
        message: `导入项处理完成，耗时=${Date.now() - args.startedAt}ms`,
      });
    }
    return thirdPartyActivityId;
  }

  /**
   * 处理失败：FAILED + 退避；次数用尽变 DEAD。
   * 已 READY 的旧 Activity 不改；租约丢失则放弃写库。
   */
  private async completeUnavailableItem(
    job: ClaimedImportItemJob,
    args: {
      error: ImportSourceDataUnavailableError | null;
      routeToOrigin: boolean;
      diagnostic: string;
      code: string;
    },
  ) {
    const lockToken = this.activeLeaseTokens.get(job.id);
    const work = async (tx: Prisma.TransactionClient) => {
      if (lockToken && this.revisionedItems.has(job.id)) {
        const current = await this.importJobs.itemJobs(tx).findFirst({
          where: { id: job.id, lockToken },
          select: {
            sourceRevision: true,
            sourceObject: { select: { importRevision: true } },
          },
        });
        if (!current) return false;
        if (current.sourceObject.importRevision !== current.sourceRevision) {
          await this.importJobs.finishRevisionedItem(
            {
              id: job.id,
              lockToken,
              data: {
                status: 'SKIPPED',
                lockToken: null,
                leaseExpiresAt: null,
              },
            },
            tx,
          );
          return false;
        }
      }
      // Fence both the item completion and source routing with the current lease.
      const result = await this.importJobs.itemJobs(tx).updateMany({
        where: {
          id: job.id,
          userId: job.userId,
          ...(lockToken ? { lockToken } : {}),
        },
        data: {
          status: 'SKIPPED',
          attempts: { increment: 1 },
          analysisRequired: false,
          outcome: 'UPSTREAM_DATA_UNAVAILABLE',
          lastErrorCode: args.code,
          lastError: args.diagnostic,
          completedAt: new Date(),
          lockToken: null,
          leaseExpiresAt: null,
        },
      });
      if (result.count !== 1) return false;
      if (args.routeToOrigin) {
        await this.externalActivityRouter.routePersistedIntervalsDiscovery(
          {
            userId: job.userId,
            sourceObjectId: job.sourceObjectId,
            reason: 'fallback',
            confirmedOriginUnavailable: true,
          },
          tx,
        );
      } else {
        await this.externalActivityRouter.keepUnavailableSource(
          {
            userId: job.userId,
            sourceObjectId: job.sourceObjectId,
            error: args.error!,
          },
          tx,
        );
        await this.externalActivityMirrors.markOriginImportFailed(
          {
            userId: job.userId,
            sourceObjectId: job.sourceObjectId,
            reason: 'UPSTREAM_DATA_UNAVAILABLE',
          },
          tx,
        );
      }
      await this.importBatchService.refreshBatchProgress(
        job.batchJobId,
        tx,
        'SKIPPED',
      );
      return true;
    };
    const identity =
      lockToken && this.revisionedItems.has(job.id)
        ? await this.importJobs.itemJobs().findUnique({
            where: { id: job.id },
            select: { userId: true, sourceKind: true, sourceUid: true },
          })
        : null;
    const completed = identity
      ? await this.importJobs.withSourceLocks(
          { ...identity, sourceUids: [identity.sourceUid] },
          work,
        )
      : await this.prisma.$transaction(work);
    if (!completed) return;
    this.logImportPipelineEvent({
      batchJobId: job.batchJobId,
      itemJobId: job.id,
      userId: job.userId,
      stage: $Enums.ImportPipelineStage.COMPLETED,
      message:
        'Source data unavailable; retained source without materializing an activity',
      data: { code: importLogCode(args.code) },
      level: 'WARN',
    });
  }

  private async failClaimedItem(
    job: ClaimedImportItemJob,
    error: unknown,
    thirdPartyActivityId?: number,
  ) {
    const unavailable =
      error instanceof ImportSourceDataUnavailableError ? error : null;
    const sourceFetch = error instanceof ImportSourceFetchError ? error : null;
    const fetchOutcome =
      sourceFetch &&
      (sourceFetch.status === 401 || sourceFetch.status === 403
        ? 'UPSTREAM_ACCESS_DENIED'
        : 'UPSTREAM_FETCH_FAILED');
    const routeToOrigin =
      job.sourceKind === 'INTERVALS_ICU' &&
      error instanceof IntervalsIcuApiError &&
      getExternalActivityOriginRoutingExtension()?.matchesUnavailableOriginError?.(
        {
          discoveryProvider: job.sourceKind,
          status: error.status,
          message: error.message,
          body: error.body,
        },
      ) === true;
    if (unavailable || routeToOrigin) {
      const lockToken = this.activeLeaseTokens.get(job.id);
      const current = await this.importJobs.itemJobs().findFirst({
        where: {
          id: job.id,
          userId: job.userId,
          ...(lockToken ? { lockToken } : {}),
        },
        select: { attempts: true },
      });
      if (!current) return;
      const maxAttempts =
        this.configService.get<number>('importItemWorker.maxAttempts') ?? 6;
      if (!unavailable?.retryable || current.attempts + 1 >= maxAttempts) {
        const diagnostic =
          routeToOrigin && error instanceof IntervalsIcuApiError
            ? `${error.message}${error.body ? `: ${error.body}` : ''}`
                .replace(/\s+/g, ' ')
                .slice(0, 2_000)
            : unavailable!.message;
        await this.completeUnavailableItem(job, {
          error: unavailable,
          routeToOrigin,
          diagnostic,
          code: unavailable?.code ?? 'INTERVALS_ICU_ORIGIN_DATA_UNAVAILABLE',
        });
        return;
      }
    }
    const revisionToken = this.activeLeaseTokens.get(job.id);
    if (revisionToken && this.revisionedItems.has(job.id)) {
      const identity = await this.importJobs.itemJobs().findUnique({
        where: { id: job.id },
        select: {
          userId: true,
          sourceKind: true,
          sourceObject: { select: { sourceUid: true } },
        },
      });
      if (!identity) return;
      await this.importJobs.withSourceLocks(
        { ...identity, sourceUids: [identity.sourceObject.sourceUid] },
        async (tx) => {
          const current = await this.importJobs
            .itemJobs(tx)
            .findFirst({ where: { id: job.id, lockToken: revisionToken } });
          if (!current) return;
          const attempts = current.attempts + 1;
          const invalidAuthorization =
            error instanceof Error &&
            [
              'IMPORT_AUTHORIZATION_CHANGED',
              'IMPORT_ACCOUNT_NO_LONGER_WRITABLE',
            ].includes(error.message);
          const permanentTrackFile = resolvePermanentTrackFileError(error);
          const terminal =
            invalidAuthorization ||
            error instanceof ImportIdentityConflictError ||
            Boolean(permanentTrackFile) ||
            sourceFetch?.retryable === false ||
            attempts >=
              (this.configService.get<number>('importItemWorker.maxAttempts') ??
                6);
          const result = await this.importJobs.finishRevisionedItem(
            {
              id: job.id,
              lockToken: revisionToken,
              data: {
                status: invalidAuthorization
                  ? 'SKIPPED'
                  : terminal
                    ? 'DEAD'
                    : 'FAILED',
                ...(invalidAuthorization
                  ? { outcome: 'AUTHORIZATION_CHANGED' }
                  : { outcome: fetchOutcome }),
                attempts,
                lastError:
                  error instanceof Error ? error.message : String(error),
                lastErrorCode:
                  error instanceof ImportIdentityConflictError
                    ? error.code
                    : (permanentTrackFile?.code ??
                      unavailable?.code ??
                      sourceFetch?.code ??
                      null),
                completedAt: terminal ? new Date() : null,
                availableAt: new Date(Date.now() + backoffMs(attempts)),
                lockToken: null,
                leaseExpiresAt: null,
              },
            },
            tx,
          );
          if (!result.requeued && !invalidAuthorization) {
            if (
              thirdPartyActivityId &&
              !(error instanceof ImportIdentityConflictError)
            ) {
              await this.thirdPartyActivityService.markImportFailed(
                thirdPartyActivityId,
                error instanceof Error ? error.message : String(error),
                tx,
              );
            }
            if (terminal && this.extension)
              await this.extension.afterTerminalFailure(
                {
                  userId: job.userId,
                  sourceObjectId: job.sourceObjectId,
                  sourceKind: job.sourceKind,
                },
                tx,
              );
            this.logImportPipelineEvent({
              batchJobId: job.batchJobId,
              itemJobId: job.id,
              userId: job.userId,
              stage: 'FAILED',
              level: 'ERROR',
              message: 'Import revision failed',
              data: { errorId: importErrorId(error) },
            });
          }
          if (!result.requeued && !invalidAuthorization && current.activityId) {
            await tx.activity.updateMany({
              where: {
                id: current.activityId,
                userId: job.userId,
                processingStatus: { not: 'READY' },
              },
              data: {
                processingStatus: terminal ? 'FAILED' : 'PARTIAL_FAILED',
                processingUpdatedAt: new Date(),
                readyAt: null,
              },
            });
          }
        },
      );
      this.logger.warn(`Import revision failed or superseded: item=${job.id}`);
      return;
    }
    const identityConflict =
      error instanceof ImportIdentityConflictError ? error : null;
    const permanentTrackFile = resolvePermanentTrackFileError(error);
    const permanent =
      Boolean(identityConflict) ||
      Boolean(permanentTrackFile) ||
      sourceFetch?.retryable === false;
    const errorCode =
      identityConflict?.code ??
      permanentTrackFile?.code ??
      unavailable?.code ??
      sourceFetch?.code;
    const msg = error instanceof Error ? error.message : String(error);
    const lockToken = this.activeLeaseTokens.get(job.id);
    const maxAttempts =
      this.configService.get<number>('importItemWorker.maxAttempts') ?? 6;
    const row = await this.prisma.$transaction(
      async (tx) => {
        const items = this.importJobs.itemJobs(tx);
        const result = await items.updateMany({
          where: { id: job.id, ...(lockToken ? { lockToken } : {}) },
          data: {
            status: permanent ? 'DEAD' : 'FAILED',
            attempts: { increment: 1 },
            lastError: msg,
            outcome: fetchOutcome,
            ...(errorCode && { lastErrorCode: errorCode }),
            completedAt: permanent ? new Date() : null,
            lockToken: null,
            leaseExpiresAt: null,
          },
        });
        if (result.count !== 1) return null;
        const current = await items.findUnique({
          where: { id: job.id },
          select: { attempts: true, activityId: true },
        });
        if (!current) return null;
        const terminal = permanent || current.attempts >= maxAttempts;
        if (!permanent) {
          await items.update({
            where: { id: job.id },
            data: terminal
              ? { status: 'DEAD', completedAt: new Date() }
              : {
                  availableAt: new Date(
                    Date.now() + backoffMs(current.attempts),
                  ),
                },
          });
        }
        if (terminal)
          await this.importBatchService.refreshBatchProgress(
            job.batchJobId,
            tx,
            lockToken ? 'DEAD' : undefined,
          );
        if (current.activityId) {
          // Keep READY activities visible when staging fails; update in-flight
          // activity state inside the same transaction after batch locking.
          await tx.activity.updateMany({
            where: {
              id: current.activityId,
              userId: job.userId,
              processingStatus: { not: $Enums.ActivityProcessingStatus.READY },
            },
            data: {
              processingStatus: terminal
                ? $Enums.ActivityProcessingStatus.FAILED
                : $Enums.ActivityProcessingStatus.PARTIAL_FAILED,
              processingUpdatedAt: new Date(),
              readyAt: null,
            },
          });
        }
        return current;
      },
      { timeout: 15_000 },
    );
    if (!row) {
      this.logger.warn(`[导入项] 失败结果未写入：租约已转移，item=${job.id}`);
      return;
    }
    const attempts = row.attempts ?? 0;

    const terminal = permanent || attempts >= maxAttempts;

    if (thirdPartyActivityId && !identityConflict) {
      await this.thirdPartyActivityService.markImportFailed(
        thirdPartyActivityId,
        msg,
      );
    }

    const logCode = importLogCode(errorCode);
    this.logImportPipelineEvent({
      batchJobId: job.batchJobId,
      itemJobId: job.id,
      userId: job.userId,
      stage: $Enums.ImportPipelineStage.FAILED,
      message: 'Import item failed',
      data: {
        batchId: job.batchJobId,
        itemId: job.id,
        errorId: importLogId(msg),
        errorCode: logCode,
        attempts,
        maxAttempts,
        terminal,
      },
      level: 'ERROR',
    });

    if (terminal) {
      reportServerErrorSafely(this.errorReporter, importReportError(msg), {
        source: 'worker_dead',
        workerName: 'import-item',
        errorCode: logCode,
        userId: job.userId,
        jobId: job.id,
        batchId: job.batchJobId,
        itemId: job.id,
        attempts,
        maxAttempts,
      });
      if (this.extension) {
        await this.extension.afterTerminalFailure({
          userId: job.userId,
          sourceObjectId: job.sourceObjectId,
          sourceKind: job.sourceKind,
        });
      }
    }
  }
  /**
   * 处理导入项任务队列中的任务
   */
  private async drain() {
    if (this.stopping || this.activeDrain) return;
    this.activeDrain = this.consumeBatches();
    try {
      await this.activeDrain;
    } finally {
      this.activeDrain = null;
    }
  }

  private async consumeBatches() {
    const batchSize =
      this.configService.get<number>('importItemWorker.batchSize') ?? 10;
    const concurrency =
      this.configService.get<number>('importItemWorker.concurrency') ?? 3;
    const progress = new WorkerDrainProgress(
      this.logger,
      '导入项队列',
      async () => ({
        remaining: await this.importJobs.itemJobs().count({
          where: {
            status: {
              in: [
                $Enums.ImportItemJobStatus.QUEUED,
                $Enums.ImportItemJobStatus.NORMALIZING,
                $Enums.ImportItemJobStatus.DEDUPING,
                $Enums.ImportItemJobStatus.MATERIALIZING,
                $Enums.ImportItemJobStatus.PARQUET_BUILDING,
                $Enums.ImportItemJobStatus.ANALYZING,
                $Enums.ImportItemJobStatus.FAILED,
              ],
            },
          },
        }),
      }),
    );

    // The heartbeat begins in processJob. Avoid spending a lease waiting
    // behind long-running siblings that already occupy all available slots.
    const limit = Math.max(
      1,
      Math.floor(Math.min(batchSize, concurrency)) || 1,
    );
    while (!this.stopping) {
      const batch = await this.claimBatch(limit);
      if (!batch.length) return;
      await progress.runBatch(
        batch,
        (job) =>
          `批次ID=${job.batchJobId} 导入项ID=${job.id} 用户ID=${job.userId}`,
        (job) =>
          this.stopping ? this.releaseUnstarted(job) : this.processJob(job),
      );
    }
  }

  private async releaseUnstarted(job: ClaimedImportItemJob) {
    if (!job.lockToken) return;
    await this.importJobs.itemJobs().updateMany({
      where: {
        id: job.id,
        userId: job.userId,
        status: 'NORMALIZING',
        lockToken: job.lockToken,
      },
      data: {
        status: 'QUEUED',
        availableAt: new Date(),
        lockToken: null,
        leaseExpiresAt: null,
      },
    });
  }
}

export function resolvePermanentTrackFileError(
  error: unknown,
): { code: string } | null {
  const mapped = mapTrackFileRequestError(error);
  if (!mapped) return null;
  const response = mapped.getResponse();
  if (!response || typeof response !== 'object') return null;
  const record = response as {
    code?: unknown;
    data?: { retryable?: unknown };
  };
  if (
    typeof record.code === 'string' &&
    record.code.length > 0 &&
    record.data?.retryable === false
  ) {
    return { code: record.code };
  }
  return null;
}
