import { Injectable, Optional } from '@nestjs/common';
import { ImportBatchJobStatus, ImportSourceKind } from '@prisma/client';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import {
  FROZEN_LOAD_SELECT,
  LoadReadoutService,
  resolveActivityLoads,
} from '@/api/activity/load-readout.service';
import { ImportingJobService } from '@/importing/importing-job.service';
import { ExternalProviderStatusQueryService } from '@/integrations/external-provider/external-provider-status-query.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  classifyActivityEnvironmentFromRow,
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
} from '@/timezone/activity-temporal.util';
import { resolveEffectiveAiSportType } from './ai-activity-sport.util';

const ACTIVE_IMPORT_BATCH_STATUSES: ImportBatchJobStatus[] = [
  ImportBatchJobStatus.QUEUED,
  ImportBatchJobStatus.RUNNING,
  ImportBatchJobStatus.POST_PROCESSING,
];

export type TrainingDataCoverageSnapshot = {
  kind: 'training_data_coverage';
  asOf: string;
  window: { days: number; since: string };
  availableActivityImportMethods: {
    fileUpload: {
      enabled: true;
      formats: ['FIT', 'TCX', 'GPX'];
    };
    providers: Array<{
      provider: string;
      enabled: boolean;
      connected: boolean;
      connectionState: string;
      activityImportState: string;
    }>;
  };
  activities: Awaited<ReturnType<ActivityReadService['dataCoverageSince']>>;
  imports: {
    activeBatchCount: number;
    recentBatches: Array<{
      id: string;
      sourceKind: ImportSourceKind;
      status: ImportBatchJobStatus;
      totalCount: number;
      successCount: number;
      failedCount: number;
      skippedCount: number;
      createdAt: string;
      completedAt: string | null;
    }>;
  };
  integrations: Awaited<
    ReturnType<ExternalProviderStatusQueryService['listForUser']>
  >;
  signals: {
    hasConnectedActivityImport: boolean;
    hasAutomaticActivityImport: boolean;
    hasRecentFileImport: boolean;
    syncInProgress: boolean;
    syncError: boolean;
    activityProcessingPending: boolean;
  };
};

export type ActivityEvidenceSnapshot = {
  kind: 'activity_evidence';
  asOf: string;
  window: { days: number; since: string };
  activities: Awaited<ReturnType<ActivityReadService['dataCoverageSince']>>;
};

/**
 * Keep the Agent-facing result focused on evidence used to diagnose missing
 * training data. Product capability matrices and provider settings belong to
 * integration.status and must not inflate every coverage result.
 */
export function toAgentTrainingDataCoverageSnapshot(
  snapshot: TrainingDataCoverageSnapshot,
) {
  return {
    kind: snapshot.kind,
    asOf: snapshot.asOf,
    window: snapshot.window,
    availableActivityImportMethods: snapshot.availableActivityImportMethods,
    activities: snapshot.activities,
    imports: {
      activeBatchCount: snapshot.imports.activeBatchCount,
      recentBatches: snapshot.imports.recentBatches.map((batch) => ({
        sourceKind: batch.sourceKind,
        status: batch.status,
        totalCount: batch.totalCount,
        successCount: batch.successCount,
        failedCount: batch.failedCount,
        skippedCount: batch.skippedCount,
        createdAt: batch.createdAt,
        completedAt: batch.completedAt,
      })),
    },
    integrations: snapshot.integrations.map((integration) => ({
      provider: integration.provider,
      enabled: integration.enabled,
      connected: integration.connected,
      connectionState: integration.connectionState,
      activityImportState:
        integration.operations.completedActivities.import.state,
    })),
    signals: snapshot.signals,
  };
}

