import { resolveEffectiveAiSportType } from './ai-activity-sport.util';
import {
  classifyActivityEnvironmentFromRow,
  formatActivityTemporalFactsFromRow,
  type ActivityTimeOfDay,
} from '@/timezone/activity-temporal.util';
import {
  deriveEpistemicConfidenceFromSource,
  formatCompactAnchorString,
  type EpistemicConfidence,
  type EpistemicUnitSystem,
} from './epistemic-header';

const METERS_PER_MILE = 1609.344;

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
  pacePerKm?: string;
  pace?: string;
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

export type ActivityIntensityAnchorSource =
  | 'MANUAL'
  | 'AUTO'
  | 'ESTIMATED'
  | 'CUSTOM'
  | 'UNKNOWN';

/**
 * Pure objective precomputed intensity facts for an endurance activity.
 * Deliberately contains zero hardcoded workout-pattern classifiers or labels.
 */
export type ActivityIntensityFacts = {
  avgPacePerKm?: string;
  avgPace?: string;
  unitSystem?: EpistemicUnitSystem;
  anchor?: string;
  source?: ActivityIntensityAnchorSource;
  confidence?: EpistemicConfidence;
  anchorDriftedTo?: string;
  localTimeOfDayBucket?: ActivityTimeOfDay;
  relativeDayLabel?: string;
  possibleDuplicate?: true;
  lowDistanceForDuration?: true;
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

export type ActivityPeerWindow = {
  hashId?: string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  startTime?: Date | string | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  durationMinutes?: number | null;
};

export type ActivityIntensityAnchorInput = {
  ftpValue?: number | null;
  cpValue?: number | null;
  maxHrValue?: number | null;
  lthrValue?: number | null;
  csValue?: number | null;
  source?: string | null;
  sampleCount?: number | null;
  provenance?: unknown;
  currentFtpValue?: number | null;
  currentFtpSource?: string | null;
  currentCpValue?: number | null;
  currentCpSource?: string | null;
  currentLthrValue?: number | null;
  currentLthrSource?: string | null;
  currentMaxHrValue?: number | null;
  currentMaxHrSource?: string | null;
  currentTpValue?: number | null;
  currentTpSource?: string | null;
};

export type ActivityIntensityFactsInput = {
  hashId?: string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  subSport?: number | null;
  activityName?: string | null;
  environment?: string | null;
  startLat?: number | null;
  startLng?: number | null;
  startTime?: Date | string | null;
  timezone?: string | null;
  athleteTimezone?: string | null;
  anchorLocalDate?: string | null;
  unitSystem?: EpistemicUnitSystem;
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
  anchorInput?: ActivityIntensityAnchorInput | null;
  peerActivities?: ReadonlyArray<ActivityPeerWindow> | null;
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

const NON_DISTANCE_OR_FLEXIBILITY_SPORTS = new Set([
  'STRENGTH',
  'STRENGTH_TRAINING',
  'WEIGHT_TRAINING',
  'FUNCTIONAL_STRENGTH_TRAINING',
  'CORE_TRAINING',
  'STRETCHING',
  'YOGA',
  'PILATES',
  'FLEXIBILITY',
  'MOBILITY',
  'BREATHWORK',
  'MEDITATION',
  'WALKING',
  'HIKING',
  'OTHER',
  'UNKNOWN',
]);

const DISTANCE_ENDURANCE_SPORTS = new Set(['RUN', 'CYCLING', 'SWIM']);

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

export function formatPaceSecPerMile(secPerMile: number): string | undefined {
  if (!Number.isFinite(secPerMile) || secPerMile < 140 || secPerMile > 3900) {
    return undefined;
  }
  const rounded = Math.round(secPerMile);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}/mi`;
}

export function formatPaceFromSpeedMps(
  speedMps: unknown,
  unitSystem: EpistemicUnitSystem = 'METRIC',
): string | undefined {
  const parsed = finiteNumber(speedMps);
  if (parsed == null || parsed <= 0) return undefined;
  if (unitSystem === 'IMPERIAL') {
    return formatPaceSecPerMile(METERS_PER_MILE / parsed);
  }
  return formatPaceSecPerKm(1000 / parsed);
}

function formatPaceDistributionValue(
  value: unknown,
  unit?: string | null,
  unitSystem: EpistemicUnitSystem = 'METRIC',
): string | undefined {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0) return undefined;
  const normalizedUnit = String(unit ?? '')
    .trim()
    .toLowerCase();
  let secPerKm: number;
  if (normalizedUnit === 'm/s') {
    secPerKm = 1000 / parsed;
  } else if (normalizedUnit === 's/km' || normalizedUnit === 'sec/km') {
    secPerKm = parsed;
  } else if (
    normalizedUnit === 's/m' ||
    normalizedUnit === 'sec/m' ||
    parsed < 5
  ) {
    // `ActivityStatisticsTask` stores PACE distributions in `s/m` (1 / speedMps).
    secPerKm = parsed * 1000;
  } else {
    secPerKm = parsed;
  }
  if (unitSystem === 'IMPERIAL') {
    return formatPaceSecPerMile(secPerKm * (METERS_PER_MILE / 1000));
  }
  return formatPaceSecPerKm(secPerKm);
}

function normalizeAnchorSource(
  raw: unknown,
): ActivityIntensityAnchorSource | undefined {
  const upper = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (
    upper === 'MANUAL' ||
    upper === 'AUTO' ||
    upper === 'ESTIMATED' ||
    upper === 'CUSTOM'
  ) {
    return upper;
  }
  return undefined;
}

function extractProvenanceMetricMeta(
  provenance: unknown,
  metricKey: string,
): { source?: ActivityIntensityAnchorSource; sampleCount?: number } {
  if (
    !provenance ||
    typeof provenance !== 'object' ||
    Array.isArray(provenance)
  ) {
    return {};
  }
  const rec = provenance as Record<string, unknown>;
  const candidates = [
    rec[metricKey],
    rec[metricKey.toLowerCase()],
    rec[metricKey.toUpperCase()],
    rec.metrics && typeof rec.metrics === 'object'
      ? (rec.metrics as Record<string, unknown>)[metricKey]
      : undefined,
    rec,
  ];
  for (const cand of candidates) {
    if (!cand || typeof cand !== 'object' || Array.isArray(cand)) continue;
    const obj = cand as Record<string, unknown>;
    const source = normalizeAnchorSource(
      obj.source ?? obj.metricSource ?? obj.effectiveSource,
    );
    const rawCount =
      finiteNumber(obj.sampleCount) ??
      finiteNumber(obj.samples) ??
      finiteNumber(obj.observationCount) ??
      finiteNumber(obj.n);
    if (source || rawCount != null) {
      return {
        ...(source ? { source } : {}),
        ...(rawCount != null && rawCount > 0
          ? { sampleCount: Math.floor(rawCount) }
          : {}),
      };
    }
  }
  return {};
}

export function resolveActivityIntensityAnchor(args: {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  anchorInput?: ActivityIntensityAnchorInput | null;
  lthrValue?: number | null;
}): {
  anchor?: string;
  source?: ActivityIntensityAnchorSource;
  confidence?: EpistemicConfidence;
  anchorDriftedTo?: string;
} {
  const input = args.anchorInput;
  if (!input) return {};
  const effectiveSport = resolveEffectiveAiSportType(
    args.sportType,
    args.sportDefinitionCode,
  );

  type CandidateAnchor = {
    metric: string;
    value: number;
    unit: string;
    currentValue?: number | null;
    currentSource?: string | null;
    provenanceKey: string;
  };

  const ftp = finiteNumber(input.ftpValue);
  const cp = finiteNumber(input.cpValue);
  const lthr = finiteNumber(input.lthrValue ?? args.lthrValue);
  const maxHr = finiteNumber(input.maxHrValue);

  const ordered: CandidateAnchor[] = [];
  if (effectiveSport === 'CYCLING') {
    if (ftp != null && ftp > 0) {
      ordered.push({
        metric: 'FTP',
        value: Math.round(ftp),
        unit: 'W',
        currentValue: input.currentFtpValue,
        currentSource: input.currentFtpSource,
        provenanceKey: 'FTP',
      });
    }
    if (cp != null && cp > 0) {
      ordered.push({
        metric: 'CP',
        value: Math.round(cp),
        unit: 'W',
        currentValue: input.currentCpValue,
        currentSource: input.currentCpSource,
        provenanceKey: 'CP',
      });
    }
  }
  if (lthr != null && lthr > 0) {
    ordered.push({
      metric: 'LTHR',
      value: Math.round(lthr),
      unit: 'bpm',
      currentValue: input.currentLthrValue,
      currentSource: input.currentLthrSource,
      provenanceKey: 'LTHR',
    });
  }
  if (maxHr != null && maxHr > 0) {
    ordered.push({
      metric: 'MAX_HR',
      value: Math.round(maxHr),
      unit: 'bpm',
      currentValue: input.currentMaxHrValue,
      currentSource: input.currentMaxHrSource,
      provenanceKey: 'MAX_HR',
    });
  }
  if (effectiveSport !== 'CYCLING' && ftp != null && ftp > 0) {
    ordered.push({
      metric: 'FTP',
      value: Math.round(ftp),
      unit: 'W',
      currentValue: input.currentFtpValue,
      currentSource: input.currentFtpSource,
      provenanceKey: 'FTP',
    });
  }

  const chosen = ordered[0];
  if (!chosen) return {};

  const provMeta = extractProvenanceMetricMeta(
    input.provenance,
    chosen.provenanceKey,
  );
  const source: ActivityIntensityAnchorSource =
    normalizeAnchorSource(input.source) ?? provMeta.source ?? 'UNKNOWN';
  const sampleCount =
    finiteNumber(input.sampleCount) ?? provMeta.sampleCount ?? null;
  const confidence = deriveEpistemicConfidenceFromSource({
    source,
    sampleCount,
  });

  const anchor = formatCompactAnchorString({
    metric: chosen.metric,
    value: chosen.value,
    unit: chosen.unit,
    source: source !== 'UNKNOWN' ? source : undefined,
    sampleCount,
    confidence,
  });

  let anchorDriftedTo: string | undefined;
  const currentVal = finiteNumber(chosen.currentValue);
  if (currentVal != null && currentVal > 0 && chosen.value > 0) {
    const driftPct = Math.abs(currentVal - chosen.value) / chosen.value;
    if (driftPct >= 0.05) {
      anchorDriftedTo = formatCompactAnchorString({
        metric: chosen.metric,
        value: Math.round(currentVal),
        unit: chosen.unit,
        source: normalizeAnchorSource(chosen.currentSource) ?? undefined,
      });
    }
  }

  return {
    ...(anchor ? { anchor } : {}),
    source,
    confidence,
    ...(anchorDriftedTo ? { anchorDriftedTo } : {}),
  };
}

function parseStartMs(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const ms =
    value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Deterministic duplicate detector: flags `true` ONLY when another activity
 * belongs to the SAME sport family AND has a genuinely overlapping time window
 * (>= 60s and >= 20% of the shorter session).
 *
 * Explicitly avoids false positives on:
 * - Brick workouts (e.g. CYCLING followed immediately by RUN: different family & 0 overlap)
 * - Two normal sessions on the same day at different times (0 overlap)
 */
export function detectPossibleDuplicateActivity(
  target: ActivityPeerWindow,
  peers: ReadonlyArray<ActivityPeerWindow> | null | undefined,
): boolean {
  if (!peers?.length) return false;
  const targetStart = parseStartMs(target.startTime);
  const targetDurationSec = resolveActivityDurationSeconds(target);
  if (
    targetStart == null ||
    targetDurationSec == null ||
    targetDurationSec <= 0
  ) {
    return false;
  }
  const targetEnd = targetStart + targetDurationSec * 1000;
  const targetFamily = resolveEffectiveAiSportType(
    target.sportType,
    target.sportDefinitionCode,
  );
  if (!targetFamily || targetFamily === 'UNKNOWN' || targetFamily === 'OTHER') {
    return false;
  }
  const targetHash =
    typeof target.hashId === 'string' ? target.hashId.trim() : '';

  for (const peer of peers) {
    const peerHash = typeof peer.hashId === 'string' ? peer.hashId.trim() : '';
    if (targetHash && peerHash && targetHash === peerHash) continue;

    const peerFamily = resolveEffectiveAiSportType(
      peer.sportType,
      peer.sportDefinitionCode,
    );
    if (peerFamily !== targetFamily) continue;

    const peerStart = parseStartMs(peer.startTime);
    const peerDurationSec = resolveActivityDurationSeconds(peer);
    if (peerStart == null || peerDurationSec == null || peerDurationSec <= 0) {
      continue;
    }
    const peerEnd = peerStart + peerDurationSec * 1000;
    const overlapSec =
      (Math.min(targetEnd, peerEnd) - Math.max(targetStart, peerStart)) / 1000;
    if (overlapSec <= 0) continue;

    const minDurationSec = Math.min(targetDurationSec, peerDurationSec);
    if (overlapSec >= 60 && overlapSec / minDurationSec >= 0.2) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic low-distance anomaly detector for distance-based endurance
 * sessions only. Never flags strength, stretching, yoga, walking, or
 * distance-less indoor/virtual workouts (e.g. indoor spin/treadmill with
 * distance === 0 or null).
 */
export function detectLowDistanceForDuration(input: {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  subSport?: number | null;
  activityName?: string | null;
  environment?: string | null;
  startLat?: number | null;
  startLng?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  durationMinutes?: number | null;
  distance?: number | null;
}): boolean {
  const effectiveSport = resolveEffectiveAiSportType(
    input.sportType,
    input.sportDefinitionCode,
  );
  const rawCode = String(input.sportDefinitionCode ?? '')
    .trim()
    .toUpperCase();
  if (
    NON_DISTANCE_OR_FLEXIBILITY_SPORTS.has(effectiveSport) ||
    NON_DISTANCE_OR_FLEXIBILITY_SPORTS.has(rawCode) ||
    !DISTANCE_ENDURANCE_SPORTS.has(effectiveSport)
  ) {
    return false;
  }

  const durationSec = resolveActivityDurationSeconds(input);
  if (
    durationSec == null ||
    durationSec < ACTIVITY_INTENSITY_MIN_DURATION_SEC
  ) {
    return false;
  }

  const dist = finiteNumber(input.distance);
  const env = classifyActivityEnvironmentFromRow({
    sportType: input.sportType,
    sportDefinitionCode: input.sportDefinitionCode,
    subSport: input.subSport,
    activityName: input.activityName,
    environment: input.environment,
    startLat: input.startLat,
    startLng: input.startLng,
  });

  // Never flag distance-less indoor/virtual sessions (e.g. spin bike or
  // treadmill without footpod/distance channel).
  if (dist == null || dist <= 0) {
    if (env.isIndoorOrVirtual) return false;
    // Outdoor RUN or CYCLING lasting >= 20 min with 0 / missing distance indicates GPS drop.
    if (
      (effectiveSport === 'RUN' || effectiveSport === 'CYCLING') &&
      durationSec >= 20 * 60
    ) {
      return true;
    }
    return false;
  }

  const avgSpeedMps = dist / durationSec;
  if (effectiveSport === 'RUN') {
    // < 1.1 m/s (~15:09/km or < 3.96 km/h) over >= 15 min running session
    return avgSpeedMps < 1.1;
  }
  if (effectiveSport === 'CYCLING') {
    // < 2.0 m/s (< 7.2 km/h) over >= 15 min cycling session
    return avgSpeedMps < 2.0;
  }
  if (effectiveSport === 'SWIM') {
    // < 0.2 m/s (slower than 8:20/100m) over >= 15 min swimming session
    return avgSpeedMps < 0.2;
  }
  return false;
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
  unitSystem: EpistemicUnitSystem = 'METRIC',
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
      const formattedPace = formatPaceFromSpeedMps(row.value, unitSystem);
      if (!formattedPace) continue;
      const entry: PacePeakWindow =
        unitSystem === 'IMPERIAL'
          ? {
              pace: formattedPace,
              ...(windowMin ? { windowMin } : {}),
            }
          : {
              pacePerKm: formattedPace,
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
  unitSystem: EpistemicUnitSystem = 'METRIC',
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
      const q25 = formatPaceDistributionValue(row.q25, row.unit, unitSystem);
      const med = formatPaceDistributionValue(row.median, row.unit, unitSystem);
      const q75 = formatPaceDistributionValue(row.q75, row.unit, unitSystem);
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
  const unitSystem: EpistemicUnitSystem = input.unitSystem ?? 'METRIC';
  const explicitUnitSystem = input.unitSystem;

  const avgSpeedMps =
    finiteNumber(input.avgSpeed) ??
    (() => {
      const dist = finiteNumber(input.distance);
      return dist != null && dist > 0 && durationSec > 0
        ? dist / durationSec
        : null;
    })();
  const avgPaceFormatted =
    isRunning && avgSpeedMps != null && avgSpeedMps > 0
      ? formatPaceFromSpeedMps(avgSpeedMps, unitSystem)
      : undefined;
  const avgPacePerKm = unitSystem === 'METRIC' ? avgPaceFormatted : undefined;
  const avgPace = unitSystem === 'IMPERIAL' ? avgPaceFormatted : undefined;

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
  const peaks = buildPeaks(input.peaks, isRunning, unitSystem);
  const distribution = buildDistribution(
    input.distributions,
    isRunning,
    unitSystem,
  );
  const variability = buildVariability(input, isRunning);

  const anchorMeta = resolveActivityIntensityAnchor({
    sportType: input.sportType,
    sportDefinitionCode: input.sportDefinitionCode,
    anchorInput: input.anchorInput,
    lthrValue: input.lthrValue,
  });

  const temporal =
    input.startTime != null && input.athleteTimezone
      ? formatActivityTemporalFactsFromRow(
          {
            sportType: input.sportType,
            sportDefinitionCode: input.sportDefinitionCode,
            subSport: input.subSport,
            activityName: input.activityName,
            environment: input.environment,
            startLat: input.startLat,
            startLng: input.startLng,
            startTime: input.startTime,
            timezone: input.timezone,
          },
          {
            athleteTimezone: input.athleteTimezone,
            anchorLocalDate: input.anchorLocalDate ?? null,
          },
        )
      : null;

  const possibleDuplicate = detectPossibleDuplicateActivity(
    {
      hashId: input.hashId,
      sportType: input.sportType,
      sportDefinitionCode: input.sportDefinitionCode,
      startTime: input.startTime,
      timerTime: input.timerTime,
      elapsedTime: input.elapsedTime,
      durationMinutes: input.durationMinutes,
    },
    input.peerActivities,
  );

  // Only evaluate distance-drop anomaly when a distance value (or explicit
  // outdoor environment with missing distance) is supplied.
  const lowDistanceForDuration =
    input.distance !== undefined ? detectLowDistanceForDuration(input) : false;

  const facts: ActivityIntensityFacts = {
    ...(avgPacePerKm ? { avgPacePerKm } : {}),
    ...(avgPace ? { avgPace } : {}),
    ...(explicitUnitSystem ? { unitSystem: explicitUnitSystem } : {}),
    ...(anchorMeta.anchor ? { anchor: anchorMeta.anchor } : {}),
    ...(anchorMeta.source ? { source: anchorMeta.source } : {}),
    ...(anchorMeta.confidence ? { confidence: anchorMeta.confidence } : {}),
    ...(anchorMeta.anchorDriftedTo
      ? { anchorDriftedTo: anchorMeta.anchorDriftedTo }
      : {}),
    ...(temporal?.localTimeOfDay
      ? { localTimeOfDayBucket: temporal.localTimeOfDay }
      : {}),
    ...(temporal?.relativeDay
      ? { relativeDayLabel: temporal.relativeDay }
      : {}),
    ...(possibleDuplicate ? { possibleDuplicate: true as const } : {}),
    ...(lowDistanceForDuration
      ? { lowDistanceForDuration: true as const }
      : {}),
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
