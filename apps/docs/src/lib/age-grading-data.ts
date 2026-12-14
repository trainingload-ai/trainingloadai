export const AGE_GRADING_PATH = "/age-grading-calculator" as const;
export const AGE_GRADING_CHART_IMAGE =
  "/images/charts/wma-age-grading-score-chart.png" as const;
export const AGE_GRADING_OG_IMAGE = "/og/age-grading-calculator.png" as const;

export const AGE_GRADING_GENDERS = ["male", "female"] as const;
export type AgeGradingGender = (typeof AGE_GRADING_GENDERS)[number];

export const AGE_GRADING_MODES = ["single", "compare"] as const;
export type AgeGradingMode = (typeof AGE_GRADING_MODES)[number];

export const AGE_GRADING_DISTANCE_IDS = [
  "1-mile",
  "5k",
  "8k",
  "10k",
  "15k",
  "10-miles",
  "half-marathon",
  "marathon",
] as const;
export type AgeGradingDistanceId = (typeof AGE_GRADING_DISTANCE_IDS)[number];

export const WMA_LEVEL_IDS = [
  "world_record",
  "world_class",
  "national_class",
  "regional_class",
  "local_class",
  "recreational",
] as const;
export type WmaLevelId = (typeof WMA_LEVEL_IDS)[number];

export const AGE_GRADING_MIN_AGE = 8;
export const AGE_GRADING_MAX_AGE = 100;
export const AGE_GRADING_MAX_TIME_SECONDS = 12 * 3600;
export const AGE_GRADING_MIN_RECORD_RATIO = 0.8;

export const QUICK_REFERENCE_AGES = [25, 35, 45, 55, 65, 75] as const;
export type QuickReferenceAge = (typeof QUICK_REFERENCE_AGES)[number];

export const CHART_REFERENCE_LEVEL_PERCENTS: Readonly<
  Record<WmaLevelId, number>
> = {
  world_record: 100,
  world_class: 90,
  national_class: 80,
  regional_class: 70,
  local_class: 60,
  recreational: 50,
};

export type AgeFactorProfile = "mile" | "road" | "marathon";

export type AgeGradingDistanceConfig = {
  id: AgeGradingDistanceId;
  distanceMeters: number;
  distanceKm: number;
  distanceMiles: number;
  defaultPaceUnit: "km" | "mi";
  racePredictorPreset: "custom" | "5k" | "10k" | "half" | "marathon";
  ageFactorProfile: AgeFactorProfile;
  openStandardSeconds: Readonly<Record<AgeGradingGender, number>>;
};

export const AGE_GRADING_DISTANCES: Readonly<
  Record<AgeGradingDistanceId, AgeGradingDistanceConfig>
> = {
  "1-mile": {
    id: "1-mile",
    distanceMeters: 1609.344,
    distanceKm: 1.609344,
    distanceMiles: 1,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    ageFactorProfile: "mile",
    openStandardSeconds: {
      male: 232,
      female: 254,
    },
  },
  "5k": {
    id: "5k",
    distanceMeters: 5000,
    distanceKm: 5,
    distanceMiles: 5000 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "5k",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 769,
      female: 859,
    },
  },
  "8k": {
    id: "8k",
    distanceMeters: 8000,
    distanceKm: 8,
    distanceMiles: 8000 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "custom",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 1254,
      female: 1394,
    },
  },
  "10k": {
    id: "10k",
    distanceMeters: 10000,
    distanceKm: 10,
    distanceMiles: 10000 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "10k",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 1584,
      female: 1761,
    },
  },
  "15k": {
    id: "15k",
    distanceMeters: 15000,
    distanceKm: 15,
    distanceMiles: 15000 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "custom",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 2442,
      female: 2660,
    },
  },
  "10-miles": {
    id: "10-miles",
    distanceMeters: 16093.44,
    distanceKm: 16.09344,
    distanceMiles: 10,
    defaultPaceUnit: "mi",
    racePredictorPreset: "custom",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 2625,
      female: 2865,
    },
  },
  "half-marathon": {
    id: "half-marathon",
    distanceMeters: 21097.5,
    distanceKm: 21.0975,
    distanceMiles: 21097.5 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "half",
    ageFactorProfile: "road",
    openStandardSeconds: {
      male: 3451,
      female: 3772,
    },
  },
  marathon: {
    id: "marathon",
    distanceMeters: 42195,
    distanceKm: 42.195,
    distanceMiles: 42195 / 1609.344,
    defaultPaceUnit: "km",
    racePredictorPreset: "marathon",
    ageFactorProfile: "marathon",
    openStandardSeconds: {
      male: 7235,
      female: 7796,
    },
  },
};

type AgeAnchor = Readonly<{ age: number; factor: number }>;

/**
 * WMA-aligned road age-grading factor anchor tables (age 8..100).
 * Prime open ages 20..34 equal 1.0000; linear interpolation is applied
 * between anchors so every integer age in [8, 100] produces a smooth factor.
 */
