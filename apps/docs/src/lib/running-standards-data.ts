export const RUNNING_STANDARDS_GENDERS = ["male", "female"] as const;
export type RunningStandardsGender = (typeof RUNNING_STANDARDS_GENDERS)[number];

export const RUNNING_STANDARDS_TIERS = [
  "beginner",
  "novice",
  "intermediate",
  "advanced",
  "elite",
] as const;
export type RunningStandardsTier = (typeof RUNNING_STANDARDS_TIERS)[number];

export const RUNNING_STANDARDS_DISTANCE_IDS = [
  "1-mile",
  "5k",
  "10k",
  "half-marathon",
] as const;
export type RunningStandardsDistanceId =
  (typeof RUNNING_STANDARDS_DISTANCE_IDS)[number];

export type RunningStandardsPaceUnit = "km" | "mi";
export type RunningStandardsPredictorPreset =
  | "custom"
  | "5k"
  | "10k"
  | "half"
  | "marathon";

export const RUNNING_STANDARDS_MIN_AGE = 15;
export const RUNNING_STANDARDS_MAX_AGE = 80;

export const TABLE_AGES = [
  15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70,
] as const;
export type TableAge = (typeof TABLE_AGES)[number];

export const HALF_MARATHON_TABLE_AGES = [
  18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70,
] as const;
export type StandardsTableAge =
  | TableAge
  | (typeof HALF_MARATHON_TABLE_AGES)[number];

/**
 * WMA-style age-degradation time multipliers (1.00 = prime adult baseline 20–35).
 * Linear interpolation is applied between 5-year anchor ages from 15 to 80.
 */
export const AGE_FACTOR_ANCHORS: ReadonlyArray<{
  age: number;
  factor: number;
}> = [
  { age: 15, factor: 1.06 },
  { age: 20, factor: 1.0 },
  { age: 25, factor: 1.0 },
  { age: 30, factor: 1.0 },
  { age: 35, factor: 1.0 },
  { age: 40, factor: 1.02 },
  { age: 45, factor: 1.05 },
  { age: 50, factor: 1.09 },
  { age: 55, factor: 1.14 },
  { age: 60, factor: 1.2 },
  { age: 65, factor: 1.27 },
  { age: 70, factor: 1.36 },
  { age: 75, factor: 1.47 },
  { age: 80, factor: 1.6 },
];

export type TierBenchmarksSeconds = Readonly<
  Record<RunningStandardsTier, number>
>;

export type RunningStandardsMilestone = {
  id: string;
  timeSeconds: number;
};

export type RunningStandardsDistanceConfig = {
  id: RunningStandardsDistanceId;
  path: string;
  chartImagePath: string;
  ogImagePath: string;
  distanceMeters: number;
  distanceMiles: number;
  distanceKm: number;
  defaultPaceUnit: RunningStandardsPaceUnit;
  racePredictorPreset: RunningStandardsPredictorPreset;
  paceChartHref?: string;
  parameterizePaceChartHref?: boolean;
  trainingPlanHref?: string;
  minTimeSeconds: number;
  maxTimeSeconds: number;
  defaultInput: {
    gender: RunningStandardsGender;
    age: number;
    timeSeconds: number;
    timeText: string;
  };
  worldRecordSeconds: Readonly<Record<RunningStandardsGender, number>>;
  baselineAdultSeconds: Readonly<
    Record<RunningStandardsGender, TierBenchmarksSeconds>
  >;
  milestones?: ReadonlyArray<RunningStandardsMilestone>;
  tableAges?: readonly StandardsTableAge[];
};

export const RUNNING_STANDARDS_DISTANCES: Readonly<
  Record<RunningStandardsDistanceId, RunningStandardsDistanceConfig>
