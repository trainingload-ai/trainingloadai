import { Injectable } from '@nestjs/common';
import {
  BodyMetricType,
  HeartRateZoneModel,
  MetricSource,
  PaceZoneModel,
  PeakType,
  PowerZoneModel,
  Prisma,
  ScaleType,
  SportType,
  UserFitnessMetricType,
  ZoneType,
  type UserAnalysisConfigVersion,
} from '@prisma/client';
import {
  FITNESS_CONTEXT_RESOLUTION_VERSION,
  type ResolvedBodyMetricValue,
  type ResolvedFitnessMetricValue,
  type ResolvedZoneVersion,
} from './resolved-fitness-context';
import { ActivityDependencyFingerprintService } from './activity-dependency-fingerprint.service';
import { AUTO_MAX_HR_CEILING } from '@/api/user/fitness-metric-validator';
import { PrismaService } from '@/prisma/prisma.service';
import { UserService } from '@/api/user/user.service';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';
import {
  validateFitnessMetricCandidate,
  type FitnessMetricValidationContext,
} from '@/api/user/fitness-metric-validator';
import {
  ActivityInputFingerprintService,
  type ActivityInputLapRow,
  type ActivityInputParquetRow,
  type ActivityInputSourceRow,
  type PreloadedActivityInputRow,
} from './activity-input-fingerprint.service';
import {
  FITNESS_TIMELINE_PROJECTION_VERSION,
  FitnessTimelineProjector,
  fitnessTimelineFingerprint,
  type FitnessTimelineMetric,
  type FitnessTimelineObservation,
  type FitnessTimelineSport,
} from '@/algorithm/fitness-timeline';
import {
  resolveHeartRateSettings,
  resolvePaceZoneSettings,
  resolvePowerZoneSettings,
  type UserZoneSetting,
  type UserZoneValue,
} from '@/utils/zones';
import { generateHeartRateZonesFromProfile } from '@/heart-rate/heart-rate.utils';
import { generatePowerZonesFromProfile } from '@/power/util';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import {
  permitsMeasuredPowerFitness,
  resolveMeasuredPowerEvidence,
} from '@/training-load/measured-power-evidence';
import {
  composeUserProfile,
  resolveComposedProfileSport,
  type ComposedProfileBase,
} from '@/api/user/composed-user-profile';
import type { EffectiveFitnessMetricCandidate } from '@/api/user/fitness-metric-selection';
import {
  computeCorroboratingHrPeakByActivity,
  isEnduranceSportForMaxHr,
  isPlausibleMaxHrPeak,
  loadMeasuredPowerAllowedByActivity,
  MAX_HR_CORROBORATING_WINDOW_SECONDS,
  MAX_HR_MIN_BPM,
  MAX_HR_REQUIRED_SECONDS,
} from './fitness-observation-policy';

export const REPLAY_ZONE_SETTING_VERSION_SELECT =
  Prisma.validator<Prisma.UserZoneSettingVersionSelect>()({
    id: true,
    sportType: true,
    zoneType: true,
    benchmark: true,
    zones: true,
    rawPayload: true,
    createdAt: true,
    changeSource: true,
    originProvider: true,
    originExternalId: true,
  });

export type PreloadedZoneSettingVersionRow =
  Prisma.UserZoneSettingVersionGetPayload<{
    select: typeof REPLAY_ZONE_SETTING_VERSION_SELECT;
  }>;

type ZoneSettingVersionQueryPrisma = {
  $queryRaw?: <T = unknown>(query: Prisma.Sql) => Promise<T>;
  userZoneSettingVersion?: {
    findMany: (args: {
      where: Prisma.UserZoneSettingVersionWhereInput;
      orderBy: Prisma.UserZoneSettingVersionOrderByWithRelationInput;
      select: typeof REPLAY_ZONE_SETTING_VERSION_SELECT;
    }) => Promise<PreloadedZoneSettingVersionRow[]>;
  };
};

type RawZoneSettingVersionRow = {
  id: string;
  sportType: SportType;
  zoneType: ZoneType;
  benchmark: PreloadedZoneSettingVersionRow['benchmark'];
  zones: Prisma.JsonValue;
  rawAction: string | null;
  createdAt: Date;
  changeSource: PreloadedZoneSettingVersionRow['changeSource'];
  originProvider: PreloadedZoneSettingVersionRow['originProvider'];
  originExternalId: string | null;
};

