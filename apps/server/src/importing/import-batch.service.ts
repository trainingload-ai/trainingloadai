import {
  IMPORT_ACTIVITY_START_IN_FUTURE,
  ImportSourceObjectType,
  importJsonValue,
  asImportJsonRecord,
  redactImportIdentifierForLog,
  redactImportLogData,
} from './import-item-job.types';
import { isImportRegistrationReady } from './import-registration';
import type { IntervalsAuthorization } from '@/integrations/intervals-icu/intervals-icu-authorization';
import { createHash, randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { ImportingJobService } from './importing-job.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { STORAGE_PORT, type StoragePort } from '@/storage/storage.port';
import { redactStorageKeyForLog } from '@/storage/storage-path';
import { I18nService } from 'nestjs-i18n';
import {
  $Enums,
  ImportBatchJobStatus,
  ImportItemJobStatus,
  ImportPipelineStage,
  ImportSourceKind,
  Prisma,
  ThirdPartyProvider,
  type ImportBatchJob,
} from '@prisma/client';
import type { IntervalsIcuActivityListItem } from '@/integrations/intervals-icu/intervals-icu.client';
import { forEachWithConcurrency } from '@/utils/async-concurrency.util';
import { formatSafeErrorCode } from '@/utils/safe-error-code';
import { ExternalActivitySourceRouter } from './external-activity-source-router.service';
import { webhookContentChecksum } from '@/integrations/external-provider/external-provider-webhook-inbox.service';

const ACTIVE_IMPORT_ITEM_STATUSES = [
  ImportItemJobStatus.QUEUED,
  ImportItemJobStatus.NORMALIZING,
  ImportItemJobStatus.DEDUPING,
  ImportItemJobStatus.MATERIALIZING,
  ImportItemJobStatus.PARQUET_BUILDING,
  ImportItemJobStatus.ANALYZING,
  ImportItemJobStatus.FAILED,
];
const NON_REGISTERABLE_BATCH_STATUSES = new Set<ImportBatchJobStatus>([
  ImportBatchJobStatus.POST_PROCESSING,
  ImportBatchJobStatus.COMPLETED,
  ImportBatchJobStatus.PARTIAL_FAILED,
  ImportBatchJobStatus.FAILED,
  ImportBatchJobStatus.CANCELLED,
]);
const IMPORT_SOURCE_REGISTRATION_CONCURRENCY = 4;
const EXTERNAL_ARCHIVE_REGISTER_CHUNK_SIZE = 200;
const EXTERNAL_ARCHIVE_REGISTER_TX_TIMEOUT_MS = 30_000;
const EXTERNAL_ARCHIVE_REGISTER_TX_MAX_WAIT_MS = 10_000;
const EXTERNAL_ARCHIVE_BATCH_LOCK_TX_TIMEOUT_MS = 15_000;
const EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE = 500;
const EVENT_LOOP_YIELD_INTERVAL = 1_000;
const UNPUBLISHED_CONFLICT_RECHECK_ATTEMPTS = 5;
const UNPUBLISHED_CONFLICT_RECHECK_DELAY_MS = 25;

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES = {
  SOURCE_MISSING: 'IMPORT_SOURCE_MISSING',
  SOURCE_FILE_KEY_MISSING: 'IMPORT_SOURCE_FILE_KEY_MISSING',
  SOURCE_UNPUBLISHED_CONFLICT: 'IMPORT_SOURCE_UNPUBLISHED_CONFLICT',
  REGISTRATION_INCOMPLETE: 'IMPORT_REGISTRATION_INCOMPLETE',
} as const;

export type ExternalArchiveRegistrationErrorCode =
  (typeof EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES)[keyof typeof EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES];

const SAFE_REGISTRATION_ERROR_CODE_SET = new Set<string>(
  Object.values(EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES),
);

function createArchiveRegistrationCause(
  code: ExternalArchiveRegistrationErrorCode,
): Error & { code: ExternalArchiveRegistrationErrorCode } {
  return Object.assign(new Error(code), { code });
}

function extractRegistrationErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && SAFE_REGISTRATION_ERROR_CODE_SET.has(code)) {
    return code;
  }
  return undefined;
}

/**
 * Thrown when chunked external archive registration fails partway through.
 * Carries `committedFileKeys` so callers never delete storage objects that are
 * already referenced by earlier committed chunks.
 */
export class ExternalArchiveRegistrationError extends Error {
  readonly code?: string;
  readonly committedFileKeys: string[];
  readonly cause?: unknown;

  constructor(
    message: string,
    committedFileKeys: string[],
    cause: unknown,
    readonly registrationToken?: string,
    code?: string,
  ) {
    super(message);
    this.name = 'ExternalArchiveRegistrationError';
    this.committedFileKeys = committedFileKeys;
    this.cause = cause;
    if (typeof code === 'string' && code) {
      this.code = code;
    } else if (
      cause &&
      typeof cause === 'object' &&
      typeof (cause as { code?: unknown }).code === 'string'
    ) {
      this.code = (cause as { code: string }).code;
    }
  }
}

/**
 * 第三方导入批次原因
 * initial：用户新建、重新授权或更新第三方连接后，拉最近 60 天
 * manual：用户手动触发，拉指定时间窗口
 * scheduled：定时任务触发，拉指定时间窗口
 * backfill：用户手动触发，拉指定时间窗口
 * webhook：第三方 Webhook 触发，拉指定时间窗口
 */
type ThirdPartyImportReason =
  | 'initial'
  | 'manual'
  | 'scheduled'
  | 'webhook'
  | 'backfill';

function fileSourceUid(file: Express.Multer.File, userId: string) {
  // 文件来源没有外部 id，用用户 id + 文件名 + 内容 hash 生成稳定幂等键。
  const hash = createHash('sha1')
    .update(userId)
    .update('|')
    .update(file.originalname ?? '')
    .update('|')
    .update(file.buffer ?? Buffer.alloc(0))
    .digest('hex');
  return `file:${hash}`;
}

/** 使用用户 ID + Intervals.icu 活动 ID 生成稳定的导入源标识。 */
function intervalsIcuSourceUid(
  userId: string,
  externalId: string,
  authorization?: IntervalsAuthorization,
) {
  return authorization
    ? `intervals_icu:${userId}:account:${encodeURIComponent(authorization.athleteId)}:grant:${stableChecksum(authorization.revision)}:${externalId}`
    : `intervals_icu:${userId}:${externalId}`;
}

type IntervalsIcuDiscoveredImport = {
  externalId: string;
  activity: IntervalsIcuActivityListItem;
  checksum: string;
  sourceUid: string;
};

/**
 * 把 Intervals.icu 摘要中的开始时间写成可索引的时间线字段。
 * 优先使用带时区的 start_date；仅有当地时间时按 UTC 保存其墙钟值，
 * 这样至少能稳定排序，原始值仍完整保留在 rawPayload 中供展示和匹配。
 */
