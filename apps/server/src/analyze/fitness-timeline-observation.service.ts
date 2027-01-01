import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  MetricSource,
  PeakType,
  Prisma,
  ScaleType,
  SportType,
  UserFitnessMetricType,
  type UserAnalysisConfigVersion,
} from '@prisma/client';
import {
  permitsMeasuredPowerFitness,
  resolveMeasuredPowerEvidence,
} from '@/training-load/measured-power-evidence';
import { calculateCp } from '@/algorithm/fitness-cp';
import {
  estimateCriticalSpeedFromPeaks,
  type CriticalSpeedPeakRow,
  type CriticalSpeedSport,
} from '@/algorithm/cs';
import { TimeDecayEstimator } from '@/algorithm/time-decay';
import { selectLthrEstimate } from '@/algorithm/lthr-observation';
import {
  AUTO_MAX_HR_CEILING,
  validateFitnessMetricCandidate,
} from '@/api/user/fitness-metric-validator';
import { PrismaService } from '@/prisma/prisma.service';
import {
  fitnessTimelineFingerprint,
  FITNESS_TIMELINE_WINDOWS_DAYS,
  resolveActivityEvidenceAt,
  type FitnessTimelineObservation,
} from '@/algorithm/fitness-timeline';
import {
  computeCorroboratingHrPeakByActivity,
  getPowerModelRejectionReason,
  isEligibleAutoTpCandidate,
  isEnduranceSportForMaxHr,
  isPlausibleMaxHrPeak,
  loadCorroboratingHrPeakByActivity,
  loadMeasuredPowerAllowedByActivity,
  MAX_HR_ENDURANCE_SPORTS,
  MAX_HR_MIN_BPM,
  MAX_HR_REQUIRED_SECONDS,
  MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE,
  resolveActivityVo2max,
} from './fitness-observation-policy';
import type { UserProfileResponse } from '@/api/user/user.interface';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';

export { MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE };

const PREPARED_PEAK_FLAT_SELECT =
  Prisma.validator<Prisma.ActivityPeakMetricSelect>()({
    activityId: true,
    sport: true,
    type: true,
    scaleType: true,
    scaleValue: true,
    value: true,
  });

const PREPARED_PEAK_SELECT =
  Prisma.validator<Prisma.ActivityPeakMetricSelect>()({
    ...PREPARED_PEAK_FLAT_SELECT,
    activity: {
      select: {
        sportType: true,
        sportDefinitionCode: true,
        startTime: true,
        endTime: true,
        timerTime: true,
        elapsedTime: true,
        avgHeartRate: true,
        sessionRpe: true,
      },
    },
  });

const PREPARED_ACTIVITY_EVIDENCE_SELECT =
  Prisma.validator<Prisma.ActivitySelect>()({
    id: true,
    sportType: true,
    sportDefinitionCode: true,
    startTime: true,
    endTime: true,
    timerTime: true,
    elapsedTime: true,
    avgHeartRate: true,
    sessionRpe: true,
    vo2max: true,
    fitnessMetricsSnapshot: {
      select: {
        resolutionVersion: true,
        resolvedVo2maxValue: true,
      },
    },
  });

type PreparedPeakActivityMeta = {
  sportType: SportType | null;
  sportDefinitionCode: string | null;
  startTime: Date | null;
  endTime: Date | null;
  timerTime: number | null;
  elapsedTime: number | null;
  avgHeartRate: number | null;
  sessionRpe: number | null;
};

type PreparedPeakRow = Prisma.ActivityPeakMetricGetPayload<{
  select: typeof PREPARED_PEAK_FLAT_SELECT;
}> & {
  activity: PreparedPeakActivityMeta;
};

const PREPARED_LTHR_SELECT =
  Prisma.validator<Prisma.ActivityLthrObservationSelect>()({
    id: true,
    activityId: true,
    userId: true,
    sport: true,
    candidateBpm: true,
    rawMeanBpm: true,
    windowStartSec: true,
    windowEndSec: true,
    measureStartSec: true,
    measureEndSec: true,
    fullCoverageRatio: true,
    tailCoverageRatio: true,
    maxGapSeconds: true,
    pausedSeconds: true,
    pauseEvidence: true,
    sampleSeconds: true,
    protocol: true,
    qualityTier: true,
    algorithmVersion: true,
    observedAt: true,
    calculatedAt: true,
  });

type PreparedLthrRow = Prisma.ActivityLthrObservationGetPayload<{
  select: typeof PREPARED_LTHR_SELECT;
}>;

const PREPARED_VO2_SELECT = Prisma.validator<Prisma.ActivitySelect>()({
  id: true,
  startTime: true,
  endTime: true,
  timerTime: true,
  elapsedTime: true,
  sportType: true,
  vo2max: true,
  fitnessMetricsSnapshot: {
    select: {
      resolutionVersion: true,
      resolvedVo2maxValue: true,
    },
  },
});

type PreparedVo2Row = Prisma.ActivityGetPayload<{
  select: typeof PREPARED_VO2_SELECT;
}> & {
  resolvedTimelineValue: number | null;
};

