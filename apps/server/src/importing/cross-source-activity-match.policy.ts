export const CROSS_SOURCE_ACTIVITY_MATCH_POLICY = {
  // 候选召回窗口：超过 2 分钟直接认为不是同一活动。
  maxStartDiffSeconds: 120,
  // 影子活动的“当地开始时间精确命中”阈值；最终仍要求候选唯一。
  nearExactStartDiffSeconds: 5,
  closeStartDiffSeconds: 30,
  durationAbsoluteToleranceSeconds: 60,
  durationRelativeTolerance: 0.03,
  distanceAbsoluteToleranceMeters: 150,
  distanceRelativeTolerance: 0.03,
  // Transition scoring band for short/medium dual-device runs whose GPS distance
  // diverges slightly (3%-5%) while still within the 150m hard tolerance.
  distanceTransitionRelativeTolerance: 0.05,
  // Indoor/no-GPS calibration tolerance (e.g. treadmill "Calibrate & Save" vs
  // raw stream) guarded by near-exact start, duration, and physiological telemetry.
  indoorCalibrationDistanceAbsoluteToleranceMeters: 500,
  indoorCalibrationDistanceRelativeTolerance: 0.15,
  indoorCalibrationMaxHrDiffBpm: 6,
  indoorCalibrationMaxPowerDiffWatts: 15,
  indoorCalibrationMaxPowerDiffRatio: 0.05,
  minimumConfidence: 0.8,
  runnerUpConfidenceMargin: 0.05,
  matcherVersion: 'cross-source-v3',
} as const;

export const SAME_SOURCE_DUAL_DEVICE_SOURCE_KINDS = new Set<string>([
  'STRAVA',
  'INTERVALS_ICU',
  'FILE',
]);

export const SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY = {
  maxStartDiffSeconds: 60,
  unknownDeviceMaxStartDiffSeconds: 15,
  sameDeviceMaxStartDiffSeconds: 5,
  minTimeIntervalIoU: 0.85,
  unknownDeviceMinTimeIntervalIoU: 0.92,
  sameDeviceMinTimeIntervalIoU: 0.97,
  durationAbsoluteToleranceSeconds: 45,
  durationRelativeTolerance: 0.03,
  sameDeviceMaxDurationDiffSeconds: 15,
  distanceAbsoluteToleranceMeters: 150,
  distanceRelativeTolerance: 0.03,
  sameDeviceMaxDistanceDiffMeters: 50,
  maxEndpointDistanceMeters: 300,
  dualDeviceColdStartMaxEndpointDistanceMeters: 500,
  dualDeviceColdStartMaxStartDiffSeconds: 5,
  dualDeviceColdStartMinTimeIntervalIoU: 0.97,
  dualDeviceColdStartMaxDistanceRatio: 0.01,
  indoorMaxHrDiffBpm: 6,
  indoorMaxPowerDiffWatts: 10,
  indoorMaxPowerDiffRatio: 0.05,
  minimumConfidence: 0.85,
  matcherVersion: 'same-source-dual-device-v1',
} as const;

export const TRUNCATED_GPS_PREFIX_MATCH_POLICY = {
  maxStartDiffSeconds: 10,
  minShorterElapsedSeconds: 60,
  minSummaryDistanceMeters: 100,
  minTrackSpanMeters: 80,
  minTrackPathMeters: 100,
  minValidGpsPoints: 10,
  maxSamplePoints: 120,
  maxLongerReferencePoints: 1200,
  maxStartPointDistanceMeters: 100,
  maxEndPointDistanceMeters: 80,
  pointMatchThresholdMeters: 45,
  maxMedianDistanceMeters: 25,
  maxP90DistanceMeters: 45,
  minOverlapRatio: 0.88,
  timeWindowSeconds: 25,
  timePrefixBufferSeconds: 30,
  shorterDistanceRelativeTolerance: 0.05,
  shorterDistanceAbsoluteToleranceMeters: 50,
  score: 88,
  confidence: 0.88,
} as const;

export type GpsTrackPoint = {
  lat: number;
  lng: number;
  timestampMs?: number | null;
};

export type TruncatedGpsPrefixOverlapEvidence = {
  shorterSide: 'left' | 'right';
  shorterElapsedSeconds: number;
  longerElapsedSeconds: number;
  samplePointCount: number;
  matchedPointCount: number;
  overlapRatio: number;
  startPointDistanceMeters: number;
  endPointDistanceMeters: number;
  medianDistanceMeters: number;
  p90DistanceMeters: number;
  shorterTrackSpanMeters: number;
  longerTrackSpanMeters: number;
  alignmentMode: 'timestamp_window' | 'index_progress';
};

export const HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX = 'hk:' as const;

/**
 * Normalize a HealthKit HKWorkout UUID into the canonical ActivitySource externalId
 * shared by direct Watch uploads and Apple Health background ingress.
 */
export function normalizeHealthKitWorkoutExternalId(
  rawUuid: string | null | undefined,
): string | null {
  const trimmed =
    typeof rawUuid === 'string' ? rawUuid.trim().toLowerCase() : '';
  if (!trimmed) return null;
  if (trimmed.startsWith(HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX)) {
    const body = trimmed
      .slice(HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX.length)
      .trim();
    return body ? `${HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX}${body}` : null;
  }
  return `${HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX}${trimmed}`;
}

export function isHealthKitWorkoutExternalId(
  externalId: string | null | undefined,
): boolean {
  return (
    typeof externalId === 'string' &&
    externalId
      .trim()
      .toLowerCase()
      .startsWith(HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX) &&
    externalId.trim().length > HEALTHKIT_WORKOUT_EXTERNAL_ID_PREFIX.length
  );
}

const HIGH_FIDELITY_HARDWARE_OR_DIRECT_SOURCES = new Set<string>([
  'GARMIN',
  'GARMIN_PERSONAL_API',
  'COROS',
  'COROS_MCP',
  'WAHOO',
  'POLAR',
  'SUUNTO',
  'FILE',
]);

const AGGREGATOR_THIRD_PARTY_SOURCES = new Set<string>([
  'INTERVALS_ICU',
  'STRAVA',
]);

/**
 * Canonical source precedence tier used when deciding whether an incoming
 * cross-source dataset may replace the current primary dataset.
 * Hardware FIT devices and direct Watch uploads always outrank APPLE_HEALTH.
 */
export function getImportSourceKindPriority(
  sourceKind: string | null | undefined,
): number | null {
  const normalized =
    typeof sourceKind === 'string' ? sourceKind.trim().toUpperCase() : '';
  if (!normalized || normalized === 'UNKNOWN') return null;
  if (HIGH_FIDELITY_HARDWARE_OR_DIRECT_SOURCES.has(normalized)) return 30;
  if (AGGREGATOR_THIRD_PARTY_SOURCES.has(normalized)) return 20;
  if (normalized === 'APPLE_HEALTH') return 10;
  return null;
}

