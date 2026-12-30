import {
  MetricSource,
  PeakType,
  Prisma,
  ScaleType,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import { calculateCp } from '@/algorithm/fitness-cp';
import {
  AUTO_MAX_HR_CEILING,
  validateFitnessMetricCandidate,
} from '@/api/user/fitness-metric-validator';
import {
  MIN_RELIABLE_POWER_COVERAGE,
  permitsMeasuredPowerFitness,
  resolveMeasuredPowerEvidence,
} from '@/training-load/measured-power-evidence';
import { resolveEffectiveActivityVo2Max } from './vo2max/vo2max-source';

export const MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE = 5_000;
export const CORROBORATING_HR_PEAK_QUERY_BATCH_SIZE = 5_000;
export const MEASURED_POWER_COVERAGE_SQL_MAX_LENGTH = 64;
/**
 * Bounded decimal/scientific numeric regex used in PostgreSQL `$queryRaw`
 * before casting `datasetQuality.powerCoverage` text to `numeric` so malformed
 * or huge-exponent strings never raise SQLSTATE `22003` / `22P02`.
 */
export const MEASURED_POWER_COVERAGE_SQL_REGEX =
  '^[+-]?([0-9]+(\\.[0-9]*)?|\\.[0-9]+)([eE][+-]?[0-9]{1,3})?$';

export const MAX_HR_MIN_BPM = 80;
export const MAX_HR_REQUIRED_SECONDS = 5;
export const MAX_HR_ENDURANCE_SPORTS: readonly SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
];
/**
 * Standard peak duration buckets (from STANDARD_PEAK_DURATIONS: 10s, 20s, 30s...)
 * used to corroborate a 5-second MAX_HR peak against transient optical HR spikes.
 */
export const MAX_HR_CORROBORATING_WINDOW_SECONDS: readonly number[] = [20, 30];

export const AUTO_TP_EXCLUDED_SPORT_DEFINITION_CODES: readonly string[] = [
  'WALKING',
  'HIKING',
];
const AUTO_TP_EXCLUDED_CODE_SET = new Set<string>(
  AUTO_TP_EXCLUDED_SPORT_DEFINITION_CODES,
);
const TP_EFFORT_MIN_MAX_HR_RATIO = 0.82;
const TP_EFFORT_MIN_LTHR_RATIO = 0.88;
const TP_EFFORT_HIGH_RPE_THRESHOLD = 7;

export type MeasuredPowerQueryPrisma = {
  $queryRaw?: <T = unknown>(query: Prisma.Sql) => Promise<T>;
  activitySource?: {
    findMany: (args: {
      where: {
        activityId: { in: number[] };
        isActive: boolean;
        isPrimary: boolean;
      };
      select: {
        activityId: true;
        metadata: true;
      };
    }) => Promise<Array<{ activityId: number; metadata?: unknown }>>;
  };
};

export function canQueryMeasuredPowerSources(
  prisma: MeasuredPowerQueryPrisma | null | undefined,
): boolean {
  return Boolean(
    typeof prisma?.$queryRaw === 'function' ||
    typeof prisma?.activitySource?.findMany === 'function',
  );
}

/**
 * Evaluates measured-power reliability per activity without loading full
 * `t_activity_source.metadata` JSONB blobs into the Node V8 heap when
 * PostgreSQL `$queryRaw` is available. Falls back to batched `findMany`
 * evaluation (releasing each batch immediately) in unit-test mocks without
 * `$queryRaw`.
 */