export type PreparedFitnessTimelineEvidence = {
  peakRows: PreparedPeakRow[];
  lthrRows: PreparedLthrRow[];
  vo2Rows: PreparedVo2Row[];
  peakRowsByActivity: Map<number, PreparedPeakRow[]>;
  lthrRowsByActivity: Map<number, PreparedLthrRow[]>;
  vo2RowsByActivity: Map<number, PreparedVo2Row[]>;
  measuredPowerAllowedByActivity: Map<number, boolean>;
  corroboratingHrPeakByActivity: Map<number, number>;
  cpFitCache: Map<string, ReturnType<typeof calculateCp>>;
  csFitCache: Map<string, ReturnType<typeof estimateCriticalSpeedFromPeaks>>;
  lthrFitCache: Map<string, ReturnType<typeof selectLthrEstimate>>;
  vo2MaxFitCache: Map<string, number | null>;
  activatedActivityIds: Set<number>;
  activePowerPeakRows: PreparedPeakRow[];
  activePowerPeakRowsBySport: Map<SportType, PreparedPeakRow[]>;
  activePacePeakRows: PreparedPeakRow[];
  activePacePeakRowsBySport: Map<SportType, PreparedPeakRow[]>;
  activeHrPeakRows: PreparedPeakRow[];
  activeLthrRows: PreparedFitnessTimelineEvidence['lthrRows'];
  activeVo2Rows: PreparedFitnessTimelineEvidence['vo2Rows'];
};

type ObservationCalculationArgs = {
  userId: string;
  effectiveAt: Date;
  eligibleActivityIds: readonly number[];
  profile: UserProfileResponse;
  currentMaxHr?: number | null;
  currentRestingHr?: number | null;
  prepared?: PreparedFitnessTimelineEvidence;
  eligibleActivityIdSet?: ReadonlySet<number>;
};

function eligible(args: ObservationCalculationArgs, activityId: number) {
  return (
    args.eligibleActivityIdSet?.has(activityId) ??
    args.eligibleActivityIds.includes(activityId)
  );
}

function groupByActivityId<T extends { activityId: number }>(rows: T[]) {
  const grouped = new Map<number, T[]>();
  for (const row of rows) {
    const bucket = grouped.get(row.activityId);
    if (bucket) bucket.push(row);
    else grouped.set(row.activityId, [row]);
  }
  return grouped;
}

function pushToSportBucket(
  buckets: Map<SportType, PreparedPeakRow[]>,
  row: PreparedPeakRow,
) {
  const bucket = buckets.get(row.sport);
  if (bucket) bucket.push(row);
  else buckets.set(row.sport, [row]);
}

function activatePreparedEvidence(
  prepared: PreparedFitnessTimelineEvidence,
  eligibleActivityIds: readonly number[],
) {
  for (const activityId of eligibleActivityIds) {
    if (prepared.activatedActivityIds.has(activityId)) continue;
    prepared.activatedActivityIds.add(activityId);
    for (const row of prepared.peakRowsByActivity.get(activityId) ?? []) {
      if (row.type === PeakType.power) {
        prepared.activePowerPeakRows.push(row);
        pushToSportBucket(prepared.activePowerPeakRowsBySport, row);
      } else if (row.type === PeakType.pace) {
        prepared.activePacePeakRows.push(row);
        pushToSportBucket(prepared.activePacePeakRowsBySport, row);
      } else if (row.type === PeakType.hr) {
        prepared.activeHrPeakRows.push(row);
      }
    }
    prepared.activeLthrRows.push(
      ...(prepared.lthrRowsByActivity.get(activityId) ?? []),
    );
    prepared.activeVo2Rows.push(
      ...(prepared.vo2RowsByActivity.get(activityId) ?? []),
    );
  }
}

const DAY_MS = 86_400_000;

function since(at: Date, days: number) {
  return new Date(at.getTime() - days * DAY_MS);
}

function maxDate(dates: Iterable<Date | null | undefined>): Date | null {
  let latest: Date | null = null;
  for (const candidate of dates) {
    if (!(candidate instanceof Date) || !Number.isFinite(candidate.getTime())) {
      continue;
    }
    if (!latest || candidate.getTime() > latest.getTime()) {
      latest = candidate;
    }
  }
  return latest;
}

function observation(args: {
  metric: FitnessTimelineObservation['metric'];
  sport: FitnessTimelineObservation['sport'];
  value: number;
  value2?: number | null;
  effectiveAt: Date;
  latestEvidenceAt?: Date | null;
  activityIds: number[];
  evidence: unknown;
}): FitnessTimelineObservation {
  return {
    metric: args.metric,
    sport: args.sport,
    value: args.value,
    value2: args.value2 ?? null,
    effectiveAt: args.effectiveAt,
    ...(args.latestEvidenceAt !== undefined
      ? { latestEvidenceAt: args.latestEvidenceAt }
      : {}),
    sourceActivityIds: [...new Set(args.activityIds)].sort((a, b) => a - b),
    evidenceFingerprint: fitnessTimelineFingerprint(args.evidence),
  };
}

@Injectable()
export class FitnessTimelineObservationService {
  private readonly logger = new Logger(FitnessTimelineObservationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly analysisConfigs: UserAnalysisConfigService,
  ) {}

  private async prepareVo2Rows(
    userId: string,
    activityIds: readonly number[],
    preloadedConfigVersions?: readonly UserAnalysisConfigVersion[],
  ): Promise<PreparedVo2Row[]> {
    if (activityIds.length === 0) return [];
    const [rows, configVersions] = await Promise.all([
      this.prisma.activity.findMany({
        where: {
          id: { in: [...activityIds] },
          sportType: SportType.RUN,
          vo2max: { isNot: null },
        },
        select: PREPARED_VO2_SELECT,
      }),
      preloadedConfigVersions
        ? Promise.resolve([...preloadedConfigVersions])
        : this.analysisConfigs.listVersions(userId, new Date()),
    ]);
    return rows.map((row) => {
      const historicalConfig =
        this.analysisConfigs.resolveFromVersionsOrDefault(
          configVersions,
          row.startTime,
        );
      const resolvedTimelineValue = resolveActivityVo2max(
        row,
        historicalConfig,
      );
      return { ...row, resolvedTimelineValue };
    });
  }

