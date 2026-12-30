import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from '../api/user/user.service';
import { UserQueryService } from '../api/user/user-query.service';
import { I18nService } from 'nestjs-i18n';
import { I18nContext } from 'nestjs-i18n/dist/i18n.context';
import {
  MetricSource,
  PeakType,
  ScaleType,
  SportType as PrismaSportType,
  UserFitnessMetricType,
} from '@prisma/client';
import dayjs = require('dayjs');
import { round } from 'lodash';
import {
  estimateCriticalSpeedFromPeaks,
  type CriticalSpeedPeakRow,
  type CriticalSpeedSport,
} from '../algorithm/cs';
import { calculateCp } from '../algorithm/fitness-cp';
import { TimeDecayEstimator } from '../algorithm/time-decay';
import { BusinessException } from '../filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '../filters/business-exception/business-exception.error.codes';
import { readyOrScopedActivityWhere } from '@/utils/activity-ready-where';
import {
  permitsMeasuredPowerFitness,
  resolveMeasuredPowerEvidence,
} from '@/training-load/measured-power-evidence';
import {
  AUTO_MAX_HR_CEILING,
  validateFitnessMetricCandidate,
} from '@/api/user/fitness-metric-validator';
import {
  FITNESS_TIMELINE_WINDOWS_DAYS,
  isManualFitnessProtectedFromAuto,
  resolveActivityEvidenceAt,
  type FitnessTimelineMetric,
} from '@/algorithm/fitness-timeline';
import { powerModelOriginPayload } from '@/api/user/power-metric-evidence';
import {
  selectLthrEstimate,
  shouldApplyLthrAutoUpdate,
} from '@/algorithm/lthr-observation';
import {
  AUTO_TP_EXCLUDED_SPORT_DEFINITION_CODES,
  canQueryMeasuredPowerSources,
  isEligibleAutoTpCandidate,
  isLowEffortRunForAutoTp,
  isPlausibleMaxHrPeak,
  loadCorroboratingHrPeakByActivity,
  loadMeasuredPowerAllowedByActivity,
  MAX_HR_ENDURANCE_SPORTS,
  MAX_HR_MIN_BPM,
  MAX_HR_REQUIRED_SECONDS,
  resolveActivityVo2max,
} from './fitness-observation-policy';

export { isLowEffortRunForAutoTp };

export type ActivityFitnessRefreshScope = {
  includeActivityIds?: readonly number[];
};

export type UserFitnessRefreshFailure = {
  task: string;
  error: unknown;
};

const CS_MIN_POINTS = 3;