export async function loadMeasuredPowerAllowedByActivity(
  prisma: MeasuredPowerQueryPrisma,
  activityIds: readonly number[],
  batchSize = MEASURED_POWER_SOURCE_QUERY_BATCH_SIZE,
): Promise<Map<number, boolean>> {
  const allowedByActivity = new Map<number, boolean>();
  const uniqueIds = [...new Set(activityIds)].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  if (uniqueIds.length === 0) return allowedByActivity;

  const safeBatchSize = Math.max(1, Math.floor(batchSize));
  const hasRawQuery = typeof prisma.$queryRaw === 'function';
  const hasSourceFindMany =
    typeof prisma.activitySource?.findMany === 'function';

  for (let offset = 0; offset < uniqueIds.length; offset += safeBatchSize) {
    const chunk = uniqueIds.slice(offset, offset + safeBatchSize);

    if (hasRawQuery) {
      const rawRows = await prisma.$queryRaw!<
        Array<{ activityId: number; allowed: boolean | null }>
      >(Prisma.sql`
        SELECT
          activity_id AS "activityId",
          BOOL_OR(
            CASE
              WHEN jsonb_typeof(metadata::jsonb) = 'object'
               AND jsonb_typeof(metadata::jsonb -> 'datasetQuality') = 'object'
               AND jsonb_typeof(metadata::jsonb -> 'datasetQuality' -> 'powerCoverage') = 'number'
              THEN (
                (metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage')::numeric >= (${MIN_RELIABLE_POWER_COVERAGE})::numeric
                AND (metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage')::numeric <= 1::numeric
              )
              WHEN jsonb_typeof(metadata::jsonb) = 'object'
               AND jsonb_typeof(metadata::jsonb -> 'datasetQuality') = 'object'
               AND jsonb_typeof(metadata::jsonb -> 'datasetQuality' -> 'powerCoverage') = 'string'
               AND char_length(regexp_replace(metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage', '^\\s+|\\s+$', '', 'g')) <= ${MEASURED_POWER_COVERAGE_SQL_MAX_LENGTH}
               AND regexp_replace(metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage', '^\\s+|\\s+$', '', 'g') ~ ${MEASURED_POWER_COVERAGE_SQL_REGEX}
              THEN (
                (regexp_replace(metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage', '^\\s+|\\s+$', '', 'g'))::numeric >= (${MIN_RELIABLE_POWER_COVERAGE})::numeric
                AND (regexp_replace(metadata::jsonb -> 'datasetQuality' ->> 'powerCoverage', '^\\s+|\\s+$', '', 'g'))::numeric <= 1::numeric
              )
              ELSE FALSE
            END
          ) AS "allowed"
        FROM t_activity_source
        WHERE activity_id IN (${Prisma.join(chunk)})
          AND is_active = true
          AND is_primary = true
        GROUP BY activity_id
      `);
      if (Array.isArray(rawRows)) {
        for (const activityId of chunk) {
          allowedByActivity.set(activityId, false);
        }
        for (const row of rawRows) {
          allowedByActivity.set(Number(row.activityId), Boolean(row.allowed));
        }
        continue;
      }
    }

    if (!hasSourceFindMany) {
      for (const activityId of chunk) {
        allowedByActivity.set(activityId, false);
      }
      continue;
    }

    const sources = await prisma.activitySource!.findMany({
      where: {
        activityId: { in: chunk },
        isActive: true,
        isPrimary: true,
      },
      select: {
        activityId: true,
        metadata: true,
      },
    });
    // Bucket, evaluate, and discard metadata per batch so large JSON payloads
    // become eligible for GC before querying the next batch.
    const sourcesByActivity = new Map<number, Array<{ metadata?: unknown }>>();
    for (const source of sources) {
      const targetActivityId =
        typeof source.activityId === 'number'
          ? source.activityId
          : chunk.length === 1
            ? chunk[0]
            : undefined;
      if (targetActivityId === undefined) continue;
      const bucket = sourcesByActivity.get(targetActivityId);
      const entry = { metadata: source.metadata };
      if (bucket) bucket.push(entry);
      else sourcesByActivity.set(targetActivityId, [entry]);
    }
    for (const activityId of chunk) {
      allowedByActivity.set(
        activityId,
        permitsMeasuredPowerFitness(
          resolveMeasuredPowerEvidence(sourcesByActivity.get(activityId)),
        ),
      );
    }
  }
  return allowedByActivity;
}

export function isEnduranceSportForMaxHr(
  sport: SportType | null | undefined,
): boolean {
  return sport != null && MAX_HR_ENDURANCE_SPORTS.includes(sport);
}

/**
 * Shared plausibility gate for observed MAX_HR peaks across timeline replay,
 * orchestrator profile refresh, and single-activity bootstrap.
 */
export function isPlausibleMaxHrPeak(
  peakBpm: number | null | undefined,
  avgHeartRate: number | null | undefined,
  corroboratingLongerPeakBpm?: number | null,
): boolean {
  if (
    typeof peakBpm !== 'number' ||
    !Number.isFinite(peakBpm) ||
    peakBpm < MAX_HR_MIN_BPM ||
    peakBpm > AUTO_MAX_HR_CEILING
  ) {
    return false;
  }
  if (
    typeof avgHeartRate === 'number' &&
    Number.isFinite(avgHeartRate) &&
    avgHeartRate > 0 &&
    peakBpm - avgHeartRate > 70 &&
    peakBpm / avgHeartRate > 1.55
  ) {
    // Reject obvious optical HR sensor spikes (e.g. avgHr 126 bpm with a
    // transient 205-240 bpm spike on an easy jog/walk).
    return false;
  }
  if (
    typeof corroboratingLongerPeakBpm === 'number' &&
    Number.isFinite(corroboratingLongerPeakBpm) &&
    corroboratingLongerPeakBpm > 0 &&
    peakBpm - corroboratingLongerPeakBpm > 15
  ) {
    // A genuine 5s max HR peak must be corroborated by the activity's 20s/30s
    // standard HR peak within 15 bpm; sharper cliffs indicate optical spikes.
    return false;
  }
  return true;
}

