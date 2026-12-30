import { Injectable } from '@nestjs/common';
import {
  ActivityProcessingStatus,
  ActivityStatus,
  SportType,
  type ImportSourceKind,
  type Prisma,
  type ThirdPartyProvider,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { prismaModel, type PrismaClientSlice } from '@/prisma/prisma-db';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveEffectiveAiSportType } from '@/api/ai/core/ai-activity-sport.util';
import { MAX_PLAUSIBLE_CADENCE_VALUE } from '@/algorithm/sensor-signal-sanitization';

export type CadenceStatsSource = 'distribution' | 'activity';

export type CadenceStatsResult = {
  avgValue?: number;
  maxValue?: number;
  source?: CadenceStatsSource;
};

/**
 * 活动只读端口。
 *
 * 给 Plan、Charts、PMC、Coach 等模块查活动，避免它们直查 prisma.activity，
 * 也避免 import 整个 ActivityModule 造成循环依赖。
 *
 * 不要和 {@link ActivityIngestService} 搞混：
 * - Ingest：导入落库写入口，只给 CanonicalActivityMaterializer 用。
 * - Read：跨模块查询。不要在这里做 create/update。
 */
@Injectable()
export class ActivityReadService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 按数字 id 查用户可见（READY）活动。
   */
  findReadyById(userId: string, activityId: number) {
    return this.prisma.activity.findFirst({
      where: readyActivityWhere({ id: activityId, userId }),
    });
  }

  /**
   * 按数字 id 解析 hashId，不加 READY 过滤。
   * 导入草稿提交后活动还在 ANALYZING，用 {@link findReadyById} 会查不到。
   */
  async findHashIdById(userId: string, activityId: number) {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, userId },
      select: { hashId: true },
    });
    return activity?.hashId ?? null;
  }

  /**
   * 按 hashId 查用户可见（READY）活动。
   */
  findReadyByHashId(userId: string, hashId: string) {
    return this.prisma.activity.findFirst({
      where: readyActivityWhere({ userId, hashId }),
    });
  }

  /**
   * 透传 findFirst。调用方自己决定是否加 READY 谓词。
   */
  findFirst<T extends Prisma.ActivityFindFirstArgs>(
    args: Prisma.SelectSubset<T, Prisma.ActivityFindFirstArgs>,
  ) {
    return this.prisma.activity.findFirst(args);
  }

  /**
   * 透传 findUnique。调用方自己决定是否加 READY 谓词。
   */
  findUnique<T extends Prisma.ActivityFindUniqueArgs>(
    args: Prisma.SelectSubset<T, Prisma.ActivityFindUniqueArgs>,
  ) {
    return this.prisma.activity.findUnique(args);
  }

  /**
   * 透传 findMany。调用方自己决定是否加 READY 谓词。
   */
  findMany<T extends Prisma.ActivityFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.ActivityFindManyArgs>,
    tx?: PrismaClientSlice<'activity'>,
  ) {
    return this.activity(tx).findMany(args);
  }

  /**
   * 返回 activity 表 accessor；传入 tx 时走同一事务。
   */
  activity(tx?: PrismaClientSlice<'activity'>) {
    return prismaModel(this.prisma, tx).activity;
  }

  /**
   * 透传 aggregate。
   */
  aggregate<T extends Prisma.ActivityAggregateArgs>(
    args: Prisma.Subset<T, Prisma.ActivityAggregateArgs>,
  ) {
    return this.prisma.activity.aggregate(args);
  }

  /**
   * 透传 count。
   */
  count<T extends Prisma.ActivityCountArgs>(
    args?: Prisma.Subset<T, Prisma.ActivityCountArgs>,
  ) {
    return this.prisma.activity.count(args);
  }

  /**
   * 统计一段时间内各运动类型的 READY 活动数量。
   *
   * 这是 Coach 判断“用户是否有明确主项”的服务端证据；调用方不应让模型
   * 根据对话上下文自行猜测，也不需要把原始活动列表加载进 Prompt。
   */
  async countReadyActivitiesBySportSince(
    userId: string,
    since: Date,
    sports: SportType[],
  ): Promise<Array<{ sportType: SportType; count: number }>> {
    if (sports.length === 0) return [];
    const allowed = new Set<string>(sports);
    const rows = await this.prisma.activity.groupBy({
      by: ['sportType', 'sportDefinitionCode'],
      where: readyActivityWhere({
        userId,
        startTime: { gte: since },
        sportType: { in: sports },
      }),
      _count: { _all: true },
    });
    const countsBySport = new Map<SportType, number>();
    for (const row of rows) {
      if (!row.sportType) continue;
      const effective = resolveEffectiveAiSportType(
        String(row.sportType),
        row.sportDefinitionCode ?? null,
      );
      if (!allowed.has(effective)) continue;
      const sport = effective as SportType;
      countsBySport.set(
        sport,
        (countsBySport.get(sport) ?? 0) + row._count._all,
      );
    }
    return [...countsBySport.entries()].map(([sportType, count]) => ({
      sportType,
      count,
    }));
  }

  /**
   * 给跨模块判断数据覆盖度使用的只读快照。
   *
   * 这里只报告活动事实和处理进度，不推断用户是否在休息，也不生成训练建议。
   */
  async dataCoverageSince(userId: string, since: Date) {
    const staleProcessingCutoff = new Date(Date.now() - 2 * 60 * 60_000);
    const readyWhere = readyActivityWhere({
      userId,
      mergedIntoActivityId: null,
      startTime: { gte: since },
    });
    const [readyCount, latestReadyWithStart, sourceRows, processingRows] =
      await Promise.all([
        this.prisma.activity.count({ where: readyWhere }),
        // Explicitly filter `startTime != null` because PostgreSQL `ORDER BY start_time DESC`
        // places NULL rows first (`NULLS FIRST`), which would otherwise shadow recent workouts.
        this.prisma.activity.findFirst({
          where: readyActivityWhere({
            userId,
            mergedIntoActivityId: null,
            startTime: { not: null },
          }),
          orderBy: [{ startTime: 'desc' }, { id: 'desc' }],
          select: { startTime: true, readyAt: true },
        }),
        this.prisma.activitySource.groupBy({
          by: ['sourceKind', 'provider'],
          where: {
            userId,
            isActive: true,
            activity: readyWhere,
          },
          _count: { _all: true },
          _max: { lastImportedAt: true },
        }),
        this.prisma.activity.groupBy({
          by: ['processingStatus'],
          where: {
            userId,
            state: 1,
            mergedIntoActivityId: null,
            readyAt: null,
            status: { not: ActivityStatus.FAILED },
            processingStatus: {
              notIn: [
                ActivityProcessingStatus.READY,
                ActivityProcessingStatus.FAILED,
                ActivityProcessingStatus.PARTIAL_FAILED,
              ],
            },
            OR: [
              { processingUpdatedAt: { gte: staleProcessingCutoff } },
              {
                processingUpdatedAt: null,
                updatedAt: { gte: staleProcessingCutoff },
              },
            ],
          },
          _count: { _all: true },
        }),
      ]);

    const latestReady =
      latestReadyWithStart ??
      (await this.prisma.activity.findFirst({
        where: readyActivityWhere({ userId, mergedIntoActivityId: null }),
        orderBy: [{ readyAt: 'desc' }, { id: 'desc' }],
        select: { startTime: true, readyAt: true },
      }));

    return {
      readyCount,
      latestReadyAt:
        latestReady?.startTime?.toISOString() ??
        latestReady?.readyAt?.toISOString() ??
        null,
      bySource: sourceRows.map((row) => ({
        sourceKind: row.sourceKind as ImportSourceKind,
        provider: row.provider as ThirdPartyProvider | null,
        count: row._count._all,
        lastImportedAt: row._max.lastImportedAt?.toISOString() ?? null,
      })),
      processing: processingRows.map((row) => ({
        status: row.processingStatus,
        count: row._count._all,
      })),
    };
  }

  /**
   * 返回 activityZone 表 accessor；传入 tx 时走同一事务。
   */
  zones(tx?: PrismaClientSlice<'activityZone'>) {
    return prismaModel(this.prisma, tx).activityZone;
  }

  /**
   * Read persisted cadence statistics directly from Postgres
   * (`t_activity_metric_distribution` with fallback to `t_activity`),
   * avoiding Parquet downloads and DuckDB queries.
   *
   * Rejects out-of-range (> 250) values and never mixes distribution and
   * legacy activity units in the same response.
   */
  async findCadenceStats(activityId: number): Promise<CadenceStatsResult> {
    const [distribution, activity] = await Promise.all([
      typeof this.prisma.activityMetricDistribution?.findFirst === 'function'
        ? this.prisma.activityMetricDistribution.findFirst({
            where: { activityId, metric: 'CADENCE' },
            select: { average: true, activeAverage: true, max: true },
          })
        : Promise.resolve(null),
      typeof this.prisma.activity?.findUnique === 'function'
        ? this.prisma.activity.findUnique({
            where: { id: activityId },
            select: { avgCadence: true, maxCadence: true },
          })
        : Promise.resolve(null),
    ]);

    const plausible = (value: number | null | undefined): number | undefined =>
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value > 0 &&
      value <= MAX_PLAUSIBLE_CADENCE_VALUE
        ? value
        : undefined;
    const isOutOfRange = (value: number | null | undefined): boolean =>
      value != null &&
      (!Number.isFinite(value) ||
        value < 0 ||
        value > MAX_PLAUSIBLE_CADENCE_VALUE);

    const distributionCorrupt =
      distribution != null &&
      (isOutOfRange(distribution.activeAverage) ||
        isOutOfRange(distribution.average) ||
        isOutOfRange(distribution.max));
    const distAvg = distributionCorrupt
      ? undefined
      : (plausible(distribution?.activeAverage) ??
        plausible(distribution?.average));
    const distMax = distributionCorrupt
      ? undefined
      : plausible(distribution?.max);

    if (distAvg !== undefined || distMax !== undefined) {
      return {
        ...(distAvg !== undefined ? { avgValue: distAvg } : {}),
        ...(distMax !== undefined ? { maxValue: distMax } : {}),
        source: 'distribution',
      };
    }

    const actAvg = plausible(activity?.avgCadence);
    const actMax = plausible(activity?.maxCadence);
    if (actAvg !== undefined || actMax !== undefined) {
      return {
        ...(actAvg !== undefined ? { avgValue: actAvg } : {}),
        ...(actMax !== undefined ? { maxValue: actMax } : {}),
        source: 'activity',
      };
    }

    return {};
  }
}
