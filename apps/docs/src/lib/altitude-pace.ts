import {
  computeVdotForDistanceTime,
  isSupportedVdot,
} from "../../../../packages/shared/vdot.ts";
import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatClock,
  formatPaceClock,
} from "./running-pace.ts";

export const ALTITUDE_PACE_PATH = "/altitude-pace-calculator";
export const ALTITUDE_PACE_CHART_IMAGE =
  "/images/charts/altitude-running-pace-slowdown-chart.png";
export const ALTITUDE_PACE_OG_IMAGE = "/og/altitude-pace-calculator.png";

export const FT_TO_METERS = 0.3048;
export const FT_TO_KM = 0.0003048;

export const MIN_ELEVATION_FT = 0;
export const MAX_ELEVATION_FT = 15000;
export const MIN_ELEVATION_M = 0;
/** Exact metric equivalent of 15,000 ft (15000 * 0.3048 = 4572 m). */
export const MAX_ELEVATION_M = 4572;

export const SEA_LEVEL_THRESHOLD_KM = 0.3;
export const MIN_VO2_FRACTION = 0.55;
export const MAX_VO2_FRACTION = 1.0;

/** Acclimated (2+ weeks) runners recover ~35% of the unacclimated slowdown. */
export const ACCLIMATED_SLOWDOWN_FACTOR = 0.65;
export const UNACCLIMATED_SLOWDOWN_FACTOR = 1.0;

/** Pace bounds aligned cleanly across min/km (2:30–20:00) and min/mi (4:02–32:11). */
export const MIN_PACE_SEC_PER_KM = 150;
export const MAX_PACE_SEC_PER_KM = 1200;
export const MIN_PACE_SEC_PER_MI = Math.ceil(MIN_PACE_SEC_PER_KM * KM_PER_MILE);
export const MAX_PACE_SEC_PER_MI = Math.floor(
  MAX_PACE_SEC_PER_KM * KM_PER_MILE,
);

export type AltitudeDirection = "sea_to_altitude" | "altitude_to_sea";
export type AltitudeInputMode = "race" | "pace";
export type AltitudeDistanceId = "5k" | "10k" | "half" | "marathon";
export type ElevationUnit = "ft" | "m";
export type AltitudePaceUnit = "min_per_mi" | "min_per_km";
export type AltitudeSeverityTier =
  | "negligible"
  | "mild"
  | "moderate"
  | "high"
  | "extreme";
export type AltitudePresetId =
  | "denver"
  | "albuquerque"
  | "flagstaff"
  | "mexico-city"
  | "bogota"
  | "leadville";

export const ALTITUDE_DISTANCE_IDS: readonly AltitudeDistanceId[] = [
  "5k",
  "10k",
  "half",
  "marathon",
] as const;

export const ALTITUDE_DISTANCE_KM: Readonly<Record<AltitudeDistanceId, number>> =
  {
    "5k": RACE_DISTANCES_KM["5k"],
    "10k": RACE_DISTANCES_KM["10k"],
    half: RACE_DISTANCES_KM.half,
    marathon: RACE_DISTANCES_KM.marathon,
  };

/** Aerobic weighting by distance/mode for Péronnet / Daniels altitude slowdown. */
export const AEROBIC_WEIGHT_BY_DISTANCE: Readonly<
  Record<AltitudeDistanceId, number>
> = {
  "5k": 0.62,
  "10k": 0.65,
  half: 0.68,
  marathon: 0.7,
};

export const PACE_MODE_AEROBIC_WEIGHT = 0.65;

export const RACE_TIME_BOUNDS_SEC: Readonly<
  Record<AltitudeDistanceId, { minSec: number; maxSec: number }>
> = {
  "5k": { minSec: 750, maxSec: 6000 }, // 12:30 – 1:40:00
  "10k": { minSec: 1500, maxSec: 12000 }, // 25:00 – 3:20:00
  half: { minSec: 3300, maxSec: 25200 }, // 55:00 – 7:00:00
  marathon: { minSec: 6900, maxSec: 50400 }, // 1:55:00 – 14:00:00
};

