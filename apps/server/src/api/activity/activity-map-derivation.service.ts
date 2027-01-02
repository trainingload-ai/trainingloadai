import { HttpException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Activity } from '@prisma/client';
import { I18nContext, I18nService } from 'nestjs-i18n';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { PrismaService } from '@/prisma/prisma.service';
import { SensorDataService } from '@/sensor/sensor-data.service';
import {
  decimateEncodedPolyline,
  normalizeActivityPolylines,
} from '@/utils/activity-polyline.util';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { ActivityLayerDto } from './dto/activity-layer.dto';
import { ActivityMapThumbJobService } from './activity-map-thumb-job.service';

/**
 * Owns the activity-map derived-data lifecycle: polyline cache materialization
 * and thumbnail scheduling. Query and ingest flows depend on this service
 * instead of reaching into the ActivityService implementation.
 */
@Injectable()
export class ActivityMapDerivationService {
  private readonly logger = new Logger(ActivityMapDerivationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sensorData: SensorDataService,
    private readonly thumbJobs: ActivityMapThumbJobService,
    private readonly i18n: I18nService,
  ) {}

  private async getCachedPolylines(activityId: number): Promise<string[]> {
    const segmentRows = await this.prisma.$queryRaw<
      Array<{ polyline: string | null }>
    >`
      SELECT polyline
      FROM t_activity_polyline_segment
      WHERE activity_id = ${activityId}
      ORDER BY segment_index ASC
    `;
    const segments = normalizeActivityPolylines(
      segmentRows.map((row) => row.polyline),
    );
    if (segments.length > 0) return segments;

    const legacy = await this.prisma.activityPolyline.findFirst({
      where: { activityId },
      select: { polyline: true },
    });
    return normalizeActivityPolylines(legacy?.polyline);
  }

