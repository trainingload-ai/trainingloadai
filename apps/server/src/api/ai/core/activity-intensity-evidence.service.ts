import { Injectable, Logger } from '@nestjs/common';
import { PeakType, ScaleType, ZoneType } from '@prisma/client';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { PrismaService } from '@/prisma/prisma.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  ACTIVITY_INTENSITY_PEAK_SCALES,
  formatActivityIntensityFacts,
  isEligibleForIntensityFacts,
  type ActivityIntensityDistributionRow,
  type ActivityIntensityFacts,
  type ActivityIntensityPeakRow,
  type ActivityIntensityZoneRow,
} from './activity-intensity-facts';

export type ActivityIntensityCandidate = {
  hashId?: string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  dataAvailability?: string | null;
  durationMinutes?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
};

const DEFAULT_ACTIVITY_INTENSITY_LIMIT = 3;
const DISTRIBUTION_METRICS = ['HEART_RATE', 'PACE', 'heartRate', 'pace'];

/**
 * O(1) read-only batch loader for precomputed Postgres intensity facts.
 * Never downloads Parquet files or queries DuckDB, and degrades safely to an
 * empty map on read errors so Today Suggestion and Coach chat never fail.
 */
@Injectable()
export class ActivityIntensityEvidenceService {
  private readonly logger = new Logger(ActivityIntensityEvidenceService.name);

  constructor(
    private readonly activities: ActivityReadService,
    private readonly prisma: PrismaService,
  ) {}

  async loadFactsForActivities(
    userId: string,
    candidates: ReadonlyArray<ActivityIntensityCandidate>,
    limit = DEFAULT_ACTIVITY_INTENSITY_LIMIT,
  ): Promise<Map<string, ActivityIntensityFacts>> {
    const empty = new Map<string, ActivityIntensityFacts>();
    const boundedLimit = Math.max(0, Math.min(3, Math.trunc(limit)));
    if (!userId || boundedLimit === 0 || !candidates.length) {
      return empty;
    }

    const topHashIds: string[] = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const hashId =
        typeof candidate.hashId === 'string' ? candidate.hashId.trim() : '';
      if (!hashId || seen.has(hashId)) continue;
      seen.add(hashId);
      if (!isEligibleForIntensityFacts(candidate)) continue;
      topHashIds.push(hashId);
      if (topHashIds.length >= boundedLimit) break;
    }
    if (!topHashIds.length) {
      return empty;
    }