export type CrossSourceActivityMatchRule =
  | 'standard_cross_source'
  | 'indoor_zero_distance_cross_source'
  | 'indoor_telemetry_cross_source'
  | 'truncated_gps_prefix_overlap'
  | 'same_source_dual_device';

export type CrossSourceActivityMatchEvidence = {
  matcherVersion:
    | typeof CROSS_SOURCE_ACTIVITY_MATCH_POLICY.matcherVersion
    | typeof SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.matcherVersion;
  matchRule?: CrossSourceActivityMatchRule;
  startDiffSeconds: number;
  durationDiffSeconds: number | null;
  durationDiffRatio: number | null;
  distanceDiffMeters: number | null;
  distanceDiffRatio: number | null;
  endpointsNear: boolean;
  score: number;
  timeIntervalIoU?: number | null;
  hrDiffBpm?: number | null;
  powerDiffWatts?: number | null;
  leftDevice?: string | null;
  rightDevice?: string | null;
  hardThresholds: {
    startSeconds: number;
    duration: string;
    distance: string;
    minTimeIntervalIoU?: number;
  };
  gpsPrefixOverlap?: TruncatedGpsPrefixOverlapEvidence;
};

export type CrossSourceActivityMatch = {
  confidence: number;
  evidence: CrossSourceActivityMatchEvidence;
};

function difference(left?: number | null, right?: number | null) {
  return left == null || right == null ? null : Math.abs(left - right);
}

function ratioDifference(left?: number | null, right?: number | null) {
  if (
    left == null ||
    right == null ||
    Math.max(Math.abs(left), Math.abs(right)) === 0
  ) {
    return null;
  }
  return Math.abs(left - right) / Math.max(Math.abs(left), Math.abs(right));
}

function positiveFinite(value?: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/**
 * Compute time-interval Intersection-over-Union (overlap / union) for two
 * recordings. Back-to-back sessions such as warmup + main set have IoU ~= 0.
 */
export function computeTimeIntervalIoU(
  leftStartMs: number,
  leftDurationSeconds: number | null | undefined,
  rightStartMs: number,
  rightDurationSeconds: number | null | undefined,
): number | null {
  const leftDur = positiveFinite(leftDurationSeconds);
  const rightDur = positiveFinite(rightDurationSeconds);
  if (
    !Number.isFinite(leftStartMs) ||
    !Number.isFinite(rightStartMs) ||
    leftDur == null ||
    rightDur == null
  ) {
    return null;
  }
  const leftEndMs = leftStartMs + leftDur * 1000;
  const rightEndMs = rightStartMs + rightDur * 1000;
  const overlapMs = Math.max(
    0,
    Math.min(leftEndMs, rightEndMs) - Math.max(leftStartMs, rightStartMs),
  );
  const unionMs =
    Math.max(leftEndMs, rightEndMs) - Math.min(leftStartMs, rightStartMs);
  if (unionMs <= 0) return 0;
  return overlapMs / unionMs;
}

function asMetadataRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeDeviceToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!normalized || normalized === 'unknown' || normalized === 'null') {
    return null;
  }
  return normalized;
}

/**
 * Extract a normalized device fingerprint from source metadata (Strava,
 * Intervals.icu, FIT context, or raw provider payload).
 */
export function extractDeviceFingerprint(input: {
  metadata?: unknown;
  activitySources?: ReadonlyArray<{ metadata?: unknown }> | null;
}): string | null {
  const metadataList: unknown[] = [];
  if (input.metadata !== undefined) metadataList.push(input.metadata);
  if (input.activitySources?.length) {
    for (const source of input.activitySources) {
      if (source?.metadata !== undefined) metadataList.push(source.metadata);
    }
  }
  for (const rawMeta of metadataList) {
    const meta = asMetadataRecord(rawMeta);
    if (!meta) continue;
    const fitContext = asMetadataRecord(meta.fitContext);
    const rawPayload = asMetadataRecord(meta.rawPayload);
    const original = asMetadataRecord(rawPayload?.original);
    const listActivity = asMetadataRecord(original?.listActivity);

    const directCandidates: unknown[] = [
      meta.deviceName,
      meta.device_name,
      fitContext?.deviceName,
      rawPayload?.device_name,
      rawPayload?.deviceName,
      listActivity?.device_name,
      original?.device_name,
    ];
    for (const candidate of directCandidates) {
      const normalized = normalizeDeviceToken(candidate);
      if (normalized) return normalized;
    }

    const manufacturer = normalizeDeviceToken(
      fitContext?.manufacturer ?? meta.manufacturer,
    );
    const product = normalizeDeviceToken(fitContext?.product ?? meta.product);
    if (manufacturer && product) return `${manufacturer}:${product}`;
    if (product) return product;
    if (manufacturer) return manufacturer;
  }
  return null;
}

/**
 * Single authoritative scoring policy for cross-source activity identity.
 *
 * Callers verify user, sport family, and source boundaries; this policy scores
 * start time, duration, distance, GPS endpoints, and indoor telemetry evidence.
 */
