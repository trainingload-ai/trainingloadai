import { ImportIdentityConflictError } from './import-identity-conflict.error';
import { importErrorId } from './import-log-id';
import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Activity, MappingType } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { SensorDataService } from '@/sensor/sensor-data.service';
import type { CanonicalActivityPayload } from './canonical-activity.types';
import {
  CROSS_SOURCE_ACTIVITY_MATCH_POLICY,
  SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY,
  SAME_SOURCE_DUAL_DEVICE_SOURCE_KINDS,
  TRUNCATED_GPS_PREFIX_MATCH_POLICY,
  evaluateCrossSourceActivityMatch,
  evaluateSameSourceDualDeviceMatch,
  evaluateTruncatedGpsPrefixActivityMatch,
  extractDeviceFingerprint,
  extractValidGpsTrackPoints,
  isHealthKitWorkoutExternalId,
  isTruncatedGpsPrefixMetadataEligible,
  isValidGpsCoordinate,
  normalizeHealthKitWorkoutExternalId,
  rankUniqueCrossSourceMatch,
  type GpsTrackPoint,
} from './cross-source-activity-match.policy';
import { classifyActivityEnvironment } from '@/activity/indoor-virtual-activity.policy';
import { providerFromSourceKind } from './external-provider-identity';

export type ActivityAssociationDecision = {
  activity: Activity | null;
  reason:
    | 'mapping'
    | 'source'
    | 'checksum'
    | 'dedupe'
    | 'provider'
    | 'fuzzy'
    | 'new';
  mappingType?: MappingType;
  confidence?: number;
  matchingFields?: Record<string, unknown>;
};

function coordinateNear(
  leftLat?: number | null,
  leftLng?: number | null,
  rightLat?: number | null,
  rightLng?: number | null,
) {
  if (
    leftLat == null ||
    leftLng == null ||
    rightLat == null ||
    rightLng == null
  )
    return false;
  // 约 200 米；只作为加分证据，不单独决定关联。
  return Math.hypot(leftLat - rightLat, leftLng - rightLng) <= 0.002;
}

function normalizeSpecificSportDefinitionCode(
  raw?: string | null,
): string | null {
  const normalized = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!normalized || normalized === 'OTHER' || normalized === 'UNKNOWN') {
    return null;
  }
  return normalized;
}

@Injectable()
export class ActivityAssociationService {
  private readonly logger = new Logger(ActivityAssociationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly sensorData?: SensorDataService,
  ) {}

  private async loadCandidateGpsTrack(
    activityId: number,
    db: PrismaTx | PrismaService,
  ): Promise<GpsTrackPoint[] | null> {
    if (this.sensorData) {
      try {
        const timeline =
          await this.sensorData.getActivityTimelineTrack(activityId);
        if (timeline.status === 'available' && timeline.segments.length > 0) {
          const points: GpsTrackPoint[] = [];
          for (const segment of timeline.segments) {
            for (const point of segment) {
              // TimelineTrackPoint tuple order is [timestampMs, lon, lat].
              const timestampMs = point[0];
              const lng = point[1];
              const lat = point[2];
              if (isValidGpsCoordinate(lat, lng)) {
                points.push({ lat, lng, timestampMs });
              }
            }
          }
          if (
            points.length >= TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints
          ) {
            return points;
          }
        }
      } catch (error) {
        this.logger.warn(
          `[activity-association] Failed to read Parquet GPS track for candidate activity=${activityId} errorId=${importErrorId(error)}`,
        );
      }
    }

    try {
      const sourceModel = db.activitySource;
      if (typeof sourceModel?.findFirst === 'function') {
        const primarySource = await sourceModel.findFirst({
          where: {
            activityId,
            isActive: true,
            canonicalSnapshotId: { not: null },
          },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          select: {
            canonicalSnapshot: {
              select: { payload: true },
            },
          },
        });
        const snapshotPayload = primarySource?.canonicalSnapshot?.payload as
          | { records?: CanonicalActivityPayload['records'] }
          | null
          | undefined;
        const points = extractValidGpsTrackPoints(snapshotPayload?.records);
        if (
          points.length >= TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints
        ) {
          return points;
        }
      }
    } catch (error) {
      this.logger.warn(
        `[activity-association] Failed to read canonical snapshot GPS track for candidate activity=${activityId} errorId=${importErrorId(error)}`,
      );
    }

    return null;
  }

