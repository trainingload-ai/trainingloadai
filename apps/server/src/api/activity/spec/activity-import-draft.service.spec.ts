import { createHash } from 'crypto';
import { ConflictException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { $Enums } from '@prisma/client';
import {
  ActivityImportDraftService,
  DRAFT_COMMITTING_LEASE_MS,
} from '../activity-import-draft.service';
import { IMPORT_ITEM_WAKE_EVENT } from '@/importing/importing.events';
import { executeCanonicalDatasetCommit } from '@/importing/canonical-dataset-commit';
import { CanonicalActivityMaterializer } from '@/importing/canonical-activity.materializer';
import { ActivityAssociationService } from '@/importing/activity-association.service';
import { ActivityDatasetSelectorService } from '@/importing/activity-dataset-selector.service';
import { SensorFileQueryService } from '@/sensor/sensor-file-query.service';
import { SensorFileRepository } from '@/sensor/persistence/sensor-file.repository';
import { ActivityIngestService } from '../activity-ingest.service';
import { ImportingJobService } from '@/importing/importing-job.service';
import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import type { CanonicalActivityPayload } from '@/importing/canonical-activity.types';

const userId = 'user_watch_sync';
const idempotencyKey = 'watch-workout:session-123:1';
const fileBuffer = Buffer.from('stable watch workout payload');

function draftRow() {
  return {
    id: 'draft_existing',
    userId,
    sourceObjectId: 'source_existing',
    sourceKind: 'FILE',
    sourceUid: 'file:existing',
    fileName: 'watch.fit',
    fileKey: 'watch.fit',
    rawStorageKey: 'watch.fit',
    status: 'READY',
    payload: { summary: {}, records: [], laps: [] },
    summary: {},
    sessionRpe: null,
    committedActivityId: null,
    committedAt: null,
    createdAt: new Date('2026-08-20T00:00:00.000Z'),
    updatedAt: new Date('2026-08-20T00:00:00.000Z'),
  };
}

function createService(queryResults: unknown[], executeResults: number[] = []) {
  const queryRaw = jest.fn<() => Promise<unknown>>();
  for (const result of queryResults) {
    queryRaw.mockResolvedValueOnce(result);
  }
  const executeRaw = jest.fn<() => Promise<number>>();
  for (const result of executeResults) {
    executeRaw.mockResolvedValueOnce(result);
  }
  const uploadFile = jest.fn();
  const batchCreate = jest.fn<() => Promise<{ id: string }>>();
  const itemCreate = jest.fn<() => Promise<{ id: string }>>();
  const activityFindFirst = jest.fn<() => Promise<{ id: number; startTime: Date; processingStatus?: $Enums.ActivityProcessingStatus }>>();
  const activityUpdate = jest.fn<() => Promise<{ count: number }>>();
  const draftUpdate = jest.fn<() => Promise<{ id: string }>>();
  const recomputeCreate = jest.fn<() => Promise<{ id: string }>>();
  const tx = {
    $executeRaw: executeRaw,
    activity: { findFirst: activityFindFirst, updateMany: activityUpdate },
    activityImportDraft: { update: draftUpdate },
    activityRecomputeJob: { create: recomputeCreate },
  };
  const transaction = jest.fn(async (callback: unknown) => {
    if (typeof callback === 'function') {
      return (callback as (value: typeof tx) => Promise<unknown>)(tx);
    }
    return Promise.all(callback as Promise<unknown>[]);
  });
  const findCommittedActivity = jest.fn<() => Promise<{ hashId: string; activityName?: string }>>();
  const service = new ActivityImportDraftService(
    {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      $transaction: transaction,
    } as never,
    { uploadFile } as never,
    {} as never,
    {} as never,
    {} as never,
    { findFirst: findCommittedActivity } as never,
    { refreshBatchProgress: jest.fn() } as never,
    { t: jest.fn((key: string) => key) } as never,
    {
      batchJobs: () => ({ create: batchCreate }),
      itemJobs: () => ({
        create: itemCreate,
        updateMany: jest
          .fn<() => Promise<{ count: number }>>()
          .mockResolvedValue({ count: 0 }),
      }),
    } as never,
    { scheduleAfterCanonicalCommit: jest.fn(async () => undefined) } as never,
    { emit: jest.fn() } as never,
  );
  return {
    activityFindFirst,
    activityUpdate,
    batchCreate,
    draftUpdate,
    executeRaw,
    findCommittedActivity,
    itemCreate,
    recomputeCreate,
    service,
    transaction,
    uploadFile,
  };
}

function watchFile() {
  return {
    buffer: fileBuffer,
    originalname: 'watch.fit',
    mimetype: 'application/octet-stream',
    size: fileBuffer.length,
  } as Express.Multer.File;
}

describe('ActivityImportDraftService idempotency', () => {
  it('returns the existing draft without uploading the same workout again', async () => {
    const hash = createHash('sha256').update(fileBuffer).digest('hex');
    const { service, uploadFile } = createService([
      [{ id: 'draft_existing', idempotencyHash: hash }],
      [draftRow()],
    ]);

    const preview = await service.createFromFile({
      file: watchFile(),
      idempotencyKey,
      userId,
    });

    expect(preview.id).toBe('draft_existing');
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('rejects reuse of a key with different activity bytes', async () => {
    const { service, uploadFile } = createService([
      [{ id: 'draft_existing', idempotencyHash: 'different-hash' }],
    ]);

    await expect(
      service.createFromFile({
        file: watchFile(),
        idempotencyKey,
        userId,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('allows only one caller to claim a READY draft for commit', async () => {
    const { batchCreate, service } = createService([[draftRow()]], [0]);

    await expect(
      service.commitDraft({
        draftId: 'draft_existing',
        sessionRpe: null,
        userId,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it('releases the COMMITTING claim if batch creation fails', async () => {
    const { batchCreate, executeRaw, service } = createService(
      [[draftRow()]],
      [1, 1],
    );
    batchCreate.mockRejectedValueOnce(new Error('batch unavailable'));

    await expect(
      service.commitDraft({
        draftId: 'draft_existing',
        sessionRpe: null,
        userId,
      }),
    ).rejects.toThrow('batch unavailable');
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it('leases an inline MATERIALIZING item so the background worker cannot claim it', async () => {
    const { batchCreate, itemCreate, service } = createService(
      [[draftRow()]],
      [1, 1],
    );
    batchCreate.mockResolvedValueOnce({ id: 'batch-inline' });
    itemCreate.mockResolvedValueOnce({ id: 'item-inline' });

    await expect(
      service.commitDraft({
        draftId: 'draft_existing',
        sessionRpe: 3,
        userId,
      }),
    ).rejects.toThrow();

    expect(itemCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: 'MATERIALIZING',
        lockToken: expect.stringMatching(/^draft-inline:/),
        leaseExpiresAt: expect.any(Date),
      }),
    });
  });

  it('persists a replay job when a committed draft changes RPE', async () => {
    const committed = {
      ...draftRow(),
      status: 'COMMITTED',
      committedActivityId: 42,
      sessionRpe: 2,
    };
    const updated = { ...committed, sessionRpe: 6 };
    const {
      activityFindFirst,
      activityUpdate,
      draftUpdate,
      findCommittedActivity,
      recomputeCreate,
      service,
    } = createService([[committed], [updated]]);
    activityFindFirst.mockResolvedValue({
      id: 42,
      startTime: new Date('2026-08-19T10:00:00.000Z'),
    });
    activityUpdate.mockResolvedValue({ count: 1 });
    draftUpdate.mockResolvedValue({ id: committed.id });
    recomputeCreate.mockResolvedValue({ id: 'replay-rpe' });
    findCommittedActivity.mockResolvedValue({
      hashId: 'activity-hash',
      activityName: 'New name',
    });

    const result = await service.commitDraft({
      draftId: committed.id,
      sessionRpe: 6,
      activityName: 'Old draft name',
      userId,
    });

    expect(result.preview.activityName).toBe('New name');
    expect(activityUpdate).toHaveBeenCalledWith({
      where: { id: 42, userId, state: 1, mergedIntoActivityId: null },
      data: {
        sessionRpe: 6,
        processingStatus: 'ANALYZING',
        processingUpdatedAt: expect.any(Date),
        readyAt: null,
      },
    });
    expect(recomputeCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId,
        reason: 'ACTIVITY_INPUT_CHANGED',
        triggerSource: 'activity_import_draft_rpe_changed',
        affectedPipelines: ['TRAINING_LOAD', 'PMC'],
      }),
    });
    expect(result.activityHashId).toBe('activity-hash');
  });

  it('updates sessionRpe on a MATERIALIZED committed draft without clobbering status or creating a duplicate replay job', async () => {
    const committed = {
      ...draftRow(),
      status: 'COMMITTED',
      committedActivityId: 43,
      sessionRpe: 2,
    };
    const updated = { ...committed, sessionRpe: 7 };
    const {
      activityFindFirst,
      activityUpdate,
      draftUpdate,
      findCommittedActivity,
      recomputeCreate,
      service,
    } = createService([[committed], [updated]]);
    activityFindFirst.mockResolvedValue({
      id: 43,
      startTime: new Date('2026-08-19T10:00:00.000Z'),
      processingStatus: $Enums.ActivityProcessingStatus.MATERIALIZED,
    });
    activityUpdate.mockResolvedValue({ count: 1 });
    draftUpdate.mockResolvedValue({ id: committed.id });
    findCommittedActivity.mockResolvedValue({ hashId: 'activity-hash-43' });

    const result = await service.commitDraft({
      draftId: committed.id,
      sessionRpe: 7,
      userId,
    });

    expect(activityUpdate).toHaveBeenCalledWith({
      where: { id: 43, userId, state: 1, mergedIntoActivityId: null },
      data: { sessionRpe: 7 },
    });
    expect(recomputeCreate).not.toHaveBeenCalled();
    expect(result.activityHashId).toBe('activity-hash-43');
  });

  it('persists explicit recordingSource header metadata into sourceObject and normalized payload', async () => {
    const queryRaw = jest.fn<() => Promise<unknown>>();
    const executeRaw = jest.fn<() => Promise<number>>();
    const uploadFile = jest.fn(async () => ({ fileKey: 'uploads/mobile.fit' }));
    const upsertSourceObject = jest.fn(async () => ({ id: 'src_mobile_1' }));
    const normalize = jest.fn(
      async (input: { metadata?: Record<string, unknown> }) => ({
        payloads: [
          {
            ...buildCanonicalPayload(),
            metadata: { ...(input.metadata ?? {}) },
          },
        ],
      }),
    );
    const resolveSportDefinitionCode = jest.fn(async () => 'ROAD_RUNNING');
    queryRaw.mockResolvedValueOnce([
      {
        ...draftRow(),
        id: 'draft_mobile_1',
        payload: buildCanonicalPayload(),
      },
    ]);
    const service = new ActivityImportDraftService(
      {
        $queryRaw: queryRaw,
        $executeRaw: executeRaw,
        $transaction: jest.fn(),
      } as never,
      { uploadFile } as never,
      { normalize } as never,
      { resolveSportDefinitionCode } as never,
      {} as never,
      { findHashIdById: jest.fn() } as never,
      { refreshBatchProgress: jest.fn() } as never,
      { t: jest.fn((key: string) => key) } as never,
      { sourceObjects: () => ({ upsert: upsertSourceObject }) } as never,
      { scheduleAfterCanonicalCommit: jest.fn() } as never,
      { emit: jest.fn() } as never,
    );

    await service.createFromFile({
      file: watchFile(),
      recordingSource: 'mobile_app',
      userId,
    });

    expect(upsertSourceObject).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          metadata: expect.objectContaining({
            recordingSource: 'mobile_app',
          }),
        }),
      }),
    );
    expect(normalize).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          recordingSource: 'mobile_app',
        }),
      }),
    );
  });
});