  private async loadMeasuredPowerAllowedByActivity(
    activityIds: readonly number[],
    batchSize = MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE,
  ): Promise<Map<number, boolean>> {
    return loadMeasuredPowerAllowedByActivity(
      this.prisma,
      activityIds,
      batchSize,
    );
  }

  /** 一次 Replay 只读一次事实表；后续 change point 计算只做内存窗口筛选。 */
  async prepare(
    userId: string,
    activityIds: readonly number[],
    options?: {
      analysisConfigVersions?: readonly UserAnalysisConfigVersion[];
      preloadedSourcesByActivity?: ReadonlyMap<
        number,
        ReadonlyArray<{ metadata?: unknown }>
      >;
    },
  ): Promise<PreparedFitnessTimelineEvidence> {
    const ids = [...new Set(activityIds)].filter(
      (id) => Number.isSafeInteger(id) && id > 0,
    );
    if (ids.length === 0) {
      return {
        peakRows: [],
        lthrRows: [],
        vo2Rows: [],
        peakRowsByActivity: new Map(),
        lthrRowsByActivity: new Map(),
        vo2RowsByActivity: new Map(),
        measuredPowerAllowedByActivity: new Map(),
        corroboratingHrPeakByActivity: new Map(),
        cpFitCache: new Map(),
        csFitCache: new Map(),
        lthrFitCache: new Map(),
        vo2MaxFitCache: new Map(),
        activatedActivityIds: new Set(),
        activePowerPeakRows: [],
        activePowerPeakRowsBySport: new Map(),
        activePacePeakRows: [],
        activePacePeakRowsBySport: new Map(),
        activeHrPeakRows: [],
        activeLthrRows: [],
        activeVo2Rows: [],
      };
    }
    const [flatPeakRows, lthrRows, activityRows, configVersions] =
      await Promise.all([
        this.prisma.activityPeakMetric.findMany({
          where: {
            activityId: { in: ids },
            type: { in: [PeakType.power, PeakType.pace, PeakType.hr] },
          },
          select: PREPARED_PEAK_FLAT_SELECT,
        }),
        this.prisma.activityLthrObservation.findMany({
          where: { userId, activityId: { in: ids } },
          select: PREPARED_LTHR_SELECT,
        }),
        this.prisma.activity.findMany({
          where: { id: { in: ids } },
          select: PREPARED_ACTIVITY_EVIDENCE_SELECT,
        }),
        options?.analysisConfigVersions
          ? Promise.resolve([...options.analysisConfigVersions])
          : this.analysisConfigs.listVersions(userId, new Date()),
      ]);
    const activityMetaById = new Map<number, PreparedPeakActivityMeta>();
    const vo2Rows: PreparedVo2Row[] = [];
    for (const activity of activityRows) {
      activityMetaById.set(activity.id, {
        sportType: activity.sportType ?? null,
        sportDefinitionCode: activity.sportDefinitionCode ?? null,
        startTime: activity.startTime ?? null,
        endTime: activity.endTime ?? null,
        timerTime: activity.timerTime ?? null,
        elapsedTime: activity.elapsedTime ?? null,
        avgHeartRate: activity.avgHeartRate ?? null,
        sessionRpe: activity.sessionRpe ?? null,
      });
      if (activity.sportType === SportType.RUN && activity.vo2max != null) {
        const historicalConfig =
          this.analysisConfigs.resolveFromVersionsOrDefault(
            configVersions,
            activity.startTime,
          );
        const resolvedTimelineValue = resolveActivityVo2max(
          activity,
          historicalConfig,
        );
        vo2Rows.push({ ...activity, resolvedTimelineValue });
      }
    }
    const emptyActivityMeta: PreparedPeakActivityMeta = {
      sportType: null,
      sportDefinitionCode: null,
      startTime: null,
      endTime: null,
      timerTime: null,
      elapsedTime: null,
      avgHeartRate: null,
      sessionRpe: null,
    };
    const peakRows: PreparedPeakRow[] = flatPeakRows.map((row) => {
      const legacyNested = (row as { activity?: PreparedPeakActivityMeta })
        .activity;
      const meta = activityMetaById.get(row.activityId);
      const resolvedMeta: PreparedPeakActivityMeta =
        meta && legacyNested == null
          ? meta
          : meta && (meta.startTime != null || meta.sportType != null)
            ? {
                sportType: meta.sportType ?? legacyNested?.sportType ?? null,
                sportDefinitionCode:
                  meta.sportDefinitionCode ??
                  legacyNested?.sportDefinitionCode ??
                  null,
                startTime: meta.startTime ?? legacyNested?.startTime ?? null,
                endTime: meta.endTime ?? legacyNested?.endTime ?? null,
                timerTime: meta.timerTime ?? legacyNested?.timerTime ?? null,
                elapsedTime:
                  meta.elapsedTime ?? legacyNested?.elapsedTime ?? null,
                avgHeartRate:
                  meta.avgHeartRate ?? legacyNested?.avgHeartRate ?? null,
                sessionRpe: meta.sessionRpe ?? legacyNested?.sessionRpe ?? null,
              }
            : (legacyNested ?? emptyActivityMeta);
      return {
        activityId: row.activityId,
        sport: row.sport,
        type: row.type,
        scaleType: row.scaleType,
        scaleValue: row.scaleValue,
        value: row.value,
        activity: resolvedMeta,
      };
    });
    const powerPeakActivityIds: number[] = [];
    const seenPowerActivityIds = new Set<number>();
    for (const row of peakRows) {
      if (
        row.type === PeakType.power &&
        !seenPowerActivityIds.has(row.activityId)
      ) {
        seenPowerActivityIds.add(row.activityId);
        powerPeakActivityIds.push(row.activityId);
      }
    }
    const measuredPowerAllowedByActivity = new Map<number, boolean>();
    const unpreloadedPowerActivityIds: number[] = [];
    for (const activityId of powerPeakActivityIds) {
      if (options?.preloadedSourcesByActivity?.has(activityId)) {
        measuredPowerAllowedByActivity.set(
          activityId,
          permitsMeasuredPowerFitness(
            resolveMeasuredPowerEvidence(
              options.preloadedSourcesByActivity.get(activityId),
            ),
          ),
        );
      } else {
        unpreloadedPowerActivityIds.push(activityId);
      }
    }
    if (unpreloadedPowerActivityIds.length > 0) {
      const queried = await this.loadMeasuredPowerAllowedByActivity(
        unpreloadedPowerActivityIds,
      );
      for (const [activityId, allowed] of queried.entries()) {
        measuredPowerAllowedByActivity.set(activityId, allowed);
      }
    }
    return {
      peakRows,
      lthrRows,
      vo2Rows,
      peakRowsByActivity: groupByActivityId(peakRows),
      lthrRowsByActivity: groupByActivityId(lthrRows),
      vo2RowsByActivity: new Map(
        vo2Rows.map((row) => [row.id, [row]] as const),
      ),
      measuredPowerAllowedByActivity,
      corroboratingHrPeakByActivity:
        computeCorroboratingHrPeakByActivity(peakRows),
      cpFitCache: new Map(),
      csFitCache: new Map(),
      lthrFitCache: new Map(),
      vo2MaxFitCache: new Map(),
      activatedActivityIds: new Set(),
      activePowerPeakRows: [],
      activePowerPeakRowsBySport: new Map(),
      activePacePeakRows: [],
      activePacePeakRowsBySport: new Map(),
      activeHrPeakRows: [],
      activeLthrRows: [],
      activeVo2Rows: [],
    };
  }