export type AltitudePreset = {
  id: AltitudePresetId;
  elevationFt: number;
  elevationM: number;
};

export const ALTITUDE_PRESETS: readonly AltitudePreset[] = [
  { id: "denver", elevationFt: 5280, elevationM: 1609 },
  { id: "albuquerque", elevationFt: 5312, elevationM: 1619 },
  { id: "flagstaff", elevationFt: 6910, elevationM: 2106 },
  { id: "mexico-city", elevationFt: 7350, elevationM: 2240 },
  { id: "bogota", elevationFt: 8660, elevationM: 2640 },
  { id: "leadville", elevationFt: 10152, elevationM: 3094 },
] as const;

export const DEFAULT_ALTITUDE_PACE_STATE = {
  direction: "sea_to_altitude" as AltitudeDirection,
  inputMode: "race" as AltitudeInputMode,
  distance: "10k" as AltitudeDistanceId,
  elevationUnit: "ft" as ElevationUnit,
  elevationValue: 5280,
  paceUnit: "min_per_km" as AltitudePaceUnit,
  raceTimeSec: 45 * 60, // 45:00 (4:30/km)
  paceSecPerUnit: 270, // 4:30/km
  acclimated: false,
};

export type AltitudePaceInput = {
  direction: AltitudeDirection;
  inputMode: AltitudeInputMode;
  distance: AltitudeDistanceId;
  elevationUnit: ElevationUnit;
  elevationValue: number;
  paceUnit: AltitudePaceUnit;
  raceTimeSec?: number;
  paceSecPerUnit?: number;
  acclimated: boolean;
};

export type AltitudeDistanceBreakdownRow = {
  distance: AltitudeDistanceId;
  aerobicWeight: number;
  slowdownUnacclimatedPct: number;
  slowdownAcclimatedPct: number;
  slowdownEffectivePct: number;
  seaLevelTimeSec: number;
  altitudeTimeSec: number;
  timeDeltaSec: number;
  seaLevelTime: string;
  altitudeTime: string;
  timeDeltaFormatted: string;
  altitudePacePerKm: string;
  altitudePacePerMile: string;
};

export type AltitudePaceResult = {
  direction: AltitudeDirection;
  inputMode: AltitudeInputMode;
  distance: AltitudeDistanceId;
  elevationFt: number;
  elevationM: number;
  elevationKm: number;
  vo2Fraction: number;
  vo2Pct: number;
  vo2LossPct: number;
  aerobicWeight: number;
  slowdownRatioUnacclimated: number;
  slowdownRatioAcclimated: number;
  slowdownRatioEffective: number;
  slowdownPctUnacclimated: number;
  slowdownPctAcclimated: number;
  slowdownPctEffective: number;
  acclimated: boolean;
  severityTier: AltitudeSeverityTier;
  seaLevelTimeSec: number | null;
  altitudeTimeSec: number | null;
  timeDeltaSec: number | null;
  seaLevelTimeFormatted: string | null;
  altitudeTimeFormatted: string | null;
  timeDeltaFormatted: string | null;
  unacclimatedAltTimeSec: number | null;
  acclimatedAltTimeSec: number | null;
  unacclimatedAltTimeFormatted: string | null;
  acclimatedAltTimeFormatted: string | null;
  seaLevelSecPerKm: number;
  seaLevelSecPerMile: number;
  altitudeSecPerKm: number;
  altitudeSecPerMile: number;
  paceDeltaSecPerKm: number;
  paceDeltaSecPerMile: number;
  seaLevelPacePerKm: string;
  seaLevelPacePerMile: string;
  altitudePacePerKm: string;
  altitudePacePerMile: string;
  unacclimatedPacePerKm: string;
  unacclimatedPacePerMile: string;
  acclimatedPacePerKm: string;
  acclimatedPacePerMile: string;
  seaLevelVdot: number | null;
  altitudeVdot: number | null;
  vdotIsRaceExact: boolean;
  distanceBreakdown: AltitudeDistanceBreakdownRow[];
};

export function elevationToKm(value: number, unit: ElevationUnit): number {
  return unit === "ft" ? value * FT_TO_KM : value / 1000;
}