function buildCanonicalPayload(overrides?: {
  sourceUid?: string;
  checksum?: string;
  dedupeKey?: string;
  recordCount?: number;
  withHeartRate?: boolean;
}): CanonicalActivityPayload {
  const checksum = overrides?.checksum ?? 'checksum-draft-run-1';
  const recordCount = overrides?.recordCount ?? 20;
  const startMs = Date.parse('2026-08-20T07:58:21.000Z');
  const records = Array.from({ length: recordCount }, (_, idx) => ({
    timestamp: new Date(startMs + idx * 1000).toISOString(),
    distance: idx * 3,
    speed: 3.0,
    ...(overrides?.withHeartRate ? { heartRate: 145 } : {}),
  }));
  return {
    source: {
      kind: 'FILE',
      sourceUid: overrides?.sourceUid ?? 'file:draft-run-1',
      sourceChecksum: checksum,
      fileName: 'phone-run.fit',
      fileKey: 'uploads/phone-run.fit',
    },
    identity: {
      dedupeKey: overrides?.dedupeKey ?? 'dedupe-draft-run-1',
      datasetChecksum: checksum,
    },
    summary: {
      name: 'Morning Run',
      sportType: 'RUN',
      subSportType: 'ROAD_RUNNING',
      startTime: '2026-08-20T07:58:21.000Z',
      endTime: '2026-08-20T08:23:31.000Z',
      elapsedTime: 1510,
      timerTime: 1500,
      distance: 2607,
    },
    laps: [],
    records,
    lengths: [],
    metadata: { source: 'activity_import_draft' },
  } as unknown as CanonicalActivityPayload;
}

type InMemoryActivity = {
  id: number;
  hashId: string;
  userId: string;
  createdByBatchJobId: string | null;
  sportType: string;
  sportDefinitionCode: string | null;
  subSport: number | null;
  startTime: Date | null;
  endTime: Date | null;
  elapsedTime: number | null;
  distance: number | null;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
  timezone: string | null;
  sessionRpe: number | null;
  state: number;
  status: $Enums.ActivityStatus;
  processingStatus: $Enums.ActivityProcessingStatus;
  processingUpdatedAt: Date | null;
  readyAt: Date | null;
  createdAt: Date;
};

type InMemoryActivitySource = {
  id: string;
  activityId: number;
  userId: string;
  batchJobId: string | null;
  sourceObjectId: string | null;
  canonicalSnapshotId: string | null;
  sourceKind: string;
  provider: string | null;
  sourceUid: string;
  externalId: string | null;
  dedupeKey: string | null;
  sourceChecksum: string | null;
  metadata: Record<string, unknown>;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: Date;
};

type InMemoryItemJob = {
  id: string;
  batchJobId: string;
  userId: string;
  sourceObjectId: string;
  sourceKind: string;
  sourceUid: string;
  sourceRevision: string | null;
  sourceRef: Record<string, unknown> | null;
  position: number;
  status: string;
  lockToken: string | null;
  leaseExpiresAt: Date | null;
  activityId: number | null;
  outcome: string | null;
  lastError: string | null;
};