export function evaluateCrossSourceActivityMatch(args: {
  startDiffSeconds: number;
  leftElapsedTime?: number | null;
  rightElapsedTime?: number | null;
  leftTimerTime?: number | null;
  rightTimerTime?: number | null;
  leftDistance?: number | null;
  rightDistance?: number | null;
  hasCoordinateEvidence?: boolean;
  endpointsNear?: boolean;
  subSportMatches?: boolean;
  leftAvgHeartRate?: number | null;
  rightAvgHeartRate?: number | null;
  leftAvgPower?: number | null;
  rightAvgPower?: number | null;
  leftIsIndoorOrVirtual?: boolean;
  rightIsIndoorOrVirtual?: boolean;
}): CrossSourceActivityMatch | null {
  if (
    !Number.isFinite(args.startDiffSeconds) ||
    args.startDiffSeconds >
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.maxStartDiffSeconds
  ) {
    return null;
  }

  const isDurationPairCompatible = (
    left?: number | null,
    right?: number | null,
  ) => {
    const diff = difference(left, right);
    if (diff == null) return false;
    return (
      diff <=
      Math.max(
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationAbsoluteToleranceSeconds,
        Math.max(Math.abs(left ?? 0), Math.abs(right ?? 0)) *
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationRelativeTolerance,
      )
    );
  };

  let durationDiff = difference(args.leftElapsedTime, args.rightElapsedTime);
  let durationRatio = ratioDifference(
    args.leftElapsedTime,
    args.rightElapsedTime,
  );
  let durationCompatible =
    durationDiff == null ||
    durationDiff <=
      Math.max(
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationAbsoluteToleranceSeconds,
        Math.max(
          Math.abs(args.leftElapsedTime ?? 0),
          Math.abs(args.rightElapsedTime ?? 0),
        ) * CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationRelativeTolerance,
      );

  // Different platforms sometimes report moving/timer time vs wall-clock elapsed
  // time due to auto-pause differences. When start times match closely (<=5s),
  // check cross-field (elapsed, timer) pairs before rejecting on duration.
  if (
    !durationCompatible &&
    args.startDiffSeconds <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.nearExactStartDiffSeconds
  ) {
    const crossPairs: Array<
      [number | null | undefined, number | null | undefined]
    > = [
      [args.leftElapsedTime, args.rightTimerTime],
      [args.leftTimerTime, args.rightElapsedTime],
      [args.leftTimerTime, args.rightTimerTime],
    ];
    let bestCross: { diff: number; ratio: number | null } | null = null;
    for (const [left, right] of crossPairs) {
      if (!isDurationPairCompatible(left, right)) continue;
      const diff = difference(left, right)!;
      if (!bestCross || diff < bestCross.diff) {
        bestCross = { diff, ratio: ratioDifference(left, right) };
      }
    }
    if (bestCross) {
      durationDiff = bestCross.diff;
      durationRatio = bestCross.ratio;
      durationCompatible = true;
    }
  }

  const distanceDiff = difference(args.leftDistance, args.rightDistance);
  const distanceRatio = ratioDifference(args.leftDistance, args.rightDistance);
  const maxDistance = Math.max(
    Math.abs(args.leftDistance ?? 0),
    Math.abs(args.rightDistance ?? 0),
  );
  const standardDistanceCompatible =
    distanceDiff == null ||
    distanceDiff <=
      Math.max(
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceAbsoluteToleranceMeters,
        maxDistance *
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceRelativeTolerance,
      );

  const leftPositiveDistance = positiveFinite(args.leftDistance);
  const rightPositiveDistance = positiveFinite(args.rightDistance);
  const bothZeroOrMissingDistance =
    leftPositiveDistance == null && rightPositiveDistance == null;
  const bothPositiveDistance =
    leftPositiveDistance != null && rightPositiveDistance != null;
  const leftHr = positiveFinite(args.leftAvgHeartRate);
  const rightHr = positiveFinite(args.rightAvgHeartRate);
  const hrDiffBpm =
    leftHr != null && rightHr != null ? Math.abs(leftHr - rightHr) : null;
  const hrMatches =
    hrDiffBpm != null &&
    hrDiffBpm <= Math.max(3, Math.max(leftHr!, rightHr!) * 0.02);
  const hrNonConflicting =
    hrDiffBpm == null ||
    hrDiffBpm <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.indoorCalibrationMaxHrDiffBpm;
  const leftPower = positiveFinite(args.leftAvgPower);
  const rightPower = positiveFinite(args.rightAvgPower);
  const powerDiffWatts =
    leftPower != null && rightPower != null
      ? Math.abs(leftPower - rightPower)
      : null;
  const powerMatches =
    powerDiffWatts != null &&
    powerDiffWatts <= Math.max(5, Math.max(leftPower!, rightPower!) * 0.03);
  const powerNonConflicting =
    powerDiffWatts == null ||
    powerDiffWatts <=
      Math.max(
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.indoorCalibrationMaxPowerDiffWatts,
        Math.max(leftPower!, rightPower!) *
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.indoorCalibrationMaxPowerDiffRatio,
      );

  // Indoor/no-GPS positive-distance telemetry calibration channel:
  // Handles calibrated indoor workouts (e.g. treadmill "Calibrate & Save" vs
  // raw stream) where start time, duration, and physiological telemetry (HR
  // and/or power without cross-metric conflict) strongly corroborate the same
  // session despite >3% distance drift.
  const isIndoorOrVirtual =
    args.leftIsIndoorOrVirtual === true || args.rightIsIndoorOrVirtual === true;
  const indoorTelemetryDistanceCompatible =
    bothPositiveDistance &&
    distanceDiff != null &&
    distanceDiff <=
      Math.max(
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.indoorCalibrationDistanceAbsoluteToleranceMeters,
        maxDistance *
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.indoorCalibrationDistanceRelativeTolerance,
      );
  const indoorTelemetryCalibrationEligible =
    isIndoorOrVirtual &&
    args.hasCoordinateEvidence !== true &&
    args.endpointsNear !== true &&
    args.startDiffSeconds <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.nearExactStartDiffSeconds &&
    durationCompatible &&
    durationRatio != null &&
    durationRatio <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationRelativeTolerance &&
    indoorTelemetryDistanceCompatible &&
    (hrMatches || powerMatches) &&
    hrNonConflicting &&
    powerNonConflicting;

  const distanceCompatible =
    standardDistanceCompatible || indoorTelemetryCalibrationEligible;

  // Bounded auto-pause exception: when two GPS sources share near-identical
  // start time (<=5s), matching start+end coordinates, and virtually identical
  // distance (>=500m, <=1% & <=30m), tolerate a bounded auto-pause duration gap
  // (<=600s and <=25%) without ever merging distinct sequential sessions.
  const minDistance =
    args.leftDistance != null && args.rightDistance != null
      ? Math.min(args.leftDistance, args.rightDistance)
      : null;
  const boundedAutoPauseMatch =
    !durationCompatible &&
    args.startDiffSeconds <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.nearExactStartDiffSeconds &&
    args.endpointsNear === true &&
    minDistance != null &&
    minDistance >= 500 &&
    distanceDiff != null &&
    distanceDiff <= 30 &&
    distanceRatio != null &&
    distanceRatio <= 0.01 &&
    durationDiff != null &&
    durationDiff <= 600 &&
    durationRatio != null &&
    durationRatio <= 0.25;

  const independentEvidence =
    durationDiff != null ||
    distanceDiff != null ||
    args.hasCoordinateEvidence === true;
  // 近似时间本身不够：至少还要有时长、距离或轨迹端点之一作为独立证据。
  if (
    (!durationCompatible && !boundedAutoPauseMatch) ||
    !distanceCompatible ||
    !independentEvidence
  ) {
    return null;
  }

  let score =
    args.startDiffSeconds <=
    CROSS_SOURCE_ACTIVITY_MATCH_POLICY.nearExactStartDiffSeconds
      ? 45
      : args.startDiffSeconds <=
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.closeStartDiffSeconds
        ? 35
        : 20;
  if (durationRatio != null) {
    score += durationRatio <= 0.01 ? 30 : durationRatio <= 0.03 ? 20 : 0;
  }
  let distanceScore = 0;
  if (distanceRatio != null) {
    if (distanceRatio <= 0.01) {
      distanceScore = 20;
    } else if (
      distanceRatio <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceRelativeTolerance
    ) {
      distanceScore = 15;
    } else if (
      distanceDiff != null &&
      distanceDiff <=
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceAbsoluteToleranceMeters &&
      distanceRatio <=
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceTransitionRelativeTolerance
    ) {
      distanceScore = 10;
    }
  }
  score += distanceScore;
  if (args.endpointsNear) score += 15;
  if (args.subSportMatches) score += 5;

  // Indoor / zero-distance equivalence & physiological telemetry corroboration:
  // When both recordings lack positive outdoor distance (null or 0) and GPS
  // endpoints, exact start + duration can otherwise cap at 75 (< 80) whenever
  // providers map sub-sports differently (e.g. INDOOR_CYCLING vs ROAD_CYCLING).
  let matchRule: CrossSourceActivityMatchRule = 'standard_cross_source';

  if (
    bothZeroOrMissingDistance &&
    !args.endpointsNear &&
    args.startDiffSeconds <=
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.nearExactStartDiffSeconds &&
    durationRatio != null &&
    durationRatio <= 0.03
  ) {
    let indoorBoost = 0;
    if (isIndoorOrVirtual && durationRatio <= 0.02) {
      indoorBoost += 10;
    }
    if (hrMatches) indoorBoost += 10;
    if (powerMatches) indoorBoost += 10;
    if (indoorBoost > 0) {
      score += indoorBoost;
      matchRule = 'indoor_zero_distance_cross_source';
    }
  } else if (
    indoorTelemetryCalibrationEligible &&
    (!standardDistanceCompatible ||
      (distanceRatio != null &&
        distanceRatio >
          CROSS_SOURCE_ACTIVITY_MATCH_POLICY.distanceRelativeTolerance))
  ) {
    let indoorBoost = 10;
    if (hrMatches) indoorBoost += 10;
    if (powerMatches) indoorBoost += 10;
    if (indoorBoost > distanceScore) {
      score += indoorBoost - distanceScore;
      matchRule = 'indoor_telemetry_cross_source';
    }
  }

  const confidence = Math.min(1, score / 100);
  if (confidence < CROSS_SOURCE_ACTIVITY_MATCH_POLICY.minimumConfidence) {
    return null;
  }
  return {
    confidence,
    evidence: {
      matcherVersion: CROSS_SOURCE_ACTIVITY_MATCH_POLICY.matcherVersion,
      ...(matchRule !== 'standard_cross_source' ? { matchRule } : {}),
      startDiffSeconds: args.startDiffSeconds,
      durationDiffSeconds: durationDiff,
      durationDiffRatio: durationRatio,
      distanceDiffMeters: distanceDiff,
      distanceDiffRatio: distanceRatio,
      endpointsNear: args.endpointsNear === true,
      score,
      ...(hrDiffBpm != null
        ? { hrDiffBpm: Math.round(hrDiffBpm * 10) / 10 }
        : {}),
      ...(powerDiffWatts != null
        ? { powerDiffWatts: Math.round(powerDiffWatts * 10) / 10 }
        : {}),
      hardThresholds: {
        startSeconds: CROSS_SOURCE_ACTIVITY_MATCH_POLICY.maxStartDiffSeconds,
        duration: 'max(60s,3%)',
        distance:
          matchRule === 'indoor_telemetry_cross_source'
            ? 'max(500m,15%)'
            : 'max(150m,3%)',
      },
    },
  };
}