  /**
   * HEAVY may replace an activity's VO2 candidates and frozen snapshot after
   * the replay-wide evidence preload. Refresh only those activities before
   * their end event publishes observations; all other evidence remains a
   * single bounded preload.
   */
  async refreshPreparedVo2Rows(
    prepared: PreparedFitnessTimelineEvidence,
    userId: string,
    activityIds: readonly number[],
    preloadedConfigVersions?: readonly UserAnalysisConfigVersion[],
  ) {
    const ids = [...new Set(activityIds)].filter(
      (id) => Number.isSafeInteger(id) && id > 0,
    );
    if (ids.length === 0) return;
    const replacements = await this.prepareVo2Rows(
      userId,
      ids,
      preloadedConfigVersions,
    );
    const replacementIds = new Set(ids);
    prepared.vo2Rows = [
      ...prepared.vo2Rows.filter((row) => !replacementIds.has(row.id)),
      ...replacements,
    ];
    for (const id of ids) {
      const rows = replacements.filter((row) => row.id === id);
      if (rows.length > 0) prepared.vo2RowsByActivity.set(id, rows);
      else prepared.vo2RowsByActivity.delete(id);
    }
    prepared.activeVo2Rows = [
      ...prepared.activeVo2Rows.filter((row) => !replacementIds.has(row.id)),
      ...replacements.filter((row) =>
        prepared.activatedActivityIds.has(row.id),
      ),
    ];
  }

  async calculate(
    args: ObservationCalculationArgs,
  ): Promise<FitnessTimelineObservation[]> {
    if (args.eligibleActivityIds.length === 0) return [];
    const preparedArgs: ObservationCalculationArgs = {
      ...args,
      eligibleActivityIdSet: new Set(args.eligibleActivityIds),
    };
    if (preparedArgs.prepared) {
      activatePreparedEvidence(
        preparedArgs.prepared,
        preparedArgs.eligibleActivityIds,
      );
    }
    const [power, pace, maxHr, lthr, vo2Max] = await Promise.all([
      this.powerModel(preparedArgs),
      this.paceModels(preparedArgs),
      this.maxHeartRate(preparedArgs),
      this.lthr(preparedArgs),
      this.vo2Max(preparedArgs),
    ]);
    return [...power, ...pace, ...maxHr, ...lthr, ...vo2Max];
  }

