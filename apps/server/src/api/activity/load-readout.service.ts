import { hasFrozenFitnessMetrics } from '@/analyze/resolved-fitness-context';
import { Injectable, Logger } from '@nestjs/common';
import { SportType } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { UserQueryService } from '@/api/user/user-query.service';
import { computeNormalizedSessionRpeLoad } from '@/training-load/session-rpe-load';
import {
  permitsPowerDerivedMetrics,
  resolveMeasuredPowerEvidence,
} from '@/training-load/measured-power-evidence';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { ActivityReadService } from './activity-read.service';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';

/**
 * 活动「实际负荷」读取
 * ============================
 * 与 `PMCService.calculateDailyLoad` + `getValueWithLoadSources` 完全一致：
 * - power → coggan.bikeStress；heartRate → trimp.trimp100；
 * - pace：RUN 优先 govss，CYCLING 用 bikeScore，SWIM 用 swimScore。
 * - loadSources 解析与 `getUserPMCLoadSources` 同口径。
 *
 * 处方偏好 vs 度量偏好解耦见计划侧文档；此处只负责「跟 PMC 同一套读数」。
 */

const DEFAULT_LOAD_SOURCES: ReadonlyArray<LoadSourceKey> = [
  'POWER',
  'HEART_RATE',
  'PACE',
  'SESSIONRPE',
];

export type LoadSourceKey = 'POWER' | 'HEART_RATE' | 'PACE' | 'SESSIONRPE';

export type LoadActivityRow = {
  sportType: SportType;
  sportDefinitionCode?: string | null;
  sessionRpe?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  coggan?: { bikeStress: number | null } | null;
  trimp?: { trimp100: number | null } | null;
  bikeScore?: { bikeScore: number | null } | null;
  /** Persisted running pace load, including the weight-free estimate. */
  govss?: { govss: number | null } | null;
  swimScore?: { swimScore: number | null } | null;
  activitySources?: Array<{ metadata: unknown }>;
};

export interface ActualLoadReadout {
  actualLoad: number | null;
  actualLoadSource: LoadSourceKey | null;
}

export const FROZEN_LOAD_SELECT = {
  resolutionVersion: true,
  actualLoad: true,
  actualLoadSource: true,
} as const;

export function frozenSnapshotLoad(
  snapshot: {
    resolutionVersion: number;
    actualLoad: unknown;
    actualLoadSource: string | null;
  } | null,
): ActualLoadReadout | null {
  if (!snapshot || !hasFrozenFitnessMetrics(snapshot)) return null;
  return {
    actualLoad:
      snapshot.actualLoad == null ? null : Number(snapshot.actualLoad),
    actualLoadSource:
      snapshot.actualLoadSource === 'SESSION_RPE'
        ? 'SESSIONRPE'
        : (snapshot.actualLoadSource as LoadSourceKey | null),
  };
}

/** Use the immutable readout when present. Only legacy activities need raw scores. */
export async function resolveActivityLoads(
  rows: readonly {
    id: number;
    fitnessMetricsSnapshot?: Parameters<typeof frozenSnapshotLoad>[0];
  }[],
  loads: Pick<LoadReadoutService, 'batchGetActualLoad'>,
  tx?: PrismaTx,
): Promise<Map<number, ActualLoadReadout>> {
  const result = new Map<number, ActualLoadReadout>();
  const missing: number[] = [];
  for (const row of rows) {
    const frozen = frozenSnapshotLoad(row.fitnessMetricsSnapshot ?? null);
    if (frozen) result.set(row.id, frozen);
    else missing.push(row.id);
  }
  if (!missing.length) return result;
  const legacy = tx
    ? await loads.batchGetActualLoad(missing, tx)
    : await loads.batchGetActualLoad(missing);
  for (const id of missing) {
    const readout = legacy.get(id);
    if (readout) result.set(id, readout);
  }
  return result;
}

@Injectable()
export class LoadReadoutService {
  private readonly logger = new Logger(LoadReadoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly activityRead: ActivityReadService,
    private readonly users: UserQueryService,
    private readonly analysisConfigs: UserAnalysisConfigService,
  ) {}

