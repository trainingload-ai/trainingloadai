import { SportType, UserFitnessMetricType } from '@prisma/client';
import { validateFitnessMetricCandidate } from './fitness-metric-validator';

export type EffectiveFitnessMetricCandidate = {
  recordedAt: Date;
  createdAt?: Date | null;
  source: string;
  sport: string;
  type: string;
  value?: unknown;
  value2?: unknown;
};

const LEGACY_MANUAL_BASELINE_CUTOFF_MS = Date.UTC(1970, 0, 2, 23, 59, 59, 999);
const LEGACY_SAME_DAY_MIDNIGHT_WINDOW_MS = 24 * 60 * 60 * 1000;

function isUtcMidnight(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

function isInitialManualBaseline(
  candidate: EffectiveFitnessMetricCandidate,
): boolean {
  return (
    candidate.source === 'MANUAL' &&
    candidate.recordedAt.getTime() <= LEGACY_MANUAL_BASELINE_CUTOFF_MS &&
    candidate.createdAt instanceof Date &&
    Number.isFinite(candidate.createdAt.getTime()) &&
    candidate.createdAt.getTime() > LEGACY_MANUAL_BASELINE_CUTOFF_MS
  );
}

function isLegacySameDayMidnightManual(
  candidate: EffectiveFitnessMetricCandidate,
): boolean {
  if (
    candidate.source !== 'MANUAL' ||
    !(candidate.createdAt instanceof Date) ||
    !Number.isFinite(candidate.createdAt.getTime()) ||
    !isUtcMidnight(candidate.recordedAt)
  ) {
    return false;
  }
  const deltaMs =
    candidate.createdAt.getTime() - candidate.recordedAt.getTime();
  return deltaMs > 0 && deltaMs < LEGACY_SAME_DAY_MIDNIGHT_WINDOW_MS;
}

function asUserFitnessMetricType(value: string): UserFitnessMetricType | null {
  return (Object.values(UserFitnessMetricType) as string[]).includes(value)
    ? (value as UserFitnessMetricType)
    : null;
}

function asSportType(value: string): SportType | null {
  return (Object.values(SportType) as string[]).includes(value)
    ? (value as SportType)
    : null;
}

/**
 * 从同一指标的手动与自动历史中选择当前生效值。
 *
 * 自动更新开关只控制后续是否允许写入 AUTO 记录，不参与读取优先级。
 * 读取时先保持运动专项优先于 legacy UNKNOWN，再按生效时间取最新值；
 * 时间完全相同时让用户手动值胜出。
 */
export function selectEffectiveFitnessMetric<
  T extends EffectiveFitnessMetricCandidate,
>(candidates: T[], type: string, preferredSport: string | null): T | undefined {
  const matchingType = candidates.filter((candidate) => {
    if (candidate.type !== type) return false;
    const metricType = asUserFitnessMetricType(candidate.type);
    const sport = asSportType(candidate.sport);
    if (!metricType) return false;
    if (
      !validateFitnessMetricCandidate({
        type: metricType,
        value: Number(candidate.value),
        sport,
        source: candidate.source,
      }).valid
    ) {
      return false;
    }
    return true;
  });
  const isAccountWide = type === UserFitnessMetricType.VO2_MAX;
  const unknownPool = matchingType.filter(
    (candidate) => candidate.sport === SportType.UNKNOWN,
  );
  const sportSpecific =
    !isAccountWide && preferredSport
      ? matchingType.filter((candidate) => candidate.sport === preferredSport)
      : [];
  const pool = isAccountWide
    ? unknownPool.length > 0
      ? unknownPool
      : matchingType
    : sportSpecific.length > 0
      ? sportSpecific
      : unknownPool;

  // Onboarding / first-time MANUAL metrics use recordedAt = 1970-01-01 as an
  // initial baseline so they cover historical activities. A historical AUTO
  // observation dated BEFORE the user authored that baseline (createdAt) must
  // never overwrite the user's explicit manual setting during history import.
  const latestManualBaselineAuthoredMs = pool.reduce((latest, candidate) => {
    if (!isInitialManualBaseline(candidate)) return latest;
    return Math.max(latest, candidate.createdAt!.getTime());
  }, 0);
  const eligiblePool =
    latestManualBaselineAuthoredMs > 0
      ? pool.filter(
          (candidate) =>
            candidate.source === 'MANUAL' ||
            candidate.recordedAt.getTime() >= latestManualBaselineAuthoredMs,
        )
      : pool;

  const effectiveTimestamp = (candidate: T): number =>
    isInitialManualBaseline(candidate) ||
    isLegacySameDayMidnightManual(candidate)
      ? candidate.createdAt!.getTime()
      : candidate.recordedAt.getTime();

  return [...eligiblePool].sort((left, right) => {
    const timeDifference = effectiveTimestamp(right) - effectiveTimestamp(left);
    if (timeDifference !== 0) return timeDifference;
    if (left.source === right.source) return 0;
    return left.source === 'MANUAL' ? -1 : 1;
  })[0];
}