  private async powerModel(args: ObservationCalculationArgs) {
    const powerWindowStart = since(
      args.effectiveAt,
      FITNESS_TIMELINE_WINDOWS_DAYS.POWER_MODEL,
    );
    const unPreparedRows = args.prepared
      ? null
      : await this.prisma.activityPeakMetric.findMany({
          where: {
            activityId: { in: [...args.eligibleActivityIds] },
            type: PeakType.power,
            scaleType: ScaleType.TIME,
            activity: {
              startTime: {
                gte: powerWindowStart,
                lte: args.effectiveAt,
              },
            },
          },
          select: PREPARED_PEAK_SELECT,
        });
    const measuredPowerAllowedByActivity = args.prepared
      ? args.prepared.measuredPowerAllowedByActivity
      : await this.loadMeasuredPowerAllowedByActivity(
          (unPreparedRows ?? []).map((row) => row.activityId),
        );
    const out: FitnessTimelineObservation[] = [];
    for (const sport of [SportType.RUN, SportType.CYCLING]) {
      const sportRows = args.prepared
        ? (args.prepared.activePowerPeakRowsBySport.get(sport) ?? [])
        : (unPreparedRows ?? []);
      const best = new Map<
        number,
        { value: number; activityId: number; evidenceAt: Date | null }
      >();
      const skippedActivityIds = new Set<number>();
      for (const row of sportRows) {
        if (
          row.sport !== sport ||
          row.scaleType !== ScaleType.TIME ||
          row.value == null ||
          row.value <= 0
        ) {
          continue;
        }
        if (
          args.prepared &&
          (!eligible(args, row.activityId) ||
            row.activity.startTime == null ||
            row.activity.startTime < powerWindowStart ||
            row.activity.startTime > args.effectiveAt)
        ) {
          continue;
        }
        if (!measuredPowerAllowedByActivity.get(row.activityId)) {
          skippedActivityIds.add(row.activityId);
          continue;
        }
        const current = best.get(row.scaleValue);
        if (!current || row.value > current.value) {
          best.set(row.scaleValue, {
            value: row.value,
            activityId: row.activityId,
            evidenceAt: resolveActivityEvidenceAt(row.activity),
          });
        }
      }
      if (best.size <= 4) {
        if (skippedActivityIds.size > 0) {
          const ids = [...skippedActivityIds];
          this.logger.log(
            `[CP] 功率模型忽略缺少可靠实测功率的活动：用户=${args.userId}，运动=${sport}，活动=${ids.slice(0, 8).join(',')}，数量=${ids.length}，原因=no_reliable_measured_power`,
          );
        }
        continue;
      }
      const points = [...best.entries()]
        .map(([seconds, row]) => ({ seconds, value: row.value }))
        .sort((left, right) => left.seconds - right.seconds);
      let result: ReturnType<typeof calculateCp>;
      if (args.prepared) {
        const cacheKey = points
          .map((point) => `${point.seconds}:${point.value}`)
          .join(',');
        const cached = args.prepared.cpFitCache.get(cacheKey);
        if (cached) {
          result = cached;
        } else {
          result = calculateCp(points);
          args.prepared.cpFitCache.set(cacheKey, result);
        }
      } else {
        result = calculateCp(points);
      }
      if (!result.valid || !(result.cp > 0) || !(result.ftp > 0)) {
        if (result.reason === 'NON_CONVERGENCE') {
          this.logger.debug(
            `[CP] Skipping non-convergent ecp2 fit userId=${args.userId} sport=${sport} points=${points.length} iterations=${result.iterations ?? 'unknown'}`,
          );
        }
        continue;
      }
      const rejection = this.powerModelRejection(sport, {
        cp: result.cp,
        ftp: result.ftp,
        wPrime: result.wPrime,
        pMax: result.pMax,
      });
      if (rejection) {
        this.logger.warn(
          `[CP] 拒绝不自洽的功率模型结果：用户=${args.userId}, 运动=${sport}, CP=${result.cp}, FTP=${result.ftp}, Pmax=${result.pMax}, W'=${result.wPrime}, 原因=${rejection}`,
        );
        continue;
      }
      const activityIds = [...best.values()].map((row) => row.activityId);
      const latestEvidenceAt = maxDate(
        [...best.values()].map((row) => row.evidenceAt),
      );
      const evidence = {
        method: 'CP_MODEL',
        windowDays: FITNESS_TIMELINE_WINDOWS_DAYS.POWER_MODEL,
        sport,
        points,
        activityIds,
      };
      out.push(
        observation({
          metric: 'CP',
          sport,
          value: result.cp,
          value2: result.wPrime,
          effectiveAt: args.effectiveAt,
          latestEvidenceAt,
          activityIds,
          evidence,
        }),
        observation({
          metric: 'FTP',
          sport,
          value: result.ftp,
          effectiveAt: args.effectiveAt,
          latestEvidenceAt,
          activityIds,
          evidence,
        }),
      );
      if (result.wPrime && result.wPrime > 0) {
        out.push(
          observation({
            metric: 'W_PRIME',
            sport,
            value: result.wPrime,
            effectiveAt: args.effectiveAt,
            latestEvidenceAt,
            activityIds,
            evidence,
          }),
        );
      }
      if (result.pMax && result.pMax > 0) {
        out.push(
          observation({
            metric: 'P_MAX',
            sport,
            value: result.pMax,
            effectiveAt: args.effectiveAt,
            latestEvidenceAt,
            activityIds,
            evidence,
          }),
        );
      }
    }
    return out;
  }

  /** 与 recalculateUserCPAndFTP 相同：任一 CP/FTP/W′/Pmax 不成立则整组不发布。 */
  private powerModelRejection(
    sport: SportType,
    model: {
      cp: number;
      ftp: number;
      wPrime?: number | null;
      pMax?: number | null;
    },
  ): string | null {
    return getPowerModelRejectionReason(sport, model);
  }

