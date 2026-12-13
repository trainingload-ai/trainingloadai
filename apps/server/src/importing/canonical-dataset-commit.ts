import type { Activity, Prisma } from '@prisma/client';
import type { StagedActivityParquetFile } from '@/sensor/sensor-data.service';
import type { CanonicalActivityPayload } from './canonical-activity.types';
import type { CanonicalActivityMaterializer } from './canonical-activity.materializer';

export type MaterializeActivityResult = Awaited<
  ReturnType<CanonicalActivityMaterializer['materialize']>
>;

export interface CanonicalDatasetCommitDeps {
  materializer: Pick<CanonicalActivityMaterializer, 'commitStagedDataset'>;
  activityService: {
    stageParquetFilesByCanonicalPayload: (
      activity: Activity,
      payload: CanonicalActivityPayload,
    ) => Promise<StagedActivityParquetFile[]>;
    retireStagedParquetFiles: (
      files: StagedActivityParquetFile[],
      reason: string,
    ) => Promise<unknown>;
    runLightMetricsPipeline: (
      activityId: number,
      userId: string,
      options?: {
        publish: (
          work: (tx: Prisma.TransactionClient) => Promise<void>,
        ) => Promise<void>;
      },
    ) => Promise<unknown>;
    generateParquetFileByCanonicalPayload: (
      activity: Activity,
      payload: CanonicalActivityPayload,
      userId: string,
      options?: { analysisMode?: unknown },
    ) => Promise<unknown>;
  };
  activityMapDerivation?: {
    scheduleAfterCanonicalCommit: (
      activityId: number,
      userId: string,
    ) => Promise<unknown>;
  };
}

export interface ExecuteCanonicalDatasetCommitArgs {
  materialized: MaterializeActivityResult;
  payload: CanonicalActivityPayload;
  userId: string;
  batchJobId: string;
  sourceObjectId?: string | null;
  itemJobId: string;
  itemLockToken?: string;
  analysisMode?: unknown;
  publishStagedLightMetrics?: (
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ) => Promise<void>;
}

export type CanonicalDatasetCommitOutcome = {
  rebuilt: boolean;
  stagedCommit: boolean;
  activity: Activity;
};

/**
 * Unified primary dataset publication protocol shared between import-item.worker
 * and activity-import-draft.service (IMP01).
 *
 * - ASSOCIATED_NO_REBUILD (shouldRebuild === false): never writes Parquet files
 *   or resets activity analysis state.
 * - Existing primary replacement (pendingCommit present): two-phase commit via
 *   stageParquetFiles -> commitStagedDataset -> runLightMetricsPipeline.
 * - Brand new activity (no pendingCommit): full generateParquetFile pipeline.
 */
export async function executeCanonicalDatasetCommit(
  deps: CanonicalDatasetCommitDeps,
  args: ExecuteCanonicalDatasetCommitArgs,
): Promise<CanonicalDatasetCommitOutcome> {
  const { materialized, payload, userId, batchJobId, sourceObjectId } = args;

  if (!materialized.shouldRebuild) {
    return {
      rebuilt: false,
      stagedCommit: false,
      activity: materialized.activity,
    };
  }

  if (materialized.pendingCommit) {
    const stagedParquetFiles =
      await deps.activityService.stageParquetFilesByCanonicalPayload(
        materialized.activity,
        payload,
      );
    let committedActivity = materialized.activity;
    try {
      const committed = await deps.materializer.commitStagedDataset({
        token: materialized.pendingCommit,
        userId,
        batchJobId,
        sourceObjectId,
        payload,
        stagedParquetFiles,
        itemJobId: args.itemJobId,
        itemLockToken: args.itemLockToken,
      });
      if (committed && typeof committed === 'object' && 'id' in committed) {
        committedActivity = committed as Activity;
      }
    } catch (error) {
      await deps.activityService
        .retireStagedParquetFiles(stagedParquetFiles, 'canonical_commit_failed')
        .catch(() => undefined);
      throw error;
    }

    await deps.activityService.runLightMetricsPipeline(
      committedActivity.id,
      userId,
      args.publishStagedLightMetrics
        ? { publish: args.publishStagedLightMetrics }
        : undefined,
    );
    await deps.activityMapDerivation?.scheduleAfterCanonicalCommit(
      committedActivity.id,
      userId,
    );
    return {
      rebuilt: true,
      stagedCommit: true,
      activity: committedActivity,
    };
  }

  await deps.activityService.generateParquetFileByCanonicalPayload(
    materialized.activity,
    payload,
    userId,
    args.analysisMode !== undefined
      ? { analysisMode: args.analysisMode }
      : undefined,
  );
  return {
    rebuilt: true,
    stagedCommit: false,
    activity: materialized.activity,
  };
}