/**
 * Evaluate whether two activities imported through the same aggregator/upload
 * source (e.g. Strava + Strava from two watches worn simultaneously) represent
 * the same workout.
 *
 * Enforces five strict guardrails so sequential warmup + main sessions or
 * separate same-day workouts are never merged:
 * 1. Start delta <= 60s (tighter when device metadata is missing or identical)
 * 2. Time-interval IoU >= 0.85 (warmup + main has IoU ~= 0 -> hard reject)
 * 3. Duration compatibility <= max(45s, 3%) (elapsed/timer cross-check)
 * 4. Outdoor distance <= max(150m, 3%) + GPS endpoint proximity, or indoor
 *    physiological telemetry agreement (HR or Power)
 * 5. Device-fingerprint awareness (distinct devices get full window; identical
 *    device requires near-exact duplicate tolerances <=5s / <=15s / <=50m)
 */
export function evaluateSameSourceDualDeviceMatch(args: {
  leftStartMs: number;
  rightStartMs: number;
  leftElapsedTime?: number | null;
  rightElapsedTime?: number | null;
  leftTimerTime?: number | null;
  rightTimerTime?: number | null;
  leftDistance?: number | null;
  rightDistance?: number | null;
  leftStartLat?: number | null;
  leftStartLng?: number | null;
  leftEndLat?: number | null;
  leftEndLng?: number | null;
  rightStartLat?: number | null;
  rightStartLng?: number | null;
  rightEndLat?: number | null;
  rightEndLng?: number | null;
  leftAvgHeartRate?: number | null;
  rightAvgHeartRate?: number | null;
  leftAvgPower?: number | null;
  rightAvgPower?: number | null;
  leftDevice?: string | null;
  rightDevice?: string | null;
  leftIsIndoorOrVirtual?: boolean;
  rightIsIndoorOrVirtual?: boolean;
}): CrossSourceActivityMatch | null {
  if (
    !Number.isFinite(args.leftStartMs) ||
    !Number.isFinite(args.rightStartMs)
  ) {
    return null;
  }
  const startDiffSeconds =
    Math.abs(args.leftStartMs - args.rightStartMs) / 1000;
  if (
    startDiffSeconds > SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.maxStartDiffSeconds
  ) {
    return null;
  }

  const leftDuration =
    positiveFinite(args.leftElapsedTime) ?? positiveFinite(args.leftTimerTime);
  const rightDuration =
    positiveFinite(args.rightElapsedTime) ??
    positiveFinite(args.rightTimerTime);
  const timeIntervalIoU = computeTimeIntervalIoU(
    args.leftStartMs,
    leftDuration,
    args.rightStartMs,
    rightDuration,
  );
  if (
    timeIntervalIoU == null ||
    timeIntervalIoU < SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.minTimeIntervalIoU
  ) {
    return null;
  }

  const durationPairs: Array<[number | null, number | null]> = [
    [
      positiveFinite(args.leftElapsedTime),
      positiveFinite(args.rightElapsedTime),
    ],
    [positiveFinite(args.leftTimerTime), positiveFinite(args.rightTimerTime)],
    [positiveFinite(args.leftElapsedTime), positiveFinite(args.rightTimerTime)],
    [positiveFinite(args.leftTimerTime), positiveFinite(args.rightElapsedTime)],
  ];
  let bestDuration: { diff: number; ratio: number } | null = null;
  for (const [l, r] of durationPairs) {
    if (l == null || r == null) continue;
    const diff = Math.abs(l - r);
    const maxDur = Math.max(l, r);
    const tol = Math.max(
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.durationAbsoluteToleranceSeconds,
      maxDur * SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.durationRelativeTolerance,
    );
    if (diff <= tol) {
      const ratio = maxDur > 0 ? diff / maxDur : 0;
      if (!bestDuration || diff < bestDuration.diff) {
        bestDuration = { diff, ratio };
      }
    }
  }
  if (!bestDuration) return null;

  const leftDist = positiveFinite(args.leftDistance);
  const rightDist = positiveFinite(args.rightDistance);
  const bothPositiveDistance = leftDist != null && rightDist != null;
  const distanceDiff = bothPositiveDistance
    ? Math.abs(leftDist - rightDist)
    : null;
  const distanceRatio = bothPositiveDistance
    ? distanceDiff! / Math.max(leftDist, rightDist)
    : null;
  if (bothPositiveDistance) {
    const distTol = Math.max(
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.distanceAbsoluteToleranceMeters,
      Math.max(leftDist, rightDist) *
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.distanceRelativeTolerance,
    );
    if (distanceDiff! > distTol) return null;
  } else if (
    (leftDist != null &&
      leftDist >
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.distanceAbsoluteToleranceMeters) ||
    (rightDist != null &&
      rightDist >
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.distanceAbsoluteToleranceMeters)
  ) {
    return null;
  }

  const leftDevice = normalizeDeviceToken(args.leftDevice);
  const rightDevice = normalizeDeviceToken(args.rightDevice);
  const distinctDevices = Boolean(
    leftDevice && rightDevice && leftDevice !== rightDevice,
  );
  const identicalDevice = Boolean(
    leftDevice && rightDevice && leftDevice === rightDevice,
  );

  // Keep 300m as the default endpoint distance cap; only relax to 500m for
  // strict dual-device outdoor recordings where start times, interval IoU,
  // and distances nearly coincide (handles GPS cold-start lock drift without
  // loosening same-device or back-to-back sessions).
  const maxEndpointDistanceMeters =
    distinctDevices &&
    startDiffSeconds <=
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.dualDeviceColdStartMaxStartDiffSeconds &&
    timeIntervalIoU >=
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.dualDeviceColdStartMinTimeIntervalIoU &&
    distanceRatio != null &&
    distanceRatio <=
      SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.dualDeviceColdStartMaxDistanceRatio
      ? SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.dualDeviceColdStartMaxEndpointDistanceMeters
      : SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.maxEndpointDistanceMeters;

  const hasBothStartGps =
    isValidGpsCoordinate(args.leftStartLat, args.leftStartLng) &&
    isValidGpsCoordinate(args.rightStartLat, args.rightStartLng);
  const hasBothEndGps =
    isValidGpsCoordinate(args.leftEndLat, args.leftEndLng) &&
    isValidGpsCoordinate(args.rightEndLat, args.rightEndLng);
  let endpointsNear = false;
  if (hasBothStartGps) {
    const startDistM = haversineDistanceMeters(
      args.leftStartLat!,
      args.leftStartLng!,
      args.rightStartLat!,
      args.rightStartLng!,
    );
    if (startDistM > maxEndpointDistanceMeters) {
      return null;
    }
    if (hasBothEndGps) {
      const endDistM = haversineDistanceMeters(
        args.leftEndLat!,
        args.leftEndLng!,
        args.rightEndLat!,
        args.rightEndLng!,
      );
      if (endDistM > maxEndpointDistanceMeters) {
        return null;
      }
      endpointsNear = true;
    } else {
      endpointsNear = true;
    }
  }

  const leftHr = positiveFinite(args.leftAvgHeartRate);
  const rightHr = positiveFinite(args.rightAvgHeartRate);
  const hrDiffBpm =
    leftHr != null && rightHr != null ? Math.abs(leftHr - rightHr) : null;
  const hrMatches =
    hrDiffBpm != null &&
    hrDiffBpm <= SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.indoorMaxHrDiffBpm;

  const leftPower = positiveFinite(args.leftAvgPower);
  const rightPower = positiveFinite(args.rightAvgPower);
  const powerDiffWatts =
    leftPower != null && rightPower != null
      ? Math.abs(leftPower - rightPower)
      : null;
  const powerMatches =
    powerDiffWatts != null &&
    powerDiffWatts <=
      Math.max(
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.indoorMaxPowerDiffWatts,
        Math.max(leftPower!, rightPower!) *
          SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.indoorMaxPowerDiffRatio,
      );

  // Indoor / zero-distance same-source activities require physiological corroboration.
  if (!bothPositiveDistance && !endpointsNear) {
    const isIndoor =
      args.leftIsIndoorOrVirtual === true ||
      args.rightIsIndoorOrVirtual === true;
    if (!isIndoor || (!hrMatches && !powerMatches)) {
      return null;
    }
  }

  if (identicalDevice) {
    if (
      startDiffSeconds >
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.sameDeviceMaxStartDiffSeconds ||
      timeIntervalIoU <
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.sameDeviceMinTimeIntervalIoU ||
      bestDuration.diff >
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.sameDeviceMaxDurationDiffSeconds ||
      (distanceDiff != null &&
        distanceDiff >
          SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.sameDeviceMaxDistanceDiffMeters)
    ) {
      return null;
    }
  } else if (!distinctDevices) {
    if (
      startDiffSeconds >
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.unknownDeviceMaxStartDiffSeconds ||
      timeIntervalIoU <
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.unknownDeviceMinTimeIntervalIoU
    ) {
      return null;
    }
  }

  let score = startDiffSeconds <= 5 ? 40 : startDiffSeconds <= 15 ? 35 : 30;
  score += timeIntervalIoU >= 0.95 ? 25 : 20;
  score += bestDuration.ratio <= 0.01 ? 15 : 10;
  if (distanceRatio != null) {
    score += distanceRatio <= 0.01 ? 15 : 10;
  } else if (hrMatches || powerMatches) {
    score += hrMatches && powerMatches ? 15 : 10;
  }
  if (endpointsNear) score += 10;
  if (distinctDevices) score += 10;

  const confidence = Math.min(1, score / 100);
  if (confidence < SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.minimumConfidence) {
    return null;
  }
  return {
    confidence,
    evidence: {
      matcherVersion: SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.matcherVersion,
      matchRule: 'same_source_dual_device',
      startDiffSeconds: Math.round(startDiffSeconds * 100) / 100,
      durationDiffSeconds: Math.round(bestDuration.diff * 100) / 100,
      durationDiffRatio: Math.round(bestDuration.ratio * 1e5) / 1e5,
      distanceDiffMeters:
        distanceDiff != null ? Math.round(distanceDiff * 100) / 100 : null,
      distanceDiffRatio:
        distanceRatio != null ? Math.round(distanceRatio * 1e5) / 1e5 : null,
      endpointsNear,
      timeIntervalIoU: Math.round(timeIntervalIoU * 1e4) / 1e4,
      ...(hrDiffBpm != null
        ? { hrDiffBpm: Math.round(hrDiffBpm * 10) / 10 }
        : {}),
      ...(powerDiffWatts != null
        ? { powerDiffWatts: Math.round(powerDiffWatts * 10) / 10 }
        : {}),
      leftDevice,
      rightDevice,
      score,
      hardThresholds: {
        startSeconds: SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.maxStartDiffSeconds,
        duration: 'max(45s,3%)',
        distance: 'max(150m,3%)',
        minTimeIntervalIoU:
          SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.minTimeIntervalIoU,
      },
    },
  };
}