function intervalsIcuTimelineStartTime(
  activity: IntervalsIcuActivityListItem,
): Date | null {
  const raw = String(
    activity.start_date ?? activity.start_date_local ?? '',
  ).trim();
  if (!raw) return null;
  const hasTimeZone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const parsed = new Date(hasTimeZone ? raw : `${raw}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 将 Intervals.icu 活动列表项标准化为导入候选。
 * sourceUid 为 intervals_icu:${userId}:${externalId}
 * checksum 为 activity 的稳定校验和
 * @param userId 用户ID
 * @param activities Intervals.icu 活动列表项
 * @returns Intervals.icu 活动列表项标准化为导入候选
 */
function discoverIntervalsIcuActivities(
  userId: string,
  activities: IntervalsIcuActivityListItem[],
  authorization?: IntervalsAuthorization,
): IntervalsIcuDiscoveredImport[] {
  const discovered: IntervalsIcuDiscoveredImport[] = [];
  for (const activity of activities) {
    const externalId = String(activity.id ?? '').trim();
    if (!externalId) continue;
    discovered.push({
      externalId,
      activity,
      checksum: stableChecksum(activity),
      sourceUid: intervalsIcuSourceUid(userId, externalId, authorization),
    });
  }
  return discovered;
}

export type ExternalArchiveRegistrationArgs = {
  batchJobId: string;
  userId: string;
  sourceKind: ImportSourceKind;
  provider: ThirdPartyProvider;
  accountRef?: string | null;
  files: ExternalArchiveImportFile[];
  completedRequestContext: Record<string, unknown>;
  emptySummary: Record<string, unknown>;
  runningSummary: Record<string, unknown>;
};

export type ExternalArchiveRegistrationResult = ImportBatchJob & {
  /** Only true for the caller that durably published (including an empty archive). */
  published: boolean;
  unpublishedReason?:
    | 'ALREADY_TERMINAL'
    | 'ALREADY_PUBLISHED'
    | 'LOST_OWNERSHIP'
    | 'MANIFEST_MISMATCH'
    | 'EMPTY_REPLAY_IGNORED';
  alreadyTerminal?: boolean;
  /** Total queued items in this batch (including items persisted in prior chunks). */
  queuedCount: number;
  /** Items newly inserted during this invocation. */
  newlyQueuedCount: number;
  /** On rejection includes all supplied keys, even committed ones. Always recheck references. */
  unusedFileKeys: string[];
};

function registrationLeaseExpiry() {
  return new Date(Date.now() + 5 * 60_000).toISOString();
}

/**
 * Merge updated archive requestContext while preserving unfinished deferred
 * cleanup metadata written by deployment adapters (e.g. `pendingOrphanCleanup`
 * or `archive.archiveCleanupPending`). Completed/retired transient fields such
 * as download ciphertexts are not copied forward.
 */
function mergeExternalArchiveRequestContext(
  existingRequestContext: unknown,
  incomingRequestContext: Record<string, unknown>,
): Record<string, unknown> {
  const existing = asImportJsonRecord(existingRequestContext);
  const merged: Record<string, unknown> = {
    ...incomingRequestContext,
  };

  if (
    !('pendingOrphanCleanup' in incomingRequestContext) &&
    existing.pendingOrphanCleanup != null
  ) {
    merged.pendingOrphanCleanup = existing.pendingOrphanCleanup;
  }

  const existingArchive = asImportJsonRecord(existing.archive);
  if (existingArchive.archiveCleanupPending === true) {
    const incomingArchive = asImportJsonRecord(incomingRequestContext.archive);
    if (!('archiveCleanupPending' in incomingArchive)) {
      merged.archive = {
        ...incomingArchive,
        archiveCleanupPending: true,
        ...(existingArchive.fileKey != null && !('fileKey' in incomingArchive)
          ? { fileKey: existingArchive.fileKey }
          : {}),
        ...(existingArchive.archiveCleanupAttempts != null &&
        !('archiveCleanupAttempts' in incomingArchive)
          ? { archiveCleanupAttempts: existingArchive.archiveCleanupAttempts }
          : {}),
        ...(existingArchive.archiveCleanupClaimUntil != null &&
        !('archiveCleanupClaimUntil' in incomingArchive)
          ? {
              archiveCleanupClaimUntil:
                existingArchive.archiveCleanupClaimUntil,
            }
          : {}),
        ...(existingArchive.archiveRetainedUntil != null &&
        !('archiveRetainedUntil' in incomingArchive)
          ? { archiveRetainedUntil: existingArchive.archiveRetainedUntil }
          : {}),
      };
    }
  }

  return merged;
}

function hasRegistrationLease(state: Record<string, unknown>): boolean {
  return (
    typeof state.registrationLeaseExpiresAt === 'string' &&
    Date.parse(state.registrationLeaseExpiresAt) > Date.now()
  );
}

function isTerminalRegistration(batch: ImportBatchJob): boolean {
  const state = asImportJsonRecord(batch.summary);
  if (state.registrationAbandoned === true) return true;
  if (batch.status === 'FAILED' && state.registrationPublished === false)
    return state.retryable === false;
  return NON_REGISTERABLE_BATCH_STATUSES.has(batch.status);
}

/** Compare supplied JSON fields under the batch lock, including nested lease fields. */
function matchesExpectedPatch(
  actual: unknown,
  expected?: Record<string, unknown>,
): boolean {
  if (!expected) return true;
  const record = asImportJsonRecord(actual);
  return Object.entries(expected).every(([key, value]) => {
    if (!Object.prototype.hasOwnProperty.call(record, key)) return false;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested = record[key];
      return (
        !!nested &&
        typeof nested === 'object' &&
        !Array.isArray(nested) &&
        matchesExpectedPatch(nested, asImportJsonRecord(value))
      );
    }
    return isDeepStrictEqual(record[key], value);
  });
}

export type ExternalArchiveImportFile = {
  sourceUid: string;
  externalId?: string | null;
  fileName: string;
  fileKey: string;
  checksum: string;
  size: number;
  archivePath: string;
  objectType:
    | typeof ImportSourceObjectType.THIRD_PARTY_ACTIVITY_FILE
    | typeof ImportSourceObjectType.THIRD_PARTY_HEALTH_FILE
    | typeof ImportSourceObjectType.THIRD_PARTY_MIXED_FIT;
  metadata?: Record<string, unknown>;
};

export type ExternalProviderImportCandidate = {
  sourceUid: string;
  externalId: string;
  accountRef?: string | null;
  objectType: string;
  rawChecksum?: string | null;
  /** Producer-owned stable input version; excludes leases and scheduling metadata. */
  inputRevision?: string;
  rawPayload?: unknown;
  metadata?: unknown;
  sourceRef?: unknown;
  timelineTitle?: string | null;
  timelineStartTime?: Date | null;
};

type ExternalProviderImportBatchArgs = {
  userId: string;
  sourceKind: ImportSourceKind;
  provider: ThirdPartyProvider;
  candidates: ExternalProviderImportCandidate[];
  totalDiscovered?: number;
  requestContext: Record<string, unknown>;
  skipCompletedUnchanged?: boolean;
  reuseRunningBatch?: boolean;
};

function toSafeJson<T>(value: T) {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value)) as T;
}

function stableChecksum(value: unknown) {
  return createHash('sha256')
    .update(JSON.stringify(toSafeJson(value)))
    .digest('hex');
}

function publicImportProgress(value: unknown) {
  const state = asImportJsonRecord(value);
  const result: Record<string, string | boolean | number> = {};
  if (typeof state.stage === 'string' && /^[A-Z_]{1,48}$/.test(state.stage))
    result.stage = state.stage;
  if (typeof state.retryable === 'boolean') result.retryable = state.retryable;
  if (
    typeof state.archiveRetainedUntil === 'string' &&
    Number.isFinite(Date.parse(state.archiveRetainedUntil))
  ) {
    result.archiveRetainedUntil = new Date(
      state.archiveRetainedUntil,
    ).toISOString();
  }
  return result;
}

// Recovery context and registration credentials are private, including fields
// added by deployment adapters. Only expose the progress API's public fields.
function redactImportRequestContext(value: unknown) {
  if (value == null) return null;
  const context = asImportJsonRecord(value);
  const result: Record<string, unknown> = publicImportProgress(context);
  for (const field of ['source', 'region', 'reason']) {
    const label = context[field];
    if (typeof label === 'string' && /^[a-z_-]{1,64}$/i.test(label))
      result[field] = label;
  }
  if (context.archive) result.archive = publicImportProgress(context.archive);
  return result;
}

function publicImportSummary(value: unknown) {
  if (value == null) return null;
  const summary = asImportJsonRecord(value);
  const result = publicImportProgress(summary);
  if (
    typeof summary.error === 'string' &&
    /^(?:[A-Z_]{1,64}|P\d{4})$/.test(summary.error)
  )
    result.error = summary.error;
  for (const field of [
    'discoveredCount',
    'queuedCount',
    'duplicateCount',
    'ignoredNonActivityCount',
    'downloadedBytes',
    'activityFileCount',
    'healthFileCount',
    'mixedFileCount',
    'registeredCount',
    'newlyQueuedCount',
    'alreadyRegisteredCount',
    'duplicateInputCount',
  ]) {
    if (typeof summary[field] === 'number') result[field] = summary[field];
  }
  return result;
}

@Injectable()
export class ImportBatchService {
  private readonly logger = new Logger(ImportBatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly i18n: I18nService,
    private readonly importJobs: ImportingJobService,
    private readonly users: UserQueryService,
    private readonly externalActivityRouter: ExternalActivitySourceRouter,
  ) {}

  private logImportPipelineEvent(args: {
    batchJobId?: string | null;
    itemJobId?: string | null;
    postProcessJobId?: string | null;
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
      args.postProcessJobId ? `postProcess=${args.postProcessJobId}` : null,
      args.userId ? `user=${args.userId}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const safeData = redactImportLogData(args.data);
    const dataSuffix =
      safeData != null && Object.keys(safeData).length > 0
        ? ` data=${JSON.stringify(safeData)}`
        : '';
    const line = `[导入批次] ${ctx} ${args.message}${dataSuffix}`;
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
   * 断言导入批次的所有权
   * @param batchJobId 导入批次ID
   * @param userId 用户ID
   * @returns 导入批次
   */
  private async assertBatchOwnership(batchJobId: string, userId: string) {
    const batch = await this.importJobs.batchJobs().findFirst({
      where: {
        id: batchJobId,
        userId,
      },
      select: {
        id: true,
        userId: true,
      },
    });

    if (!batch) {
      throw new NotFoundException(
        this.i18n.t('common.error.import_batch_not_found'),
      );
    }

    return batch;
  }
  /**
   * 判断当前用户是否可以导入，通过检查用户是否被删除来判断 accountDeletionRequestedAt 来表明用户是否被删除
   * @param userId 用户ID
   * @returns 用户是否可以导入
   */
  async assertUserCanImport(userId: string, tx?: Prisma.TransactionClient) {
    const user = await this.users.users(tx).findUnique({
      where: { id: userId },
      select: { accountDeletionRequestedAt: true },
    });
    if (!user || user.accountDeletionRequestedAt) {
      throw new Error('ACCOUNT_DELETION_IN_PROGRESS');
    }
  }

  /**
   * Batch-load import discovery state across source objects, item jobs
   * (including derived child items via sourceObjectId and `#0` UIDs), and
   * active materialized activity sources to avoid N+1 queries.
   * Automatically chunks large sourceUid lists to stay well below PostgreSQL's
   * 65,535 bind-parameter limit.
   */
  private async loadImportDiscoveryState(args: {
    userId: string;
    sourceKind: ImportSourceKind;
    sourceUids: string[];
    registeringBatchId?: string;
    tx?: Prisma.TransactionClient;
  }) {
    const sourceUids = Array.from(new Set(args.sourceUids));
    if (sourceUids.length === 0) {
      return {
        sourceObjectsByUid: new Map<
          string,
          {
            id: string;
            sourceUid: string;
            fileKey: string | null;
            rawStorageKey: string | null;
            importRevision: string | null;
            rawChecksum: string | null;
            metadata: Prisma.JsonValue;
          }
        >(),
        completedSourceUids: new Set<string>(),
        runningSourceUids: new Set<string>(),
        publishedRunningSourceUids: new Set<string>(),
        unpublishedRunningSourceUids: new Set<string>(),
      };
    }
    if (sourceUids.length <= EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE) {
      return this.loadImportDiscoveryStateChunk({ ...args, sourceUids });
    }

    const sourceObjectsByUid = new Map<
      string,
      {
        id: string;
        sourceUid: string;
        fileKey: string | null;
        rawStorageKey: string | null;
        importRevision: string | null;
        rawChecksum: string | null;
        metadata: Prisma.JsonValue;
      }
    >();
    const completedSourceUids = new Set<string>();
    const runningSourceUids = new Set<string>();
    const publishedRunningSourceUids = new Set<string>();
    const unpublishedRunningSourceUids = new Set<string>();

    for (
      let offset = 0;
      offset < sourceUids.length;
      offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
    ) {
      const chunk = sourceUids.slice(
        offset,
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
      );
      const chunkState = await this.loadImportDiscoveryStateChunk({
        ...args,
        sourceUids: chunk,
      });
      for (const [uid, sourceObject] of chunkState.sourceObjectsByUid) {
        sourceObjectsByUid.set(uid, sourceObject);
      }
      for (const uid of chunkState.completedSourceUids) {
        completedSourceUids.add(uid);
      }
      for (const uid of chunkState.runningSourceUids) {
        runningSourceUids.add(uid);
      }
      for (const uid of chunkState.publishedRunningSourceUids) {
        publishedRunningSourceUids.add(uid);
      }
      for (const uid of chunkState.unpublishedRunningSourceUids) {
        unpublishedRunningSourceUids.add(uid);
      }
      if (
        !args.tx &&
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE < sourceUids.length
      ) {
        await yieldEventLoop();
      }
    }

    return {
      sourceObjectsByUid,
      completedSourceUids,
      runningSourceUids,
      publishedRunningSourceUids,
      unpublishedRunningSourceUids,
    };
  }

  private async loadImportDiscoveryStateChunk(args: {
    userId: string;
    sourceKind: ImportSourceKind;
    sourceUids: string[];
    registeringBatchId?: string;
    tx?: Prisma.TransactionClient;
  }) {
    const sourceUids = args.sourceUids;
    const sourceObjects = await this.importJobs
      .sourceObjects(args.tx)
      .findMany({
        where: {
          userId: args.userId,
          sourceKind: args.sourceKind,
          sourceUid: { in: sourceUids },
        },
        select: {
          id: true,
          sourceUid: true,
          fileKey: true,
          rawStorageKey: true,
          importRevision: true,
          rawChecksum: true,
          metadata: true,
        },
      });

    const sourceUidSet = new Set(sourceUids);
    const sourceUidByObjectId = new Map(
      sourceObjects.map((source) => [source.id, source.sourceUid]),
    );
    const sourceObjectIds = [...sourceUidByObjectId.keys()];

    const baseUidByDerivedZeroUid = new Map<string, string>();
    const expandedSourceUids = [...sourceUids];
    for (const sourceUid of sourceUids) {
      const derivedZero = `${sourceUid}#0`;
      if (!sourceUidSet.has(derivedZero)) {
        baseUidByDerivedZeroUid.set(derivedZero, sourceUid);
        expandedSourceUids.push(derivedZero);
      }
    }

    const sourceMatchWhere =
      sourceObjectIds.length > 0
        ? {
            OR: [
              { sourceUid: { in: expandedSourceUids } },
              { sourceObjectId: { in: sourceObjectIds } },
            ],
          }
        : { sourceUid: { in: expandedSourceUids } };

    const [itemJobs, activeSources] = await Promise.all([
      this.importJobs.itemJobs(args.tx).findMany({
        where: {
          userId: args.userId,
          sourceKind: args.sourceKind,
          ...sourceMatchWhere,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          sourceUid: true,
          sourceObjectId: true,
          status: true,
          sourceRevision: true,
          batchJobId: true,
          batchJob: { select: { status: true, summary: true } },
          outcome: true,
          lastErrorCode: true,
        },
      }),
      (args.tx ?? this.prisma).activitySource.findMany({
        where: {
          userId: args.userId,
          sourceKind: args.sourceKind,
          isActive: true,
          ...sourceMatchWhere,
        },
        select: {
          sourceUid: true,
          sourceObjectId: true,
        },
      }),
    ]);

    const resolveBaseSourceUid = (row: {
      sourceUid?: string | null;
      sourceObjectId?: string | null;
    }): string | null => {
      if (row.sourceObjectId) {
        const byObject = sourceUidByObjectId.get(row.sourceObjectId);
        if (byObject) return byObject;
      }
      if (row.sourceUid) {
        if (sourceUidSet.has(row.sourceUid)) return row.sourceUid;
        const byDerived = baseUidByDerivedZeroUid.get(row.sourceUid);
        if (byDerived) return byDerived;
      }
      return null;
    };

    const sourceObjectsByUid = new Map(
      sourceObjects.map((sourceObject) => [
        sourceObject.sourceUid,
        sourceObject,
      ]),
    );
    const completedSourceUids = new Set<string>();
    const runningSourceUids = new Set<string>();
    const publishedRunningSourceUids = new Set<string>();
    const unpublishedRunningSourceUids = new Set<string>();
    // The newest registration for the current revision owns completion. An
    // older in-flight job still owns its source until it has actually settled.
    const latest = new Map<string, typeof itemJobs>();
    for (const item of itemJobs) {
      const baseUid = resolveBaseSourceUid(item);
      if (!baseUid) continue;
      // The registering batch verifies its own reservations separately under
      // the source lock. Only competing work can supersede those reservations.
      if (
        args.registeringBatchId &&
        item.batchJobId === args.registeringBatchId
      )
        continue;
      // Unpublished failures cannot be claimed. They must neither reserve the
      // source indefinitely nor mask an earlier, materialized registration.
      const state = asImportJsonRecord(item.batchJob?.summary);
      if (
        state.registrationPublished === false &&
        (state.registrationAbandoned === true ||
          (item.batchJob?.status === 'FAILED' && item.status === 'QUEUED'))
      )
        continue;
      if (
        ACTIVE_IMPORT_ITEM_STATUSES.some((status) => status === item.status) ||
        item.batchJob?.status === 'POST_PROCESSING'
      ) {
        runningSourceUids.add(baseUid);
        if (isImportRegistrationReady(item.batchJob?.summary)) {
          publishedRunningSourceUids.add(baseUid);
        } else {
          unpublishedRunningSourceUids.add(baseUid);
        }
      }
      const revision = sourceObjectsByUid.get(baseUid)?.importRevision;
      if (
        item.outcome === 'SUPERSEDED' ||
        (revision && item.sourceRevision !== revision)
      )
        continue;
      const group = latest.get(baseUid);
      if (!group) latest.set(baseUid, [item]);
      else if (
        group[0].batchJobId === item.batchJobId &&
        group[0].sourceRevision === item.sourceRevision
      )
        group.push(item);
    }

    const materialized = new Map<string, Set<string>>();
    for (const source of activeSources) {
      const baseUid = resolveBaseSourceUid(source);
      if (!baseUid) continue;
      const uids = materialized.get(baseUid) ?? new Set<string>();
      uids.add(source.sourceUid);
      materialized.set(baseUid, uids);
    }
    for (const [uid, items] of latest) {
      const children = items.filter((item) => item.sourceUid !== uid);
      // The worker only fans out when it produces more than one payload.
      if (
        children.length < 2 &&
        items.some((item) => item.lastErrorCode === 'spawned_child_items')
      )
        continue;
      const expected = children.length ? children : items;
      if (items.some((item) => item.status === 'DEAD')) continue;
      const active = materialized.get(uid);
      if (
        active &&
        expected.every(
          (item) =>
            item.status === 'DONE' &&
            (active.has(item.sourceUid) ||
              (item.sourceUid === uid && active.has(uid + '#0'))),
        )
      )
        completedSourceUids.add(uid);
    }

    return {
      sourceObjectsByUid,
      completedSourceUids,
      runningSourceUids,
      publishedRunningSourceUids,
      unpublishedRunningSourceUids,
    };
  }
  /**
   * 创建文件导入批次。
   * @param args - 参数。
   * @param args.userId - 用户 ID。
   * @param args.files - 文件。
   * @param args.req - 请求。
   * @param args
   * @returns 文件导入批次。
   */
  async createFileImportBatch(args: {
    userId: string;
    files: Express.Multer.File[];
    req?: Express.Request;
    postProcessPolicy?: {
      suppressAthleteStateReassessment?: boolean;
      suppressThirdPartyExport?: boolean;
    };
  }) {
    // 检查当前用户是否可以导入
    await this.assertUserCanImport(args.userId);
    // 上传文件先落源对象与 item job，真正解析/实体化交给 import item worker 异步处理。
    if (!args.files.length) {
      throw new Error('files are required');
    }
    // 创建导入批次
    const batch = await this.importJobs.batchJobs().create({
      data: {
        userId: args.userId,
        sourceKind: $Enums.ImportSourceKind.FILE,
        status: $Enums.ImportBatchJobStatus.QUEUED,
        totalCount: args.files.length,
        requestContext: {
          source: 'upload',
          fileCount: args.files.length,
          ...(args.postProcessPolicy?.suppressAthleteStateReassessment === true
            ? { suppressAthleteStateReassessment: true }
            : {}),
          ...(args.postProcessPolicy?.suppressThirdPartyExport === true
            ? { suppressThirdPartyExport: true }
            : {}),
        } as Prisma.InputJsonValue,
      } satisfies Prisma.ImportBatchJobUncheckedCreateInput,
    });

    this.logger.log(
      `已创建文件导入批次：批次ID=${batch.id}，用户ID=${args.userId}，文件数=${args.files.length}`,
    );
    // 记录导入批次创建事件
    this.logImportPipelineEvent({
      batchJobId: batch.id,
      userId: args.userId,
      stage: $Enums.ImportPipelineStage.BATCH_CREATED,
      message: `已创建文件导入批次，共 ${args.files.length} 个源对象`,
      data: { totalCount: args.files.length },
    });
    // 并发处理文件
    await forEachWithConcurrency(
      args.files,
      IMPORT_SOURCE_REGISTRATION_CONCURRENCY,
      async (file, index) => {
        const uploaded = await this.storage.uploadFile(
          file,
          undefined,
          args.req,
        );
        const sourceUid = fileSourceUid(file, args.userId);

        const sourceObject = await this.importJobs.sourceObjects().upsert({
          where: {
            import_source_object_identity_unique: {
              userId: args.userId,
              sourceKind: $Enums.ImportSourceKind.FILE,
              sourceUid,
            },
          },
          create: {
            userId: args.userId,
            sourceKind: $Enums.ImportSourceKind.FILE,
            sourceUid,
            objectType: ImportSourceObjectType.ACTIVITY_FILE,
            fileName: file.originalname,
            fileKey: uploaded.fileKey,
            rawStorageKey: uploaded.fileKey,
            rawChecksum: createHash('sha256').update(file.buffer).digest('hex'),
            metadata: {
              size: file.size,
              mimeType: file.mimetype,
              originalFileName: file.originalname,
            } as Prisma.InputJsonValue,
          } satisfies Prisma.ImportSourceObjectUncheckedCreateInput,
          update: {
            fileName: file.originalname,
            fileKey: uploaded.fileKey,
            rawStorageKey: uploaded.fileKey,
            rawChecksum: createHash('sha256').update(file.buffer).digest('hex'),
            metadata: {
              size: file.size,
              mimeType: file.mimetype,
              originalFileName: file.originalname,
            } as Prisma.InputJsonValue,
          } satisfies Prisma.ImportSourceObjectUncheckedUpdateInput,
        });

        const item = await this.importJobs.itemJobs().create({
          data: {
            batchJobId: batch.id,
            userId: args.userId,
            sourceObjectId: sourceObject.id,
            sourceKind: $Enums.ImportSourceKind.FILE,
            sourceUid,
            position: index,
            status: $Enums.ImportItemJobStatus.QUEUED,
            sourceRef: {
              fileName: file.originalname,
              fileKey: uploaded.fileKey,
            } as Prisma.InputJsonValue,
          } satisfies Prisma.ImportItemJobUncheckedCreateInput,
        });

        this.logImportPipelineEvent({
          batchJobId: batch.id,
          itemJobId: item.id,
          userId: args.userId,
          stage: 'SOURCE_REGISTERED',
          message: 'Registered file source object',
          data: {
            fileKey: redactStorageKeyForLog(uploaded.fileKey),
            sourceUid: redactImportIdentifierForLog(sourceUid),
          },
        });
      },
    );

    return batch;
  }

  /**
   * 为由部署适配器拥有的归档导入创建空批次。
   * Core 只维护批次生命周期，不解释 provider、区域或下载方式。
   */
  async createExternalArchiveImportBatch(
    args: {
      userId: string;
      sourceKind: ImportSourceKind;
      requestContext: Record<string, unknown>;
      summary: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    await this.assertUserCanImport(args.userId, tx);
    const jobs = this.importJobs.batchJobs(tx);
    const active = await jobs.findFirst({
      where: {
        userId: args.userId,
        sourceKind: args.sourceKind,
        status: { in: ['QUEUED', 'RUNNING', 'POST_PROCESSING'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (active) return active;

    return jobs.create({
      data: {
        userId: args.userId,
        sourceKind: args.sourceKind,
        status: 'QUEUED',
        totalCount: 0,
        requestContext: toSafeJson(
          args.requestContext,
        ) as Prisma.InputJsonValue,
        summary: toSafeJson({
          ...args.summary,
          registrationPublished: false,
        }) as Prisma.InputJsonValue,
      },
    });
  }

  /** 判断外部归档中的源对象是否需要再次入队。 */
  async shouldQueueExternalArchiveSource(args: {
    userId: string;
    sourceKind: ImportSourceKind;
    sourceUid: string;
  }) {
    return (
      (
        await this.filterQueueableExternalArchiveSources({
          userId: args.userId,
          sourceKind: args.sourceKind,
          sourceUids: [args.sourceUid],
        })
      ).length > 0
    );
  }

  /**
   * Batch pre-deduplication for external archive imports using
   * loadImportDiscoveryState so callers avoid N+1 database queries.
   * Returns deduplicated queueable sourceUids in original order.
   */
  async filterQueueableExternalArchiveSources(args: {
    userId: string;
    sourceKind: ImportSourceKind;
    sourceUids: readonly string[];
  }): Promise<string[]> {
    const uniqueSourceUids = Array.from(new Set(args.sourceUids));
    if (uniqueSourceUids.length === 0) return [];

    const queueable: string[] = [];
    for (
      let offset = 0;
      offset < uniqueSourceUids.length;
      offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
    ) {
      const chunk = uniqueSourceUids.slice(
        offset,
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
      );
      const discoveryState = await this.loadImportDiscoveryState({
        userId: args.userId,
        sourceKind: args.sourceKind,
        sourceUids: chunk,
      });
      for (const sourceUid of chunk) {
        if (discoveryState.runningSourceUids.has(sourceUid)) continue;
        if (discoveryState.completedSourceUids.has(sourceUid)) continue;
        queueable.push(sourceUid);
      }
      if (
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE <
        uniqueSourceUids.length
      ) {
        await yieldEventLoop();
      }
    }
    return queueable;
  }

  /**
   * Returns the subset of storage keys currently referenced by any
   * ImportSourceObject for this user so rollback handlers never delete objects
   * already committed to the database.
   */
  async findReferencedStorageKeys(args: {
    userId: string;
    fileKeys: readonly string[];
    tx?: Prisma.TransactionClient;
  }): Promise<string[]> {
    const uniqueKeys = Array.from(new Set(args.fileKeys.filter(Boolean)));
    if (uniqueKeys.length === 0) return [];

    const referenced = new Set<string>();
    for (
      let offset = 0;
      offset < uniqueKeys.length;
      offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
    ) {
      const chunk = uniqueKeys.slice(
        offset,
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
      );
      const chunkSet = new Set(chunk);
      const rows = await this.importJobs.sourceObjects(args.tx).findMany({
        where: {
          userId: args.userId,
          OR: [{ fileKey: { in: chunk } }, { rawStorageKey: { in: chunk } }],
        },
        select: {
          fileKey: true,
          rawStorageKey: true,
        },
      });
      for (const row of rows as Array<{
        fileKey?: string | null;
        rawStorageKey?: string | null;
      }>) {
        if (row.fileKey && chunkSet.has(row.fileKey)) {
          referenced.add(row.fileKey);
        }
        if (row.rawStorageKey && chunkSet.has(row.rawStorageKey)) {
          referenced.add(row.rawStorageKey);
        }
      }
      if (
        !args.tx &&
        offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE < uniqueKeys.length
      ) {
        await yieldEventLoop();
      }
    }
    return Array.from(referenced);
  }

  private async registerArchiveChunk(
    tx: Prisma.TransactionClient,
    args: ExternalArchiveRegistrationArgs,
    chunk: ExternalArchiveImportFile[],
    offset: number,
    uniqueCount: number,
  ) {
    const now = new Date();
    const sourceUids = chunk.map((file) => file.sourceUid);
    const sourceData = (file: ExternalArchiveImportFile) => ({
      provider: args.provider,
      accountRef: args.accountRef ?? undefined,
      externalId: file.externalId ?? undefined,
      objectType: file.objectType,
      fileName: file.fileName,
      fileKey: file.fileKey,
      rawStorageKey: file.fileKey,
      rawChecksum: file.checksum,
      metadata: toSafeJson(file.metadata ?? {}) as Prisma.InputJsonValue,
      discoveredAt: now,
    });
    const filesWithKey = chunk.filter((file) => Boolean(file.fileKey));
    if (filesWithKey.length > 0) {
      await this.importJobs.sourceObjects(tx).createMany({
        data: filesWithKey.map((file) => ({
          userId: args.userId,
          sourceKind: args.sourceKind,
          sourceUid: file.sourceUid,
          ...sourceData(file),
        })),
        skipDuplicates: true,
      });
    }

    // Read after INSERT ON CONFLICT, including any rows won by concurrent writers.
    const discovery = await this.loadImportDiscoveryState({
      userId: args.userId,
      sourceKind: args.sourceKind,
      sourceUids,
      registeringBatchId: args.batchJobId,
      tx,
    });
    const existing = await this.importJobs.itemJobs(tx).findMany({
      where: {
        batchJobId: args.batchJobId,
        OR: [
          { sourceUid: { in: sourceUids } },
          { position: { in: chunk.map((_, index) => offset + index) } },
        ],
      },
      select: {
        sourceUid: true,
        position: true,
        status: true,
        outcome: true,
        sourceRef: true,
      },
    });
    const existingByUid = new Map(
      existing.map((item) => [item.sourceUid, item]),
    );
    const positions = new Set(existing.map((item) => item.position));
    const items: Prisma.ImportItemJobCreateManyInput[] = [];
    const committedKeys = new Set<string>();
    const expectedActive = new Map<string, string>();
    const expectedSuperseded = new Map<string, string>();
    const superseded: string[] = [];
    const toReconcile: Array<{
      file: ExternalArchiveImportFile;
      sourceId: string;
      resolvedFileKey: string;
      updateSourceWithResolvedKey: boolean;
      fillSourceKeyFromFallback: boolean;
      restoreSupersededStatus: boolean;
    }> = [];
    const contestedRegisteredUids: string[] = [];
    const contestedUnregisteredUids: string[] = [];
    let fallback: number | undefined;
    for (const [index, file] of chunk.entries()) {
      const uid = file.sourceUid;
      const source = discovery.sourceObjectsByUid.get(uid);
      const existingItem = existingByUid.get(uid);
      const confirmedElsewhere =
        discovery.publishedRunningSourceUids.has(uid) ||
        discovery.completedSourceUids.has(uid);
      const contestedUnpublished =
        !confirmedElsewhere && discovery.unpublishedRunningSourceUids.has(uid);
      if (existingItem) {
        if (source?.fileKey) committedKeys.add(source.fileKey);
        if (source?.rawStorageKey) committedKeys.add(source.rawStorageKey);
        if (confirmedElsewhere) {
          // Only retire a committed reservation once a competing batch has
          // actually published or materialized the source.
          if (!existingItem.status || existingItem.status === 'QUEUED') {
            superseded.push(uid);
          }
          if (source) expectedSuperseded.set(source.id, uid);
          continue;
        }
        if (contestedUnpublished) {
          // Never mark this batch's reservation SKIPPED/SUPERSEDED while the
          // competing batch is still unpublished and may abandon its items.
          contestedRegisteredUids.push(uid);
          continue;
        }
        const isSupersededItem =
          existingItem.status === 'SKIPPED' &&
          existingItem.outcome === 'SUPERSEDED';
        const sourceHasDifferentChecksum =
          Boolean(source?.rawChecksum) && source.rawChecksum !== file.checksum;
        if (isSupersededItem || sourceHasDifferentChecksum) {
          // Reconcile both superseded items and QUEUED reservations whose
          // shared sourceObject was overwritten with a different rawChecksum.
          // Only reuse the shared sourceObject key when rawChecksum matches;
          // otherwise restore A's checksum-verified own key or require re-upload.
          if (!source) {
            throw createArchiveRegistrationCause(
              EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_MISSING,
            );
          }
          const incomingKey = (file.fileKey || '').trim();
          const sourceFileKey = (source.fileKey || '').trim();
          const sourceRawStorageKey = (source.rawStorageKey || '').trim();
          const sourceKey = sourceFileKey || sourceRawStorageKey;
          const sourceMatchesChecksum =
            Boolean(sourceKey) &&
            Boolean(source.rawChecksum) &&
            source.rawChecksum === file.checksum;
          const incomingPointsToMismatchedSource =
            Boolean(incomingKey) &&
            !sourceMatchesChecksum &&
            (incomingKey === sourceFileKey ||
              incomingKey === sourceRawStorageKey);
          const existingRef = asImportJsonRecord(existingItem.sourceRef);
          const existingRefKey =
            typeof existingRef.fileKey === 'string'
              ? existingRef.fileKey.trim()
              : '';
          const existingRefChecksum =
            typeof existingRef.checksum === 'string'
              ? existingRef.checksum.trim()
              : '';
          const trustedOwnRefKey =
            existingRefKey &&
            existingRefKey !== sourceFileKey &&
            existingRefKey !== sourceRawStorageKey &&
            existingRefChecksum === file.checksum
              ? existingRefKey
              : '';

          let resolvedFileKey = '';
          let updateSourceWithResolvedKey = false;
          let fillSourceKeyFromFallback = false;

          if (incomingKey && !incomingPointsToMismatchedSource) {
            resolvedFileKey = incomingKey;
            updateSourceWithResolvedKey =
              source.fileKey !== incomingKey ||
              source.rawStorageKey !== incomingKey ||
              source.rawChecksum !== file.checksum;
          } else if (sourceMatchesChecksum) {
            resolvedFileKey = sourceKey;
            fillSourceKeyFromFallback =
              !source.fileKey || !source.rawStorageKey;
          } else if (trustedOwnRefKey) {
            resolvedFileKey = trustedOwnRefKey;
            updateSourceWithResolvedKey = true;
          } else {
            throw createArchiveRegistrationCause(
              EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_FILE_KEY_MISSING,
            );
          }

          toReconcile.push({
            file,
            sourceId: source.id,
            resolvedFileKey,
            updateSourceWithResolvedKey,
            fillSourceKeyFromFallback,
            restoreSupersededStatus: isSupersededItem,
          });
          committedKeys.add(resolvedFileKey);
          expectedActive.set(source.id, uid);
          continue;
        }
        if (source) expectedActive.set(source.id, uid);
        continue;
      }
      if (confirmedElsewhere) {
        if (source?.fileKey) committedKeys.add(source.fileKey);
        if (source?.rawStorageKey) committedKeys.add(source.rawStorageKey);
        continue;
      }
      if (contestedUnpublished) {
        if (source?.fileKey) committedKeys.add(source.fileKey);
        if (source?.rawStorageKey) committedKeys.add(source.rawStorageKey);
        contestedUnregisteredUids.push(uid);
        continue;
      }
      if (!file.fileKey) {
        throw createArchiveRegistrationCause(
          EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_FILE_KEY_MISSING,
        );
      }
      if (!source) {
        throw createArchiveRegistrationCause(
          EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_MISSING,
        );
      }
      if (
        source.fileKey !== file.fileKey ||
        source.rawStorageKey !== file.fileKey ||
        source.rawChecksum !== file.checksum
      ) {
        await this.importJobs.sourceObjects(tx).update({
          where: { id: source.id },
          data: sourceData(file),
        });
      }
      // Legacy child jobs can occupy a reserved input position.
      let position = offset + index;
      if (positions.has(position)) {
        if (fallback === undefined) {
          const last = await this.importJobs.itemJobs(tx).aggregate({
            where: { batchJobId: args.batchJobId },
            _max: { position: true },
          });
          fallback = Math.max(uniqueCount, (last._max.position ?? -1) + 1);
        }
        position = fallback++;
      }
      expectedActive.set(source.id, uid);
      committedKeys.add(file.fileKey);
      items.push({
        batchJobId: args.batchJobId,
        userId: args.userId,
        sourceObjectId: source.id,
        sourceKind: args.sourceKind,
        sourceUid: uid,
        position,
        status: 'QUEUED',
        sourceRef: {
          fileName: file.fileName,
          fileKey: file.fileKey,
          externalId: file.externalId ?? null,
          checksum: file.checksum,
        },
      });
    }
    if (contestedRegisteredUids.length) {
      return {
        queued: 0,
        committedKeys,
        expectedActive,
        expectedSuperseded,
        contestedRegisteredUids,
        contestedUnregisteredUids,
      };
    }
    // A failed batch can lose a previously committed source once another batch
    // has published or materialized it. Retire only those confirmed handoffs,
    // and atomically restore previously superseded reservations if the
    // competing batch later died without materializing the source.
    let skippedCountChanged = false;
    if (superseded.length) {
      const retired = await this.importJobs.itemJobs(tx).updateMany({
        where: {
          batchJobId: args.batchJobId,
          sourceUid: { in: superseded },
          status: 'QUEUED',
        },
        data: { status: 'SKIPPED', outcome: 'SUPERSEDED', completedAt: now },
      });
      if (retired.count) skippedCountChanged = true;
    }
    for (const entry of toReconcile) {
      if (entry.updateSourceWithResolvedKey) {
        await this.importJobs.sourceObjects(tx).update({
          where: { id: entry.sourceId },
          data: sourceData({
            ...entry.file,
            fileKey: entry.resolvedFileKey,
          }),
        });
      } else if (entry.fillSourceKeyFromFallback) {
        await this.importJobs.sourceObjects(tx).update({
          where: { id: entry.sourceId },
          data: {
            fileKey: entry.resolvedFileKey,
            rawStorageKey: entry.resolvedFileKey,
          },
        });
      }
      const nextSourceRef = {
        fileName: entry.file.fileName,
        fileKey: entry.resolvedFileKey,
        externalId: entry.file.externalId ?? null,
        checksum: entry.file.checksum,
      };
      if (entry.restoreSupersededStatus) {
        const restored = await this.importJobs.itemJobs(tx).updateMany({
          where: {
            batchJobId: args.batchJobId,
            sourceUid: entry.file.sourceUid,
            status: 'SKIPPED',
            outcome: 'SUPERSEDED',
          },
          data: {
            status: 'QUEUED',
            outcome: null,
            completedAt: null,
            startedAt: null,
            attempts: 0,
            lastError: null,
            lastErrorCode: null,
            lockToken: null,
            leaseExpiresAt: null,
            sourceRef: nextSourceRef,
          },
        });
        if (restored.count) skippedCountChanged = true;
      } else {
        await this.importJobs.itemJobs(tx).updateMany({
          where: {
            batchJobId: args.batchJobId,
            sourceUid: entry.file.sourceUid,
            status: 'QUEUED',
          },
          data: {
            sourceRef: nextSourceRef,
          },
        });
      }
    }
    if (skippedCountChanged) {
      const actualSkippedCount = await this.importJobs.itemJobs(tx).count({
        where: {
          batchJobId: args.batchJobId,
          status: 'SKIPPED',
        },
      });
      await this.importJobs.batchJobs(tx).update({
        where: { id: args.batchJobId },
        data: { skippedCount: actualSkippedCount },
      });
    }
    if (items.length)
      await this.importJobs.itemJobs(tx).createMany({ data: items });
    await tx.$executeRaw`UPDATE t_import_batch_job
      SET summary = jsonb_set(summary, '{registrationLeaseExpiresAt}', to_jsonb(${registrationLeaseExpiry()}::text))
      WHERE id = ${args.batchJobId}`;
    return {
      queued: items.length,
      committedKeys,
      expectedActive,
      expectedSuperseded,
      contestedRegisteredUids,
      contestedUnregisteredUids,
    };
  }

  /** The explicit cancellation path skips only queued reservations. Terminal
   * import failures retain their existing DEAD accounting for all active items. */
  private async abandonUnpublishedBatchInTx(
    tx: Prisma.TransactionClient,
    batch: ImportBatchJob,
    state: Record<string, unknown>,
    args: {
      batchJobId: string;
      registrationToken?: string;
      summary?: Record<string, unknown>;
      requestContext?: Record<string, unknown>;
    },
    disposition: 'DEAD' | 'SKIPPED' = 'DEAD',
  ): Promise<number> {
    const now = new Date();
    const cancelled = disposition === 'SKIPPED';
    const terminated = await this.importJobs.itemJobs(tx).updateMany({
      where: {
        batchJobId: args.batchJobId,
        status: cancelled ? 'QUEUED' : { in: ACTIVE_IMPORT_ITEM_STATUSES },
      },
      data: {
        status: disposition,
        outcome: 'REGISTRATION_ABANDONED',
        lastErrorCode: 'IMPORT_REGISTRATION_ABANDONED',
        completedAt: now,
        lockToken: null,
        leaseExpiresAt: null,
      },
    });
    const terminatedCount = terminated.count;
    const deadCount = cancelled
      ? 0
      : await this.importJobs.itemJobs(tx).count({
          where: { batchJobId: batch.id, status: 'DEAD' },
        });
    const counts = cancelled
      ? { skippedCount: { increment: terminatedCount } }
      : { failedCount: deadCount || Math.max(1, batch.failedCount) };

    await this.importJobs.batchJobs(tx).update({
      where: { id: args.batchJobId },
      data: {
        status: 'FAILED',
        ...counts,
        completedAt: now,
        ...(args.requestContext
          ? {
              requestContext: toSafeJson(
                mergeExternalArchiveRequestContext(
                  batch.requestContext,
                  args.requestContext,
                ),
              ) as Prisma.InputJsonValue,
            }
          : {}),
        summary: toSafeJson({
          ...state,
          ...args.summary,
          stage: 'FAILED',
          retryable: false,
          registrationPublished: false,
          registrationAbandoned: true,
          ...(args.registrationToken
            ? { registrationToken: args.registrationToken }
            : {}),
          registrationExpectedCount: state.registrationExpectedCount,
          registrationManifestHash: state.registrationManifestHash,
          registrationLeaseExpiresAt: now.toISOString(),
        }) as Prisma.InputJsonValue,
      },
    });
    return terminatedCount;
  }

  /**
   * Persist a failure only while the caller still owns this registration.
   * When `abandon` is true or `summary.retryable === false`, atomically
   * terminates all unpublished in-flight items so their sourceUids are
   * immediately released for subsequent uploads.
   */
  async failExternalArchiveRegistration(args: {
    batchJobId: string;
    userId: string;
    registrationToken: string;
    abandon?: boolean;
    summary?: Record<string, unknown>;
    requestContext?: Record<string, unknown>;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.importJobs.lockBatch(args.batchJobId, tx);
      const batch = await this.importJobs.batchJobs(tx).findUnique({
        where: { id: args.batchJobId, userId: args.userId },
      });
      const state = asImportJsonRecord(batch?.summary);
      if (
        !batch ||
        batch.status !== 'RUNNING' ||
        state.registrationPublished !== false ||
        !args.registrationToken ||
        state.registrationToken !== args.registrationToken
      )
        return false;

      if (args.abandon === true || args.summary?.retryable === false) {
        await this.abandonUnpublishedBatchInTx(tx, batch, state, args);
        return true;
      }

      await this.importJobs.batchJobs(tx).update({
        where: { id: args.batchJobId },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          ...(args.requestContext
            ? {
                requestContext: toSafeJson(
                  mergeExternalArchiveRequestContext(
                    batch.requestContext,
                    args.requestContext,
                  ),
                ) as Prisma.InputJsonValue,
              }
            : {}),
          summary: toSafeJson({
            ...state,
            ...args.summary,
            stage: 'FAILED',
            registrationPublished: false,
            registrationToken: args.registrationToken,
            registrationExpectedCount: state.registrationExpectedCount,
            registrationManifestHash: state.registrationManifestHash,
            registrationLeaseExpiresAt: new Date().toISOString(),
          }) as Prisma.InputJsonValue,
        },
      });
      return true;
    });
  }

  /**
   * Atomically abandon an unpublished external archive batch (including
   * pre-registration failures or TTL expirations without an active token) and
   * terminate any previously written unpublished items so their sourceUids are
   * released for future re-uploads. Never mutates an already published batch or
   * an actively leased registration owned by another writer.
   */
  async abandonExternalArchiveRegistration(args: {
    batchJobId: string;
    userId: string;
    registrationToken?: string;
    summary?: Record<string, unknown>;
    requestContext?: Record<string, unknown>;
  }): Promise<{ abandoned: boolean; terminatedItemCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      await this.importJobs.lockBatch(args.batchJobId, tx);
      const batch = await this.importJobs.batchJobs(tx).findUnique({
        where: { id: args.batchJobId, userId: args.userId },
      });
      if (!batch) {
        return { abandoned: false, terminatedItemCount: 0 };
      }
      const state = asImportJsonRecord(batch.summary);
      if (
        state.registrationPublished !== false ||
        (batch.status !== 'FAILED' &&
          NON_REGISTERABLE_BATCH_STATUSES.has(batch.status))
      ) {
        return { abandoned: false, terminatedItemCount: 0 };
      }
      if (args.registrationToken) {
        if (state.registrationToken !== args.registrationToken) {
          return { abandoned: false, terminatedItemCount: 0 };
        }
      } else if (batch.status === 'RUNNING' && hasRegistrationLease(state)) {
        return { abandoned: false, terminatedItemCount: 0 };
      }

      const terminatedItemCount = await this.abandonUnpublishedBatchInTx(
        tx,
        batch,
        state,
        args,
      );
      return { abandoned: true, terminatedItemCount };
    });
  }

  /** Retire a failed or expired registration only if its observed state still matches. */
  async abandonUnpublishedExternalArchiveBatch(args: {
    batchJobId: string;
    userId: string;
    expectedSummaryPatch?: Record<string, unknown>;
    expectedRequestContextPatch?: Record<string, unknown>;
  }): Promise<{ abandoned: boolean; cancelledItemCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      await this.importJobs.lockBatch(args.batchJobId, tx);
      const batch = await this.importJobs.batchJobs(tx).findUnique({
        where: { id: args.batchJobId, userId: args.userId },
      });
      const state = asImportJsonRecord(batch?.summary);
      if (
        !batch ||
        state.registrationPublished !== false ||
        state.registrationAbandoned === true ||
        (batch.status !== 'FAILED' &&
          NON_REGISTERABLE_BATCH_STATUSES.has(batch.status)) ||
        (batch.status === 'RUNNING' &&
          hasRegistrationLease(state) &&
          (!state.registrationToken ||
            args.expectedSummaryPatch?.registrationToken !==
              state.registrationToken)) ||
        !matchesExpectedPatch(state, args.expectedSummaryPatch) ||
        !matchesExpectedPatch(
          batch.requestContext,
          args.expectedRequestContextPatch,
        )
      )
        return { abandoned: false, cancelledItemCount: 0 };

      const cancelledItemCount = await this.abandonUnpublishedBatchInTx(
        tx,
        batch,
        state,
        args,
        'SKIPPED',
      );
      return { abandoned: true, cancelledItemCount };
    });
  }

  /** Publish exactly one verified archive manifest across bounded transactions. */
  async registerExternalArchiveFiles(
    args: ExternalArchiveRegistrationArgs,
  ): Promise<ExternalArchiveRegistrationResult> {
    const uniqueFiles: ExternalArchiveImportFile[] = [];
    const seenSourceUids = new Set<string>();
    let duplicateInputCount = 0;
    for (let index = 0; index < args.files.length; index += 1) {
      const file = args.files[index]!;
      if (seenSourceUids.has(file.sourceUid)) {
        duplicateInputCount += 1;
      } else {
        seenSourceUids.add(file.sourceUid);
        uniqueFiles.push(file);
      }
      if (index > 0 && index % EVENT_LOOP_YIELD_INTERVAL === 0) {
        await yieldEventLoop();
      }
    }

    const registrationToken = randomUUID();
    // A retry may upload to different keys, but must cover the same sources.
    const registrationManifestHash = stableChecksum(
      uniqueFiles
        .map(({ sourceUid, checksum }) => JSON.stringify([sourceUid, checksum]))
        .sort(),
    );
    const inputKeys = new Set(
      args.files.map((file) => file.fileKey).filter((key) => key?.trim()),
    );
    const unpublished = (
      batch: ImportBatchJob,
      unpublishedReason: NonNullable<
        ExternalArchiveRegistrationResult['unpublishedReason']
      >,
    ): ExternalArchiveRegistrationResult => ({
      ...batch,
      published: false,
      unpublishedReason,
      alreadyTerminal: isTerminalRegistration(batch),
      queuedCount: 0,
      newlyQueuedCount: 0,
      unusedFileKeys: Array.from(inputKeys),
    });
    const filterUnreferencedKeys = async (
      candidates: string[],
      tx: Prisma.TransactionClient,
    ): Promise<string[]> => {
      if (candidates.length === 0) return [];
      const referenced = new Set(
        await this.findReferencedStorageKeys({
          userId: args.userId,
          fileKeys: candidates,
          tx,
        }),
      );
      return candidates.filter((key) => !referenced.has(key));
    };
    const entry = await this.prisma.$transaction(
      async (tx) => {
        await this.importJobs.lockBatch(args.batchJobId, tx);
        const batch = await this.importJobs.batchJobs(tx).findFirst({
          where: {
            id: args.batchJobId,
            userId: args.userId,
            sourceKind: args.sourceKind,
          },
        });
        if (!batch) {
          throw new NotFoundException(
            this.i18n.t('common.error.import_batch_not_found'),
          );
        }
        const state = asImportJsonRecord(batch.summary);
        if (isTerminalRegistration(batch))
          return unpublished(batch, 'ALREADY_TERMINAL');
        if (state.registrationPublished === true)
          return unpublished(batch, 'ALREADY_PUBLISHED');
        const leased = hasRegistrationLease(state);
        if (uniqueFiles.length && leased && batch.status !== 'FAILED')
          return unpublished(batch, 'LOST_OWNERSHIP');
        const mismatch =
          (state.registrationExpectedCount != null &&
            state.registrationExpectedCount !== args.files.length) ||
          (state.registrationManifestHash != null &&
            state.registrationManifestHash !== registrationManifestHash) ||
          (state.stage === 'REGISTERING' &&
            !state.registrationManifestHash &&
            uniqueFiles.length < batch.totalCount);
        if (mismatch)
          return unpublished(
            batch,
            uniqueFiles.length ? 'MANIFEST_MISMATCH' : 'EMPTY_REPLAY_IGNORED',
          );

        const existingBatchItemCount = await this.importJobs
          .itemJobs(tx)
          .count({
            where: { batchJobId: args.batchJobId },
          });
        if (uniqueFiles.length === 0) {
          if (
            existingBatchItemCount > 0 ||
            batch.totalCount > 0 ||
            leased ||
            state.stage === 'REGISTERING'
          ) {
            return unpublished(batch, 'EMPTY_REPLAY_IGNORED');
          }
          const completed = await this.importJobs.batchJobs(tx).update({
            where: { id: args.batchJobId },
            data: {
              status: 'COMPLETED',
              totalCount: 0,
              completedAt: new Date(),
              requestContext: toSafeJson(
                mergeExternalArchiveRequestContext(
                  batch.requestContext,
                  args.completedRequestContext,
                ),
              ) as Prisma.InputJsonValue,
              summary: toSafeJson({
                ...args.emptySummary,
                stage: 'COMPLETED',
                registrationPublished: true,
                registrationExpectedCount: 0,
              }) as Prisma.InputJsonValue,
            },
          });
          return {
            ...completed,
            published: true,
            queuedCount: 0,
            newlyQueuedCount: 0,
            unusedFileKeys: [],
          };
        }
        await this.importJobs.batchJobs(tx).update({
          where: { id: args.batchJobId },
          data: {
            status: 'RUNNING',
            completedAt: null,
            totalCount: Math.max(
              batch.totalCount ?? 0,
              existingBatchItemCount,
              uniqueFiles.length,
            ),
            summary: toSafeJson({
              ...args.runningSummary,
              stage: 'REGISTERING',
              registrationPublished: false,
              registrationToken,
              registrationLeaseExpiresAt: registrationLeaseExpiry(),
              registrationExpectedCount: args.files.length,
              registrationManifestHash,
            }) as Prisma.InputJsonValue,
          },
        });
        return null;
      },
      {
        timeout: EXTERNAL_ARCHIVE_BATCH_LOCK_TX_TIMEOUT_MS,
        maxWait: EXTERNAL_ARCHIVE_REGISTER_TX_MAX_WAIT_MS,
      },
    );
    if (entry) return entry;

    const lockRegistration = async (
      tx: Prisma.TransactionClient,
    ): Promise<
      { lost: ExternalArchiveRegistrationResult } | { batch: ImportBatchJob }
    > => {
      await this.importJobs.lockBatch(args.batchJobId, tx);
      const current = await this.importJobs.batchJobs(tx).findUnique({
        where: { id: args.batchJobId },
      });
      if (!current)
        throw new NotFoundException(
          this.i18n.t('common.error.import_batch_not_found'),
        );
      const state = asImportJsonRecord(current.summary);
      if (
        current.status !== 'RUNNING' ||
        state.registrationPublished !== false ||
        state.registrationToken !== registrationToken ||
        state.registrationManifestHash !== registrationManifestHash ||
        state.registrationExpectedCount !== args.files.length
      ) {
        return { lost: unpublished(current, 'LOST_OWNERSHIP') };
      }
      return { batch: current };
    };

    let newlyQueuedCount = 0;
    let alreadyRegisteredCount = 0;
    let chunkCount = 0;
    const committedFileKeys = new Set<string>();
    const expectedActiveSourceObjectIds = new Map<string, string>();
    const expectedSupersededSourceObjectIds = new Map<string, string>();
    const deferredUnpublishedContestedUids = new Set<string>();
    let finalizedBatch: ExternalArchiveRegistrationResult;
    try {
      for (
        let offset = 0;
        offset < uniqueFiles.length;
        offset += EXTERNAL_ARCHIVE_REGISTER_CHUNK_SIZE
      ) {
        const chunk = uniqueFiles.slice(
          offset,
          offset + EXTERNAL_ARCHIVE_REGISTER_CHUNK_SIZE,
        );
        chunkCount += 1;

        const chunkResult = await this.prisma.$transaction(
          async (tx) => {
            const locked = await lockRegistration(tx);
            if ('lost' in locked) return locked.lost;
            return this.importJobs.withSourceLocks(
              {
                userId: args.userId,
                sourceKind: args.sourceKind,
                sourceUids: chunk.map((file) => file.sourceUid),
              },
              () =>
                this.registerArchiveChunk(
                  tx,
                  args,
                  chunk,
                  offset,
                  uniqueFiles.length,
                ),
              tx,
            );
          },
          {
            timeout: EXTERNAL_ARCHIVE_REGISTER_TX_TIMEOUT_MS,
            maxWait: EXTERNAL_ARCHIVE_REGISTER_TX_MAX_WAIT_MS,
          },
        );
        if ('published' in chunkResult) return chunkResult;
        for (const key of chunkResult.committedKeys) {
          committedFileKeys.add(key);
        }
        if (chunkResult.contestedRegisteredUids.length > 0) {
          throw createArchiveRegistrationCause(
            EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_UNPUBLISHED_CONFLICT,
          );
        }
        newlyQueuedCount += chunkResult.queued;
        alreadyRegisteredCount += chunk.length - chunkResult.queued;
        for (const [id, uid] of chunkResult.expectedActive) {
          expectedActiveSourceObjectIds.set(id, uid);
        }
        for (const [id, uid] of chunkResult.expectedSuperseded) {
          expectedSupersededSourceObjectIds.set(id, uid);
        }
        for (const uid of chunkResult.contestedUnregisteredUids) {
          deferredUnpublishedContestedUids.add(uid);
        }

        if (
          offset + EXTERNAL_ARCHIVE_REGISTER_CHUNK_SIZE <
          uniqueFiles.length
        ) {
          await yieldEventLoop();
        }
      }

      if (deferredUnpublishedContestedUids.size > 0) {
        let pendingUids = Array.from(deferredUnpublishedContestedUids);
        for (
          let attempt = 0;
          attempt < UNPUBLISHED_CONFLICT_RECHECK_ATTEMPTS &&
          pendingUids.length > 0;
          attempt += 1
        ) {
          const stillUnpublished: string[] = [];
          for (
            let offset = 0;
            offset < pendingUids.length;
            offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
          ) {
            const uidChunk = pendingUids.slice(
              offset,
              offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
            );
            const state = await this.loadImportDiscoveryState({
              userId: args.userId,
              sourceKind: args.sourceKind,
              sourceUids: uidChunk,
              registeringBatchId: args.batchJobId,
            });
            for (const uid of uidChunk) {
              if (
                state.publishedRunningSourceUids.has(uid) ||
                state.completedSourceUids.has(uid)
              ) {
                continue;
              }
              if (!state.unpublishedRunningSourceUids.has(uid)) {
                // Competing unpublished batch abandoned/released this source.
                throw createArchiveRegistrationCause(
                  EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_UNPUBLISHED_CONFLICT,
                );
              }
              stillUnpublished.push(uid);
            }
            if (
              offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE <
              pendingUids.length
            ) {
              await yieldEventLoop();
            }
          }
          pendingUids = stillUnpublished;
          if (
            pendingUids.length > 0 &&
            attempt + 1 < UNPUBLISHED_CONFLICT_RECHECK_ATTEMPTS
          ) {
            await delayMs(UNPUBLISHED_CONFLICT_RECHECK_DELAY_MS);
          }
        }
        if (pendingUids.length > 0) {
          throw createArchiveRegistrationCause(
            EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_UNPUBLISHED_CONFLICT,
          );
        }
      }

      finalizedBatch = await this.prisma.$transaction(
        async (tx) => {
          const locked = await lockRegistration(tx);
          if ('lost' in locked) return locked.lost;
          if (deferredUnpublishedContestedUids.size > 0) {
            const contestedUids = Array.from(deferredUnpublishedContestedUids);
            for (
              let offset = 0;
              offset < contestedUids.length;
              offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
            ) {
              const uidChunk = contestedUids.slice(
                offset,
                offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
              );
              const rechecked = await this.loadImportDiscoveryState({
                userId: args.userId,
                sourceKind: args.sourceKind,
                sourceUids: uidChunk,
                registeringBatchId: args.batchJobId,
                tx,
              });
              for (const uid of uidChunk) {
                if (
                  !rechecked.publishedRunningSourceUids.has(uid) &&
                  !rechecked.completedSourceUids.has(uid)
                ) {
                  throw createArchiveRegistrationCause(
                    EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.SOURCE_UNPUBLISHED_CONFLICT,
                  );
                }
              }
            }
          }
          const expectedIds = Array.from(
            new Set([
              ...expectedActiveSourceObjectIds.keys(),
              ...expectedSupersededSourceObjectIds.keys(),
            ]),
          );
          const verifiedActiveSourceIds = new Set<string>();
          const verifiedSupersededSourceIds = new Set<string>();
          for (
            let offset = 0;
            offset < expectedIds.length;
            offset += EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE
          ) {
            const idChunk = expectedIds.slice(
              offset,
              offset + EXTERNAL_ARCHIVE_DISCOVERY_CHUNK_SIZE,
            );
            const present = await this.importJobs.itemJobs(tx).findMany({
              where: {
                batchJobId: args.batchJobId,
                sourceObjectId: { in: idChunk },
              },
              select: {
                sourceObjectId: true,
                sourceUid: true,
                status: true,
                outcome: true,
              },
            });
            for (const row of present) {
              const expectedActiveUid = expectedActiveSourceObjectIds.get(
                row.sourceObjectId,
              );
              if (
                expectedActiveUid &&
                row.sourceUid === expectedActiveUid &&
                (!row.status || row.status === 'QUEUED')
              ) {
                verifiedActiveSourceIds.add(row.sourceObjectId);
              }
              const expectedSupersededUid =
                expectedSupersededSourceObjectIds.get(row.sourceObjectId);
              if (
                expectedSupersededUid &&
                row.sourceUid === expectedSupersededUid &&
                (!row.status ||
                  (row.status === 'SKIPPED' && row.outcome === 'SUPERSEDED'))
              ) {
                verifiedSupersededSourceIds.add(row.sourceObjectId);
              }
            }
          }
          if (
            verifiedActiveSourceIds.size !==
              expectedActiveSourceObjectIds.size ||
            verifiedSupersededSourceIds.size !==
              expectedSupersededSourceObjectIds.size
          ) {
            throw createArchiveRegistrationCause(
              EXTERNAL_ARCHIVE_REGISTRATION_ERROR_CODES.REGISTRATION_INCOMPLETE,
            );
          }

          const finalItemCount = await this.importJobs.itemJobs(tx).count({
            where: { batchJobId: args.batchJobId },
          });
          const totalQueuedCount = await this.importJobs.itemJobs(tx).count({
            where: { batchJobId: args.batchJobId, status: 'QUEUED' },
          });
          const empty = finalItemCount === 0;
          const safeUnusedFileKeys = await filterUnreferencedKeys(
            Array.from(inputKeys).filter((key) => !committedFileKeys.has(key)),
            tx,
          );
          const batch = await this.importJobs.batchJobs(tx).update({
            where: { id: args.batchJobId },
            data: {
              status: empty ? 'COMPLETED' : 'RUNNING',
              totalCount: finalItemCount,
              completedAt: empty ? new Date() : null,
              requestContext: toSafeJson(
                mergeExternalArchiveRequestContext(
                  locked.batch.requestContext,
                  args.completedRequestContext,
                ),
              ) as Prisma.InputJsonValue,
              summary: toSafeJson({
                ...(empty ? args.emptySummary : args.runningSummary),
                stage: empty ? 'COMPLETED' : 'IMPORTING',
                registrationPublished: true,
                registrationExpectedCount: args.files.length,
                queuedCount: totalQueuedCount,
                registeredCount: finalItemCount,
                newlyQueuedCount,
                alreadyRegisteredCount,
                duplicateInputCount,
              }) as Prisma.InputJsonValue,
            },
          });
          return {
            ...batch,
            published: true,
            queuedCount: totalQueuedCount,
            newlyQueuedCount,
            unusedFileKeys: safeUnusedFileKeys,
          };
        },
        {
          timeout: EXTERNAL_ARCHIVE_BATCH_LOCK_TX_TIMEOUT_MS,
          maxWait: EXTERNAL_ARCHIVE_REGISTER_TX_MAX_WAIT_MS,
        },
      );
    } catch (error) {
      if (error instanceof ExternalArchiveRegistrationError) {
        throw error;
      }
      const safeCode =
        extractRegistrationErrorCode(error) ?? formatSafeErrorCode(error);
      throw new ExternalArchiveRegistrationError(
        `External archive registration failed at chunk ${chunkCount} (${safeCode})`,
        Array.from(committedFileKeys),
        error,
        registrationToken,
        safeCode !== 'UNKNOWN' ? safeCode : undefined,
      );
    }
    if (!finalizedBatch.published) return finalizedBatch;

    // Best-effort summary event log after durable batch publication: never
    // throw back to callers and trigger rollback of already-committed objects.
    try {
      await this.prisma.importEventLog.create({
        data: {
          batchJobId: args.batchJobId,
          userId: args.userId,
          stage: 'SOURCE_REGISTERED',
          level: 'INFO',
          message: `Registered external archive sources: unique=${uniqueFiles.length}, queued=${finalizedBatch.queuedCount}, newlyQueued=${newlyQueuedCount}, alreadyRegistered=${alreadyRegisteredCount}, duplicateInput=${duplicateInputCount}`,
          data: {
            totalFiles: args.files.length,
            uniqueFiles: uniqueFiles.length,
            queuedCount: finalizedBatch.queuedCount,
            newlyQueuedCount,
            alreadyRegisteredCount,
            duplicateInputCount,
            skippedDuplicateCount: alreadyRegisteredCount + duplicateInputCount,
            chunkCount,
          } as Prisma.InputJsonValue,
        },
      });
    } catch (eventError) {
      this.logger.warn(
        `Failed to write summary importEventLog for batch=${args.batchJobId} (${formatSafeErrorCode(eventError)})`,
      );
    }

    return finalizedBatch;
  }

  /**
   * 登记部署适配器已经标准化的外部活动候选。
   * Core 只处理幂等、批次和 source object 生命周期，不包含 provider 字段解析。
   */
  async createExternalProviderImportBatch(
    args: ExternalProviderImportBatchArgs,
  ) {
    await this.assertUserCanImport(args.userId);
    if (['STRAVA', 'GARMIN', 'GARMIN_PERSONAL_API'].includes(args.sourceKind)) {
      return this.createRevisionedProviderImportBatch(args);
    }
    const totalDiscovered = args.totalDiscovered ?? args.candidates.length;
    const discoveryState = await this.loadImportDiscoveryState({
      userId: args.userId,
      sourceKind: args.sourceKind,
      sourceUids: args.candidates.map((candidate) => candidate.sourceUid),
    });

    if (args.reuseRunningBatch && args.candidates.length === 1) {
      const candidate = args.candidates[0];
      if (discoveryState.runningSourceUids.has(candidate.sourceUid)) {
        const running = await this.importJobs.itemJobs().findFirst({
          where: {
            userId: args.userId,
            sourceKind: args.sourceKind,
            sourceUid: candidate.sourceUid,
            status: { in: ACTIVE_IMPORT_ITEM_STATUSES },
          },
          include: { batchJob: true },
          orderBy: { createdAt: 'desc' },
        });
        if (running?.batchJob) {
          return {
            batch: running.batchJob,
            totalDiscovered,
            queuedCount: 0,
            skippedCount: totalDiscovered,
            reused: true,
          };
        }
      }
    }

    const queuedInputs = args.candidates.filter((candidate) => {
      if (discoveryState.runningSourceUids.has(candidate.sourceUid)) {
        return false;
      }
      if (args.skipCompletedUnchanged === false) return true;
      const existing = discoveryState.sourceObjectsByUid.get(
        candidate.sourceUid,
      );
      return !(
        candidate.rawChecksum != null &&
        existing?.rawChecksum === candidate.rawChecksum &&
        discoveryState.completedSourceUids.has(candidate.sourceUid)
      );
    });

    if (queuedInputs.length === 0) {
      return {
        batch: null,
        totalDiscovered,
        queuedCount: 0,
        skippedCount: totalDiscovered,
        reused: false,
      };
    }

    const batch = await this.importJobs.batchJobs().create({
      data: {
        userId: args.userId,
        sourceKind: args.sourceKind,
        status: ImportBatchJobStatus.QUEUED,
        totalCount: queuedInputs.length,
        requestContext: toSafeJson(
          args.requestContext,
        ) as Prisma.InputJsonValue,
      },
    });

    await forEachWithConcurrency(
      queuedInputs,
      IMPORT_SOURCE_REGISTRATION_CONCURRENCY,
      async (candidate, position) => {
        const sourceObject = await this.importJobs.sourceObjects().upsert({
          where: {
            import_source_object_identity_unique: {
              userId: args.userId,
              sourceKind: args.sourceKind,
              sourceUid: candidate.sourceUid,
            },
          },
          create: {
            userId: args.userId,
            sourceKind: args.sourceKind,
            provider: args.provider,
            sourceUid: candidate.sourceUid,
            accountRef: candidate.accountRef ?? undefined,
            externalId: candidate.externalId,
            objectType: candidate.objectType,
            rawChecksum: candidate.rawChecksum ?? undefined,
            rawPayload: toSafeJson(
              candidate.rawPayload ?? null,
            ) as Prisma.InputJsonValue,
            metadata: toSafeJson(
              candidate.metadata ?? {},
            ) as Prisma.InputJsonValue,
            timelineTitle: candidate.timelineTitle ?? undefined,
            timelineStartTime: candidate.timelineStartTime ?? undefined,
            discoveredAt: new Date(),
            sourceUpdatedAt: new Date(),
          },
          update: {
            provider: args.provider,
            accountRef: candidate.accountRef ?? undefined,
            externalId: candidate.externalId,
            objectType: candidate.objectType,
            rawChecksum: candidate.rawChecksum ?? undefined,
            rawPayload: toSafeJson(
              candidate.rawPayload ?? null,
            ) as Prisma.InputJsonValue,
            metadata: toSafeJson(
              candidate.metadata ?? {},
            ) as Prisma.InputJsonValue,
            timelineTitle: candidate.timelineTitle ?? undefined,
            timelineStartTime: candidate.timelineStartTime ?? undefined,
            discoveredAt: new Date(),
            sourceUpdatedAt: new Date(),
          },
        });
        const item = await this.importJobs.itemJobs().create({
          data: {
            batchJobId: batch.id,
            userId: args.userId,
            sourceObjectId: sourceObject.id,
            sourceKind: args.sourceKind,
            sourceUid: candidate.sourceUid,
            position,
            status: ImportItemJobStatus.QUEUED,
            sourceRef: toSafeJson(
              candidate.sourceRef ?? { externalId: candidate.externalId },
            ) as Prisma.InputJsonValue,
          },
        });
        this.logImportPipelineEvent({
          batchJobId: batch.id,
          itemJobId: item.id,
          userId: args.userId,
          stage: ImportPipelineStage.SOURCE_REGISTERED,
          message: 'Registered external activity source object',
          data: {
            externalId: redactImportIdentifierForLog(candidate.externalId),
            sourceUid: redactImportIdentifierForLog(candidate.sourceUid),
          },
        });
      },
    );

    this.logImportPipelineEvent({
      batchJobId: batch.id,
      userId: args.userId,
      stage: ImportPipelineStage.BATCH_CREATED,
      message: `已创建外部活动导入批次，待处理 ${queuedInputs.length} 个活动`,
      data: {
        totalDiscovered,
        queuedCount: queuedInputs.length,
        skippedCount: totalDiscovered - queuedInputs.length,
      },
    });

    return {
      batch,
      totalDiscovered,
      queuedCount: queuedInputs.length,
      skippedCount: totalDiscovered - queuedInputs.length,
      reused: false,
    };
  }

  /**
   * 将 Intervals.icu 活动列表项登记为 source object，并创建导入任务。
   */
  /** Keep one active item per source; its terminal transition hands off newer input. */
  private createRevisionedProviderImportBatch(
    args: ExternalProviderImportBatchArgs,
  ) {
    return this.importJobs.withSourceLocks(
      {
        ...args,
        sourceUids: args.candidates.map((candidate) => candidate.sourceUid),
      },
      async (tx) => {
        let batch: ImportBatchJob | null = null;
        let runningBatch: typeof batch = null;
        let queuedCount = 0;
        const totalDiscovered = args.totalDiscovered ?? args.candidates.length;
        for (const candidate of args.candidates) {
          const identity = {
            userId: args.userId,
            sourceKind: args.sourceKind,
            sourceUid: candidate.sourceUid,
          };
          const previous = await this.importJobs.sourceObjects(tx).findUnique({
            where: { import_source_object_identity_unique: identity },
          });
          const revision =
            candidate.inputRevision ||
            webhookContentChecksum({
              rawChecksum: candidate.rawChecksum ?? null,
              rawPayload: toSafeJson(candidate.rawPayload ?? null),
              sourceRef: toSafeJson(candidate.sourceRef ?? null),
            });
          const sourceRef = toSafeJson(
            candidate.sourceRef ?? { externalId: candidate.externalId },
          ) as Prisma.InputJsonValue;
          const values = {
            provider: args.provider,
            accountRef: candidate.accountRef ?? undefined,
            externalId: candidate.externalId,
            objectType: candidate.objectType,
            rawChecksum: candidate.rawChecksum ?? undefined,
            ...(candidate.sourceRef &&
            typeof candidate.sourceRef === 'object' &&
            'fileKey' in candidate.sourceRef &&
            typeof candidate.sourceRef.fileKey === 'string'
              ? {
                  fileKey: candidate.sourceRef.fileKey,
                  rawStorageKey: candidate.sourceRef.fileKey,
                  ...('fileName' in candidate.sourceRef &&
                  typeof candidate.sourceRef.fileName === 'string'
                    ? { fileName: candidate.sourceRef.fileName }
                    : {}),
                }
              : {}),
            rawPayload: toSafeJson(
              candidate.rawPayload ?? null,
            ) as Prisma.InputJsonValue,
            metadata: toSafeJson(
              candidate.metadata ?? {},
            ) as Prisma.InputJsonValue,
            timelineTitle: candidate.timelineTitle ?? undefined,
            timelineStartTime: candidate.timelineStartTime ?? undefined,
            importRevision: revision,
            // An acknowledgement covers only the uninterrupted desired revision.
            ...(previous?.importRevision !== revision
              ? { completedImportRevision: null }
              : {}),
            importRevokedAt: null,
            importRequest: sourceRef,
            ...(args.provider === 'intervals_icu' &&
            previous?.importRevision !== revision
              ? { fileKey: null, rawStorageKey: null, fileName: null }
              : {}),
            discoveredAt: new Date(),
            sourceUpdatedAt: new Date(),
          };
          const source = await this.importJobs.sourceObjects(tx).upsert({
            where: { import_source_object_identity_unique: identity },
            create: { ...identity, ...values },
            update: values,
          });
          const running = await this.importJobs.itemJobs(tx).findFirst({
            where: {
              userId: args.userId,
              sourceObjectId: source.id,
              status: {
                in: [...ACTIVE_IMPORT_ITEM_STATUSES, 'DEDUPING', 'FAILED'],
              },
            },
            include: { batchJob: true },
            orderBy: { createdAt: 'desc' },
          });
          let retired = false;
          if (
            running?.sourceRevision &&
            (running.startedAt || running.status === 'FAILED') &&
            previous?.importRevision !== revision &&
            running.sourceUid === source.sourceUid &&
            ['QUEUED', 'FAILED'].includes(running.status)
          ) {
            const result = await this.importJobs.itemJobs(tx).updateMany({
              where: {
                id: running.id,
                status: { in: ['QUEUED', 'FAILED'] },
                lockToken: null,
              },
              data: {
                status: 'SKIPPED',
                outcome: 'SUPERSEDED',
                completedAt: new Date(),
              },
            });
            retired = result.count === 1;
            if (retired)
              await this.importJobs.refreshBatchProgress(
                running.batchJobId,
                tx,
              );
          }
          if (running && !retired) {
            runningBatch ??= running.batchJob;
            if (
              previous?.importRevision !== revision &&
              running.sourceUid === source.sourceUid &&
              ['QUEUED', 'FAILED'].includes(running.status)
            ) {
              await this.importJobs.itemJobs(tx).updateMany({
                where: {
                  id: running.id,
                  status: { in: ['QUEUED', 'FAILED'] },
                  lockToken: null,
                },
                data: {
                  ...(running.sourceUid === source.sourceUid
                    ? { sourceRevision: revision, sourceRef }
                    : {}),
                  status: 'QUEUED',
                  availableAt: new Date(),
                  attempts: 0,
                  lastError: null,
                  lastErrorCode: null,
                },
              });
            }
            continue;
          }
          if (
            args.skipCompletedUnchanged !== false &&
            !previous?.importRevokedAt &&
            previous?.importRevision === revision &&
            previous?.completedImportRevision === revision
          )
            continue;
          batch ??= await this.importJobs.batchJobs(tx).create({
            data: {
              userId: args.userId,
              sourceKind: args.sourceKind,
              status: 'QUEUED',
              totalCount: args.candidates.length,
              requestContext: toSafeJson(
                args.requestContext,
              ) as Prisma.InputJsonValue,
            },
          });
          await this.importJobs.itemJobs(tx).create({
            data: {
              ...identity,
              batchJobId: batch.id,
              sourceObjectId: source.id,
              sourceRevision: revision,
              position: queuedCount++,
              status: 'QUEUED',
              sourceRef,
            },
          });
        }
        if (batch && queuedCount !== args.candidates.length) {
          batch = await this.importJobs.batchJobs(tx).update({
            where: { id: batch.id },
            data: { totalCount: queuedCount },
          });
        }
        return {
          batch: batch ?? runningBatch,
          totalDiscovered,
          queuedCount,
          skippedCount: totalDiscovered - queuedCount,
          reused: !batch && Boolean(runningBatch),
        };
      },
    );
  }

  async createIntervalsIcuImportBatch(args: {
    userId: string;
    connectionId: string;
    authorization?: IntervalsAuthorization;
    activities: IntervalsIcuActivityListItem[];
    revisionHint?: string;
    reason?: ThirdPartyImportReason;
    discoveryWindow?: { start: Date; end: Date };
  }) {
    await this.assertUserCanImport(args.userId);

    // 序列化活动列表项
    const discovered = discoverIntervalsIcuActivities(
      args.userId,
      args.activities,
      args.authorization,
    );

    // 加载导入发现状态
    const discoveryState = await this.loadImportDiscoveryState({
      userId: args.userId,
      sourceKind: ImportSourceKind.INTERVALS_ICU,
      sourceUids: discovered.map((item) => item.sourceUid),
    });

    const routeResults = new Map<
      string,
      Awaited<
        ReturnType<ExternalActivitySourceRouter['routeIntervalsDiscovery']>
      >
    >();
    const sourceObjectIds = new Map<string, string>();
    // 并发处理活动列表项
    await forEachWithConcurrency(
      discovered,
      IMPORT_SOURCE_REGISTRATION_CONCURRENCY,
      async (item) => {
        // 持久化“远端存在这条活动”的事实，再决定是否具备可导入数据。
        // 受限活动也必须保留在 ImportSourceObject；它不会因此成为 Activity。
        const sourceObject = await this.importJobs.sourceObjects().upsert({
          where: {
            import_source_object_identity_unique: {
              userId: args.userId,
              sourceKind: ImportSourceKind.INTERVALS_ICU,
              sourceUid: item.sourceUid,
            },
          },
          create: {
            userId: args.userId,
            sourceKind: ImportSourceKind.INTERVALS_ICU,
            provider: ThirdPartyProvider.intervals_icu,
            sourceUid: item.sourceUid,
            accountRef: args.authorization?.athleteId ?? '0',
            externalId: item.externalId,
            objectType: ImportSourceObjectType.THIRD_PARTY_ACTIVITY_FILE,
            // The discovery-list checksum is not a hash of the downloaded file.
            // Keep it in metadata and fill rawChecksum only after file resolution.
            rawChecksum: null,
            rawPayload: {
              listActivity: item.activity,
              connectionId: args.connectionId,
              ...(args.authorization
                ? { authorization: importJsonValue(args.authorization) }
                : {}),
            } as Prisma.InputJsonValue,
            timelineTitle: item.activity.name?.trim() || null,
            timelineStartTime: intervalsIcuTimelineStartTime(item.activity),
            metadata: {
              connectionId: args.connectionId,
              ...(args.authorization
                ? { authorization: importJsonValue(args.authorization) }
                : {}),
              listChecksum: item.checksum,
              listActivityName: item.activity.name ?? null,
              listActivityStartDate:
                item.activity.start_date ??
                item.activity.start_date_local ??
                null,
            } as Prisma.InputJsonValue,
            discoveredAt: new Date(),
            lastSeenAt: new Date(),
            sourceUpdatedAt: new Date(),
          },
          update: {
            provider: ThirdPartyProvider.intervals_icu,
            accountRef: args.authorization?.athleteId ?? '0',
            externalId: item.externalId,
            objectType: ImportSourceObjectType.THIRD_PARTY_ACTIVITY_FILE,
            rawPayload: {
              listActivity: item.activity,
              connectionId: args.connectionId,
              ...(args.authorization
                ? { authorization: importJsonValue(args.authorization) }
                : {}),
            } as Prisma.InputJsonValue,
            timelineTitle: item.activity.name?.trim() || null,
            timelineStartTime: intervalsIcuTimelineStartTime(item.activity),
            metadata: {
              connectionId: args.connectionId,
              ...(args.authorization
                ? { authorization: importJsonValue(args.authorization) }
                : {}),
              listChecksum: item.checksum,
              listActivityName: item.activity.name ?? null,
              listActivityStartDate:
                item.activity.start_date ??
                item.activity.start_date_local ??
                null,
            } as Prisma.InputJsonValue,
            lastSeenAt: new Date(),
            sourceUpdatedAt: new Date(),
          },
        });
        sourceObjectIds.set(item.sourceUid, sourceObject.id);
        // 路由结果决定：直接创建 item job、转向真实来源同步，或保留为影子。
        routeResults.set(
          item.sourceUid,
          await this.externalActivityRouter.routeIntervalsDiscovery({
            userId: args.userId,
            sourceObjectId: sourceObject.id,
            activity: item.activity,
            reason: args.reason ?? 'manual',
            discoveryWindow: args.discoveryWindow,
            refreshResolved:
              Boolean(args.revisionHint) ||
              (
                discoveryState.sourceObjectsByUid.get(item.sourceUid)
                  ?.metadata as Record<string, unknown> | null
              )?.listChecksum !== item.checksum,
          }),
        );
      },
    );

    // 这组活动会继续创建 ImportItemJob，是下面四个分类中唯一会驱动本方法后续流程的集合。
    const directlyImportable = discovered.filter(
      (item) =>
        routeResults.get(item.sourceUid)?.kind ===
        'IMPORT_VIA_DISCOVERY_PROVIDER',
    );

    // routeIntervalsDiscovery 已经完成状态写入和来源同步请求登记。下面三个值只是
    // 本轮结果的分类计数，不会再次创建任务或改变状态。返回给调用方，是为了区分
    // “没有新活动”和“活动正在真实来源同步 / 被阻塞 / 早已解析”。
    const routedToOriginCount = discovered.filter(
      (item) => routeResults.get(item.sourceUid)?.kind === 'ROUTE_TO_ORIGIN',
    ).length;
    const blockedSourceCount = discovered.filter(
      (item) =>
        routeResults.get(item.sourceUid)?.kind === 'KEEP_BLOCKED_SOURCE',
    ).length;
    const alreadyResolvedCount = discovered.filter(
      (item) => routeResults.get(item.sourceUid)?.kind === 'ALREADY_RESOLVED',
    ).length;
    const result = await this.createRevisionedProviderImportBatch({
      userId: args.userId,
      sourceKind: ImportSourceKind.INTERVALS_ICU,
      provider: ThirdPartyProvider.intervals_icu,
      candidates: directlyImportable
        .filter((item) => {
          const previous = discoveryState.sourceObjectsByUid.get(
            item.sourceUid,
          );
          const previousChecksum =
            (previous?.metadata as Record<string, unknown> | null)
              ?.listChecksum ?? previous?.rawChecksum;
          return (
            Boolean(args.revisionHint) ||
            previousChecksum !== item.checksum ||
            !discoveryState.completedSourceUids.has(item.sourceUid)
          );
        })
        .map((item) => ({
          inputRevision: webhookContentChecksum({
            listChecksum: item.checksum,
            authorization: args.authorization ?? null,
            revisionHint: args.revisionHint ?? null,
          }),
          sourceUid: item.sourceUid,
          externalId: item.externalId,
          accountRef: args.authorization?.athleteId ?? '0',
          objectType: ImportSourceObjectType.THIRD_PARTY_ACTIVITY_FILE,
          rawPayload: {
            listActivity: item.activity,
            connectionId: args.connectionId,
            ...(args.authorization
              ? { authorization: args.authorization }
              : {}),
          },
          metadata: {
            connectionId: args.connectionId,
            ...(args.authorization
              ? { authorization: args.authorization }
              : {}),
            listChecksum: item.checksum,
            listActivityName: item.activity.name ?? null,
          },
          sourceRef: {
            externalId: item.externalId,
            connectionId: args.connectionId,
            ...(args.authorization
              ? { authorization: args.authorization }
              : {}),
            ...(args.revisionHint ? { revisionHint: args.revisionHint } : {}),
          },
          timelineTitle: item.activity.name?.trim() || null,
          timelineStartTime: intervalsIcuTimelineStartTime(item.activity),
        })),
      requestContext: {
        source: 'intervals_icu',
        reason: args.reason ?? 'manual',
        connectionId: args.connectionId,
        totalDiscovered: discovered.length,
      },
      reuseRunningBatch: true,
    });
    return {
      batch: result.batch,
      queuedCount: result.queuedCount,
      totalDiscovered: discovered.length,
      skippedCount: discovered.length - result.queuedCount,
      directlyQueued: result.queuedCount,
      routedToOrigin: routedToOriginCount,
      mirrorsCreated: blockedSourceCount,
      alreadyResolved: alreadyResolvedCount,
      duplicateOrRunning: directlyImportable.length - result.queuedCount,
    };
  }

  async getLatestProviderBatchProgress(args: {
    userId: string;
    sourceKind: ImportSourceKind;
    connectionId: string;
  }) {
    const batch = await this.importJobs.batchJobs().findFirst({
      where: {
        userId: args.userId,
        sourceKind: args.sourceKind,
        requestContext: { path: ['connectionId'], equals: args.connectionId },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        totalCount: true,
        successCount: true,
        failedCount: true,
        skippedCount: true,
        completedAt: true,
        postProcessJobs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { status: true },
        },
      },
    });
    return batch
      ? {
          batchId: batch.id,
          status: batch.status,
          totalCount: batch.totalCount,
          successCount: batch.successCount,
          failedCount: batch.failedCount,
          skippedCount: batch.skippedCount,
          completedAt: batch.completedAt,
          postProcessingStatus: batch.postProcessJobs[0]?.status ?? null,
        }
      : null;
  }

  async getBatchSummary(batchJobId: string, userId: string) {
    // 先判断所有权，当前用户和批次是否相关
    await this.assertBatchOwnership(batchJobId, userId);

    const batch = await this.importJobs.batchJobs().findUnique({
      where: { id: batchJobId },
      include: {
        postProcessJobs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        _count: {
          select: {
            items: true,
            createdActivities: true,
            eventLogs: true,
          },
        },
      },
    });

    if (!batch) {
      throw new NotFoundException(
        this.i18n.t('common.error.import_batch_not_found'),
      );
    }

    const postProcessJob = batch.postProcessJobs[0] ?? null;

    // IMP06: Compute mutually exclusive item-level progress counts so:
    // - ASSOCIATED_NO_REBUILD (DONE without creating a new activity) counts as settled/ready
    // - DEAD items are counted only once in failedCount (never double-counted in analysisFailedActivities)
    // - Historical completed batches whose activity already reached readyAt do not
    //   reopen polling when the user later edits RPE and triggers ANALYZING.
    let readyActivities = 0;
    let processingActivities = 0;
    let analysisFailedActivities = 0;

    if (
      typeof this.importJobs.itemJobs().findMany === 'function' &&
      batch._count.items > 0
    ) {
      const batchItems = await this.importJobs.itemJobs().findMany({
        where: { batchJobId: batch.id, userId },
        select: {
          status: true,
          outcome: true,
          activity: {
            select: {
              processingStatus: true,
              readyAt: true,
            },
          },
        },
      });
      for (const item of batchItems) {
        if (item.status === 'SKIPPED' || item.status === 'DEAD') {
          continue;
        }
        if (item.status === 'DONE') {
          if (
            item.outcome === 'ASSOCIATED_NO_REBUILD' ||
            !item.activity ||
            item.activity.readyAt != null ||
            item.activity.processingStatus ===
              $Enums.ActivityProcessingStatus.READY
          ) {
            readyActivities += 1;
          } else if (
            item.activity.processingStatus ===
              $Enums.ActivityProcessingStatus.FAILED ||
            item.activity.processingStatus ===
              $Enums.ActivityProcessingStatus.PARTIAL_FAILED
          ) {
            analysisFailedActivities += 1;
          } else {
            processingActivities += 1;
          }
          continue;
        }
        // QUEUED / RUNNING / MATERIALIZING / PARQUET_BUILDING / FAILED (retrying)
        processingActivities += 1;
      }
    } else if (batch._count.createdActivities) {
      const activityProcessingStatusCounts = await this.prisma.activity.groupBy(
        {
          by: ['processingStatus'],
          where: {
            userId,
            createdByBatchJobId: batch.id,
            importItemJobs: {
              none: { batchJobId: batch.id, status: 'DEAD' },
            },
          },
          _count: { _all: true },
        },
      );
      const countActivitiesWithStatus = (
        ...statuses: $Enums.ActivityProcessingStatus[]
      ) =>
        activityProcessingStatusCounts.reduce(
          (total, row) =>
            row.processingStatus && statuses.includes(row.processingStatus)
              ? total + row._count._all
              : total,
          0,
        );
      readyActivities = countActivitiesWithStatus(
        $Enums.ActivityProcessingStatus.READY,
      );
      analysisFailedActivities = countActivitiesWithStatus(
        $Enums.ActivityProcessingStatus.PARTIAL_FAILED,
        $Enums.ActivityProcessingStatus.FAILED,
      );
      processingActivities = Math.max(
        0,
        activityProcessingStatusCounts.reduce(
          (total, row) => total + row._count._all,
          0,
        ) -
          readyActivities -
          analysisFailedActivities,
      );
    }
    const firstActivity =
      batch.successCount > 0
        ? await this.prisma.activity.findFirst({
            where: {
              userId,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { createdByBatchJobId: true },
          })
        : null;

    return {
      id: batch.id,
      userId: batch.userId,
      sourceKind: batch.sourceKind,
      status: batch.status,
      totalCount: batch.totalCount,
      successCount: batch.successCount,
      failedCount: batch.failedCount,
      skippedCount: batch.skippedCount,
      isFirstActivityImport: firstActivity?.createdByBatchJobId === batch.id,
      requestContext: redactImportRequestContext(batch.requestContext),
      summary: publicImportSummary(batch.summary),
      startedAt: batch.startedAt,
      completedAt: batch.completedAt,
      notificationSentAt: batch.notificationSentAt,
      createdAt: batch.createdAt,
      updatedAt: batch.updatedAt,
      counts: {
        items: batch._count.items,
        createdActivities: batch._count.createdActivities,
        readyActivities,
        processingActivities,
        analysisFailedActivities,
        eventLogs: batch._count.eventLogs,
      },
      postProcessJob: postProcessJob
        ? {
            id: postProcessJob.id,
            status: postProcessJob.status,
            isTerminal:
              postProcessJob.status === 'COMPLETED' ||
              postProcessJob.status === 'DEAD',
            retrying: postProcessJob.status === 'FAILED',
            attempts: postProcessJob.attempts,
            availableAt: postProcessJob.availableAt,
            nextAttemptAt:
              postProcessJob.status === 'FAILED'
                ? postProcessJob.availableAt
                : null,
            recomputeFrom: postProcessJob.recomputeFrom,
            recomputeTo: postProcessJob.recomputeTo,
            startedAt: postProcessJob.startedAt,
            completedAt: postProcessJob.completedAt,
            createdAt: postProcessJob.createdAt,
            updatedAt: postProcessJob.updatedAt,
          }
        : null,
    };
  }
  /**
   * 获取导入批次的详细项目信息
   * @param batchJobId 导入批次ID
   * @param userId 用户ID
   * @returns
   */
  async getBatchItems(batchJobId: string, userId: string) {
    await this.assertBatchOwnership(batchJobId, userId);

    const items = await this.importJobs.itemJobs().findMany({
      where: {
        batchJobId,
        userId,
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: {
        sourceObject: {
          select: {
            id: true,
            sourceKind: true,
            provider: true,
            externalId: true,
            fileName: true,
            objectType: true,
          },
        },
        canonicalSnapshot: {
          select: {
            id: true,
            dedupeKey: true,
            sportType: true,
            startTime: true,
            createdAt: true,
          },
        },
        activity: {
          select: {
            id: true,
            hashId: true,
            activityName: true,
            sportType: true,
            startTime: true,
            status: true,
            processingStatus: true,
            processingUpdatedAt: true,
            readyAt: true,
          },
        },
      },
    });

    return {
      batchId: batchJobId,
      totalCount: items.length,
      items: items.map((item) => {
        const failed = item.status === 'FAILED' || item.status === 'DEAD';
        const presentation =
          item.status === 'SKIPPED' &&
          item.outcome === 'UPSTREAM_DATA_UNAVAILABLE'
            ? {
                code: 'IMPORT_SOURCE_UNAVAILABLE',
                key: 'common.error.activity_not_found_or_no_permission' as const,
              }
            : failed
              ? importFailurePresentation(item)
              : null;
        return {
          id: item.id,
          position: item.position,
          status: item.status,
          sourceKind: item.sourceKind,
          sourceUid: item.sourceUid,
          dedupeKey: item.dedupeKey,
          attempts: item.attempts,
          // Keep operator diagnostics on the server.
          lastErrorCode: presentation?.code ?? null,
          lastError: presentation ? this.i18n.t(presentation.key) : null,
          startedAt: item.startedAt,
          completedAt: item.completedAt,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          sourceObject: item.sourceObject && {
            ...item.sourceObject,
            fileName:
              item.sourceObject.objectType ===
              ImportSourceObjectType.ACTIVITY_FILE
                ? item.sourceObject.fileName
                : undefined,
          },
          canonicalSnapshot: item.canonicalSnapshot,
          activity: item.activity,
        };
      }),
    };
  }
  async createPostProcessJob(
    batchJobId: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.importJobs.createPostProcessJob(batchJobId, tx);
  }

  async refreshBatchProgress(
    batchJobId: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.importJobs.refreshBatchProgress(batchJobId, tx);
  }
}

const TRACK_FILE_IMPORT_ERROR_KEYS: Record<string, string> = {
  TRACK_FILE_FORMAT_UNKNOWN: 'common.error.track_file_format_unknown',
  TRACK_FILE_FORMAT_MISMATCH: 'common.error.track_file_format_mismatch',
  TRACK_FILE_DECODE_FAILED: 'common.error.track_file_decode_failed',
  TRACK_FILE_ACTIVITY_REQUIRED: 'common.error.track_file_activity_required',
  TRACK_FILE_TIMESTAMPS_REQUIRED: 'common.error.track_file_timestamps_required',
  TRACK_FILE_RECORDS_REQUIRED: 'common.error.track_file_records_required',
  TRACK_FILE_CONVERSION_FAILED: 'common.error.track_file_conversion_failed',
};

function importFailurePresentation(item: {
  outcome: string | null;
  lastErrorCode: string | null;
}) {
  if (item.lastErrorCode === IMPORT_ACTIVITY_START_IN_FUTURE)
    return {
      code: item.lastErrorCode,
      key: 'common.error.import_activity_start_in_future' as const,
    };
  if (item.lastErrorCode === 'IMPORT_IDENTITY_CONFLICT')
    return {
      code: item.lastErrorCode,
      key: 'common.error.import_identity_conflict' as const,
    };
  if (
    item.lastErrorCode &&
    item.lastErrorCode in TRACK_FILE_IMPORT_ERROR_KEYS
  ) {
    return {
      code: item.lastErrorCode,
      key: TRACK_FILE_IMPORT_ERROR_KEYS[item.lastErrorCode],
    };
  }
  if (item.outcome === 'UPSTREAM_ACCESS_DENIED')
    return {
      code: 'IMPORT_SOURCE_ACCESS_DENIED',
      key: 'common.error.activity_not_found_or_no_permission' as const,
    };
  return {
    code:
      item.outcome === 'UPSTREAM_FETCH_FAILED'
        ? 'IMPORT_SOURCE_FETCH_FAILED'
        : 'IMPORT_PROCESSING_FAILED',
    key: 'common.error.internal' as const,
  };
}