function createRealFenceHarness(options?: {
  payload?: CanonicalActivityPayload;
  existingActivity?: Partial<InMemoryActivity>;
  existingPrimarySource?: Partial<InMemoryActivitySource> & {
    snapshotPayload?: CanonicalActivityPayload;
    ownerItemStatus?: string;
  };
}) {
  const payload = options?.payload ?? buildCanonicalPayload();
  let nextBatchSeq = 1;
  let nextItemSeq = 1;
  let nextSnapshotSeq = 1;
  let nextSourceSeq = 1;
  let nextActivityId = 100;

  const sourceObject = {
    id: 'src_draft_1',
    userId,
    sourceKind: 'FILE',
    sourceUid: payload.source.sourceUid,
    accountRef: null,
    importRevision: null,
    importRevokedAt: null,
    updatedAt: new Date('2026-08-20T08:24:00.000Z'),
  };

  let draft = {
    ...draftRow(),
    id: 'draft_real_1',
    sourceObjectId: sourceObject.id,
    sourceUid: payload.source.sourceUid,
    payload,
    summary: payload.summary,
    status: 'READY' as 'READY' | 'COMMITTING' | 'COMMITTED' | 'DISCARDED',
    sessionRpe: null as number | null,
    committedActivityId: null as number | null,
    committedAt: null as Date | null,
  };

  const batches = new Map<string, Record<string, unknown>>();
  const items = new Map<string, InMemoryItemJob>();
  const itemStatusHistory = new Map<string, string[]>();
  const snapshots = new Map<
    string,
    { id: string; itemJobId: string; payload: CanonicalActivityPayload }
  >();
  const activities = new Map<number, InMemoryActivity>();
  const sources = new Map<string, InMemoryActivitySource>();
  const parquetFiles = new Map<
    string,
    {
      activityId: number;
      type: string;
      parquetPath: string;
      fileSize: number;
      pointCount: number;
      storageStrategy: string;
      checksum: string;
    }
  >();
  const planWorkoutLinks = new Map<number, number>();
  const committedStatusesObserved: string[] = [];
  const cleanupTimeline: string[] = [];

  if (options?.existingActivity) {
    const existing: InMemoryActivity = {
      id: options.existingActivity.id ?? 50,
      hashId: options.existingActivity.hashId ?? 'hash_existing_50',
      userId,
      createdByBatchJobId: options.existingActivity.createdByBatchJobId ?? null,
      sportType: options.existingActivity.sportType ?? 'RUN',
      sportDefinitionCode:
        options.existingActivity.sportDefinitionCode ?? 'ROAD_RUNNING',
      subSport: options.existingActivity.subSport ?? null,
      startTime:
        options.existingActivity.startTime ??
        new Date('2026-08-20T07:58:14.000Z'),
      endTime:
        options.existingActivity.endTime ??
        new Date('2026-08-20T08:23:16.000Z'),
      elapsedTime: options.existingActivity.elapsedTime ?? 1502,
      distance: options.existingActivity.distance ?? 2485.1,
      startLat: null,
      startLng: null,
      endLat: null,
      endLng: null,
      timezone: 'UTC',
      sessionRpe: options.existingActivity.sessionRpe ?? null,
      state: 1,
      status: options.existingActivity.status ?? $Enums.ActivityStatus.FINISHED,
      processingStatus:
        options.existingActivity.processingStatus ??
        $Enums.ActivityProcessingStatus.READY,
      processingUpdatedAt: new Date('2026-08-20T08:24:00.000Z'),
      readyAt:
        options.existingActivity.readyAt === undefined
          ? new Date('2026-08-20T08:24:00.000Z')
          : options.existingActivity.readyAt,
      createdAt: new Date('2026-08-20T08:24:00.000Z'),
    };
    activities.set(existing.id, existing);
    nextActivityId = Math.max(nextActivityId, existing.id + 1);

    if (options.existingPrimarySource) {
      const priorItemId = 'item_prior_owner';
      items.set(priorItemId, {
        id: priorItemId,
        batchJobId: 'batch_prior_owner',
        userId,
        sourceObjectId: sourceObject.id,
        sourceKind: options.existingPrimarySource.sourceKind ?? 'GARMIN',
        sourceUid:
          options.existingPrimarySource.sourceUid ?? 'garmin:existing-1',
        sourceRevision: null,
        sourceRef: null,
        position: 0,
        status: options.existingPrimarySource.ownerItemStatus ?? 'DONE',
        lockToken: null,
        leaseExpiresAt: null,
        activityId: existing.id,
        outcome: 'CREATED',
        lastError: null,
      });
      const priorSnapId =
        options.existingPrimarySource.canonicalSnapshotId ?? 'snap_prior_1';
      snapshots.set(priorSnapId, {
        id: priorSnapId,
        itemJobId: priorItemId,
        payload:
          options.existingPrimarySource.snapshotPayload ??
          buildCanonicalPayload({
            sourceUid:
              options.existingPrimarySource.sourceUid ?? 'garmin:existing-1',
            checksum:
              options.existingPrimarySource.sourceChecksum ??
              'checksum-prior-1',
          }),
      });
      const primarySource: InMemoryActivitySource = {
        id: options.existingPrimarySource.id ?? 'asrc_existing_primary',
        activityId: existing.id,
        userId,
        batchJobId: options.existingPrimarySource.batchJobId ?? null,
        sourceObjectId: options.existingPrimarySource.sourceObjectId ?? null,
        canonicalSnapshotId: priorSnapId,
        sourceKind: options.existingPrimarySource.sourceKind ?? 'GARMIN',
        provider: options.existingPrimarySource.provider ?? 'garmin',
        sourceUid:
          options.existingPrimarySource.sourceUid ?? 'garmin:existing-1',
        externalId: options.existingPrimarySource.externalId ?? null,
        dedupeKey:
          options.existingPrimarySource.dedupeKey ?? 'dedupe-existing-1',
        sourceChecksum:
          options.existingPrimarySource.sourceChecksum ?? 'checksum-prior-1',
        metadata: options.existingPrimarySource.metadata ?? {},
        isPrimary: true,
        isActive: true,
        createdAt: new Date('2026-08-20T08:24:00.000Z'),
      };
      sources.set(primarySource.id, primarySource);
    }
  }

  function matchesItemWhere(
    row: InMemoryItemJob,
    where: Record<string, unknown>,
  ): boolean {
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.userId !== undefined && row.userId !== where.userId) return false;
    if (where.lockToken !== undefined && row.lockToken !== where.lockToken) {
      return false;
    }
    if (where.status !== undefined) {
      if (typeof where.status === 'string') {
        if (row.status !== where.status) return false;
      } else if (
        typeof where.status === 'object' &&
        where.status !== null &&
        'in' in where.status
      ) {
        const allowed = (where.status as { in: string[] }).in;
        if (!allowed.includes(row.status)) return false;
      }
    }
    if (
      where.leaseExpiresAt &&
      typeof where.leaseExpiresAt === 'object' &&
      'gt' in where.leaseExpiresAt
    ) {
      const threshold = (where.leaseExpiresAt as { gt: Date }).gt;
      if (!row.leaseExpiresAt || row.leaseExpiresAt <= threshold) return false;
    }
    return true;
  }

  function attachSourceRelations(src: InMemoryActivitySource) {
    const snap = src.canonicalSnapshotId
      ? snapshots.get(src.canonicalSnapshotId)
      : undefined;
    const ownerItem = snap ? items.get(snap.itemJobId) : undefined;
    return {
      ...src,
      activity: activities.get(src.activityId) ?? null,
      canonicalSnapshot: snap
        ? {
            id: snap.id,
            payload: snap.payload,
            itemJob: ownerItem
              ? {
                  status: ownerItem.status,
                  sourceRevision: ownerItem.sourceRevision,
                  sourceObject: {
                    importRevision: sourceObject.importRevision,
                    importRevokedAt: sourceObject.importRevokedAt,
                  },
                }
              : null,
          }
        : null,
    };
  }

  const prisma: Record<string, any> = {
    t_user: {
      findUnique: jest.fn(async () => ({
        id: userId,
        accountDeletionRequestedAt: null,
      })),
    },
    importSourceObject: {
      update: jest.fn(async ({ data }: { data: { updatedAt: Date } }) => {
        sourceObject.updatedAt = data.updatedAt;
        return sourceObject;
      }),
    },
    importBatchJob: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `batch_${nextBatchSeq++}`;
        const row = { id, ...data };
        batches.set(id, row);
        return row;
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const existing = batches.get(where.id);
          if (!existing) throw new Error(`Batch ${where.id} not found`);
          const updated = { ...existing, ...data };
          batches.set(where.id, updated);
          return updated;
        },
      ),
    },
    importItemJob: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `item_${nextItemSeq++}`;
        const row: InMemoryItemJob = {
          id,
          batchJobId: String(data.batchJobId),
          userId: String(data.userId),
          sourceObjectId: String(data.sourceObjectId),
          sourceKind: String(data.sourceKind),
          sourceUid: String(data.sourceUid),
          sourceRevision: (data.sourceRevision as string | null) ?? null,
          sourceRef: (data.sourceRef as Record<string, unknown> | null) ?? null,
          position: Number(data.position ?? 0),
          status: String(data.status),
          lockToken: (data.lockToken as string | null) ?? null,
          leaseExpiresAt: (data.leaseExpiresAt as Date | null) ?? null,
          activityId: null,
          outcome: null,
          lastError: null,
        };
        items.set(id, row);
        itemStatusHistory.set(id, [row.status]);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const row = items.get(where.id);
        return row ? { ...row, sourceObject } : null;
      }),
      findFirst: jest.fn(
        async ({ where }: { where: Record<string, unknown> }) => {
          const match = Array.from(items.values()).find((row) =>
            matchesItemWhere(row, where),
          );
          if (match && where.status === 'PARQUET_BUILDING') {
            committedStatusesObserved.push(match.status);
          }
          return match ? { ...match, sourceObject } : null;
        },
      ),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const row of items.values()) {
            if (!matchesItemWhere(row, where)) continue;
            if (typeof data.status === 'string' && data.status !== row.status) {
              itemStatusHistory.get(row.id)?.push(data.status);
            }
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    canonicalActivitySnapshot: {
      upsert: jest.fn(
        async ({
          where,
          create,
        }: {
          where: { itemJobId: string };
          create: { payload: CanonicalActivityPayload };
        }) => {
          const existing = Array.from(snapshots.values()).find(
            (snap) => snap.itemJobId === where.itemJobId,
          );
          if (existing) {
            existing.payload = create.payload;
            return existing;
          }
          const snap = {
            id: `snap_${nextSnapshotSeq++}`,
            itemJobId: where.itemJobId,
            payload: create.payload,
          };
          snapshots.set(snap.id, snap);
          return snap;
        },
      ),
    },
    activity: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = nextActivityId++;
        const created: InMemoryActivity = {
          id,
          hashId: String(data.hashId ?? `hash_${id}`),
          userId: String(data.userId),
          createdByBatchJobId:
            (data.createdByBatchJobId as string | null) ?? null,
          sportType: String(data.sportType ?? 'RUN'),
          sportDefinitionCode:
            (data.sportDefinitionCode as string | null) ?? null,
          subSport: (data.subSport as number | null) ?? null,
          startTime: (data.startTime as Date | null) ?? null,
          endTime: (data.endTime as Date | null) ?? null,
          elapsedTime: (data.elapsedTime as number | null) ?? null,
          distance: (data.distance as number | null) ?? null,
          startLat: (data.startLat as number | null) ?? null,
          startLng: (data.startLng as number | null) ?? null,
          endLat: (data.endLat as number | null) ?? null,
          endLng: (data.endLng as number | null) ?? null,
          timezone: (data.timezone as string | null) ?? null,
          sessionRpe: (data.sessionRpe as number | null) ?? null,
          state: 1,
          status: $Enums.ActivityStatus.PADDING,
          processingStatus:
            (data.processingStatus as $Enums.ActivityProcessingStatus) ??
            $Enums.ActivityProcessingStatus.MATERIALIZED,
          processingUpdatedAt:
            (data.processingUpdatedAt as Date | null) ?? new Date(),
          readyAt: null,
          createdAt: new Date(),
        };
        activities.set(id, created);
        return { ...created };
      }),
      findFirst: jest.fn(
        async ({ where }: { where: { id?: number; userId?: string } }) => {
          const match = Array.from(activities.values()).find(
            (act) =>
              (where.id === undefined || act.id === where.id) &&
              (where.userId === undefined || act.userId === where.userId),
          );
          return match ? { ...match } : null;
        },
      ),
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async ({ where }: { where?: Record<string, any> }) => {
        return Array.from(activities.values())
          .filter((act) => {
            if (where?.userId && act.userId !== where.userId) return false;
            if (where?.sportType && act.sportType !== where.sportType) {
              return false;
            }
            if (where?.activitySources?.some) {
              const notIn: string[] =
                where.activitySources.some.sourceKind?.notIn ?? [];
              const hasOtherSource = Array.from(sources.values()).some(
                (src) =>
                  src.activityId === act.id &&
                  src.isActive &&
                  !notIn.includes(src.sourceKind),
              );
              if (!hasOtherSource) return false;
            }
            return true;
          })
          .map((act) => ({ ...act }));
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: number };
          data: Record<string, unknown>;
        }) => {
          const existing = activities.get(where.id);
          if (!existing) throw new Error(`Activity ${where.id} not found`);
          Object.assign(existing, data);
          return { ...existing };
        },
      ),
      deleteMany: jest.fn(async ({ where }: { where: Record<string, any> }) => {
        cleanupTimeline.push(`activity.deleteMany:${draft.status}`);
        let count = 0;
        for (const [id, act] of Array.from(activities.entries())) {
          if (where.id !== undefined && act.id !== where.id) continue;
          if (where.userId !== undefined && act.userId !== where.userId) {
            continue;
          }
          if (
            where.createdByBatchJobId !== undefined &&
            act.createdByBatchJobId !== where.createdByBatchJobId
          ) {
            continue;
          }
          if (where.status !== undefined && act.status !== where.status) {
            continue;
          }
          if (
            where.processingStatus !== undefined &&
            act.processingStatus !== where.processingStatus
          ) {
            continue;
          }
          const actParquets = Array.from(parquetFiles.values()).filter(
            (pf) => pf.activityId === id,
          );
          if (where.parquetFiles?.none && actParquets.length > 0) continue;
          if (
            where.planWorkoutLinks?.none &&
            (planWorkoutLinks.get(id) ?? 0) > 0
          ) {
            continue;
          }
          const actSources = Array.from(sources.values()).filter(
            (src) => src.activityId === id,
          );
          if (where.activitySources?.every) {
            const expected = where.activitySources.every;
            const allMatch = actSources.every(
              (src) =>
                src.sourceKind === expected.sourceKind &&
                src.sourceUid === expected.sourceUid,
            );
            if (!allMatch) continue;
          }
          activities.delete(id);
          for (const src of actSources) sources.delete(src.id);
          count += 1;
        }
        return { count };
      }),
    },
    activitySource: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `asrc_${nextSourceSeq++}`;
        const src: InMemoryActivitySource = {
          id,
          activityId: Number(data.activityId),
          userId: String(data.userId),
          batchJobId: (data.batchJobId as string | null) ?? null,
          sourceObjectId: (data.sourceObjectId as string | null) ?? null,
          canonicalSnapshotId:
            (data.canonicalSnapshotId as string | null) ?? null,
          sourceKind: String(data.sourceKind),
          provider: (data.provider as string | null) ?? null,
          sourceUid: String(data.sourceUid),
          externalId: (data.externalId as string | null) ?? null,
          dedupeKey: (data.dedupeKey as string | null) ?? null,
          sourceChecksum: (data.sourceChecksum as string | null) ?? null,
          metadata: (data.metadata as Record<string, unknown>) ?? {},
          isPrimary: Boolean(data.isPrimary),
          isActive: data.isActive !== false,
          createdAt: new Date(),
        };
        sources.set(id, src);
        return attachSourceRelations(src);
      }),
      upsert: jest.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: {
            activity_source_identity_unique: {
              userId: string;
              sourceKind: string;
              sourceUid: string;
            };
          };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const key = where.activity_source_identity_unique;
          const existing = Array.from(sources.values()).find(
            (src) =>
              src.userId === key.userId &&
              src.sourceKind === key.sourceKind &&
              src.sourceUid === key.sourceUid,
          );
          if (existing) {
            Object.assign(existing, update);
            return attachSourceRelations(existing);
          }
          return prisma.activitySource.create({ data: create });
        },
      ),
      findUnique: jest.fn(
        async ({
          where,
        }: {
          where: {
            activity_source_identity_unique: {
              userId: string;
              sourceKind: string;
              sourceUid: string;
            };
          };
        }) => {
          const key = where.activity_source_identity_unique;
          const match = Array.from(sources.values()).find(
            (src) =>
              src.userId === key.userId &&
              src.sourceKind === key.sourceKind &&
              src.sourceUid === key.sourceUid,
          );
          return match ? attachSourceRelations(match) : null;
        },
      ),
      findFirst: jest.fn(
        async ({ where }: { where: Record<string, unknown> }) => {
          const match = Array.from(sources.values()).find((src) => {
            if (
              where.activityId !== undefined &&
              src.activityId !== where.activityId
            ) {
              return false;
            }
            if (where.userId !== undefined && src.userId !== where.userId) {
              return false;
            }
            if (
              where.sourceChecksum !== undefined &&
              src.sourceChecksum !== where.sourceChecksum
            ) {
              return false;
            }
            if (
              where.isPrimary !== undefined &&
              src.isPrimary !== where.isPrimary
            ) {
              return false;
            }
            if (
              where.isActive !== undefined &&
              src.isActive !== where.isActive
            ) {
              return false;
            }
            return true;
          });
          return match ? attachSourceRelations(match) : null;
        },
      ),
      findMany: jest.fn(async ({ where }: { where: Record<string, any> }) => {
        return Array.from(sources.values())
          .filter((src) => {
            if (where.userId && src.userId !== where.userId) return false;
            if (where.dedupeKey && src.dedupeKey !== where.dedupeKey) {
              return false;
            }
            if (
              where.isActive !== undefined &&
              src.isActive !== where.isActive
            ) {
              return false;
            }
            if (
              where.sourceKind?.not !== undefined &&
              src.sourceKind === where.sourceKind.not
            ) {
              return false;
            }
            return true;
          })
          .map(attachSourceRelations);
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const existing = sources.get(where.id);
          if (!existing) throw new Error(`Source ${where.id} not found`);
          Object.assign(existing, data);
          return attachSourceRelations(existing);
        },
      ),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const src of sources.values()) {
            if (
              where.activityId !== undefined &&
              src.activityId !== where.activityId
            ) {
              continue;
            }
            if (
              where.isPrimary !== undefined &&
              src.isPrimary !== where.isPrimary
            ) {
              continue;
            }
            if (
              where.isActive !== undefined &&
              src.isActive !== where.isActive
            ) {
              continue;
            }
            Object.assign(src, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    activityParquetFile: {
      findMany: jest.fn(async ({ where }: { where: { activityId: number } }) =>
        Array.from(parquetFiles.values()).filter(
          (pf) => pf.activityId === where.activityId,
        ),
      ),
      deleteMany: jest.fn(
        async ({
          where,
        }: {
          where: { activityId: number; type?: { notIn?: string[] } };
        }) => {
          let count = 0;
          for (const [key, pf] of Array.from(parquetFiles.entries())) {
            if (pf.activityId !== where.activityId) continue;
            if (where.type?.notIn && where.type.notIn.includes(pf.type)) {
              continue;
            }
            parquetFiles.delete(key);
            count += 1;
          }
          return { count };
        },
      ),
      upsert: jest.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { activityId_type: { activityId: number; type: string } };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const key = `${where.activityId_type.activityId}:${where.activityId_type.type}`;
          const existing = parquetFiles.get(key);
          const next = existing
            ? { ...existing, ...update }
            : { ...(create as any) };
          parquetFiles.set(key, next);
          return next;
        },
      ),
    },
    storageObjectGarbage: { upsert: jest.fn(async () => ({ id: 'gc_1' })) },
    activityLap: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    activityZone: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityCoggan: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityBikeScore: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activitySwimScore: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityGOVSS: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityCalculatedPower: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityTrimp: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityVO2Max: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityTrainingEffect: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPeakMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPerformanceTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityFitnessMetricsSnapshot: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityPolyline: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPolylineSegment: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityAiReview: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityMapThumbJob: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    activityThirdPartyMapping: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async () => ({ id: 'map_1' })),
    },
    $executeRaw: jest.fn(
      async (sqlObj: { strings?: readonly string[]; values?: unknown[] }) => {
        const text = (sqlObj?.strings ?? []).join(' ');
        if (text.includes('UPDATE "t_activity_import_draft"')) {
          const values = sqlObj.values ?? [];
          const targetStatus = values[0];
          if (targetStatus === 'COMMITTING') {
            if (draft.status !== 'READY') return 0;
            draft = {
              ...draft,
              status: 'COMMITTING',
              updatedAt: (values[1] as Date) ?? new Date(),
            };
            return 1;
          }
          if (targetStatus === 'READY') {
            const expectedClaimedAt = values[4];
            if (draft.status !== 'COMMITTING') return 0;
            if (
              expectedClaimedAt instanceof Date &&
              draft.updatedAt.getTime() !== expectedClaimedAt.getTime()
            ) {
              return 0;
            }
            draft = {
              ...draft,
              status: 'READY',
              updatedAt: new Date(),
            };
            cleanupTimeline.push('draft.release:READY');
            return 1;
          }
        }
        return 1;
      },
    ),
    $executeRawUnsafe: jest.fn(async () => 1),
    $queryRaw: jest.fn(
      async (sqlObj: { strings?: readonly string[]; values?: unknown[] }) => {
        const text = (sqlObj?.strings ?? []).join(' ');
        if (text.includes('FROM "t_activity_import_draft"')) {
          if (text.includes('AND "updated_at" =')) {
            const values = sqlObj.values ?? [];
            const expectedStatus = values[2];
            const expectedClaimedAt = values[3];
            const matchesStatus = draft.status === expectedStatus;
            const matchesClaimedAt =
              expectedClaimedAt instanceof Date &&
              draft.updatedAt.getTime() === expectedClaimedAt.getTime();
            return matchesStatus && matchesClaimedAt ? [{ id: draft.id }] : [];
          }
          return [{ ...draft }];
        }
        if (text.includes('UPDATE "t_activity_import_draft"')) {
          const values = sqlObj.values ?? [];
          if (draft.status !== 'COMMITTING') return [];
          draft = {
            ...draft,
            status: 'COMMITTED',
            sessionRpe: (values[1] as number | null) ?? null,
            committedActivityId: Number(values[2]),
            committedAt: new Date(),
            updatedAt: new Date(),
          };
          return [{ ...draft }];
        }
        return [];
      },
    ),
    $transaction: jest.fn(async (callback: (tx: any) => Promise<unknown>) =>
      callback(prisma),
    ),
  };

  const importJobs = new ImportingJobService(
    importingJobRepository(prisma as never),
  );
  const sportCatalog = {
    fromProvider: jest.fn(async () => null),
    resolve: jest.fn(async () => ({ code: 'ROAD_RUNNING' })),
    get: jest.fn(async () => ({ code: 'ROAD_RUNNING', family: 'RUN' })),
  };
  const timezoneInitializer = {
    initializeFromAvailableSignals: jest.fn(async () => ({ timezone: 'UTC' })),
    initializeFromCoordinateActivity: jest.fn(async () => undefined),
  };
  const materializer = new CanonicalActivityMaterializer(
    prisma as never,
    { findIanaTimezone: jest.fn(() => 'UTC') } as never,
    sportCatalog as never,
    timezoneInitializer as never,
    new ActivityAssociationService(prisma as never),
    new ActivityDatasetSelectorService(),
    new SensorFileQueryService(new SensorFileRepository(prisma as never)),
    new ActivityIngestService(prisma as never),
    importJobs,
  );

  const stageParquetFilesByCanonicalPayload = jest.fn(
    async (activity: { id: number }) => [
      {
        type: 'RECORDS',
        parquetPath: `parquet/${activity.id}/records.parquet`,
        fileSize: 1024,
        pointCount: payload.records.length,
        storageStrategy: 'REMOTE',
        checksum: 'parquet-checksum-1',
      },
    ],
  );
  const retireStagedParquetFiles = jest.fn(async () => undefined);
  const runLightMetricsPipeline = jest.fn(async () => undefined);
  const generateParquetFileByCanonicalPayload = jest.fn(async () => undefined);
  const refreshBatchProgress = jest.fn(async () => undefined);
  const scheduleAfterCanonicalCommit = jest.fn(async () => undefined);
  const eventsEmit = jest.fn();

  const service = new ActivityImportDraftService(
    prisma as never,
    { uploadFile: jest.fn() } as never,
    {} as never,
    materializer,
    {
      stageParquetFilesByCanonicalPayload,
      retireStagedParquetFiles,
      runLightMetricsPipeline,
      generateParquetFileByCanonicalPayload,
    } as never,
    {
      findHashIdById: jest.fn(
        async (_uid: string, activityId: number) =>
          activities.get(activityId)?.hashId ?? null,
      ),
    } as never,
    { refreshBatchProgress } as never,
    { t: jest.fn((key: string) => key) } as never,
    importJobs,
    { scheduleAfterCanonicalCommit } as never,
    { emit: eventsEmit } as never,
  );

  return {
    activities,
    batches,
    cleanupTimeline,
    committedStatusesObserved,
    eventsEmit,
    getDraft: () => draft,
    itemStatusHistory,
    items,
    materializer,
    mutateDraft: (patch: Partial<typeof draft>) => {
      draft = { ...draft, ...patch };
    },
    parquetFiles,
    prisma,
    refreshBatchProgress,
    retireStagedParquetFiles,
    runLightMetricsPipeline,
    scheduleAfterCanonicalCommit,
    service,
    sources,
    stageParquetFilesByCanonicalPayload,
  };
}

