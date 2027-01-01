import { withAutomaticStateUpdatesSuppressed } from '@/athlete-state/updates/athlete-state-update-scope';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  MetricSource,
  Prisma,
  SportType,
  UserFitnessMetricType,
  type Activity,
  type UserFitnessMetric,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import {
  readyActivityWhere,
  readyOrScopedActivityWhere,
} from '@/utils/activity-ready-where';
import {
  FitnessTimelineProjector,
  fitnessTimelineFingerprint,
  FITNESS_TIMELINE_PROJECTION_VERSION,
  type FitnessTimelineMetric,
  type FitnessTimelineSport,
  type FitnessTimelineValue,
} from '@/algorithm/fitness-timeline';
import { isCausalTimelineFitnessMetric } from '@/algorithm/causal-fitness-metric';
import {
  UserService,
  type TimelineFitnessMetricRow,
  type TimelineFitnessProjection,
} from '@/api/user/user.service';
import {
  isSystemCalculatedManualMirror,
  withoutSystemCalculatedManualMirrors,
} from '@/api/user/fitness-metric-adoption';
import { ActivityMetricsPipelineService } from '@/api/activity/metrics/activity-metrics-pipeline.service';
import {
  ACTIVITY_METRICS_SELECT,
  type MetricsActivityInput,
} from '@/api/activity/metrics/context';
import { FitnessTimelineObservationService } from './fitness-timeline-observation.service';
import {
  ActivityFitnessContextResolverService,
  loadReplayZoneSettingVersions,
  type ActivityFitnessContextPreload,
  type PreloadedBodyMetricRow,
  type PreloadedZoneSettingVersionRow,
} from './activity-fitness-context-resolver.service';
import {
  ACTIVITY_INPUT_LAP_SELECT,
  ACTIVITY_INPUT_PARQUET_SELECT,
  ACTIVITY_INPUT_SOURCE_SELECT,
  type ActivityInputLapRow,
  type ActivityInputParquetRow,
  type ActivityInputSourceRow,
} from './activity-input-fingerprint.service';
import {
  composeUserProfile,
  type ComposedProfileBase,
} from '@/api/user/composed-user-profile';
import {
  ActivityAnalysisLeaseService,
  type ActivityAnalysisLeaseHandle,
} from './activity-analysis-lease.service';
import { ActivityImpactResolver } from './activity-impact-resolver';
import { LoadReadoutService } from '@/api/activity/load-readout.service';
import type { LoadSourceKey } from '@/api/activity/load-readout.service';
import { toSnapshotActualLoadSource } from '@/training-load/activity-load-selection';
import {
  UserAnalysisConfigService,
  autoUpdateEnabledAt,
} from '@/api/user/user-analysis-config.service';
import { emitPmcInvalidate } from '@/training-load/events/pmc.events';
import {
  ACTIVITY_READY_EVENT,
  ActivityReadyEvent,
} from './activity-ready.events';
import { ImportingJobService } from '@/importing/importing-job.service';
import { activityParquetFileDelegate } from '@/sensor/persistence/sensor-file.repository';
import { localDateKeyToUtcDate } from '@/training-load/activity-local-date';

const REPLAY_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
  // Single-user serialization is enforced by lockFitnessUser + lease ownership +
  // evidenceRevision checks; ReadCommitted avoids cross-user PostgreSQL SSI 40001
  // page-lock false positives when unrelated athletes replay concurrently.
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
} as const;

export class FitnessEvidenceRevisionDriftError extends Error {
  constructor() {
    super('FITNESS_EVIDENCE_REVISION_DRIFT');
  }
}

export type ChronologicalReplayRequest = {
  userId: string;
  sourceJobType: 'USER_POST_PROCESS' | 'ACTIVITY_RECOMPUTE';
  sourceJobId: string;
  effectiveFrom: Date;
  /**
   * Keyset tie-breaker for same-millisecond startTime pagination. When present,
   * activities starting at effectiveFrom with id <= afterActivityId were already
   * replayed on an earlier page and are loaded as priorActivities instead.
   */
  afterActivityId?: number | null;
  effectiveTo?: Date | null;
  /** Cover selected activities' end events while keeping effectiveTo as the latest eligible start. */
  includeActivityEnds?: boolean;
  priority?: number;
  dataRepair?: boolean;
  includeActivityIds?: readonly number[];
  maxActivities?: number;
  sourceLockToken?: string;
  suppressAthleteStateReassessment?: boolean;
  /**
   * Forces a PMC recompute from at least this date even when no remaining
   * activities in the replay window change (e.g. after hard-deleting or hiding
   * an activity).
   */
  forcePmcRecomputeFrom?: Date | null;
  forcePmcRecomputeTo?: Date | null;
};

export type ChronologicalReplayResult = {
  runId: string;
  processedActivities: number;
  highFrequencyReads: number;
  fingerprintHits: number;
  projectionChanges: number;
  estimatedOnlyChanges: number;
  pmcRecomputeFrom: Date | null;
  completed: boolean;
  nextCheckpoint: {
    schemaVersion: 1;
    nextEffectiveFrom: string;
    lastActivityId: number;
    afterActivityId?: number;
    replayTo?: string;
  } | null;
};

type ReplayCheckpointRecord = Record<string, Prisma.JsonValue>;

function replayCheckpointRecord(value: unknown): ReplayCheckpointRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...(value as ReplayCheckpointRecord) };
}

function checkpointDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function pendingPmcWindow(value: unknown) {
  const checkpoint = replayCheckpointRecord(value);
  const startDate = checkpointDate(checkpoint.pendingPmcRecomputeFrom);
  if (!startDate) return null;
  return {
    startDate,
    endDate: checkpointDate(checkpoint.pendingPmcRecomputeTo) ?? startDate,
  };
}

function withoutPendingPmc(value: unknown): ReplayCheckpointRecord {
  const checkpoint = replayCheckpointRecord(value);
  delete checkpoint.pendingPmcRecomputeFrom;
  delete checkpoint.pendingPmcRecomputeTo;
  return checkpoint;
}

type ReplayEvent =
  | { kind: 'EXTERNAL_METRIC'; at: Date; metric: FitnessTimelineValue }
  | { kind: 'ACTIVITY_END'; at: Date; activity: ReplayPageActivity }
  | { kind: 'ACTIVITY_START'; at: Date; activity: MetricsActivityInput };

const EVENT_ORDER: Record<ReplayEvent['kind'], number> = {
  EXTERNAL_METRIC: 0,
  ACTIVITY_END: 1,
  ACTIVITY_START: 2,
};

function eventOrder(left: ReplayEvent, right: ReplayEvent) {
  const time = left.at.getTime() - right.at.getTime();
  if (time !== 0) return time;
  const kind = EVENT_ORDER[left.kind] - EVENT_ORDER[right.kind];
  if (kind !== 0) return kind;
  const leftId = 'activity' in left ? left.activity.id : -1;
  const rightId = 'activity' in right ? right.activity.id : -1;
  return leftId - rightId;
}

type ReplayPageActivity = Pick<
  Activity,
  'id' | 'startTime' | 'endTime' | 'timerTime' | 'elapsedTime'
>;

/** Default number of activities per chronological replay page. */
export const DEFAULT_REPLAY_MAX_ACTIVITIES = 50;
/** Explicit Prisma select for chronological replay page loads. */
export const REPLAY_ACTIVITY_PAGE_SELECT = ACTIVITY_METRICS_SELECT;
const REPLAY_YIELD_EVERY_EVENT_GROUPS = 6;
const REPLAY_YIELD_BUDGET_MS = 20;

const REPLAY_SNAPSHOT_SELECT =
  Prisma.validator<Prisma.ActivityFitnessMetricsSnapshotSelect>()({
    activityId: true,
    calculationFingerprint: true,
    provenanceFingerprint: true,
    provenance: true,
    inputDimensionFingerprints: true,
    analysisConfigFingerprint: true,
    resolvedLoadSources: true,
    actualLoad: true,
    actualLoadSource: true,
    pmcLocalDate: true,
    sport: true,
    ftpValue: true,
    cpValue: true,
    cpValue2: true,
    maxHrValue: true,
    lthrValue: true,
    restHrValue: true,
    csValue: true,
    csValue2: true,
  });

type ReplaySnapshotRow = Prisma.ActivityFitnessMetricsSnapshotGetPayload<{
  select: typeof REPLAY_SNAPSHOT_SELECT;
}>;

function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}
/**
 * Maximum single-activity span allowed during causal overlap page expansion
 * (7 days). Prevents malformed multi-month or multi-year activity timestamps
 * from pulling an athlete's entire history into one replay page.
 */
export const MAX_CAUSAL_ACTIVITY_SPAN_MS = 7 * 24 * 60 * 60 * 1000;
/** Hard cap on activities included in a single causally expanded page. */
export const MAX_CAUSAL_PAGE_EXPANSION_MULTIPLIER = 5;
/** Hard cap on extra database fetches while expanding a causal overlap chain. */
export const MAX_CAUSAL_PAGE_EXPANSION_ITERATIONS = 50;

function activityEnd(activity: ReplayPageActivity) {
  const start = activity.startTime;
  if (!start || !Number.isFinite(start.getTime())) return null;
  const seconds = Math.max(
    0,
    typeof activity.timerTime === 'number' &&
      Number.isFinite(activity.timerTime)
      ? activity.timerTime
      : 0,
    typeof activity.elapsedTime === 'number' &&
      Number.isFinite(activity.elapsedTime)
      ? activity.elapsedTime
      : 0,
  );
  if (
    activity.endTime != null &&
    Number.isFinite(activity.endTime.getTime()) &&
    activity.endTime >= start
  ) {
    return activity.endTime;
  }
  return new Date(start.getTime() + seconds * 1000);
}

function boundedCausalActivityEnd(activity: ReplayPageActivity): {
  end: Date | null;
  clamped: boolean;
} {
  const end = activityEnd(activity);
  const start = activity.startTime;
  if (
    !end ||
    !start ||
    !Number.isFinite(start.getTime()) ||
    end.getTime() - start.getTime() <= MAX_CAUSAL_ACTIVITY_SPAN_MS
  ) {
    return { end, clamped: false };
  }
  return {
    end: new Date(start.getTime() + MAX_CAUSAL_ACTIVITY_SPAN_MS),
    clamped: true,
  };
}