/**
 * Loads zone setting versions needed for chronological replay without pulling
 * full `raw_payload` JSONB blobs through the Prisma Rust engine when `$queryRaw`
 * is available.
 *
 * Only `raw_payload->>'action'` is projected so delete tombstones
 * (`action === 'delete'`) remain 100% accurate. When `windowStart` is provided,
 * returns every version in `(windowStart, windowEnd]` plus the single most
 * recent baseline version (including a delete tombstone) per `(zone_type,
 * sport_type)` at or before `windowStart`.
 */
export async function loadReplayZoneSettingVersions(
  prisma: ZoneSettingVersionQueryPrisma,
  args: {
    userId: string;
    windowStart?: Date | null;
    windowEnd: Date;
    sportTypes?: readonly SportType[];
  },
): Promise<PreloadedZoneSettingVersionRow[]> {
  const hasRawQuery = typeof prisma.$queryRaw === 'function';
  if (hasRawQuery) {
    const sportFilter =
      args.sportTypes && args.sportTypes.length > 0
        ? Prisma.sql`AND sport_type::text = ANY(${[...args.sportTypes]}::text[])`
        : Prisma.empty;
    const rawRows = args.windowStart
      ? await prisma.$queryRaw!<RawZoneSettingVersionRow[]>(Prisma.sql`
          SELECT * FROM (
            (
              SELECT DISTINCT ON (zone_type, sport_type)
                id,
                sport_type::text AS "sportType",
                zone_type::text AS "zoneType",
                zone_base::text AS "benchmark",
                zones,
                CASE
                  WHEN jsonb_typeof(raw_payload) = 'object' THEN raw_payload ->> 'action'
                  ELSE NULL
                END AS "rawAction",
                created_at AS "createdAt",
                change_source::text AS "changeSource",
                origin_provider::text AS "originProvider",
                origin_external_id AS "originExternalId"
              FROM t_user_zone_setting_version
              WHERE user_id = ${args.userId}
                ${sportFilter}
                AND created_at <= (${args.windowStart}::timestamptz AT TIME ZONE 'UTC')
              ORDER BY zone_type, sport_type, created_at DESC, id DESC
            )
            UNION ALL
            (
              SELECT
                id,
                sport_type::text AS "sportType",
                zone_type::text AS "zoneType",
                zone_base::text AS "benchmark",
                zones,
                CASE
                  WHEN jsonb_typeof(raw_payload) = 'object' THEN raw_payload ->> 'action'
                  ELSE NULL
                END AS "rawAction",
                created_at AS "createdAt",
                change_source::text AS "changeSource",
                origin_provider::text AS "originProvider",
                origin_external_id AS "originExternalId"
              FROM t_user_zone_setting_version
              WHERE user_id = ${args.userId}
                ${sportFilter}
                AND created_at > (${args.windowStart}::timestamptz AT TIME ZONE 'UTC')
                AND created_at <= (${args.windowEnd}::timestamptz AT TIME ZONE 'UTC')
            )
          ) scoped
          ORDER BY "createdAt" DESC, id DESC
        `)
      : await prisma.$queryRaw!<RawZoneSettingVersionRow[]>(Prisma.sql`
          SELECT * FROM (
            SELECT DISTINCT ON (zone_type, sport_type)
              id,
              sport_type::text AS "sportType",
              zone_type::text AS "zoneType",
              zone_base::text AS "benchmark",
              zones,
              CASE
                WHEN jsonb_typeof(raw_payload) = 'object' THEN raw_payload ->> 'action'
                ELSE NULL
              END AS "rawAction",
              created_at AS "createdAt",
              change_source::text AS "changeSource",
              origin_provider::text AS "originProvider",
              origin_external_id AS "originExternalId"
            FROM t_user_zone_setting_version
            WHERE user_id = ${args.userId}
              ${sportFilter}
              AND created_at <= (${args.windowEnd}::timestamptz AT TIME ZONE 'UTC')
            ORDER BY zone_type, sport_type, created_at DESC, id DESC
          ) latest
          ORDER BY "createdAt" DESC, id DESC
        `);

    return rawRows.map((row) => ({
      id: row.id,
      sportType: row.sportType,
      zoneType: row.zoneType,
      benchmark: row.benchmark,
      zones: row.zones,
      rawPayload:
        row.rawAction != null
          ? ({ action: row.rawAction } as Prisma.JsonValue)
          : null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
      changeSource: row.changeSource,
      originProvider: row.originProvider,
      originExternalId: row.originExternalId,
    }));
  }

  if (typeof prisma.userZoneSettingVersion?.findMany !== 'function') {
    return [];
  }
  return prisma.userZoneSettingVersion.findMany({
    where: {
      userId: args.userId,
      ...(args.sportTypes && args.sportTypes.length > 0
        ? { sportType: { in: [...args.sportTypes] } }
        : {}),
      createdAt: { lte: args.windowEnd },
    },
    orderBy: { createdAt: 'desc' },
    select: REPLAY_ZONE_SETTING_VERSION_SELECT,
  });
}