describe('ActivityImportDraftService commitDraft async handoff and fence state machine', () => {
  it('CREATED: hands off MATERIALIZING -> QUEUED with canonical_payload, persists sessionRpe, wakes worker, and completes asynchronously without blocking HTTP', async () => {
    const harness = createRealFenceHarness();

    const result = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 6,
      userId,
    });

    expect(result.preview.status).toBe('COMMITTED');
    expect(harness.stageParquetFilesByCanonicalPayload).not.toHaveBeenCalled();
    expect(harness.runLightMetricsPipeline).not.toHaveBeenCalled();
    expect(harness.itemStatusHistory.get(result.importItemId)).toEqual([
      'MATERIALIZING',
      'QUEUED',
    ]);
    const handedOffItem = harness.items.get(result.importItemId);
    expect(handedOffItem).toMatchObject({
      status: 'QUEUED',
      activityId: result.activityId,
      analysisRequired: true,
      outcome: 'CREATED',
      lockToken: null,
      leaseExpiresAt: null,
    });
    const sourceRef = handedOffItem?.sourceRef as {
      kind?: string;
      compactOnCompletion?: boolean;
      payload?: CanonicalActivityPayload;
    };
    expect(sourceRef.kind).toBe('canonical_payload');
    expect(sourceRef.compactOnCompletion).toBe(true);
    expect(sourceRef.payload?.summary.sessionRpe).toBe(6);

    const created = harness.activities.get(result.activityId);
    expect(created).toMatchObject({
      status: $Enums.ActivityStatus.PADDING,
      processingStatus: $Enums.ActivityProcessingStatus.MATERIALIZED,
      sessionRpe: 6,
    });
    expect(harness.getDraft().status).toBe('COMMITTED');
    expect(harness.eventsEmit).toHaveBeenCalledWith(IMPORT_ITEM_WAKE_EVENT, {
      batchJobId: result.batchId,
      itemJobId: result.importItemId,
      userId,
    });

    // Simulate ImportItemWorkerService claiming the handed-off QUEUED item and
    // finishing PARQUET_BUILDING -> commitStagedDataset -> LIGHT -> FINISHED/ANALYZING.
    const workerLockToken = 'worker-lease-1';
    handedOffItem!.status = 'MATERIALIZING';
    handedOffItem!.lockToken = workerLockToken;
    handedOffItem!.leaseExpiresAt = new Date(Date.now() + 60_000);

    const workerMaterialized = await harness.materializer.materialize({
      itemJobId: result.importItemId,
      itemLockToken: workerLockToken,
      userId,
      batchJobId: result.batchId,
      sourceObjectId: 'src_real_1',
      payload: sourceRef.payload!,
    });
    expect(workerMaterialized.created).toBe(false);
    expect(workerMaterialized.activity.id).toBe(result.activityId);
    expect(workerMaterialized.shouldRebuild).toBe(true);
    expect(workerMaterialized.pendingCommit).not.toBeNull();
    expect(harness.activities.size).toBe(1);

    handedOffItem!.status = 'PARQUET_BUILDING';
    await executeCanonicalDatasetCommit(
      {
        materializer: harness.materializer,
        activityService: {
          stageParquetFilesByCanonicalPayload:
            harness.stageParquetFilesByCanonicalPayload as never,
          retireStagedParquetFiles: harness.retireStagedParquetFiles,
          runLightMetricsPipeline: harness.runLightMetricsPipeline,
          generateParquetFileByCanonicalPayload: jest.fn(async () => undefined),
        },
        activityMapDerivation: {
          scheduleAfterCanonicalCommit: harness.scheduleAfterCanonicalCommit,
        },
      },
      {
        materialized: workerMaterialized,
        payload: sourceRef.payload!,
        userId,
        batchJobId: result.batchId,
        sourceObjectId: 'src_real_1',
        itemJobId: result.importItemId,
        itemLockToken: workerLockToken,
      },
    );

    expect(harness.committedStatusesObserved).toEqual(['PARQUET_BUILDING']);
    expect(harness.parquetFiles.size).toBe(1);
    expect(harness.runLightMetricsPipeline).toHaveBeenCalledTimes(1);
    expect(harness.scheduleAfterCanonicalCommit).toHaveBeenCalledWith(
      result.activityId,
      userId,
    );
    expect(harness.activities.get(result.activityId)).toMatchObject({
      processingStatus: $Enums.ActivityProcessingStatus.ANALYZING,
      sessionRpe: 6,
    });
  });

  it('defers worker wake-up when deferWorkerWake is true and emits on wakeImportWorker()', async () => {
    const harness = createRealFenceHarness();

    const result = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 5,
      userId,
      deferWorkerWake: true,
    });

    expect(harness.eventsEmit).not.toHaveBeenCalled();
    harness.service.wakeImportWorker({
      batchJobId: result.batchId,
      itemJobId: result.importItemId,
      userId,
    });
    expect(harness.eventsEmit).toHaveBeenCalledWith(IMPORT_ITEM_WAKE_EVENT, {
      batchJobId: result.batchId,
      itemJobId: result.importItemId,
      userId,
    });
  });

  it('PRIMARY_REBUILT: hands off QUEUED item without mutating existing READY activity or user RPE', async () => {
    const richDraftPayload = buildCanonicalPayload({
      sourceUid: 'file:rich-phone-run',
      checksum: 'checksum-rich-phone',
      recordCount: 120,
      withHeartRate: true,
    });
    const weakExistingPayload = buildCanonicalPayload({
      sourceUid: 'apple_health:weak-run',
      checksum: 'checksum-weak-ah',
      recordCount: 0,
      withHeartRate: false,
    });
    const harness = createRealFenceHarness({
      payload: richDraftPayload,
      existingActivity: {
        id: 50,
        status: $Enums.ActivityStatus.FINISHED,
        processingStatus: $Enums.ActivityProcessingStatus.READY,
        sessionRpe: 8,
        startTime: new Date('2026-08-20T07:58:21.000Z'),
        elapsedTime: 1510,
        distance: 2607,
      },
      existingPrimarySource: {
        sourceKind: 'APPLE_HEALTH',
        provider: null,
        sourceUid: 'apple_health:weak-run',
        sourceChecksum: 'checksum-weak-ah',
        snapshotPayload: weakExistingPayload,
      },
    });

    const result = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 5,
      userId,
    });

    expect(result.activityId).toBe(50);
    expect(harness.stageParquetFilesByCanonicalPayload).not.toHaveBeenCalled();
    expect(harness.itemStatusHistory.get(result.importItemId)).toEqual([
      'MATERIALIZING',
      'QUEUED',
    ]);
    expect(harness.activities.get(50)).toMatchObject({
      status: $Enums.ActivityStatus.FINISHED,
      processingStatus: $Enums.ActivityProcessingStatus.READY,
      sessionRpe: 8,
    });
    expect(harness.eventsEmit).toHaveBeenCalledWith(IMPORT_ITEM_WAKE_EVENT, {
      batchJobId: result.batchId,
      itemJobId: result.importItemId,
      userId,
    });
  });

  it('ASSOCIATED_NO_REBUILD: skips Parquet build and worker wake, keeping existing FINISHED/READY activity untouched', async () => {
    const phoneDraftPayload = buildCanonicalPayload({
      sourceUid: 'file:phone-secondary-run',
      checksum: 'checksum-phone-no-hr',
      recordCount: 40,
      withHeartRate: false,
    });
    const richerWatchPayload = buildCanonicalPayload({
      sourceUid: 'garmin:watch-primary-run',
      checksum: 'checksum-watch-with-hr',
      recordCount: 120,
      withHeartRate: true,
    });
    const harness = createRealFenceHarness({
      payload: phoneDraftPayload,
      existingActivity: {
        id: 60,
        status: $Enums.ActivityStatus.FINISHED,
        processingStatus: $Enums.ActivityProcessingStatus.READY,
        sessionRpe: 7,
        startTime: new Date('2026-08-20T07:58:14.000Z'),
        elapsedTime: 1502,
        distance: 2485.1,
      },
      existingPrimarySource: {
        sourceKind: 'GARMIN',
        provider: 'garmin',
        sourceUid: 'garmin:watch-primary-run',
        sourceChecksum: 'checksum-watch-with-hr',
        snapshotPayload: richerWatchPayload,
      },
    });

    const result = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 4,
      userId,
    });

    expect(result.activityId).toBe(60);
    expect(harness.stageParquetFilesByCanonicalPayload).not.toHaveBeenCalled();
    expect(harness.committedStatusesObserved).toEqual([]);
    expect(harness.itemStatusHistory.get(result.importItemId)).toEqual([
      'MATERIALIZING',
      'DONE',
    ]);
    expect(harness.refreshBatchProgress).toHaveBeenCalledTimes(1);
    expect(harness.eventsEmit).not.toHaveBeenCalled();
    expect(harness.activities.get(60)).toMatchObject({
      status: $Enums.ActivityStatus.FINISHED,
      processingStatus: $Enums.ActivityProcessingStatus.READY,
      sessionRpe: 7,
    });
    expect(harness.getDraft().status).toBe('COMMITTED');
  });

  it('reclaims a stale COMMITTING draft after the 90-second lease window and rejects active leases within 90s', async () => {
    const activeHarness = createRealFenceHarness();
    activeHarness.mutateDraft({
      status: 'COMMITTING',
      updatedAt: new Date(Date.now() - (DRAFT_COMMITTING_LEASE_MS - 15_000)),
    });
    await expect(
      activeHarness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow();

    const staleHarness = createRealFenceHarness();
    staleHarness.mutateDraft({
      status: 'COMMITTING',
      updatedAt: new Date(Date.now() - (DRAFT_COMMITTING_LEASE_MS + 5_000)),
    });
    const recovered = await staleHarness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 6,
      userId,
    });
    expect(recovered.preview.status).toBe('COMMITTED');
    expect(staleHarness.getDraft().status).toBe('COMMITTED');
  });

  it('fails fast with ConflictException if item lease is lost before async handoff', async () => {
    const harness = createRealFenceHarness();
    const originalMaterialize = harness.materializer.materialize.bind(
      harness.materializer,
    );
    jest
      .spyOn(harness.materializer, 'materialize')
      .mockImplementationOnce(async (args) => {
        const res = await originalMaterialize(args);
        const leased = harness.items.get(args.itemJobId!);
        if (leased) leased.lockToken = 'stolen-by-another-worker';
        return res;
      });

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 5,
        userId,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(harness.getDraft().status).toBe('READY');
    expect(harness.items.get('item_1')?.status).toBe('MATERIALIZING');
  });

  it('cleans up an uncommitted PADDING orphan if commit transaction fails and retries cleanly', async () => {
    const harness = createRealFenceHarness();
    const originalTransaction = harness.prisma.$transaction;
    let failedOnce = false;
    harness.prisma.$transaction = jest.fn(
      async (callback: (tx: any) => Promise<unknown>) => {
        if (!failedOnce && harness.activities.size > 0) {
          failedOnce = true;
          throw new Error('transient commit transaction error');
        }
        return originalTransaction(callback);
      },
    );

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow('transient commit transaction error');

    expect(harness.itemStatusHistory.get('item_1')).toEqual([
      'MATERIALIZING',
      'DEAD',
    ]);
    expect(harness.getDraft().status).toBe('READY');
    expect(harness.activities.size).toBe(0);
    expect(harness.sources.size).toBe(0);

    const retryResult = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 6,
      userId,
    });

    expect(harness.activities.size).toBe(1);
    expect(harness.itemStatusHistory.get(retryResult.importItemId)).toEqual([
      'MATERIALIZING',
      'QUEUED',
    ]);
    expect(harness.getDraft().status).toBe('COMMITTED');
  });

  it('recovers a pre-existing PADDING/MATERIALIZED orphan via recoveryRequired without creating a duplicate activity', async () => {
    const payload = buildCanonicalPayload({
      sourceUid: 'file:existing-orphan-run',
      checksum: 'checksum-orphan-run',
    });
    const harness = createRealFenceHarness({
      payload,
      existingActivity: {
        id: 88,
        status: $Enums.ActivityStatus.PADDING,
        processingStatus: $Enums.ActivityProcessingStatus.MATERIALIZED,
        readyAt: null,
        sessionRpe: null,
      },
      existingPrimarySource: {
        sourceKind: 'FILE',
        provider: null,
        sourceUid: payload.source.sourceUid,
        sourceChecksum: payload.source.sourceChecksum,
        snapshotPayload: payload,
        ownerItemStatus: 'DEAD',
      },
    });

    const result = await harness.service.commitDraft({
      draftId: 'draft_real_1',
      sessionRpe: 7,
      userId,
    });

    expect(result.activityId).toBe(88);
    expect(harness.activities.size).toBe(1);
    expect(harness.itemStatusHistory.get(result.importItemId)).toEqual([
      'MATERIALIZING',
      'QUEUED',
    ]);
    expect(harness.getDraft().status).toBe('COMMITTED');
  });

  it('never deletes a newly created activity on failure if another provider source attached concurrently', async () => {
    const harness = createRealFenceHarness();
    const originalMaterialize = harness.materializer.materialize.bind(
      harness.materializer,
    );
    jest
      .spyOn(harness.materializer, 'materialize')
      .mockImplementationOnce(async (args) => {
        const res = await originalMaterialize(args);
        harness.sources.set('asrc_concurrent_garmin', {
          id: 'asrc_concurrent_garmin',
          activityId: res.activity.id,
          userId,
          batchJobId: 'batch_garmin_concurrent',
          sourceObjectId: 'src_garmin_concurrent',
          canonicalSnapshotId: null,
          sourceKind: 'GARMIN',
          provider: 'garmin',
          sourceUid: 'garmin:concurrent-1',
          externalId: 'garmin-123',
          dedupeKey: 'dedupe-garmin-1',
          sourceChecksum: 'checksum-garmin-1',
          metadata: {},
          isPrimary: false,
          isActive: true,
          createdAt: new Date(),
        });
        return res;
      });
    const originalTransaction = harness.prisma.$transaction;
    let threw = false;
    harness.prisma.$transaction = jest.fn(
      async (callback: (tx: any) => Promise<unknown>) => {
        if (!threw && harness.activities.size > 0) {
          threw = true;
          throw new Error('db error after concurrent source attached');
        }
        return originalTransaction(callback);
      },
    );

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow('db error after concurrent source attached');

    expect(harness.getDraft().status).toBe('READY');
    expect(harness.activities.size).toBe(1);
    expect(harness.sources.has('asrc_concurrent_garmin')).toBe(true);
  });

  it('never calls activity.deleteMany when another request took over the draft claim (claimedAt mismatch)', async () => {
    const harness = createRealFenceHarness();
    const takeoverAt = new Date('2026-08-20T08:40:00.000Z');
    const originalMaterialize = harness.materializer.materialize.bind(
      harness.materializer,
    );
    jest
      .spyOn(harness.materializer, 'materialize')
      .mockImplementationOnce(async (args) => {
        const res = await originalMaterialize(args);
        // Simulate another request reclaiming the draft after the stale lease window.
        harness.mutateDraft({ status: 'COMMITTING', updatedAt: takeoverAt });
        return res;
      });
    const originalTransaction = harness.prisma.$transaction;
    let threw = false;
    harness.prisma.$transaction = jest.fn(
      async (callback: (tx: any) => Promise<unknown>) => {
        if (!threw && harness.activities.size > 0) {
          threw = true;
          throw new Error('late failure after draft takeover');
        }
        return originalTransaction(callback);
      },
    );

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow('late failure after draft takeover');

    expect(harness.prisma.activity.deleteMany).not.toHaveBeenCalled();
    expect(harness.activities.size).toBe(1);
    expect(harness.getDraft().status).toBe('COMMITTING');
    expect(harness.getDraft().updatedAt).toEqual(takeoverAt);
    expect(harness.cleanupTimeline).toEqual([]);
  });

  it('runs orphan activity.deleteMany strictly before releasing the draft from COMMITTING to READY', async () => {
    const harness = createRealFenceHarness();
    const originalTransaction = harness.prisma.$transaction;
    let threw = false;
    harness.prisma.$transaction = jest.fn(
      async (callback: (tx: any) => Promise<unknown>) => {
        if (!threw && harness.activities.size > 0) {
          threw = true;
          throw new Error('commit transaction timeout');
        }
        return originalTransaction(callback);
      },
    );

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow('commit transaction timeout');

    expect(harness.cleanupTimeline).toEqual([
      'activity.deleteMany:COMMITTING',
      'draft.release:READY',
    ]);
    expect(harness.activities.size).toBe(0);
    expect(harness.getDraft().status).toBe('READY');
  });

  it('still releases the draft back to READY in finally even if activity.deleteMany throws', async () => {
    const harness = createRealFenceHarness();
    const originalTransaction = harness.prisma.$transaction;
    let threw = false;
    harness.prisma.$transaction = jest.fn(
      async (callback: (tx: any) => Promise<unknown>) => {
        if (!threw && harness.activities.size > 0) {
          threw = true;
          throw new Error('primary commit failure');
        }
        return originalTransaction(callback);
      },
    );
    harness.prisma.activity.deleteMany.mockImplementationOnce(async () => {
      harness.cleanupTimeline.push(
        `activity.deleteMany:${harness.getDraft().status}`,
      );
      throw new Error('transient cleanup db error');
    });

    await expect(
      harness.service.commitDraft({
        draftId: 'draft_real_1',
        sessionRpe: 6,
        userId,
      }),
    ).rejects.toThrow('primary commit failure');

    expect(harness.cleanupTimeline).toEqual([
      'activity.deleteMany:COMMITTING',
      'draft.release:READY',
    ]);
    expect(harness.getDraft().status).toBe('READY');
  });

  it.each([
    'ACTIVITY_DATASET_REPAIR_ITEM_FENCED',
    'IMPORT_ITEM_LEASE_LOST',
    'Canonical primary changed while staging activity 42',
  ])(
    'maps expected lease/fencing conflict error (%s) to ConflictException (HTTP 409) after cleanup',
    async (conflictMessage) => {
      const harness = createRealFenceHarness();
      const originalTransaction = harness.prisma.$transaction;
      let threw = false;
      harness.prisma.$transaction = jest.fn(
        async (callback: (tx: any) => Promise<unknown>) => {
          if (!threw && harness.activities.size > 0) {
            threw = true;
            throw new Error(conflictMessage);
          }
          return originalTransaction(callback);
        },
      );

      let thrown: unknown;
      try {
        await harness.service.commitDraft({
          draftId: 'draft_real_1',
          sessionRpe: 6,
          userId,
        });
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ConflictException);
      expect((thrown as ConflictException).getStatus()).toBe(409);
      expect((thrown as ConflictException).message).toBe(conflictMessage);
      expect(harness.itemStatusHistory.get('item_1')).toEqual([
        'MATERIALIZING',
        'DEAD',
      ]);
      expect(harness.cleanupTimeline).toEqual([
        'activity.deleteMany:COMMITTING',
        'draft.release:READY',
      ]);
      expect(harness.activities.size).toBe(0);
      expect(harness.getDraft().status).toBe('READY');
    },
  );
});