const WMA_AGE_FACTOR_ANCHORS: Readonly<
  Record<
    AgeGradingGender,
    Readonly<Record<AgeFactorProfile, readonly AgeAnchor[]>>
  >
> = {
  male: {
    mile: [
      { age: 8, factor: 0.72 },
      { age: 10, factor: 0.785 },
      { age: 12, factor: 0.845 },
      { age: 14, factor: 0.902 },
      { age: 15, factor: 0.928 },
      { age: 17, factor: 0.968 },
      { age: 19, factor: 0.992 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.98 },
      { age: 40, factor: 0.941 },
      { age: 45, factor: 0.903 },
      { age: 50, factor: 0.866 },
      { age: 55, factor: 0.829 },
      { age: 60, factor: 0.79 },
      { age: 65, factor: 0.747 },
      { age: 70, factor: 0.698 },
      { age: 75, factor: 0.641 },
      { age: 80, factor: 0.574 },
      { age: 85, factor: 0.495 },
      { age: 90, factor: 0.408 },
      { age: 95, factor: 0.32 },
      { age: 100, factor: 0.24 },
    ],
    road: [
      { age: 8, factor: 0.74 },
      { age: 10, factor: 0.802 },
      { age: 12, factor: 0.86 },
      { age: 14, factor: 0.914 },
      { age: 15, factor: 0.943 },
      { age: 17, factor: 0.976 },
      { age: 19, factor: 0.994 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.985 },
      { age: 40, factor: 0.952 },
      { age: 45, factor: 0.9154 },
      { age: 50, factor: 0.881 },
      { age: 55, factor: 0.845 },
      { age: 60, factor: 0.808 },
      { age: 65, factor: 0.768 },
      { age: 70, factor: 0.724 },
      { age: 75, factor: 0.672 },
      { age: 80, factor: 0.61 },
      { age: 85, factor: 0.535 },
      { age: 90, factor: 0.448 },
      { age: 95, factor: 0.358 },
      { age: 100, factor: 0.272 },
    ],
    marathon: [
      { age: 8, factor: 0.735 },
      { age: 10, factor: 0.798 },
      { age: 12, factor: 0.858 },
      { age: 14, factor: 0.912 },
      { age: 15, factor: 0.94 },
      { age: 17, factor: 0.974 },
      { age: 19, factor: 0.994 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.996 },
      { age: 40, factor: 0.968 },
      { age: 45, factor: 0.932 },
      { age: 50, factor: 0.896 },
      { age: 55, factor: 0.858 },
      { age: 60, factor: 0.818 },
      { age: 65, factor: 0.775 },
      { age: 70, factor: 0.726 },
      { age: 75, factor: 0.668 },
      { age: 80, factor: 0.598 },
      { age: 85, factor: 0.516 },
      { age: 90, factor: 0.425 },
      { age: 95, factor: 0.335 },
      { age: 100, factor: 0.25 },
    ],
  },
  female: {
    mile: [
      { age: 8, factor: 0.775 },
      { age: 10, factor: 0.842 },
      { age: 12, factor: 0.902 },
      { age: 14, factor: 0.95 },
      { age: 15, factor: 0.968 },
      { age: 17, factor: 0.99 },
      { age: 19, factor: 0.998 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.982 },
      { age: 40, factor: 0.948 },
      { age: 45, factor: 0.91 },
      { age: 50, factor: 0.862 },
      { age: 55, factor: 0.808 },
      { age: 60, factor: 0.752 },
      { age: 65, factor: 0.696 },
      { age: 70, factor: 0.638 },
      { age: 75, factor: 0.576 },
      { age: 80, factor: 0.506 },
      { age: 85, factor: 0.43 },
      { age: 90, factor: 0.348 },
      { age: 95, factor: 0.27 },
      { age: 100, factor: 0.2 },
    ],
    road: [
      { age: 8, factor: 0.79 },
      { age: 10, factor: 0.855 },
      { age: 12, factor: 0.912 },
      { age: 14, factor: 0.958 },
      { age: 15, factor: 0.974 },
      { age: 17, factor: 0.992 },
      { age: 19, factor: 0.999 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.988 },
      { age: 40, factor: 0.958 },
      { age: 45, factor: 0.922 },
      { age: 50, factor: 0.874 },
      { age: 55, factor: 0.822 },
      { age: 60, factor: 0.77 },
      { age: 65, factor: 0.718 },
      { age: 70, factor: 0.664 },
      { age: 75, factor: 0.606 },
      { age: 80, factor: 0.54 },
      { age: 85, factor: 0.464 },
      { age: 90, factor: 0.382 },
      { age: 95, factor: 0.302 },
      { age: 100, factor: 0.228 },
    ],
    marathon: [
      { age: 8, factor: 0.78 },
      { age: 10, factor: 0.848 },
      { age: 12, factor: 0.908 },
      { age: 14, factor: 0.954 },
      { age: 15, factor: 0.97 },
      { age: 17, factor: 0.99 },
      { age: 19, factor: 0.998 },
      { age: 20, factor: 1.0 },
      { age: 34, factor: 1.0 },
      { age: 35, factor: 0.996 },
      { age: 40, factor: 0.966 },
      { age: 45, factor: 0.93 },
      { age: 50, factor: 0.884 },
      { age: 55, factor: 0.836 },
      { age: 60, factor: 0.785 },
      { age: 65, factor: 0.731 },
      { age: 70, factor: 0.675 },
      { age: 75, factor: 0.614 },
      { age: 80, factor: 0.544 },
      { age: 85, factor: 0.462 },
      { age: 90, factor: 0.376 },
      { age: 95, factor: 0.294 },
      { age: 100, factor: 0.218 },
    ],
  },
};