function maxEvidenceDate(
  dates: Iterable<Date | null | undefined>,
): Date | null {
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

export class UserFitnessRefreshError extends Error {
  constructor(
    readonly stage: 'PRE' | 'POST',
    readonly userId: string,
    readonly failures: UserFitnessRefreshFailure[],
  ) {
    super(
      `[用户档案][${stage}] 刷新失败，用户ID=${userId}, 失败任务=${failures
        .map((failure) => failure.task)
        .join(',')}`,
    );
    this.name = 'UserFitnessRefreshError';
  }
}

@Injectable()
export class AnalyzeFitnessOrchestratorService {
  private readonly logger = new Logger(AnalyzeFitnessOrchestratorService.name);

  /**
   * 用户体能档案刷新编排器（全局/跨运动类型）。
   *
   * 职责：
   * - 从活动峰值/分析结果中回推用户体能指标（TP/CS/CP/FTP/LTHR/VO2Max 等）
   * - 将这些指标写入 `UserFitnessMetric`（通常 来源=AUTO）
   *
   * 设计取舍：
   * - 这里既包含查询（Prisma）也包含计算（算法），但只服务“用户档案刷新”这一条主流程。
   * - 数据不足时正常跳过；查询、计算或写入异常必须上抛，让后处理队列重试。
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly userService: UserService,
    private readonly i18n: I18nService,
    private readonly users: UserQueryService,
  ) {}

  private async hasManualFitnessMetric(args: {
    userId: string;
    type: UserFitnessMetricType;
    sport: PrismaSportType;
    effectiveAt: Date;
    effectiveMetric?: {
      source?: MetricSource | string | null;
    } | null;
  }): Promise<boolean> {
    if (args.effectiveMetric?.source === MetricSource.MANUAL) {
      return true;
    }
    if (
      args.effectiveMetric === undefined &&
      typeof this.userService?.getEffectiveUserFitnessMetric === 'function'
    ) {
      const current = await this.userService.getEffectiveUserFitnessMetric(
        args.userId,
        args.type,
        args.effectiveAt,
        args.sport,
      );
      if (current?.source === MetricSource.MANUAL) {
        return true;
      }
    }
    if (typeof this.userService?.getUserFitnessMetric === 'function') {
      const manualRow = await this.userService.getUserFitnessMetric(
        args.userId,
        args.type,
        args.effectiveAt,
        args.sport,
        MetricSource.MANUAL,
        true,
      );
      if (manualRow?.source === MetricSource.MANUAL) {
        return true;
      }
    }
    return false;
  }

  private async resolveRefreshWriteSource(args: {
    userId: string;
    type: UserFitnessMetricType;
    sport: PrismaSportType;
    value: number;
    effectiveAt: Date;
    latestEvidenceAt?: Date | null;
  }): Promise<typeof MetricSource.AUTO | typeof MetricSource.ESTIMATED> {
    const hasManual = await this.hasManualFitnessMetric({
      userId: args.userId,
      type: args.type,
      sport: args.sport,
      effectiveAt: args.effectiveAt,
    });
    const protectedByManual = isManualFitnessProtectedFromAuto({
      previous: hasManual ? { origin: MetricSource.MANUAL } : null,
      candidate: {
        metric: args.type as FitnessTimelineMetric,
        value: args.value,
        effectiveAt: args.effectiveAt,
        latestEvidenceAt: args.latestEvidenceAt ?? null,
      },
    });
    if (protectedByManual) {
      this.logger.log(
        `[ManualGuard] MANUAL ${args.type} (${args.sport}) exists for user=${args.userId}; writing recommendation to ESTIMATED only (candidate=${args.value})`,
      );
      return MetricSource.ESTIMATED;
    }
    return MetricSource.AUTO;
  }

  /**
   * 重新估算阈值配速 TP（Threshold Pace）。
   *
   * 逻辑：
   * - 在窗口期内找 5K 最佳配速（ActivityPeakMetric: pace + DISTANCE=5000）
   * - TP = 5K 配速 + offsetSecPerKm（经验偏移）
   *
   * 输出：
   * - 写入 UserFitnessMetricType.TP（value=速度 m/s，value2=配速 s/km）
   */
  async recalculateUserTP(
    userId: string,
    calculationDate: Date = dayjs().endOf('day').toDate(),
    windowDays: number = 180,
    distanceM: number = 5000,
    offsetSecPerKm: number = 20,
    scope: ActivityFitnessRefreshScope = {},
  ) {
    try {
      const normalEndDate = dayjs(calculationDate).endOf('day').toDate();
      const since = dayjs(calculationDate)
        .subtract(windowDays, 'day')
        .startOf('day')
        .toDate();

      const tpWhere = {
        sport: PrismaSportType.RUN,
        scaleType: ScaleType.DISTANCE,
        type: PeakType.pace,
        scaleValue: distanceM,
        // 5K peaks store speed in m/s; exclude speeds above TP's physical ceiling (12 m/s).
        value: { gt: 0, lte: 12 },
        activity: readyOrScopedActivityWhere(
          {
            userId,
            startTime: { gte: since, lte: normalEndDate },
            OR: [
              { sportDefinitionCode: null },
              {
                sportDefinitionCode: {
                  notIn: [...AUTO_TP_EXCLUDED_SPORT_DEFINITION_CODES],
                },
              },
            ],
          },
          scope.includeActivityIds,
        ),
      };
      const tpSelect = {
        activityId: true,
        value: true,
        activity: {
          select: {
            sportDefinitionCode: true,
            startTime: true,
            endTime: true,
            timerTime: true,
            elapsedTime: true,
            avgHeartRate: true,
            sessionRpe: true,
          },
        },
      } as const;

      let best = await this.prisma.activityPeakMetric.findFirst({
        where: tpWhere,
        orderBy: { value: 'desc' },
        select: tpSelect,
      });

      if (best) {
        const hrAnchors =
          typeof this.userService?.getEffectiveUserFitnessMetric === 'function'
            ? await Promise.all([
                this.userService
                  .getEffectiveUserFitnessMetric(
                    userId,
                    UserFitnessMetricType.MAX_HR,
                    normalEndDate,
                    PrismaSportType.UNKNOWN,
                  )
                  .catch(() => null),
                this.userService
                  .getEffectiveUserFitnessMetric(
                    userId,
                    UserFitnessMetricType.LTHR,
                    normalEndDate,
                    PrismaSportType.RUN,
                  )
                  .catch(() => null),
              ]).then(([maxHrMetric, lthrMetric]) => ({
                maxHr: maxHrMetric?.value ?? null,
                lthr: lthrMetric?.value ?? null,
              }))
            : { maxHr: null, lthr: null };
        const isQualified = (candidate: typeof best) =>
          Boolean(candidate) &&
          isEligibleAutoTpCandidate({
            sportDefinitionCode: candidate!.activity?.sportDefinitionCode,
            avgHeartRate: candidate!.activity?.avgHeartRate ?? null,
            sessionRpe: candidate!.activity?.sessionRpe ?? null,
            ...hrAnchors,
          });

        if (!isQualified(best)) {
          if (typeof this.prisma.activityPeakMetric.findMany === 'function') {
            const candidates = await this.prisma.activityPeakMetric.findMany({
              where: tpWhere,
              orderBy: { value: 'desc' },
              take: 20,
              select: tpSelect,
            });
            best =
              candidates.find((candidate) => isQualified(candidate)) ?? null;
          } else {
            best = null;
          }
          if (!best) {
            this.logger.debug(
              `[TP] Skipped AUTO TP update for user=${userId}: fastest 5K peak(s) were ineligible (walking/hiking or below effort gate)`,
            );
            return;
          }
        }
      }

      const bestSpeedMps = best?.value;
      if (!bestSpeedMps || !Number.isFinite(bestSpeedMps) || bestSpeedMps <= 0)
        return;

      const bestPaceSecPerKm = 1000 / bestSpeedMps;
      if (
        !Number.isFinite(bestPaceSecPerKm) ||
        bestPaceSecPerKm <= 0 ||
        bestPaceSecPerKm > 3600
      ) {
        return;
      }

      const estimatedTpSecPerKm = bestPaceSecPerKm + offsetSecPerKm;
      const estimatedTpSpeedMps = 1000 / estimatedTpSecPerKm;
      const writeSource = await this.resolveRefreshWriteSource({
        userId,
        type: UserFitnessMetricType.TP,
        sport: PrismaSportType.RUN,
        value: estimatedTpSpeedMps,
        effectiveAt: calculationDate,
        latestEvidenceAt: resolveActivityEvidenceAt(best.activity),
      });
      this.logger.log(
        `[TP] 用户：${userId} 5K峰值来源活动=${best.activityId}，峰值速度=${round(bestSpeedMps, 3)}m/s，最佳配速=${round(bestPaceSecPerKm, 2)}s/km -> 阈值配速=${round(
          estimatedTpSecPerKm,
          2,
        )}s/km（+${offsetSecPerKm}s），估算时间=${dayjs(calculationDate).format('YYYY-MM-DD')}`,
      );

      await this.userService.upsertFitnessMetric(
        userId,
        UserFitnessMetricType.TP,
        estimatedTpSpeedMps,
        PrismaSportType.RUN,
        estimatedTpSecPerKm,
        writeSource,
        calculationDate,
      );
    } catch (e) {
      this.logger.error(
        `[TP] 用户：${userId} 阈值配速估算失败：${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      throw e;
    }
  }

  /**
   * 更新全局 VO2Max（跨运动类型的汇总指标）。
   *
   * 逻辑：
   * - 读取最近 180 天跑步活动 VO2Max，并按用户配置选取来源
   * - 用 TimeDecayEstimator 做时间衰减加权，得到一个更平滑的全局 VO2Max
   *
   * 失败处理：
   * - 抛 BusinessException（保持历史行为），由上层决定是否吞掉
   */
  async updateGlobalMetrics(
    userId: string,
    scope: ActivityFitnessRefreshScope = {},
  ) {
    try {
      this.logger.debug(`[VO2Max] 开始更新全局 VO2Max，用户ID=${userId}`);
      const [profile, vo2MaxRecords] = await Promise.all([
        this.users.profiles().findUnique({
          where: { userId },
          select: {
            defaultVdotSource: true,
            vo2maxCorrectionFactor: true,
          },
        }),
        this.prisma.activity.findMany({
          where: readyOrScopedActivityWhere(
            {
              userId,
              sportType: PrismaSportType.RUN,
              startTime: { gte: dayjs().subtract(180, 'day').toDate() },
              OR: [
                {
                  fitnessMetricsSnapshot: {
                    resolutionVersion: { gte: 4 },
                    resolvedVo2maxValue: { gt: 0 },
                  },
                },
                {
                  vo2max: {
                    OR: [
                      { vo2maxVdotByFactor: { gt: 0 } },
                      { vo2maxVdotByHr: { gt: 0 } },
                      { vo2maxVdotByRace: { gt: 0 } },
                    ],
                  },
                },
              ],
            },
            scope.includeActivityIds,
          ),
          select: {
            startTime: true,
            endTime: true,
            timerTime: true,
            elapsedTime: true,
            fitnessMetricsSnapshot: {
              select: {
                resolutionVersion: true,
                resolvedVo2maxValue: true,
              },
            },
            vo2max: {
              select: {
                vo2maxVdotByFactor: true,
                vo2maxVdotByHr: true,
                vo2maxVdotByRace: true,
              },
            },
          },
          orderBy: { startTime: 'desc' },
        }),
      ]);
      if (!vo2MaxRecords || vo2MaxRecords.length === 0) {
        this.logger.debug(`[VO2Max] 最近无有效 VO2Max 数据，跳过更新`);
        return;
      }
      const dataPoints = vo2MaxRecords
        .map((r) => {
          const resolvedValue = resolveActivityVo2max(r, {
            defaultVdotSource: profile?.defaultVdotSource,
            vo2maxCorrectionFactor: profile?.vo2maxCorrectionFactor,
          });
          return resolvedValue != null && resolvedValue > 0 && r.startTime
            ? {
                date: r.startTime,
                value: resolvedValue,
                evidenceAt: resolveActivityEvidenceAt(r),
              }
            : undefined;
        })
        .filter(
          (
            point,
          ): point is { date: Date; value: number; evidenceAt: Date | null } =>
            !!point,
        );

      const weightedAvg = TimeDecayEstimator.calculate(dataPoints, {
        decayDays: 40,
        truncationMultiple: 3,
        referenceDate: dayjs().endOf('day').toDate(),
      });
      if (weightedAvg !== null) {
        const roundedAvg = round(weightedAvg, 2);
        this.logger.log(
          `[VO2Max] 用户(${userId})的加权 VO2Max 估算值：${roundedAvg}`,
        );
        const recordedAt = dayjs().endOf('day').toDate();
        const writeSource = await this.resolveRefreshWriteSource({
          userId,
          type: UserFitnessMetricType.VO2_MAX,
          sport: PrismaSportType.UNKNOWN,
          value: roundedAvg,
          effectiveAt: recordedAt,
          latestEvidenceAt: maxEvidenceDate(
            dataPoints.map((point) => point.evidenceAt),
          ),
        });
        await this.userService.upsertFitnessMetric(
          userId,
          UserFitnessMetricType.VO2_MAX,
          roundedAvg,
          PrismaSportType.UNKNOWN,
          undefined,
          writeSource,
          recordedAt,
        );
      }
    } catch (e) {
      this.logger.error(
        `[VO2Max] 更新全局指标失败：${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('error.common.internal_server_error', {
          lang: I18nContext.current()?.lang,
        }),
      });
    }
  }

  async recalculateUserCPAndFTP(
    userId: string,
    sportType: PrismaSportType,
    calculationDate: Date = dayjs().endOf('day').toDate(),
    scope: ActivityFitnessRefreshScope = {},
  ) {
    const windowStart = dayjs(calculationDate)
      .subtract(90, 'day')
      .startOf('day')
      .toDate();
    const normalEndDate = dayjs(calculationDate).endOf('day').toDate();
    const peakRows = await this.prisma.activityPeakMetric.findMany({
      where: {
        activity: readyOrScopedActivityWhere(
          {
            userId,
            startTime: { gte: windowStart, lte: normalEndDate },
          },
          scope.includeActivityIds,
        ),
        sport: sportType,
        type: PeakType.power,
        scaleType: ScaleType.TIME,
      },
      select: {
        activityId: true,
        scaleValue: true,
        value: true,
        activity: {
          select: {
            startTime: true,
            endTime: true,
            timerTime: true,
            elapsedTime: true,
          },
        },
      },
    });

    const uniquePowerActivityIds = [
      ...new Set(
        peakRows
          .map((row) => row.activityId)
          .filter((id) => Number.isSafeInteger(id) && id > 0),
      ),
    ];
    const measuredPowerAllowedByActivity = canQueryMeasuredPowerSources(
      this.prisma,
    )
      ? await loadMeasuredPowerAllowedByActivity(
          this.prisma,
          uniquePowerActivityIds,
        )
      : null;

    const bestByDuration = new Map<
      number,
      { watts: number; activityId: number; evidenceAt: Date | null }
    >();
    const skippedActivityIds = new Set<number>();
    for (const row of peakRows) {
      const allowed = measuredPowerAllowedByActivity
        ? Boolean(measuredPowerAllowedByActivity.get(row.activityId))
        : permitsMeasuredPowerFitness(
            resolveMeasuredPowerEvidence(
              (
                row.activity as {
                  activitySources?: Array<{ metadata?: unknown }>;
                }
              )?.activitySources,
            ),
          );
      if (!allowed) {
        if (Number.isInteger(row.activityId) && row.activityId > 0) {
          skippedActivityIds.add(row.activityId);
        }
        continue;
      }
      const watts = Number(row.value);
      if (!Number.isFinite(watts) || watts <= 0) continue;
      const current = bestByDuration.get(row.scaleValue);
      if (!current || watts > current.watts) {
        bestByDuration.set(row.scaleValue, {
          watts,
          activityId: row.activityId,
          evidenceAt: resolveActivityEvidenceAt(row.activity),
        });
      }
    }

    if (skippedActivityIds.size > 0) {
      const ids = [...skippedActivityIds];
      this.logger.log(
        `[CP] 功率模型忽略缺少可靠实测功率的活动：用户=${userId}，运动=${sportType}，活动=${ids.slice(0, 8).join(',')}，数量=${ids.length}，原因=no_reliable_measured_power`,
      );
    }

    if (bestByDuration.size <= 4) {
      this.logger.log(
        `[CP] 没有足够的点可以用来计算用户的CP和FTP，用户：${userId} 运动类型： ${sportType} 时间：${calculationDate}`,
      );
      return;
    }

    const points = Array.from(bestByDuration.entries())
      .map(([duration, peak]) => ({
        duration,
        power: peak.watts,
        activityId: peak.activityId,
        evidenceAt: peak.evidenceAt,
      }))
      .filter(
        (p: { duration: number; power: number }) =>
          p.duration > 0 && p.power > 0,
      )
      .sort(
        (a: { duration: number }, b: { duration: number }) =>
          a.duration - b.duration,
      );

    try {
      const result = calculateCp(
        points.map(({ duration, power }) => ({
          seconds: duration,
          value: power,
        })),
      );
      if (!result.valid) {
        this.logger.warn(
          `[CP] 拒绝低质量功率曲线：用户=${userId}, 运动=${sportType}, 原因=${result.reason}`,
        );
        return;
      }
      const cp = result.cp;
      const wPrime = result.wPrime;
      const ftp = result.ftp;
      const pMax = result.pMax;

      this.logger.log(
        `[CP] 用户：${userId} 在运动类型为：${sportType} 的CP估算结果为： CP=${cp}, W'=${wPrime}, FTP=${ftp}, P最大值=${pMax}`,
      );
      if (!cp || cp <= 0) return;

      const powerContext = {
        [UserFitnessMetricType.CP]: cp,
        [UserFitnessMetricType.FTP]: ftp,
        [UserFitnessMetricType.P_MAX]: pMax,
      };
      const candidates = [
        { type: UserFitnessMetricType.CP, value: cp },
        { type: UserFitnessMetricType.FTP, value: ftp },
        ...(pMax ? [{ type: UserFitnessMetricType.P_MAX, value: pMax }] : []),
        ...(wPrime
          ? [{ type: UserFitnessMetricType.W_PRIME, value: wPrime }]
          : []),
      ];
      for (const candidate of candidates) {
        const validation = validateFitnessMetricCandidate(
          { ...candidate, sport: sportType },
          powerContext,
        );
        if (validation.valid === false) {
          this.logger.warn(
            `[CP] 拒绝不自洽的功率模型结果：用户=${userId}, 运动=${sportType}, CP=${cp}, FTP=${ftp}, Pmax=${pMax}, W'=${wPrime}, 原因=${validation.reason}`,
          );
          return;
        }
      }

      const latestEvidenceAt = maxEvidenceDate(
        points.map((point) => point.evidenceAt),
      );
      const guardedCandidates = await Promise.all(
        candidates.map(async (candidate) => {
          const writeSource = await this.resolveRefreshWriteSource({
            userId,
            type: candidate.type,
            sport: sportType,
            value: candidate.value,
            effectiveAt: calculationDate,
            latestEvidenceAt,
          });
          return writeSource === MetricSource.ESTIMATED
            ? { ...candidate, source: MetricSource.ESTIMATED }
            : candidate;
        }),
      );

      await this.userService.upsertAutoFitnessMetrics(
        userId,
        sportType,
        guardedCandidates,
        calculationDate,
        {
          originPayload: powerModelOriginPayload(
            points.map((point) => ({
              seconds: point.duration,
              watts: point.power,
              activityId: point.activityId,
            })),
          ),
        },
      );
      return;
    } catch (e) {
      this.logger.error(
        `[CP] 计算失败: ${e instanceof Error ? e.message : String(e)}`,
      );
      throw e;
    }
  }

  private async runRefreshTasks(
    stage: 'PRE' | 'POST',
    userId: string,
    tasks: Array<{ task: string; promise: Promise<unknown> }>,
  ) {
    const results = await Promise.allSettled(
      tasks.map(({ promise }) => promise),
    );
    const failures = results.flatMap((result, index) =>
      result.status === 'rejected'
        ? [{ task: tasks[index].task, error: result.reason }]
        : [],
    );
    if (failures.length > 0) {
      const error = new UserFitnessRefreshError(stage, userId, failures);
      this.logger.error(error.message);
      throw error;
    }
    this.logger.log(`[用户档案][${stage}] 刷新完成，用户ID=${userId}`);
  }
  /**
   * 聚合普通活动产生的严格 LTHR 观测证据。
   *
   * 单次高质量观测只进入 ESTIMATED 轨道；最近 42 天内至少两次相互接近的
   * 独立活动才允许提升 AUTO。被动观测只上调，不自动下调已有 AUTO 值。
   * 本方法只读取已经随新活动/显式单活动重算生成的 observation，不回扫历史。
   */
  async recalculateUserLTHR(
    userId: string,
    calculationDate: Date = dayjs().endOf('day').toDate(),
    sportTypes: PrismaSportType[] = [
      PrismaSportType.RUN,
      PrismaSportType.CYCLING,
      PrismaSportType.SWIM,
    ],
    scope: ActivityFitnessRefreshScope = {},
  ) {
    const supportedSports = Array.from(
      new Set(
        sportTypes.filter(
          (sport) =>
            sport === PrismaSportType.RUN || sport === PrismaSportType.CYCLING,
        ),
      ),
    );
    const at = dayjs(calculationDate).endOf('day').toDate();
    const since = dayjs(at).subtract(90, 'day').startOf('day').toDate();

    for (const sport of supportedSports) {
      const [observations, maxHr, restingHr, currentAuto] = await Promise.all([
        this.prisma.activityLthrObservation.findMany({
          where: {
            userId,
            sport,
            observedAt: { gte: since, lte: at },
            activity: readyOrScopedActivityWhere(
              { userId },
              scope.includeActivityIds,
            ),
          },
          select: {
            id: true,
            activityId: true,
            candidateBpm: true,
            observedAt: true,
            protocol: true,
            algorithmVersion: true,
          },
          orderBy: { observedAt: 'desc' },
        }),
        this.userService.getEffectiveUserFitnessMetric(
          userId,
          UserFitnessMetricType.MAX_HR,
          at,
          sport,
        ),
        this.userService.getEffectiveUserFitnessMetric(
          userId,
          UserFitnessMetricType.RESTING_HR,
          at,
          sport,
        ),
        this.userService.getUserFitnessMetric(
          userId,
          UserFitnessMetricType.LTHR,
          at,
          sport,
          MetricSource.AUTO,
          true,
        ),
      ]);

      const latestObservationByActivity = new Map<
        number,
        (typeof observations)[number]
      >();
      for (const row of observations) {
        const current = latestObservationByActivity.get(row.activityId);
        if (!current || row.algorithmVersion > current.algorithmVersion) {
          latestObservationByActivity.set(row.activityId, row);
        }
      }
      const validObservations = Array.from(latestObservationByActivity.values())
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
                [UserFitnessMetricType.MAX_HR]: maxHr?.value,
                [UserFitnessMetricType.RESTING_HR]: restingHr?.value,
              },
              { requireReferenceMetrics: true },
            ).valid,
        )
        .map((row) => ({
          ...row,
          protocol: row.protocol as 'OBSERVED' | 'TEST',
        }));
      const estimate = selectLthrEstimate(validObservations, at);
      if (!estimate) {
        this.logger.debug(
          `[LTHR] 无可用观测，跳过更新：用户=${userId}, 运动=${sport}`,
        );
        continue;
      }

      const supportingObservations = validObservations.filter((row) =>
        estimate.observationIds.includes(row.id),
      );
      let source = shouldApplyLthrAutoUpdate(currentAuto?.value, estimate)
        ? MetricSource.AUTO
        : MetricSource.ESTIMATED;
      if (source === MetricSource.AUTO) {
        source = await this.resolveRefreshWriteSource({
          userId,
          type: UserFitnessMetricType.LTHR,
          sport,
          value: estimate.value,
          effectiveAt: calculationDate,
          latestEvidenceAt: maxEvidenceDate(
            supportingObservations.map((row) => row.observedAt),
          ),
        });
      }
      await this.userService.upsertFitnessMetric(
        userId,
        UserFitnessMetricType.LTHR,
        estimate.value,
        sport,
        undefined,
        source,
        calculationDate,
        {
          originPayload: {
            method: 'PASSIVE_30M_TAIL20',
            aggregationWindowDays: 90,
            corroborationWindowDays: 42,
            tier: estimate.tier,
            supportCount: estimate.supportCount,
            observationIds: estimate.observationIds,
            rangeBpm: [estimate.rangeMin, estimate.rangeMax],
            algorithmVersions: Array.from(
              new Set(
                supportingObservations.map((row) => row.algorithmVersion),
              ),
            ),
          },
        },
      );
      this.logger.log(
        `[LTHR] 更新${source}：用户=${userId}, 运动=${sport}, 值=${estimate.value}, 证据等级=${estimate.tier}, 支持数=${estimate.supportCount}`,
      );
    }
  }

  /**
   * Pre 刷新时：从 MMHR（ActivityPeakMetric: hr + TIME）观测峰值，与档案 MAX_HR 比较，更高则写入自动指标（全局 UNKNOWN）。
   * 已有基准时沿用 1s 峰值；首次初始化要求至少 5s 持续峰值，避免把单点传感器尖峰写成用户基准。
   * 不用 Activity.maxHeartRate：摘要字段可能被管道省略或与记录流不一致。
   */
  async observeMaxHrFromActivitiesAndUpdate(
    userId: string,
    calculationDate: Date = dayjs().endOf('day').toDate(),
    scope: ActivityFitnessRefreshScope = {},
  ) {
    const maxHrAutoOk = await this.userService.checkAutoUpdatePermission(
      userId,
      UserFitnessMetricType.MAX_HR,
    );
    if (!maxHrAutoOk) {
      this.logger.debug(
        `[MaxHR] 自动更新已关闭，跳过观测写入 userId=${userId}`,
      );
      return;
    }

    const HR_MIN = MAX_HR_MIN_BPM;
    const HR_MAX = AUTO_MAX_HR_CEILING;

    const valueWhere = {
      gt: 0,
      gte: HR_MIN,
      lte: HR_MAX,
    };

    const current = await this.userService.getEffectiveUserFitnessMetric(
      userId,
      UserFitnessMetricType.MAX_HR,
      undefined,
      PrismaSportType.UNKNOWN,
    );
    const previous = current?.value != null ? Math.round(current.value) : 0;
    // Always require at least a 5-second sustained peak within a 24-month
    // rolling window on endurance sports so 1-second optical spikes and
    // non-endurance outliers never lock MAX_HR.
    const requiredWindowSeconds = MAX_HR_REQUIRED_SECONDS;
    const rollingWindowStart = dayjs(calculationDate)
      .subtract(FITNESS_TIMELINE_WINDOWS_DAYS.MAX_HR_ROLLING, 'day')
      .startOf('day')
      .toDate();

    const MAX_HR_CANDIDATE_PAGE_SIZE = 25;
    const queryPlausiblePeak = async (requireExactSeconds: boolean) => {
      const seenKeys = new Set<string>();
      for (let page = 0; ; page += 1) {
        const candidates = await this.prisma.activityPeakMetric.findMany({
          where: {
            type: PeakType.hr,
            scaleType: ScaleType.TIME,
            scaleValue: requireExactSeconds
              ? requiredWindowSeconds
              : { gte: requiredWindowSeconds },
            value: valueWhere,
            activity: readyOrScopedActivityWhere(
              {
                userId,
                sportType: { in: [...MAX_HR_ENDURANCE_SPORTS] },
                startTime: { gte: rollingWindowStart, lte: calculationDate },
              },
              scope.includeActivityIds,
            ),
          },
          orderBy: requireExactSeconds
            ? [{ value: 'desc' }, { id: 'desc' }]
            : [{ value: 'desc' }, { scaleValue: 'desc' }, { id: 'desc' }],
          skip: page * MAX_HR_CANDIDATE_PAGE_SIZE,
          take: MAX_HR_CANDIDATE_PAGE_SIZE,
          select: {
            id: true,
            activityId: true,
            scaleValue: true,
            value: true,
            activity: {
              select: {
                hashId: true,
                startTime: true,
                endTime: true,
                timerTime: true,
                elapsedTime: true,
                avgHeartRate: true,
              },
            },
          },
        });
        if (candidates.length === 0) return undefined;

        // Candidates are ordered by `value DESC`; if the highest value in this
        // page cannot exceed `previous`, no later row can either.
        const pageTopValue = Math.round(Number(candidates[0].value ?? 0));
        if (previous && pageTopValue <= previous) {
          return undefined;
        }

        const corroboratingByActivity = await loadCorroboratingHrPeakByActivity(
          this.prisma,
          candidates.map((row) => row.activityId),
        );
        let sawNewRow = false;
        for (const row of candidates) {
          const rowKey =
            row.id != null
              ? String(row.id)
              : `${row.activityId}:${row.scaleValue}:${row.value}`;
          if (!seenKeys.has(rowKey)) {
            seenKeys.add(rowKey);
            sawNewRow = true;
          }
          if (previous && Math.round(Number(row.value ?? 0)) <= previous) {
            return undefined;
          }
          if (
            isPlausibleMaxHrPeak(
              row.value,
              row.activity?.avgHeartRate,
              corroboratingByActivity.get(row.activityId) ?? null,
            )
          ) {
            return row;
          }
        }
        if (candidates.length < MAX_HR_CANDIDATE_PAGE_SIZE || !sawNewRow) {
          return undefined;
        }
      }
    };

    let peak = await queryPlausiblePeak(true);

    if (!peak && previous) {
      peak = await queryPlausiblePeak(false);
    }

    if (peak?.value == null || !Number.isFinite(Number(peak.value))) {
      this.logger.debug(
        `[MaxHR] Pre 刷新观测：无有效 ${requiredWindowSeconds}s MMHR（ActivityPeakMetric hr/TIME），用户ID=${userId}`,
      );
      return;
    }

    const observed = Math.round(Number(peak.value));
    if (observed < HR_MIN || observed > HR_MAX) return;

    if (previous && observed <= previous) {
      this.logger.debug(
        `[MaxHR] Pre 刷新观测：MMHR 峰值=${observed} 未超过档案=${previous}，跳过`,
      );
      return;
    }

    this.logger.log(
      previous
        ? `[MaxHR] Pre 刷新观测：MMHR 峰值心率=${observed} > 档案 MAX_HR=${previous}，更新为用户体能指标`
        : `[MaxHR] Pre 刷新观测：以 ${peak.scaleValue}s 持续峰值心率=${observed} 初始化用户自动基准`,
    );

    const recordedAt = previous
      ? calculationDate
      : (peak.activity.startTime ?? calculationDate);
    const hasManualMaxHr = await this.hasManualFitnessMetric({
      userId,
      type: UserFitnessMetricType.MAX_HR,
      sport: PrismaSportType.UNKNOWN,
      effectiveAt: calculationDate,
      effectiveMetric: current,
    });
    const manualProtected = isManualFitnessProtectedFromAuto({
      previous: hasManualMaxHr ? { origin: MetricSource.MANUAL } : null,
      candidate: {
        metric: 'MAX_HR',
        value: observed,
        effectiveAt: recordedAt,
        latestEvidenceAt: resolveActivityEvidenceAt(peak.activity),
      },
    });
    const writeSource = manualProtected
      ? MetricSource.ESTIMATED
      : MetricSource.AUTO;
    if (manualProtected) {
      this.logger.log(
        `[ManualGuard] MANUAL MAX_HR exists for user=${userId}; writing recommendation to ESTIMATED only (candidate=${observed})`,
      );
    }
    await this.userService.upsertFitnessMetric(
      userId,
      UserFitnessMetricType.MAX_HR,
      observed,
      PrismaSportType.UNKNOWN,
      undefined,
      writeSource,
      recordedAt,
      {
        originPayload: {
          method: 'OBSERVED_ACTIVITY_PEAK',
          activityId: peak.activityId,
          activityHashId: peak.activity.hashId,
          windowSeconds: peak.scaleValue,
          observationBpm: observed,
        },
      },
    );
  }
  /**
   * 重新估算用户的 CS
   * @param userId
   * @param sport 运动类型
   * @param calculationDate 计算日期
   * @param windowDays 窗口天数
   * @param minPoints 最小点数
   */
  async recalculateUserCS(
    userId: string,
    sport: PrismaSportType,
    calculationDate: Date = dayjs().endOf('day').toDate(),
    windowDays: number = 90,
    minPoints: number = CS_MIN_POINTS,
    scope: ActivityFitnessRefreshScope = {},
  ) {
    if (
      sport !== PrismaSportType.RUN &&
      sport !== PrismaSportType.CYCLING &&
      sport !== PrismaSportType.SWIM
    ) {
      return;
    }

    const normalEndDate = dayjs(calculationDate).endOf('day').toDate();
    const since = dayjs(calculationDate)
      .subtract(windowDays, 'day')
      .startOf('day')
      .toDate();
    const perfRows = await this.prisma.activityPeakMetric.findMany({
      where: {
        sport,
        scaleType: { in: [ScaleType.DISTANCE, ScaleType.TIME] },
        type: PeakType.pace,
        activity: readyOrScopedActivityWhere(
          {
            userId,
            startTime: { gte: since, lte: normalEndDate },
            ...(sport === PrismaSportType.RUN
              ? {
                  OR: [
                    { sportDefinitionCode: null },
                    {
                      sportDefinitionCode: {
                        notIn: ['WALKING', 'HIKING'],
                      },
                    },
                  ],
                }
              : {}),
          },
          scope.includeActivityIds,
        ),
      },
      select: {
        activityId: true,
        scaleType: true,
        scaleValue: true,
        value: true,
        activity: {
          select: {
            startTime: true,
            endTime: true,
            timerTime: true,
            elapsedTime: true,
          },
        },
      },
      orderBy: [{ scaleType: 'asc' }, { scaleValue: 'asc' }, { value: 'desc' }],
    });

    const peaks: CriticalSpeedPeakRow[] = [];
    const evidenceByActivityId = new Map<number, Date | null>();
    for (const row of perfRows) {
      if (!row.value || row.value <= 0) continue;
      const evidenceAt = resolveActivityEvidenceAt(row.activity);
      if (evidenceAt) {
        evidenceByActivityId.set(row.activityId, evidenceAt);
      }
      peaks.push({
        activityId: row.activityId,
        scaleType: row.scaleType === ScaleType.TIME ? 'TIME' : 'DISTANCE',
        scaleValue: row.scaleValue,
        speedMps: row.value,
      });
    }

    const estimate = estimateCriticalSpeedFromPeaks({
      sport: sport as CriticalSpeedSport,
      peaks,
      minPoints,
    });
    if (!estimate.ok) {
      this.logger.debug(
        JSON.stringify({
          event: 'cs_estimation_skipped',
          caller: 'recalculateUserCS',
          sportType: sport,
          reasonCode: estimate.reasonCode,
          acts90d: estimate.acts90d,
          candidateCount: estimate.candidateCount,
          frontierCount: estimate.frontierCount,
          spikeFilteredActivities: estimate.spikeFilteredActivities,
          aerobicAnchorFilteredPoints: estimate.aerobicAnchorFilteredPoints,
        }),
      );
      return;
    }

    this.logger.log(
      JSON.stringify({
        event: 'cs_estimated',
        caller: 'recalculateUserCS',
        sportType: sport,
        cs: estimate.cs,
        dPrimeM: estimate.dPrimeM,
        relRmse: estimate.relRmse,
        acts90d: estimate.acts90d,
        pointsUsed: estimate.pointsUsed,
        date: dayjs(calculationDate).format('YYYY-MM-DD'),
      }),
    );

    const validation = validateFitnessMetricCandidate({
      type: UserFitnessMetricType.CS,
      value: estimate.cs,
      value2: estimate.dPrimeM,
      sport,
      source: MetricSource.AUTO,
    });
    if (!validation.valid) {
      const reason = 'reason' in validation ? validation.reason : 'invalid';
      this.logger.debug(
        JSON.stringify({
          event: 'cs_candidate_rejected',
          caller: 'recalculateUserCS',
          sportType: sport,
          reasonCode: reason,
          cs: estimate.cs,
          dPrimeM: estimate.dPrimeM,
          acts90d: estimate.acts90d,
          candidateCount: estimate.candidateCount,
        }),
      );
      return;
    }

    const writeSource = await this.resolveRefreshWriteSource({
      userId,
      type: UserFitnessMetricType.CS,
      sport,
      value: estimate.cs,
      effectiveAt: calculationDate,
      latestEvidenceAt: maxEvidenceDate(
        estimate.points.map((point) =>
          evidenceByActivityId.get(Number(point.activityId)),
        ),
      ),
    });

    await this.userService.upsertFitnessMetric(
      userId,
      UserFitnessMetricType.CS,
      estimate.cs,
      sport,
      estimate.dPrimeM,
      writeSource,
      calculationDate,
    );
  }

  async refreshUserAutoUpdateMetric(
    userId: string,
    metric: UserFitnessMetricType,
  ) {
    switch (metric) {
      case UserFitnessMetricType.FTP:
      case UserFitnessMetricType.CP:
      case UserFitnessMetricType.W_PRIME:
      case UserFitnessMetricType.P_MAX:
        await Promise.all([
          this.recalculateUserCPAndFTP(userId, PrismaSportType.RUN),
          this.recalculateUserCPAndFTP(userId, PrismaSportType.CYCLING),
        ]);
        return;
      case UserFitnessMetricType.CS:
        await Promise.all([
          this.recalculateUserCS(userId, PrismaSportType.RUN),
          this.recalculateUserCS(userId, PrismaSportType.CYCLING),
          this.recalculateUserCS(userId, PrismaSportType.SWIM),
        ]);
        return;
      case UserFitnessMetricType.TP:
        await this.recalculateUserTP(userId);
        return;
      case UserFitnessMetricType.LTHR:
        await this.recalculateUserLTHR(userId);
        return;
      case UserFitnessMetricType.MAX_HR:
        await this.observeMaxHrFromActivitiesAndUpdate(userId);
        return;
      default:
        return;
    }
  }

  async refreshUserFitnessProfile(
    userId: string,
    sportTypes: PrismaSportType[] = [
      PrismaSportType.RUN,
      PrismaSportType.CYCLING,
      PrismaSportType.SWIM,
    ],
    scope: ActivityFitnessRefreshScope = {},
  ) {
    await this.refreshUserFitnessProfilePre(userId, sportTypes, scope);
    await this.refreshUserFitnessProfilePost(userId, scope);
  }
  /**
   * 前置刷新，依赖用户阈值与分区配置
   * 更新 FTP、CS、TP、LTHR等
   * @param userId 用户ID
   * @param sportTypes 运动类型
   */
  async refreshUserFitnessProfilePre(
    userId: string,
    sportTypes: PrismaSportType[] = [
      PrismaSportType.RUN,
      PrismaSportType.CYCLING,
      PrismaSportType.SWIM,
    ],
    scope: ActivityFitnessRefreshScope = {},
  ) {
    this.logger.log(
      `[用户档案][Pre] 开始刷新用户前置指标，更新 FTP、CS、TP、LTHR等，用户ID=${userId}, sportTypes=${sportTypes.join(',')}`,
    );
    const tasks: Array<{ task: string; promise: Promise<unknown> }> = [];
    for (const sport of sportTypes) {
      if (sport === PrismaSportType.RUN || sport === PrismaSportType.CYCLING) {
        tasks.push({
          task: `CP_FTP:${sport}`,
          promise: this.recalculateUserCPAndFTP(
            userId,
            sport,
            undefined,
            scope,
          ),
        });
        tasks.push({
          task: `CS:${sport}`,
          promise: this.recalculateUserCS(
            userId,
            sport,
            undefined,
            undefined,
            undefined,
            scope,
          ),
        });
        // 跑步更新 TP
        if (sport === PrismaSportType.RUN) {
          tasks.push({
            task: 'TP:RUN',
            promise: this.recalculateUserTP(
              userId,
              undefined,
              undefined,
              undefined,
              undefined,
              scope,
            ),
          });
        }
        // 游泳更新 CS
      } else if (sport === PrismaSportType.SWIM) {
        tasks.push({
          task: `CS:${sport}`,
          promise: this.recalculateUserCS(
            userId,
            sport,
            undefined,
            undefined,
            undefined,
            scope,
          ),
        });
      }
    }

    // LTHR 的生理一致性校验依赖 MAX_HR。同批刷新先等待 MAX_HR 观测完成；
    // MAX_HR 即使失败，也继续尝试其余任务，并由 runRefreshTasks 统一汇总失败。
    const maxHrPromise = this.observeMaxHrFromActivitiesAndUpdate(
      userId,
      undefined,
      scope,
    );
    tasks.push({
      task: 'LTHR',
      promise: maxHrPromise
        .catch(() => undefined)
        .then(() =>
          this.recalculateUserLTHR(userId, undefined, sportTypes, scope),
        ),
    });
    tasks.push({
      task: 'MAX_HR',
      promise: maxHrPromise,
    });
    await this.runRefreshTasks('PRE', userId, tasks);
  }

  async refreshUserFitnessProfilePost(
    userId: string,
    scope: ActivityFitnessRefreshScope = {},
  ) {
    this.logger.log(`[用户档案][Post] 开始刷新用户后置指标，用户ID=${userId}`);
    await this.runRefreshTasks('POST', userId, [
      {
        task: 'GLOBAL_VO2_MAX',
        promise: this.updateGlobalMetrics(userId, scope),
      },
    ]);
  }
}
