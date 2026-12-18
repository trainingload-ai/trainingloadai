export const COOPER_TEST_PATH = "/cooper-test-calculator" as const;
export const COOPER_TEST_CHART_IMAGE =
  "/images/charts/cooper-test-vo2max-norms-chart.png" as const;
export const COOPER_TEST_OG_IMAGE = "/og/cooper-test-calculator.png" as const;

export const COOPER_DURATION_SECONDS = 720;
export const METERS_PER_KM = 1000;
export const METERS_PER_MILE = 1609.344;
export const METERS_PER_TRACK_LAP = 400;
export const COOPER_1_5_MILE_DISTANCE_M = 1.5 * METERS_PER_MILE;

export const COOPER_MIN_DISTANCE_M = 800;
export const COOPER_MAX_DISTANCE_M = 4500;
export const COOPER_MIN_AGE = 13;
export const COOPER_MAX_AGE = 100;
export const COOPER_MIN_TARGET_VO2 = 15;
export const COOPER_MAX_TARGET_VO2 = 90;
export const COOPER_MIN_MILE15_SEC = 360;
export const COOPER_MAX_MILE15_SEC = 1800;

export const COOPER_MODES = ["12min", "target", "mile15"] as const;
export type CooperMode = (typeof COOPER_MODES)[number];

export const COOPER_DISTANCE_UNITS = ["m", "km", "mi", "laps"] as const;
export type CooperDistanceUnit = (typeof COOPER_DISTANCE_UNITS)[number];

export const COOPER_SEXES = ["male", "female"] as const;
export type CooperSex = (typeof COOPER_SEXES)[number];

export const COOPER_RATING_IDS = [
  "very_poor",
  "poor",
  "fair",
  "good",
  "excellent",
] as const;
export type CooperRatingId = (typeof COOPER_RATING_IDS)[number];

export const COOPER_AGE_BRACKET_IDS = [
  "13-14",
  "15-16",
  "17-19",
  "20-29",
  "30-39",
  "40-49",
  "50+",
] as const;
export type CooperAgeBracketId = (typeof COOPER_AGE_BRACKET_IDS)[number];

export type CooperUnitBound = {
  min: number;
  max: number;
  decimals: number;
  step: number;
};

/**
 * Per-unit input bounds strictly contained within [800 m, 4,500 m] so
 * HTML min/max attributes, validation, and unit-toggle clamping stay 100% aligned.
 */
export const COOPER_UNIT_BOUNDS: Readonly<
  Record<CooperDistanceUnit, CooperUnitBound>
> = {
  m: { min: 800, max: 4500, decimals: 0, step: 10 },
  km: { min: 0.8, max: 4.5, decimals: 2, step: 0.05 },
  mi: { min: 0.5, max: 2.79, decimals: 2, step: 0.05 },
  laps: { min: 2, max: 11.25, decimals: 2, step: 0.25 },
};

export type CooperNormBand = {
  poorMin: number;
  fairMin: number;
  goodMin: number;
  goodMax: number;
};

export type CooperAgeNormRow = CooperNormBand & {
  bracketId: CooperAgeBracketId;
  minAge: number;
  maxAge: number;
};

/**
 * Cooper Institute 12-minute run distance norms (meters) with contiguous,
 * gap-free boundaries across all five fitness categories:
 * - very_poor: < poorMin
 * - poor:      poorMin .. (fairMin - 1)
 * - fair:      fairMin .. (goodMin - 1)
 * - good:      goodMin .. goodMax
 * - excellent: > goodMax
 */
export const COOPER_AGE_NORMS: Readonly<
  Record<CooperSex, readonly CooperAgeNormRow[]>
> = {
  male: [
    {
      bracketId: "13-14",
      minAge: 13,
      maxAge: 14,
      poorMin: 2100,
      fairMin: 2200,
      goodMin: 2400,
      goodMax: 2700,
    },
    {
      bracketId: "15-16",
      minAge: 15,
      maxAge: 16,
      poorMin: 2200,
      fairMin: 2300,
      goodMin: 2500,
      goodMax: 2800,
    },
    {
      bracketId: "17-19",
      minAge: 17,
      maxAge: 19,
      poorMin: 2300,
      fairMin: 2500,
      goodMin: 2700,
      goodMax: 3000,
    },
    {
      bracketId: "20-29",
      minAge: 20,
      maxAge: 29,
      poorMin: 1600,
      fairMin: 2200,
      goodMin: 2400,
      goodMax: 2800,
    },
    {
      bracketId: "30-39",
      minAge: 30,
      maxAge: 39,
      poorMin: 1500,
      fairMin: 1900,
      goodMin: 2300,
      goodMax: 2700,
    },
    {
      bracketId: "40-49",
      minAge: 40,
      maxAge: 49,
      poorMin: 1400,
      fairMin: 1700,
      goodMin: 2100,
      goodMax: 2500,
    },
    {
      bracketId: "50+",
      minAge: 50,
      maxAge: 100,
      poorMin: 1300,
      fairMin: 1600,
      goodMin: 2000,
      goodMax: 2400,
    },
  ],
  female: [
    {
      bracketId: "13-14",
      minAge: 13,
      maxAge: 14,
      poorMin: 1500,
      fairMin: 1600,
      goodMin: 1900,
      goodMax: 2000,
    },
    {
      bracketId: "15-16",
      minAge: 15,
      maxAge: 16,
      poorMin: 1600,
      fairMin: 1700,
      goodMin: 2000,
      goodMax: 2100,
    },
    {
      bracketId: "17-19",
      minAge: 17,
      maxAge: 19,
      poorMin: 1700,
      fairMin: 1800,
      goodMin: 2100,
      goodMax: 2300,
    },
    {
      bracketId: "20-29",
      minAge: 20,
      maxAge: 29,
      poorMin: 1500,
      fairMin: 1800,
      goodMin: 2200,
      goodMax: 2700,
    },
    {
      bracketId: "30-39",
      minAge: 30,
      maxAge: 39,
      poorMin: 1400,
      fairMin: 1700,
      goodMin: 2000,
      goodMax: 2500,
    },
    {
      bracketId: "40-49",
      minAge: 40,
      maxAge: 49,
      poorMin: 1200,
      fairMin: 1500,
      goodMin: 1900,
      goodMax: 2300,
    },
    {
      bracketId: "50+",
      minAge: 50,
      maxAge: 100,
      poorMin: 1100,
      fairMin: 1400,
      goodMin: 1700,
      goodMax: 2200,
    },
  ],
};