export function elevationBoundsForUnit(unit: ElevationUnit): {
  min: number;
  max: number;
} {
  return unit === "ft"
    ? { min: MIN_ELEVATION_FT, max: MAX_ELEVATION_FT }
    : { min: MIN_ELEVATION_M, max: MAX_ELEVATION_M };
}

export function clampElevation(value: number, unit: ElevationUnit): number {
  const { min, max } = elevationBoundsForUnit(unit);
  return Math.min(max, Math.max(min, value));
}

export function convertElevation(
  value: number,
  from: ElevationUnit,
  to: ElevationUnit,
): number {
  if (from === to) return clampElevation(Math.round(value), to);
  const raw =
    from === "ft" ? value * FT_TO_METERS : value / FT_TO_METERS;
  return clampElevation(Math.round(raw), to);
}

export function isValidElevation(
  value: number | null,
  unit: ElevationUnit,
): value is number {
  if (value == null || !Number.isFinite(value)) return false;
  const { min, max } = elevationBoundsForUnit(unit);
  return value >= min - 1e-6 && value <= max + 1e-6;
}

export function paceBoundsForUnit(unit: AltitudePaceUnit): {
  minSec: number;
  maxSec: number;
} {
  return unit === "min_per_mi"
    ? { minSec: MIN_PACE_SEC_PER_MI, maxSec: MAX_PACE_SEC_PER_MI }
    : { minSec: MIN_PACE_SEC_PER_KM, maxSec: MAX_PACE_SEC_PER_KM };
}

export function clampPaceSec(sec: number, unit: AltitudePaceUnit): number {
  const { minSec, maxSec } = paceBoundsForUnit(unit);
  return Math.min(maxSec, Math.max(minSec, sec));
}

export function convertPaceSec(
  sec: number,
  from: AltitudePaceUnit,
  to: AltitudePaceUnit,
): number {
  if (from === to) return clampPaceSec(Math.round(sec), to);
  const raw = from === "min_per_mi" ? sec / KM_PER_MILE : sec * KM_PER_MILE;
  return clampPaceSec(Math.round(raw), to);
}

export function isValidPaceSec(
  sec: number | null,
  unit: AltitudePaceUnit,
): sec is number {
  if (sec == null || !Number.isFinite(sec)) return false;
  const { minSec, maxSec } = paceBoundsForUnit(unit);
  return sec >= minSec - 1e-6 && sec <= maxSec + 1e-6;
}

export function clampRaceTimeSec(
  sec: number,
  distance: AltitudeDistanceId,
): number {
  const { minSec, maxSec } = RACE_TIME_BOUNDS_SEC[distance];
  return Math.min(maxSec, Math.max(minSec, Math.round(sec)));
}

export function isValidRaceTimeSec(
  sec: number | null,
  distance: AltitudeDistanceId,
): sec is number {
  if (sec == null || !Number.isFinite(sec)) return false;
  const { minSec, maxSec } = RACE_TIME_BOUNDS_SEC[distance];
  return sec >= minSec - 1e-6 && sec <= maxSec + 1e-6;
}

export function splitTimeSec(totalSec: number): {
  hours: number;
  minutes: number;
  seconds: number;
} {
  const rounded = Math.max(0, Math.round(totalSec));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  return { hours, minutes, seconds };
}

export function splitPaceSec(totalSec: number): {
  minutes: number;
  seconds: number;
} {
  const rounded = Math.max(0, Math.round(totalSec));
  return {
    minutes: Math.floor(rounded / 60),
    seconds: rounded % 60,
  };
}

/**
 * Péronnet et al. (1991) / Jack Daniels unacclimated VO2max fraction at altitude.
 * Elevations <= 0.3 km (~984 ft) are treated as sea level (1.0).
 */
export function calculateVo2FractionUnacclimated(elevationKm: number): number {
  if (!Number.isFinite(elevationKm) || elevationKm <= SEA_LEVEL_THRESHOLD_KM) {
    return MAX_VO2_FRACTION;
  }
  const h = elevationKm;
  const raw = 1 - 0.003 * h - 0.0178 * h * h - 0.0007 * Math.pow(h, 3);
  return Math.min(MAX_VO2_FRACTION, Math.max(MIN_VO2_FRACTION, raw));
}

