import { resolveEffectiveAiSportType } from './ai-activity-sport.util';

export const ACTIVITY_INTENSITY_MIN_DURATION_SEC = 15 * 60;

export const ACTIVITY_INTENSITY_PEAK_SCALES = {
  hrTimeSec: [300, 600, 1200] as const,
  paceDistanceM: [1000, 3000, 5000] as const,
  powerTimeSec: [300, 600] as const,
} as const;

export type PeakWindow = {
  value: number;
  windowMin?: string;
};

export type PacePeakWindow = {
  pacePerKm: string;
  windowMin?: string;
};

export type PowerPeakWindow = {
  value: number;
  windowMin?: string;
};

export type ActivityIntensityZoneMinutes = {
  hrZ3?: number;
  hrZ4Plus?: number;
  hrZ4PlusPct?: number;
  paceZ3Plus?: number;
  powerZ4Plus?: number;
  powerZ4PlusPct?: number;
};

export type ActivityIntensityPeaks = {
  hr5m?: PeakWindow;
  hr10m?: PeakWindow;
  hr20m?: PeakWindow;
  pace1km?: PacePeakWindow;
  pace3km?: PacePeakWindow;
  pace5km?: PacePeakWindow;
  power5m?: PowerPeakWindow;
  power10m?: PowerPeakWindow;
};

export type ActivityIntensityDistribution = {
  hrQ25?: number;
  hrMed?: number;
  hrQ75?: number;
  paceQ25?: string;
  paceMed?: string;
  paceQ75?: string;
};

export type ActivityIntensityVariability = {
  viPace?: number;
  viPower?: number;
  paHrPct?: number;
};

/**
 * Pure objective precomputed intensity facts for an endurance activity.
 * Deliberately contains zero hardcoded workout-pattern classifiers or labels.
 */
export type ActivityIntensityFacts = {
  avgPacePerKm?: string;
  maxHr?: number;
  lthr?: number;
  intensityFactor?: number;
  trainingEffect?: number;
  recoveryHours?: number;
  zoneMinutes?: ActivityIntensityZoneMinutes;
  peaks?: ActivityIntensityPeaks;
  distribution?: ActivityIntensityDistribution;
  variability?: ActivityIntensityVariability;
};

export type ActivityIntensityZoneRow = {
  zoneType: string;
  order: number;
  duration?: number | null;
  percent?: number | null;
};

export type ActivityIntensityPeakRow = {
  type: string;
  scaleType: string;
  scaleValue: number;
  value?: number | null;
  startElapsedSec?: number | null;
  endElapsedSec?: number | null;
};

export type ActivityIntensityDistributionRow = {
  metric: string;
  unit?: string | null;
  q25?: number | null;
  median?: number | null;
  q75?: number | null;
};

export type ActivityIntensityFactsInput = {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  dataAvailability?: string | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  durationMinutes?: number | null;
  distance?: number | null;
  avgSpeed?: number | null;
  maxHeartRate?: number | null;
  viPace?: number | null;
  paHr?: number | null;
  lthrValue?: number | null;
  intensityFactor?: number | null;
  variabilityIndex?: number | null;
  trainingEffect?: number | null;
  recoveryHours?: number | null;
  zones?: ReadonlyArray<ActivityIntensityZoneRow> | null;
  peaks?: ReadonlyArray<ActivityIntensityPeakRow> | null;
  distributions?: ReadonlyArray<ActivityIntensityDistributionRow> | null;
};

const EXCLUDED_STRENGTH_SPORTS = new Set([
  'STRENGTH',
  'STRENGTH_TRAINING',
  'WEIGHT_TRAINING',
  'FUNCTIONAL_STRENGTH_TRAINING',
  'CORE_TRAINING',
]);

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function plausibleHr(value: unknown): number | undefined {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0 || parsed > 250) return undefined;
  return Math.round(parsed);
}

function plausiblePower(value: unknown): number | undefined {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0 || parsed > 3000) return undefined;
  return Math.round(parsed);
}

/**
 * Format running pace in seconds/km as "M:SS/km", rounding whole seconds
 * first so boundary values like 299.8s become "5:00/km" rather than "4:60/km".
 */
