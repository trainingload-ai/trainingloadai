import { describe, expect, it, jest } from '@jest/globals';
import { ActivityImportDraftService } from '@/api/activity/activity-import-draft.service';
import { ActivityService } from '@/api/activity/activity.service';
import { ImportBatchService } from '@/importing/import-batch.service';
import { executeCanonicalDatasetCommit } from '@/importing/canonical-dataset-commit';
import { IMPORT_ITEM_WAKE_EVENT } from '@/importing/importing.events';
import { selectFallbackActivitySource } from '@/sync/activity-source-lifecycle.service';
import { ActivityRecomputeWorkerService } from '@/workers/workers/activity-recompute.worker';

describe('Import pipeline & recovery fixes (IMP01, IMP03, IMP05, IMP06, IMP07, IMP09)', () => {
  describe('IMP01: ActivityImportDraftService obeys primary dataset commit protocol', () => {
    function buildDraftService(materialized: Record<string, unknown>) {
      const activityUpdate = jest.fn(async (args: { data: Record<string, unknown> }) => ({
        ...(materialized.activity as Record<string, unknown>),
        ...args.data,
      }));
      const stageParquetFilesByCanonicalPayload = jest.fn(async () => [
        { dataType: 'record' as const, parquetPath: 'staged/record.parquet' },
      ]);
      const retireStagedParquetFiles = jest.fn(async () => undefined);
      const runLightMetricsPipeline = jest.fn(async () => undefined);
      const generateParquetFileByCanonicalPayload = jest.fn(async () => undefined);
      const commitStagedDataset = jest.fn(async () => ({
        ...(materialized.activity as Record<string, unknown>),
        distance: 3500,
      }));
      const scheduleAfterCanonicalCommit = jest.fn(async () => undefined);

      const claimedAt = new Date('2026-12-13T01:00:00.000Z');
      const draftRow = {
        id: 'draft-1',
        userId: 'user-1',
        sourceObjectId: 'src-watch',
        sourceKind: 'FILE',
        sourceUid: 'watch:1',
        fileName: 'watch.fit',
        fileKey: 'watch.fit',
        rawStorageKey: 'watch.fit',
        status: 'READY',
        payload: {
          source: { kind: 'FILE', sourceUid: 'watch:1', externalId: 'hk:uuid-1' },
          identity: { sourceUid: 'watch:1', dedupeKey: 'dk-1', datasetChecksum: 'cs-1' },
          summary: { sportType: 'RUN', distance: 3500 },
          laps: [],
          records: [],
          lengths: [],
        },
        summary: { sportType: 'RUN', distance: 3500 },
        sessionRpe: 5,
        committedActivityId: null,
        committedAt: null,
        createdAt: claimedAt,
        updatedAt: claimedAt,
      };

      const tx = {
        $queryRaw: jest.fn(async () => [{ ...draftRow, status: 'COMMITTED' }]),
        $executeRaw: jest.fn(async () => 1),
      };
      const prisma = {
        $queryRaw: jest
          .fn<() => Promise<(typeof draftRow)[]>>()
          .mockResolvedValueOnce([draftRow])
          .mockResolvedValueOnce([{ ...draftRow, status: 'COMMITTING' }]),
        $executeRaw: jest.fn(async () => 1),
        $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
        activity: { update: activityUpdate },
      };
      const itemUpdateMany = jest.fn(async () => ({ count: 1 }));
      const importJobs = {
        batchJobs: jest.fn(() => ({
          create: jest.fn(async () => ({ id: 'batch-1' })),
          update: jest.fn(async () => undefined),
        })),
        itemJobs: jest.fn(() => ({
          create: jest.fn(async () => ({ id: 'item-1' })),
          updateMany: itemUpdateMany,
        })),
      };
      const eventsEmit = jest.fn();
      const service = new ActivityImportDraftService(
        prisma as never,
        {} as never,
        {} as never,
        {
          materialize: jest.fn(async () => materialized),
          commitStagedDataset,
        } as never,
        {
          stageParquetFilesByCanonicalPayload,
          retireStagedParquetFiles,
          runLightMetricsPipeline,
          generateParquetFileByCanonicalPayload,
        } as never,
        {} as never,
        { refreshBatchProgress: jest.fn(async () => undefined) } as never,
        { t: jest.fn((k: string) => k) } as never,
        importJobs as never,
        { scheduleAfterCanonicalCommit } as never,
        { emit: eventsEmit } as never,
      );
      return {
        service,
        activityUpdate,
        itemUpdateMany,
        eventsEmit,
        stageParquetFilesByCanonicalPayload,
        retireStagedParquetFiles,
        runLightMetricsPipeline,
        generateParquetFileByCanonicalPayload,
        commitStagedDataset,
        scheduleAfterCanonicalCommit,
      };
    }

    it('skips sensor writes, RPE overwrite, and ANALYZING reset when selector returns ASSOCIATED_NO_REBUILD', async () => {
      const harness = buildDraftService({
        activity: {
          id: 50,
          hashId: 'act-50',
          distance: 3100,
          sessionRpe: 8,
          processingStatus: 'READY',
          readyAt: new Date('2026-12-13T00:30:00.000Z'),
        },
        created: false,
        shouldRebuild: false,
        primaryChanged: false,
        primaryDatasetChanged: false,
        outcome: 'ASSOCIATED_NO_REBUILD',
      });

      const result = await harness.service.commitDraft({
        draftId: 'draft-1',
        userId: 'user-1',
        sessionRpe: 5,
      });

      expect(result.activityId).toBe(50);
      expect(harness.generateParquetFileByCanonicalPayload).not.toHaveBeenCalled();
      expect(harness.stageParquetFilesByCanonicalPayload).not.toHaveBeenCalled();
      expect(harness.commitStagedDataset).not.toHaveBeenCalled();
      expect(harness.activityUpdate).not.toHaveBeenCalled();
    });

    it('queues async worker rebuild when pendingCommit is present, preserves existing user RPE, and uses two-phase staged commit in executeCanonicalDatasetCommit', async () => {
      const pendingCommit = { token: 'pc-1', activityId: 50 };
      const materialized = {
        activity: {
          id: 50,
          hashId: 'act-50',
          distance: 3100,
          sessionRpe: 8,
          processingStatus: 'READY',
          readyAt: new Date('2026-12-13T00:30:00.000Z'),
        },
        created: false,
        shouldRebuild: true,
        primaryChanged: true,
        primaryDatasetChanged: true,
        outcome: 'PRIMARY_REBUILT',
        pendingCommit,
      };
      const harness = buildDraftService(materialized);

      await harness.service.commitDraft({
        draftId: 'draft-1',
        userId: 'user-1',
        sessionRpe: 5,
      });

      // HTTP commit returns immediately after handing off canonical_payload to ImportItemWorkerService.
      expect(harness.generateParquetFileByCanonicalPayload).not.toHaveBeenCalled();
      expect(harness.stageParquetFilesByCanonicalPayload).not.toHaveBeenCalled();
      expect(harness.itemUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'QUEUED',
            sourceRef: expect.objectContaining({
              kind: 'canonical_payload',
              compactOnCompletion: true,
            }),
          }),
        }),
      );
      expect(harness.eventsEmit).toHaveBeenCalledWith(
        IMPORT_ITEM_WAKE_EVENT,
        expect.objectContaining({
          itemJobId: 'item-1',
          batchJobId: 'batch-1',
          userId: 'user-1',
        }),
      );
      // Existing user RPE (8) must not be overwritten with Watch's original RPE (5).
      expect(harness.activityUpdate).not.toHaveBeenCalled();

      // When ImportItemWorkerService consumes the queued item, executeCanonicalDatasetCommit
      // performs the two-phase staged commit.
      await executeCanonicalDatasetCommit(
        {
          materializer: { commitStagedDataset: harness.commitStagedDataset as never },
          activityService: {
            stageParquetFilesByCanonicalPayload:
              harness.stageParquetFilesByCanonicalPayload as never,
            retireStagedParquetFiles: harness.retireStagedParquetFiles as never,
            runLightMetricsPipeline: harness.runLightMetricsPipeline as never,
            generateParquetFileByCanonicalPayload:
              harness.generateParquetFileByCanonicalPayload as never,
          },
          activityMapDerivation: {
            scheduleAfterCanonicalCommit:
              harness.scheduleAfterCanonicalCommit as never,
          },
        },
        {
          materialized: materialized as never,
          payload: { summary: { sportType: 'RUN', distance: 3500 } } as never,
          userId: 'user-1',
          batchJobId: 'batch-1',
          sourceObjectId: 'src-watch',
          itemJobId: 'item-1',
        },
      );

      expect(harness.generateParquetFileByCanonicalPayload).not.toHaveBeenCalled();
      expect(harness.stageParquetFilesByCanonicalPayload).toHaveBeenCalledTimes(1);
      expect(harness.commitStagedDataset).toHaveBeenCalledWith(
        expect.objectContaining({ token: pendingCommit }),
      );
      expect(harness.runLightMetricsPipeline).toHaveBeenCalledWith(
        50,
        'user-1',
        undefined,
      );
      expect(harness.scheduleAfterCanonicalCommit).toHaveBeenCalledWith(
        50,
        'user-1',
      );
    });
  });

  describe('IMP03: selectFallbackActivitySource honors canonical source priority', () => {
    it('selects hardware GARMIN (score 40) over APPLE_HEALTH (score 75) when STRAVA is withdrawn', () => {
      const garmin = {
        id: 'src-garmin',
        sourceKind: 'GARMIN',
        provider: 'garmin',
        sourceUid: 'garmin:1',
        externalId: 'g-1',
        sourceObjectId: 'obj-g',
        isPrimary: false,
        createdAt: new Date('2026-12-13T02:00:00.000Z'),
        canonicalSnapshot: {
          quality: { score: 40 },
          payload: { summary: { distance: 5000 } },
        },
      };
      const appleHealth = {
        id: 'src-ah',
        sourceKind: 'APPLE_HEALTH',
        provider: 'apple_health',
        sourceUid: 'apple_health:1',
        externalId: 'hk:1',
        sourceObjectId: 'obj-ah',
        isPrimary: false,
        createdAt: new Date('2026-12-13T01:00:00.000Z'),
        canonicalSnapshot: {
          quality: { score: 75 },
          payload: { summary: { distance: 5000 } },
        },
      };

      const selected = selectFallbackActivitySource([appleHealth, garmin] as never);
      expect(selected?.id).toBe('src-garmin');
    });
  });

  describe('IMP05: activity deletion extends PMC upper bound by +24h for UTC+8 early morning', () => {
    it('passes forcePmcRecomputeTo (+24h) alongside forcePmcRecomputeFrom (-24h) on activity_deleted', async () => {
      const executeMetricChangeRecompute = jest.fn(async () => ({
        completed: true,
        processedActivities: 0,
      }));
      const worker = new ActivityRecomputeWorkerService(
        {
          activityRecomputeJob: {
            updateMany: jest.fn(async () => ({ count: 1 })),
          },
          $transaction: jest.fn(),
        } as never,
        { get: jest.fn(() => 3) } as never,
        { executeMetricChangeRecompute } as never,
      );

      // Shanghai 2026-12-13 05:00 start (UTC Dec 12 21:00), deleted at 06:00 (UTC Dec 12 22:00).
      const recomputeFrom = new Date('2026-12-12T21:00:00.000Z');
      const recomputeTo = new Date('2026-12-12T22:00:00.000Z');

      await (
        worker as unknown as {
          processJob: (job: Record<string, unknown>) => Promise<void>;
        }
      ).processJob({
        id: 'job-del',
        userId: 'user-shanghai',
        metricType: 'ACTIVITY_INPUT',
        sportType: null,
        recomputeFrom,
        recomputeTo,
        lookbackDays: 0,
        priority: 200,
        includeActivityIds: [],
        lockToken: 'lock-1',
        replayCheckpoint: null,
        triggerSource: 'activity_deleted',
      });

      expect(executeMetricChangeRecompute).toHaveBeenCalledWith(
        expect.objectContaining({
          effectiveFrom: recomputeFrom,
          effectiveTo: recomputeTo,
          forcePmcRecomputeFrom: new Date('2026-12-11T21:00:00.000Z'),
          forcePmcRecomputeTo: new Date('2026-12-13T22:00:00.000Z'),
        }),
      );
    });
  });

  describe('IMP06 & IMP07: ImportBatchService mutually exclusive item counts and post-process retry state', () => {
    function buildBatchService(
      batchRow: Record<string, unknown>,
      items: Array<Record<string, unknown>>,
    ) {
      const importJobs = {
        batchJobs: jest.fn(() => ({
          findFirst: jest.fn(async () => batchRow),
          findUnique: jest.fn(async () => batchRow),
        })),
        itemJobs: jest.fn(() => ({
          findMany: jest.fn(async () => items),
        })),
      };
      const prisma = {
        activity: {
          findFirst: jest.fn(async () => null),
        },
      };
      return new ImportBatchService(
        prisma as never,
        {} as never,
        { t: jest.fn((k: string) => k) } as never,
        importJobs as never,
        {} as never,
        {} as never,
      );
    }

    it('counts ASSOCIATED_NO_REBUILD as ready, avoids double-counting DEAD failures, and ignores later RPE edits on readyAt activities (IMP06)', async () => {
      const baseBatch = {
        id: 'b-1',
        userId: 'u-1',
        sourceKind: 'FILE',
        status: 'COMPLETED',
        totalCount: 3,
        successCount: 2,
        failedCount: 1,
        skippedCount: 0,
        requestContext: null,
        summary: null,
        startedAt: new Date(),
        completedAt: new Date(),
        notificationSentAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        postProcessJobs: [
          {
            id: 'pp-1',
            status: 'FAILED',
            attempts: 1,
            availableAt: new Date('2026-12-13T10:05:00.000Z'),
            recomputeFrom: null,
            recomputeTo: null,
            startedAt: new Date(),
            completedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        _count: { items: 3, createdActivities: 1, eventLogs: 0 },
      };

      const service = buildBatchService(baseBatch, [
        // Case 1: ASSOCIATED_NO_REBUILD (no newly created activity)
        { status: 'DONE', outcome: 'ASSOCIATED_NO_REBUILD', activity: null },
        // Case 2: DEAD item with FAILED activity (must not increment analysisFailedActivities)
        {
          status: 'DEAD',
          outcome: null,
          activity: { processingStatus: 'FAILED', readyAt: null },
        },
        // Case 3: Historical batch activity later edited for RPE (readyAt non-null, ANALYZING)
        {
          status: 'DONE',
          outcome: 'CREATED',
          activity: {
            processingStatus: 'ANALYZING',
            readyAt: new Date('2026-12-13T09:00:00.000Z'),
          },
        },
      ]);

      const summary = await service.getBatchSummary('b-1', 'u-1');
      expect(summary.counts.readyActivities).toBe(2);
      expect(summary.counts.processingActivities).toBe(0);
      expect(summary.counts.analysisFailedActivities).toBe(0);
      expect(summary.postProcessJob).toMatchObject({
        status: 'FAILED',
        isTerminal: false,
        retrying: true,
        attempts: 1,
      });
      expect(summary.postProcessJob?.nextAttemptAt).toEqual(
        new Date('2026-12-13T10:05:00.000Z'),
      );
    });
  });

  describe('IMP09: ActivityService records deletion tombstones inside delete transaction', () => {
    it('writes userDeletedAt tombstones for APPLE_HEALTH and Watch hk:* FILE sources', async () => {
      const upserts: Array<Record<string, unknown>> = [];
      const tx = {
        activitySource: {
          findMany: jest.fn(async () => [
            {
              sourceKind: 'FILE',
              provider: null,
              sourceUid: 'watch:fit-1',
              externalId: 'hk:11111111-2222-3333-4444-555555555555',
              sourceObjectId: 'src-1',
            },
          ]),
        },
        importSourceObject: {
          findUnique: jest.fn(async () => null),
          upsert: jest.fn(async (args: Record<string, unknown>) => {
            upserts.push(args);
            return { id: 'tomb' };
          }),
        },
      };

      const service = Object.assign(Object.create(ActivityService.prototype), {
        importJobs: {
          sourceObjects: (client?: typeof tx) =>
            client?.importSourceObject ?? tx.importSourceObject,
        },
      }) as unknown as {
        recordActivityDeletionTombstones: (
          client: typeof tx,
          userId: string,
          activityId: number,
        ) => Promise<void>;
      };

      await service.recordActivityDeletionTombstones(tx, 'user-1', 52);

      expect(upserts).toHaveLength(1);
      expect(upserts[0]).toMatchObject({
        where: {
          import_source_object_identity_unique: {
            userId: 'user-1',
            sourceKind: 'FILE',
            sourceUid: 'watch:fit-1',
          },
        },
        create: expect.objectContaining({
          externalId: 'hk:11111111-2222-3333-4444-555555555555',
          metadata: expect.objectContaining({
            userDeletedActivityId: 52,
          }),
        }),
      });
      expect(
        (upserts[0]?.create as { metadata: { userDeletedAt?: string } }).metadata
          .userDeletedAt,
      ).toBeTruthy();
    });
  });
});