export type PreloadedBodyMetricRow = {
  id: string;
  type: BodyMetricType;
  value: string | null;
  effectiveDate: Date;
  createdAt?: Date;
  changeSource: string | null;
  originProvider: string | null;
};

export type PreloadedHrPeakRow = {
  activityId: number;
  type?: PeakType | string;
  scaleType?: ScaleType | string;
  scaleValue: number;
  value: number | null;
};

export type ActivityFitnessContextPreload = {
  baseProfile?: ComposedProfileBase;
  analysisConfigVersions?: readonly UserAnalysisConfigVersion[];
  bodyMetrics?: readonly PreloadedBodyMetricRow[];
  zoneSettingVersions?: readonly PreloadedZoneSettingVersionRow[];
  fitnessMetrics?: readonly EffectiveFitnessMetricCandidate[];
  parquetFilesByActivityId?: ReadonlyMap<number, ActivityInputParquetRow[]>;
  lapsByActivityId?: ReadonlyMap<number, ActivityInputLapRow[]>;
  sourcesByActivityId?: ReadonlyMap<number, ActivityInputSourceRow[]>;
  measuredPowerAllowedByActivity?: ReadonlyMap<number, boolean>;
  hrPeaksByActivityId?: ReadonlyMap<number, readonly PreloadedHrPeakRow[]>;
  corroboratingHrPeakByActivity?: ReadonlyMap<number, number>;
};