export function getAerobicWeight(
  inputMode: AltitudeInputMode,
  distance: AltitudeDistanceId,
): number {
  return inputMode === "pace"
    ? PACE_MODE_AEROBIC_WEIGHT
    : AEROBIC_WEIGHT_BY_DISTANCE[distance];
}

export function calculateAltitudeSlowdown(args: {
  elevationKm: number;
  aerobicWeight: number;
  acclimated: boolean;
}): {
  vo2Fraction: number;
  slowdownRatioUnacclimated: number;
  slowdownRatioAcclimated: number;
  slowdownRatioEffective: number;
} {
  const vo2Fraction = calculateVo2FractionUnacclimated(args.elevationKm);
  const slowdownRatioUnacclimated =
    (1 / vo2Fraction - 1) * args.aerobicWeight;
  const slowdownRatioAcclimated =
    slowdownRatioUnacclimated * ACCLIMATED_SLOWDOWN_FACTOR;
  const slowdownRatioEffective = args.acclimated
    ? slowdownRatioAcclimated
    : slowdownRatioUnacclimated * UNACCLIMATED_SLOWDOWN_FACTOR;

  return {
    vo2Fraction,
    slowdownRatioUnacclimated,
    slowdownRatioAcclimated,
    slowdownRatioEffective,
  };
}

export function classifyAltitudeSeverity(
  elevationFt: number,
): AltitudeSeverityTier {
  if (elevationFt <= 1000) return "negligible";
  if (elevationFt <= 4000) return "mild";
  if (elevationFt <= 6500) return "moderate";
  if (elevationFt <= 8500) return "high";
  return "extreme";
}

function roundedDisplayVdot(
  distanceMeters: number,
  timeSec: number,
): number | null {
  const raw = computeVdotForDistanceTime(distanceMeters, timeSec);
  if (raw == null || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw * 10) / 10;
  return isSupportedVdot(rounded) ? rounded : null;
}