  private async paceModels(args: ObservationCalculationArgs) {
    const thresholdPaceStart = since(
      args.effectiveAt,
      FITNESS_TIMELINE_WINDOWS_DAYS.THRESHOLD_PACE,
    );
    const unPreparedRows = args.prepared
      ? null
      : await this.prisma.activityPeakMetric.findMany({
          where: {
            activityId: { in: [...args.eligibleActivityIds] },
            type: PeakType.pace,
            scaleType: { in: [ScaleType.DISTANCE, ScaleType.TIME] },
            activity: {
              startTime: {
                gte: thresholdPaceStart,
                lte: args.effectiveAt,
              },
            },
          },
          select: PREPARED_PEAK_SELECT,
        });
    const out: FitnessTimelineObservation[] = [];
    for (const sport of [
      SportType.RUN,
      SportType.CYCLING,
      SportType.SWIM,
    ] as const) {
      const sportRows = args.prepared
        ? (args.prepared.activePacePeakRowsBySport.get(sport) ?? [])
        : (unPreparedRows ?? []);
      const thresholdBest = new Map<
        number,
        {
          value: number;
          activityId: number;
          startTime: Date | null;
          evidenceAt: Date | null;
        }
      >();
      const evidenceByActivityId = new Map<number, Date | null>();
      const csPeaks: CriticalSpeedPeakRow[] = [];
      const csCutoff = since(
        args.effectiveAt,
        FITNESS_TIMELINE_WINDOWS_DAYS.CRITICAL_SPEED,
      );
      for (const row of sportRows) {
        if (
          row.sport !== sport ||
          (row.scaleType !== ScaleType.DISTANCE &&
            row.scaleType !== ScaleType.TIME) ||
          row.value == null ||
          row.value <= 0
        ) {
          continue;
        }
        if (
          args.prepared &&
          (!eligible(args, row.activityId) ||
            row.activity.startTime == null ||
            row.activity.startTime < thresholdPaceStart ||
            row.activity.startTime > args.effectiveAt)
        ) {
          continue;
        }
        if (
          sport === SportType.RUN &&
          ['WALKING', 'HIKING'].includes(
            (row.activity.sportDefinitionCode ?? '').toUpperCase(),
          )
        ) {
          continue;
        }
        const activityEvidenceAt = resolveActivityEvidenceAt(row.activity);
        if (activityEvidenceAt) {
          evidenceByActivityId.set(row.activityId, activityEvidenceAt);
        }
        if (row.scaleType === ScaleType.DISTANCE) {
          const isAutoTpAllowed =
            sport !== SportType.RUN ||
            row.scaleValue !== 5000 ||
            isEligibleAutoTpCandidate({
              sportDefinitionCode: row.activity.sportDefinitionCode,
              avgHeartRate: row.activity.avgHeartRate,
              sessionRpe: row.activity.sessionRpe,
              maxHr: args.currentMaxHr,
              lthr: args.profile?.lthr ?? null,
            });
          if (isAutoTpAllowed) {
            const candidate = {
              value: row.value,
              activityId: row.activityId,
              startTime: row.activity.startTime,
              evidenceAt: activityEvidenceAt,
            };
            const current = thresholdBest.get(row.scaleValue);
            if (!current || row.value > current.value) {
              thresholdBest.set(row.scaleValue, candidate);
            }
          }
        }
        if (row.activity.startTime && row.activity.startTime >= csCutoff) {
          csPeaks.push({
            activityId: row.activityId,
            scaleType: row.scaleType === ScaleType.TIME ? 'TIME' : 'DISTANCE',
            scaleValue: row.scaleValue,
            speedMps: row.value,
          });
        }
      }

      let estimate: ReturnType<typeof estimateCriticalSpeedFromPeaks>;
      if (args.prepared && csPeaks.length > 0) {
        const csHash = createHash('sha256');
        csHash.update(String(sport));
        for (const peak of csPeaks) {
          csHash.update(
            `|${peak.activityId}:${peak.scaleType}:${peak.scaleValue}:${peak.speedMps}`,
          );
        }
        const csCacheKey = csHash.digest('hex');
        const cached = args.prepared.csFitCache.get(csCacheKey);
        if (cached) {
          estimate = cached;
        } else {
          estimate = estimateCriticalSpeedFromPeaks({
            sport: sport as CriticalSpeedSport,
            peaks: csPeaks,
          });
          args.prepared.csFitCache.set(csCacheKey, estimate);
        }
      } else {
        estimate = estimateCriticalSpeedFromPeaks({
          sport: sport as CriticalSpeedSport,
          peaks: csPeaks,
        });
      }
      if (estimate.ok) {
        const validation = validateFitnessMetricCandidate({
          type: UserFitnessMetricType.CS,
          value: estimate.cs,
          value2: estimate.dPrimeM,
          sport,
          source: MetricSource.ESTIMATED,
        });
        if (validation.valid) {
          const csActivityIds = estimate.points.map((point) =>
            Number(point.activityId),
          );
          out.push(
            observation({
              metric: 'CS',
              sport,
              value: estimate.cs,
              value2: estimate.dPrimeM,
              effectiveAt: args.effectiveAt,
              latestEvidenceAt: maxDate(
                csActivityIds.map((id) => evidenceByActivityId.get(id)),
              ),
              activityIds: csActivityIds,
              evidence: {
                method: 'CRITICAL_SPEED',
                model: 'UPPER_ENVELOPE_V3',
                windowDays: FITNESS_TIMELINE_WINDOWS_DAYS.CRITICAL_SPEED,
                sport,
                acts90d: estimate.acts90d,
                relRmse: estimate.relRmse,
                r2: estimate.r2,
                candidates: estimate.points,
              },
            }),
          );
        } else {
          const reason = 'reason' in validation ? validation.reason : 'invalid';
          this.logger.debug(
            JSON.stringify({
              event: 'cs_observation_rejected',
              caller: 'paceModels',
              sportType: sport,
              reasonCode: reason,
              cs: estimate.cs,
              dPrimeM: estimate.dPrimeM,
              acts90d: estimate.acts90d,
              candidateCount: estimate.candidateCount,
            }),
          );
        }
      } else if (csPeaks.length > 0) {
        this.logger.debug(
          JSON.stringify({
            event: 'cs_estimation_skipped',
            caller: 'paceModels',
            sportType: sport,
            reasonCode: estimate.reasonCode,
            acts90d: estimate.acts90d,
            candidateCount: estimate.candidateCount,
            frontierCount: estimate.frontierCount,
            spikeFilteredActivities: estimate.spikeFilteredActivities,
            aerobicAnchorFilteredPoints: estimate.aerobicAnchorFilteredPoints,
          }),
        );
      }
      if (sport === SportType.RUN) {
        const best5k = thresholdBest.get(5000);
        if (best5k?.value && best5k.value <= 12) {
          const paceSecPerKm = 1000 / best5k.value + 20;
          out.push(
            observation({
              metric: 'TP',
              sport,
              value: 1000 / paceSecPerKm,
              value2: paceSecPerKm,
              effectiveAt: args.effectiveAt,
              latestEvidenceAt: best5k.evidenceAt,
              activityIds: [best5k.activityId],
              evidence: {
                method: 'FIVE_K_OFFSET',
                windowDays: FITNESS_TIMELINE_WINDOWS_DAYS.THRESHOLD_PACE,
                activityId: best5k.activityId,
                speedMps: best5k.value,
                offsetSecPerKm: 20,
              },
            }),
          );
        }
      }
    }
    return out;
  }

