import { createHash, randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { I18nService } from 'nestjs-i18n';
import type { Request } from 'express';
import { $Enums, Prisma } from '@prisma/client';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { PrismaService } from '@/prisma/prisma.service';
import { STORAGE_PORT, type StoragePort } from '@/storage/storage.port';
import {
  CanonicalActivityMaterializer,
  ImportBatchService,
  type CanonicalActivityPayload,
} from '@/importing';
import {
  IMPORT_ITEM_WAKE_EVENT,
  type ImportItemWakeEvent,
} from '@/importing/importing.events';
import { importJsonValue } from '@/importing/import-item-job.types';
import { ActivityMapDerivationService } from './activity-map-derivation.service';
import { ImportingJobService } from '@/importing/importing-job.service';
import { createActivityInputReplayJob } from '@/analyze/activity-recompute-job.writer';
import {
  FileSourceAdapter,
  selectPrimaryFileActivity,
} from '@/importing/source-adapters/file-source.adapter';
import { resolveCanonicalAverageSpeed } from '@/utils/activity-average-speed';
import { normalizeActivityRecordingSource } from '@/utils/activity-recording-source';
import {
  ACTIVITY_TITLE_MAX_LENGTH,
  normalizeActivityTitle,
} from '@shared/activity-title';
import { ActivityReadService } from './activity-read.service';
import { ActivityService } from './activity.service';

export const DRAFT_COMMITTING_LEASE_MS = 90_000;

type ActivityImportDraftStatus =
  | 'READY'
  | 'COMMITTING'
  | 'COMMITTED'
  | 'DISCARDED';

type ActivityImportDraftRow = {
  id: string;
  userId: string;
  sourceObjectId: string | null;
  sourceKind: string;
  sourceUid: string;
  fileName: string | null;
  fileKey: string | null;
  rawStorageKey: string | null;
  status: ActivityImportDraftStatus;
  payload: unknown;
  summary: unknown;
  sessionRpe: number | null;
  committedActivityId: number | null;
  committedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type ActivityImportDraftIdempotencyRow = {
  id: string;
  idempotencyHash: string | null;
};

type ActivityImportDraftCoordinate = {
  latitude: number;
  longitude: number;
};

type ActivityImportDraftLap = {
  index?: number | null;
  distance?: number | null;
  elapsedTime?: number | null;
  timerTime?: number | null;
};

export type ActivityImportDraftPreview = {
  id: string;
  status: ActivityImportDraftStatus;
  sourceKind: string;
  sourceUid: string;
  fileName: string | null;
  activityName: string | null;
  sportType: string | null;
  subSportType: string | null;
  startTime: string | null;
  endTime: string | null;
  timezone: string | null;
  distance: number | null;
  elapsedTime: number | null;
  timerTime: number | null;
  ascent: number | null;
  descent: number | null;
  averageSpeed: number | null;
  maxSpeed: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  calories: number | null;
  sessionRpe: number | null;
  routeCoordinates: ActivityImportDraftCoordinate[];
  laps: ActivityImportDraftLap[];
  committedActivityId: number | null;
  committedActivityHashId?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CommitActivityImportDraftResult = {
  activityHashId: string;
  activityId: number;
  batchId: string;
  importItemId: string;
  preview: ActivityImportDraftPreview;
};

function fileSourceUid(file: Express.Multer.File, userId: string) {
  const hash = createHash('sha1')
    .update(userId)
    .update('|')
    .update(file.originalname ?? '')
    .update('|')
    .update(file.buffer ?? Buffer.alloc(0))
    .digest('hex');
  return `file:${hash}`;
}

function stableId(prefix: string) {
  return `${prefix}_${randomUUID().replace(/-/g, '')}`;
}

function jsonForDb(value: unknown) {
  return JSON.stringify(value ?? null);
}

function parsePayload(value: unknown): CanonicalActivityPayload {
  if (typeof value === 'string') {
    return JSON.parse(value) as CanonicalActivityPayload;
  }
  return value as CanonicalActivityPayload;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeSessionRpe(raw: number | null | undefined) {
  if (raw == null) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 1 || value > 10) {
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.COMMON,
      message: 'Invalid session RPE',
    });
  }
  return value;
}

function normalizeCustomDraftActivityName(
  raw: string | null | undefined,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new BadRequestException('activityName must be a string or null');
  }
  const trimmed = normalizeActivityTitle(raw);
  if (trimmed && trimmed.length > ACTIVITY_TITLE_MAX_LENGTH) {
    throw new BadRequestException(
      `activityName must be shorter than or equal to ${ACTIVITY_TITLE_MAX_LENGTH} characters after trimming`,
    );
  }
  return trimmed;
}