  private async fuzzyMatch(args: {
    userId: string;
    payload: CanonicalActivityPayload;
    client?: PrismaTx;
  }): Promise<ActivityAssociationDecision | null> {
    const start = args.payload.summary.startTime;
    const incomingSubSport = normalizeSpecificSportDefinitionCode(
      args.payload.summary.subSportType,
    );
    if (
      !start ||
      (args.payload.summary.sportType === 'UNKNOWN' && !incomingSubSport) ||
      args.payload.source.kind === 'UNKNOWN'
    )
      return null;
    const startMs = new Date(start).getTime();
    if (!Number.isFinite(startMs)) return null;

    const db = args.client ?? this.prisma;
    const sportFilter =
      args.payload.summary.sportType === 'UNKNOWN'
        ? { sportDefinitionCode: incomingSubSport! }
        : incomingSubSport
          ? {
              OR: [
                { sportType: args.payload.summary.sportType },
                {
                  sportType: 'UNKNOWN' as const,
                  sportDefinitionCode: incomingSubSport,
                },
              ],
            }
          : { sportType: args.payload.summary.sportType };
    const candidates = await db.activity.findMany({
      where: {
        userId: args.userId,
        state: 1,
        mergedIntoActivityId: null,
        ...sportFilter,
        startTime: {
          gte: new Date(
            startMs -
              CROSS_SOURCE_ACTIVITY_MATCH_POLICY.maxStartDiffSeconds * 1000,
          ),
          lte: new Date(
            startMs +
              CROSS_SOURCE_ACTIVITY_MATCH_POLICY.maxStartDiffSeconds * 1000,
          ),
        },
        activitySources: {
          some: {
            isActive: true,
            sourceKind: {
              notIn: [args.payload.source.kind, 'UNKNOWN'],
            },
          },
        },
      },
      include: {
        activitySources: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          take: 2,
          select: { metadata: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const incomingEnv = classifyActivityEnvironment({
      sportType: args.payload.summary.sportType
        ? String(args.payload.summary.sportType)
        : null,
      sportDefinitionCode: args.payload.summary.subSportType ?? null,
      subSport: args.payload.summary.subSport ?? null,
      activityName: args.payload.summary.name ?? null,
      startLat: args.payload.summary.startLat ?? null,
      startLng: args.payload.summary.startLng ?? null,
      fileName: args.payload.source.fileName ?? null,
      metadata: args.payload.metadata,
    });
    let incomingGpsTrack: GpsTrackPoint[] | null = null;
    const leftElapsed =
      args.payload.summary.elapsedTime ?? args.payload.summary.timerTime;
    const matches: ActivityAssociationDecision[] = [];
    for (const activity of candidates) {
      const startDiffSeconds =
        Math.abs(startMs - (activity.startTime?.getTime() ?? Number.NaN)) /
        1000;
      const rightElapsed = activity.elapsedTime ?? activity.timerTime;
      const rightEnv = classifyActivityEnvironment({
        sportType: activity.sportType ? String(activity.sportType) : null,
        sportDefinitionCode: activity.sportDefinitionCode ?? null,
        subSport: activity.subSport ?? null,
        activityName: activity.activityName ?? null,
        startLat: activity.startLat != null ? Number(activity.startLat) : null,
        startLng: activity.startLng != null ? Number(activity.startLng) : null,
        activitySources: activity.activitySources,
      });
      const endpointsNear =
        coordinateNear(
          args.payload.summary.startLat,
          args.payload.summary.startLng,
          activity.startLat,
          activity.startLng,
        ) &&
        coordinateNear(
          args.payload.summary.endLat,
          args.payload.summary.endLng,
          activity.endLat,
          activity.endLng,
        );
      let match = evaluateCrossSourceActivityMatch({
        startDiffSeconds,
        leftElapsedTime: leftElapsed,
        rightElapsedTime: rightElapsed,
        leftTimerTime: args.payload.summary.timerTime,
        rightTimerTime: activity.timerTime,
        leftDistance: args.payload.summary.distance,
        rightDistance: activity.distance,
        hasCoordinateEvidence:
          args.payload.summary.startLat != null && activity.startLat != null,
        endpointsNear,
        subSportMatches:
          incomingSubSport != null &&
          incomingSubSport ===
            normalizeSpecificSportDefinitionCode(activity.sportDefinitionCode),
        leftAvgHeartRate: args.payload.summary.avgHeartRate,
        rightAvgHeartRate: activity.avgHeartRate,
        leftAvgPower: args.payload.summary.avgPower,
        rightAvgPower: activity.avgPower,
        leftIsIndoorOrVirtual: incomingEnv.isIndoorOrVirtual,
        rightIsIndoorOrVirtual: rightEnv.isIndoorOrVirtual,
      });

      if (
        !match &&
        (isValidGpsCoordinate(activity.startLat, activity.startLng) ||
          isValidGpsCoordinate(activity.endLat, activity.endLng))
      ) {
        const truncatedMetadata = {
          startDiffSeconds,
          leftElapsedTime: leftElapsed,
          rightElapsedTime: rightElapsed,
          leftDistance: args.payload.summary.distance,
          rightDistance: activity.distance,
          leftStartLat: args.payload.summary.startLat,
          leftStartLng: args.payload.summary.startLng,
          rightStartLat: activity.startLat,
          rightStartLng: activity.startLng,
        };
        if (isTruncatedGpsPrefixMetadataEligible(truncatedMetadata)) {
          if (incomingGpsTrack === null) {
            incomingGpsTrack = extractValidGpsTrackPoints(args.payload.records);
          }
          if (
            incomingGpsTrack.length >=
            TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints
          ) {
            const candidateGpsTrack = await this.loadCandidateGpsTrack(
              activity.id,
              db,
            );
            if (candidateGpsTrack) {
              match = evaluateTruncatedGpsPrefixActivityMatch({
                ...truncatedMetadata,
                leftTrack: incomingGpsTrack,
                rightTrack: candidateGpsTrack,
              });
            }
          }
        }
      }

      if (!match) continue;
      matches.push({
        activity,
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        confidence: match.confidence,
        matchingFields: match.evidence,
      });
    }
    const ranking = rankUniqueCrossSourceMatch(
      matches.map((match) => ({
        ...match,
        confidence: match.confidence ?? 0,
      })),
    );
    const best = ranking.best;
    if (!best) return null;
    // 两个同样可信的候选通常是相邻的真实训练，宁可保留为新活动等待人工
    // 关联，也不能静默误合并。5 分置信度差是当前 matcher 的最小安全边际。
    if (ranking.ambiguous) return null;
    best.matchingFields = {
      ...(best.matchingFields ?? {}),
      runnerUpConfidence: ranking.runnerUp?.confidence ?? null,
      confidenceMargin: ranking.confidenceMargin,
    };
    return best;
  }

  private async sameSourceDualDeviceMatch(args: {
    userId: string;
    payload: CanonicalActivityPayload;
    client?: PrismaTx;
  }): Promise<ActivityAssociationDecision | null> {
    if (!SAME_SOURCE_DUAL_DEVICE_SOURCE_KINDS.has(args.payload.source.kind)) {
      return null;
    }
    const start = args.payload.summary.startTime;
    const incomingSubSport = normalizeSpecificSportDefinitionCode(
      args.payload.summary.subSportType,
    );
    if (
      !start ||
      (args.payload.summary.sportType === 'UNKNOWN' && !incomingSubSport)
    ) {
      return null;
    }
    const startMs = new Date(start).getTime();
    if (!Number.isFinite(startMs)) return null;

    const db = args.client ?? this.prisma;
    const sportFilter =
      args.payload.summary.sportType === 'UNKNOWN'
        ? { sportDefinitionCode: incomingSubSport! }
        : incomingSubSport
          ? {
              OR: [
                { sportType: args.payload.summary.sportType },
                {
                  sportType: 'UNKNOWN' as const,
                  sportDefinitionCode: incomingSubSport,
                },
              ],
            }
          : { sportType: args.payload.summary.sportType };

    const windowMs =
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.maxStartDiffSeconds * 1000;
    const candidates = await db.activity.findMany({
      where: {
        userId: args.userId,
        state: 1,
        mergedIntoActivityId: null,
        ...sportFilter,
        startTime: {
          gte: new Date(startMs - windowMs),
          lte: new Date(startMs + windowMs),
        },
        activitySources: {
          some: {
            isActive: true,
            sourceKind: args.payload.source.kind,
            sourceUid: { not: args.payload.source.sourceUid },
          },
        },
      },
      include: {
        activitySources: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          select: {
            sourceKind: true,
            sourceUid: true,
            isPrimary: true,
            metadata: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!candidates.length) return null;

    const leftDevice = extractDeviceFingerprint({
      metadata: args.payload.metadata,
    });
    const leftEnv = classifyActivityEnvironment({
      sportType: args.payload.summary.sportType
        ? String(args.payload.summary.sportType)
        : null,
      sportDefinitionCode: args.payload.summary.subSportType ?? null,
      subSport: args.payload.summary.subSport ?? null,
      activityName: args.payload.summary.name ?? null,
      startLat: args.payload.summary.startLat ?? null,
      startLng: args.payload.summary.startLng ?? null,
      fileName: args.payload.source.fileName ?? null,
      metadata: args.payload.metadata,
    });

    const matches: ActivityAssociationDecision[] = [];
    for (const activity of candidates) {
      const candidateSources = activity.activitySources ?? [];
      if (
        candidateSources.some(
          (src) =>
            src.sourceKind === args.payload.source.kind &&
            src.sourceUid === args.payload.source.sourceUid,
        )
      ) {
        continue;
      }
      const rightStartMs = activity.startTime?.getTime() ?? Number.NaN;
      if (!Number.isFinite(rightStartMs)) continue;

      const rightDevice = extractDeviceFingerprint({
        activitySources: candidateSources,
      });
      const rightEnv = classifyActivityEnvironment({
        sportType: activity.sportType ? String(activity.sportType) : null,
        sportDefinitionCode: activity.sportDefinitionCode ?? null,
        subSport: activity.subSport ?? null,
        activityName: activity.activityName ?? null,
        startLat: activity.startLat != null ? Number(activity.startLat) : null,
        startLng: activity.startLng != null ? Number(activity.startLng) : null,
        activitySources: candidateSources,
      });

      const match = evaluateSameSourceDualDeviceMatch({
        leftStartMs: startMs,
        rightStartMs,
        leftElapsedTime: args.payload.summary.elapsedTime,
        rightElapsedTime: activity.elapsedTime,
        leftTimerTime: args.payload.summary.timerTime,
        rightTimerTime: activity.timerTime,
        leftDistance: args.payload.summary.distance,
        rightDistance: activity.distance,
        leftStartLat: args.payload.summary.startLat,
        leftStartLng: args.payload.summary.startLng,
        leftEndLat: args.payload.summary.endLat,
        leftEndLng: args.payload.summary.endLng,
        rightStartLat:
          activity.startLat != null ? Number(activity.startLat) : null,
        rightStartLng:
          activity.startLng != null ? Number(activity.startLng) : null,
        rightEndLat: activity.endLat != null ? Number(activity.endLat) : null,
        rightEndLng: activity.endLng != null ? Number(activity.endLng) : null,
        leftAvgHeartRate: args.payload.summary.avgHeartRate,
        rightAvgHeartRate: activity.avgHeartRate,
        leftAvgPower: args.payload.summary.avgPower,
        rightAvgPower: activity.avgPower,
        leftDevice,
        rightDevice,
        leftIsIndoorOrVirtual: leftEnv.isIndoorOrVirtual,
        rightIsIndoorOrVirtual: rightEnv.isIndoorOrVirtual,
      });
      if (!match) continue;
      matches.push({
        activity,
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        confidence: match.confidence,
        matchingFields: {
          ...match.evidence,
          sameSourceKind: args.payload.source.kind,
        },
      });
    }

    const ranking = rankUniqueCrossSourceMatch(
      matches.map((match) => ({
        ...match,
        confidence: match.confidence ?? 0,
      })),
    );
    const best = ranking.best;
    if (!best || ranking.ambiguous) return null;
    best.matchingFields = {
      ...(best.matchingFields ?? {}),
      runnerUpConfidence: ranking.runnerUp?.confidence ?? null,
      confidenceMargin: ranking.confidenceMargin,
    };
    return best;
  }

  async resolve(args: {
    userId: string;
    payload: CanonicalActivityPayload;
    thirdPartyActivityId?: number;
    client?: PrismaTx;
  }): Promise<ActivityAssociationDecision> {
    const db = args.client ?? this.prisma;
    if (args.thirdPartyActivityId) {
      const mapping = await db.activityThirdPartyMapping.findUnique({
        where: { thirdPartyActivityId: args.thirdPartyActivityId },
        include: { activity: true },
      });
      if (mapping?.activity) {
        if (mapping.activity.userId !== args.userId)
          throw new ImportIdentityConflictError(
            'Third-party mapping belongs to another user',
          );
        return {
          activity: mapping.activity,
          reason: 'mapping',
          mappingType: mapping.mappingType,
          confidence: mapping.confidence,
          matchingFields:
            (mapping.matchingFields as Record<string, unknown>) ?? undefined,
        };
      }
    }

    const source = await db.activitySource.findUnique({
      where: {
        activity_source_identity_unique: {
          userId: args.userId,
          sourceKind: args.payload.source.kind,
          sourceUid: args.payload.source.sourceUid,
        },
      },
      include: { activity: true },
    });
    if (source?.activity)
      return { activity: source.activity, reason: 'source' };

    const checksum =
      args.payload.source.sourceChecksum ??
      args.payload.identity.datasetChecksum;
    const checksumSource = checksum
      ? await db.activitySource.findFirst({
          where: {
            userId: args.userId,
            sourceChecksum: checksum,
            isActive: true,
          },
          include: { activity: true },
          orderBy: { createdAt: 'asc' },
        })
      : null;
    if (checksumSource?.activity) {
      return {
        activity: checksumSource.activity,
        reason: 'checksum',
        mappingType: 'EXACT',
        confidence: 1,
        matchingFields: { checksum, checksumAlgorithm: 'sha256' },
      };
    }

    const dedupeKey = args.payload.identity.dedupeKey;
    if (dedupeKey) {
      const dedupeSources = await db.activitySource.findMany({
        where: {
          userId: args.userId,
          dedupeKey,
          isActive: true,
          sourceKind: { not: args.payload.source.kind },
          activity: {
            state: 1,
            mergedIntoActivityId: null,
          },
        },
        include: { activity: true },
        orderBy: { createdAt: 'asc' },
      });
      const candidates = Array.from(
        new Map(
          dedupeSources
            .filter(
              (source) =>
                source.activity &&
                (source.activity.state === undefined ||
                  source.activity.state === 1) &&
                source.activity.mergedIntoActivityId == null,
            )
            .map((source) => [source.activityId, source.activity]),
        ).values(),
      );
      if (candidates.length === 1) {
        return {
          activity: candidates[0]!,
          reason: 'dedupe',
          mappingType: 'FUZZY',
          confidence: 0.98,
          matchingFields: {
            dedupeKey,
            matcherVersion: 'canonical-core-v1',
          },
        };
      }
    }

    const provider =
      args.payload.source.provider ??
      providerFromSourceKind(args.payload.source.kind);
    const externalId = String(args.payload.source.externalId ?? '').trim();
    if (isHealthKitWorkoutExternalId(externalId)) {
      const normalizedHkExternalId =
        normalizeHealthKitWorkoutExternalId(externalId);
      if (normalizedHkExternalId) {
        const hkSource = await db.activitySource.findFirst({
          where: {
            userId: args.userId,
            externalId: normalizedHkExternalId,
            isActive: true,
          },
          include: { activity: true },
          orderBy: { createdAt: 'asc' },
        });
        if (hkSource?.activity) {
          if (hkSource.activity.userId !== args.userId) {
            throw new ImportIdentityConflictError(
              'HealthKit workout identity belongs to another user',
            );
          }
          return {
            activity: hkSource.activity,
            reason: 'provider',
            mappingType: 'EXACT',
            confidence: 1,
            matchingFields: {
              healthKitWorkoutExternalId: normalizedHkExternalId,
              matchedSourceKind: hkSource.sourceKind,
            },
          };
        }
      }
    }
    if (provider && externalId) {
      const legacy = await db.activity.findUnique({
        where: {
          user_provider_activity_unique: {
            userId: args.userId,
            thirdPartyProvider: provider,
            thirdPartyActivityId: externalId,
          },
        },
      });
      if (legacy) {
        if (legacy.userId !== args.userId)
          throw new ImportIdentityConflictError(
            'Legacy provider identity belongs to another user',
          );
        return {
          activity: legacy,
          reason: 'provider',
          mappingType: 'EXACT',
          confidence: 1,
          matchingFields: { legacyProviderIdentity: true },
        };
      }
    }

    const fuzzy = await this.fuzzyMatch(args);
    if (fuzzy) return fuzzy;
    const sameSourceDual = await this.sameSourceDualDeviceMatch(args);
    if (sameSourceDual) return sameSourceDual;
    return { activity: null, reason: 'new' };
  }
}