  private async maxHeartRate(args: ObservationCalculationArgs) {
    // Always require at least a 5-second sustained peak within a 24-month
    // rolling window so 1-second spikes and decade-old peaks cannot lock MAX_HR.
    const requiredSeconds = MAX_HR_REQUIRED_SECONDS;
    const windowStart = since(
      args.effectiveAt,
      FITNESS_TIMELINE_WINDOWS_DAYS.MAX_HR_ROLLING,
    );
    const inRollingWindow = (startTime: Date | null | undefined) =>
      !startTime || (startTime >= windowStart && startTime <= args.effectiveAt);

    const findBestPreparedHrPeak = (requireExactSeconds: boolean) => {
      if (!args.prepared) return undefined;
      let best: PreparedPeakRow | undefined;
      for (const row of args.prepared.activeHrPeakRows) {
        if (row.scaleType !== ScaleType.TIME) continue;
        if (
          requireExactSeconds
            ? row.scaleValue !== requiredSeconds
            : row.scaleValue < requiredSeconds
        ) {
          continue;
        }
        if (
          !eligible(args, row.activityId) ||
          !inRollingWindow(row.activity.startTime) ||
          !isEnduranceSportForMaxHr(row.activity.sportType) ||
          !isPlausibleMaxHrPeak(
            row.value,
            row.activity.avgHeartRate,
            args.prepared.corroboratingHrPeakByActivity.get(row.activityId) ??
              null,
          )
        ) {
          continue;
        }
        if (!best) {
          best = row;
          continue;
        }
        const valueDiff = (row.value ?? 0) - (best.value ?? 0);
        if (valueDiff > 0) {
          best = row;
        } else if (valueDiff === 0) {
          if (
            requireExactSeconds
              ? row.activityId < best.activityId
              : row.scaleValue > best.scaleValue
          ) {
            best = row;
          }
        }
      }
      return best;
    };

    const queryUnpreparedHrPeak = async (requireExactSeconds: boolean) => {
      const candidates = await this.prisma.activityPeakMetric.findMany({
        where: {
          activityId: { in: [...args.eligibleActivityIds] },
          type: PeakType.hr,
          scaleType: ScaleType.TIME,
          scaleValue: requireExactSeconds
            ? requiredSeconds
            : { gte: requiredSeconds },
          value: { gte: MAX_HR_MIN_BPM, lte: AUTO_MAX_HR_CEILING },
          activity: {
            sportType: {
              in: [...MAX_HR_ENDURANCE_SPORTS],
            },
            startTime: { gte: windowStart, lte: args.effectiveAt },
          },
        },
        orderBy: requireExactSeconds
          ? [{ value: 'desc' }, { activityId: 'asc' }]
          : [{ value: 'desc' }, { scaleValue: 'desc' }],
        select: {
          activityId: true,
          scaleValue: true,
          value: true,
          activity: {
            select: {
              avgHeartRate: true,
              startTime: true,
              endTime: true,
              timerTime: true,
              elapsedTime: true,
            },
          },
        },
      });
      if (candidates.length === 0) return undefined;
      const corroboratingByActivity = await loadCorroboratingHrPeakByActivity(
        this.prisma,
        candidates.map((row) => row.activityId),
      );
      return candidates.find((row) =>
        isPlausibleMaxHrPeak(
          row.value,
          row.activity?.avgHeartRate,
          corroboratingByActivity.get(row.activityId) ?? null,
        ),
      );
    };

    let peak = args.prepared
      ? findBestPreparedHrPeak(true)
      : await queryUnpreparedHrPeak(true);
    if (!peak && args.currentMaxHr) {
      peak = args.prepared
        ? findBestPreparedHrPeak(false)
        : await queryUnpreparedHrPeak(false);
    }
    if (!peak?.value || peak.value <= (args.currentMaxHr ?? 0)) return [];
    return [
      observation({
        metric: 'MAX_HR',
        sport: SportType.UNKNOWN,
        value: Math.round(peak.value),
        effectiveAt: args.effectiveAt,
        latestEvidenceAt: resolveActivityEvidenceAt(peak.activity),
        activityIds: [peak.activityId],
        evidence: {
          method: 'OBSERVED_ACTIVITY_PEAK',
          activityId: peak.activityId,
          windowSeconds: peak.scaleValue,
          value: peak.value,
        },
      }),
    ];
  }

