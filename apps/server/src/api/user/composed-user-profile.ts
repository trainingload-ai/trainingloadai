import dayjs = require('dayjs');
import {
  BodyMetricType,
  Gender,
  MetricSource,
  SportType,
  UserFitnessMetricType,
  HeartRateZoneModel,
  PaceZoneModel,
  PowerZoneModel,
} from '@prisma/client';
import type { UserProfileResponse } from './user.interface';
import {
  selectEffectiveFitnessMetric,
  type EffectiveFitnessMetricCandidate,
} from './fitness-metric-selection';
import { AUTO_MAX_HR_CEILING } from './fitness-metric-validator';
import { FITNESS_TIMELINE_WINDOWS_DAYS } from '@/algorithm/fitness-timeline';
import { vVo2MaxFromVDOT } from '@/algorithm/vo2max';

/**
 * Maximum age for an automatic VO2_MAX reading before it degrades to
 * reference-only (aligned with TimeDecayEstimator VO2_MAX_TRUNCATION = 120d).
 */
export const AUTO_VO2_MAX_MAX_AGE_DAYS =
  FITNESS_TIMELINE_WINDOWS_DAYS.VO2_MAX_TRUNCATION;
export const AUTO_VO2_MAX_ANCHOR_DRIFT_RATIO = 0.25;
export const RUN_PACE_BENCHMARK_CONFLICT_DRIFT_RATIO = 0.2;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type RunPaceBenchmarkConflict = {
  code: 'RUN_PACE_BENCHMARK_CONFLICT';
  driftPct: number;
  tp: {
    speedMps: number;
    paceSecPerKm: number;
    displayPace: string;
    source: string | null;
  };
  vo2maxDanielsTPace: {
    vo2max: number;
    speedMps: number;
    paceSecPerKm: number;
    displayPace: string;
    source: string | null;
  };
  downstreamImpact: {
    paceZonesAndDynamicWorkouts: 'VO2_MAX_DANIELS' | 'TP' | 'CS';
    runningPaceLoadAndFixedPaceEstimate: 'TP_OR_CS';
  };
};