export function calculateAltitudePace(
  input: AltitudePaceInput,
): AltitudePaceResult | null {
  const {
    direction,
    inputMode,
    distance,
    elevationUnit,
    elevationValue,
    paceUnit,
    raceTimeSec,
    paceSecPerUnit,
    acclimated,
  } = input;

  if (!isValidElevation(elevationValue, elevationUnit)) return null;

  const elevationKm = elevationToKm(elevationValue, elevationUnit);
  const elevationFt =
    elevationUnit === "ft"
      ? elevationValue
      : elevationValue / FT_TO_METERS;
  const elevationM =
    elevationUnit === "m"
      ? elevationValue
      : elevationValue * FT_TO_METERS;

  const aerobicWeight = getAerobicWeight(inputMode, distance);
  const {
    vo2Fraction,
    slowdownRatioUnacclimated,
    slowdownRatioAcclimated,
    slowdownRatioEffective,
  } = calculateAltitudeSlowdown({
    elevationKm,
    aerobicWeight,
    acclimated,
  });

  let seaLevelTimeSec: number | null = null;
  let altitudeTimeSec: number | null = null;
  let unacclimatedAltTimeSec: number | null = null;
  let acclimatedAltTimeSec: number | null = null;
  let seaLevelSecPerKm: number;
  let altitudeSecPerKm: number;
  let seaLevelVdot: number | null;
  let altitudeVdot: number | null;
  let vdotIsRaceExact: boolean;

  if (inputMode === "race") {
    if (!isValidRaceTimeSec(raceTimeSec ?? null, distance)) return null;
    const enteredSec = raceTimeSec!;
    const distKm = ALTITUDE_DISTANCE_KM[distance];

    if (direction === "sea_to_altitude") {
      seaLevelTimeSec = enteredSec;
      altitudeTimeSec = seaLevelTimeSec * (1 + slowdownRatioEffective);
    } else {
      altitudeTimeSec = enteredSec;
      seaLevelTimeSec = altitudeTimeSec / (1 + slowdownRatioEffective);
    }

    unacclimatedAltTimeSec = seaLevelTimeSec * (1 + slowdownRatioUnacclimated);
    acclimatedAltTimeSec = seaLevelTimeSec * (1 + slowdownRatioAcclimated);
    seaLevelSecPerKm = seaLevelTimeSec / distKm;
    altitudeSecPerKm = altitudeTimeSec / distKm;
    seaLevelVdot = roundedDisplayVdot(distKm * 1000, seaLevelTimeSec);
    altitudeVdot = roundedDisplayVdot(distKm * 1000, altitudeTimeSec);
    vdotIsRaceExact = true;
  } else {
    if (!isValidPaceSec(paceSecPerUnit ?? null, paceUnit)) return null;
    const enteredPacePerKm =
      paceUnit === "min_per_km"
        ? paceSecPerUnit!
        : paceSecPerUnit! / KM_PER_MILE;

    if (direction === "sea_to_altitude") {
      seaLevelSecPerKm = enteredPacePerKm;
      altitudeSecPerKm = seaLevelSecPerKm * (1 + slowdownRatioEffective);
    } else {
      altitudeSecPerKm = enteredPacePerKm;
      seaLevelSecPerKm = altitudeSecPerKm / (1 + slowdownRatioEffective);
    }

    seaLevelVdot = roundedDisplayVdot(10_000, seaLevelSecPerKm * 10);
    altitudeVdot = roundedDisplayVdot(10_000, altitudeSecPerKm * 10);
    vdotIsRaceExact = false;
  }

  const seaLevelSecPerMile = seaLevelSecPerKm * KM_PER_MILE;
  const altitudeSecPerMile = altitudeSecPerKm * KM_PER_MILE;

  const unacclimatedSecPerKm =
    seaLevelSecPerKm * (1 + slowdownRatioUnacclimated);
  const unacclimatedSecPerMile = unacclimatedSecPerKm * KM_PER_MILE;
  const acclimatedSecPerKm = seaLevelSecPerKm * (1 + slowdownRatioAcclimated);
  const acclimatedSecPerMile = acclimatedSecPerKm * KM_PER_MILE;

  const timeDeltaSec =
    seaLevelTimeSec != null && altitudeTimeSec != null
      ? altitudeTimeSec - seaLevelTimeSec
      : null;

  const distanceBreakdown: AltitudeDistanceBreakdownRow[] =
    ALTITUDE_DISTANCE_IDS.map((distId) => {
      const distKm = ALTITUDE_DISTANCE_KM[distId];
      const weight = AEROBIC_WEIGHT_BY_DISTANCE[distId];
      const distSlowdown = calculateAltitudeSlowdown({
        elevationKm,
        aerobicWeight: weight,
        acclimated,
      });
      const baseSec = seaLevelSecPerKm * distKm;
      const altSec = baseSec * (1 + distSlowdown.slowdownRatioEffective);
      const delta = altSec - baseSec;
      const altPaceKm = altSec / distKm;
      const altPaceMi = altPaceKm * KM_PER_MILE;
      return {
        distance: distId,
        aerobicWeight: weight,
        slowdownUnacclimatedPct: distSlowdown.slowdownRatioUnacclimated * 100,
        slowdownAcclimatedPct: distSlowdown.slowdownRatioAcclimated * 100,
        slowdownEffectivePct: distSlowdown.slowdownRatioEffective * 100,
        seaLevelTimeSec: baseSec,
        altitudeTimeSec: altSec,
        timeDeltaSec: delta,
        seaLevelTime: formatClock(baseSec),
        altitudeTime: formatClock(altSec),
        timeDeltaFormatted: formatClock(delta),
        altitudePacePerKm: formatPaceClock(altPaceKm),
        altitudePacePerMile: formatPaceClock(altPaceMi),
      };
    });

  return {
    direction,
    inputMode,
    distance,
    elevationFt,
    elevationM,
    elevationKm,
    vo2Fraction,
    vo2Pct: vo2Fraction * 100,
    vo2LossPct: (1 - vo2Fraction) * 100,
    aerobicWeight,
    slowdownRatioUnacclimated,
    slowdownRatioAcclimated,
    slowdownRatioEffective,
    slowdownPctUnacclimated: slowdownRatioUnacclimated * 100,
    slowdownPctAcclimated: slowdownRatioAcclimated * 100,
    slowdownPctEffective: slowdownRatioEffective * 100,
    acclimated,
    severityTier: classifyAltitudeSeverity(elevationFt),
    seaLevelTimeSec,
    altitudeTimeSec,
    timeDeltaSec,
    seaLevelTimeFormatted:
      seaLevelTimeSec != null ? formatClock(seaLevelTimeSec) : null,
    altitudeTimeFormatted:
      altitudeTimeSec != null ? formatClock(altitudeTimeSec) : null,
    timeDeltaFormatted:
      timeDeltaSec != null ? formatClock(timeDeltaSec) : null,
    unacclimatedAltTimeSec,
    acclimatedAltTimeSec,
    unacclimatedAltTimeFormatted:
      unacclimatedAltTimeSec != null
        ? formatClock(unacclimatedAltTimeSec)
        : null,
    acclimatedAltTimeFormatted:
      acclimatedAltTimeSec != null ? formatClock(acclimatedAltTimeSec) : null,
    seaLevelSecPerKm,
    seaLevelSecPerMile,
    altitudeSecPerKm,
    altitudeSecPerMile,
    paceDeltaSecPerKm: altitudeSecPerKm - seaLevelSecPerKm,
    paceDeltaSecPerMile: altitudeSecPerMile - seaLevelSecPerMile,
    seaLevelPacePerKm: formatPaceClock(seaLevelSecPerKm),
    seaLevelPacePerMile: formatPaceClock(seaLevelSecPerMile),
    altitudePacePerKm: formatPaceClock(altitudeSecPerKm),
    altitudePacePerMile: formatPaceClock(altitudeSecPerMile),
    unacclimatedPacePerKm: formatPaceClock(unacclimatedSecPerKm),
    unacclimatedPacePerMile: formatPaceClock(unacclimatedSecPerMile),
    acclimatedPacePerKm: formatPaceClock(acclimatedSecPerKm),
    acclimatedPacePerMile: formatPaceClock(acclimatedSecPerMile),
    seaLevelVdot,
    altitudeVdot,
    vdotIsRaceExact,
    distanceBreakdown,
  };
}