> = {
  "1-mile": {
    id: "1-mile",
    path: "/running-times/1-mile",
    chartImagePath: "/images/charts/average-mile-time-by-age-chart.png",
    ogImagePath: "/og/running-times-1-mile.png",
    distanceMeters: 1609.344,
    distanceMiles: 1,
    distanceKm: 1.609344,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    minTimeSeconds: 210,
    maxTimeSeconds: 1800,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 450,
      timeText: "07:30",
    },
    worldRecordSeconds: {
      male: 223.13,
      female: 247.64,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 565,
        novice: 468,
        intermediate: 398,
        advanced: 346,
        elite: 308,
      },
      female: {
        beginner: 640,
        novice: 540,
        intermediate: 464,
        advanced: 408,
        elite: 366,
      },
    },
  },
  "5k": {
    id: "5k",
    path: "/running-times/5k",
    chartImagePath: "/images/charts/average-5k-time-by-age-chart.png",
    ogImagePath: "/og/running-times-5k.png",
    distanceMeters: 5000,
    distanceMiles: 5 / 1.609344,
    distanceKm: 5,
    defaultPaceUnit: "km",
    racePredictorPreset: "5k",
    paceChartHref: "/pace-charts/5k",
    parameterizePaceChartHref: true,
    trainingPlanHref: "/5k-training-plan",
    minTimeSeconds: 750,
    maxTimeSeconds: 5400,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 1500,
      timeText: "25:00",
    },
    worldRecordSeconds: {
      male: 755.36,
      female: 838.06,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 1838,
        novice: 1578,
        intermediate: 1361,
        advanced: 1186,
        elite: 1050,
      },
      female: {
        beginner: 2223,
        novice: 1908,
        intermediate: 1639,
        advanced: 1418,
        elite: 1242,
      },
    },
    milestones: [
      { id: "sub30", timeSeconds: 1800 },
      { id: "sub25", timeSeconds: 1500 },
      { id: "sub22", timeSeconds: 1320 },
      { id: "sub20", timeSeconds: 1200 },
      { id: "sub18", timeSeconds: 1080 },
    ],
  },
  "10k": {
    id: "10k",
    path: "/running-times/10k",
    chartImagePath: "/images/charts/average-10k-time-by-age-chart.png",
    ogImagePath: "/og/running-times-10k.png",
    distanceMeters: 10000,
    distanceMiles: 10000 / 1609.344,
    distanceKm: 10,
    defaultPaceUnit: "km",
    racePredictorPreset: "10k",
    paceChartHref: "/pace-charts/10k",
    minTimeSeconds: 1500,
    maxTimeSeconds: 10800,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 3000,
      timeText: "50:00",
    },
    worldRecordSeconds: {
      male: 1584,
      female: 1726,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 3916,
        novice: 3374,
        intermediate: 2908,
        advanced: 2525,
        elite: 2220,
      },
      female: {
        beginner: 4540,
        novice: 3906,
        intermediate: 3374,
        advanced: 2944,
        elite: 2606,
      },
    },
  },
  "half-marathon": {
    id: "half-marathon",
    path: "/running-times/half-marathon",
    chartImagePath:
      "/images/charts/average-half-marathon-time-by-age-chart.png",
    ogImagePath: "/og/running-times-half-marathon.png",
    distanceMeters: 21097.5,
    distanceMiles: 21097.5 / 1609.344,
    distanceKm: 21.0975,
    defaultPaceUnit: "km",
    racePredictorPreset: "half",
    paceChartHref: "/pace-charts/half-marathon",
    trainingPlanHref: "/half-marathon-training-plan",
    minTimeSeconds: 3300,
    maxTimeSeconds: 21600,
    defaultInput: {
      gender: "male",
      age: 30,
      timeSeconds: 6900,
      timeText: "1:55:00",
    },
    worldRecordSeconds: {
      male: 3450,
      female: 3772,
    },
    baselineAdultSeconds: {
      male: {
        beginner: 8613,
        novice: 7361,
        intermediate: 6348,
        advanced: 5550,
        elite: 4934,
      },
      female: {
        beginner: 9896,
        novice: 8515,
        intermediate: 7378,
        advanced: 6470,
        elite: 5763,
      },
    },
    tableAges: HALF_MARATHON_TABLE_AGES,
    milestones: [
      { id: "sub215", timeSeconds: 8100 },
      { id: "sub200", timeSeconds: 7200 },
      { id: "sub145", timeSeconds: 6300 },
      { id: "sub130", timeSeconds: 5400 },
      { id: "sub120", timeSeconds: 4800 },
    ],
  },
};

export function getTableAgesForDistance(
  distanceId?: RunningStandardsDistanceId,
): readonly StandardsTableAge[] {
  if (!distanceId) return TABLE_AGES;
  return RUNNING_STANDARDS_DISTANCES[distanceId].tableAges ?? TABLE_AGES;
}

export function getDistanceConfig(
  distanceId: RunningStandardsDistanceId,
): RunningStandardsDistanceConfig {
  return RUNNING_STANDARDS_DISTANCES[distanceId];
}

export function clampAge(age: number): number {
  if (!Number.isFinite(age)) return 30;
  return Math.min(
    RUNNING_STANDARDS_MAX_AGE,
    Math.max(RUNNING_STANDARDS_MIN_AGE, Math.round(age)),
  );
}

/**
 * Returns the WMA-style age time-multiplier for any age between 15 and 80
 * using linear interpolation between 5-year anchor points.
 */
export function getAgeFactor(age: number): number {
  const safeAge = clampAge(age);
  const first = AGE_FACTOR_ANCHORS[0];
  const last = AGE_FACTOR_ANCHORS[AGE_FACTOR_ANCHORS.length - 1];
  if (safeAge <= first.age) return first.factor;
  if (safeAge >= last.age) return last.factor;

  for (let i = 0; i < AGE_FACTOR_ANCHORS.length - 1; i += 1) {
    const low = AGE_FACTOR_ANCHORS[i];
    const high = AGE_FACTOR_ANCHORS[i + 1];
    if (safeAge >= low.age && safeAge <= high.age) {
      const ratio = (safeAge - low.age) / (high.age - low.age);
      return Number(
        (low.factor + ratio * (high.factor - low.factor)).toFixed(4),
      );
    }
  }
  return 1.0;
}

export function getAgeTierBenchmarks(
  distanceId: RunningStandardsDistanceId,
  gender: RunningStandardsGender,
  age: number,
): TierBenchmarksSeconds {
  const config = getDistanceConfig(distanceId);
  const baseline = config.baselineAdultSeconds[gender];
  const factor = getAgeFactor(age);

  return {
    beginner: Math.round(baseline.beginner * factor),
    novice: Math.round(baseline.novice * factor),
    intermediate: Math.round(baseline.intermediate * factor),
    advanced: Math.round(baseline.advanced * factor),
    elite: Math.round(baseline.elite * factor),
  };
}

export type StandardsTableRow = {
  age: StandardsTableAge;
  isPlusBracket: boolean;
  benchmarks: TierBenchmarksSeconds;
};

export function buildStandardsTableRows(
  distanceId: RunningStandardsDistanceId,
  gender: RunningStandardsGender,
): StandardsTableRow[] {
  return getTableAgesForDistance(distanceId).map((age) => ({
    age,
    isPlusBracket: age === 70,
    benchmarks: getAgeTierBenchmarks(distanceId, gender, age),
  }));
}

export function formatTimeMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
