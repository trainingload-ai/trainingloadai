import { createHash } from 'node:crypto';

export const STRENGTH_DUAL_RECORD_FUSION_POLICY = {
  matcherVersion: 'strength-dual-record-v1',
  minDurationSeconds: 180,
  maxStartDiffSeconds: 1200,
  minCoverageThreshold: 0.65,
  minIouThreshold: 0.5,
  minimumScore: 0.72,
  runnerUpMargin: 0.1,
  weights: {
    iou: 0.45,
    minCoverage: 0.35,
    startProximity: 0.2,
  },
} as const;

const STRENGTH_SPORT_DEFINITION_CODES = new Set<string>([
  'STRENGTH_TRAINING',
  'FUNCTIONAL_STRENGTH',
  'HIIT',
  'WEIGHT_TRAINING',
  'GYM_FITNESS',
]);

const PHYSIOLOGY_SOURCE_KINDS = new Set<string>([
  'GARMIN',
  'GARMIN_PERSONAL_API',
  'COROS',
  'COROS_MCP',
  'WAHOO',
  'POLAR',
  'SUUNTO',
  'APPLE_HEALTH',
  'FILE',
]);

const GYM_APP_PROVIDERS = new Set<string>([
  'hevy',
  'lyfta',
  'liftosaur',
  'wger',
]);

const GYM_APP_SOURCE_KINDS = new Set<string>([
  'HEVY',
  'LYFTA',
  'LIFTOSAUR',
  'WGER',
]);