export function selectCausallyClosedActivityPage<T extends ReplayPageActivity>(
  activities: T[],
  requestedLimit: number | undefined,
  requestedReplayTo: Date,
) {
  const limit = Math.max(1, Math.floor(requestedLimit ?? activities.length));
  const maxPageActivities = limit * MAX_CAUSAL_PAGE_EXPANSION_MULTIPLIER;
  if (activities.length <= limit) {
    const causalCutoff = activities.reduce((latest, activity) => {
      const end =
        boundedCausalActivityEnd(activity).end ?? activity.startTime ?? latest;
      return end > latest ? end : latest;
    }, requestedReplayTo);
    return {
      activities,
      replayTo:
        causalCutoff > requestedReplayTo ? causalCutoff : requestedReplayTo,
      nextCheckpoint: null,
    };
  }
  let endIndex = limit;
  let causalCutoff = activities
    .slice(0, endIndex)
    .reduce((latest, activity) => {
      const end =
        boundedCausalActivityEnd(activity).end ?? activity.startTime ?? latest;
      return end > latest ? end : latest;
    }, activities[0].startTime ?? requestedReplayTo);
  while (
    endIndex < activities.length &&
    endIndex < maxPageActivities &&
    activities[endIndex].startTime &&
    activities[endIndex].startTime! <= causalCutoff
  ) {
    const end = boundedCausalActivityEnd(activities[endIndex]).end;
    if (end && end > causalCutoff) causalCutoff = end;
    endIndex += 1;
  }
  const selected = activities.slice(0, endIndex);
  const next = activities[endIndex];
  if (!next?.startTime) {
    return {
      activities: selected,
      replayTo:
        causalCutoff > requestedReplayTo ? causalCutoff : requestedReplayTo,
      nextCheckpoint: null,
    };
  }
  const lastSelected = selected.at(-1)!;
  const sameStartAsLast =
    lastSelected.startTime != null &&
    lastSelected.startTime.getTime() === next.startTime.getTime();
  return {
    activities: selected,
    replayTo: causalCutoff,
    nextCheckpoint: {
      schemaVersion: 1 as const,
      nextEffectiveFrom: next.startTime.toISOString(),
      lastActivityId: lastSelected.id,
      ...(sameStartAsLast ? { afterActivityId: lastSelected.id } : {}),
      ...(causalCutoff > requestedReplayTo
        ? { replayTo: causalCutoff.toISOString() }
        : {}),
    },
  };
}

function timelineSport(sport: SportType): FitnessTimelineSport {
  return sport === SportType.RUN ||
    sport === SportType.CYCLING ||
    sport === SportType.SWIM
    ? sport
    : 'UNKNOWN';
}

function isMonthlyBaselineAutoRow(
  row: Pick<UserFitnessMetric, 'source' | 'type' | 'originExternalId'>,
): boolean {
  if (row.source !== MetricSource.AUTO) return false;
  if (row.type === UserFitnessMetricType.RESTING_HR) return true;
  return (
    typeof row.originExternalId === 'string' &&
    row.originExternalId.startsWith('monthly-health-baseline:')
  );
}

function supportedMetric(type: UserFitnessMetricType) {
  const supported: readonly UserFitnessMetricType[] = [
    UserFitnessMetricType.FTP,
    UserFitnessMetricType.CP,
    UserFitnessMetricType.W_PRIME,
    UserFitnessMetricType.P_MAX,
    UserFitnessMetricType.MAX_HR,
    UserFitnessMetricType.LTHR,
    UserFitnessMetricType.RESTING_HR,
    UserFitnessMetricType.CS,
    UserFitnessMetricType.TP,
    UserFitnessMetricType.VO2_MAX,
  ];
  return supported.includes(type);
}

function timelineValue(row: TimelineFitnessMetricRow): FitnessTimelineValue {
  if (isSystemCalculatedManualMirror(row)) {
    throw new Error('SYSTEM_CALCULATED_MANUAL_FORBIDDEN');
  }
  return {
    metric: row.type as FitnessTimelineMetric,
    sport: timelineSport(row.sport),
    value: row.value,
    value2: row.value2,
    effectiveAt: row.recordedAt,
    ...(row.source === MetricSource.MANUAL && row.createdAt
      ? { authoredAt: row.createdAt }
      : {}),
    origin: row.source === MetricSource.AUTO ? 'AUTO' : 'MANUAL',
    sourceMetricId: row.id,
    evidenceFingerprint:
      row.projectionFingerprint ??
      fitnessTimelineFingerprint({
        id: row.id,
        type: row.type,
        sport: row.sport,
        value: row.value,
        value2: row.value2,
        source: row.source,
        recordedAt: row.recordedAt.toISOString(),
        originChecksum: row.originChecksum,
      }),
  };
}

function metricType(metric: FitnessTimelineMetric): UserFitnessMetricType {
  return metric as UserFitnessMetricType;
}

function sportType(sport: FitnessTimelineSport): SportType {
  return sport as SportType;
}

@Injectable()
export class ChronologicalActivityReplayService {
  private readonly logger = new Logger(ChronologicalActivityReplayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    private readonly metrics: ActivityMetricsPipelineService,
    private readonly observations: FitnessTimelineObservationService,
    private readonly contexts: ActivityFitnessContextResolverService,
    private readonly leases: ActivityAnalysisLeaseService,
    private readonly impacts: ActivityImpactResolver,
    private readonly loadReadout: LoadReadoutService,
    private readonly analysisConfigs: UserAnalysisConfigService,
    private readonly importJobs: ImportingJobService,
    private readonly events: EventEmitter2,
  ) {}