/**
 * 从已达最低置信度的候选中选出唯一第一名。
 *
 * 第一名与第二名差距不足时返回 ambiguous，让调用方保留影子并等待更多证据，
 * 而不是靠数组顺序静默选择一条正式 Activity。
 */
export function rankUniqueCrossSourceMatch<T extends { confidence: number }>(
  matches: T[],
) {
  const ranked = [...matches].sort(
    (left, right) => right.confidence - left.confidence,
  );
  const best = ranked[0] ?? null;
  const runnerUp = ranked[1] ?? null;
  const confidenceMargin =
    best && runnerUp
      ? Math.round((best.confidence - runnerUp.confidence) * 1e6) / 1e6
      : null;
  return {
    best,
    runnerUp,
    confidenceMargin,
    ambiguous:
      confidenceMargin != null &&
      confidenceMargin <
        CROSS_SOURCE_ACTIVITY_MATCH_POLICY.runnerUpConfidenceMargin,
  };
}

const EARTH_RADIUS_METERS = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const NULL_ISLAND_EPSILON = 1e-6;

/**
 * Validate a geographic coordinate and reject GPS cold-start (0, 0) placeholders.
 */
export function isValidGpsCoordinate(
  lat?: number | null,
  lng?: number | null,
): boolean {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return false;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (
    Math.abs(lat) < NULL_ISLAND_EPSILON &&
    Math.abs(lng) < NULL_ISLAND_EPSILON
  ) {
    return false;
  }
  return true;
}

