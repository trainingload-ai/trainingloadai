import { MetricSource, SportType, UserFitnessMetricType } from '@prisma/client';
import { isCalendarDayMidnightSnap } from '@/algorithm/causal-fitness-metric';
import { validateManualWeightKg } from '@/api/user/body-metric-validator';
import { validateFitnessMetricCandidate } from '@/api/user/fitness-metric-validator';
import { publicRuntimeText } from '@/utils/public-runtime-copy';

export type MonthlyBaselineMetric = 'RESTING_HR' | 'WEIGHT';

export type MonthlyBaselineSkipReason =
  | 'MANUAL_COOLDOWN'
  | 'RECENTLY_CALIBRATED'
  | 'INSUFFICIENT_SAMPLES'
  | 'OUTSIDE_PHYSIOLOGICAL_RANGE'
  | 'CONFLICTS_WITH_REFERENCE_METRIC'
  | 'ANOMALOUS_DELTA'
  | 'WITHIN_DEADBAND';

export type MonthlyBaselineSample = {
  dateKey: string;
  value: number;
};

export type MonthlyBaselineWindow = {
  cycleMonth: string;
  windowStartInclusive: string;
  windowEndInclusive: string;
  windowEndExclusive: string;
};

export type MonthlyBaselineReferenceMetrics = {
  maxHr?: number | null;
  lthr?: number | null;
};

export type LastAutoCalibrationInfo = {
  localDate: string;
  originExternalId?: string | null;
};

export type EvaluateMonthlyBaselineInput = {
  metric: MonthlyBaselineMetric;
  localToday: string;
  samples: readonly MonthlyBaselineSample[];
  sickDateKeys?: ReadonlySet<string>;
  currentValue: number | null;
  referenceMetrics?: MonthlyBaselineReferenceMetrics;
  lastManualDates?: readonly (string | null | undefined)[];
  lastAutoCalibration?: LastAutoCalibrationInfo | null;
};

export type MonthlyBaselineEvaluationResult =
  | {
      status: 'UPDATE';
      metric: MonthlyBaselineMetric;
      cycleMonth: string;
      windowStart: string;
      windowEnd: string;
      previousValue: number | null;
      candidateValue: number;
      sampleCount: number;
      retainedCount: number;
      outlierCount: number;
      illnessExcludedCount: number;
      mad: number;
    }
  | {
      status: 'SKIPPED';
      metric: MonthlyBaselineMetric;
      reason: MonthlyBaselineSkipReason;
      cycleMonth: string;
      windowStart: string;
      windowEnd: string;
      previousValue: number | null;
      candidateValue: number | null;
      sampleCount: number;
      retainedCount: number;
      outlierCount: number;
      illnessExcludedCount: number;
      validationReason?: string;
    };

export type MadFilterResult = {
  median: number;
  mad: number;
  rawMedian: number;
  retained: number[];
  outlierCount: number;
};

export const MONTHLY_BASELINE_WINDOW_DAYS = 30;
export const MONTHLY_BASELINE_COOLDOWN_DAYS = 30;
export const MONTHLY_BASELINE_ORIGIN_PREFIX = 'monthly-health-baseline';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const FLOAT_EPSILON = 1e-12;
const KG_TO_LB = 2.20462262185;

export const MONTHLY_BASELINE_RULES = {
  RESTING_HR: {
    minSamples: 10,
    madEpsilon: 1.0,
    madMultiplier: 2.5,
    minValue: 30,
    maxValue: 100,
    minMaxHrGap: 30,
    deadband: 2,
  },
  WEIGHT: {
    minSamples: 4,
    madEpsilon: 0.2,
    madMultiplier: 2.5,
    minValue: 30,
    maxValue: 250,
    maxRelativeDelta: 0.1,
    deadband: 0.5,
  },
} as const;