  private async lthr(args: ObservationCalculationArgs) {
    const rows = args.prepared
      ? args.prepared.activeLthrRows
          .filter(
            (row) =>
              eligible(args, row.activityId) &&
              row.observedAt >=
                since(
                  args.effectiveAt,
                  FITNESS_TIMELINE_WINDOWS_DAYS.LTHR_AGGREGATION,
                ) &&
              row.observedAt <= args.effectiveAt,
          )
          .sort(
            (left, right) =>
              right.observedAt.getTime() - left.observedAt.getTime() ||
              right.algorithmVersion - left.algorithmVersion,
          )
      : await this.prisma.activityLthrObservation.findMany({
          where: {
            userId: args.userId,
            activityId: { in: [...args.eligibleActivityIds] },
            observedAt: {
              gte: since(
                args.effectiveAt,
                FITNESS_TIMELINE_WINDOWS_DAYS.LTHR_AGGREGATION,
              ),
              lte: args.effectiveAt,
            },
          },
          orderBy: [{ observedAt: 'desc' }, { algorithmVersion: 'desc' }],
          select: PREPARED_LTHR_SELECT,
        });
    const out: FitnessTimelineObservation[] = [];
    for (const sport of [SportType.RUN, SportType.CYCLING]) {
      const latest = new Map<number, (typeof rows)[number]>();
      for (const row of rows.filter((candidate) => candidate.sport === sport)) {
        if (!latest.has(row.activityId)) latest.set(row.activityId, row);
      }
      const valid = [...latest.values()]
        .filter((row) => row.protocol === 'OBSERVED' || row.protocol === 'TEST')
        .filter(
          (row) =>
            validateFitnessMetricCandidate(
              {
                type: UserFitnessMetricType.LTHR,
                value: Math.round(row.candidateBpm),
                sport,
                source: MetricSource.ESTIMATED,
              },
              {
                [UserFitnessMetricType.MAX_HR]: args.currentMaxHr ?? undefined,
                [UserFitnessMetricType.RESTING_HR]:
                  args.currentRestingHr ?? undefined,
              },
              { requireReferenceMetrics: true },
            ).valid,
        )
        .map((row) => ({
          ...row,
          protocol: row.protocol as 'OBSERVED' | 'TEST',
        }));
      let estimate: ReturnType<typeof selectLthrEstimate>;
      if (args.prepared) {
        const supportStartMs = args.effectiveAt.getTime() - 42 * DAY_MS;
        const lthrCacheKey = `${sport}|${valid
          .map(
            (row) =>
              `${row.id}:${row.candidateBpm}:${row.observedAt.getTime()}:${row.protocol}:${(row as { qualityWeight?: number }).qualityWeight ?? 1}:${row.observedAt.getTime() >= supportStartMs ? 1 : 0}`,
          )
          .join(',')}`;
        if (args.prepared.lthrFitCache.has(lthrCacheKey)) {
          estimate = args.prepared.lthrFitCache.get(lthrCacheKey) ?? null;
        } else {
          estimate = selectLthrEstimate(valid, args.effectiveAt);
          args.prepared.lthrFitCache.set(lthrCacheKey, estimate);
        }
      } else {
        estimate = selectLthrEstimate(valid, args.effectiveAt);
      }
      if (!estimate?.autoEligible) continue;
      const supportingRows = valid.filter((row) =>
        estimate.observationIds.includes(row.id),
      );
      out.push(
        observation({
          metric: 'LTHR',
          sport,
          value: estimate.value,
          effectiveAt: args.effectiveAt,
          latestEvidenceAt: maxDate(
            supportingRows.map((row) => row.observedAt),
          ),
          activityIds: supportingRows.map((row) => row.activityId),
          evidence: {
            method: 'PASSIVE_30M_TAIL20',
            estimate,
            observationIds: estimate.observationIds,
          },
        }),
      );
    }
    return out;
  }

  private async vo2Max(args: ObservationCalculationArgs) {
    const rows = args.prepared
      ? args.prepared.activeVo2Rows.filter(
          (row) =>
            eligible(args, row.id) &&
            row.startTime != null &&
            row.startTime >=
              since(
                args.effectiveAt,
                FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION,
              ) &&
            row.startTime <= args.effectiveAt,
        )
      : (
          await this.prepareVo2Rows(args.userId, args.eligibleActivityIds)
        ).filter(
          (row) =>
            row.startTime >=
              since(
                args.effectiveAt,
                FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION,
              ) && row.startTime <= args.effectiveAt,
        );
    const points = rows.flatMap((row) => {
      const value = row.resolvedTimelineValue;
      return value && row.startTime
        ? [
            {
              date: row.startTime,
              value,
              activityId: row.id,
              evidenceAt: resolveActivityEvidenceAt(row),
            },
          ]
        : [];
    });
    let value: number | null;
    if (args.prepared) {
      const vo2CacheKey = points
        .map(
          (point) =>
            `${point.activityId}:${point.date.getTime()}:${point.value}`,
        )
        .join(',');
      if (args.prepared.vo2MaxFitCache.has(vo2CacheKey)) {
        value = args.prepared.vo2MaxFitCache.get(vo2CacheKey) ?? null;
      } else {
        value = TimeDecayEstimator.calculate(points, {
          decayDays: FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_DECAY,
          truncationMultiple:
            FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION /
            FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_DECAY,
          referenceDate: args.effectiveAt,
        });
        args.prepared.vo2MaxFitCache.set(vo2CacheKey, value);
      }
    } else {
      value = TimeDecayEstimator.calculate(points, {
        decayDays: FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_DECAY,
        truncationMultiple:
          FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION /
          FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_DECAY,
        referenceDate: args.effectiveAt,
      });
    }
    if (value == null || value <= 0) return [];
    return [
      observation({
        metric: 'VO2_MAX',
        sport: SportType.UNKNOWN,
        value,
        effectiveAt: args.effectiveAt,
        latestEvidenceAt: maxDate(points.map((point) => point.evidenceAt)),
        activityIds: points.map((point) => point.activityId),
        evidence: {
          method: 'TIME_DECAY',
          decayDays: FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_DECAY,
          truncationDays: FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION,
          points: points.map(({ date, value: v, activityId }) => ({
            date,
            value: v,
            activityId,
          })),
        },
      }),
    ];
  }
}
