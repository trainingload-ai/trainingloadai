import { hasFrozenFitnessMetrics } from '@/analyze/resolved-fitness-context';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { UserQueryService } from '@/api/user/user-query.service';
import {
  DEFAULT_LOAD_SOURCES,
  parseLoadSourcesCsv,
} from '@/api/user/composed-user-profile';
import {
  computeActivityActualLoadReadout,
  type ActualLoadReadout,
  type LoadActivityRow,
  type LoadSourceKey,
} from '@/training-load/activity-load-selection';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { ActivityReadService } from './activity-read.service';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';

export type { ActualLoadReadout, LoadActivityRow, LoadSourceKey };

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

  /** Resolve user loadSources priority (aligned with PMCService.getUserPMCLoadSources). */
  async getUserLoadSources(userId: string): Promise<LoadSourceKey[]> {
    try {
      const profile = await this.users.profiles().findUnique({
        where: { userId },
      });
      return parseLoadSourcesCsv(profile?.loadSources);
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
    return this.loadReadoutForActivity(activity, sources);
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
    const profileFallbackCache = new Map<string, string | null>();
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
      const versions = sourceCache.get(activity.userId) ?? [];
      let fallbackLoadSources: string | null | undefined;
      if (
        typeof this.analysisConfigs.resolveFromVersions === 'function' &&
        !this.analysisConfigs.resolveFromVersions(versions, activity.startTime)
      ) {
        if (!profileFallbackCache.has(activity.userId)) {
          const profileDelegate = this.users?.profiles?.(tx);
          const profile = profileDelegate?.findUnique
            ? await profileDelegate.findUnique({
                where: { userId: activity.userId },
                select: { loadSources: true },
              })
            : null;
          profileFallbackCache.set(
            activity.userId,
            profile?.loadSources ?? null,
          );
        }
        fallbackLoadSources = profileFallbackCache.get(activity.userId) ?? null;
      }
      const { loadSources } = this.analysisConfigs.resolveFromVersionsOrDefault(
        versions,
        activity.startTime,
        fallbackLoadSources,
      );
      out.set(activity.id, this.loadReadoutForActivity(activity, loadSources));
    }
    return out;
  }

  /**
   * Single-activity load value used by PMC daily aggregation.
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
    return computeActivityActualLoadReadout(activity, sources);
  }
}