const METRICS: readonly UserFitnessMetricType[] = [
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

function timelineSport(sport: SportType): FitnessTimelineSport {
  return sport === SportType.RUN ||
    sport === SportType.CYCLING ||
    sport === SportType.SWIM
    ? sport
    : 'UNKNOWN';
}

function timelineMetric(type: UserFitnessMetricType): FitnessTimelineMetric {
  return type as FitnessTimelineMetric;
}

function metricValue(
  resolved: ReturnType<FitnessTimelineProjector['resolve']>,
): ResolvedFitnessMetricValue {
  if (resolved.origin === 'UNAVAILABLE') {
    return {
      value: null,
      value2: null,
      source: 'UNAVAILABLE',
      effectiveAt: null,
      evidenceFingerprint: resolved.evidenceFingerprint,
      reason: resolved.reason,
    };
  }
  const source =
    resolved.origin === 'ACTIVITY_BOOTSTRAP'
      ? 'ACTIVITY_BOOTSTRAP'
      : resolved.origin === 'DEFAULT_RESTING_HEART_RATE'
        ? 'DEFAULT'
        : resolved.origin === 'AUTO'
          ? MetricSource.AUTO
          : MetricSource.MANUAL;
  return {
    value: resolved.value,
    value2: resolved.value2 ?? null,
    source,
    effectiveAt: resolved.effectiveAt,
    evidenceFingerprint: resolved.evidenceFingerprint,
    sourceMetricId:
      resolved.sourceMetricId ??
      (typeof resolved.sourceActivityIds?.[0] === 'number'
        ? `activity:${resolved.sourceActivityIds[0]}`
        : null),
  };
}

@Injectable()
export class ActivityFitnessContextResolverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    private readonly fingerprints: ActivityDependencyFingerprintService,
    private readonly analysisConfigs: UserAnalysisConfigService,
    private readonly inputFingerprints: ActivityInputFingerprintService,
  ) {}

  async resolve(args: {
    activity: {
      id: number;
      userId: string;
      sportType: SportType | null;
      sportDefinitionCode?: string | null;
      subSport?: number | null;
      timezone?: string | null;
      startTime: Date | null;
      endTime: Date | null;
      timerTime: number | null;
      elapsedTime: number | null;
      distance?: number | null;
      ascent?: number | null;
      descent?: number | null;
      poolLength?: number | null;
      poolLengthUnit?: string | null;
      numLaps?: number | null;
      numLengths?: number | null;
      numActiveLengths?: number | null;
      minPower?: number | null;
      maxPower?: number | null;
      avgPower?: number | null;
      avgCadence?: number | null;
      maxCadence?: number | null;
      avgHeartRate?: number | null;
      maxHeartRate?: number | null;
      minHeartRate?: number | null;
      maxSpeed?: number | null;
      avgSpeed?: number | null;
      cycles?: number | null;
      work?: number | null;
      strokes?: number | null;
      sessionRpe?: number | null;
      eftp: number | null;
      ecp: number | null;
      ewPrime: number | null;
      epmax: number | null;
    };
    projector: FitnessTimelineProjector;
    activityEstimates?: readonly FitnessTimelineObservation[];
    automaticMetricTypes?: readonly UserFitnessMetricType[];
    preloaded?: ActivityFitnessContextPreload;
  }) {
    const { activity, projector, preloaded } = args;
    if (!activity.startTime) throw new Error('ACTIVITY_START_TIME_REQUIRED');
    const sport = activity.sportType ?? SportType.UNKNOWN;
    const end =
      activity.endTime ??
      new Date(
        activity.startTime.getTime() +
          Math.max(activity.timerTime ?? 0, activity.elapsedTime ?? 0) * 1000,
      );
    const bootstraps = await this.bootstrap(activity, end, preloaded);
    const automaticMetricTypes = new Set(args.automaticMetricTypes ?? []);
    const activityEstimates = new Map<
      UserFitnessMetricType,
      FitnessTimelineObservation
    >();
    for (const estimate of args.activityEstimates ?? []) {
      if (
        !Number.isFinite(estimate.value) ||
        estimate.value <= 0 ||
        estimate.effectiveAt.getTime() !== end.getTime() ||
        !estimate.sourceActivityIds?.includes(activity.id) ||
        (estimate.sport !== 'UNKNOWN' &&
          estimate.sport !== timelineSport(sport))
      )
        continue;
      const type = estimate.metric as UserFitnessMetricType;
      // VO2_MAX consumes HEAVY output. Feeding this activity's previous
      // estimate back into its own context makes replay self-referential.
      if (METRICS.includes(type) && type !== UserFitnessMetricType.VO2_MAX) {
        activityEstimates.set(type, estimate);
      }
    }
    const validationContext: FitnessMetricValidationContext = {};
    const adoptedEstimateTypes = new Set<UserFitnessMetricType>();
    for (const type of METRICS) {
      const previous = projector.resolve({
        metric: timelineMetric(type),
        sport: timelineSport(sport),
        at: activity.startTime,
      });
      validationContext[type] = previous.value;
      const estimate = activityEstimates.get(type);
      if (
        estimate &&
        (previous.origin === 'UNAVAILABLE' ||
          (previous.origin === 'AUTO' &&
            automaticMetricTypes.has(type) &&
            (type !== UserFitnessMetricType.MAX_HR ||
              estimate.value > previous.value)))
      ) {
        adoptedEstimateTypes.add(type);
        validationContext[type] = estimate.value;
      }
    }
    for (const [type, estimate] of activityEstimates) {
      const validation = validateFitnessMetricCandidate(
        {
          type,
          value: estimate.value,
          value2: estimate.value2,
          sport: estimate.sport as SportType,
          source: MetricSource.AUTO,
        },
        validationContext,
      );
      if (!validation.valid) {
        activityEstimates.delete(type);
        continue;
      }
      bootstraps.set(type, estimate);
    }
    const metrics: Partial<
      Record<UserFitnessMetricType, ResolvedFitnessMetricValue>
    > = {};
    for (const type of METRICS) {
      const bootstrap = bootstraps.get(type);
      const estimate = activityEstimates.get(type);
      let resolved = projector.resolve({
        metric: timelineMetric(type),
        sport: timelineSport(sport),
        at: activity.startTime,
        bootstrap,
        allowRestingHrDefault: type === UserFitnessMetricType.RESTING_HR,
      });
      // An estimate derived before HEAVY belongs to this calculation only.
      // Never mutate the historical projector or replace an explicit input.
      if (estimate && adoptedEstimateTypes.has(type))
        resolved = { ...estimate, origin: 'ACTIVITY_BOOTSTRAP' };
      metrics[type] = metricValue(resolved);
    }

    const analysisConfig = preloaded?.analysisConfigVersions
      ? this.analysisConfigs.resolveFromVersionsOrDefault(
          preloaded.analysisConfigVersions,
          activity.startTime,
          preloaded.baseProfile?.loadSources ?? null,
        )
      : await this.analysisConfigs.resolveAt(
          activity.userId,
          activity.startTime,
        );

    const canComposeProfileFromPreload = Boolean(
      preloaded?.analysisConfigVersions && preloaded?.bodyMetrics,
    );
    const preloadedBodyRowsAtStart = preloaded?.bodyMetrics
      ? this.filterBodyMetricsAt(preloaded.bodyMetrics, activity.startTime)
      : null;

    const preloadedInputRow: PreloadedActivityInputRow | undefined =
      preloaded?.parquetFilesByActivityId &&
      preloaded?.lapsByActivityId &&
      preloaded?.sourcesByActivityId &&
      typeof this.inputFingerprints.resolveFromPreloaded === 'function'
        ? {
            id: activity.id,
            startTime: activity.startTime,
            endTime: activity.endTime,
            timezone: activity.timezone ?? null,
            sportType: activity.sportType,
            sportDefinitionCode: activity.sportDefinitionCode ?? null,
            subSport: activity.subSport ?? null,
            timerTime: activity.timerTime,
            elapsedTime: activity.elapsedTime,
            distance: activity.distance ?? null,
            ascent: activity.ascent ?? null,
            descent: activity.descent ?? null,
            poolLength: activity.poolLength ?? null,
            poolLengthUnit: activity.poolLengthUnit ?? null,
            numLaps: activity.numLaps ?? null,
            numLengths: activity.numLengths ?? null,
            numActiveLengths: activity.numActiveLengths ?? null,
            minPower: activity.minPower ?? null,
            maxPower: activity.maxPower ?? null,
            avgPower: activity.avgPower ?? null,
            avgCadence: activity.avgCadence ?? null,
            maxCadence: activity.maxCadence ?? null,
            avgHeartRate: activity.avgHeartRate ?? null,
            maxHeartRate: activity.maxHeartRate ?? null,
            minHeartRate: activity.minHeartRate ?? null,
            maxSpeed: activity.maxSpeed ?? null,
            avgSpeed: activity.avgSpeed ?? null,
            cycles: activity.cycles ?? null,
            work: activity.work ?? null,
            strokes: activity.strokes ?? null,
            sessionRpe: activity.sessionRpe ?? null,
            eftp: activity.eftp,
            ecp: activity.ecp,
            ewPrime: activity.ewPrime,
            epmax: activity.epmax,
            parquetFiles:
              preloaded.parquetFilesByActivityId.get(activity.id) ?? [],
            laps: preloaded.lapsByActivityId.get(activity.id) ?? [],
            activitySources:
              preloaded.sourcesByActivityId.get(activity.id) ?? [],
          }
        : undefined;

    const [composedProfile, inputFingerprints] = await Promise.all([
      canComposeProfileFromPreload
        ? Promise.resolve(
            composeUserProfile({
              sport: resolveComposedProfileSport(sport),
              base: {
                ...(preloaded!.baseProfile ?? {}),
                loadSources: analysisConfig.loadSources.join(','),
                altitudeOptimizationModel:
                  analysisConfig.altitudeOptimizationModel,
                altitudeThreshold: analysisConfig.altitudeThreshold,
                defaultVdotSource: analysisConfig.defaultVdotSource,
                vo2maxCorrectionFactor: analysisConfig.vo2maxCorrectionFactor,
                heartRateZoneModel: analysisConfig.heartRateZoneModel,
                paceZoneModel: analysisConfig.paceZoneModel,
                powerZoneModel: analysisConfig.powerZoneModel,
              },
              bodyMetrics: preloadedBodyRowsAtStart ?? [],
              fitnessMetrics: (preloaded!.fitnessMetrics ?? []).filter(
                (row) => row.recordedAt <= activity.startTime!,
              ),
              asOf: activity.startTime,
            }),
          )
        : this.users.getComposedUserProfile(
            activity.userId,
            sport,
            activity.startTime,
          ),
      preloadedInputRow
        ? Promise.resolve(
            this.inputFingerprints.resolveFromPreloaded(preloadedInputRow),
          )
        : this.inputFingerprints.resolve(activity.id),
    ]);
    const profile = composedProfile ?? {};
    const value = (type: UserFitnessMetricType) =>
      metrics[type]?.value ?? undefined;
    const value2 = (type: UserFitnessMetricType) =>
      metrics[type]?.value2 ?? undefined;
    const restingHeartRate = metrics[UserFitnessMetricType.RESTING_HR];
    const measuredRestingHeartRate =
      restingHeartRate?.source === 'DEFAULT'
        ? undefined
        : (restingHeartRate?.value ?? undefined);
    Object.assign(profile, {
      // Historical analysis must never inherit today's mutable global
      // calculation preferences from UserProfile. The version resolved at the
      // activity start is the sole source of truth for every HEAVY task.
      loadSources: analysisConfig.loadSources.join(','),
      altitudeOptimizationModel: analysisConfig.altitudeOptimizationModel,
      altitudeThreshold: analysisConfig.altitudeThreshold ?? undefined,
      defaultVdotSource: analysisConfig.defaultVdotSource,
      vo2maxCorrectionFactor:
        analysisConfig.vo2maxCorrectionFactor ?? undefined,
      heartRateZoneModel: analysisConfig.heartRateZoneModel,
      paceZoneModel: analysisConfig.paceZoneModel,
      powerZoneModel: analysisConfig.powerZoneModel,
      ftp: value(UserFitnessMetricType.FTP),
      cp: value(UserFitnessMetricType.CP),
      wPrime:
        value(UserFitnessMetricType.W_PRIME) ??
        value2(UserFitnessMetricType.CP),
      Pmax: value(UserFitnessMetricType.P_MAX),
      maxHeartRate: value(UserFitnessMetricType.MAX_HR),
      // The versioned 60 bpm default is a load-calculation fallback only.
      // It must not become a general profile value or affect HRR zones.
      restingHeartRate: measuredRestingHeartRate,
      lthr: value(UserFitnessMetricType.LTHR),
      cs: value(UserFitnessMetricType.CS),
      dPrime: value2(UserFitnessMetricType.CS),
      tp: value(UserFitnessMetricType.TP),
      vo2max: value(UserFitnessMetricType.VO2_MAX),
    });
    const [zones, bodyMetrics] = await Promise.all([
      this.resolveZones(
        activity.userId,
        sport,
        activity.startTime,
        {
          maxHeartRate: profile.maxHeartRate,
          restingHeartRate: profile.restingHeartRate,
          lthr: profile.lthr,
          ftp: profile.ftp,
          cp: profile.cp,
          cs: profile.cs,
          tp: profile.tp,
          vo2max: profile.vo2max,
          heartRateZoneModel: analysisConfig.heartRateZoneModel,
          powerZoneModel: analysisConfig.powerZoneModel,
          paceZoneModel: analysisConfig.paceZoneModel,
        },
        preloaded?.zoneSettingVersions,
      ),
      preloadedBodyRowsAtStart
        ? Promise.resolve(
            this.buildResolvedBodyMetrics(preloadedBodyRowsAtStart),
          )
        : this.resolveBodyMetrics(activity.userId, activity.startTime),
    ]);
    return this.fingerprints.resolve({
      resolutionVersion: FITNESS_CONTEXT_RESOLUTION_VERSION,
      activityId: activity.id,
      activityStart: activity.startTime,
      activityEnd: end,
      sport,
      profile,
      analysisConfig,
      inputFingerprints,
      metrics,
      zones,
      bodyMetrics,
    });
  }

  private async bootstrap(
    activity: {
      id: number;
      sportType: SportType | null;
      avgHeartRate?: number | null;
      eftp: number | null;
      ecp: number | null;
      ewPrime: number | null;
      epmax: number | null;
    },
    effectiveAt: Date,
    preloaded?: ActivityFitnessContextPreload,
  ) {
    const result = new Map<UserFitnessMetricType, FitnessTimelineObservation>();
    const sport = timelineSport(activity.sportType ?? SportType.UNKNOWN);
    const add = (
      type: UserFitnessMetricType,
      value: number | null,
      value2?: number | null,
    ) => {
      if (value == null || !Number.isFinite(value) || value <= 0) return;
      result.set(type, {
        metric: timelineMetric(type),
        sport,
        value,
        value2: value2 ?? null,
        effectiveAt,
        sourceActivityIds: [activity.id],
        evidenceFingerprint: fitnessTimelineFingerprint({
          version: FITNESS_TIMELINE_PROJECTION_VERSION,
          method: 'ACTIVITY_SELF_BOOTSTRAP',
          activityId: activity.id,
          type,
          value,
          value2: value2 ?? null,
        }),
      });
    };

    const hasPowerBootstrap =
      activity.eftp != null ||
      activity.ecp != null ||
      activity.ewPrime != null ||
      activity.epmax != null;
    if (hasPowerBootstrap) {
      let measuredPowerAllowed: boolean;
      if (preloaded?.measuredPowerAllowedByActivity?.has(activity.id)) {
        measuredPowerAllowed = Boolean(
          preloaded.measuredPowerAllowedByActivity.get(activity.id),
        );
      } else if (preloaded?.sourcesByActivityId) {
        measuredPowerAllowed = permitsMeasuredPowerFitness(
          resolveMeasuredPowerEvidence(
            preloaded.sourcesByActivityId.get(activity.id),
          ),
        );
      } else {
        const allowedMap = await loadMeasuredPowerAllowedByActivity(
          this.prisma,
          [activity.id],
        );
        measuredPowerAllowed = Boolean(allowedMap.get(activity.id));
      }
      if (measuredPowerAllowed) {
        add(UserFitnessMetricType.FTP, activity.eftp);
        add(UserFitnessMetricType.CP, activity.ecp, activity.ewPrime);
        add(UserFitnessMetricType.W_PRIME, activity.ewPrime);
        add(UserFitnessMetricType.P_MAX, activity.epmax);
      }
    }

    if (isEnduranceSportForMaxHr(activity.sportType)) {
      let max: number | null = null;
      let corroboratingPeak: number | null = null;
      if (preloaded?.hrPeaksByActivityId) {
        const peaks = preloaded.hrPeaksByActivityId.get(activity.id) ?? [];
        for (const row of peaks) {
          if (
            (row.type !== undefined && row.type !== PeakType.hr) ||
            (row.scaleType !== undefined && row.scaleType !== ScaleType.TIME) ||
            row.scaleValue !== MAX_HR_REQUIRED_SECONDS ||
            typeof row.value !== 'number' ||
            !Number.isFinite(row.value)
          ) {
            continue;
          }
          if (max === null || row.value > max) {
            max = row.value;
          }
        }
        corroboratingPeak =
          preloaded.corroboratingHrPeakByActivity?.get(activity.id) ??
          computeCorroboratingHrPeakByActivity(peaks).get(activity.id) ??
          null;
      } else if (
        typeof this.prisma.activityPeakMetric?.findMany === 'function'
      ) {
        const hrRows = await this.prisma.activityPeakMetric.findMany({
          where: {
            activityId: activity.id,
            type: PeakType.hr,
            scaleType: ScaleType.TIME,
            scaleValue: {
              in: [
                MAX_HR_REQUIRED_SECONDS,
                ...MAX_HR_CORROBORATING_WINDOW_SECONDS,
              ],
            },
          },
          select: {
            activityId: true,
            scaleValue: true,
            value: true,
          },
        });
        for (const row of hrRows) {
          if (
            row.scaleValue === MAX_HR_REQUIRED_SECONDS &&
            typeof row.value === 'number' &&
            Number.isFinite(row.value) &&
            (max === null || row.value > max)
          ) {
            max = row.value;
          }
        }
        corroboratingPeak =
          computeCorroboratingHrPeakByActivity(hrRows).get(activity.id) ?? null;
      } else {
        const maxHr = await this.prisma.activityPeakMetric.findFirst({
          where: {
            activityId: activity.id,
            type: PeakType.hr,
            scaleType: ScaleType.TIME,
            scaleValue: MAX_HR_REQUIRED_SECONDS,
            value: { gte: MAX_HR_MIN_BPM, lte: AUTO_MAX_HR_CEILING },
          },
          orderBy: { value: 'desc' },
        });
        max = maxHr?.value ?? null;
      }

      if (isPlausibleMaxHrPeak(max, activity.avgHeartRate, corroboratingPeak)) {
        result.set(UserFitnessMetricType.MAX_HR, {
          metric: 'MAX_HR',
          sport: 'UNKNOWN',
          value: Math.round(max!),
          value2: null,
          effectiveAt,
          sourceActivityIds: [activity.id],
          evidenceFingerprint: fitnessTimelineFingerprint({
            method: 'ACTIVITY_SELF_BOOTSTRAP',
            activityId: activity.id,
            type: 'MAX_HR',
            windowSeconds: MAX_HR_REQUIRED_SECONDS,
            value: max!,
          }),
        });
      }
    }
    return result;
  }

  private filterBodyMetricsAt(
    rows: readonly PreloadedBodyMetricRow[],
    at: Date,
  ): PreloadedBodyMetricRow[] {
    const cutoff = at.getTime();
    return rows.filter((row) => row.effectiveDate.getTime() <= cutoff);
  }

  private buildResolvedBodyMetrics(
    rows: readonly PreloadedBodyMetricRow[],
  ): ResolvedBodyMetricValue[] {
    const latest = new Map<BodyMetricType, PreloadedBodyMetricRow>();
    for (const row of rows) {
      if (!latest.has(row.type)) latest.set(row.type, row);
    }
    return Object.values(BodyMetricType).map((type) => {
      const row = latest.get(type);
      return {
        type,
        value: row?.value ?? null,
        effectiveAt: row?.effectiveDate ?? null,
        sourceId: row?.id ?? null,
        evidenceFingerprint: fitnessTimelineFingerprint({
          type,
          id: row?.id ?? null,
          value: row?.value ?? null,
          effectiveAt: row?.effectiveDate.toISOString() ?? null,
          changeSource: row?.changeSource ?? null,
          originProvider: row?.originProvider ?? null,
        }),
        reason: row ? null : 'BODY_METRIC_UNAVAILABLE',
      };
    });
  }

  private async resolveBodyMetrics(
    userId: string,
    at: Date,
  ): Promise<ResolvedBodyMetricValue[]> {
    const rows = await this.users.listBodyMetricEvidenceAt(userId, at);
    return this.buildResolvedBodyMetrics(rows);
  }

  private async resolveZones(
    userId: string,
    sport: SportType,
    at: Date,
    profile: {
      ftp?: number;
      cp?: number;
      maxHeartRate?: number;
      restingHeartRate?: number;
      lthr?: number;
      cs?: number;
      tp?: number;
      vo2max?: number;
      heartRateZoneModel?: HeartRateZoneModel;
      powerZoneModel?: PowerZoneModel;
      paceZoneModel?: PaceZoneModel;
    },
    preloadedZoneVersions?: readonly PreloadedZoneSettingVersionRow[],
  ): Promise<ResolvedZoneVersion[]> {
    const rows: readonly PreloadedZoneSettingVersionRow[] =
      preloadedZoneVersions
        ? preloadedZoneVersions.filter(
            (row) =>
              (row.sportType === sport ||
                row.sportType === SportType.UNKNOWN) &&
              row.createdAt.getTime() <= at.getTime(),
          )
        : await loadReplayZoneSettingVersions(this.prisma, {
            userId,
            sportTypes: [sport, SportType.UNKNOWN],
            windowEnd: at,
          });
    const isLiveSavedZoneVersion = (row?: PreloadedZoneSettingVersionRow) =>
      Boolean(
        row &&
        Array.isArray(row.zones) &&
        row.zones.length > 0 &&
        (row.rawPayload as { action?: unknown } | null)?.action !== 'delete',
      );
    const selected = new Map<
      ZoneType,
      PreloadedZoneSettingVersionRow | undefined
    >();
    for (const zoneType of Object.values(ZoneType)) {
      const sportRow = rows.find(
        (row) => row.zoneType === zoneType && row.sportType === sport,
      );
      const fallbackRow = rows.find(
        (row) =>
          row.zoneType === zoneType && row.sportType === SportType.UNKNOWN,
      );
      selected.set(
        zoneType,
        isLiveSavedZoneVersion(sportRow)
          ? sportRow
          : isLiveSavedZoneVersion(fallbackRow)
            ? fallbackRow
            : undefined,
      );
    }
    return [...selected.entries()].flatMap(([zoneType, row]) => {
      const saved = isLiveSavedZoneVersion(row);
      const generated = saved
        ? null
        : zoneType === ZoneType.HEART_RATE
          ? generateHeartRateZonesFromProfile(profile, sport)
          : zoneType === ZoneType.POWER
            ? generatePowerZonesFromProfile(
                {
                  FTP: profile.ftp,
                  CP: profile.cp,
                  powerZoneModel: profile.powerZoneModel,
                },
                sport,
              )
            : generatePaceZonesFromProfile(profile, sport);
      const raw: UserZoneSetting = saved
        ? {
            configurationSource: 'saved',
            benchmark: row!.benchmark,
            zones: row!.zones as unknown as UserZoneValue[],
          }
        : {
            ...generated,
            configurationSource: 'generated',
            model:
              zoneType === ZoneType.HEART_RATE
                ? profile.heartRateZoneModel
                : zoneType === ZoneType.POWER
                  ? profile.powerZoneModel
                  : profile.paceZoneModel,
            zones: generated?.zones ?? [],
          };
      const resolved = !saved
        ? raw.zones
        : zoneType === ZoneType.HEART_RATE
          ? resolveHeartRateSettings(raw, profile)
          : zoneType === ZoneType.POWER
            ? resolvePowerZoneSettings(raw, {
                FTP: profile.ftp,
                CP: profile.cp,
              })
            : resolvePaceZoneSettings(raw, { ...profile, sportType: sport });
      if (!resolved?.length) return [];
      const calculationFingerprint = fitnessTimelineFingerprint({
        zoneType,
        sport: saved ? row!.sportType : sport,
        benchmark: raw.benchmark,
        zones: resolved,
      });
      return [
        {
          zoneType,
          sport: saved ? row.sportType : sport,
          versionId: saved ? row.id : null,
          effectiveAt: saved ? row.createdAt : at,
          calculationFingerprint,
          provenanceFingerprint: fitnessTimelineFingerprint({
            calculationFingerprint,
            versionId: saved ? row.id : null,
            configurationSource: raw.configurationSource,
            model: raw.model,
            changeSource: saved ? row.changeSource : null,
            originProvider: saved ? row.originProvider : null,
            originExternalId: saved ? row.originExternalId : null,
          }),
          setting: { ...raw, zones: resolved },
        },
      ];
    });
  }
}