export function computeCorroboratingHrPeakByActivity(
  peakRows: ReadonlyArray<{
    activityId: number;
    type?: PeakType | string;
    scaleType?: ScaleType | string;
    scaleValue: number;
    value: number | null;
  }>,
): Map<number, number> {
  const bestByActivity = new Map<number, number>();
  for (const row of peakRows) {
    if (
      (row.type !== undefined && row.type !== PeakType.hr) ||
      (row.scaleType !== undefined && row.scaleType !== ScaleType.TIME) ||
      !MAX_HR_CORROBORATING_WINDOW_SECONDS.includes(row.scaleValue) ||
      typeof row.value !== 'number' ||
      !Number.isFinite(row.value) ||
      row.value <= 0
    ) {
      continue;
    }
    const existing = bestByActivity.get(row.activityId);
    if (existing === undefined || row.value > existing) {
      bestByActivity.set(row.activityId, row.value);
    }
  }
  return bestByActivity;
}

export async function loadCorroboratingHrPeakByActivity(
  prisma: {
    activityPeakMetric?: {
      findMany?: (args: {
        where: {
          activityId: { in: number[] };
          type: PeakType;
          scaleType: ScaleType;
          scaleValue: { in: number[] };
        };
        select: {
          activityId: true;
          scaleValue: true;
          value: true;
        };
      }) => Promise<
        Array<{ activityId: number; scaleValue: number; value: number | null }>
      >;
    };
  },
  activityIds: readonly number[],
  batchSize = CORROBORATING_HR_PEAK_QUERY_BATCH_SIZE,
): Promise<Map<number, number>> {
  const uniqueIds = [...new Set(activityIds)].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  if (
    uniqueIds.length === 0 ||
    typeof prisma.activityPeakMetric?.findMany !== 'function'
  ) {
    return new Map();
  }
  const safeBatchSize = Math.max(1, Math.floor(batchSize));
  const bestByActivity = new Map<number, number>();
  for (let offset = 0; offset < uniqueIds.length; offset += safeBatchSize) {
    const chunk = uniqueIds.slice(offset, offset + safeBatchSize);
    const rows = await prisma.activityPeakMetric.findMany({
      where: {
        activityId: { in: chunk },
        type: PeakType.hr,
        scaleType: ScaleType.TIME,
        scaleValue: { in: [...MAX_HR_CORROBORATING_WINDOW_SECONDS] },
      },
      select: {
        activityId: true,
        scaleValue: true,
        value: true,
      },
    });
    const chunkBest = computeCorroboratingHrPeakByActivity(rows);
    for (const [activityId, peakValue] of chunkBest) {
      const existing = bestByActivity.get(activityId);
      if (existing === undefined || peakValue > existing) {
        bestByActivity.set(activityId, peakValue);
      }
    }
  }
  return bestByActivity;
}

/**
 * Determine whether a 5K peak run was clearly a low-effort easy jog that
 * should not overwrite or pollute AUTO threshold pace (TP).
 * Runs without HR data or with high subjective RPE (>= 7) are allowed.
 */
export function isLowEffortRunForAutoTp(args: {
  avgHeartRate?: number | null;
  sessionRpe?: number | null;
  maxHr?: number | null;
  lthr?: number | null;
}): boolean {
  const avgHr =
    typeof args.avgHeartRate === 'number' &&
    Number.isFinite(args.avgHeartRate) &&
    args.avgHeartRate > 0
      ? args.avgHeartRate
      : null;
  if (avgHr === null) return false;

  const rpe =
    typeof args.sessionRpe === 'number' && Number.isFinite(args.sessionRpe)
      ? args.sessionRpe
      : null;
  if (rpe !== null && rpe >= TP_EFFORT_HIGH_RPE_THRESHOLD) return false;

  const maxHr =
    typeof args.maxHr === 'number' &&
    Number.isFinite(args.maxHr) &&
    args.maxHr > 0
      ? args.maxHr
      : null;
  const lthr =
    typeof args.lthr === 'number' && Number.isFinite(args.lthr) && args.lthr > 0
      ? args.lthr
      : null;
  if (maxHr === null && lthr === null) return false;

  const belowMaxHr =
    maxHr !== null ? avgHr < maxHr * TP_EFFORT_MIN_MAX_HR_RATIO : true;
  const belowLthr =
    lthr !== null ? avgHr < lthr * TP_EFFORT_MIN_LTHR_RATIO : true;
  return belowMaxHr && belowLthr;
}