export type AltitudeChartRowId =
  | "1000"
  | "2000"
  | "3000"
  | "4000"
  | "5000"
  | "6000"
  | "7000"
  | "8000"
  | "9000"
  | "10000";

export type AltitudePaceChartRow = {
  id: AltitudeChartRowId;
  elevationFt: number;
  elevationM: number;
  vo2Fraction: number;
  vo2Pct: number;
  slowdownUnacclimatedPct: number;
  slowdownAcclimatedPct: number;
  adjusted8MinMiUnacclimated: string;
  adjusted5MinKmUnacclimated: string;
  adjusted8MinMiAcclimated: string;
  adjusted5MinKmAcclimated: string;
  isDefaultExampleRow: boolean;
  isWarningRow: boolean;
};

const REFERENCE_MILE_PACE_SEC = 8 * 60; // 8:00/mi
const REFERENCE_KM_PACE_SEC = 5 * 60; // 5:00/km

const CHART_ELEVATIONS_FT: readonly {
  id: AltitudeChartRowId;
  elevationFt: number;
  isDefaultExampleRow: boolean;
  isWarningRow: boolean;
}[] = [
  { id: "1000", elevationFt: 1000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "2000", elevationFt: 2000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "3000", elevationFt: 3000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "4000", elevationFt: 4000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "5000", elevationFt: 5000, isDefaultExampleRow: true, isWarningRow: false },
  { id: "6000", elevationFt: 6000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "7000", elevationFt: 7000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "8000", elevationFt: 8000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "9000", elevationFt: 9000, isDefaultExampleRow: false, isWarningRow: false },
  { id: "10000", elevationFt: 10000, isDefaultExampleRow: false, isWarningRow: true },
] as const;

