import { RUNNING_STANDARD_TOOL_IDS } from "@shared/product-analytics";
import { vdotFromRace } from "./vdot-calculator";
import {
  AGE_FACTOR_ANCHORS,
  BOSTON_QUALIFYING_2026_STANDARDS,
  HALF_MARATHON_TABLE_AGES,
  MARATHON_TABLE_AGES,
  RUNNING_STANDARDS_DISTANCES,
  RUNNING_STANDARDS_DISTANCE_IDS,
  RUNNING_STANDARDS_GENDERS,
  RUNNING_STANDARDS_MAX_AGE,
  RUNNING_STANDARDS_MIN_AGE,
  RUNNING_STANDARDS_TIERS,
  TABLE_AGES,
  buildStandardsTableRows,
  clampAge,
  formatDurationClock,
  formatTimeMMSS,
  getAgeFactor,
  getAgeTierBenchmarks,
  getChartImagePathForLocale,
  getDistanceConfig,
  getTableAgesForDistance,
  type BostonQualifyingBracket,
  type BostonQualifyingBracketId,
  type MarathonTableAge,
  type RunningStandardsDistanceConfig,
  type RunningStandardsDistanceId,
  type RunningStandardsGender,
  type RunningStandardsMilestone,
  type RunningStandardsPaceUnit,
  type RunningStandardsPredictorPreset,
  type RunningStandardsTableAge,
  type RunningStandardsTier,
  type StandardsTableAge,
  type StandardsTableRow,
  type TableAge,
  type TierBenchmarksSeconds,
} from "./running-standards-data";

export {
  AGE_FACTOR_ANCHORS,
  BOSTON_QUALIFYING_2026_STANDARDS,
  HALF_MARATHON_TABLE_AGES,
  MARATHON_TABLE_AGES,
  RUNNING_STANDARDS_DISTANCES,
  RUNNING_STANDARDS_DISTANCE_IDS,
  RUNNING_STANDARDS_GENDERS,
  RUNNING_STANDARDS_MAX_AGE,
  RUNNING_STANDARDS_MIN_AGE,
  RUNNING_STANDARDS_TIERS,
  TABLE_AGES,
  buildStandardsTableRows,
  clampAge,
  formatDurationClock,
  formatTimeMMSS,
  getAgeFactor,
  getAgeTierBenchmarks,
  getChartImagePathForLocale,
  getDistanceConfig,
  getTableAgesForDistance,
  type BostonQualifyingBracket,
  type BostonQualifyingBracketId,
  type MarathonTableAge,
  type RunningStandardsDistanceConfig,
  type RunningStandardsDistanceId,
  type RunningStandardsGender,
  type RunningStandardsMilestone,
  type RunningStandardsPaceUnit,
  type RunningStandardsPredictorPreset,
  type RunningStandardsTableAge,
  type RunningStandardsTier,
  type StandardsTableAge,
  type StandardsTableRow,
  type TableAge,
  type TierBenchmarksSeconds,
};

export type RunningStandardsResultTier =
  | "below_beginner"
  | RunningStandardsTier;

export const RIEGEL_TARGET_KEYS = ["5k", "10k", "half", "marathon", "mile"] as const;
export type RiegelTargetKey = (typeof RIEGEL_TARGET_KEYS)[number];

export const RIEGEL_EXPONENT = 1.06;

export const RIEGEL_TARGETS: ReadonlyArray<{
  key: RiegelTargetKey;
  distanceMeters: number;
}> = [
  { key: "5k", distanceMeters: 5000 },
  { key: "10k", distanceMeters: 10000 },
  { key: "half", distanceMeters: 21097.5 },
  { key: "marathon", distanceMeters: 42195 },
];

const THREE_MILE_TARGETS = [
  ...RIEGEL_TARGETS.filter(({ key }) => key === "5k" || key === "10k"),
  { key: "mile", distanceMeters: RUNNING_STANDARDS_DISTANCES["1-mile"].distanceMeters },
] as const;

export const TIER_PERCENTILE_ANCHORS: Readonly<
  Record<RunningStandardsTier, number>
> = {
  beginner: 20,
  novice: 40,
  intermediate: 60,
  advanced: 80,
  elite: 95,
};