function parseDateKeyUtcMs(dateKey: string): number {
  if (!DATE_KEY_PATTERN.test(dateKey)) {
    throw new Error(`Invalid calendar date key: ${dateKey}`);
  }
  const ms = Date.parse(`${dateKey}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid calendar date key: ${dateKey}`);
  }
  return ms;
}

export function addCalendarDays(dateKey: string, deltaDays: number): string {
  const ms = parseDateKeyUtcMs(dateKey) + deltaDays * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

export function diffCalendarDays(
  laterDateKey: string,
  earlierDateKey: string,
): number {
  return Math.round(
    (parseDateKeyUtcMs(laterDateKey) - parseDateKeyUtcMs(earlierDateKey)) /
      DAY_MS,
  );
}

export function resolveMonthlyBaselineWindow(
  localToday: string,
): MonthlyBaselineWindow {
  parseDateKeyUtcMs(localToday);
  return {
    cycleMonth: localToday.slice(0, 7),
    windowStartInclusive: addCalendarDays(
      localToday,
      -MONTHLY_BASELINE_WINDOW_DAYS,
    ),
    windowEndInclusive: addCalendarDays(localToday, -1),
    windowEndExclusive: localToday,
  };
}

export function buildMonthlyBaselineOriginId(
  cycleMonth: string,
  metric: MonthlyBaselineMetric,
): string {
  return `${MONTHLY_BASELINE_ORIGIN_PREFIX}:${cycleMonth}:${metric}`;
}

export function buildMonthlyBaselineNotificationDedupeKey(
  cycleMonth: string,
  metrics: readonly MonthlyBaselineMetric[],
): string {
  const sorted = [...new Set(metrics)].sort().join('+');
  return `${MONTHLY_BASELINE_ORIGIN_PREFIX}:${cycleMonth}:${sorted}`;
}

/**
 * Ensures an AUTO fitness metric timestamp is not snapped to exact UTC midnight,
 * preserving eligibility for the causal fitness timeline invariant.
 */
export function ensureNonMidnightInstant(instant: Date): Date {
  if (isCalendarDayMidnightSnap(instant)) {
    return new Date(instant.getTime() + 1000);
  }
  return instant;
}

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    throw new Error('Cannot compute median of an empty array');
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * MAD-filtered median:
 * 1. M = median(X)
 * 2. MAD = median(|x_i - M|)
 * 3. Keep |x_i - M| <= multiplier * max(MAD, epsilon)
 * 4. Return median(X') if retained count meets the minimum threshold.
 */
export function computeMadFilteredMedian(
  values: readonly number[],
  options: {
    epsilon: number;
    minRetained?: number;
    multiplier?: number;
  },
): MadFilterResult | null {
  if (values.length === 0) return null;
  const rawMedian = computeMedian(values);
  const absDeviations = values.map((value) => Math.abs(value - rawMedian));
  const mad = computeMedian(absDeviations);
  const scale = Math.max(mad, options.epsilon);
  const threshold = (options.multiplier ?? 2.5) * scale;
  const retained = values.filter(
    (value) => Math.abs(value - rawMedian) <= threshold + FLOAT_EPSILON,
  );
  const minRequired = Math.max(
    1,
    options.minRetained ?? Math.ceil(values.length / 2),
  );
  if (retained.length < minRequired) {
    return null;
  }
  return {
    median: computeMedian(retained),
    mad,
    rawMedian,
    retained,
    outlierCount: values.length - retained.length,
  };
}

function roundCandidate(metric: MonthlyBaselineMetric, value: number): number {
  if (metric === 'RESTING_HR') {
    return Math.round(value);
  }
  return Math.round(value * 10) / 10;
}

function isWithinManualCooldown(
  localToday: string,
  lastManualDates?: readonly (string | null | undefined)[],
): boolean {
  if (!lastManualDates || lastManualDates.length === 0) return false;
  for (const dateKey of lastManualDates) {
    if (!dateKey || !DATE_KEY_PATTERN.test(dateKey)) continue;
    if (
      diffCalendarDays(localToday, dateKey) < MONTHLY_BASELINE_COOLDOWN_DAYS
    ) {
      return true;
    }
  }
  return false;
}

function isRecentlyCalibrated(
  localToday: string,
  cycleMonth: string,
  metric: MonthlyBaselineMetric,
  lastAutoCalibration?: LastAutoCalibrationInfo | null,
): boolean {
  if (!lastAutoCalibration) return false;
  const expectedOrigin = buildMonthlyBaselineOriginId(cycleMonth, metric);
  if (lastAutoCalibration.originExternalId === expectedOrigin) {
    return true;
  }
  if (!DATE_KEY_PATTERN.test(lastAutoCalibration.localDate)) {
    return false;
  }
  if (lastAutoCalibration.localDate.slice(0, 7) === cycleMonth) {
    return true;
  }
  return (
    diffCalendarDays(localToday, lastAutoCalibration.localDate) <
    MONTHLY_BASELINE_COOLDOWN_DAYS
  );
}

/**
 * Evaluates a single monthly health baseline metric using the 5-step spec:
 * - 30-day local window & illness day filtering (for RESTING_HR)
 * - MAD outlier-rejected median aggregation
 * - Physiological, reference metric, anomalous delta, and deadband guardrails
 * - 30-day manual override cooldown & monthly cycle idempotency
 */
export function evaluateMonthlyBaselineMetric(
  input: EvaluateMonthlyBaselineInput,
): MonthlyBaselineEvaluationResult {
  const { metric, localToday, currentValue } = input;
  const window = resolveMonthlyBaselineWindow(localToday);
  const baseSkipped = {
    status: 'SKIPPED' as const,
    metric,
    cycleMonth: window.cycleMonth,
    windowStart: window.windowStartInclusive,
    windowEnd: window.windowEndInclusive,
    previousValue: currentValue,
  };

  if (isWithinManualCooldown(localToday, input.lastManualDates)) {
    return {
      ...baseSkipped,
      reason: 'MANUAL_COOLDOWN',
      candidateValue: null,
      sampleCount: 0,
      retainedCount: 0,
      outlierCount: 0,
      illnessExcludedCount: 0,
    };
  }

  if (
    isRecentlyCalibrated(
      localToday,
      window.cycleMonth,
      metric,
      input.lastAutoCalibration,
    )
  ) {
    return {
      ...baseSkipped,
      reason: 'RECENTLY_CALIBRATED',
      candidateValue: null,
      sampleCount: 0,
      retainedCount: 0,
      outlierCount: 0,
      illnessExcludedCount: 0,
    };
  }

  // Deduplicate by calendar day within [localToday - 30d, localToday).
  const byDate = new Map<string, number>();
  for (const sample of input.samples) {
    if (!DATE_KEY_PATTERN.test(sample.dateKey)) continue;
    if (
      sample.dateKey < window.windowStartInclusive ||
      sample.dateKey >= window.windowEndExclusive
    ) {
      continue;
    }
    if (!Number.isFinite(sample.value) || sample.value <= 0) continue;
    byDate.set(sample.dateKey, sample.value);
  }

  let illnessExcludedCount = 0;
  const validValues: number[] = [];
  for (const [dateKey, value] of byDate.entries()) {
    if (metric === 'RESTING_HR' && input.sickDateKeys?.has(dateKey)) {
      illnessExcludedCount += 1;
      continue;
    }
    validValues.push(value);
  }

  const rules = MONTHLY_BASELINE_RULES[metric];
  if (validValues.length < rules.minSamples) {
    return {
      ...baseSkipped,
      reason: 'INSUFFICIENT_SAMPLES',
      candidateValue: null,
      sampleCount: validValues.length,
      retainedCount: 0,
      outlierCount: 0,
      illnessExcludedCount,
    };
  }

  const madResult = computeMadFilteredMedian(validValues, {
    epsilon: rules.madEpsilon,
    multiplier: rules.madMultiplier,
    minRetained: Math.ceil(validValues.length / 2),
  });
  if (!madResult) {
    return {
      ...baseSkipped,
      reason: 'INSUFFICIENT_SAMPLES',
      candidateValue: null,
      sampleCount: validValues.length,
      retainedCount: 0,
      outlierCount: 0,
      illnessExcludedCount,
    };
  }

  const candidateValue = roundCandidate(metric, madResult.median);
  const stats = {
    candidateValue,
    sampleCount: validValues.length,
    retainedCount: madResult.retained.length,
    outlierCount: madResult.outlierCount,
    illnessExcludedCount,
  };

  if (candidateValue < rules.minValue || candidateValue > rules.maxValue) {
    return {
      ...baseSkipped,
      ...stats,
      reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
    };
  }

  if (metric === 'RESTING_HR') {
    const maxHr = input.referenceMetrics?.maxHr;
    const lthr = input.referenceMetrics?.lthr;
    if (
      typeof maxHr === 'number' &&
      Number.isFinite(maxHr) &&
      maxHr > 0 &&
      candidateValue > maxHr - MONTHLY_BASELINE_RULES.RESTING_HR.minMaxHrGap
    ) {
      return {
        ...baseSkipped,
        ...stats,
        reason: 'CONFLICTS_WITH_REFERENCE_METRIC',
        validationReason: 'resting_hr_within_30bpm_of_max_hr',
      };
    }

    const validation = validateFitnessMetricCandidate(
      {
        type: UserFitnessMetricType.RESTING_HR,
        value: candidateValue,
        sport: SportType.UNKNOWN,
        source: MetricSource.AUTO,
      },
      {
        [UserFitnessMetricType.MAX_HR]: maxHr,
        [UserFitnessMetricType.LTHR]: lthr,
      },
    );
    if (validation.valid === false) {
      return {
        ...baseSkipped,
        ...stats,
        reason: 'CONFLICTS_WITH_REFERENCE_METRIC',
        validationReason: validation.reason,
      };
    }

    if (
      currentValue != null &&
      Number.isFinite(currentValue) &&
      Math.abs(candidateValue - currentValue) <
        MONTHLY_BASELINE_RULES.RESTING_HR.deadband
    ) {
      return {
        ...baseSkipped,
        ...stats,
        reason: 'WITHIN_DEADBAND',
      };
    }
  } else {
    const weightValidation = validateManualWeightKg(candidateValue);
    if (weightValidation.valid === false) {
      return {
        ...baseSkipped,
        ...stats,
        reason: 'OUTSIDE_PHYSIOLOGICAL_RANGE',
        validationReason: weightValidation.reason,
      };
    }

    if (
      currentValue != null &&
      Number.isFinite(currentValue) &&
      currentValue > 0
    ) {
      const relativeDelta =
        Math.abs(candidateValue - currentValue) / currentValue;
      if (
        relativeDelta >
        MONTHLY_BASELINE_RULES.WEIGHT.maxRelativeDelta + FLOAT_EPSILON
      ) {
        return {
          ...baseSkipped,
          ...stats,
          reason: 'ANOMALOUS_DELTA',
        };
      }
      if (
        Math.abs(candidateValue - currentValue) + FLOAT_EPSILON <
        MONTHLY_BASELINE_RULES.WEIGHT.deadband
      ) {
        return {
          ...baseSkipped,
          ...stats,
          reason: 'WITHIN_DEADBAND',
        };
      }
    }
  }

  return {
    status: 'UPDATE',
    metric,
    cycleMonth: window.cycleMonth,
    windowStart: window.windowStartInclusive,
    windowEnd: window.windowEndInclusive,
    previousValue: currentValue,
    candidateValue,
    sampleCount: validValues.length,
    retainedCount: madResult.retained.length,
    outlierCount: madResult.outlierCount,
    illnessExcludedCount,
    mad: madResult.mad,
  };
}

/**
 * Determines whether a user is due for a monthly calibration check at the current
 * local hour:
 * - Only runs during the configured local early-morning hour.
 * - First-time users are scanned on local day 1 of the month.
 * - Previously calibrated users are scanned on local day 1 OR once >= 30 days
 *   have elapsed since the last calibration in a prior month (handling short
 *   months such as February cleanly).
 */
export function isMonthlyBaselineDueForUser(args: {
  localDate: string;
  localHour: number;
  targetLocalHour: number;
  lastCalibratedLocalDates?: readonly (string | null | undefined)[];
}): boolean {
  if (args.localHour !== args.targetLocalHour) return false;
  if (!DATE_KEY_PATTERN.test(args.localDate)) return false;

  const isFirstOfMonth = args.localDate.endsWith('-01');
  if (isFirstOfMonth) return true;

  const currentMonth = args.localDate.slice(0, 7);
  const validDates = (args.lastCalibratedLocalDates ?? []).filter(
    (dateKey): dateKey is string =>
      typeof dateKey === 'string' && DATE_KEY_PATTERN.test(dateKey),
  );
  if (validDates.length === 0) return false;

  return validDates.some(
    (lastDate) =>
      lastDate.slice(0, 7) !== currentMonth &&
      diffCalendarDays(args.localDate, lastDate) >=
        MONTHLY_BASELINE_COOLDOWN_DAYS,
  );
}

export type MonthlyBaselineChangeSummary = {
  metric: MonthlyBaselineMetric;
  previousValue: number | null;
  nextValue: number;
};

function formatWeightForUnitSystem(
  weightKg: number,
  unitSystem: 'METRIC' | 'IMPERIAL',
): string {
  const converted = unitSystem === 'IMPERIAL' ? weightKg * KG_TO_LB : weightKg;
  const rounded = Math.round(converted * 10) / 10;
  return rounded.toFixed(1);
}

export function buildMonthlyBaselineNotificationCopy(args: {
  locale: string | null | undefined;
  unitSystem?: string | null;
  changes: readonly MonthlyBaselineChangeSummary[];
}): { title: string; bodyMarkdown: string } {
  const unitSystem: 'METRIC' | 'IMPERIAL' =
    args.unitSystem?.trim().toUpperCase() === 'IMPERIAL'
      ? 'IMPERIAL'
      : 'METRIC';
  const weightUnit = unitSystem === 'IMPERIAL' ? 'lb' : 'kg';

  const parts = args.changes.map((change) => {
    if (change.metric === 'RESTING_HR') {
      if (change.previousValue != null) {
        return publicRuntimeText(
          args.locale,
          'monthlyBaseline.restingHrChanged',
          {
            previous: Math.round(change.previousValue),
            next: Math.round(change.nextValue),
          },
        );
      }
      return publicRuntimeText(
        args.locale,
        'monthlyBaseline.restingHrInitial',
        {
          next: Math.round(change.nextValue),
        },
      );
    }

    const nextText = formatWeightForUnitSystem(change.nextValue, unitSystem);
    if (change.previousValue != null) {
      return publicRuntimeText(args.locale, 'monthlyBaseline.weightChanged', {
        previous: formatWeightForUnitSystem(change.previousValue, unitSystem),
        next: nextText,
        unit: weightUnit,
      });
    }
    return publicRuntimeText(args.locale, 'monthlyBaseline.weightInitial', {
      next: nextText,
      unit: weightUnit,
    });
  });

  const separator = publicRuntimeText(
    args.locale,
    'monthlyBaseline.itemSeparator',
  );
  return {
    title: publicRuntimeText(args.locale, 'monthlyBaseline.title'),
    bodyMarkdown: publicRuntimeText(args.locale, 'monthlyBaseline.body', {
      changes: parts.join(separator),
    }),
  };
}