function formatSecPerKm(secPerKm: number): string {
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}/km`;
}

/**
 * Symmetrically detect a >20% running pace benchmark divergence between
 * effective Threshold Pace (TP) and Daniels T-pace derived from effective
 * VO2_MAX, regardless of MANUAL/AUTO source or recordedAt ordering.
 */
export function detectRunPaceBenchmarkConflict(args: {
  tpSpeedMps?: number | null;
  tpSource?: string | null;
  vo2max?: number | null;
  vo2maxSource?: string | null;
  activePaceZoneBenchmark?: string | null;
  driftThreshold?: number;
}): RunPaceBenchmarkConflict | null {
  const tpSpeedMps =
    typeof args.tpSpeedMps === 'number' &&
    Number.isFinite(args.tpSpeedMps) &&
    args.tpSpeedMps > 0
      ? args.tpSpeedMps
      : null;
  const vo2max =
    typeof args.vo2max === 'number' &&
    Number.isFinite(args.vo2max) &&
    args.vo2max > 0
      ? args.vo2max
      : null;
  if (tpSpeedMps === null || vo2max === null) return null;

  const danielsTSpeedMps = (vVo2MaxFromVDOT(vo2max) / 60) * 0.9;
  if (!Number.isFinite(danielsTSpeedMps) || danielsTSpeedMps <= 0) return null;

  const tpPaceSecPerKm = 1000 / tpSpeedMps;
  const danielsTPaceSecPerKm = 1000 / danielsTSpeedMps;
  const driftRatio =
    Math.abs(tpPaceSecPerKm - danielsTPaceSecPerKm) /
    Math.min(tpPaceSecPerKm, danielsTPaceSecPerKm);
  const threshold =
    args.driftThreshold ?? RUN_PACE_BENCHMARK_CONFLICT_DRIFT_RATIO;
  if (!Number.isFinite(driftRatio) || driftRatio <= threshold) return null;

  const activeBenchmark = String(args.activePaceZoneBenchmark ?? '')
    .trim()
    .toUpperCase();
  const paceZonesAndDynamicWorkouts: 'VO2_MAX_DANIELS' | 'TP' | 'CS' =
    activeBenchmark === 'TP'
      ? 'TP'
      : activeBenchmark === 'CS'
        ? 'CS'
        : 'VO2_MAX_DANIELS';

  return {
    code: 'RUN_PACE_BENCHMARK_CONFLICT',
    driftPct: Math.round(driftRatio * 1000) / 10,
    tp: {
      speedMps: Math.round(tpSpeedMps * 1000) / 1000,
      paceSecPerKm: Math.round(tpPaceSecPerKm),
      displayPace: formatSecPerKm(tpPaceSecPerKm),
      source: args.tpSource ?? null,
    },
    vo2maxDanielsTPace: {
      vo2max: Math.round(vo2max * 10) / 10,
      speedMps: Math.round(danielsTSpeedMps * 1000) / 1000,
      paceSecPerKm: Math.round(danielsTPaceSecPerKm),
      displayPace: formatSecPerKm(danielsTPaceSecPerKm),
      source: args.vo2maxSource ?? null,
    },
    downstreamImpact: {
      paceZonesAndDynamicWorkouts,
      runningPaceLoadAndFixedPaceEstimate: 'TP_OR_CS',
    },
  };
}

export const COMPOSED_PROFILE_SPORTS = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
] as const;
export type ComposedProfileSport = (typeof COMPOSED_PROFILE_SPORTS)[number];

export const PREFERRED_SPORTS = ['RUN', 'CYCLING', 'SWIM', 'STRENGTH'] as const;
export type PreferredSport = (typeof PREFERRED_SPORTS)[number];

export const LOAD_SOURCES = [
  'HEART_RATE',
  'POWER',
  'PACE',
  'SESSIONRPE',
] as const;
export type LoadSource = (typeof LOAD_SOURCES)[number];

export const DEFAULT_LOAD_SOURCES: LoadSource[] = [...LOAD_SOURCES];

export const DEFAULT_ZONE_MODELS = {
  heartRate: HeartRateZoneModel.MHR,
  pace: PaceZoneModel.DANIELS,
  power: PowerZoneModel.FRIEL,
} as const;

export const COMPOSED_BODY_METRIC_TYPES = [
  BodyMetricType.WEIGHT,
  BodyMetricType.HEIGHT,
  BodyMetricType.BIRTHDAY,
  BodyMetricType.GENDER,
  BodyMetricType.TIMEZONE,
] as const;

export type ComposedProfileBase = {
  preferredSports?: string | null;
  loadSources?: string | null;
  altitudeOptimizationModel?: string | null;
  altitudeThreshold?: number | null;
  defaultVdotSource?: string | null;
  vo2maxCorrectionFactor?: number | null;
  heartRateZoneModel?: HeartRateZoneModel | null;
  paceZoneModel?: PaceZoneModel | null;
  powerZoneModel?: PowerZoneModel | null;
} | null;

export type ComposedBodyMetric = {
  type: BodyMetricType;
  value: string | null;
};

/**
 * 解析组合档案运动类型。
 * @param sport - 运动类型。
 * @returns 组合档案运动类型。
 */
export function resolveComposedProfileSport(
  sport?: SportType | null,
): ComposedProfileSport | null {
  return sport === SportType.RUN ||
    sport === SportType.CYCLING ||
    sport === SportType.SWIM
    ? sport
    : null;
}

export function normalizePreferredSports(values: string[]): PreferredSport[] {
  const allowed = new Set<string>(PREFERRED_SPORTS);
  const parsed = values
    .map((value) => value.trim().toUpperCase())
    .filter((value): value is PreferredSport => allowed.has(value));
  return Array.from(new Set(parsed));
}

export function parsePreferredSportsCsv(raw?: string | null): PreferredSport[] {
  if (!raw) return [];
  return normalizePreferredSports(raw.split(','));
}

export function normalizeLoadSources(values: string[]): LoadSource[] {
  const allowed = new Set<string>(LOAD_SOURCES);
  const seen = new Set<LoadSource>();
  const normalized: LoadSource[] = [];
  for (const value of values) {
    const upper = value.trim().toUpperCase();
    if (!allowed.has(upper) || seen.has(upper as LoadSource)) continue;
    seen.add(upper as LoadSource);
    normalized.push(upper as LoadSource);
  }
  return normalized;
}

export function parseLoadSourcesCsv(raw?: string | null): LoadSource[] {
  if (!raw) return [...DEFAULT_LOAD_SOURCES];
  const parsed = normalizeLoadSources(raw.split(','));
  return parsed.length > 0 ? parsed : [...DEFAULT_LOAD_SOURCES];
}

/**
 * 构建用户健身指标查询条件。
 * @param userId - 用户 ID。
 * @param sport - 运动类型。
 * @param cutoff - 截止时间。
 * @returns 用户健身指标查询条件。
 */
export function composedFitnessMetricWhere(
  userId: string,
  sport: ComposedProfileSport | null,
  cutoff: Date,
) {
  const excludedDirtyAutoMetrics: Array<Record<string, unknown>> = [
    {
      type: UserFitnessMetricType.MAX_HR,
      source: MetricSource.AUTO,
      value: { gt: AUTO_MAX_HR_CEILING },
    },
  ];
  if (sport === SportType.RUN) {
    excludedDirtyAutoMetrics.push({
      type: UserFitnessMetricType.CS,
      sport: SportType.RUN,
      source: MetricSource.AUTO,
      value: { lt: 1.8 },
    });
  }
  return {
    userId,
    source: { in: [MetricSource.MANUAL, MetricSource.AUTO] },
    OR: sport
      ? [{ sport }, { sport: SportType.UNKNOWN }]
      : [{ sport: SportType.UNKNOWN }],
    NOT: excludedDirtyAutoMetrics,
    recordedAt: { lte: cutoff },
  };
}

export function thresholdPaceToMetersPerSecond(
  value?: number | null,
  value2?: number | null,
): number | undefined {
  if (typeof value2 === 'number' && Number.isFinite(value2) && value2 > 0) {
    return 1000 / value2;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 20 ? 1000 / value : value;
  }
  return undefined;
}

/**
 * 组合用户档案。
 * @param args - 参数。
 * @param args.sport - 运动类型。
 * @param args.base - 用户基本信息。
 * @param args.bodyMetrics - 用户身体指标。
 * @param args.fitnessMetrics - 健身指标。
 * @returns 组合后的用户档案。
 * @throws 如果用户基本信息、身体指标、健身指标不存在。
 */
export function composeUserProfile(args: {
  sport: ComposedProfileSport | null;
  base: ComposedProfileBase;
  bodyMetrics: ComposedBodyMetric[];
  fitnessMetrics: EffectiveFitnessMetricCandidate[];
  /** 档案被解析的真实时间点；历史活动的年龄必须以活动发生时为准。 */
  asOf?: Date;
}): UserProfileResponse {
  // 读取用户身体指标
  const body = readBodySnapshot(args.bodyMetrics, args.asOf);
  // 读取用户心率指标
  const heartRate = readHeartRateSnapshot(args.fitnessMetrics, args.sport);
  const power =
    args.sport === SportType.SWIM
      ? {}
      : readPowerSnapshot(args.fitnessMetrics, args.sport);
  const pace =
    args.sport === SportType.RUN || args.sport === SportType.SWIM
      ? readPaceSnapshot(
          args.fitnessMetrics,
          args.sport,
          args.asOf ?? new Date(),
          args.base?.paceZoneModel ?? DEFAULT_ZONE_MODELS.pace,
        )
      : null;
  const includeRunPrefs = args.sport === SportType.RUN || args.sport == null;
  const resolvedPaceZoneModel =
    pace?.effectivePaceZoneModel ??
    args.base?.paceZoneModel ??
    DEFAULT_ZONE_MODELS.pace;

  return {
    type: args.sport,
    preferredSports: parsePreferredSportsCsv(args.base?.preferredSports),
    ...body,
    equipmentWeight: undefined,
    bikeWeight: undefined,
    ...heartRate,
    ...power,
    ...(pace
      ? {
          cs: pace.cs,
          tp: pace.tp,
          dPrime: pace.dPrime,
          aerobicThresholdPaceSec: pace.aerobicThresholdPaceSec,
          vo2max: pace.vo2max,
          ...(pace.paceZoneBenchmarkFallback
            ? { paceZoneBenchmarkFallback: pace.paceZoneBenchmarkFallback }
            : {}),
        }
      : {}),
    loadSources: parseLoadSourcesCsv(args.base?.loadSources),
    altitudeOptimizationModel:
      args.base?.altitudeOptimizationModel ?? undefined,
    altitudeThreshold: args.base?.altitudeThreshold ?? undefined,
    defaultVdotSource: includeRunPrefs
      ? (args.base?.defaultVdotSource ?? undefined)
      : undefined,
    vo2maxCorrectionFactor: includeRunPrefs
      ? (args.base?.vo2maxCorrectionFactor ?? undefined)
      : undefined,
    heartRateZoneModel:
      args.base?.heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate,
    paceZoneModel: resolvedPaceZoneModel,
    powerZoneModel: args.base?.powerZoneModel ?? DEFAULT_ZONE_MODELS.power,
  };
}

function latestBodyByType(rows: ComposedBodyMetric[]) {
  const map = new Map<BodyMetricType, ComposedBodyMetric>();
  for (const row of rows) {
    if (!map.has(row.type)) map.set(row.type, row);
  }
  return map;
}

function optionalNumber(value: string | null | undefined) {
  return value ? Number(value) : undefined;
}

function readBodySnapshot(rows: ComposedBodyMetric[], asOf?: Date) {
  const map = latestBodyByType(rows);
  const birthday = map.get(BodyMetricType.BIRTHDAY)?.value;
  const birthDate =
    birthday && dayjs(String(birthday)).isValid()
      ? dayjs(String(birthday)).format('YYYY-MM-DD')
      : birthday
        ? String(birthday)
        : undefined;
  const genderValue = map.get(BodyMetricType.GENDER)?.value;
  return {
    weight: optionalNumber(map.get(BodyMetricType.WEIGHT)?.value),
    height: optionalNumber(map.get(BodyMetricType.HEIGHT)?.value),
    birthDate,
    age:
      birthDate && dayjs(birthDate).isValid()
        ? dayjs(asOf ?? new Date()).diff(dayjs(birthDate), 'year')
        : undefined,
    gender: genderValue
      ? (String(genderValue).toLowerCase() as Gender)
      : undefined,
    timezone: map.get(BodyMetricType.TIMEZONE)?.value
      ? String(map.get(BodyMetricType.TIMEZONE)?.value)
      : undefined,
  };
}

function metricValue(
  rows: EffectiveFitnessMetricCandidate[],
  type: UserFitnessMetricType,
  sport: ComposedProfileSport | null,
) {
  return selectEffectiveFitnessMetric(rows, type, sport);
}

function readHeartRateSnapshot(
  rows: EffectiveFitnessMetricCandidate[],
  sport: ComposedProfileSport | null,
) {
  return {
    maxHeartRate: numericMetricValue(
      metricValue(rows, UserFitnessMetricType.MAX_HR, sport)?.value,
    ),
    restingHeartRate: numericMetricValue(
      metricValue(rows, UserFitnessMetricType.RESTING_HR, sport)?.value,
    ),
    lthr: numericMetricValue(
      metricValue(rows, UserFitnessMetricType.LTHR, sport)?.value,
    ),
  };
}

function numericMetricValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function readPowerSnapshot(
  rows: EffectiveFitnessMetricCandidate[],
  sport: ComposedProfileSport | null,
) {
  const ftp = metricValue(rows, UserFitnessMetricType.FTP, sport);
  const cp = metricValue(rows, UserFitnessMetricType.CP, sport);
  const wPrime = metricValue(rows, UserFitnessMetricType.W_PRIME, sport);
  const pmax = metricValue(rows, UserFitnessMetricType.P_MAX, sport);
  return {
    ftp: ftp ? numericMetricValue(ftp.value) : undefined,
    cp: cp ? numericMetricValue(cp.value) : undefined,
    wPrime:
      numericMetricValue(wPrime?.value) ??
      numericMetricValue(cp?.value2) ??
      undefined,
    Pmax: pmax ? numericMetricValue(pmax.value) : undefined,
  };
}

function readPaceSnapshot(
  rows: EffectiveFitnessMetricCandidate[],
  sport: typeof SportType.RUN | typeof SportType.SWIM,
  asOf: Date,
  requestedPaceZoneModel: PaceZoneModel,
) {
  const cs = metricValue(rows, UserFitnessMetricType.CS, sport);
  const tp = metricValue(rows, UserFitnessMetricType.TP, sport);
  const aet =
    sport === SportType.RUN
      ? metricValue(rows, UserFitnessMetricType.AET_PACE, sport)
      : undefined;
  const vo2maxMetric =
    sport === SportType.RUN
      ? metricValue(rows, UserFitnessMetricType.VO2_MAX, sport)
      : undefined;
  const csValue = cs ? numericMetricValue(cs.value) : undefined;
  const tpValue = thresholdPaceToMetersPerSecond(
    numericMetricValue(tp?.value),
    numericMetricValue(tp?.value2),
  );
  let vo2maxValue = vo2maxMetric
    ? numericMetricValue(vo2maxMetric.value)
    : undefined;
  let effectivePaceZoneModel: PaceZoneModel | undefined;
  let paceZoneBenchmarkFallback:
    | UserProfileResponse['paceZoneBenchmarkFallback']
    | undefined;

  // Automatic VO2_MAX is computed by TimeDecayEstimator over a 120-day window.
  // When no recent activity produces a fresh estimate, do not let an expired or
  // contradictory AUTO VO2_MAX override current running pace zones (MANUAL
  // entries are never auto-expired).
  if (
    sport === SportType.RUN &&
    vo2maxMetric?.source === MetricSource.AUTO &&
    typeof vo2maxValue === 'number' &&
    vo2maxValue > 0
  ) {
    const ageDays =
      (asOf.getTime() - vo2maxMetric.recordedAt.getTime()) / MS_PER_DAY;
    const anchorMetric = tpValue ? tp : csValue ? cs : undefined;
    const anchorSpeedMps = tpValue ?? csValue;
    const danielsTSpeedMps = (vVo2MaxFromVDOT(vo2maxValue) / 60) * 0.9;
    const danielsTPaceSecPerKm =
      danielsTSpeedMps > 0 ? 1000 / danielsTSpeedMps : null;
    const anchorPaceSecPerKm =
      anchorSpeedMps && anchorSpeedMps > 0 ? 1000 / anchorSpeedMps : null;
    const driftRatio =
      danielsTPaceSecPerKm && anchorPaceSecPerKm
        ? Math.abs(anchorPaceSecPerKm - danielsTPaceSecPerKm) /
          Math.min(anchorPaceSecPerKm, danielsTPaceSecPerKm)
        : null;
    const anchorIsNewer = Boolean(
      anchorMetric &&
      anchorMetric.recordedAt.getTime() > vo2maxMetric.recordedAt.getTime(),
    );
    const isStale = ageDays > AUTO_VO2_MAX_MAX_AGE_DAYS;
    const isContradictory = Boolean(
      anchorIsNewer &&
      driftRatio != null &&
      driftRatio > AUTO_VO2_MAX_ANCHOR_DRIFT_RATIO,
    );
    if (isStale || isContradictory) {
      const excludedVo2max = vo2maxValue;
      vo2maxValue = undefined;
      const fallbackBenchmark: 'TP' | 'CS' | null = tpValue
        ? 'TP'
        : csValue
          ? 'CS'
          : null;
      if (
        requestedPaceZoneModel === PaceZoneModel.DANIELS &&
        fallbackBenchmark === 'TP'
      ) {
        effectivePaceZoneModel = PaceZoneModel.FRIEL;
      }
      paceZoneBenchmarkFallback = {
        code: isStale ? 'STALE_AUTO_VO2MAX' : 'CONTRADICTORY_AUTO_VO2MAX',
        staleReferenceOnly: true,
        excludedVo2max,
        excludedRecordedAt: vo2maxMetric.recordedAt.toISOString(),
        fallbackBenchmark,
      };
    }
  }

  return {
    cs: csValue,
    tp: tpValue,
    dPrime: numericMetricValue(cs?.value2),
    aerobicThresholdPaceSec: aet ? numericMetricValue(aet.value) : undefined,
    vo2max: vo2maxValue,
    effectivePaceZoneModel,
    paceZoneBenchmarkFallback,
  };
}