/**
 * Great-circle Haversine distance in meters between two WGS84 points.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const a =
    sinLat * sinLat + Math.cos(rLat1) * Math.cos(rLat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

/**
 * Extract valid GPS track points from canonical record rows, dropping NaN,
 * out-of-range, and (0, 0) coordinates.
 */
export function extractValidGpsTrackPoints(
  records?: ReadonlyArray<{
    positionLat?: number | null;
    positionLong?: number | null;
    lat?: number | null;
    lng?: number | null;
    timestamp?: string | Date | number | null;
    timestampMs?: number | null;
  }> | null,
): GpsTrackPoint[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const points: GpsTrackPoint[] = [];
  for (const record of records) {
    const lat = record.positionLat ?? record.lat;
    const lng = record.positionLong ?? record.lng;
    if (!isValidGpsCoordinate(lat, lng)) continue;
    points.push({
      lat: lat as number,
      lng: lng as number,
      timestampMs: parseTimestampMs(record.timestampMs ?? record.timestamp),
    });
  }
  return points;
}

function filterValidGpsTrackPoints(
  points?: ReadonlyArray<GpsTrackPoint> | null,
): GpsTrackPoint[] {
  if (!Array.isArray(points) || points.length === 0) return [];
  const valid: GpsTrackPoint[] = [];
  for (const point of points) {
    if (!isValidGpsCoordinate(point.lat, point.lng)) continue;
    valid.push({
      lat: point.lat,
      lng: point.lng,
      timestampMs:
        typeof point.timestampMs === 'number' &&
        Number.isFinite(point.timestampMs)
          ? point.timestampMs
          : null,
    });
  }
  return valid;
}

function computeTrackGeometry(points: readonly GpsTrackPoint[]) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let pathLengthMeters = 0;

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
    if (i > 0) {
      const prev = points[i - 1]!;
      pathLengthMeters += haversineDistanceMeters(
        prev.lat,
        prev.lng,
        pt.lat,
        pt.lng,
      );
    }
  }

  const spatialSpanMeters =
    points.length >= 2
      ? haversineDistanceMeters(minLat, minLng, maxLat, maxLng)
      : 0;
  return { spatialSpanMeters, pathLengthMeters };
}

function uniformSamplePoints<T>(points: readonly T[], maxPoints: number): T[] {
  if (points.length <= maxPoints) return [...points];
  const sampled: T[] = [];
  let lastIndex = -1;
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i * (points.length - 1)) / (maxPoints - 1));
    if (idx === lastIndex) continue;
    sampled.push(points[idx]!);
    lastIndex = idx;
  }
  return sampled;
}

function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Infinity;
  const clamped = Math.max(0, Math.min(1, p));
  const pos = clamped * (sorted.length - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower]!;
  const weight = pos - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