export function buildAltitudePaceChartRows(): AltitudePaceChartRow[] {
  return CHART_ELEVATIONS_FT.map((row) => {
    const elevationM = Math.round(row.elevationFt * FT_TO_METERS);
    const elevationKm = elevationToKm(row.elevationFt, "ft");
    const {
      vo2Fraction,
      slowdownRatioUnacclimated,
      slowdownRatioAcclimated,
    } = calculateAltitudeSlowdown({
      elevationKm,
      aerobicWeight: PACE_MODE_AEROBIC_WEIGHT,
      acclimated: false,
    });

    return {
      id: row.id,
      elevationFt: row.elevationFt,
      elevationM,
      vo2Fraction,
      vo2Pct: vo2Fraction * 100,
      slowdownUnacclimatedPct: slowdownRatioUnacclimated * 100,
      slowdownAcclimatedPct: slowdownRatioAcclimated * 100,
      adjusted8MinMiUnacclimated: formatPaceClock(
        REFERENCE_MILE_PACE_SEC * (1 + slowdownRatioUnacclimated),
      ),
      adjusted5MinKmUnacclimated: formatPaceClock(
        REFERENCE_KM_PACE_SEC * (1 + slowdownRatioUnacclimated),
      ),
      adjusted8MinMiAcclimated: formatPaceClock(
        REFERENCE_MILE_PACE_SEC * (1 + slowdownRatioAcclimated),
      ),
      adjusted5MinKmAcclimated: formatPaceClock(
        REFERENCE_KM_PACE_SEC * (1 + slowdownRatioAcclimated),
      ),
      isDefaultExampleRow: row.isDefaultExampleRow,
      isWarningRow: row.isWarningRow,
    };
  });
}

export function matchAltitudePreset(args: {
  elevationValue: number | null;
  elevationUnit: ElevationUnit;
}): AltitudePresetId | null {
  if (args.elevationValue == null || !Number.isFinite(args.elevationValue)) {
    return null;
  }
  const match = ALTITUDE_PRESETS.find((preset) =>
    args.elevationUnit === "ft"
      ? Math.abs(preset.elevationFt - args.elevationValue!) <= 2
      : Math.abs(preset.elevationM - args.elevationValue!) <= 1,
  );
  return match?.id ?? null;
}

export type AltitudePaceQueryState = {
  direction: AltitudeDirection;
  inputMode: AltitudeInputMode;
  distance: AltitudeDistanceId;
  elevationUnit: ElevationUnit;
  elevationValue: number;
  paceUnit: AltitudePaceUnit;
  raceTimeSec: number;
  paceSecPerUnit: number;
  acclimated: boolean;
};

export function isDefaultAltitudePaceState(
  state: AltitudePaceQueryState,
): boolean {
  return (
    state.direction === DEFAULT_ALTITUDE_PACE_STATE.direction &&
    state.inputMode === DEFAULT_ALTITUDE_PACE_STATE.inputMode &&
    state.distance === DEFAULT_ALTITUDE_PACE_STATE.distance &&
    state.elevationUnit === DEFAULT_ALTITUDE_PACE_STATE.elevationUnit &&
    Math.round(state.elevationValue) ===
      DEFAULT_ALTITUDE_PACE_STATE.elevationValue &&
    state.paceUnit === DEFAULT_ALTITUDE_PACE_STATE.paceUnit &&
    (state.inputMode === "race"
      ? Math.round(state.raceTimeSec) ===
        DEFAULT_ALTITUDE_PACE_STATE.raceTimeSec
      : Math.round(state.paceSecPerUnit) ===
        DEFAULT_ALTITUDE_PACE_STATE.paceSecPerUnit) &&
    state.acclimated === DEFAULT_ALTITUDE_PACE_STATE.acclimated
  );
}