    try {
      const activityRows = await this.activities.findMany({
        where: readyActivityWhere({
          userId,
          hashId: { in: topHashIds },
        }),
        select: {
          id: true,
          hashId: true,
          sportType: true,
          sportDefinitionCode: true,
          timerTime: true,
          elapsedTime: true,
          distance: true,
          avgSpeed: true,
          maxHeartRate: true,
          viPace: true,
          paHr: true,
        },
      });
      if (!activityRows.length) {
        return empty;
      }

      const eligibleRows = activityRows.filter((row) =>
        isEligibleForIntensityFacts({
          sportType: row.sportType,
          sportDefinitionCode: row.sportDefinitionCode,
          timerTime: row.timerTime,
          elapsedTime: row.elapsedTime,
        }),
      );
      if (!eligibleRows.length) {
        return empty;
      }

      const topIds = eligibleRows.map((row) => row.id);
      const [
        zoneRows,
        peakRows,
        distributionRows,
        cogganRows,
        trainingEffectRows,
        snapshotRows,
      ] = await Promise.all([
        this.activities.zones().findMany({
          where: {
            activityId: { in: topIds },
            zoneType: {
              in: [ZoneType.HEART_RATE, ZoneType.PACE, ZoneType.POWER],
            },
          },
          select: {
            activityId: true,
            zoneType: true,
            order: true,
            duration: true,
            percent: true,
          },
        }),
        this.prisma.activityPeakMetric.findMany({
          where: {
            activityId: { in: topIds },
            OR: [
              {
                type: PeakType.hr,
                scaleType: ScaleType.TIME,
                scaleValue: {
                  in: [...ACTIVITY_INTENSITY_PEAK_SCALES.hrTimeSec],
                },
              },
              {
                type: PeakType.pace,
                scaleType: ScaleType.DISTANCE,
                scaleValue: {
                  in: [...ACTIVITY_INTENSITY_PEAK_SCALES.paceDistanceM],
                },
              },
              {
                type: PeakType.power,
                scaleType: ScaleType.TIME,
                scaleValue: {
                  in: [...ACTIVITY_INTENSITY_PEAK_SCALES.powerTimeSec],
                },
              },
            ],
          },
          select: {
            activityId: true,
            type: true,
            scaleType: true,
            scaleValue: true,
            value: true,
            startElapsedSec: true,
            endElapsedSec: true,
          },
        }),
        this.prisma.activityMetricDistribution.findMany({
          where: {
            activityId: { in: topIds },
            metric: { in: DISTRIBUTION_METRICS },
          },
          select: {
            activityId: true,
            metric: true,
            unit: true,
            q25: true,
            median: true,
            q75: true,
          },
        }),
        this.prisma.activityCoggan.findMany({
          where: { activityId: { in: topIds } },
          select: {
            activityId: true,
            intensityFactor: true,
            variabilityIndex: true,
          },
        }),
        this.prisma.activityTrainingEffect.findMany({
          where: { activityId: { in: topIds } },
          select: {
            activityId: true,
            trainingEffect: true,
            recoveryHours: true,
          },
        }),
        this.prisma.activityFitnessMetricsSnapshot.findMany({
          where: { activityId: { in: topIds } },
          select: {
            activityId: true,
            lthrValue: true,
          },
        }),
      ]);

      const zonesByActivityId = new Map<number, ActivityIntensityZoneRow[]>();
      for (const row of zoneRows ?? []) {
        const list = zonesByActivityId.get(row.activityId) ?? [];
        list.push(row);
        zonesByActivityId.set(row.activityId, list);
      }

      const peaksByActivityId = new Map<number, ActivityIntensityPeakRow[]>();
      for (const row of peakRows ?? []) {
        const list = peaksByActivityId.get(row.activityId) ?? [];
        list.push(row);
        peaksByActivityId.set(row.activityId, list);
      }

      const distributionsByActivityId = new Map<
        number,
        ActivityIntensityDistributionRow[]
      >();
      for (const row of distributionRows ?? []) {
        const list = distributionsByActivityId.get(row.activityId) ?? [];
        list.push(row);
        distributionsByActivityId.set(row.activityId, list);
      }

      const cogganByActivityId = new Map(
        (cogganRows ?? []).map((row) => [row.activityId, row]),
      );
      const trainingEffectByActivityId = new Map(
        (trainingEffectRows ?? []).map((row) => [row.activityId, row]),
      );
      const snapshotByActivityId = new Map(
        (snapshotRows ?? []).map((row) => [row.activityId, row]),
      );

      const factsByHashId = new Map<string, ActivityIntensityFacts>();
      for (const row of eligibleRows) {
        const coggan = cogganByActivityId.get(row.id);
        const trainingEffect = trainingEffectByActivityId.get(row.id);
        const snapshot = snapshotByActivityId.get(row.id);
        const facts = formatActivityIntensityFacts({
          sportType: row.sportType,
          sportDefinitionCode: row.sportDefinitionCode,
          timerTime: row.timerTime,
          elapsedTime: row.elapsedTime,
          distance: row.distance,
          avgSpeed: row.avgSpeed,
          maxHeartRate: row.maxHeartRate,
          viPace: row.viPace,
          paHr: row.paHr,
          lthrValue: snapshot?.lthrValue,
          intensityFactor: coggan?.intensityFactor,
          variabilityIndex: coggan?.variabilityIndex,
          trainingEffect: trainingEffect?.trainingEffect,
          recoveryHours: trainingEffect?.recoveryHours,
          zones: zonesByActivityId.get(row.id),
          peaks: peaksByActivityId.get(row.id),
          distributions: distributionsByActivityId.get(row.id),
        });
        if (facts) {
          factsByHashId.set(row.hashId, facts);
        }
      }

      return factsByHashId;
    } catch (error) {
      this.logger.warn(
        `Failed to load activity intensity evidence for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return empty;
    }
  }
}