  /** 读取用户 loadSources 优先级（对齐 PMCService.getUserPMCLoadSources） */
  async getUserLoadSources(userId: string): Promise<LoadSourceKey[]> {
    try {
      const profile = await this.users.profiles().findUnique({
        where: { userId },
      });
      if (!profile?.loadSources) return [...DEFAULT_LOAD_SOURCES];
      const parsed = String(profile.loadSources)
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is LoadSourceKey =>
          ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'].includes(s),
        );
      return parsed.length > 0 ? parsed : [...DEFAULT_LOAD_SOURCES];
    } catch (err) {
      this.logger.warn(
        `[LoadReadout] getUserLoadSources(${userId}) failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return [...DEFAULT_LOAD_SOURCES];
    }
  }

  /**
   * 单条活动取实际负荷
   */
  async getActualLoadForActivity(
    activityId: number,
  ): Promise<ActualLoadReadout> {
    const activity = await this.activityRead.findFirst({
      where: readyActivityWhere({ id: activityId }),
      select: {
        userId: true,
        startTime: true,
        sportType: true,
        sportDefinitionCode: true,
        sessionRpe: true,
        timerTime: true,
        elapsedTime: true,
        coggan: { select: { bikeStress: true } },
        trimp: { select: { trimp100: true } },
        bikeScore: { select: { bikeScore: true } },
        govss: { select: { govss: true } },
        swimScore: { select: { swimScore: true } },
        fitnessMetricsSnapshot: { select: FROZEN_LOAD_SELECT },
        activitySources: {
          where: { isActive: true, isPrimary: true },
          select: { metadata: true },
        },
      },
    });
    if (!activity) return { actualLoad: null, actualLoadSource: null };

    const frozen = frozenSnapshotLoad(activity.fitnessMetricsSnapshot);
    if (frozen) return frozen;
    const sources = (
      await this.analysisConfigs.resolveAt(activity.userId, activity.startTime)
    ).loadSources;
    return this.pickActualLoad(
      sources,
      activity.sportType,
      activity.sportDefinitionCode,
      computeNormalizedSessionRpeLoad({
        rating: activity.sessionRpe,
        timerTimeSeconds: activity.timerTime,
        elapsedTimeSeconds: activity.elapsedTime,
      }),
      {
        coggan: activity.coggan,
        trimp: activity.trimp,
        bikeScore: activity.bikeScore,
        govss: activity.govss,
        swimScore: activity.swimScore,
        activitySources: activity.activitySources,
      },
    );
  }

  /**
   * 批量取实际负荷（按 activityId）
   * 返回 Map<activityId, ActualLoadReadout>，方便链接列表一次性补齐。
   */
  async batchGetActualLoad(
    activityIds: number[],
    tx?: PrismaTx,
  ): Promise<Map<number, ActualLoadReadout>> {
    const out = new Map<number, ActualLoadReadout>();
    if (!activityIds.length) return out;

    const activities = await this.activityRead.findMany(
      {
        where: readyActivityWhere({ id: { in: activityIds } }),
        select: {
          id: true,
          userId: true,
          startTime: true,
          sportType: true,
          sportDefinitionCode: true,
          sessionRpe: true,
          timerTime: true,
          elapsedTime: true,
          coggan: { select: { bikeStress: true } },
          trimp: { select: { trimp100: true } },
          bikeScore: { select: { bikeScore: true } },
          govss: { select: { govss: true } },
          swimScore: { select: { swimScore: true } },
          fitnessMetricsSnapshot: { select: FROZEN_LOAD_SELECT },
          activitySources: {
            where: { isActive: true, isPrimary: true },
            select: { metadata: true },
          },
        },
      },
      tx,
    );
    if (!activities.length) return out;

    const sourceCache = new Map<
      string,
      Awaited<ReturnType<UserAnalysisConfigService['listVersions']>>
    >();
    // Frozen loads do not depend on any user configuration, including today's.
    const latestByUser = new Map<string, Date>();
    for (const activity of activities) {
      if (hasFrozenFitnessMetrics(activity.fitnessMetricsSnapshot)) continue;
      const latest = latestByUser.get(activity.userId);
      if (!latest || activity.startTime > latest) {
        latestByUser.set(activity.userId, activity.startTime ?? new Date(0));
      }
    }
    for (const [userId, latestStart] of latestByUser) {
      sourceCache.set(
        userId,
        await this.analysisConfigs.listVersions(userId, latestStart, tx),
      );
    }

    for (const activity of activities) {
      const frozen = frozenSnapshotLoad(activity.fitnessMetricsSnapshot);
      if (frozen) {
        out.set(activity.id, frozen);
        continue;
      }
      const { loadSources } = this.analysisConfigs.resolveFromVersionsOrDefault(
        sourceCache.get(activity.userId) ?? [],
        activity.startTime,
      );
      out.set(activity.id, this.loadReadoutForActivity(activity, loadSources));
    }
    return out;
  }

  /**
   * PMC `calculateDailyLoad` 的单条活动负荷值。口径与 `pickActualLoad` 相同。
   */
  loadValueForActivity(
    activity: LoadActivityRow,
    sources: LoadSourceKey[],
  ): number {
    return this.loadReadoutForActivity(activity, sources).actualLoad ?? 0;
  }

  loadReadoutForActivity(
    activity: LoadActivityRow,
    sources: LoadSourceKey[],
  ): ActualLoadReadout {
    return this.pickActualLoad(
      sources,
      activity.sportType,
      activity.sportDefinitionCode ?? null,
      computeNormalizedSessionRpeLoad({
        rating: activity.sessionRpe,
        timerTimeSeconds: activity.timerTime,
        elapsedTimeSeconds: activity.elapsedTime,
      }),
      {
        coggan: activity.coggan ?? null,
        trimp: activity.trimp ?? null,
        bikeScore: activity.bikeScore ?? null,
        govss: activity.govss ?? null,
        swimScore: activity.swimScore ?? null,
        activitySources: activity.activitySources,
      },
    );
  }

  /**
   * 与 PMCService.getValueWithLoadSources 同序：按 loadSources 第一个正值轨道命中。
   * pace 分量与 calculateDailyLoad 内对齐（RUN→govss；CYCLING→bikeScore；SWIM→swimScore）。
   */
  private pickActualLoad(
    sources: LoadSourceKey[],
    sport: SportType,
    sportDefinitionCode: string | null,
    normalizedSessionRpeLoad: number | null,
    metrics: {
      coggan: { bikeStress: number | null } | null;
      trimp: { trimp100: number | null } | null;
      bikeScore: { bikeScore: number | null } | null;
      govss: { govss: number | null } | null;
      swimScore: { swimScore: number | null } | null;
      activitySources?: Array<{ metadata: unknown }>;
    },
  ): ActualLoadReadout {
    const permitsPower = permitsPowerDerivedMetrics(
      resolveMeasuredPowerEvidence(metrics.activitySources),
    );
    const powerValue = permitsPower ? num(metrics.coggan?.bikeStress) : 0;
    const heartRateValue = num(metrics.trimp?.trimp100);
    let paceValue = 0;
    if (
      sport === SportType.RUN &&
      sportDefinitionCode !== 'WALKING' &&
      sportDefinitionCode !== 'HIKING'
    ) {
      paceValue =
        num(metrics.govss?.govss) ||
        (permitsPower ? num(metrics.bikeScore?.bikeScore) : 0);
    } else if (sport === SportType.CYCLING) {
      // BikeScore/xPower 本质上仍是功率指标，不能从 PACE 轨道绕过
      // 原始功率来源校验。
      paceValue = permitsPower ? num(metrics.bikeScore?.bikeScore) : 0;
    } else if (sport === SportType.SWIM) {
      paceValue = num(metrics.swimScore?.swimScore);
    }
    const sessionRPEValue = num(normalizedSessionRpeLoad);

    for (const s of sources) {
      if (s === 'POWER' && powerValue > 0) {
        return { actualLoad: powerValue, actualLoadSource: 'POWER' };
      }
      if (s === 'HEART_RATE' && heartRateValue > 0) {
        return { actualLoad: heartRateValue, actualLoadSource: 'HEART_RATE' };
      }
      if (s === 'PACE' && paceValue > 0) {
        return { actualLoad: paceValue, actualLoadSource: 'PACE' };
      }
      if (s === 'SESSIONRPE' && sessionRPEValue > 0) {
        return {
          actualLoad: sessionRPEValue,
          actualLoadSource: 'SESSIONRPE',
        };
      }
    }

    return { actualLoad: null, actualLoadSource: null };
  }
}

function num(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    return 0;
  return value;
}