export function parseAltitudePaceQuery(
  params: URLSearchParams,
): AltitudePaceQueryState {
  const dirParam = params.get("dir");
  const direction: AltitudeDirection =
    dirParam === "to_sea" || dirParam === "altitude_to_sea"
      ? "altitude_to_sea"
      : "sea_to_altitude";

  const modeParam = params.get("mode");
  const inputMode: AltitudeInputMode = modeParam === "pace" ? "pace" : "race";

  const distParam = params.get("dist");
  const distance: AltitudeDistanceId =
    distParam === "5k" ||
    distParam === "10k" ||
    distParam === "half" ||
    distParam === "marathon"
      ? distParam
      : DEFAULT_ALTITUDE_PACE_STATE.distance;

  const euParam = params.get("eu");
  const elevationUnit: ElevationUnit = euParam === "m" ? "m" : "ft";

  const defaultElev =
    elevationUnit === "ft"
      ? DEFAULT_ALTITUDE_PACE_STATE.elevationValue
      : convertElevation(
          DEFAULT_ALTITUDE_PACE_STATE.elevationValue,
          "ft",
          "m",
        );
  const rawElev = Number(params.get("el"));
  const elevationValue =
    params.has("el") && Number.isFinite(rawElev)
      ? Math.round(clampElevation(rawElev, elevationUnit))
      : defaultElev;

  const puParam = params.get("pu");
  const paceUnit: AltitudePaceUnit =
    puParam === "mi" || puParam === "min_per_mi" ? "min_per_mi" : "min_per_km";

  const defaultRaceSec = Math.round(
    (DEFAULT_ALTITUDE_PACE_STATE.raceTimeSec /
      ALTITUDE_DISTANCE_KM[DEFAULT_ALTITUDE_PACE_STATE.distance]) *
      ALTITUDE_DISTANCE_KM[distance],
  );
  const rawTime = Number(params.get("t"));
  const raceTimeSec =
    params.has("t") && Number.isFinite(rawTime) && rawTime > 0
      ? clampRaceTimeSec(rawTime, distance)
      : clampRaceTimeSec(defaultRaceSec, distance);

  const defaultPaceSec =
    paceUnit === "min_per_km"
      ? DEFAULT_ALTITUDE_PACE_STATE.paceSecPerUnit
      : convertPaceSec(
          DEFAULT_ALTITUDE_PACE_STATE.paceSecPerUnit,
          "min_per_km",
          "min_per_mi",
        );
  const rawPace = Number(params.get("p"));
  const paceSecPerUnit =
    params.has("p") && Number.isFinite(rawPace) && rawPace > 0
      ? clampPaceSec(Math.round(rawPace), paceUnit)
      : defaultPaceSec;

  const acclimated = params.get("acc") === "1" || params.get("acc") === "true";

  return {
    direction,
    inputMode,
    distance,
    elevationUnit,
    elevationValue,
    paceUnit,
    raceTimeSec,
    paceSecPerUnit,
    acclimated,
  };
}

export function buildAltitudePaceSearch(
  state: AltitudePaceQueryState,
): string {
  if (isDefaultAltitudePaceState(state)) {
    return "";
  }
  const params = new URLSearchParams();
  params.set("dir", state.direction === "altitude_to_sea" ? "to_sea" : "to_alt");
  params.set("mode", state.inputMode);
  if (state.inputMode === "race") {
    params.set("dist", state.distance);
    params.set("t", String(Math.round(state.raceTimeSec)));
  } else {
    params.set("p", String(Math.round(state.paceSecPerUnit)));
  }
  params.set("eu", state.elevationUnit);
  params.set("el", String(Math.round(state.elevationValue)));
  params.set("pu", state.paceUnit === "min_per_mi" ? "mi" : "km");
  if (state.acclimated) {
    params.set("acc", "1");
  }
  return `?${params.toString()}`;
}

export const ALTITUDE_PACE_RELATED_HREFS = [
  { key: "heatAdjustedPace", href: "/heat-adjusted-pace-calculator" },
  { key: "runningPace", href: "/running-pace-calculator" },
  { key: "vdot", href: "/vdot-calculator" },
  { key: "raceTimePredictor", href: "/race-time-predictor" },
  { key: "vo2Max", href: "/vo2-max-calculator" },
  { key: "gradeAdjustedPace", href: "/docs/metrics/pace/grade-adjusted-pace" },
  { key: "marathonPaceChart", href: "/pace-charts/marathon" },
  { key: "allTools", href: "/tools" },
] as const;