/**
 * Unified eligibility policy for AUTO Threshold Pace (TP) candidates.
 * Excludes WALKING/HIKING definitions and clearly low-effort easy runs.
 */
export function isEligibleAutoTpCandidate(args: {
  sportDefinitionCode?: string | null;
  avgHeartRate?: number | null;
  sessionRpe?: number | null;
  maxHr?: number | null;
  lthr?: number | null;
}): boolean {
  const code = args.sportDefinitionCode?.trim().toUpperCase();
  if (code && AUTO_TP_EXCLUDED_CODE_SET.has(code)) {
    return false;
  }
  return !isLowEffortRunForAutoTp({
    avgHeartRate: args.avgHeartRate,
    sessionRpe: args.sessionRpe,
    maxHr: args.maxHr,
    lthr: args.lthr,
  });
}

/**
 * Shared activity VO2Max resolution policy: prefer the frozen v4+ snapshot
 * value and fall back to computing from VO2Max candidates + config for legacy
 * rows without a v4 snapshot.
 */
export function resolveActivityVo2max(
  row: {
    vo2max?: Parameters<typeof resolveEffectiveActivityVo2Max>[0];
    fitnessMetricsSnapshot?: {
      resolutionVersion?: number | null;
      resolvedVo2maxValue?: number | null;
    } | null;
  },
  config: {
    defaultVdotSource?: string | null;
    vo2maxCorrectionFactor?: number | null;
  },
): number | null {
  const snapshot = row.fitnessMetricsSnapshot;
  if ((snapshot?.resolutionVersion ?? 0) >= 4) {
    return snapshot?.resolvedVo2maxValue ?? null;
  }
  return (
    resolveEffectiveActivityVo2Max(
      row.vo2max,
      config.defaultVdotSource,
      config.vo2maxCorrectionFactor,
    )?.value ?? null
  );
}

/**
 * Validates that a fitted CP/FTP/W'/Pmax tuple is internally consistent.
 * Returns the first rejection reason, or null when valid.
 */
export function getPowerModelRejectionReason(
  sport: SportType,
  model: {
    cp: number;
    ftp: number;
    wPrime?: number | null;
    pMax?: number | null;
  },
): string | null {
  const wPrime = model.wPrime != null && model.wPrime > 0 ? model.wPrime : null;
  const pMax = model.pMax != null && model.pMax > 0 ? model.pMax : null;
  const context = {
    [UserFitnessMetricType.CP]: model.cp,
    [UserFitnessMetricType.FTP]: model.ftp,
    ...(pMax != null ? { [UserFitnessMetricType.P_MAX]: pMax } : {}),
    ...(wPrime != null ? { [UserFitnessMetricType.W_PRIME]: wPrime } : {}),
  };
  const candidates: Array<{ type: UserFitnessMetricType; value: number }> = [
    { type: UserFitnessMetricType.CP, value: model.cp },
    { type: UserFitnessMetricType.FTP, value: model.ftp },
  ];
  if (pMax != null) {
    candidates.push({ type: UserFitnessMetricType.P_MAX, value: pMax });
  }
  if (wPrime != null) {
    candidates.push({ type: UserFitnessMetricType.W_PRIME, value: wPrime });
  }
  for (const candidate of candidates) {
    const validation = validateFitnessMetricCandidate(
      { ...candidate, sport, source: MetricSource.AUTO },
      context,
    );
    if (validation.valid === false) return validation.reason;
  }
  return null;
}

/**
 * Shared single-activity CP/FTP model estimation with mandatory measured-power
 * reliability guard and physiological consistency validation.
 */
export function estimateValidatedPowerModelFromPeaks(args: {
  sport: SportType;
  points: ReadonlyArray<{ seconds: number; value: number }>;
  measuredPowerAllowed: boolean;
  minPoints?: number;
}): ReturnType<typeof calculateCp> | null {
  if (!args.measuredPowerAllowed) return null;
  const validPoints = args.points.filter(
    (point) =>
      Number.isFinite(point.seconds) &&
      point.seconds > 0 &&
      Number.isFinite(point.value) &&
      point.value > 0,
  );
  if (validPoints.length < (args.minPoints ?? 5)) return null;
  const result = calculateCp(validPoints);
  if (!result.valid || !(result.cp > 0) || !(result.ftp > 0)) {
    return null;
  }
  if (
    getPowerModelRejectionReason(args.sport, {
      cp: result.cp,
      ftp: result.ftp,
      wPrime: result.wPrime,
      pMax: result.pMax,
    })
  ) {
    return null;
  }
  return result;
}