export function formatPaceSecPerKm(secPerKm: number): string | undefined {
  if (!Number.isFinite(secPerKm) || secPerKm < 90 || secPerKm > 2400) {
    return undefined;
  }
  const rounded = Math.round(secPerKm);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}/km`;
}

export function formatPaceFromSpeedMps(speedMps: unknown): string | undefined {
  const parsed = finiteNumber(speedMps);
  if (parsed == null || parsed <= 0) return undefined;
  return formatPaceSecPerKm(1000 / parsed);
}

function formatPaceDistributionValue(
  value: unknown,
  unit?: string | null,
): string | undefined {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0) return undefined;
  const normalizedUnit = String(unit ?? '')
    .trim()
    .toLowerCase();
  if (normalizedUnit === 'm/s') {
    return formatPaceSecPerKm(1000 / parsed);
  }
  if (normalizedUnit === 's/km' || normalizedUnit === 'sec/km') {
    return formatPaceSecPerKm(parsed);
  }
  // `ActivityStatisticsTask` stores PACE distributions in `s/m` (1 / speedMps).
  if (normalizedUnit === 's/m' || normalizedUnit === 'sec/m' || parsed < 5) {
    return formatPaceSecPerKm(parsed * 1000);
  }
  return formatPaceSecPerKm(parsed);
}

/**
 * Convert peak start/end elapsed seconds into a compact objective minute span
 * (e.g. "54-64m") so the model can see where the peak occurred without labels.
 */
export function formatPeakWindowMinutes(
  startElapsedSec: unknown,
  endElapsedSec: unknown,
): string | undefined {
  const start = finiteNumber(startElapsedSec);
  const end = finiteNumber(endElapsedSec);
  if (start == null || end == null || start < 0 || end <= start) {
    return undefined;
  }
  const startMin = Math.max(0, Math.round(start / 60));
  const endMin = Math.max(startMin, Math.round(end / 60));
  if (endMin <= 0) return undefined;
  return `${startMin}-${endMin}m`;
}

export function isStrengthActivityForIntensityFacts(
  sportType?: string | null,
  sportDefinitionCode?: string | null,
): boolean {
  const effective = resolveEffectiveAiSportType(sportType, sportDefinitionCode);
  return EXCLUDED_STRENGTH_SPORTS.has(effective);
}

export function isRunningSportForIntensityFacts(
  sportType?: string | null,
  sportDefinitionCode?: string | null,
): boolean {
  return resolveEffectiveAiSportType(sportType, sportDefinitionCode) === 'RUN';
}

export function resolveActivityDurationSeconds(input: {
  timerTime?: number | null;
  elapsedTime?: number | null;
  durationMinutes?: number | null;
}): number | null {
  const timer = finiteNumber(input.timerTime);
  if (timer != null && timer > 0) return timer;
  const elapsed = finiteNumber(input.elapsedTime);
  if (elapsed != null && elapsed > 0) return elapsed;
  const minutes = finiteNumber(input.durationMinutes);
  if (minutes != null && minutes > 0) return minutes * 60;
  return null;
}

export function isEligibleForIntensityFacts(input: {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  dataAvailability?: string | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  durationMinutes?: number | null;
}): boolean {
  if (
    String(input.dataAvailability ?? '')
      .trim()
      .toUpperCase() === 'SUMMARY_ONLY'
  ) {
    return false;
  }
  if (
    isStrengthActivityForIntensityFacts(
      input.sportType,
      input.sportDefinitionCode,
    )
  ) {
    return false;
  }
  const durationSec = resolveActivityDurationSeconds(input);
  if (
    durationSec != null &&
    durationSec < ACTIVITY_INTENSITY_MIN_DURATION_SEC
  ) {
    return false;
  }
  return true;
}

function buildZoneMinutes(
  zones: ReadonlyArray<ActivityIntensityZoneRow> | null | undefined,
  isRunning: boolean,
): ActivityIntensityZoneMinutes | undefined {
  if (!zones?.length) return undefined;

  let hrZ3Sec = 0;
  let hrZ4PlusSec = 0;
  let hrTotalSec = 0;
  let hrZ4PlusPctSum = 0;
  let hrHasPct = false;

  let paceZ3PlusSec = 0;

  let powerZ4PlusSec = 0;
  let powerTotalSec = 0;
  let powerZ4PlusPctSum = 0;
  let powerHasPct = false;

  for (const row of zones) {
    const type = String(row.zoneType ?? '').toUpperCase();
    const order = finiteNumber(row.order);
    const duration = finiteNumber(row.duration) ?? 0;
    const percent = finiteNumber(row.percent);
    if (order == null || duration < 0) continue;

    if (type === 'HEART_RATE') {
      hrTotalSec += duration;
      if (order === 3) hrZ3Sec += duration;
      if (order >= 4) {
        hrZ4PlusSec += duration;
        if (percent != null && percent >= 0) {
          hrZ4PlusPctSum += percent;
          hrHasPct = true;
        }
      }
    } else if (type === 'PACE' && isRunning) {
      if (order >= 3) paceZ3PlusSec += duration;
    } else if (type === 'POWER') {
      powerTotalSec += duration;
      if (order >= 4) {
        powerZ4PlusSec += duration;
        if (percent != null && percent >= 0) {
          powerZ4PlusPctSum += percent;
          powerHasPct = true;
        }
      }
    }
  }

  const result: ActivityIntensityZoneMinutes = {};

  if (hrZ3Sec >= 60) {
    result.hrZ3 = Math.round(hrZ3Sec / 60);
  }
  if (hrZ4PlusSec >= 60) {
    result.hrZ4Plus = Math.round(hrZ4PlusSec / 60);
    const pct = hrHasPct
      ? hrZ4PlusPctSum
      : hrTotalSec > 0
        ? (hrZ4PlusSec / hrTotalSec) * 100
        : 0;
    const roundedPct = Math.round(pct);
    if (roundedPct >= 1) {
      result.hrZ4PlusPct = Math.min(100, roundedPct);
    }
  }
  if (paceZ3PlusSec >= 60) {
    result.paceZ3Plus = Math.round(paceZ3PlusSec / 60);
  }
  if (powerZ4PlusSec >= 60) {
    result.powerZ4Plus = Math.round(powerZ4PlusSec / 60);
    const pct = powerHasPct
      ? powerZ4PlusPctSum
      : powerTotalSec > 0
        ? (powerZ4PlusSec / powerTotalSec) * 100
        : 0;
    const roundedPct = Math.round(pct);
    if (roundedPct >= 1) {
      result.powerZ4PlusPct = Math.min(100, roundedPct);
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

function buildPeaks(
  peaks: ReadonlyArray<ActivityIntensityPeakRow> | null | undefined,
  isRunning: boolean,
): ActivityIntensityPeaks | undefined {
  if (!peaks?.length) return undefined;

  const result: ActivityIntensityPeaks = {};

  for (const row of peaks) {
    const type = String(row.type ?? '').toLowerCase();
    const scaleType = String(row.scaleType ?? '').toUpperCase();
    const scaleValue = finiteNumber(row.scaleValue);
    if (scaleValue == null) continue;
    const windowMin = formatPeakWindowMinutes(
      row.startElapsedSec,
      row.endElapsedSec,
    );

    if (type === 'hr' && scaleType === 'TIME') {
      const value = plausibleHr(row.value);
      if (value == null) continue;
      const entry: PeakWindow = {
        value,
        ...(windowMin ? { windowMin } : {}),
      };
      if (scaleValue === 300) result.hr5m = entry;
      else if (scaleValue === 600) result.hr10m = entry;
      else if (scaleValue === 1200) result.hr20m = entry;
    } else if (type === 'pace' && scaleType === 'DISTANCE' && isRunning) {
      const pacePerKm = formatPaceFromSpeedMps(row.value);
      if (!pacePerKm) continue;
      const entry: PacePeakWindow = {
        pacePerKm,
        ...(windowMin ? { windowMin } : {}),
      };
      if (scaleValue === 1000) result.pace1km = entry;
      else if (scaleValue === 3000) result.pace3km = entry;
      else if (scaleValue === 5000) result.pace5km = entry;
    } else if (type === 'power' && scaleType === 'TIME') {
      const value = plausiblePower(row.value);
      if (value == null) continue;
      const entry: PowerPeakWindow = {
        value,
        ...(windowMin ? { windowMin } : {}),
      };
      if (scaleValue === 300) result.power5m = entry;
      else if (scaleValue === 600) result.power10m = entry;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeDistributionMetric(metric: string): 'hr' | 'pace' | null {
  const key = String(metric ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (key === 'heartrate' || key === 'hr') return 'hr';
  if (key === 'pace') return 'pace';
  return null;
}

function buildDistribution(
  distributions:
    | ReadonlyArray<ActivityIntensityDistributionRow>
    | null
    | undefined,
  isRunning: boolean,
): ActivityIntensityDistribution | undefined {
  if (!distributions?.length) return undefined;

  const result: ActivityIntensityDistribution = {};

  for (const row of distributions) {
    const kind = normalizeDistributionMetric(row.metric);
    if (kind === 'hr') {
      const q25 = plausibleHr(row.q25);
      const med = plausibleHr(row.median);
      const q75 = plausibleHr(row.q75);
      if (q25 != null) result.hrQ25 = q25;
      if (med != null) result.hrMed = med;
      if (q75 != null) result.hrQ75 = q75;
    } else if (kind === 'pace' && isRunning) {
      const q25 = formatPaceDistributionValue(row.q25, row.unit);
      const med = formatPaceDistributionValue(row.median, row.unit);
      const q75 = formatPaceDistributionValue(row.q75, row.unit);
      if (q25) result.paceQ25 = q25;
      if (med) result.paceMed = med;
      if (q75) result.paceQ75 = q75;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

function buildVariability(
  input: Pick<
    ActivityIntensityFactsInput,
    'viPace' | 'variabilityIndex' | 'paHr'
  >,
  isRunning: boolean,
): ActivityIntensityVariability | undefined {
  const result: ActivityIntensityVariability = {};

  if (isRunning) {
    const viPace = finiteNumber(input.viPace);
    if (viPace != null && viPace >= 0.5 && viPace <= 3) {
      result.viPace = roundTo(viPace, 2);
    }
  }

  const viPower = finiteNumber(input.variabilityIndex);
  if (viPower != null && viPower >= 0.5 && viPower <= 3) {
    result.viPower = roundTo(viPower, 2);
  }

  const paHr = finiteNumber(input.paHr);
  if (paHr != null && paHr !== 0 && Math.abs(paHr) <= 100) {
    const rounded = roundTo(paHr, 1);
    if (rounded !== 0) {
      result.paHrPct = rounded;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Format precomputed database metrics into compact, purely objective intensity
 * facts. Returns `undefined` for `SUMMARY_ONLY`, strength sessions, activities
 * shorter than 15 minutes, or rows with no non-zero intensity evidence.
 */
export function formatActivityIntensityFacts(
  input: ActivityIntensityFactsInput,
): ActivityIntensityFacts | undefined {
  const durationSec = resolveActivityDurationSeconds(input);
  if (
    durationSec == null ||
    durationSec < ACTIVITY_INTENSITY_MIN_DURATION_SEC ||
    !isEligibleForIntensityFacts(input)
  ) {
    return undefined;
  }

  const isRunning = isRunningSportForIntensityFacts(
    input.sportType,
    input.sportDefinitionCode,
  );

  const avgPacePerKm = isRunning
    ? (formatPaceFromSpeedMps(input.avgSpeed) ??
      (() => {
        const dist = finiteNumber(input.distance);
        return dist != null && dist > 0 && durationSec > 0
          ? formatPaceFromSpeedMps(dist / durationSec)
          : undefined;
      })())
    : undefined;

  const maxHr = plausibleHr(input.maxHeartRate);
  const lthr = plausibleHr(input.lthrValue);

  const rawIf = finiteNumber(input.intensityFactor);
  const intensityFactor =
    rawIf != null && rawIf > 0 && rawIf <= 3 ? roundTo(rawIf, 2) : undefined;

  const rawTe = finiteNumber(input.trainingEffect);
  const trainingEffect =
    rawTe != null && rawTe > 0 && rawTe <= 5 ? roundTo(rawTe, 1) : undefined;

  const rawRecovery = finiteNumber(input.recoveryHours);
  const recoveryHours =
    rawRecovery != null && rawRecovery >= 1 && rawRecovery <= 240
      ? Math.round(rawRecovery)
      : undefined;

  const zoneMinutes = buildZoneMinutes(input.zones, isRunning);
  const peaks = buildPeaks(input.peaks, isRunning);
  const distribution = buildDistribution(input.distributions, isRunning);
  const variability = buildVariability(input, isRunning);

  const facts: ActivityIntensityFacts = {
    ...(avgPacePerKm ? { avgPacePerKm } : {}),
    ...(maxHr !== undefined ? { maxHr } : {}),
    ...(lthr !== undefined ? { lthr } : {}),
    ...(intensityFactor !== undefined ? { intensityFactor } : {}),
    ...(trainingEffect !== undefined ? { trainingEffect } : {}),
    ...(recoveryHours !== undefined ? { recoveryHours } : {}),
    ...(zoneMinutes ? { zoneMinutes } : {}),
    ...(peaks ? { peaks } : {}),
    ...(distribution ? { distribution } : {}),
    ...(variability ? { variability } : {}),
  };

  return Object.keys(facts).length > 0 ? facts : undefined;
}