export type CooperExperiencedNormRow = CooperNormBand & {
  sex: CooperSex;
};

export const COOPER_EXPERIENCED_NORMS: readonly CooperExperiencedNormRow[] = [
  {
    sex: "male",
    poorMin: 2800,
    fairMin: 3100,
    goodMin: 3400,
    goodMax: 3700,
  },
  {
    sex: "female",
    poorMin: 2100,
    fairMin: 2400,
    goodMin: 2700,
    goodMax: 3000,
  },
];

export const COOPER_TRACK_PACING_DISTANCES_M = [
  2000, 2400, 2800, 3000, 3200,
] as const;

export function cooperVo2MaxFromDistanceM(distanceM: number): number {
  return (distanceM - 504.9) / 44.73;
}

export function cooperDistanceMFromVo2Max(vo2Max: number): number {
  return vo2Max * 44.73 + 504.9;
}

export function cooper15MileVo2Max(totalSeconds: number): number {
  const timeMinutes = totalSeconds / 60;
  return 3.5 + 483 / timeMinutes;
}

export function distanceToMeters(
  value: number,
  unit: CooperDistanceUnit,
): number {
  switch (unit) {
    case "m":
      return value;
    case "km":
      return value * METERS_PER_KM;
    case "mi":
      return value * METERS_PER_MILE;
    case "laps":
      return value * METERS_PER_TRACK_LAP;
  }
}

export function metersToUnit(
  distanceM: number,
  unit: CooperDistanceUnit,
): number {
  switch (unit) {
    case "m":
      return distanceM;
    case "km":
      return distanceM / METERS_PER_KM;
    case "mi":
      return distanceM / METERS_PER_MILE;
    case "laps":
      return distanceM / METERS_PER_TRACK_LAP;
  }
}

export function formatCooperPace(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatCooperClock(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function getCooperAgeNormRow(
  sex: CooperSex,
  age: number,
): CooperAgeNormRow {
  const rows = COOPER_AGE_NORMS[sex];
  for (const row of rows) {
    if (age >= row.minAge && age <= row.maxAge) {
      return row;
    }
  }
  return age < rows[0].minAge ? rows[0] : rows[rows.length - 1];
}

export function classifyCooperBand(
  distanceM: number,
  band: CooperNormBand,
): CooperRatingId {
  if (distanceM < band.poorMin) return "very_poor";
  if (distanceM < band.fairMin) return "poor";
  if (distanceM < band.goodMin) return "fair";
  if (distanceM <= band.goodMax) return "good";
  return "excellent";
}

export function classifyCooperDistance(
  distanceM: number,
  sex: CooperSex,
  age: number,
): { rating: CooperRatingId; normRow: CooperAgeNormRow } {
  const normRow = getCooperAgeNormRow(sex, age);
  return {
    rating: classifyCooperBand(distanceM, normRow),
    normRow,
  };
}

export type CooperTrackPacingRow = {
  distanceM: number;
  distanceKm: number;
  distanceMiles: number;
  laps400m: number;
  lap400mSec: number;
  paceSecPerKm: number;
  paceSecPerMi: number;
  masKmh: number;
  vo2Max: number;
};

export function buildTrackPacingRows(): CooperTrackPacingRow[] {
  return COOPER_TRACK_PACING_DISTANCES_M.map((distanceM) => {
    const distanceKm = distanceM / METERS_PER_KM;
    const distanceMiles = distanceM / METERS_PER_MILE;
    const laps400m = distanceM / METERS_PER_TRACK_LAP;
    const masMps = distanceM / COOPER_DURATION_SECONDS;
    return {
      distanceM,
      distanceKm,
      distanceMiles,
      laps400m,
      lap400mSec: COOPER_DURATION_SECONDS / laps400m,
      paceSecPerKm: COOPER_DURATION_SECONDS / distanceKm,
      paceSecPerMi: COOPER_DURATION_SECONDS / distanceMiles,
      masKmh: masMps * 3.6,
      vo2Max: cooperVo2MaxFromDistanceM(distanceM),
    };
  });
}