function toDate(value: string | Date | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

@Injectable()
export class TrainingDataCoverageQueryService {
  constructor(
    private readonly activities: ActivityReadService,
    private readonly importJobs: ImportingJobService,
    private readonly integrations: ExternalProviderStatusQueryService,
    @Optional() private readonly loadReadout?: LoadReadoutService,
  ) {}

  /** Bounded training facts, independent of plans or wearable recovery data. */
  async recentActivityFacts(
    userId: string,
    since: Date,
    limit = 12,
    athleteTimezone?: string | null,
  ) {
    const rows = await this.activities.findMany({
      where: readyActivityWhere({
        userId,
        startTime: { gte: since, lte: new Date() },
      }),
      orderBy: [{ startTime: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(1_001, Math.trunc(limit))),
      select: {
        ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
        id: true,
        hashId: true,
        timerTime: true,
        elapsedTime: true,
        calories: true,
        distance: true,
        avgHeartRate: true,
        avgPower: true,
        sessionRpe: true,
        updatedAt: true,
        readyAt: true,
        fitnessMetricsSnapshot: {
          select: FROZEN_LOAD_SELECT,
        },
      },
    });
    const rowsWithId = rows.filter(
      (row): row is typeof row & { id: number } => typeof row.id === 'number',
    );
    const resolvedLoads =
      this.loadReadout && rowsWithId.length > 0
        ? await resolveActivityLoads(rowsWithId, this.loadReadout)
        : null;
    return rows.map((row) => {
      const metadata = row.activitySources?.[0]?.metadata as
        | {
            dataAvailability?: { kind?: string };
          }
        | null
        | undefined;
      const summaryOnly = metadata?.dataAvailability?.kind === 'SUMMARY_ONLY';
      const env = classifyActivityEnvironmentFromRow(row);
      const effectiveTimezone = athleteTimezone
        ? resolveActivityEffectiveTimezoneFromRow(row, athleteTimezone)
        : env.isIndoorOrVirtual
          ? null
          : (row.timezone ?? null);
      const temporal = row.startTime
        ? formatActivityTemporalFactsFromRow(row, {
            athleteTimezone: athleteTimezone ?? undefined,
          })
        : null;
      const readout =
        typeof row.id === 'number' && resolvedLoads?.has(row.id)
          ? resolvedLoads.get(row.id)!
          : null;
      const rawActualLoad =
        readout != null
          ? readout.actualLoad
          : row.fitnessMetricsSnapshot?.actualLoad != null
            ? Number(row.fitnessMetricsSnapshot.actualLoad)
            : null;
      const actualLoad =
        typeof rawActualLoad === 'number' && Number.isFinite(rawActualLoad)
          ? Math.round(rawActualLoad * 10) / 10
          : null;
      const rawLoadSource =
        readout != null
          ? readout.actualLoadSource
          : (row.fitnessMetricsSnapshot?.actualLoadSource ?? null);
      const actualLoadSource =
        rawLoadSource === 'SESSION_RPE' ? 'SESSIONRPE' : rawLoadSource;
      return {
        hashId: row.hashId,
        title: row.activityName,
        sportType: resolveEffectiveAiSportType(
          row.sportType,
          row.sportDefinitionCode,
        ),
        sportDefinitionCode: row.sportDefinitionCode,
        environment: env.environment,
        durationMinutes:
          row.timerTime == null && row.elapsedTime == null
            ? null
            : (row.timerTime ?? row.elapsedTime) / 60,
        elapsedMinutes: row.elapsedTime == null ? null : row.elapsedTime / 60,
        calories: row.calories,
        distanceKm: row.distance == null ? null : row.distance / 1_000,
        avgHeartRate: row.avgHeartRate,
        avgPower: row.avgPower,
        sessionRpe: row.sessionRpe,
        actualLoad,
        actualLoadSource,
        startTime: row.startTime?.toISOString() ?? null,
        timezone: effectiveTimezone,
        ...(temporal?.localDate ? { localDate: temporal.localDate } : {}),
        ...(temporal?.dayOfWeek ? { dayOfWeek: temporal.dayOfWeek } : {}),
        updatedAt: row.updatedAt.toISOString(),
        readyAt: row.readyAt?.toISOString() ?? null,
        ...(summaryOnly
          ? {
              dataAvailability: 'SUMMARY_ONLY',
              strengthSetCount: null,
            }
          : {}),
      };
    });
  }

  /**
   * Lightweight evidence for the always-present coaching context. This query
   * deliberately does not inspect provider connections or import jobs.
   */
  async activityEvidence(input: {
    userId: string;
    windowDays?: number;
    now?: Date;
  }): Promise<ActivityEvidenceSnapshot> {
    const now = input.now ?? new Date();
    const windowDays = Math.min(
      90,
      Math.max(7, Math.trunc(input.windowDays ?? 30)),
    );
    const since = new Date(now.getTime() - windowDays * 86_400_000);
    const activities = await this.activities.dataCoverageSince(
      input.userId,
      since,
    );
    return {
      kind: 'activity_evidence',
      asOf: now.toISOString(),
      window: { days: windowDays, since: since.toISOString() },
      activities,
    };
  }

  async snapshot(input: {
    userId: string;
    windowDays?: number;
    now?: Date;
  }): Promise<TrainingDataCoverageSnapshot> {
    const now = input.now ?? new Date();
    const windowDays = Math.min(
      90,
      Math.max(7, Math.trunc(input.windowDays ?? 35)),
    );
    const since = new Date(now.getTime() - windowDays * 86_400_000);
    const [activities, recentBatches, integrations] = await Promise.all([
      this.activities.dataCoverageSince(input.userId, since),
      this.importJobs.batchJobs().findMany({
        where: { userId: input.userId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          sourceKind: true,
          status: true,
          totalCount: true,
          successCount: true,
          failedCount: true,
          skippedCount: true,
          createdAt: true,
          completedAt: true,
        },
      }),
      this.integrations.listForUser(input.userId),
    ]);

    const activityImports = integrations.filter(
      (status) =>
        status.operations.completedActivities.import.state !== 'UNSUPPORTED' &&
        status.operations.completedActivities.import.state !==
          'INTEGRATION_DISABLED',
    );
    const SYNC_IN_PROGRESS_TIMEOUT_MS = 15 * 60_000;
    const syncInProgress = activityImports.some((status) => {
      const startedAt = toDate(status.sync.startedAt);
      const completedAt = toDate(status.sync.completedAt);
      if (!startedAt) return false;
      const unfinished =
        !completedAt || startedAt.getTime() > completedAt.getTime();
      if (!unfinished) return false;
      return now.getTime() - startedAt.getTime() <= SYNC_IN_PROGRESS_TIMEOUT_MS;
    });

    return {
      kind: 'training_data_coverage',
      asOf: now.toISOString(),
      window: { days: windowDays, since: since.toISOString() },
      availableActivityImportMethods: {
        fileUpload: {
          enabled: true,
          formats: ['FIT', 'TCX', 'GPX'],
        },
        providers: activityImports.map((status) => ({
          provider: status.provider,
          enabled: status.enabled,
          connected: status.connected,
          connectionState: status.connectionState,
          activityImportState:
            status.operations.completedActivities.import.state,
        })),
      },
      activities,
      imports: {
        activeBatchCount: recentBatches.filter((batch) =>
          ACTIVE_IMPORT_BATCH_STATUSES.includes(batch.status),
        ).length,
        recentBatches: recentBatches.map((batch) => ({
          ...batch,
          sourceKind: batch.sourceKind,
          createdAt: batch.createdAt.toISOString(),
          completedAt: batch.completedAt?.toISOString() ?? null,
        })),
      },
      integrations,
      signals: {
        hasConnectedActivityImport: activityImports.some(
          (status) => status.connected,
        ),
        hasAutomaticActivityImport: activityImports.some(
          (status) =>
            status.operations.completedActivities.import.state ===
            'AUTOMATIC_ENABLED',
        ),
        hasRecentFileImport: recentBatches.some(
          (batch) =>
            batch.sourceKind === ImportSourceKind.FILE &&
            batch.createdAt.getTime() >= since.getTime(),
        ),
        syncInProgress,
        syncError: activityImports.some((status) =>
          Boolean(status.sync.lastError),
        ),
        activityProcessingPending: activities.processing.some(
          (row) => row.count > 0,
        ),
      },
    };
  }
}