  async getTimelineTrackByHash(hashId: string, userId: string) {
    const activity = await this.prisma.activity.findFirst({
      where: readyActivityWhere({ hashId, userId }),
      select: { id: true },
    });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t('common.error.activity_not_found'),
      });
    }
    return this.sensorData.getActivityTimelineTrack(activity.id);
  }

  private async persistPolylines(
    activityId: number,
    value: unknown,
  ): Promise<string[]> {
    const polylines = normalizeActivityPolylines(value);
    if (polylines.length === 0) return [];

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        DELETE FROM t_activity_polyline_segment
        WHERE activity_id = ${activityId}
      `;
      for (const [segmentIndex, polyline] of polylines.entries()) {
        await tx.$executeRaw`
          INSERT INTO t_activity_polyline_segment (
            id, activity_id, segment_index, polyline, created_at, updated_at
          ) VALUES (
            ${randomUUID()}, ${activityId}, ${segmentIndex}, ${polyline}, NOW(), NOW()
          )
        `;
      }

      if (polylines.length === 1) {
        await tx.activityPolyline.upsert({
          where: { activityId },
          update: { polyline: polylines[0] },
          create: { activityId, polyline: polylines[0] },
        });
      } else {
        await tx.activityPolyline.deleteMany({ where: { activityId } });
      }
    });
    return polylines;
  }

  private enqueueBestEffort(args: {
    activityId: number;
    userId: string;
    hashId: string;
    polylines: string[];
    logContext?: string;
  }): void {
    const { activityId, userId, hashId, polylines, logContext } = args;
    void this.thumbJobs
      .enqueueForActivity({ activityId, userId, hashId, polylines })
      .catch((error) => {
        this.logger.warn(
          `[活动地图缩略图] 入队失败${logContext ? ` ${logContext}` : ''} activityId=${activityId} hashId=${hashId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  }

  async ensureThumbsBestEffort(
    activityIds: number[],
    userId: string,
  ): Promise<void> {
    const ids = Array.from(
      new Set(
        activityIds
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0),
      ),
    );
    if (ids.length === 0) return;

    try {
      const activities = await this.prisma.activity.findMany({
        where: {
          id: { in: ids },
          userId,
          state: 1,
          startLat: { not: null },
          startLng: { not: null },
        },
        select: { id: true, userId: true, hashId: true },
      });
      if (activities.length === 0) return;

      // Batch-resolve polylines (cached segments + legacy + single batched
      // DuckDB read for misses) and enqueue thumbnails for ALL resolved
      // activities (including already-cached polylines) without N+1 reads.
      const layers = await this.getActivitiesLayersBatch(activities, {
        readOnly: false,
        skipEnqueue: true,
      });
      const polylinesByHash = new Map<string, string[]>();
      for (const row of layers ?? []) {
        const list = polylinesByHash.get(row.hashId);
        if (list) list.push(row.polyline);
        else polylinesByHash.set(row.hashId, [row.polyline]);
      }
      for (const activity of activities) {
        const polylines = polylinesByHash.get(activity.hashId);
        if (!polylines || polylines.length === 0) continue;
        this.enqueueBestEffort({
          activityId: activity.id,
          userId: activity.userId,
          hashId: activity.hashId,
          polylines,
          logContext: 'ensureThumbsBestEffort',
        });
      }
    } catch (error) {
      this.logger.warn(
        `[活动地图缩略图] 批量 ensureThumbsBestEffort 失败 userId=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async scheduleAfterCanonicalCommit(
    activityId: number,
    userId: string,
  ): Promise<void> {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, userId, state: 1 },
      select: { id: true, userId: true, hashId: true },
    });
    if (!activity) return;
    await this.scheduleAfterSensorImport(activity);
  }

  async scheduleAfterSensorImport(
    activity: Pick<Activity, 'id' | 'userId' | 'hashId'>,
  ): Promise<void> {
    try {
      let polylines = await this.getCachedPolylines(activity.id);
      if (polylines.length === 0) {
        this.logger.log(
          `[活动图层][导入后] 无 polyline 缓存，Parquet 抽取 activityId=${activity.id}`,
        );
        const layerData = await this.sensorData.getActivitiesLocationData(
          [activity.id],
          100,
        );
        polylines = await this.persistPolylines(
          activity.id,
          layerData.map((row) => row.polyline),
        );
      }
      if (polylines.length === 0) return;

      this.enqueueBestEffort({
        activityId: activity.id,
        userId: activity.userId,
        hashId: activity.hashId,
        polylines,
        logContext: 'parquet提取后',
      });
    } catch (error) {
      this.logger.warn(
        `[活动地图缩略图] parquet 后 schedule 失败 activityId=${activity.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async getActivityLayerByHash(
    hashId: string,
    samplingPercentage = 100,
    options?: { userId?: string; readOnly?: boolean },
  ): Promise<ActivityLayerDto> {
    try {
      if (samplingPercentage <= 0 || samplingPercentage > 100) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Sampling percentage must be between 0 and 100',
        });
      }

      const entity = await this.prisma.activity.findFirst({
        where: readyActivityWhere({ hashId, userId: options?.userId }),
        select: { id: true, userId: true },
      });
      if (!entity) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity not found',
        });
      }

      const cachedPolylines = await this.getCachedPolylines(entity.id);
      if (cachedPolylines.length > 0) {
        if (!options?.readOnly) {
          this.enqueueBestEffort({
            activityId: entity.id,
            userId: entity.userId,
            hashId,
            polylines: cachedPolylines,
          });
        }
        return {
          maps: cachedPolylines.map((polyline) => ({ hashId, polyline })),
        };
      }

      const layerData = await this.sensorData.getActivitiesLocationData(
        [entity.id],
        samplingPercentage,
      );
      if (options?.readOnly) return { maps: layerData };
      const persistedPolylines = await this.persistPolylines(
        entity.id,
        layerData.map((row) => row.polyline),
      );
      if (persistedPolylines.length > 0) {
        this.enqueueBestEffort({
          activityId: entity.id,
          userId: entity.userId,
          hashId,
          polylines: persistedPolylines,
        });
      }
      return { maps: layerData };
    } catch (error) {
      this.logger.error(
        `[获取单活动图层] 失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      if (error instanceof HttpException) throw error;
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('error.common.internal_server_error', {
          lang: I18nContext.current()?.lang,
        }),
      });
    }
  }

  /**
   * Batch-resolves map polylines for multiple activities using at most two
   * batched Prisma queries for cached segments/legacy rows and a single batched
   * DuckDB Parquet query for any cold cache misses, eliminating N+1 queries.
   */
  async getActivitiesLayersBatch(
    activities: ReadonlyArray<{
      id: number;
      hashId: string;
      userId: string;
      elapsedTime?: number | null;
    }>,
    options?: {
      readOnly?: boolean;
      maxPointsPerPolyline?: number;
      samplingPercentage?: number;
      skipEnqueue?: boolean;
    },
  ): Promise<Array<{ hashId: string; polyline: string }>> {
    if (activities.length === 0) return [];

    const activityIds = activities.map((activity) => activity.id);
    const polylinesByActivityId = new Map<number, string[]>();

    // 1. Batch-fetch ordered polyline segments for all target activities.
    const segmentRows = await this.prisma.activityPolylineSegment.findMany({
      where: { activityId: { in: activityIds } },
      orderBy: [{ activityId: 'asc' }, { segmentIndex: 'asc' }],
      select: { activityId: true, polyline: true },
    });
    for (const row of segmentRows) {
      const normalized = normalizeActivityPolylines(row.polyline);
      if (normalized.length === 0) continue;
      const existing = polylinesByActivityId.get(row.activityId);
      if (existing) {
        existing.push(...normalized);
      } else {
        polylinesByActivityId.set(row.activityId, [...normalized]);
      }
    }

    // 2. Batch-fetch legacy single-polyline rows only for activities missing segments.
    const missingAfterSegments = activityIds.filter(
      (id) => !polylinesByActivityId.has(id),
    );
    if (missingAfterSegments.length > 0) {
      const legacyRows = await this.prisma.activityPolyline.findMany({
        where: { activityId: { in: missingAfterSegments } },
        select: { activityId: true, polyline: true },
      });
      for (const row of legacyRows) {
        const normalized = normalizeActivityPolylines(row.polyline);
        if (normalized.length > 0) {
          polylinesByActivityId.set(row.activityId, normalized);
        }
      }
    }

    // 3. Cold cache misses: resolve in a single batched Parquet/DuckDB read.
    // Always extract at 100% resolution when persisting back to the polyline
    // cache so overview batching never degrades single-activity detail tracks.
    const uncachedActivities = activities.filter(
      (activity) => !polylinesByActivityId.has(activity.id),
    );
    if (uncachedActivities.length > 0) {
      const samplingPercentage = options?.readOnly
        ? Math.max(1, Math.min(100, options.samplingPercentage ?? 100))
        : 100;
      const extracted = await this.sensorData.getActivitiesLocationData(
        uncachedActivities.map((activity) => activity.id),
        samplingPercentage,
      );
      const extractedByHash = new Map<string, string[]>();
      for (const row of extracted) {
        const normalized = normalizeActivityPolylines(row.polyline);
        if (normalized.length === 0) continue;
        const list = extractedByHash.get(row.hashId);
        if (list) {
          list.push(...normalized);
        } else {
          extractedByHash.set(row.hashId, [...normalized]);
        }
      }

      const persistTasks: Array<Promise<void>> = [];
      for (const activity of uncachedActivities) {
        const found = extractedByHash.get(activity.hashId);
        if (!found || found.length === 0) continue;
        polylinesByActivityId.set(activity.id, found);
        if (!options?.readOnly) {
          persistTasks.push(
            this.persistPolylines(activity.id, found)
              .then((persisted) => {
                if (persisted.length > 0 && !options?.skipEnqueue) {
                  this.enqueueBestEffort({
                    activityId: activity.id,
                    userId: activity.userId,
                    hashId: activity.hashId,
                    polylines: persisted,
                    logContext: 'batch layer backfill',
                  });
                }
              })
              .catch((error) => {
                this.logger.warn(
                  `[ActivityMapDerivationService] Failed to persist polylines for activityId=${activity.id}: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                );
              }),
          );
        }
      }
      if (persistTasks.length > 0) {
        await Promise.all(persistTasks);
      }
    }

    const maxPoints = options?.maxPointsPerPolyline;
    const maps: Array<{ hashId: string; polyline: string }> = [];
    for (const activity of activities) {
      const polylines = polylinesByActivityId.get(activity.id);
      if (!polylines || polylines.length === 0) continue;
      for (const encoded of polylines) {
        maps.push({
          hashId: activity.hashId,
          polyline:
            typeof maxPoints === 'number' && maxPoints >= 2
              ? decimateEncodedPolyline(encoded, maxPoints)
              : encoded,
        });
      }
    }

    return maps;
  }
}