function lowerBoundByTimestamp(
  points: readonly { timestampMs: number }[],
  targetMs: number,
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid]!.timestampMs < targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBoundByTimestamp(
  points: readonly { timestampMs: number }[],
  targetMs: number,
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid]!.timestampMs <= targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function roundMetric(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export type TruncatedGpsPrefixMetadataInput = {
  startDiffSeconds: number;
  leftElapsedTime?: number | null;
  rightElapsedTime?: number | null;
  leftDistance?: number | null;
  rightDistance?: number | null;
  leftStartLat?: number | null;
  leftStartLng?: number | null;
  rightStartLat?: number | null;
  rightStartLng?: number | null;
};

/**
 * Cheap metadata pre-gate executed before loading any candidate GPS trajectory.
 * Symmetric across (left, right) regardless of import order.
 */
export function isTruncatedGpsPrefixMetadataEligible(
  args: TruncatedGpsPrefixMetadataInput,
): boolean {
  if (
    !Number.isFinite(args.startDiffSeconds) ||
    args.startDiffSeconds < 0 ||
    args.startDiffSeconds >
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxStartDiffSeconds
  ) {
    return false;
  }

  if (
    typeof args.leftElapsedTime !== 'number' ||
    typeof args.rightElapsedTime !== 'number' ||
    !Number.isFinite(args.leftElapsedTime) ||
    !Number.isFinite(args.rightElapsedTime) ||
    args.leftElapsedTime <= 0 ||
    args.rightElapsedTime <= 0
  ) {
    return false;
  }

  const shorterElapsed = Math.min(args.leftElapsedTime, args.rightElapsedTime);
  const longerElapsed = Math.max(args.leftElapsedTime, args.rightElapsedTime);
  if (
    shorterElapsed < TRUNCATED_GPS_PREFIX_MATCH_POLICY.minShorterElapsedSeconds
  ) {
    return false;
  }

  const durationDiff = longerElapsed - shorterElapsed;
  const standardDurationTolerance = Math.max(
    CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationAbsoluteToleranceSeconds,
    shorterElapsed *
      CROSS_SOURCE_ACTIVITY_MATCH_POLICY.durationRelativeTolerance,
  );
  // Only apply the truncated sub-activity rule when the regular duration gate
  // cannot accept the pair due to a clear truncation gap.
  if (durationDiff <= standardDurationTolerance) {
    return false;
  }

  const hasLeftDist = args.leftDistance != null;
  const hasRightDist = args.rightDistance != null;
  if (
    hasLeftDist &&
    (!Number.isFinite(args.leftDistance) ||
      (args.leftDistance as number) <
        TRUNCATED_GPS_PREFIX_MATCH_POLICY.minSummaryDistanceMeters)
  ) {
    return false;
  }
  if (
    hasRightDist &&
    (!Number.isFinite(args.rightDistance) ||
      (args.rightDistance as number) <
        TRUNCATED_GPS_PREFIX_MATCH_POLICY.minSummaryDistanceMeters)
  ) {
    return false;
  }
  if (hasLeftDist && hasRightDist) {
    const leftIsShorter = args.leftElapsedTime < args.rightElapsedTime;
    const shorterDistance = leftIsShorter
      ? (args.leftDistance as number)
      : (args.rightDistance as number);
    const longerDistance = leftIsShorter
      ? (args.rightDistance as number)
      : (args.leftDistance as number);
    const maxAllowedShorterDistance =
      longerDistance +
      Math.max(
        TRUNCATED_GPS_PREFIX_MATCH_POLICY.shorterDistanceAbsoluteToleranceMeters,
        longerDistance *
          TRUNCATED_GPS_PREFIX_MATCH_POLICY.shorterDistanceRelativeTolerance,
      );
    if (shorterDistance > maxAllowedShorterDistance) {
      return false;
    }
  }

  if (
    isValidGpsCoordinate(args.leftStartLat, args.leftStartLng) &&
    isValidGpsCoordinate(args.rightStartLat, args.rightStartLng)
  ) {
    const startDist = haversineDistanceMeters(
      args.leftStartLat as number,
      args.leftStartLng as number,
      args.rightStartLat as number,
      args.rightStartLng as number,
    );
    if (
      startDist > TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxStartPointDistanceMeters
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Evaluate whether two cross-source activities with near-identical start times
 * (<=10s) and unequal durations represent the same outdoor workout where one
 * device stopped recording early, verified by high GPS trajectory prefix overlap.
 *
 * Strictly symmetric across (left, right) regardless of arrival order.
 */
export function evaluateTruncatedGpsPrefixActivityMatch(
  args: TruncatedGpsPrefixMetadataInput & {
    leftTrack?: ReadonlyArray<GpsTrackPoint> | null;
    rightTrack?: ReadonlyArray<GpsTrackPoint> | null;
  },
): CrossSourceActivityMatch | null {
  if (!isTruncatedGpsPrefixMetadataEligible(args)) {
    return null;
  }

  const leftElapsed = args.leftElapsedTime as number;
  const rightElapsed = args.rightElapsedTime as number;
  const shorterSide: 'left' | 'right' =
    leftElapsed < rightElapsed ? 'left' : 'right';
  const shorterElapsed = Math.min(leftElapsed, rightElapsed);
  const longerElapsed = Math.max(leftElapsed, rightElapsed);

  const shorterTrack = filterValidGpsTrackPoints(
    shorterSide === 'left' ? args.leftTrack : args.rightTrack,
  );
  const longerTrack = filterValidGpsTrackPoints(
    shorterSide === 'left' ? args.rightTrack : args.leftTrack,
  );

  if (
    shorterTrack.length < TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints ||
    longerTrack.length < TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints
  ) {
    return null;
  }

  const shorterGeom = computeTrackGeometry(shorterTrack);
  const longerGeom = computeTrackGeometry(longerTrack);
  if (
    shorterGeom.spatialSpanMeters <
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minTrackSpanMeters ||
    longerGeom.spatialSpanMeters <
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minTrackSpanMeters ||
    shorterGeom.pathLengthMeters <
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minTrackPathMeters ||
    longerGeom.pathLengthMeters <
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minTrackPathMeters
  ) {
    return null;
  }

  const rawStartPointDistanceMeters = haversineDistanceMeters(
    shorterTrack[0]!.lat,
    shorterTrack[0]!.lng,
    longerTrack[0]!.lat,
    longerTrack[0]!.lng,
  );

  const shorterTimed = shorterTrack.filter(
    (pt): pt is { lat: number; lng: number; timestampMs: number } =>
      typeof pt.timestampMs === 'number' && Number.isFinite(pt.timestampMs),
  );
  const longerTimed = longerTrack.filter(
    (pt): pt is { lat: number; lng: number; timestampMs: number } =>
      typeof pt.timestampMs === 'number' && Number.isFinite(pt.timestampMs),
  );
  const useTimestampAlignment =
    shorterTimed.length >= shorterTrack.length * 0.8 &&
    longerTimed.length >= longerTrack.length * 0.8 &&
    shorterTimed.length >=
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints &&
    longerTimed.length >= TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints;

  // Allow delayed GPS cold-start lock (>10s gap between first valid GPS fixes)
  // to be validated via timestamp-aligned first-point distance below; otherwise
  // reject immediately on raw first-point separation.
  const firstFixTimestampGapMs =
    useTimestampAlignment && shorterTimed[0] != null && longerTimed[0] != null
      ? Math.abs(shorterTimed[0].timestampMs - longerTimed[0].timestampMs)
      : 0;
  const deferStartDistanceToTimestampAlignment =
    useTimestampAlignment && firstFixTimestampGapMs > 10_000;
  if (
    !deferStartDistanceToTimestampAlignment &&
    rawStartPointDistanceMeters >
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxStartPointDistanceMeters
  ) {
    return null;
  }

  let distances: number[];
  let alignmentMode: 'timestamp_window' | 'index_progress';

  if (useTimestampAlignment) {
    alignmentMode = 'timestamp_window';
    const sortedShorter = [...shorterTimed].sort(
      (a, b) => a.timestampMs - b.timestampMs,
    );
    const sortedLonger = [...longerTimed].sort(
      (a, b) => a.timestampMs - b.timestampMs,
    );
    const bufferMs =
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.timePrefixBufferSeconds * 1000;
    const minPrefixMs = sortedShorter[0]!.timestampMs - bufferMs;
    const maxPrefixMs =
      sortedShorter[sortedShorter.length - 1]!.timestampMs + bufferMs;

    const rawLongerPrefix = sortedLonger.filter(
      (pt) => pt.timestampMs >= minPrefixMs && pt.timestampMs <= maxPrefixMs,
    );
    if (
      rawLongerPrefix.length <
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints
    ) {
      return null;
    }

    const longerPrefix = uniformSamplePoints(
      rawLongerPrefix,
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxLongerReferencePoints,
    );
    const sampledShorter = uniformSamplePoints(
      sortedShorter,
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxSamplePoints,
    );
    const windowMs = TRUNCATED_GPS_PREFIX_MATCH_POLICY.timeWindowSeconds * 1000;

    distances = sampledShorter.map((point) => {
      let lo = lowerBoundByTimestamp(
        longerPrefix,
        point.timestampMs - windowMs,
      );
      let hi = upperBoundByTimestamp(
        longerPrefix,
        point.timestampMs + windowMs,
      );

      // Include immediate bracketing points so auto-pause gaps on the longer
      // recording still match stationary/resumed points without weakening
      // opposite-direction loop rejection.
      const insertIdx = lowerBoundByTimestamp(longerPrefix, point.timestampMs);
      if (insertIdx > 0 && insertIdx - 1 < lo) lo = insertIdx - 1;
      if (insertIdx < longerPrefix.length && insertIdx >= hi) {
        hi = insertIdx + 1;
      }
      if (lo >= hi) {
        const clamped = Math.min(
          longerPrefix.length - 1,
          Math.max(0, insertIdx),
        );
        lo = clamped;
        hi = clamped + 1;
      }

      let best = Infinity;
      for (let i = lo; i < hi; i += 1) {
        const ref = longerPrefix[i]!;
        const d = haversineDistanceMeters(
          point.lat,
          point.lng,
          ref.lat,
          ref.lng,
        );
        if (d < best) best = d;
      }
      return best;
    });
  } else {
    alignmentMode = 'index_progress';
    const prefixRatio = Math.min(1, (shorterElapsed / longerElapsed) * 1.15);
    const rawPrefixLength = Math.min(
      longerTrack.length,
      Math.max(
        TRUNCATED_GPS_PREFIX_MATCH_POLICY.minValidGpsPoints,
        Math.ceil(longerTrack.length * prefixRatio),
      ),
    );
    const longerPrefix = uniformSamplePoints(
      longerTrack.slice(0, rawPrefixLength),
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxLongerReferencePoints,
    );
    const sampledShorter = uniformSamplePoints(
      shorterTrack,
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxSamplePoints,
    );
    const maxLongerIndex = longerPrefix.length - 1;
    const progressWindow = 0.15;

    distances = sampledShorter.map((point, index) => {
      const progress =
        sampledShorter.length <= 1 ? 0 : index / (sampledShorter.length - 1);
      const lo = Math.max(
        0,
        Math.floor((progress - progressWindow) * maxLongerIndex),
      );
      const hi = Math.min(
        maxLongerIndex,
        Math.ceil((progress + progressWindow) * maxLongerIndex),
      );
      let best = Infinity;
      for (let i = lo; i <= hi; i += 1) {
        const ref = longerPrefix[i]!;
        const d = haversineDistanceMeters(
          point.lat,
          point.lng,
          ref.lat,
          ref.lng,
        );
        if (d < best) best = d;
      }
      return best;
    });
  }

  if (distances.length === 0) return null;

  const startPointDistanceMeters = deferStartDistanceToTimestampAlignment
    ? distances[0]!
    : rawStartPointDistanceMeters;
  if (
    startPointDistanceMeters >
    TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxStartPointDistanceMeters
  ) {
    return null;
  }

  const endPointDistanceMeters = distances[distances.length - 1]!;
  const matchedPointCount = distances.filter(
    (d) => d <= TRUNCATED_GPS_PREFIX_MATCH_POLICY.pointMatchThresholdMeters,
  ).length;
  const overlapRatio = matchedPointCount / distances.length;
  const sortedDistances = [...distances].sort((a, b) => a - b);
  const medianDistanceMeters = percentileSorted(sortedDistances, 0.5);
  const p90DistanceMeters = percentileSorted(sortedDistances, 0.9);

  if (
    overlapRatio < TRUNCATED_GPS_PREFIX_MATCH_POLICY.minOverlapRatio ||
    medianDistanceMeters >
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxMedianDistanceMeters ||
    p90DistanceMeters >
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxP90DistanceMeters ||
    endPointDistanceMeters >
      TRUNCATED_GPS_PREFIX_MATCH_POLICY.maxEndPointDistanceMeters
  ) {
    return null;
  }

  const durationDiff = difference(args.leftElapsedTime, args.rightElapsedTime);
  const durationRatio = ratioDifference(
    args.leftElapsedTime,
    args.rightElapsedTime,
  );
  const distanceDiff = difference(args.leftDistance, args.rightDistance);
  const distanceRatio = ratioDifference(args.leftDistance, args.rightDistance);

  return {
    confidence: TRUNCATED_GPS_PREFIX_MATCH_POLICY.confidence,
    evidence: {
      matcherVersion: CROSS_SOURCE_ACTIVITY_MATCH_POLICY.matcherVersion,
      matchRule: 'truncated_gps_prefix_overlap',
      startDiffSeconds: args.startDiffSeconds,
      durationDiffSeconds: durationDiff,
      durationDiffRatio: durationRatio,
      distanceDiffMeters: distanceDiff,
      distanceDiffRatio: distanceRatio,
      endpointsNear: false,
      score: TRUNCATED_GPS_PREFIX_MATCH_POLICY.score,
      hardThresholds: {
        startSeconds: CROSS_SOURCE_ACTIVITY_MATCH_POLICY.maxStartDiffSeconds,
        duration: 'max(60s,3%)',
        distance: 'max(150m,3%)',
      },
      gpsPrefixOverlap: {
        shorterSide,
        shorterElapsedSeconds: shorterElapsed,
        longerElapsedSeconds: longerElapsed,
        samplePointCount: distances.length,
        matchedPointCount,
        overlapRatio: roundMetric(overlapRatio, 4),
        startPointDistanceMeters: roundMetric(startPointDistanceMeters),
        endPointDistanceMeters: roundMetric(endPointDistanceMeters),
        medianDistanceMeters: roundMetric(medianDistanceMeters),
        p90DistanceMeters: roundMetric(p90DistanceMeters),
        shorterTrackSpanMeters: roundMetric(shorterGeom.spatialSpanMeters),
        longerTrackSpanMeters: roundMetric(longerGeom.spatialSpanMeters),
        alignmentMode,
      },
    },
  };
}