function isDraftCommitConflictError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return (
    error.message === 'ACTIVITY_DATASET_REPAIR_ITEM_FENCED' ||
    error.message === 'IMPORT_ITEM_LEASE_LOST' ||
    error.message.startsWith('Canonical primary changed while staging activity')
  );
}

function routeCoordinatesFromPayload(
  payload: CanonicalActivityPayload,
  maxPoints = 600,
): ActivityImportDraftCoordinate[] {
  const coordinates = payload.records
    .map((record) => ({
      latitude: finiteNumber(record.positionLat),
      longitude: finiteNumber(record.positionLong),
    }))
    .filter(
      (coordinate): coordinate is ActivityImportDraftCoordinate =>
        coordinate.latitude != null && coordinate.longitude != null,
    );

  if (coordinates.length <= maxPoints) return coordinates;
  const stride = Math.ceil(coordinates.length / maxPoints);
  const sampled = coordinates.filter((_, index) => index % stride === 0);
  const last = coordinates[coordinates.length - 1];
  if (last && sampled.at(-1) !== last) sampled.push(last);
  return sampled;
}

/**
 * 从文件创建活动草稿。
 * @param row - 文件。
 * @param activityHashId - 活动哈希 ID。
 * @returns 活动草稿预览。
 */
function previewFromDraftRow(
  row: ActivityImportDraftRow,
  activityHashId?: string | null,
  activityNameOverride?: string | null,
): ActivityImportDraftPreview {
  const payload = parsePayload(row.payload);
  const summary = payload.summary;
  return {
    id: row.id,
    status: row.status,
    sourceKind: row.sourceKind,
    sourceUid: row.sourceUid,
    fileName: row.fileName,
    activityName: activityNameOverride ?? summary.name ?? null,
    sportType: summary.sportType ?? null,
    subSportType: summary.subSportType ?? null,
    startTime: summary.startTime ?? summary.timestamp ?? null,
    endTime: summary.endTime ?? null,
    timezone: summary.timezone ?? null,
    distance: finiteNumber(summary.distance),
    elapsedTime: finiteNumber(summary.elapsedTime),
    timerTime: finiteNumber(summary.timerTime),
    ascent: finiteNumber(summary.enhancedAscent ?? summary.ascent),
    descent: finiteNumber(summary.enhancedDescent ?? summary.descent),
    averageSpeed:
      resolveCanonicalAverageSpeed({
        distance: summary.distance,
        timerTime: summary.timerTime,
        elapsedTime: summary.elapsedTime,
        avgSpeed: summary.avgSpeed,
      }) ?? finiteNumber(summary.avgSpeed),
    maxSpeed: finiteNumber(summary.maxSpeed),
    avgHeartRate: finiteNumber(summary.avgHeartRate),
    maxHeartRate: finiteNumber(summary.maxHeartRate),
    avgPower: finiteNumber(summary.avgPower),
    maxPower: finiteNumber(summary.maxPower),
    avgCadence: finiteNumber(summary.avgCadence),
    maxCadence: finiteNumber(summary.maxCadence),
    calories: finiteNumber(summary.calories),
    sessionRpe: row.sessionRpe,
    routeCoordinates: routeCoordinatesFromPayload(payload),
    laps: payload.laps.map((lap) => ({
      index: lap.index ?? null,
      distance: finiteNumber(lap.distance),
      elapsedTime: finiteNumber(lap.elapsedTime),
      timerTime: finiteNumber(lap.timerTime),
    })),
    committedActivityId: row.committedActivityId,
    committedActivityHashId: activityHashId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class ActivityImportDraftService {
  private readonly logger = new Logger(ActivityImportDraftService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly fileSourceAdapter: FileSourceAdapter,
    private readonly materializer: CanonicalActivityMaterializer,
    private readonly activityService: ActivityService,
    private readonly activityRead: ActivityReadService,
    private readonly importBatchService: ImportBatchService,
    private readonly i18n: I18nService,
    private readonly importJobs: ImportingJobService,
    private readonly activityMapDerivation: ActivityMapDerivationService,
    private readonly events: EventEmitter2,
  ) {}

  wakeImportWorker(event: ImportItemWakeEvent = {}) {
    this.events?.emit(IMPORT_ITEM_WAKE_EVENT, event);
  }

  /**
   * 从文件创建活动草稿。
   * @param args - 参数。
   * @param args.file - 文件。
   * @param args.req - 请求。
   * @param args.userId - 用户 ID。
   * @returns 活动草稿预览。
   */
  async createFromFile(args: {
    file: Express.Multer.File;
    idempotencyKey?: string;
    externalId?: string;
    recordingSource?: string;
    req?: Request;
    userId: string;
  }): Promise<ActivityImportDraftPreview> {
    const idempotencyKey = this.normalizeIdempotencyKey(args.idempotencyKey);
    const normalizedExternalId = args.externalId?.trim() || undefined;
    const normalizedRecordingSource = normalizeActivityRecordingSource(
      args.recordingSource,
    );
    const rawChecksum = createHash('sha256')
      .update(args.file.buffer)
      .digest('hex');
    if (idempotencyKey) {
      const existing = await this.findDraftByIdempotencyKey(
        args.userId,
        idempotencyKey,
      );
      if (existing) {
        this.assertMatchingIdempotencyHash(existing, rawChecksum);
        return this.getDraftPreview({
          draftId: existing.id,
          userId: args.userId,
        });
      }
    }
    const uploaded = await this.storage.uploadFile(
      args.file,
      undefined,
      args.req,
    );
    const sourceUid = fileSourceUid(args.file, args.userId);
    const metadata = {
      draft: true,
      size: args.file.size,
      mimeType: args.file.mimetype,
      originalFileName: args.file.originalname,
      ...(normalizedRecordingSource
        ? { recordingSource: normalizedRecordingSource }
        : {}),
    };

    const sourceObject = await this.importJobs.sourceObjects().upsert({
      where: {
        import_source_object_identity_unique: {
          userId: args.userId,
          sourceKind: 'FILE',
          sourceUid,
        },
      },
      create: {
        id: stableId('src'),
        userId: args.userId,
        sourceKind: 'FILE',
        sourceUid,
        externalId: normalizedExternalId,
        objectType: 'activity_import_draft_file',
        fileName: args.file.originalname,
        fileKey: uploaded.fileKey,
        rawStorageKey: uploaded.fileKey,
        rawChecksum,
        metadata: metadata as Prisma.InputJsonValue,
      },
      update: {
        ...(normalizedExternalId ? { externalId: normalizedExternalId } : {}),
        objectType: 'activity_import_draft_file',
        fileName: args.file.originalname,
        fileKey: uploaded.fileKey,
        rawStorageKey: uploaded.fileKey,
        rawChecksum,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });

    const normalized = await this.fileSourceAdapter.normalize({
      kind: 'FILE',
      sourceUid,
      file: args.file,
      fileKey: uploaded.fileKey,
      rawStorageKey: uploaded.fileKey,
      metadata,
    });
    if (!normalized.payloads.length) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'No activity found in file',
      });
    }

    const payload = selectPrimaryFileActivity(normalized.payloads);
    if (normalizedExternalId) {
      payload.source.externalId = normalizedExternalId;
    }
    payload.summary.subSportType =
      await this.materializer.resolveSportDefinitionCode(payload, null);
    const draftId = stableId('draft');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.$queryRaw<
      ActivityImportDraftRow[]
    >(Prisma.sql`
      INSERT INTO "t_activity_import_draft" (
        "id",
        "user_id",
        "source_object_id",
        "source_kind",
        "source_uid",
        "file_name",
        "file_key",
        "raw_storage_key",
        "status",
        "idempotency_key",
        "idempotency_hash",
        "payload",
        "summary",
        "expires_at",
        "created_at",
        "updated_at"
      )
      VALUES (
        ${draftId},
        ${args.userId},
        ${sourceObject.id},
        ${$Enums.ImportSourceKind.FILE}::"enum_import_source_kind",
        ${payload.source.sourceUid},
        ${args.file.originalname},
        ${uploaded.fileKey},
        ${uploaded.fileKey},
        ${'READY'},
        ${idempotencyKey},
        ${idempotencyKey ? rawChecksum : null},
        ${jsonForDb(payload)}::jsonb,
        ${jsonForDb(payload.summary)}::jsonb,
        ${expiresAt},
        NOW(),
        NOW()
      )
      ON CONFLICT ("user_id", "idempotency_key") DO NOTHING
      RETURNING
        "id",
        "user_id" AS "userId",
        "source_object_id" AS "sourceObjectId",
        "source_kind"::text AS "sourceKind",
        "source_uid" AS "sourceUid",
        "file_name" AS "fileName",
        "file_key" AS "fileKey",
        "raw_storage_key" AS "rawStorageKey",
        "status",
        "payload",
        "summary",
        "session_rpe" AS "sessionRpe",
        "committed_activity_id" AS "committedActivityId",
        "committed_at" AS "committedAt",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
    `);
    if (rows[0]) {
      return previewFromDraftRow(rows[0]);
    }
    if (!idempotencyKey) {
      throw new ConflictException('Activity draft could not be created');
    }
    const raced = await this.findDraftByIdempotencyKey(
      args.userId,
      idempotencyKey,
    );
    if (!raced) {
      throw new ConflictException(
        'Activity draft idempotency race was not resolved',
      );
    }
    this.assertMatchingIdempotencyHash(raced, rawChecksum);
    return this.getDraftPreview({
      draftId: raced.id,
      userId: args.userId,
    });
  }

  private normalizeIdempotencyKey(value?: string) {
    const normalized = value?.trim() ?? '';
    if (!normalized) return null;
    if (normalized.length < 8 || normalized.length > 200) {
      throw new BadRequestException('Invalid Idempotency-Key');
    }
    return normalized;
  }

  private async findDraftByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ) {
    const rows = await this.prisma.$queryRaw<
      ActivityImportDraftIdempotencyRow[]
    >(Prisma.sql`
      SELECT
        "id",
        "idempotency_hash" AS "idempotencyHash"
      FROM "t_activity_import_draft"
      WHERE "user_id" = ${userId}
        AND "idempotency_key" = ${idempotencyKey}
      LIMIT 1
    `);
    return rows[0] ?? null;
  }

  private assertMatchingIdempotencyHash(
    draft: ActivityImportDraftIdempotencyRow,
    expectedHash: string,
  ) {
    if (draft.idempotencyHash !== expectedHash) {
      throw new ConflictException(
        'Idempotency-Key was already used with different activity data',
      );
    }
  }

  /**
   * 获取活动草稿预览。
   * @param args - 参数。
   * @param args.draftId - 草稿 ID。
   * @param args.userId - 用户 ID。
   * @returns 活动草稿预览。
   */
  async getDraftPreview(args: {
    draftId: string;
    userId: string;
  }): Promise<ActivityImportDraftPreview> {
    const row = await this.getDraftRow(args.draftId, args.userId);
    const activityHashId = row.committedActivityId
      ? await this.activityRead.findHashIdById(
          args.userId,
          row.committedActivityId,
        )
      : null;
    return previewFromDraftRow(row, activityHashId);
  }

  /**
   * 提交活动草稿。
   * @param args - 参数。
   * @param args.draftId - 草稿 ID。
   * @param args.sessionRpe - 会话 RPE。
   * @param args.userId - 用户 ID。
   * @returns 提交结果。
   */
  async commitDraft(args: {
    draftId: string;
    sessionRpe: number | null;
    activityName?: string | null;
    userId: string;
    deferWorkerWake?: boolean;
  }): Promise<CommitActivityImportDraftResult> {
    const sessionRpe = normalizeSessionRpe(args.sessionRpe);
    const customActivityName = normalizeCustomDraftActivityName(
      args.activityName,
    );
    let row = await this.getDraftRow(args.draftId, args.userId);
    if (row.status === 'COMMITTED' && row.committedActivityId) {
      // Commit is idempotent; if the first response was lost before linking,
      // retries must still reconcile the latest selected RPE or custom title onto the activity.
      if (row.sessionRpe !== sessionRpe || customActivityName !== null) {
        await this.prisma.$transaction(async (tx) => {
          const activity = await tx.activity.findFirst({
            where: { id: row.committedActivityId!, userId: args.userId },
            select: {
              id: true,
              startTime: true,
              processingStatus: true,
              activityName: true,
              titleSource: true,
            },
          });
          if (!activity) {
            throw new NotFoundException('Committed activity not found');
          }
          const rpeChanged = row.sessionRpe !== sessionRpe;
          const titleChanged =
            customActivityName !== null &&
            (activity.activityName !== customActivityName ||
              activity.titleSource !== $Enums.ActivityTitleSource.USER_CUSTOM);
          if (!rpeChanged && !titleChanged) {
            return;
          }
          const awaitingInitialPipeline =
            activity.processingStatus ===
            $Enums.ActivityProcessingStatus.MATERIALIZED;
          const updateData: Prisma.ActivityUpdateInput = {
            ...(titleChanged
              ? {
                  activityName: customActivityName!,
                  titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
                }
              : {}),
            ...(rpeChanged
              ? awaitingInitialPipeline
                ? { sessionRpe }
                : {
                    sessionRpe,
                    processingStatus: $Enums.ActivityProcessingStatus.ANALYZING,
                    processingUpdatedAt: new Date(),
                    readyAt: null,
                  }
              : {}),
          };
          await tx.activity.update({
            where: { id: activity.id },
            data: updateData,
          });
          if (rpeChanged) {
            await tx.activityImportDraft.update({
              where: { id: row.id },
              data: { sessionRpe },
            });
            if (!awaitingInitialPipeline) {
              await createActivityInputReplayJob(tx, {
                userId: args.userId,
                effectiveFrom: activity.startTime,
                includeActivityIds: [activity.id],
                triggerSource: 'activity_import_draft_rpe_changed',
                affectedPipelines: ['TRAINING_LOAD', 'PMC'],
              });
            }
          }
        });
        row = await this.getDraftRow(args.draftId, args.userId);
      }
      const activityHashId = await this.activityRead.findHashIdById(
        args.userId,
        row.committedActivityId,
      );
      if (!activityHashId) {
        throw new NotFoundException('Committed activity not found');
      }
      return {
        activityHashId,
        activityId: row.committedActivityId,
        batchId: '',
        importItemId: '',
        preview: previewFromDraftRow(row, activityHashId, customActivityName),
      };
    }
    if (
      row.status === 'COMMITTING' &&
      Date.now() - row.updatedAt.getTime() > DRAFT_COMMITTING_LEASE_MS
    ) {
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "t_activity_import_draft"
        SET "status" = ${'READY'}, "updated_at" = NOW()
        WHERE "id" = ${row.id}
          AND "user_id" = ${args.userId}
          AND "status" = ${'COMMITTING'}
          AND "updated_at" = (${row.updatedAt}::timestamptz AT TIME ZONE 'UTC')
      `);
      row = await this.getDraftRow(args.draftId, args.userId);
    }
    if (row.status !== 'READY') {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.activity_draft_not_ready'),
      });
    }
    if (!row.sourceObjectId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.activity_draft_source_file_missing'),
      });
    }

    const claimedAt = new Date();
    const claimed = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "t_activity_import_draft"
      SET "status" = ${'COMMITTING'},
          "updated_at" = (${claimedAt}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${row.id}
        AND "user_id" = ${args.userId}
        AND "status" = ${'READY'}
    `);
    if (claimed !== 1) {
      throw new ConflictException('Activity draft is already being committed');
    }

    const itemLockToken = `draft-inline:${randomUUID()}`;
    let batch: { id: string } | null = null;
    let item: { id: string } | null = null;
    let createdActivityId: number | null = null;
    try {
      const payload = parsePayload(row.payload);
      // Batch and import item creation are part of the commit attempt; any failure releases the draft claim.
      batch = await this.importJobs.batchJobs().create({
        data: {
          userId: args.userId,
          sourceKind: 'FILE',
          status: 'RUNNING',
          totalCount: 1,
          requestContext: {
            draftId: row.id,
            source: 'activity_import_draft',
            fileName: row.fileName,
          } as Prisma.InputJsonValue,
          startedAt: new Date(),
        },
      });
      item = await this.importJobs.itemJobs().create({
        data: {
          batchJobId: batch.id,
          userId: args.userId,
          sourceObjectId: row.sourceObjectId,
          sourceKind: 'FILE',
          sourceUid: row.sourceUid,
          position: 0,
          status: 'MATERIALIZING',
          // Lease the item during inline materialization so background workers cannot claim
          // it concurrently before the commit transaction hands it off or completes it.
          lockToken: itemLockToken,
          leaseExpiresAt: new Date(Date.now() + DRAFT_COMMITTING_LEASE_MS),
          sourceRef: {
            draftId: row.id,
            fileName: row.fileName,
            fileKey: row.fileKey,
            kind: 'activity_import_draft',
          } as Prisma.InputJsonValue,
          startedAt: new Date(),
        },
      });
      const materialized = await this.materializer.materialize({
        itemJobId: item.id,
        itemLockToken,
        userId: args.userId,
        batchJobId: batch.id,
        sourceObjectId: row.sourceObjectId,
        payload,
      });
      if (materialized.created) {
        createdActivityId = materialized.activity.id;
      }

      const activity = materialized.activity;
      const batchId = batch.id;
      const itemId = item.id;
      const handoffPayload: CanonicalActivityPayload =
        sessionRpe != null
          ? {
              ...payload,
              summary: { ...payload.summary, sessionRpe },
            }
          : payload;

      const preview = await this.prisma.$transaction(
        async (tx) => {
          if (!materialized.shouldRebuild) {
            // Obey ASSOCIATED_NO_REBUILD: do not rebuild Parquet or touch existing RPE/READY state.
            // Still honor an explicit user-entered custom title from the commit request.
            if (customActivityName !== null) {
              await tx.activity.update({
                where: { id: activity.id },
                data: {
                  activityName: customActivityName,
                  titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
                },
              });
            }
            const completed = await this.importJobs.itemJobs(tx).updateMany({
              where: {
                id: itemId,
                userId: args.userId,
                status: 'MATERIALIZING',
                lockToken: itemLockToken,
              },
              data: {
                activityId: activity.id,
                dedupeKey: payload.identity.dedupeKey,
                status: 'DONE',
                analysisRequired: false,
                outcome: materialized.outcome,
                completedAt: new Date(),
                lockToken: null,
                leaseExpiresAt: null,
                lastError: null,
                lastErrorCode: null,
              },
            });
            if (completed.count !== 1) {
              throw new ConflictException(
                'Activity draft import item lease lost',
              );
            }
            await this.importBatchService.refreshBatchProgress(batchId, tx);
          } else {
            // For newly materialized activities, persist sessionRpe immediately so it is visible
            // before async Parquet/LIGHT/HEAVY processing finishes. Existing primary replacements
            // preserve user-edited RPE and only backfill via handoffPayload in commitStagedDataset.
            // When the user explicitly supplied a custom title on commit, persist it as USER_CUSTOM
            // so commitStagedDataset preserves it and never overwrites it with AUTO fallback.
            const immediateUpdate: Prisma.ActivityUpdateInput = {
              ...(materialized.created && sessionRpe != null
                ? { sessionRpe }
                : {}),
              ...(customActivityName !== null
                ? {
                    activityName: customActivityName,
                    titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
                  }
                : {}),
            };
            if (Object.keys(immediateUpdate).length > 0) {
              await tx.activity.update({
                where: { id: activity.id },
                data: immediateUpdate,
              });
            }
            const queued = await this.importJobs.itemJobs(tx).updateMany({
              where: {
                id: itemId,
                userId: args.userId,
                status: 'MATERIALIZING',
                lockToken: itemLockToken,
              },
              data: {
                activityId: activity.id,
                dedupeKey: payload.identity.dedupeKey,
                status: 'QUEUED',
                analysisRequired: true,
                outcome: materialized.outcome,
                availableAt: new Date(),
                lockToken: null,
                leaseExpiresAt: null,
                lastError: null,
                lastErrorCode: null,
                sourceRef: importJsonValue({
                  draftId: row.id,
                  fileName: row.fileName,
                  fileKey: row.fileKey,
                  kind: 'canonical_payload',
                  payload: handoffPayload,
                  compactOnCompletion: true,
                }),
              },
            });
            if (queued.count !== 1) {
              throw new ConflictException(
                'Activity draft import item lease lost',
              );
            }
          }

          const [updatedDraft] = await tx.$queryRaw<
            ActivityImportDraftRow[]
          >(Prisma.sql`
            UPDATE "t_activity_import_draft"
            SET
              "status" = ${'COMMITTED'},
              "session_rpe" = ${sessionRpe},
              "committed_activity_id" = ${activity.id},
              "committed_at" = NOW(),
              "updated_at" = NOW()
            WHERE "id" = ${row.id}
              AND "user_id" = ${args.userId}
              AND "status" = ${'COMMITTING'}
              AND "updated_at" = (${claimedAt}::timestamptz AT TIME ZONE 'UTC')
            RETURNING
              "id",
              "user_id" AS "userId",
              "source_object_id" AS "sourceObjectId",
              "source_kind"::text AS "sourceKind",
              "source_uid" AS "sourceUid",
              "file_name" AS "fileName",
              "file_key" AS "fileKey",
              "raw_storage_key" AS "rawStorageKey",
              "status",
              "payload",
              "summary",
              "session_rpe" AS "sessionRpe",
              "committed_activity_id" AS "committedActivityId",
              "committed_at" AS "committedAt",
              "created_at" AS "createdAt",
              "updated_at" AS "updatedAt"
          `);
          if (!updatedDraft) {
            throw new ConflictException(
              'Activity draft is already being committed',
            );
          }
          return previewFromDraftRow(
            updatedDraft,
            activity.hashId,
            customActivityName,
          );
        },
        { timeout: 15_000 },
      );

      if (materialized.shouldRebuild && !args.deferWorkerWake) {
        this.wakeImportWorker({
          batchJobId: batchId,
          itemJobId: itemId,
          userId: args.userId,
        });
      }

      return {
        activityHashId: activity.hashId,
        activityId: activity.id,
        batchId,
        importItemId: itemId,
        preview,
      };
    } catch (error) {
      this.logger.error(
        `[活动草稿] 保存失败 draft=${row.id} batch=${batch?.id ?? '-'} item=${item?.id ?? '-'}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      const itemId = item?.id;
      const batchId = batch?.id;
      let canCleanupCreatedOrphan = false;
      try {
        await this.prisma.$transaction(async (tx) => {
          const completedAt = new Date();
          let canRetireBatch = !itemId;
          if (itemId) {
            const stopped = await this.importJobs.itemJobs(tx).updateMany({
              where: {
                id: itemId,
                userId: args.userId,
                status: { in: ['MATERIALIZING', 'PARQUET_BUILDING'] },
                lockToken: itemLockToken,
              },
              data: {
                status: 'DEAD',
                completedAt,
                lockToken: null,
                leaseExpiresAt: null,
                lastError:
                  error instanceof Error ? error.message : String(error),
              },
            });
            canRetireBatch = stopped.count === 1;
          }
          if (batchId && canRetireBatch) {
            // Retrying the draft creates a new batch. Retire this attempt before releasing the draft.
            await this.importJobs.batchJobs(tx).update({
              where: { id: batchId },
              data: {
                status: 'CANCELLED',
                failedCount: itemId ? 1 : 0,
                completedAt,
              },
            });
          }
          if (createdActivityId != null && batchId && canRetireBatch) {
            // Confirm this attempt still holds the COMMITTING claim before orphan cleanup.
            const ownedDraft = await tx.$queryRaw<Array<{ id: string }>>(
              Prisma.sql`
                SELECT "id"
                FROM "t_activity_import_draft"
                WHERE "id" = ${row.id}
                  AND "user_id" = ${args.userId}
                  AND "status" = ${'COMMITTING'}
                  AND "updated_at" = (${claimedAt}::timestamptz AT TIME ZONE 'UTC')
                LIMIT 1
              `,
            );
            canCleanupCreatedOrphan = ownedDraft.length === 1;
          }
        });
        if (canCleanupCreatedOrphan && createdActivityId != null && batchId) {
          // Best-effort cleanup of an uncommitted PADDING/MATERIALIZED activity created
          // by this failed draft commit while this attempt still holds the COMMITTING claim.
          // Never delete if Parquet files, plan links, or another provider source were attached.
          await this.prisma.activity
            .deleteMany({
              where: {
                id: createdActivityId,
                userId: args.userId,
                createdByBatchJobId: batchId,
                status: $Enums.ActivityStatus.PADDING,
                processingStatus: $Enums.ActivityProcessingStatus.MATERIALIZED,
                parquetFiles: { none: {} },
                planWorkoutLinks: { none: {} },
                activitySources: {
                  every: {
                    sourceKind: $Enums.ImportSourceKind.FILE,
                    sourceUid: row.sourceUid,
                  },
                },
              },
            })
            .catch((cleanupError: unknown) => {
              this.logger.warn(
                `[ActivityDraft] Uncommitted orphan cleanup skipped draft=${row.id} activity=${createdActivityId}: ${
                  cleanupError instanceof Error
                    ? cleanupError.message
                    : String(cleanupError)
                }`,
              );
            });
        }
      } finally {
        // Release COMMITTING back to READY only after orphan cleanup settles so a retry
        // cannot reclaim the draft and race with deleteMany.
        await this.prisma.$executeRaw(Prisma.sql`
          UPDATE "t_activity_import_draft"
          SET "status" = ${'READY'}, "updated_at" = NOW()
          WHERE "id" = ${row.id}
            AND "user_id" = ${args.userId}
            AND "status" = ${'COMMITTING'}
            AND "updated_at" = (${claimedAt}::timestamptz AT TIME ZONE 'UTC')
        `);
      }
      if (isDraftCommitConflictError(error)) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  /**
   * 获取活动草稿行。
   * @param draftId - 草稿 ID。
   * @param userId - 用户 ID。
   * @returns 活动草稿行。
   */
  private async getDraftRow(draftId: string, userId: string) {
    const rows = await this.prisma.$queryRaw<
      ActivityImportDraftRow[]
    >(Prisma.sql`
      SELECT
        "id",
        "user_id" AS "userId",
        "source_object_id" AS "sourceObjectId",
        "source_kind"::text AS "sourceKind",
        "source_uid" AS "sourceUid",
        "file_name" AS "fileName",
        "file_key" AS "fileKey",
        "raw_storage_key" AS "rawStorageKey",
        "status",
        "payload",
        "summary",
        "session_rpe" AS "sessionRpe",
        "committed_activity_id" AS "committedActivityId",
        "committed_at" AS "committedAt",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
      FROM "t_activity_import_draft"
      WHERE "id" = ${draftId} AND "user_id" = ${userId}
      LIMIT 1
    `);
    const row = rows[0];
    if (!row) {
      throw new NotFoundException('Activity draft not found');
    }
    return row;
  }
}