  /** Retry only transactions PostgreSQL has rolled back; keep computed HEAVY outside. */
  private withReplayTransaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withSerializableRetry(
      () => this.prisma.$transaction(work, REPLAY_TRANSACTION_OPTIONS),
      { maxAttempts: 5 },
    );
  }

  async replay(
    request: ChronologicalReplayRequest,
  ): Promise<ChronologicalReplayResult> {
    return withAutomaticStateUpdatesSuppressed(
      request.suppressAthleteStateReassessment === true,
      async () => {
        const startedAt = Date.now();
        this.logger.log(
          `[activity-replay] started ${JSON.stringify({
            userId: request.userId,
            sourceJobType: request.sourceJobType,
            sourceJobId: request.sourceJobId,
            effectiveFrom: Number.isFinite(request.effectiveFrom.getTime())
              ? request.effectiveFrom.toISOString()
              : 'INVALID_DATE',
            effectiveTo:
              request.effectiveTo == null
                ? null
                : Number.isFinite(request.effectiveTo.getTime())
                  ? request.effectiveTo.toISOString()
                  : 'INVALID_DATE',
            includeActivityCount: request.includeActivityIds?.length ?? 0,
            maxActivities:
              request.maxActivities ?? DEFAULT_REPLAY_MAX_ACTIVITIES,
          })}`,
        );
        const lease = await this.leases.acquire({
          userId: request.userId,
          sourceJobType: request.sourceJobType,
          sourceJobId: request.sourceJobId,
          priority: request.priority ?? 100,
          dataRepair: request.dataRepair ?? false,
        });
        if (!lease) throw new Error('ACTIVITY_ANALYSIS_CAPACITY_UNAVAILABLE');

        let fenced = false;
        const heartbeat = setInterval(() => {
          void this.leases
            .heartbeat(lease)
            .then((owned) => {
              if (!owned) fenced = true;
            })
            .catch((error) => {
              fenced = true;
              this.logger.error(
                `[activity-replay] lease heartbeat failed user=${request.userId}: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            });
        }, 60_000);
        heartbeat.unref?.();
        try {
          await this.drainPendingPmcInvalidation(request, lease);
          const newlyReadyTracker: {
            ids: Set<number>;
            latestStartTime: Date | null;
          } = {
            ids: new Set<number>(),
            latestStartTime: null,
          };
          let lastError: unknown;
          for (let attempt = 1; attempt <= 3; attempt += 1) {
            if (fenced) throw new Error('ACTIVITY_ANALYSIS_LEASE_FENCED');
            try {
              const result = await this.replayOnce(
                request,
                lease,
                () => fenced,
                newlyReadyTracker,
              );
              if (
                newlyReadyTracker.ids.size > 0 &&
                !request.dataRepair &&
                !request.suppressAthleteStateReassessment
              ) {
                this.events?.emit(
                  ACTIVITY_READY_EVENT,
                  new ActivityReadyEvent(
                    request.userId,
                    [...newlyReadyTracker.ids],
                    newlyReadyTracker.latestStartTime,
                  ),
                );
              }
              this.logger.log(
                `[activity-replay] page-completed ${JSON.stringify({
                  userId: request.userId,
                  sourceJobType: request.sourceJobType,
                  sourceJobId: request.sourceJobId,
                  runId: result.runId,
                  durationMs: Date.now() - startedAt,
                  processedActivities: result.processedActivities,
                  highFrequencyReads: result.highFrequencyReads,
                  fingerprintHits: result.fingerprintHits,
                  projectionChanges: result.projectionChanges,
                  estimatedOnlyChanges: result.estimatedOnlyChanges,
                  pmcRecomputeFrom:
                    result.pmcRecomputeFrom?.toISOString() ?? null,
                  completed: result.completed,
                  nextCheckpoint: result.nextCheckpoint,
                })}`,
              );
              return result;
            } catch (error) {
              lastError = error;
              if (!(error instanceof FitnessEvidenceRevisionDriftError))
                throw error;
              this.logger.warn(
                `[activity-replay] evidence-changed reason=EVIDENCE_REVISION_CHANGED outcome=${attempt < 3 ? 'retrying' : 'budget-exhausted'} job=${request.sourceJobId} attempt=${attempt}`,
              );
            }
          }
          throw lastError;
        } finally {
          clearInterval(heartbeat);
          await this.leases.release(lease);
        }
      },
    );
  }

  private async replayOnce(
    request: ChronologicalReplayRequest,
    lease: ActivityAnalysisLeaseHandle,
    isFenced: () => boolean,
    newlyReadyTracker: { ids: Set<number>; latestStartTime: Date | null },
  ): Promise<ChronologicalReplayResult> {
    const runId = randomUUID();
    const replayTo = request.effectiveTo ?? new Date();
    const initialRevision = await this.readRevision(request.userId);
    const hasInvalidDates =
      !Number.isFinite(request.effectiveFrom.getTime()) ||
      !Number.isFinite(replayTo.getTime());
    if (hasInvalidDates || replayTo < request.effectiveFrom) {
      this.logger.warn(
        `[activity-replay] Skipping empty inverted replay window ${JSON.stringify(
          {
            userId: request.userId,
            sourceJobType: request.sourceJobType,
            sourceJobId: request.sourceJobId,
            effectiveFrom: Number.isFinite(request.effectiveFrom.getTime())
              ? request.effectiveFrom.toISOString()
              : 'INVALID_DATE',
            effectiveTo: Number.isFinite(replayTo.getTime())
              ? replayTo.toISOString()
              : 'INVALID_DATE',
            includeActivityCount: request.includeActivityIds?.length ?? 0,
          },
        )}`,
      );
      const pmcRecomputeFrom = request.forcePmcRecomputeFrom ?? null;
      const pmcRecomputeTo =
        request.forcePmcRecomputeTo ??
        (Number.isFinite(request.effectiveFrom.getTime())
          ? request.effectiveFrom
          : new Date());
      await this.commitProjections({
        request,
        runId,
        projections: [],
        estimatedOnly: [],
        expectedRevision: initialRevision,
        lease,
        replayTo,
        skipProjectionWrite: true,
        pageStats: {
          processedActivities: 0,
          highFrequencyReads: 0,
          fingerprintHits: 0,
        },
        nextCheckpoint: null,
        pmcRecomputeFrom,
        pmcRecomputeTo,
      });
      await this.drainPendingPmcInvalidation(request, lease);
      return {
        runId,
        processedActivities: 0,
        highFrequencyReads: 0,
        fingerprintHits: 0,
        projectionChanges: 0,
        estimatedOnlyChanges: 0,
        pmcRecomputeFrom,
        completed: true,
        nextCheckpoint: null,
      };
    }
    const evidenceLookbackStart = new Date(
      request.effectiveFrom.getTime() - 180 * 86_400_000,
    );
    const activityPage = this.loadCausallyClosedActivityPage(request, replayTo);
    const evidenceThrough = activityPage.then((page) =>
      page.replayTo > replayTo ? page.replayTo : replayTo,
    );
    const priorActivityWhere: Prisma.ActivityWhereInput =
      request.afterActivityId != null
        ? {
            userId: request.userId,
            OR: [
              {
                startTime: {
                  lt: request.effectiveFrom,
                  gte: evidenceLookbackStart,
                },
              },
              {
                startTime: { lt: request.effectiveFrom },
                endTime: { gte: request.effectiveFrom },
              },
              {
                startTime: request.effectiveFrom,
                id: { lte: request.afterActivityId },
              },
            ],
          }
        : {
            userId: request.userId,
            startTime: { lt: request.effectiveFrom },
            OR: [
              { startTime: { gte: evidenceLookbackStart } },
              { endTime: { gte: request.effectiveFrom } },
            ],
          };
    const [loadedMetricRows, priorActivities, page, autoUpdateVersions] =
      await Promise.all([
        evidenceThrough.then((through) =>
          this.users.listTimelineFitnessMetrics(request.userId, through),
        ),
        this.prisma.activity.findMany({
          where: readyActivityWhere(priorActivityWhere),
          select: {
            id: true,
            startTime: true,
            endTime: true,
            timerTime: true,
            elapsedTime: true,
          },
        }),
        activityPage,
        evidenceThrough.then((through) =>
          this.analysisConfigs.listAutoUpdateVersions(request.userId, through),
        ),
      ]);
    if ((await this.readRevision(request.userId)) !== initialRevision) {
      throw new FitnessEvidenceRevisionDriftError();
    }
    // 历史 AUTO→MANUAL 镜像不是用户采用。忽略它们，不改写成 AUTO，也不作为
    // EXTERNAL_METRIC 重新进入因果集。漏网行在 timelineValue 里失败关闭。
    const metricRows = withoutSystemCalculatedManualMirrors(loadedMetricRows);

    const activities = page.activities;
    const effectiveReplayTo = page.replayTo;
    const nextEffectiveFromMs = page.nextCheckpoint
      ? Date.parse(page.nextCheckpoint.nextEffectiveFrom)
      : null;
    // When a single millisecond holds more activities than maxPageActivities,
    // defer projection writes and ACTIVITY_END publication until the final
    // slice of that millisecond commits, so replaceFrom <= replaceTo always
    // holds and earlier same-millisecond slices are never overwritten.
    const isSameMsBoundarySplit = page.nextCheckpoint?.afterActivityId != null;
    const isSameMsContinuation =
      nextEffectiveFromMs != null &&
      nextEffectiveFromMs === request.effectiveFrom.getTime();
    const projectionReplaceTo =
      nextEffectiveFromMs != null
        ? new Date(nextEffectiveFromMs - 1)
        : effectiveReplayTo;
    const projectionEventCutoff = isSameMsContinuation
      ? null
      : projectionReplaceTo;
    const externalMetricCutoff = isSameMsBoundarySplit
      ? new Date(nextEffectiveFromMs!)
      : projectionReplaceTo;
    const shouldIncludeBoundarySplitPriorEnd = (
      activity: { startTime: Date | null },
      end: Date,
    ) =>
      isSameMsBoundarySplit &&
      nextEffectiveFromMs != null &&
      end.getTime() <= nextEffectiveFromMs &&
      activity.startTime != null &&
      activity.startTime.getTime() < nextEffectiveFromMs;
    const pageActivityIds = activities.map((activity) => activity.id);
    const earliestPageActivityStartTime = activities.reduce<Date | null>(
      (earliest, activity) => {
        if (!activity.startTime) return earliest;
        if (!earliest || activity.startTime.getTime() < earliest.getTime()) {
          return activity.startTime;
        }
        return earliest;
      },
      null,
    );
    const pagePreload = await this.preloadPageContext({
      userId: request.userId,
      pageActivityIds,
      earliestPageActivityStartTime,
      effectiveReplayTo,
      metricRows,
    });
    const prepareOptions =
      pagePreload.analysisConfigVersions || pagePreload.sourcesByActivityId
        ? {
            analysisConfigVersions: pagePreload.analysisConfigVersions,
            preloadedSourcesByActivity: pagePreload.sourcesByActivityId,
          }
        : undefined;
    const preparedObservations = prepareOptions
      ? await this.observations.prepare(
          request.userId,
          [...priorActivities, ...activities].map((activity) => activity.id),
          prepareOptions,
        )
      : await this.observations.prepare(
          request.userId,
          [...priorActivities, ...activities].map((activity) => activity.id),
        );
    if (pagePreload.contextPreload) {
      if (preparedObservations.measuredPowerAllowedByActivity) {
        pagePreload.contextPreload.measuredPowerAllowedByActivity =
          preparedObservations.measuredPowerAllowedByActivity;
      }
      if (preparedObservations.peakRowsByActivity) {
        pagePreload.contextPreload.hrPeaksByActivityId =
          preparedObservations.peakRowsByActivity;
      }
      if (preparedObservations.corroboratingHrPeakByActivity) {
        pagePreload.contextPreload.corroboratingHrPeakByActivity =
          preparedObservations.corroboratingHrPeakByActivity;
      }
    }
    if ((await this.readRevision(request.userId)) !== initialRevision) {
      throw new FitnessEvidenceRevisionDriftError();
    }
    this.logger.debug(
      `[activity-replay] page-loaded ${JSON.stringify({
        userId: request.userId,
        runId,
        replayFrom: request.effectiveFrom.toISOString(),
        replayTo: effectiveReplayTo.toISOString(),
        pageActivities: activities.length,
        priorEvidenceActivities: priorActivities.length,
        peakEvidenceRows: preparedObservations.peakRows?.length ?? 0,
        lthrEvidenceRows: preparedObservations.lthrRows?.length ?? 0,
        vo2EvidenceRows: preparedObservations.vo2Rows?.length ?? 0,
        hasNextPage: page.nextCheckpoint != null,
      })}`,
    );

    const causalMetricRows: TimelineFitnessMetricRow[] = [];
    const ignoredNonCausalRows: TimelineFitnessMetricRow[] = [];
    for (const row of metricRows) {
      if (isCausalTimelineFitnessMetric(row)) {
        causalMetricRows.push(row);
      } else {
        ignoredNonCausalRows.push(row);
      }
    }
    if (ignoredNonCausalRows.length > 0) {
      const types: Record<string, number> = {};
      const sports: Record<string, number> = {};
      for (const row of ignoredNonCausalRows) {
        types[row.type] = (types[row.type] ?? 0) + 1;
        sports[row.sport] = (sports[row.sport] ?? 0) + 1;
      }
      this.logger.warn(
        `[activity-replay] Ignored non-causal AUTO midnight projections ${JSON.stringify(
          {
            userId: request.userId,
            sourceJobType: request.sourceJobType,
            sourceJobId: request.sourceJobId,
            dataRepair: request.dataRepair ?? false,
            ignoredCount: ignoredNonCausalRows.length,
            types,
            sports,
            samples: ignoredNonCausalRows.slice(0, 3).map((row) => ({
              id: row.id,
              type: row.type,
              sport: row.sport,
              recordedAt: row.recordedAt.toISOString(),
            })),
          },
        )}`,
      );
    }
    const seeds = causalMetricRows
      .filter(
        (row) =>
          supportedMetric(row.type) && row.recordedAt < request.effectiveFrom,
      )
      .map(timelineValue);
    const projector = new FitnessTimelineProjector(seeds);
    const crossingBoundary = priorActivities.flatMap((activity) => {
      const end = boundedCausalActivityEnd(activity).end;
      if (!end || end < request.effectiveFrom) return [];
      const withinReplaceWindow =
        projectionEventCutoff != null && end <= projectionEventCutoff;
      if (
        withinReplaceWindow ||
        shouldIncludeBoundarySplitPriorEnd(activity, end)
      ) {
        return [{ activity, end }];
      }
      return [];
    });
    const events: ReplayEvent[] = [
      ...causalMetricRows
        .filter(
          (row) =>
            supportedMetric(row.type) &&
            (row.source === MetricSource.MANUAL ||
              isMonthlyBaselineAutoRow(row)) &&
            row.recordedAt >= request.effectiveFrom &&
            row.recordedAt <= externalMetricCutoff,
        )
        .map(
          (row): ReplayEvent => ({
            kind: 'EXTERNAL_METRIC',
            at: row.recordedAt,
            metric: timelineValue(row),
          }),
        ),
      ...crossingBoundary.map(
        ({ activity, end }): ReplayEvent => ({
          kind: 'ACTIVITY_END',
          at: end,
          activity,
        }),
      ),
      ...activities.flatMap((activity): ReplayEvent[] => {
        const end = boundedCausalActivityEnd(activity).end;
        if (!activity.startTime || !end) return [];
        const activityEvents: ReplayEvent[] = [
          { kind: 'ACTIVITY_START', at: activity.startTime, activity },
        ];
        const withinReplaceWindow =
          projectionEventCutoff != null && end <= projectionEventCutoff;
        if (
          withinReplaceWindow ||
          shouldIncludeBoundarySplitPriorEnd(activity, end)
        ) {
          activityEvents.push({ kind: 'ACTIVITY_END', at: end, activity });
        }
        return activityEvents;
      }),
    ].sort(eventOrder);
    const eligibleActivityIds = new Set(
      priorActivities.flatMap((activity) => {
        const end = boundedCausalActivityEnd(activity).end;
        return end && end < request.effectiveFrom ? [activity.id] : [];
      }),
    );
    // Boundary-crossing activities were already READY before this replay. Their
    // observations become visible only at their actual end event.
    const successfullyAnalyzed = new Set<number>(
      crossingBoundary.map(({ activity }) => activity.id),
    );
    const preparedVo2RefreshRequired = new Set<number>();
    const estimateProjector = new FitnessTimelineProjector();
    const observationProfiles = new Map<string, Record<string, unknown>>();
    let expectedRevision = initialRevision;
    let processedActivities = 0;
    let highFrequencyReads = 0;
    let fingerprintHits = 0;
    let pmcRecomputeFrom: Date | null = request.forcePmcRecomputeFrom ?? null;
    const bodyMetricsByTypeAsc = pagePreload.bodyMetrics
      ? (() => {
          const grouped = new Map<string, PreloadedBodyMetricRow[]>();
          for (const row of pagePreload.bodyMetrics) {
            const bucket = grouped.get(row.type);
            if (bucket) bucket.push(row);
            else grouped.set(row.type, [row]);
          }
          for (const bucket of grouped.values()) {
            bucket.sort(
              (left, right) =>
                left.effectiveDate.getTime() - right.effectiveDate.getTime() ||
                (left.createdAt?.getTime() ?? 0) -
                  (right.createdAt?.getTime() ?? 0),
            );
          }
          return grouped;
        })()
      : null;
    const resolveBodyMetricsAt = (at: Date): PreloadedBodyMetricRow[] => {
      if (!bodyMetricsByTypeAsc) return [];
      const atMs = at.getTime();
      const latestRows: PreloadedBodyMetricRow[] = [];
      for (const bucket of bodyMetricsByTypeAsc.values()) {
        let low = 0;
        let high = bucket.length - 1;
        let best = -1;
        while (low <= high) {
          const mid = (low + high) >>> 1;
          if (bucket[mid].effectiveDate.getTime() <= atMs) {
            best = mid;
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        }
        if (best >= 0) latestRows.push(bucket[best]);
      }
      return latestRows;
    };
    const calculateObservations = async (
      at: Date,
      activityIds: readonly number[],
      effectiveAt = at,
    ) => {
      const maxHr = projector.resolve({
        metric: 'MAX_HR',
        sport: 'UNKNOWN',
        at,
      });
      const restingHr = projector.resolve({
        metric: 'RESTING_HR',
        sport: 'UNKNOWN',
        at,
      });
      const lthrRun = projector.resolve({
        metric: 'LTHR',
        sport: 'RUN',
        at,
      });
      const profileKey = `${at.toISOString()}:${lthrRun.value ?? ''}`;
      let observationProfile = observationProfiles.get(profileKey);
      if (!observationProfile) {
        if (pagePreload.analysisConfigVersions && pagePreload.bodyMetrics) {
          const historicalConfig =
            this.analysisConfigs.resolveFromVersionsOrDefault(
              pagePreload.analysisConfigVersions,
              at,
              pagePreload.baseProfile?.loadSources ?? null,
            );
          observationProfile = {
            ...composeUserProfile({
              sport: null,
              base: {
                ...(pagePreload.baseProfile ?? {}),
                loadSources: historicalConfig.loadSources.join(','),
                altitudeOptimizationModel:
                  historicalConfig.altitudeOptimizationModel,
                altitudeThreshold: historicalConfig.altitudeThreshold,
                defaultVdotSource: historicalConfig.defaultVdotSource,
                vo2maxCorrectionFactor: historicalConfig.vo2maxCorrectionFactor,
                heartRateZoneModel: historicalConfig.heartRateZoneModel,
                paceZoneModel: historicalConfig.paceZoneModel,
                powerZoneModel: historicalConfig.powerZoneModel,
              },
              bodyMetrics: resolveBodyMetricsAt(at),
              fitnessMetrics: [],
              asOf: at,
            }),
            ...(lthrRun.value != null ? { lthr: lthrRun.value } : {}),
          };
        } else {
          observationProfile = {
            ...((await this.users.getComposedUserProfile(
              request.userId,
              SportType.UNKNOWN,
              at,
            )) ?? {}),
            ...(lthrRun.value != null ? { lthr: lthrRun.value } : {}),
          };
        }
        observationProfiles.set(profileKey, observationProfile);
      }
      return this.observations.calculate({
        userId: request.userId,
        effectiveAt,
        eligibleActivityIds: activityIds,
        profile: observationProfile,
        currentMaxHr: maxHr.value,
        currentRestingHr: restingHr.value,
        prepared: preparedObservations,
      });
    };
    const projectEligibleObservations = async (at: Date) => {
      const candidates = await calculateObservations(at, [
        ...eligibleActivityIds,
      ]);
      const enabledCandidates = [];
      const disabledCandidates = [];
      for (const candidate of candidates) {
        const type = metricType(candidate.metric);
        const enabled = autoUpdateEnabledAt(autoUpdateVersions, type, at);
        if (enabled) {
          enabledCandidates.push(candidate);
        } else {
          disabledCandidates.push(candidate);
        }
      }
      // ESTIMATED always records the complete algorithmic estimation track
      // regardless of whether auto-update is enabled; AUTO only promotes
      // candidates when auto-update is enabled at that timestamp.
      estimateProjector.applyObservationGroup({
        effectiveAt: at,
        observations: candidates,
        autoUpdateEnabled: true,
      });
      const changes = projector.applyObservationGroup({
        effectiveAt: at,
        observations: enabledCandidates,
        autoUpdateEnabled: true,
      });
      if (candidates.length > 0 || changes.length > 0) {
        this.logger.debug(
          `[activity-replay] observation-wave ${JSON.stringify({
            userId: request.userId,
            runId,
            effectiveAt: at.toISOString(),
            eligibleActivityCount: eligibleActivityIds.size,
            candidates: candidates.map((candidate) => ({
              metric: candidate.metric,
              sport: candidate.sport,
              value: candidate.value,
              value2: candidate.value2 ?? null,
              sourceActivityIds: candidate.sourceActivityIds ?? [],
            })),
            disabledMetrics: disabledCandidates.map(
              (candidate) => candidate.metric,
            ),
            changes: changes.map((change) => ({
              metric: change.metric,
              sport: change.sport,
              value: change.value,
              value2: change.value2 ?? null,
              sourceActivityIds: change.sourceActivityIds ?? [],
            })),
          })}`,
        );
      }
    };

    const recordNewlyReady = (activityId: number, activityAt: Date) => {
      newlyReadyTracker.ids.add(activityId);
      if (
        !newlyReadyTracker.latestStartTime ||
        activityAt.getTime() > newlyReadyTracker.latestStartTime.getTime()
      ) {
        newlyReadyTracker.latestStartTime = activityAt;
      }
    };

    let eventsSinceYield = 0;
    let lastYieldAtMs = Date.now();
    for (let index = 0; index < events.length; ) {
      if (isFenced()) throw new Error('ACTIVITY_ANALYSIS_LEASE_FENCED');
      if (
        eventsSinceYield >= REPLAY_YIELD_EVERY_EVENT_GROUPS ||
        (eventsSinceYield > 0 &&
          Date.now() - lastYieldAtMs >= REPLAY_YIELD_BUDGET_MS)
      ) {
        await yieldToEventLoop();
        eventsSinceYield = 0;
        lastYieldAtMs = Date.now();
      }
      eventsSinceYield += 1;
      const at = events[index].at;
      const group: ReplayEvent[] = [];
      while (events[index]?.at.getTime() === at.getTime()) {
        group.push(events[index]);
        index += 1;
      }
      // Apply AUTO monthly-baseline metrics before MANUAL metrics at the exact same instant
      // so same-timestamp MANUAL values always take precedence (MB01).
      const externalEvents = group
        .filter(
          (event): event is Extract<ReplayEvent, { kind: 'EXTERNAL_METRIC' }> =>
            event.kind === 'EXTERNAL_METRIC',
        )
        .sort((left, right) => {
          const leftRank = left.metric.origin === 'MANUAL' ? 1 : 0;
          const rightRank = right.metric.origin === 'MANUAL' ? 1 : 0;
          return leftRank - rightRank;
        });
      for (const event of externalEvents) {
        projector.applyExternal(event.metric);
      }

      const newlyEligibleActivityIds: number[] = [];
      for (const event of group) {
        if (
          event.kind === 'ACTIVITY_END' &&
          successfullyAnalyzed.has(event.activity.id) &&
          !eligibleActivityIds.has(event.activity.id) &&
          // Zero-duration activities starting at this exact instant (including
          // same-millisecond continuation slices) publish after START so every
          // activity starting at `at` shares the same pre-start context.
          event.activity.startTime?.getTime() !== at.getTime()
        ) {
          eligibleActivityIds.add(event.activity.id);
          newlyEligibleActivityIds.push(event.activity.id);
        }
      }
      if (group.some((event) => event.kind === 'ACTIVITY_END')) {
        const refreshIds = newlyEligibleActivityIds.filter((id) =>
          preparedVo2RefreshRequired.delete(id),
        );
        await this.observations.refreshPreparedVo2Rows(
          preparedObservations,
          request.userId,
          refreshIds,
          pagePreload.analysisConfigVersions,
        );
        await projectEligibleObservations(at);
      }

      for (const event of group) {
        if (event.kind !== 'ACTIVITY_START') continue;
        // Estimate from completed historical evidence plus this activity's
        // LIGHT results before freezing its HEAVY context. Other overlapping
        // or later activities remain ineligible; publication still waits
        // for this activity to finish analysis and reach its END event.
        const activityEstimates = await calculateObservations(
          at,
          [...eligibleActivityIds, event.activity.id],
          boundedCausalActivityEnd(event.activity).end!,
        );
        const resolved = await this.contexts.resolve({
          activity: event.activity,
          projector,
          activityEstimates,
          automaticMetricTypes: activityEstimates
            .map((estimate) => metricType(estimate.metric))
            .filter((type) =>
              autoUpdateEnabledAt(autoUpdateVersions, type, at),
            ),
          ...(pagePreload.contextPreload
            ? { preloaded: pagePreload.contextPreload }
            : {}),
        });
        const snapshot = pagePreload.snapshotsByActivityId
          ? (pagePreload.snapshotsByActivityId.get(event.activity.id) ?? null)
          : await this.prisma.activityFitnessMetricsSnapshot.findUnique({
              where: { activityId: event.activity.id },
              select: REPLAY_SNAPSHOT_SELECT,
            });
        if (
          snapshot?.calculationFingerprint === resolved.calculationFingerprint
        ) {
          fingerprintHits += 1;
          this.logResolvedActivityContext({
            runId,
            resolved,
            fingerprintHit: true,
            dimensions: [],
          });
          if (
            snapshot.provenanceFingerprint !== resolved.provenanceFingerprint ||
            event.activity.processingStatus !== 'READY'
          ) {
            const wasReady = event.activity.processingStatus === 'READY';
            const committed = await this.commitSnapshotOnly({
              activity: event.activity,
              resolved,
              expectedRevision,
              lease,
              request,
              pmcRecomputeTo: effectiveReplayTo,
            });
            expectedRevision = committed.revision;
            if (
              !wasReady &&
              event.activity.state === 1 &&
              event.activity.mergedIntoActivityId == null
            ) {
              recordNewlyReady(event.activity.id, at);
            }
            if (
              committed.pmcRecomputeFrom &&
              (!pmcRecomputeFrom ||
                committed.pmcRecomputeFrom < pmcRecomputeFrom)
            ) {
              pmcRecomputeFrom = committed.pmcRecomputeFrom;
            }
          }
          successfullyAnalyzed.add(event.activity.id);
          processedActivities += 1;
          continue;
        }

        const loadSources = resolved.analysisConfig
          .loadSources as LoadSourceKey[];
        const previousLoad =
          (snapshot?.actualLoad == null ? null : Number(snapshot.actualLoad)) ??
          (await this.activityLoad(this.prisma, event.activity.id, loadSources))
            .actualLoad;
        const dimensions = this.impacts.dimensionsForContextChange({
          snapshot,
          resolved,
        });
        this.logResolvedActivityContext({
          runId,
          resolved,
          fingerprintHit: false,
          dimensions,
        });
        const computed = await this.metrics.computeHeavy({
          activity: event.activity,
          userId: request.userId,
          resolvedContext: resolved,
          dimensions,
        });
        if (dimensions.some((dimension) => dimension !== 'LOAD')) {
          highFrequencyReads += 1;
        }
        const wasReady = event.activity.processingStatus === 'READY';
        const committed = await this.commitHeavy({
          computed,
          expectedRevision,
          lease,
          request,
          previousLoad,
          previousPmcLocalDate: snapshot?.pmcLocalDate ?? null,
          previousSport: snapshot?.sport ?? null,
          wasReady,
          loadSources,
          pmcRecomputeFrom: at,
          pmcRecomputeTo: effectiveReplayTo,
        });
        expectedRevision = committed.revision;
        if (
          !wasReady &&
          event.activity.state === 1 &&
          event.activity.mergedIntoActivityId == null
        ) {
          recordNewlyReady(event.activity.id, at);
        }
        preparedVo2RefreshRequired.add(event.activity.id);
        if (
          committed.loadChanged &&
          (!pmcRecomputeFrom || committed.pmcRecomputeFrom < pmcRecomputeFrom)
        ) {
          pmcRecomputeFrom = committed.pmcRecomputeFrom;
        }
        successfullyAnalyzed.add(event.activity.id);
        processedActivities += 1;
      }

      // A zero-duration activity has START and END at the same exact instant.
      // END still sorts before START, so its own metrics cannot be visible to
      // its calculation. Once the START calculation commits, publish a second
      // observation wave for later timestamps. Other activities starting at
      // this same instant intentionally retain the same pre-start context.
      const newlyCompletedAtSameInstant = group.filter(
        (event): event is Extract<ReplayEvent, { kind: 'ACTIVITY_END' }> =>
          event.kind === 'ACTIVITY_END' &&
          successfullyAnalyzed.has(event.activity.id) &&
          !eligibleActivityIds.has(event.activity.id),
      );
      if (newlyCompletedAtSameInstant.length > 0) {
        for (const event of newlyCompletedAtSameInstant) {
          eligibleActivityIds.add(event.activity.id);
        }
        const refreshIds = newlyCompletedAtSameInstant
          .map((event) => event.activity.id)
          .filter((id) => preparedVo2RefreshRequired.delete(id));
        await this.observations.refreshPreparedVo2Rows(
          preparedObservations,
          request.userId,
          refreshIds,
          pagePreload.analysisConfigVersions,
        );
        await projectEligibleObservations(at);
      }
    }

    const projections = projector
      .changePoints()
      .filter(
        (change) =>
          !isSameMsContinuation && change.effectiveAt <= projectionReplaceTo,
      )
      .map(
        (change): TimelineFitnessProjection => ({
          type: metricType(change.metric),
          sport: sportType(change.sport),
          value: change.value,
          value2: change.value2,
          effectiveAt: change.effectiveAt,
          projectionVersion: change.projectionVersion,
          projectionFingerprint: change.projectionFingerprint,
          originPayload: {
            sourceActivityIds: change.sourceActivityIds ?? [],
            evidenceFingerprint: change.evidenceFingerprint,
          },
        }),
      );
    const estimatedProjections = estimateProjector
      .changePoints()
      .filter(
        (change) =>
          !isSameMsContinuation && change.effectiveAt <= projectionReplaceTo,
      )
      .map(
        (change): TimelineFitnessProjection => ({
          type: metricType(change.metric),
          sport: sportType(change.sport),
          value: change.value,
          value2: change.value2,
          effectiveAt: change.effectiveAt,
          projectionVersion: FITNESS_TIMELINE_PROJECTION_VERSION,
          projectionFingerprint: fitnessTimelineFingerprint({
            source: 'ESTIMATED',
            candidate: {
              metric: change.metric,
              sport: change.sport,
              value: change.value,
              value2: change.value2,
              evidenceFingerprint: change.evidenceFingerprint,
              sourceActivityIds: change.sourceActivityIds,
            },
          }),
          originPayload: {
            sourceActivityIds: change.sourceActivityIds ?? [],
            evidenceFingerprint: change.evidenceFingerprint,
          },
        }),
      );
    expectedRevision = await this.commitProjections({
      request,
      runId,
      projections: isSameMsContinuation ? [] : projections,
      estimatedOnly: isSameMsContinuation ? [] : estimatedProjections,
      expectedRevision,
      lease,
      replayTo: projectionReplaceTo,
      skipProjectionWrite: isSameMsContinuation,
      pageStats: { processedActivities, highFrequencyReads, fingerprintHits },
      nextCheckpoint: page.nextCheckpoint,
      pmcRecomputeFrom,
      pmcRecomputeTo:
        request.forcePmcRecomputeTo &&
        request.forcePmcRecomputeTo > effectiveReplayTo
          ? request.forcePmcRecomputeTo
          : effectiveReplayTo,
    });
    void expectedRevision;
    await this.drainPendingPmcInvalidation(request, lease);
    return {
      runId,
      processedActivities,
      highFrequencyReads,
      fingerprintHits,
      projectionChanges: projections.length,
      estimatedOnlyChanges: estimatedProjections.length,
      pmcRecomputeFrom,
      completed: page.nextCheckpoint == null,
      nextCheckpoint: page.nextCheckpoint,
    };
  }

  private async preloadPageContext(args: {
    userId: string;
    pageActivityIds: readonly number[];
    earliestPageActivityStartTime?: Date | null;
    effectiveReplayTo: Date;
    metricRows: readonly TimelineFitnessMetricRow[];
  }): Promise<{
    baseProfile?: ComposedProfileBase;
    analysisConfigVersions?: Awaited<
      ReturnType<UserAnalysisConfigService['listVersions']>
    >;
    bodyMetrics?: readonly PreloadedBodyMetricRow[];
    snapshotsByActivityId?: Map<number, ReplaySnapshotRow>;
    sourcesByActivityId?: Map<number, ActivityInputSourceRow[]>;
    contextPreload?: ActivityFitnessContextPreload;
  }> {
    if (args.pageActivityIds.length === 0) return {};

    const ids = [...args.pageActivityIds];
    const hasAnalysisConfigs =
      typeof this.analysisConfigs?.listVersions === 'function' &&
      typeof this.analysisConfigs?.resolveFromVersionsOrDefault === 'function';
    const hasZoneVersions =
      typeof this.prisma.$queryRaw === 'function' ||
      typeof this.prisma.userZoneSettingVersion?.findMany === 'function';
    const hasBodyMetrics =
      typeof this.users?.listBodyMetricEvidenceAt === 'function';
    const hasSnapshots =
      typeof this.prisma.activityFitnessMetricsSnapshot?.findMany ===
      'function';
    const parquetFilesRepo = activityParquetFileDelegate(this.prisma);
    const hasParquetFiles = typeof parquetFilesRepo?.findMany === 'function';
    const hasLaps = typeof this.prisma.activityLap?.findMany === 'function';
    const hasSources =
      typeof this.prisma.activitySource?.findMany === 'function';

    const [
      analysisConfigVersions,
      zoneSettingVersions,
      bodyMetrics,
      snapshotRows,
      parquetRows,
      lapRows,
      sourceRows,
    ] = await Promise.all([
      hasAnalysisConfigs
        ? this.analysisConfigs.listVersions(args.userId, args.effectiveReplayTo)
        : Promise.resolve(undefined),
      hasZoneVersions
        ? loadReplayZoneSettingVersions(this.prisma, {
            userId: args.userId,
            windowStart: args.earliestPageActivityStartTime,
            windowEnd: args.effectiveReplayTo,
          })
        : Promise.resolve(undefined),
      hasBodyMetrics
        ? this.users.listBodyMetricEvidenceAt(
            args.userId,
            args.effectiveReplayTo,
          )
        : Promise.resolve(undefined),
      hasSnapshots
        ? this.prisma.activityFitnessMetricsSnapshot.findMany({
            where: { activityId: { in: ids } },
            select: REPLAY_SNAPSHOT_SELECT,
          })
        : Promise.resolve(undefined),
      hasParquetFiles
        ? parquetFilesRepo.findMany({
            where: { activityId: { in: ids } },
            orderBy: [{ type: 'asc' }, { id: 'asc' }],
            select: {
              activityId: true,
              ...ACTIVITY_INPUT_PARQUET_SELECT,
            },
          })
        : Promise.resolve(undefined),
      hasLaps
        ? this.prisma.activityLap.findMany({
            where: { activityId: { in: ids } },
            orderBy: [{ index: 'asc' }, { id: 'asc' }],
            select: {
              activityId: true,
              ...ACTIVITY_INPUT_LAP_SELECT,
            },
          })
        : Promise.resolve(undefined),
      hasSources
        ? this.prisma.activitySource.findMany({
            where: {
              activityId: { in: ids },
              isActive: true,
              isPrimary: true,
            },
            orderBy: { id: 'asc' },
            select: {
              activityId: true,
              ...ACTIVITY_INPUT_SOURCE_SELECT,
            },
          })
        : Promise.resolve(undefined),
    ]);

    // Load UserProfile when no historical analysis config version covers the
    // earliest page activity so pre-first-version activities inherit fallback
    // `loadSources` and `preferredSports` identically to standalone `resolveAt`.
    const earliestStartMs = args.earliestPageActivityStartTime?.getTime();
    const hasVersionCoveringEarliest =
      Array.isArray(analysisConfigVersions) &&
      analysisConfigVersions.length > 0 &&
      (earliestStartMs == null ||
        analysisConfigVersions.some(
          (version) => version.effectiveAt.getTime() <= earliestStartMs,
        ));
    let baseProfile: ComposedProfileBase = null;
    if (
      analysisConfigVersions &&
      !hasVersionCoveringEarliest &&
      typeof this.users?.getBaseProfileForReplay === 'function'
    ) {
      baseProfile = await this.users.getBaseProfileForReplay(args.userId);
    }

    const snapshotsByActivityId: Map<number, ReplaySnapshotRow> | undefined =
      snapshotRows
        ? new Map<number, ReplaySnapshotRow>(
            snapshotRows.map((row) => [row.activityId, row] as const),
          )
        : undefined;

    const parquetFilesByActivityId = parquetRows
      ? (() => {
          const grouped = new Map<number, ActivityInputParquetRow[]>();
          for (const row of parquetRows) {
            const { activityId, ...rest } = row;
            const bucket = grouped.get(activityId);
            if (bucket) bucket.push(rest);
            else grouped.set(activityId, [rest]);
          }
          return grouped;
        })()
      : undefined;

    const lapsByActivityId = lapRows
      ? (() => {
          const grouped = new Map<number, ActivityInputLapRow[]>();
          for (const row of lapRows) {
            const { activityId, ...rest } = row;
            const bucket = grouped.get(activityId);
            if (bucket) bucket.push(rest);
            else grouped.set(activityId, [rest]);
          }
          return grouped;
        })()
      : undefined;

    const sourcesByActivityId = sourceRows
      ? (() => {
          const grouped = new Map<number, ActivityInputSourceRow[]>();
          for (const id of ids) {
            grouped.set(id, []);
          }
          for (const row of sourceRows) {
            const { activityId, ...rest } = row;
            const bucket = grouped.get(activityId);
            if (bucket) bucket.push(rest);
            else grouped.set(activityId, [rest]);
          }
          return grouped;
        })()
      : undefined;

    const hasContextPreload = Boolean(
      analysisConfigVersions ||
      zoneSettingVersions ||
      bodyMetrics ||
      parquetFilesByActivityId ||
      lapsByActivityId ||
      sourcesByActivityId,
    );

    const contextPreload: ActivityFitnessContextPreload | undefined =
      hasContextPreload
        ? {
            baseProfile,
            analysisConfigVersions,
            bodyMetrics,
            zoneSettingVersions: zoneSettingVersions as
              | readonly PreloadedZoneSettingVersionRow[]
              | undefined,
            fitnessMetrics: args.metricRows,
            parquetFilesByActivityId,
            lapsByActivityId,
            sourcesByActivityId,
          }
        : undefined;

    return {
      baseProfile,
      analysisConfigVersions,
      bodyMetrics,
      snapshotsByActivityId,
      sourcesByActivityId,
      contextPreload,
    };
  }

  private logResolvedActivityContext(args: {
    runId: string;
    resolved: Awaited<
      ReturnType<ActivityFitnessContextResolverService['resolve']>
    >;
    fingerprintHit: boolean;
    dimensions: readonly string[];
  }) {
    this.logger.debug(
      `[activity-replay] activity-context ${JSON.stringify({
        runId: args.runId,
        activityId: args.resolved.activityId,
        activityStart: args.resolved.activityStart.toISOString(),
        activityEnd: args.resolved.activityEnd.toISOString(),
        sport: args.resolved.sport,
        fingerprintHit: args.fingerprintHit,
        recomputeDimensions: args.dimensions,
        metrics: Object.entries(args.resolved.metrics).flatMap(
          ([metric, value]) =>
            value?.value == null
              ? []
              : [
                  {
                    metric,
                    value: value.value,
                    value2: value.value2,
                    source: value.source,
                    effectiveAt: value.effectiveAt?.toISOString() ?? null,
                    sourceMetricId: value.sourceMetricId ?? null,
                  },
                ],
        ),
      })}`,
    );
  }

  /**
   * Reads one bounded page directly from PostgreSQL. The only case where the
   * page may exceed maxActivities is a real causal overlap chain, which must
   * be committed atomically so a later page cannot observe half of the same
   * timestamp/overlap group.
   */
  private async loadCausallyClosedActivityPage(
    request: ChronologicalReplayRequest,
    requestedReplayTo: Date,
  ) {
    const limit = Math.max(
      1,
      Math.floor(request.maxActivities ?? DEFAULT_REPLAY_MAX_ACTIVITIES),
    );
    const fetchAfter = (
      cursor: { startTime: Date; id: number } | null,
      take: number,
      maxStartTime: Date,
    ) =>
      this.prisma.activity.findMany({
        where: readyOrScopedActivityWhere(
          {
            userId: request.userId,
            startTime: {
              gte: request.effectiveFrom,
              lte: maxStartTime,
            },
            ...(cursor
              ? {
                  OR: [
                    { startTime: { gt: cursor.startTime } },
                    { startTime: cursor.startTime, id: { gt: cursor.id } },
                  ],
                }
              : {}),
          },
          request.includeActivityIds,
        ),
        select: REPLAY_ACTIVITY_PAGE_SELECT,
        orderBy: [{ startTime: 'asc' as const }, { id: 'asc' as const }],
        take,
      });

    const initialCursor =
      request.afterActivityId != null
        ? { startTime: request.effectiveFrom, id: request.afterActivityId }
        : null;
    let buffer = [
      ...(await fetchAfter(initialCursor, limit + 1, requestedReplayTo)),
    ];
    const selected = buffer.splice(0, limit);
    if (selected.length === 0) {
      return {
        activities: selected,
        replayTo: requestedReplayTo,
        nextCheckpoint: null,
      };
    }

    const buildNextCheckpoint = (
      nextStartTime: Date,
      lastActivity: MetricsActivityInput,
      cutoff: Date,
    ) => {
      const sameStartAsLast =
        lastActivity.startTime != null &&
        lastActivity.startTime.getTime() === nextStartTime.getTime();
      return {
        schemaVersion: 1 as const,
        nextEffectiveFrom: nextStartTime.toISOString(),
        lastActivityId: lastActivity.id,
        ...(sameStartAsLast ? { afterActivityId: lastActivity.id } : {}),
        ...(cutoff > requestedReplayTo
          ? { replayTo: cutoff.toISOString() }
          : {}),
      };
    };

    const selectedIds = new Set(selected.map((activity) => activity.id));
    const maxPageActivities = limit * MAX_CAUSAL_PAGE_EXPANSION_MULTIPLIER;
    const clampedActivityIds = new Set<number>();
    const resolveCausalEnd = (activity: ReplayPageActivity): Date | null => {
      const { end, clamped } = boundedCausalActivityEnd(activity);
      if (clamped && !clampedActivityIds.has(activity.id)) {
        clampedActivityIds.add(activity.id);
        this.logger.warn(
          `[activity-replay] Clamped causal activity span activityId=${activity.id} maxSpanMs=${MAX_CAUSAL_ACTIVITY_SPAN_MS}`,
        );
      }
      return end;
    };

    let causalCutoff = selected.reduce((latest, activity) => {
      const end = resolveCausalEnd(activity) ?? activity.startTime ?? latest;
      return end > latest ? end : latest;
    }, selected[0].startTime ?? request.effectiveFrom);
    let expansionIterations = 0;
    let capReason: 'maxPageActivities' | 'maxExpansionIterations' | null = null;
    let next = buffer.shift();
    while (next?.startTime && next.startTime <= causalCutoff) {
      if (selected.length >= maxPageActivities) {
        capReason = 'maxPageActivities';
        break;
      }
      if (!selectedIds.has(next.id)) {
        selected.push(next);
        selectedIds.add(next.id);
      }
      const end = resolveCausalEnd(next);
      if (end && end > causalCutoff) causalCutoff = end;
      if (buffer.length === 0) {
        if (expansionIterations >= MAX_CAUSAL_PAGE_EXPANSION_ITERATIONS) {
          capReason = 'maxExpansionIterations';
          const peek = await fetchAfter(
            { startTime: next.startTime, id: next.id },
            1,
            requestedReplayTo,
          );
          next = peek[0];
          break;
        }
        expansionIterations += 1;
        buffer = [
          ...(await fetchAfter(
            { startTime: next.startTime, id: next.id },
            limit + 1,
            requestedReplayTo,
          )),
        ];
      }
      next = buffer.shift();
    }

    if (capReason) {
      this.logger.warn(
        `[activity-replay] Causal page expansion capped reason=${capReason} selectedCount=${selected.length} maxPageActivities=${maxPageActivities} expansionIterations=${expansionIterations} lastActivityId=${selected.at(-1)!.id}`,
      );
    }

    if (!next?.startTime) {
      // When any activity on the final page straddles requestedReplayTo, close
      // the overlap chain up to the fixed point of causalCutoff so overlapping
      // tail activities are replayed atomically instead of having their AUTO or
      // ESTIMATED projections wiped by the expanded replacement window.
      if (causalCutoff > requestedReplayTo) {
        let last = selected.at(-1)!;
        let tailNext: MetricsActivityInput | undefined;
        let tailCapReason:
          | 'maxPageActivities'
          | 'maxExpansionIterations'
          | null = null;
        while (last.startTime) {
          if (selected.length >= maxPageActivities) {
            tailCapReason = 'maxPageActivities';
            const peek = await fetchAfter(
              { startTime: last.startTime, id: last.id },
              1,
              causalCutoff,
            );
            tailNext = peek.find((row) => !selectedIds.has(row.id));
            break;
          }
          if (expansionIterations >= MAX_CAUSAL_PAGE_EXPANSION_ITERATIONS) {
            tailCapReason = 'maxExpansionIterations';
            const peek = await fetchAfter(
              { startTime: last.startTime, id: last.id },
              1,
              causalCutoff,
            );
            tailNext = peek.find((row) => !selectedIds.has(row.id));
            break;
          }
          expansionIterations += 1;
          const cutoffSnapshot = causalCutoff;
          const tail = await fetchAfter(
            { startTime: last.startTime, id: last.id },
            limit + 1,
            cutoffSnapshot,
          );
          let appended = 0;
          for (const candidate of tail) {
            if (!candidate.startTime) continue;
            if (selectedIds.has(candidate.id)) continue;
            const isAfterCursor =
              candidate.startTime > last.startTime ||
              (candidate.startTime.getTime() === last.startTime.getTime() &&
                candidate.id > last.id);
            if (!isAfterCursor) continue;
            if (candidate.startTime > causalCutoff) break;
            if (selected.length >= maxPageActivities) {
              tailCapReason = 'maxPageActivities';
              tailNext = candidate;
              break;
            }
            selected.push(candidate);
            selectedIds.add(candidate.id);
            last = candidate;
            appended += 1;
            const end = resolveCausalEnd(candidate);
            if (end && end > causalCutoff) {
              causalCutoff = end;
            }
          }
          if (tailCapReason) {
            break;
          }
          if (appended === 0) {
            break;
          }
          if (tail.length <= limit && causalCutoff <= cutoffSnapshot) {
            break;
          }
        }
        if (tailCapReason) {
          this.logger.warn(
            `[activity-replay] Causal tail expansion capped reason=${tailCapReason} selectedCount=${selected.length} maxPageActivities=${maxPageActivities} expansionIterations=${expansionIterations} lastActivityId=${selected.at(-1)!.id}`,
          );
          if (tailNext?.startTime) {
            return {
              activities: selected,
              replayTo: causalCutoff,
              nextCheckpoint: buildNextCheckpoint(
                tailNext.startTime,
                selected.at(-1)!,
                causalCutoff,
              ),
            };
          }
        }
      }
      return {
        activities: selected,
        replayTo:
          causalCutoff > requestedReplayTo ? causalCutoff : requestedReplayTo,
        nextCheckpoint: null,
      };
    }
    return {
      activities: selected,
      replayTo: causalCutoff,
      nextCheckpoint: buildNextCheckpoint(
        next.startTime,
        selected.at(-1)!,
        causalCutoff,
      ),
    };
  }

  private async readRevision(userId: string): Promise<bigint> {
    const row = await this.prisma.fitnessEvidenceRevision.upsert({
      where: { userId },
      create: { userId },
      update: {},
      select: { revision: true },
    });
    return row.revision;
  }

  private async commitHeavy(args: {
    computed: Awaited<
      ReturnType<ActivityMetricsPipelineService['computeHeavy']>
    >;
    expectedRevision: bigint;
    lease: ActivityAnalysisLeaseHandle;
    request: ChronologicalReplayRequest;
    previousLoad: number | null;
    previousPmcLocalDate: string | null;
    previousSport: SportType | null;
    wasReady: boolean;
    loadSources: LoadSourceKey[];
    pmcRecomputeFrom: Date;
    pmcRecomputeTo: Date;
  }) {
    return this.withReplayTransaction(async (tx) => {
      await lockFitnessUser(tx, args.lease.userId);
      await this.leases.assertOwned(tx, args.lease);
      await this.assertSourceJobOwned(tx, args.request);
      await this.assertRevision(tx, args.lease.userId, args.expectedRevision);
      await this.metrics.commitComputedHeavy(args.computed, tx);
      await tx.activity.update({
        where: { id: args.computed.context.inputs.activity.id },
        data: {
          processingStatus: 'READY',
          processingUpdatedAt: new Date(),
          readyAt: new Date(),
        },
      });
      const nextLoad = await this.activityLoad(
        tx,
        args.computed.context.inputs.activity.id,
        args.loadSources,
      );
      await tx.activityFitnessMetricsSnapshot.update({
        where: { activityId: args.computed.context.inputs.activity.id },
        data: {
          resolvedLoadSources: args.loadSources,
          actualLoad: nextLoad.actualLoad,
          actualLoadSource: this.snapshotLoadSource(nextLoad.actualLoadSource),
        },
      });
      const nextSnapshot =
        await tx.activityFitnessMetricsSnapshot.findUniqueOrThrow({
          where: { activityId: args.computed.context.inputs.activity.id },
          select: { pmcLocalDate: true, sport: true },
        });
      const loadChanged = this.impacts.shouldRecomputePmc({
        previousLoad: args.previousLoad,
        nextLoad: nextLoad.actualLoad,
      });
      const pmcChanged =
        !args.wasReady ||
        loadChanged ||
        args.previousPmcLocalDate !== nextSnapshot.pmcLocalDate ||
        args.previousSport !== nextSnapshot.sport;
      const affectedDateKeys = [
        args.previousPmcLocalDate,
        nextSnapshot.pmcLocalDate,
      ].filter((value): value is string => Boolean(value));
      const pmcRecomputeFrom = affectedDateKeys.length
        ? affectedDateKeys
            .map(localDateKeyToUtcDate)
            .sort((left, right) => left.getTime() - right.getTime())[0]
        : args.pmcRecomputeFrom;
      if (pmcChanged) {
        await this.persistPendingPmc(
          tx,
          args.request,
          pmcRecomputeFrom,
          args.pmcRecomputeTo,
        );
      }
      return {
        revision: await this.revisionIn(tx, args.lease.userId),
        loadChanged: pmcChanged,
        pmcRecomputeFrom,
      };
    });
  }

  private async commitSnapshotOnly(args: {
    activity: MetricsActivityInput;
    resolved: Awaited<
      ReturnType<ActivityFitnessContextResolverService['resolve']>
    >;
    expectedRevision: bigint;
    lease: ActivityAnalysisLeaseHandle;
    request: ChronologicalReplayRequest;
    pmcRecomputeTo: Date;
  }) {
    return this.withReplayTransaction(async (tx) => {
      await lockFitnessUser(tx, args.lease.userId);
      await this.leases.assertOwned(tx, args.lease);
      await this.assertSourceJobOwned(tx, args.request);
      await this.assertRevision(tx, args.lease.userId, args.expectedRevision);
      await this.metrics.commitResolvedSnapshot({
        activity: args.activity,
        userId: args.lease.userId,
        resolvedContext: args.resolved,
        tx,
      });
      let pmcRecomputeFrom: Date | null = null;
      if (args.activity.processingStatus !== 'READY') {
        await tx.activity.update({
          where: { id: args.activity.id },
          data: {
            processingStatus: 'READY',
            processingUpdatedAt: new Date(),
            readyAt: new Date(),
          },
        });
        const snapshot =
          await tx.activityFitnessMetricsSnapshot.findUniqueOrThrow({
            where: { activityId: args.activity.id },
            select: { pmcLocalDate: true },
          });
        pmcRecomputeFrom = snapshot.pmcLocalDate
          ? localDateKeyToUtcDate(snapshot.pmcLocalDate)
          : args.activity.startTime;
        await this.persistPendingPmc(
          tx,
          args.request,
          pmcRecomputeFrom,
          args.pmcRecomputeTo,
        );
      }
      return {
        revision: await this.revisionIn(tx, args.lease.userId),
        pmcRecomputeFrom,
      };
    });
  }

  private async commitProjections(args: {
    request: ChronologicalReplayRequest;
    runId: string;
    projections: TimelineFitnessProjection[];
    estimatedOnly: TimelineFitnessProjection[];
    expectedRevision: bigint;
    lease: ActivityAnalysisLeaseHandle;
    replayTo: Date;
    skipProjectionWrite?: boolean;
    nextCheckpoint: ChronologicalReplayResult['nextCheckpoint'];
    pmcRecomputeFrom: Date | null;
    pmcRecomputeTo: Date;
    pageStats: {
      processedActivities: number;
      highFrequencyReads: number;
      fingerprintHits: number;
    };
  }) {
    return this.withReplayTransaction(async (tx) => {
      await lockFitnessUser(tx, args.request.userId);
      await this.leases.assertOwned(tx, args.lease);
      await this.assertRevision(tx, args.request.userId, args.expectedRevision);
      const hasValidProjectionRange =
        Number.isFinite(args.request.effectiveFrom.getTime()) &&
        Number.isFinite(args.replayTo.getTime()) &&
        args.replayTo >= args.request.effectiveFrom;
      const shouldWriteProjections =
        !args.skipProjectionWrite &&
        (hasValidProjectionRange ||
          args.projections.length > 0 ||
          args.estimatedOnly.length > 0);
      if (shouldWriteProjections) {
        const allBatchItems = [...args.projections, ...args.estimatedOnly];
        const validationCache =
          allBatchItems.length > 0 &&
          typeof this.users.loadTimelineProjectionValidationCache === 'function'
            ? await this.users.loadTimelineProjectionValidationCache(tx, {
                userId: args.request.userId,
                replaceFrom: args.request.effectiveFrom,
                upperBound: allBatchItems.reduce(
                  (max, item) =>
                    item.effectiveAt > max ? item.effectiveAt : max,
                  allBatchItems[0].effectiveAt,
                ),
              })
            : undefined;
        await this.users.applyTimelineProjectionBatch(
          {
            userId: args.request.userId,
            projectionRunId: args.runId,
            replacementReason: args.request.dataRepair
              ? 'DATA_REPAIR_REPLAY'
              : 'CHRONOLOGICAL_REPLAY',
            replaceFrom: args.request.effectiveFrom,
            replaceTo: args.replayTo,
            scopes: this.projectionScopes(),
            projections: args.projections,
            ...(validationCache ? { validationCache } : {}),
          },
          tx,
        );
        await this.users.saveTimelineEstimatesBatch(
          {
            userId: args.request.userId,
            projectionRunId: args.runId,
            replacementReason: args.request.dataRepair
              ? 'DATA_REPAIR_REPLAY'
              : 'CHRONOLOGICAL_REPLAY',
            replaceFrom: args.request.effectiveFrom,
            replaceTo: args.replayTo,
            scopes: this.projectionScopes(),
            projections: args.estimatedOnly,
            ...(validationCache ? { validationCache } : {}),
          },
          tx,
        );
      } else if (!args.skipProjectionWrite && !hasValidProjectionRange) {
        this.logger.warn(
          `[activity-replay] Skipping empty timeline projection batch for inverted range ${JSON.stringify(
            {
              userId: args.request.userId,
              sourceJobType: args.request.sourceJobType,
              sourceJobId: args.request.sourceJobId,
              replaceFrom: Number.isFinite(args.request.effectiveFrom.getTime())
                ? args.request.effectiveFrom.toISOString()
                : 'INVALID_DATE',
              replaceTo: Number.isFinite(args.replayTo.getTime())
                ? args.replayTo.toISOString()
                : 'INVALID_DATE',
            },
          )}`,
        );
      }
      // Persist both the bounded-page cursor and pending PMC work in the same
      // transaction as activity loads/projections. A crash may repeat PMC,
      // which is idempotent, but can no longer lose the invalidation window.
      const currentCheckpoint = await this.readSourceCheckpoint(
        tx,
        args.request,
      );
      const currentWindow = pendingPmcWindow(currentCheckpoint);
      const checkpoint = withoutPendingPmc(currentCheckpoint);
      const pageStats = replayCheckpointRecord(checkpoint.pageStats);
      const pageKey = Number.isFinite(args.request.effectiveFrom.getTime())
        ? args.request.afterActivityId != null
          ? `${args.request.effectiveFrom.toISOString()}#${args.request.afterActivityId}`
          : args.request.effectiveFrom.toISOString()
        : 'invalid-effective-from';
      pageStats[pageKey] = args.pageStats;
      checkpoint.pageStats = pageStats;
      delete checkpoint.nextEffectiveFrom;
      delete checkpoint.lastActivityId;
      delete checkpoint.afterActivityId;
      delete checkpoint.replayTo;
      delete checkpoint.completedAt;
      delete checkpoint.runId;
      // Clear per-page evidence drift deferral budget once forward progress commits.
      delete checkpoint.evidenceDriftDeferrals;
      Object.assign(
        checkpoint,
        args.nextCheckpoint ?? {
          schemaVersion: 1,
          completedAt: new Date().toISOString(),
          runId: args.runId,
        },
      );
      const pendingFrom = [currentWindow?.startDate, args.pmcRecomputeFrom]
        .filter((value): value is Date => value != null)
        .sort((left, right) => left.getTime() - right.getTime())[0];
      if (pendingFrom) {
        const pendingTo = [
          currentWindow?.endDate,
          args.pmcRecomputeTo,
          pendingFrom,
        ]
          .filter((value): value is Date => value != null)
          .sort((left, right) => right.getTime() - left.getTime())[0];
        checkpoint.pendingPmcRecomputeFrom = pendingFrom.toISOString();
        checkpoint.pendingPmcRecomputeTo = pendingTo.toISOString();
      }
      await this.writeSourceCheckpoint(tx, args.request, checkpoint);
      return this.revisionIn(tx, args.request.userId);
    });
  }

  private async drainPendingPmcInvalidation(
    request: ChronologicalReplayRequest,
    lease: ActivityAnalysisLeaseHandle,
  ) {
    const checkpoint = await this.readSourceCheckpoint(this.prisma, request);
    const pending = pendingPmcWindow(checkpoint);
    if (!pending) return;

    await emitPmcInvalidate(this.events, request.userId, pending, {
      suppressAthleteStateReassessment:
        request.suppressAthleteStateReassessment === true,
    });
    await this.withReplayTransaction(async (tx) => {
      await lockFitnessUser(tx, request.userId);
      await this.leases.assertOwned(tx, lease);
      const latest = await this.readSourceCheckpoint(tx, request);
      const latestPending = pendingPmcWindow(latest);
      if (
        latestPending?.startDate.getTime() !== pending.startDate.getTime() ||
        latestPending.endDate.getTime() !== pending.endDate.getTime()
      ) {
        return;
      }
      await this.writeSourceCheckpoint(tx, request, withoutPendingPmc(latest));
    });
  }

  private async persistPendingPmc(
    tx: Prisma.TransactionClient,
    request: ChronologicalReplayRequest,
    startDate: Date,
    endDate: Date,
  ) {
    const current = await this.readSourceCheckpoint(tx, request);
    const currentWindow = pendingPmcWindow(current);
    const checkpoint = replayCheckpointRecord(current);
    checkpoint.schemaVersion = 1;
    const nextFrom =
      currentWindow && currentWindow.startDate < startDate
        ? currentWindow.startDate
        : startDate;
    const nextTo = [currentWindow?.endDate, endDate, nextFrom]
      .filter((value): value is Date => value != null)
      .sort((left, right) => right.getTime() - left.getTime())[0];
    checkpoint.pendingPmcRecomputeFrom = nextFrom.toISOString();
    checkpoint.pendingPmcRecomputeTo = nextTo.toISOString();
    await this.writeSourceCheckpoint(tx, request, checkpoint);
  }

  private async readSourceCheckpoint(
    client: PrismaService | Prisma.TransactionClient,
    request: ChronologicalReplayRequest,
  ) {
    if (request.sourceJobType === 'ACTIVITY_RECOMPUTE') {
      const row = await client.activityRecomputeJob.findUnique({
        where: { id: request.sourceJobId },
        select: { replayCheckpoint: true },
      });
      return row?.replayCheckpoint ?? null;
    }
    const row = await this.importJobs.postProcessJobs(client).findUnique({
      where: { id: request.sourceJobId },
      select: { replayCheckpoint: true },
    });
    return row?.replayCheckpoint ?? null;
  }

  private async writeSourceCheckpoint(
    tx: Prisma.TransactionClient,
    request: ChronologicalReplayRequest,
    replayCheckpoint: ReplayCheckpointRecord,
  ) {
    const where = {
      id: request.sourceJobId,
      userId: request.userId,
      status: 'RUNNING' as const,
      ...(request.sourceLockToken
        ? { lockToken: request.sourceLockToken }
        : {}),
    };
    const result =
      request.sourceJobType === 'ACTIVITY_RECOMPUTE'
        ? await tx.activityRecomputeJob.updateMany({
            where,
            data: { replayCheckpoint },
          })
        : await this.importJobs.postProcessJobs(tx).updateMany({
            where,
            data: { replayCheckpoint },
          });
    if (result.count !== 1) {
      throw new Error('ACTIVITY_REPLAY_SOURCE_JOB_FENCED');
    }
  }

  /**
   * A user analysis lease prevents concurrent replay for one user, while the
   * source job token fences worker ownership. Both must still be valid in the
   * same transaction that commits activity-derived state; otherwise an old
   * worker could publish a result after its job lease was taken over.
   */
  private async assertSourceJobOwned(
    tx: Prisma.TransactionClient,
    request: ChronologicalReplayRequest,
  ) {
    const where = {
      id: request.sourceJobId,
      userId: request.userId,
      status: 'RUNNING' as const,
      ...(request.sourceLockToken
        ? { lockToken: request.sourceLockToken }
        : {}),
    };
    const row =
      request.sourceJobType === 'ACTIVITY_RECOMPUTE'
        ? await tx.activityRecomputeJob.findFirst({
            where,
            select: { id: true },
          })
        : await this.importJobs.postProcessJobs(tx).findFirst({
            where,
            select: { id: true },
          });
    if (!row) {
      throw new Error('ACTIVITY_REPLAY_SOURCE_JOB_FENCED');
    }
  }

  private projectionScopes() {
    return [
      ...[SportType.RUN, SportType.CYCLING].flatMap((sport) =>
        [
          UserFitnessMetricType.FTP,
          UserFitnessMetricType.CP,
          UserFitnessMetricType.W_PRIME,
          UserFitnessMetricType.P_MAX,
          UserFitnessMetricType.LTHR,
        ].map((type) => ({ type, sport })),
      ),
      ...[SportType.RUN, SportType.CYCLING, SportType.SWIM].flatMap((sport) =>
        [UserFitnessMetricType.CS].map((type) => ({ type, sport })),
      ),
      { type: UserFitnessMetricType.TP, sport: SportType.RUN },
      { type: UserFitnessMetricType.MAX_HR, sport: SportType.UNKNOWN },
      { type: UserFitnessMetricType.VO2_MAX, sport: SportType.UNKNOWN },
    ];
  }

  private async assertRevision(
    tx: Prisma.TransactionClient,
    userId: string,
    expected: bigint,
  ) {
    const row = await tx.fitnessEvidenceRevision.findUnique({
      where: { userId },
      select: { revision: true },
    });
    if ((row?.revision ?? BigInt(0)) !== expected) {
      throw new FitnessEvidenceRevisionDriftError();
    }
  }

  private async revisionIn(tx: Prisma.TransactionClient, userId: string) {
    const row = await tx.fitnessEvidenceRevision.findUniqueOrThrow({
      where: { userId },
      select: { revision: true },
    });
    return row.revision;
  }

  private async activityLoad(
    client: PrismaService | Prisma.TransactionClient,
    activityId: number,
    sources: LoadSourceKey[],
  ) {
    const activity = await client.activity.findUnique({
      where: { id: activityId },
      include: {
        coggan: true,
        trimp: true,
        bikeScore: true,
        govss: true,
        swimScore: true,
        activitySources: {
          where: { isActive: true, isPrimary: true },
          select: { metadata: true },
        },
      },
    });
    return activity
      ? this.loadReadout.loadReadoutForActivity(activity, sources)
      : { actualLoad: null, actualLoadSource: null };
  }

  private snapshotLoadSource(source: LoadSourceKey | null) {
    return toSnapshotActualLoadSource(source);
  }
}