export function nearestTableAge(
  age: number,
  distanceId?: RunningStandardsDistanceId,
): StandardsTableAge {
  const tableAges = getTableAgesForDistance(distanceId);
  const safeAge = clampAge(age);
  if (safeAge >= tableAges[tableAges.length - 1]) {
    return tableAges[tableAges.length - 1];
  }
  let best: StandardsTableAge = tableAges[0];
  let bestDiff = Math.abs(safeAge - best);
  for (const candidate of tableAges) {
    const diff = Math.abs(safeAge - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

export type BostonQualifyingStatus = "under" | "exact" | "off";

export type BostonQualifyingEvaluation = {
  bracketId: BostonQualifyingBracketId;
  minAge: number;
  maxAge: number | null;
  standardSeconds: number;
  /** Signed delta = timeSeconds - standardSeconds (<= 0 means at or faster than standard). */
  deltaSeconds: number;
  absDeltaSeconds: number;
  status: BostonQualifyingStatus;
};

export function getBostonQualifyingBracket(
  age: number,
): BostonQualifyingBracket | null {
  if (!Number.isFinite(age)) return null;
  const rounded = Math.round(age);
  if (rounded < 18) return null;
  return (
    BOSTON_QUALIFYING_2026_STANDARDS.find(
      (bracket) =>
        rounded >= bracket.minAge &&
        (bracket.maxAge === null || rounded <= bracket.maxAge),
    ) ?? null
  );
}

export function evaluateBostonQualifyingGap(input: {
  gender: RunningStandardsGender;
  age: number;
  timeSeconds: number;
}): BostonQualifyingEvaluation | null {
  if (!Number.isFinite(input.timeSeconds) || input.timeSeconds <= 0) {
    return null;
  }
  const bracket = getBostonQualifyingBracket(input.age);
  if (!bracket) return null;

  const standardSeconds = bracket.standardsSeconds[input.gender];
  const deltaSeconds = Math.round(input.timeSeconds - standardSeconds);
  const absDeltaSeconds = Math.abs(deltaSeconds);
  const status: BostonQualifyingStatus =
    deltaSeconds < 0 ? "under" : deltaSeconds === 0 ? "exact" : "off";

  return {
    bracketId: bracket.id,
    minAge: bracket.minAge,
    maxAge: bracket.maxAge,
    standardSeconds,
    deltaSeconds,
    absDeltaSeconds,
    status,
  };
}

/**
 * Parse a `MM:SS` (or `M:SS`) or `H:MM:SS` (or `HH:MM:SS`) clock input string
 * into total seconds. Rejects decimals, negative numbers, missing colons, and
 * minutes/seconds >= 60 where applicable.
 */
export function parseTimeToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const hmsMatch = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(trimmed);
  if (hmsMatch) {
    const hours = Number(hmsMatch[1]);
    const minutes = Number(hmsMatch[2]);
    const seconds = Number(hmsMatch[3]);
    if (
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds)
    ) {
      return null;
    }
    const total = hours * 3600 + minutes * 60 + seconds;
    return total > 0 ? total : null;
  }

  const msMatch = /^(\d{1,3}):([0-5]\d)$/.exec(trimmed);
  if (!msMatch) return null;
  const minutes = Number(msMatch[1]);
  const seconds = Number(msMatch[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
  const total = minutes * 60 + seconds;
  return total > 0 ? total : null;
}

export function isTimeInRange(
  distanceId: RunningStandardsDistanceId,
  seconds: number,
): boolean {
  const config = getDistanceConfig(distanceId);
  return (
    Number.isFinite(seconds) &&
    seconds >= config.minTimeSeconds &&
    seconds <= config.maxTimeSeconds
  );
}

export function predictRiegelSeconds(
  sourceMeters: number,
  sourceSeconds: number,
  targetMeters: number,
  exponent = RIEGEL_EXPONENT,
): number | null {
  if (
    !Number.isFinite(sourceMeters) ||
    !Number.isFinite(sourceSeconds) ||
    !Number.isFinite(targetMeters) ||
    sourceMeters <= 0 ||
    sourceSeconds <= 0 ||
    targetMeters <= 0
  ) {
    return null;
  }
  return sourceSeconds * Math.pow(targetMeters / sourceMeters, exponent);
}

export type RiegelPredictionRow = {
  key: RiegelTargetKey;
  distanceMeters: number;
  timeSeconds: number;
};

export function predictRiegelRaceTimes(
  sourceMeters: number,
  sourceSeconds: number,
): RiegelPredictionRow[] {
  const targets =
    sourceMeters === RUNNING_STANDARDS_DISTANCES["3-mile"].distanceMeters
      ? THREE_MILE_TARGETS
      : RIEGEL_TARGETS;
  return targets.flatMap((target) => {
    if (Math.abs(target.distanceMeters - sourceMeters) < 1) return [];
    const predicted = predictRiegelSeconds(
      sourceMeters,
      sourceSeconds,
      target.distanceMeters,
    );
    if (predicted == null) return [];
    return [
      {
        key: target.key,
        distanceMeters: target.distanceMeters,
        timeSeconds: Math.round(predicted),
      },
    ];
  });
}

export function classifyTier(
  timeSeconds: number,
  benchmarks: TierBenchmarksSeconds,
): {
  tier: RunningStandardsResultTier;
  nextTier: RunningStandardsTier | null;
  nextTierTargetSeconds: number | null;
  secondsToNextTier: number | null;
} {
  if (timeSeconds <= benchmarks.elite) {
    return {
      tier: "elite",
      nextTier: null,
      nextTierTargetSeconds: null,
      secondsToNextTier: null,
    };
  }
  if (timeSeconds <= benchmarks.advanced) {
    return {
      tier: "advanced",
      nextTier: "elite",
      nextTierTargetSeconds: benchmarks.elite,
      secondsToNextTier: Math.max(1, Math.round(timeSeconds - benchmarks.elite)),
    };
  }
  if (timeSeconds <= benchmarks.intermediate) {
    return {
      tier: "intermediate",
      nextTier: "advanced",
      nextTierTargetSeconds: benchmarks.advanced,
      secondsToNextTier: Math.max(
        1,
        Math.round(timeSeconds - benchmarks.advanced),
      ),
    };
  }
  if (timeSeconds <= benchmarks.novice) {
    return {
      tier: "novice",
      nextTier: "intermediate",
      nextTierTargetSeconds: benchmarks.intermediate,
      secondsToNextTier: Math.max(
        1,
        Math.round(timeSeconds - benchmarks.intermediate),
      ),
    };
  }
  if (timeSeconds <= benchmarks.beginner) {
    return {
      tier: "beginner",
      nextTier: "novice",
      nextTierTargetSeconds: benchmarks.novice,
      secondsToNextTier: Math.max(1, Math.round(timeSeconds - benchmarks.novice)),
    };
  }
  return {
    tier: "below_beginner",
    nextTier: "beginner",
    nextTierTargetSeconds: benchmarks.beginner,
    secondsToNextTier: Math.max(1, Math.round(timeSeconds - benchmarks.beginner)),
  };
}

export function estimatePeerPercentile(
  timeSeconds: number,
  benchmarks: TierBenchmarksSeconds,
): number {
  const ordered: Array<{ time: number; pct: number }> = [
    { time: benchmarks.beginner, pct: TIER_PERCENTILE_ANCHORS.beginner },
    { time: benchmarks.novice, pct: TIER_PERCENTILE_ANCHORS.novice },
    { time: benchmarks.intermediate, pct: TIER_PERCENTILE_ANCHORS.intermediate },
    { time: benchmarks.advanced, pct: TIER_PERCENTILE_ANCHORS.advanced },
    { time: benchmarks.elite, pct: TIER_PERCENTILE_ANCHORS.elite },
  ];

  if (timeSeconds >= ordered[0].time) {
    const slowTail = ordered[0].time * 1.45;
    if (timeSeconds >= slowTail) return 1;
    const ratio = (slowTail - timeSeconds) / (slowTail - ordered[0].time);
    return Math.max(1, Math.round(1 + ratio * (ordered[0].pct - 1)));
  }

  const fastest = ordered[ordered.length - 1];
  if (timeSeconds <= fastest.time) {
    const fastFloor = fastest.time * 0.72;
    if (timeSeconds <= fastFloor) return 99;
    const ratio = (fastest.time - timeSeconds) / (fastest.time - fastFloor);
    return Math.min(99, Math.round(fastest.pct + ratio * (99 - fastest.pct)));
  }

  for (let i = 0; i < ordered.length - 1; i += 1) {
    const slower = ordered[i];
    const faster = ordered[i + 1];
    if (timeSeconds <= slower.time && timeSeconds >= faster.time) {
      const ratio = (slower.time - timeSeconds) / (slower.time - faster.time);
      return Math.round(slower.pct + ratio * (faster.pct - slower.pct));
    }
  }
  return 50;
}

export function computeAgeGradedPercent(
  distanceId: RunningStandardsDistanceId,
  gender: RunningStandardsGender,
  age: number,
  timeSeconds: number,
): number {
  const config = getDistanceConfig(distanceId);
  const ageStandardSeconds =
    config.worldRecordSeconds[gender] * getAgeFactor(age);
  return Number(((ageStandardSeconds / timeSeconds) * 100).toFixed(1));
}

export function buildVdotHrefForStandard(
  distanceId: RunningStandardsDistanceId,
  timeSeconds: number,
): string {
  const config = getDistanceConfig(distanceId);
  return `/vdot-calculator?d=${config.distanceMeters}&t=${Math.round(timeSeconds)}&unit=${config.defaultPaceUnit}`;
}

export function runningStandardsToolId(distanceId: RunningStandardsDistanceId) {
  return RUNNING_STANDARD_TOOL_IDS[distanceId];
}

export function buildRacePredictorHrefForStandard(
  distanceId: RunningStandardsDistanceId,
  timeSeconds: number,
): string {
  const config = getDistanceConfig(distanceId);
  const rounded = Math.round(timeSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const hourPart = hours > 0 ? `&h=${hours}` : "";
  if (config.racePredictorPreset === "custom") {
    const customDistance =
      config.defaultPaceUnit === "km"
        ? config.distanceKm
        : config.distanceMiles;
    return `/race-time-predictor?mode=race&race=custom&unit=${config.defaultPaceUnit}&d=${customDistance}${hourPart}&m=${minutes}&s=${seconds}`;
  }
  return `/race-time-predictor?mode=race&race=${config.racePredictorPreset}&unit=${config.defaultPaceUnit}${hourPart}&m=${minutes}&s=${seconds}`;
}

export function buildPaceChartHrefForStandard(
  distanceId: RunningStandardsDistanceId,
  targetSeconds: number,
): string | null {
  const config = getDistanceConfig(distanceId);
  if (!config.paceChartHref) return null;
  if (!config.parameterizePaceChartHref) return config.paceChartHref;
  return `${config.paceChartHref}?target=${Math.round(targetSeconds)}`;
}

export function buildTrainingPlanHrefForStandard(
  distanceId: RunningStandardsDistanceId,
  tier: RunningStandardsResultTier,
  targetSeconds: number,
): string | null {
  const config = getDistanceConfig(distanceId);
  if (!config.trainingPlanHref) return null;
  return `${config.trainingPlanHref}?source=running-times-${distanceId}&tier=${tier}&target=${Math.round(targetSeconds)}`;
}

export type MilestonePaceRow = {
  id: string;
  timeSeconds: number;
  paceSecPerKm: number;
  paceSecPerMile: number;
  paceSecPer400m: number;
  vdot: number | null;
  splitsHref?: string;
};

export function buildMilestonePaceRows(
  distanceId: RunningStandardsDistanceId,
): MilestonePaceRow[] {
  const config = getDistanceConfig(distanceId);
  if (!config.milestones?.length) return [];
  return config.milestones.map((milestone) => ({
    id: milestone.id,
    timeSeconds: milestone.timeSeconds,
    paceSecPerKm: Math.round(milestone.timeSeconds / config.distanceKm),
    paceSecPerMile: Math.round(milestone.timeSeconds / config.distanceMiles),
    paceSecPer400m: Math.round(
      (milestone.timeSeconds / config.distanceMeters) * 400,
    ),
    vdot: vdotFromRace(config.distanceMeters, milestone.timeSeconds),
    ...(milestone.splitsHref ? { splitsHref: milestone.splitsHref } : {}),
  }));
}

export type RunningStandardEvaluation = {
  distanceId: RunningStandardsDistanceId;
  gender: RunningStandardsGender;
  age: number;
  timeSeconds: number;
  paceSecPerKm: number;
  paceSecPerMile: number;
  paceSecPer400m: number;
  ageFactor: number;
  benchmarks: TierBenchmarksSeconds;
  tier: RunningStandardsResultTier;
  nextTier: RunningStandardsTier | null;
  nextTierTargetSeconds: number | null;
  nextTierPaceSecPerKm: number | null;
  nextTierPaceSecPerMile: number | null;
  secondsToNextTier: number | null;
  ageGradedPercent: number;
  percentile: number;
  topPercent: number;
  vdot: number | null;
  bostonQualifying: BostonQualifyingEvaluation | null;
  riegelPredictions: RiegelPredictionRow[];
  highlightedTableAge: StandardsTableAge | null;
  paceChartHref: string | null;
  trainingPlanHref: string | null;
  vdotHref: string;
  racePredictorHref: string;
};

export function evaluateRunningStandard(input: {
  distanceId: RunningStandardsDistanceId;
  gender: RunningStandardsGender;
  age: number;
  timeSeconds: number;
}): RunningStandardEvaluation | null {
  const { distanceId, gender, age, timeSeconds } = input;
  const config = getDistanceConfig(distanceId);
  const minAge = config.minAge ?? RUNNING_STANDARDS_MIN_AGE;
  if (
    !Number.isFinite(age) ||
    age < minAge ||
    age > RUNNING_STANDARDS_MAX_AGE ||
    !isTimeInRange(distanceId, timeSeconds)
  ) {
    return null;
  }

  const safeAge = Math.round(age);
  const ageFactor = getAgeFactor(safeAge);
  const benchmarks = getAgeTierBenchmarks(distanceId, gender, safeAge);
  const classification = classifyTier(timeSeconds, benchmarks);
  const nextTierPaceSecPerKm =
    classification.nextTierTargetSeconds != null
      ? Math.round(classification.nextTierTargetSeconds / config.distanceKm)
      : null;
  const nextTierPaceSecPerMile =
    classification.nextTierTargetSeconds != null
      ? Math.round(classification.nextTierTargetSeconds / config.distanceMiles)
      : null;
  const ageGradedPercent = computeAgeGradedPercent(
    distanceId,
    gender,
    safeAge,
    timeSeconds,
  );
  const percentile = estimatePeerPercentile(timeSeconds, benchmarks);
  const topPercent = Math.max(1, Math.min(99, 100 - percentile));
  const vdot = vdotFromRace(config.distanceMeters, timeSeconds);
  const bostonQualifying =
    distanceId === "marathon"
      ? evaluateBostonQualifyingGap({ gender, age: safeAge, timeSeconds })
      : null;
  const riegelPredictions = predictRiegelRaceTimes(
    config.distanceMeters,
    timeSeconds,
  );
  const ctaTargetSeconds =
    classification.nextTierTargetSeconds ?? Math.round(timeSeconds);

  return {
    distanceId,
    gender,
    age: safeAge,
    timeSeconds,
    paceSecPerKm: timeSeconds / config.distanceKm,
    paceSecPerMile: timeSeconds / config.distanceMiles,
    paceSecPer400m: (timeSeconds / config.distanceMeters) * 400,
    ageFactor,
    benchmarks,
    ...classification,
    nextTierPaceSecPerKm,
    nextTierPaceSecPerMile,
    ageGradedPercent,
    percentile,
    topPercent,
    vdot,
    bostonQualifying,
    riegelPredictions,
    highlightedTableAge: config.exactTableAges
      ? getTableAgesForDistance(distanceId).find((age) => age === safeAge) ?? null
      : nearestTableAge(safeAge, distanceId),
    paceChartHref: buildPaceChartHrefForStandard(distanceId, ctaTargetSeconds),
    trainingPlanHref: buildTrainingPlanHrefForStandard(
      distanceId,
      classification.tier,
      ctaTargetSeconds,
    ),
    vdotHref: buildVdotHrefForStandard(distanceId, timeSeconds),
    racePredictorHref: buildRacePredictorHrefForStandard(
      distanceId,
      timeSeconds,
    ),
  };
}