export function formatClockDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function getWmaAgeFactor(
  distanceId: AgeGradingDistanceId,
  gender: AgeGradingGender,
  age: number,
): number {
  const safeAge = Math.min(
    AGE_GRADING_MAX_AGE,
    Math.max(AGE_GRADING_MIN_AGE, Math.round(age)),
  );
  const profile = AGE_GRADING_DISTANCES[distanceId].ageFactorProfile;
  const anchors = WMA_AGE_FACTOR_ANCHORS[gender][profile];

  if (safeAge <= anchors[0].age) return anchors[0].factor;
  const last = anchors[anchors.length - 1];
  if (safeAge >= last.age) return last.factor;

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const low = anchors[i];
    const high = anchors[i + 1];
    if (safeAge >= low.age && safeAge <= high.age) {
      if (low.age === high.age) return low.factor;
      const ratio = (safeAge - low.age) / (high.age - low.age);
      return Number(
        (low.factor + ratio * (high.factor - low.factor)).toFixed(4),
      );
    }
  }
  return 1.0;
}

export function finishTimeForTargetPercent(
  distanceId: AgeGradingDistanceId,
  gender: AgeGradingGender,
  age: number,
  targetPercent: number,
): number {
  const openStandard =
    AGE_GRADING_DISTANCES[distanceId].openStandardSeconds[gender];
  const ageFactor = getWmaAgeFactor(distanceId, gender, age);
  const ageStandard = openStandard / ageFactor;
  return Math.round(ageStandard / (targetPercent / 100));
}

export type ScoreTierChartRow = {
  level: WmaLevelId;
  percent: number;
  male5kSec: number;
  female5kSec: number;
  male10kSec: number;
  female10kSec: number;
  maleHalfSec: number;
  femaleHalfSec: number;
  maleMarathonSec: number;
  femaleMarathonSec: number;
};

export function buildScoreTierChartRows(): ScoreTierChartRow[] {
  return WMA_LEVEL_IDS.map((level) => {
    const percent = CHART_REFERENCE_LEVEL_PERCENTS[level];
    return {
      level,
      percent,
      male5kSec: finishTimeForTargetPercent("5k", "male", 25, percent),
      female5kSec: finishTimeForTargetPercent("5k", "female", 25, percent),
      male10kSec: finishTimeForTargetPercent("10k", "male", 25, percent),
      female10kSec: finishTimeForTargetPercent("10k", "female", 25, percent),
      maleHalfSec: finishTimeForTargetPercent(
        "half-marathon",
        "male",
        25,
        percent,
      ),
      femaleHalfSec: finishTimeForTargetPercent(
        "half-marathon",
        "female",
        25,
        percent,
      ),
      maleMarathonSec: finishTimeForTargetPercent(
        "marathon",
        "male",
        25,
        percent,
      ),
      femaleMarathonSec: finishTimeForTargetPercent(
        "marathon",
        "female",
        25,
        percent,
      ),
    };
  });
}

export type QuickAgeReferenceRow = {
  age: QuickReferenceAge;
  male5kFactor: number;
  male5k70Sec: number;
  female5kFactor: number;
  female5k70Sec: number;
  maleMarathonFactor: number;
  maleMarathon70Sec: number;
  femaleMarathonFactor: number;
  femaleMarathon70Sec: number;
};

export function buildQuickAgeReferenceRows(): QuickAgeReferenceRow[] {
  return QUICK_REFERENCE_AGES.map((age) => ({
    age,
    male5kFactor: getWmaAgeFactor("5k", "male", age),
    male5k70Sec: finishTimeForTargetPercent("5k", "male", age, 70),
    female5kFactor: getWmaAgeFactor("5k", "female", age),
    female5k70Sec: finishTimeForTargetPercent("5k", "female", age, 70),
    maleMarathonFactor: getWmaAgeFactor("marathon", "male", age),
    maleMarathon70Sec: finishTimeForTargetPercent("marathon", "male", age, 70),
    femaleMarathonFactor: getWmaAgeFactor("marathon", "female", age),
    femaleMarathon70Sec: finishTimeForTargetPercent(
      "marathon",
      "female",
      age,
      70,
    ),
  }));
}