function normalizeUpper(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function normalizeLower(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function roundMetric(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Deterministic pair key for a physiology source + gym-app strength source pair.
 * Stable across re-imports and used as the unique blacklist key on unmerge.
 */
export function buildStrengthFusionPairKey(
  physiologySourceUid: string,
  strengthSourceUid: string,
): string {
  return createHash('sha256')
    .update(`${physiologySourceUid.trim()}|${strengthSourceUid.trim()}`)
    .digest('hex');
}

export function isStrengthFamilyActivity(input: {
  sportType?: string | null;
  sportDefinitionCode?: string | null;
}): boolean {
  if (normalizeUpper(input.sportType) === 'STRENGTH') return true;
  const definitionCode = normalizeUpper(input.sportDefinitionCode);
  return (
    definitionCode.length > 0 &&
    STRENGTH_SPORT_DEFINITION_CODES.has(definitionCode)
  );
}

export function isPhysiologySourceKind(
  sourceKind: string | null | undefined,
): boolean {
  const normalized = normalizeUpper(sourceKind);
  return normalized.length > 0 && PHYSIOLOGY_SOURCE_KINDS.has(normalized);
}

export function isGymAppProvider(
  provider?: string | null,
  sourceKind?: string | null,
): boolean {
  const normalizedProvider = normalizeLower(provider);
  if (normalizedProvider && GYM_APP_PROVIDERS.has(normalizedProvider)) {
    return true;
  }
  const normalizedKind = normalizeUpper(sourceKind);
  return normalizedKind.length > 0 && GYM_APP_SOURCE_KINDS.has(normalizedKind);
}

export type ActivityTimeWindowInput = {
  startTime?: Date | string | null;
  endTime?: Date | string | null;
  elapsedTime?: number | null;
  timerTime?: number | null;
};

export type ResolvedActivityInterval = {
  startMs: number;
  endMs: number;
  durationSeconds: number;
};

function parseTimestampMs(
  value: Date | string | null | undefined,
): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function resolveStrengthFusionInterval(
  input: ActivityTimeWindowInput,
): ResolvedActivityInterval | null {
  const startMs = parseTimestampMs(input.startTime);
  if (startMs == null) return null;

  const parsedEndMs = parseTimestampMs(input.endTime);
  const rawDuration =
    typeof input.elapsedTime === 'number' &&
    Number.isFinite(input.elapsedTime) &&
    input.elapsedTime > 0
      ? input.elapsedTime
      : typeof input.timerTime === 'number' &&
          Number.isFinite(input.timerTime) &&
          input.timerTime > 0
        ? input.timerTime
        : null;

  let endMs: number | null = null;
  if (parsedEndMs != null && parsedEndMs > startMs) {
    endMs = parsedEndMs;
  } else if (rawDuration != null) {
    endMs = startMs + rawDuration * 1000;
  }
  if (endMs == null) return null;

  const durationSeconds = (endMs - startMs) / 1000;
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds < STRENGTH_DUAL_RECORD_FUSION_POLICY.minDurationSeconds
  ) {
    return null;
  }
  return {
    startMs,
    endMs,
    durationSeconds: roundMetric(durationSeconds, 2),
  };
}

export type PhysiologySideEligibilityInput = {
  state?: number | null;
  mergedIntoActivityId?: number | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  hasHrStream?: boolean;
  hasActivePhysiologySource: boolean;
  hasActiveGymAppSource: boolean;
  hasActiveFusion: boolean;
  hasNonFitStrengthSets: boolean;
};

export function isPhysiologySideEligible(
  input: PhysiologySideEligibilityInput,
): boolean {
  if (input.state !== 1 || input.mergedIntoActivityId != null) return false;
  if (!isStrengthFamilyActivity(input)) return false;
  if (!input.hasActivePhysiologySource) return false;
  const hasHeartRateEvidence =
    (typeof input.avgHeartRate === 'number' &&
      Number.isFinite(input.avgHeartRate) &&
      input.avgHeartRate > 0) ||
    (typeof input.maxHeartRate === 'number' &&
      Number.isFinite(input.maxHeartRate) &&
      input.maxHeartRate > 0) ||
    input.hasHrStream === true;
  if (!hasHeartRateEvidence) return false;
  if (input.hasActiveFusion) return false;
  if (input.hasActiveGymAppSource) return false;
  if (input.hasNonFitStrengthSets) return false;
  return true;
}

export type StrengthDetailSideEligibilityInput = {
  state?: number | null;
  mergedIntoActivityId?: number | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  avgHeartRate?: number | null;
  hasHrStream?: boolean;
  hasActiveGymAppSource: boolean;
  hasActivePhysiologySource: boolean;
  hasActiveFusion: boolean;
  strengthExerciseCount: number;
};

export function isStrengthDetailSideEligible(
  input: StrengthDetailSideEligibilityInput,
): boolean {
  if (input.state !== 1 || input.mergedIntoActivityId != null) return false;
  if (!isStrengthFamilyActivity(input)) return false;
  if (!input.hasActiveGymAppSource) return false;
  if (input.hasActivePhysiologySource) return false;
  if (input.hasActiveFusion) return false;
  if (
    !Number.isFinite(input.strengthExerciseCount) ||
    input.strengthExerciseCount <= 0
  ) {
    return false;
  }
  const hasHeartRate =
    (typeof input.avgHeartRate === 'number' &&
      Number.isFinite(input.avgHeartRate) &&
      input.avgHeartRate > 0) ||
    input.hasHrStream === true;
  if (hasHeartRate) return false;
  return true;
}

export type StrengthDualRecordMatchEvidence = {
  matcherVersion: typeof STRENGTH_DUAL_RECORD_FUSION_POLICY.matcherVersion;
  startDiffSeconds: number;
  overlapSeconds: number;
  physiologyDurationSeconds: number;
  strengthDurationSeconds: number;
  minCoverage: number;
  iou: number;
  startProximity: number;
  score: number;
};

export type StrengthDualRecordMatch = {
  score: number;
  evidence: StrengthDualRecordMatchEvidence;
};

/**
 * Evaluate temporal overlap and confidence score for a complementary
 * (watch/physiology, gym-app strength) candidate pair.
 * Strictly symmetric in time intervals regardless of arrival order.
 */
export function evaluateStrengthDualRecordMatch(args: {
  physiology: ActivityTimeWindowInput;
  strength: ActivityTimeWindowInput;
}): StrengthDualRecordMatch | null {
  const intervalA = resolveStrengthFusionInterval(args.physiology);
  const intervalB = resolveStrengthFusionInterval(args.strength);
  if (!intervalA || !intervalB) return null;

  const startDiffSeconds =
    Math.abs(intervalA.startMs - intervalB.startMs) / 1000;
  if (
    !Number.isFinite(startDiffSeconds) ||
    startDiffSeconds > STRENGTH_DUAL_RECORD_FUSION_POLICY.maxStartDiffSeconds
  ) {
    return null;
  }

  const overlapMs = Math.max(
    0,
    Math.min(intervalA.endMs, intervalB.endMs) -
      Math.max(intervalA.startMs, intervalB.startMs),
  );
  if (overlapMs <= 0) return null;

  const minDurationMs = Math.min(
    intervalA.endMs - intervalA.startMs,
    intervalB.endMs - intervalB.startMs,
  );
  const unionMs =
    Math.max(intervalA.endMs, intervalB.endMs) -
    Math.min(intervalA.startMs, intervalB.startMs);
  if (minDurationMs <= 0 || unionMs <= 0) return null;

  const minCoverage = overlapMs / minDurationMs;
  const iou = overlapMs / unionMs;
  if (
    minCoverage < STRENGTH_DUAL_RECORD_FUSION_POLICY.minCoverageThreshold ||
    iou < STRENGTH_DUAL_RECORD_FUSION_POLICY.minIouThreshold
  ) {
    return null;
  }

  const startProximity = Math.max(
    0,
    1 -
      startDiffSeconds / STRENGTH_DUAL_RECORD_FUSION_POLICY.maxStartDiffSeconds,
  );
  const rawScore =
    STRENGTH_DUAL_RECORD_FUSION_POLICY.weights.iou * iou +
    STRENGTH_DUAL_RECORD_FUSION_POLICY.weights.minCoverage * minCoverage +
    STRENGTH_DUAL_RECORD_FUSION_POLICY.weights.startProximity * startProximity;
  const score = roundMetric(rawScore, 6);
  if (score < STRENGTH_DUAL_RECORD_FUSION_POLICY.minimumScore) {
    return null;
  }

  return {
    score,
    evidence: {
      matcherVersion: STRENGTH_DUAL_RECORD_FUSION_POLICY.matcherVersion,
      startDiffSeconds: roundMetric(startDiffSeconds, 2),
      overlapSeconds: roundMetric(overlapMs / 1000, 2),
      physiologyDurationSeconds: intervalA.durationSeconds,
      strengthDurationSeconds: intervalB.durationSeconds,
      minCoverage: roundMetric(minCoverage, 4),
      iou: roundMetric(iou, 4),
      startProximity: roundMetric(startProximity, 4),
      score: roundMetric(score, 4),
    },
  };
}

/**
 * Pick the unique top candidate only when it clears the runner-up safety margin.
 * Ambiguous ties (e.g., back-to-back sessions) return `ambiguous: true` and `best: null`.
 */
export function selectUniqueStrengthDualRecordMatch<
  T extends { score: number },
>(
  matches: readonly T[],
): {
  best: T | null;
  topCandidate: T | null;
  runnerUp: T | null;
  margin: number | null;
  ambiguous: boolean;
} {
  if (matches.length === 0) {
    return {
      best: null,
      topCandidate: null,
      runnerUp: null,
      margin: null,
      ambiguous: false,
    };
  }
  const ranked = [...matches].sort((left, right) => right.score - left.score);
  const topCandidate = ranked[0] ?? null;
  const runnerUp = ranked[1] ?? null;
  const margin =
    topCandidate && runnerUp
      ? roundMetric(topCandidate.score - runnerUp.score, 6)
      : null;
  const ambiguous =
    margin != null &&
    margin < STRENGTH_DUAL_RECORD_FUSION_POLICY.runnerUpMargin;
  return {
    best: ambiguous ? null : topCandidate,
    topCandidate,
    runnerUp,
    margin,
    ambiguous,
  };
}
