/**
 * Pure running calorie & race-fueling calculation engine.
 *
 * Uses the ACSM running metabolic equation:
 *   VO2 (ml/kg/min) = 3.5 + (0.2 * v) + (0.9 * v * grade)
 *   gross_kcal      = (VO2 * weight_kg / 1000) * 5.0 * duration_min
 *   net_kcal        = ((VO2 - 3.5) * weight_kg / 1000) * 5.0 * duration_min
 * where v is running speed in meters/min and grade is fractional incline.
 *
 * Pure numeric constants and math only — ZERO display copy.
 */

import {
  GRAMS_CARB_PER_GEL,
  KCAL_PER_GRAM_CARB,
  KG_PER_LB,
  KM_PER_MILE,
  METERS_PER_MILE,
  RESTING_VO2_ML_KG_MIN,
  acsmRunningVo2,
  estimateCarbFractionByMet,
  grossCaloriesFromVo2,
  kgToLbs,
  lbsToKg,
  netCaloriesFromVo2,
  weightToKg,
  type FuelingEstimate,
  type FuelingTier,
  type WeightUnit,
} from "./calorie-calculator.ts";

export {
  GRAMS_CARB_PER_GEL,
  KCAL_PER_GRAM_CARB,
  KG_PER_LB,
  KM_PER_MILE,
  METERS_PER_MILE,
  RESTING_VO2_ML_KG_MIN,
  kgToLbs,
  lbsToKg,
  weightToKg,
  type FuelingEstimate,
  type FuelingTier,
  type WeightUnit,
};

export const RUNNING_CALORIE_PATH = "/running-calorie-calculator";
export const RUNNING_CALORIE_CHART_IMAGE =
  "/images/charts/running-calorie-burned-chart.png";
export const RUNNING_CALORIE_OG_IMAGE = "/og/running-calorie-calculator.png";

export const METERS_PER_FOOT = 0.3048;

export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 250;
export const MIN_WEIGHT_LBS = 66;
export const MAX_WEIGHT_LBS = 551;

export const MIN_DISTANCE_KM = 0.5;
export const MAX_DISTANCE_KM = 250;
export const MIN_DISTANCE_MI = 0.3;
export const MAX_DISTANCE_MI = 155;

export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 1440;

/** Pace bounds aligned across min/km (2:30–15:00 /km) and min/mi (4:02–24:00 /mi). */
export const MIN_PACE_SEC_PER_KM = 150;
export const MAX_PACE_SEC_PER_KM = 900;
export const MIN_PACE_SEC_PER_MI = 242;
export const MAX_PACE_SEC_PER_MI = 1440;

export const MIN_GRADE_PERCENT = 0;
export const MAX_GRADE_PERCENT = 15;

export const MIN_ELEVATION_M = 0;
export const MAX_ELEVATION_M = 5000;
export const MIN_ELEVATION_FT = 0;
export const MAX_ELEVATION_FT = 16400;

export type RunningInputMode = "distance" | "duration";
export type RunningDistanceUnit = "km" | "mi";
export type RunningPaceUnit = "min_per_km" | "min_per_mi";
export type RunningTerrainMode = "grade" | "elevation";
export type RunningElevationUnit = "m" | "ft";

export type RacePresetId = "5k" | "10k" | "half" | "marathon";

export interface RacePreset {
  id: RacePresetId;
  distanceKm: number;
  distanceMiles: number;
}

export const RACE_PRESETS: readonly RacePreset[] = [
  { id: "5k", distanceKm: 5, distanceMiles: 5 / KM_PER_MILE },
  { id: "10k", distanceKm: 10, distanceMiles: 10 / KM_PER_MILE },
  { id: "half", distanceKm: 21.0975, distanceMiles: 21.0975 / KM_PER_MILE },
  { id: "marathon", distanceKm: 42.195, distanceMiles: 42.195 / KM_PER_MILE },
] as const;

export type TerrainPresetId = "flat" | "rolling" | "hilly" | "steep";

export interface TerrainPreset {
  id: TerrainPresetId;
  gradePercent: number;
}

export const TERRAIN_PRESETS: readonly TerrainPreset[] = [
  { id: "flat", gradePercent: 0 },
  { id: "rolling", gradePercent: 2 },
  { id: "hilly", gradePercent: 5 },
  { id: "steep", gradePercent: 10 },
] as const;

export const DURATION_PRESETS_MIN = [20, 30, 45, 60, 90] as const;

export const REFERENCE_WEIGHTS_LBS = [120, 150, 180, 210] as const;
/** Reference pace for the SSR distance chart: 5:30 /km (8:51 /mi). */
export const REFERENCE_PACE_SEC_PER_KM = 330;

export type ReferenceDistanceRowId =
  | "dist_1mi"
  | "dist_5k"
  | "dist_10k"
  | "dist_10mi"
  | "dist_half"
  | "dist_marathon";

export interface RunningCalorieDefaults {
  mode: RunningInputMode;
  weightUnit: WeightUnit;
  weight: number;
  distanceUnit: RunningDistanceUnit;
  distance: number;
  durationMinutes: number;
  paceUnit: RunningPaceUnit;
  paceMinutes: number;
  paceSeconds: number;
  terrainMode: RunningTerrainMode;
  gradePercent: number;
  elevationGain: number;
  elevationUnit: RunningElevationUnit;
}

/**
 * Default prefilled state matching the brief:
 * 70 kg (~155 lbs), 5K (3.11 mi), 5:30 /km (8:51 /mi) -> 27:30 duration.
 */
export const RUNNING_DEFAULTS: RunningCalorieDefaults = {
  mode: "distance",
  weightUnit: "kg",
  weight: 70,
  distanceUnit: "km",
  distance: 5,
  durationMinutes: 30,
  paceUnit: "min_per_km",
  paceMinutes: 5,
  paceSeconds: 30,
  terrainMode: "grade",
  gradePercent: 0,
  elevationGain: 0,
  elevationUnit: "m",
};

export interface RunningCalorieInput {
  mode: RunningInputMode;
  weightKg: number;
  paceSecPerKm: number;
  distanceKm?: number;
  durationMinutes?: number;
  gradePercent?: number;
  elevationGainMeters?: number;
}

export interface RunningCalorieResult {
  weightKg: number;
  distanceKm: number;
  distanceMiles: number;
  durationMinutes: number;
  paceSecPerKm: number;
  paceSecPerMile: number;
  speedKph: number;
  speedMph: number;
  speedMetersPerMin: number;
  effectiveGradePercent: number;
  gradeCapped: boolean;
  elevationGainMeters: number;
  vo2: number;
  met: number;
  grossKcal: number;
  netKcal: number;
  restingKcal: number;
  grossKcalPerKm: number;
  netKcalPerKm: number;
  grossKcalPerMile: number;
  netKcalPerMile: number;
  grossKcalPerHour: number;
  netKcalPerHour: number;
  fueling: FuelingEstimate;
}

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

export function milesToKm(miles: number): number {
  return miles * KM_PER_MILE;
}

export function metersToFeet(meters: number): number {
  return meters / METERS_PER_FOOT;
}

export function feetToMeters(feet: number): number {
  return feet * METERS_PER_FOOT;
}

export function paceToSecPerKm(
  paceSeconds: number,
  unit: RunningPaceUnit,
): number {
  return unit === "min_per_mi" ? paceSeconds / KM_PER_MILE : paceSeconds;
}

export function secPerKmToPaceUnit(
  secPerKm: number,
  unit: RunningPaceUnit,
): number {
  return unit === "min_per_mi" ? secPerKm * KM_PER_MILE : secPerKm;
}

export function pacePartsToSeconds(minutes: number, seconds: number): number {
  return minutes * 60 + seconds;
}

export function secondsToPaceParts(totalSeconds: number): {
  minutes: number;
  seconds: number;
} {
  const safe = Math.max(0, Math.round(totalSeconds));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}

export function formatPaceMMSS(totalSeconds: number): string {
  const { minutes, seconds } = secondsToPaceParts(totalSeconds);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationClock(durationMinutes: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMinutes * 60));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Running-specific carbohydrate & race-fueling guidance.
 * - < 60 min: stored glycogen covers the run (0 g/hr mid-run intake).
 * - 60–89 min: 30 g/hr (~1 gel/hr).
 * - 90–149 min: 60 g/hr (~2–2.5 gels/hr, half-marathon / long-run range).
 * - >= 150 min: 75 g/hr (~3 gels/hr, marathon / ultra range).
 */
export function estimateRunningCarbFueling({
  grossKcal,
  durationMinutes,
  met,
}: {
  grossKcal: number;
  durationMinutes: number;
  met: number;
}): FuelingEstimate {
  const safeKcal = Math.max(0, grossKcal);
  const safeDurationMin = Math.max(0, durationMinutes);
  const carbFraction = estimateCarbFractionByMet(met);
  const carbsBurnedGrams = Math.round(
    (safeKcal * carbFraction) / KCAL_PER_GRAM_CARB,
  );

  if (safeDurationMin < 60) {
    return {
      carbFraction,
      carbsBurnedGrams,
      fuelingTier: "short",
      recommendedIntakeGramsPerHour: 0,
      recommendedIntakeTotalGrams: 0,
      recommendedGels: 0,
    };
  }

  let fuelingTier: FuelingTier = "standard";
  let recommendedIntakeGramsPerHour = 30;
  if (safeDurationMin >= 150) {
    fuelingTier = "ultra";
    recommendedIntakeGramsPerHour = 75;
  } else if (safeDurationMin >= 90) {
    fuelingTier = "extended";
    recommendedIntakeGramsPerHour = 60;
  }

  const durationHours = safeDurationMin / 60;
  const recommendedIntakeTotalGrams = Math.round(
    recommendedIntakeGramsPerHour * durationHours,
  );
  const recommendedGels = Math.max(
    1,
    Math.round((recommendedIntakeTotalGrams / GRAMS_CARB_PER_GEL) * 2) / 2,
  );

  return {
    carbFraction,
    carbsBurnedGrams,
    fuelingTier,
    recommendedIntakeGramsPerHour,
    recommendedIntakeTotalGrams,
    recommendedGels,
  };
}

export function calculateRunningCalories(
  input: RunningCalorieInput,
): RunningCalorieResult | null {
  const { weightKg, paceSecPerKm } = input;

  if (
    !Number.isFinite(weightKg) ||
    weightKg < MIN_WEIGHT_KG - 0.1 ||
    weightKg > MAX_WEIGHT_KG + 0.1
  ) {
    return null;
  }

  if (
    !Number.isFinite(paceSecPerKm) ||
    paceSecPerKm < MIN_PACE_SEC_PER_KM - 0.5 ||
    paceSecPerKm > MAX_PACE_SEC_PER_KM + 0.5
  ) {
    return null;
  }

  let distanceKm: number;
  let durationMinutes: number;

  if (input.mode === "distance") {
    const km = input.distanceKm;
    if (
      km == null ||
      !Number.isFinite(km) ||
      km < milesToKm(MIN_DISTANCE_MI) - 1e-4 ||
      km > MAX_DISTANCE_KM + 0.2
    ) {
      return null;
    }
    distanceKm = km;
    durationMinutes = (distanceKm * paceSecPerKm) / 60;
  } else {
    const minutes = input.durationMinutes;
    if (
      minutes == null ||
      !Number.isFinite(minutes) ||
      minutes < MIN_DURATION_MIN ||
      minutes > MAX_DURATION_MIN
    ) {
      return null;
    }
    durationMinutes = minutes;
    distanceKm = (durationMinutes * 60) / paceSecPerKm;
  }

  const distanceMeters = distanceKm * 1000;
  let effectiveGradePercent = 0;
  let gradeCapped = false;
  let elevationGainMeters = 0;

  if (input.elevationGainMeters != null) {
    if (
      !Number.isFinite(input.elevationGainMeters) ||
      input.elevationGainMeters < MIN_ELEVATION_M ||
      input.elevationGainMeters > MAX_ELEVATION_M + 1
    ) {
      return null;
    }
    elevationGainMeters = input.elevationGainMeters;
    const rawGradePct =
      distanceMeters > 0 ? (elevationGainMeters / distanceMeters) * 100 : 0;
    if (rawGradePct > MAX_GRADE_PERCENT) {
      effectiveGradePercent = MAX_GRADE_PERCENT;
      gradeCapped = true;
    } else {
      effectiveGradePercent = rawGradePct;
    }
  } else {
    const gradePct = input.gradePercent ?? 0;
    if (
      !Number.isFinite(gradePct) ||
      gradePct < MIN_GRADE_PERCENT ||
      gradePct > MAX_GRADE_PERCENT
    ) {
      return null;
    }
    effectiveGradePercent = gradePct;
    elevationGainMeters = (effectiveGradePercent / 100) * distanceMeters;
  }

  const speedMetersPerMin = 60000 / paceSecPerKm;
  const speedKph = 3600 / paceSecPerKm;
  const speedMph = speedKph / KM_PER_MILE;
  const paceSecPerMile = paceSecPerKm * KM_PER_MILE;
  const distanceMiles = kmToMiles(distanceKm);

  const gradeDecimal = effectiveGradePercent / 100;
  const vo2 = acsmRunningVo2(speedMetersPerMin, gradeDecimal);
  const met = vo2 / RESTING_VO2_ML_KG_MIN;

  const grossKcal = grossCaloriesFromVo2(vo2, weightKg, durationMinutes);
  const netKcal = netCaloriesFromVo2(vo2, weightKg, durationMinutes);
  const restingKcal = Math.max(0, grossKcal - netKcal);

  const durationHours = durationMinutes / 60;
  const fueling = estimateRunningCarbFueling({
    grossKcal,
    durationMinutes,
    met,
  });

  return {
    weightKg,
    distanceKm,
    distanceMiles,
    durationMinutes,
    paceSecPerKm,
    paceSecPerMile,
    speedKph,
    speedMph,
    speedMetersPerMin,
    effectiveGradePercent,
    gradeCapped,
    elevationGainMeters,
    vo2,
    met,
    grossKcal,
    netKcal,
    restingKcal,
    grossKcalPerKm: distanceKm > 0 ? grossKcal / distanceKm : 0,
    netKcalPerKm: distanceKm > 0 ? netKcal / distanceKm : 0,
    grossKcalPerMile: distanceMiles > 0 ? grossKcal / distanceMiles : 0,
    netKcalPerMile: distanceMiles > 0 ? netKcal / distanceMiles : 0,
    grossKcalPerHour: durationHours > 0 ? grossKcal / durationHours : 0,
    netKcalPerHour: durationHours > 0 ? netKcal / durationHours : 0,
    fueling,
  };
}

export interface RunningReferenceCell {
  weightLbs: number;
  weightKg: number;
  grossKcal: number;
  netKcal: number;
}

export interface RunningReferenceRow {
  id: ReferenceDistanceRowId;
  distanceKm: number;
  distanceMiles: number;
  durationMinutes: number;
  highlight: boolean;
  cells: RunningReferenceCell[];
}

const REFERENCE_ROW_SPECS: ReadonlyArray<{
  id: ReferenceDistanceRowId;
  distanceKm: number;
  highlight: boolean;
}> = [
  { id: "dist_1mi", distanceKm: KM_PER_MILE, highlight: false },
  { id: "dist_5k", distanceKm: 5, highlight: true },
  { id: "dist_10k", distanceKm: 10, highlight: false },
  { id: "dist_10mi", distanceKm: 10 * KM_PER_MILE, highlight: false },
  { id: "dist_half", distanceKm: 21.0975, highlight: false },
  { id: "dist_marathon", distanceKm: 42.195, highlight: true },
];

/**
 * Build the 6-row × 4-weight SSR distance chart (1 Mile through Marathon)
 * at reference pace 5:30 /km (8:51 /mi), 0% grade.
 */
export function buildRunningCalorieReferenceTable(): RunningReferenceRow[] {
  return REFERENCE_ROW_SPECS.map((spec) => {
    const durationMinutes = (spec.distanceKm * REFERENCE_PACE_SEC_PER_KM) / 60;
    return {
      id: spec.id,
      distanceKm: spec.distanceKm,
      distanceMiles: kmToMiles(spec.distanceKm),
      durationMinutes,
      highlight: spec.highlight,
      cells: REFERENCE_WEIGHTS_LBS.map((weightLbs) => {
        const weightKg = lbsToKg(weightLbs);
        const res = calculateRunningCalories({
          mode: "distance",
          weightKg,
          distanceKm: spec.distanceKm,
          paceSecPerKm: REFERENCE_PACE_SEC_PER_KM,
          gradePercent: 0,
        })!;
        return {
          weightLbs,
          weightKg: Math.round(weightKg),
          grossKcal: Math.round(res.grossKcal),
          netKcal: Math.round(res.netKcal),
        };
      }),
    };
  });
}

export interface PaceComparisonRow {
  paceSecPerKm: number;
  paceSecPerMile: number;
  durationMinutes: number;
  grossKcalPerHour: number;
  grossKcal: number;
  netKcal: number;
  grossKcalPerMile: number;
  netKcalPerMile: number;
}

const PACE_COMPARISON_SECS_PER_KM = [420, 360, 300, 240] as const;

/**
 * Compare a 70 kg runner completing 10K across four paces (7:00 to 4:00 /km)
 * to illustrate why faster running raises kcal/hour while net kcal/distance stays constant.
 */
export function buildPaceComparisonTable(
  weightKg = 70,
  distanceKm = 10,
): PaceComparisonRow[] {
  return PACE_COMPARISON_SECS_PER_KM.map((paceSecPerKm) => {
    const res = calculateRunningCalories({
      mode: "distance",
      weightKg,
      distanceKm,
      paceSecPerKm,
      gradePercent: 0,
    })!;
    return {
      paceSecPerKm,
      paceSecPerMile: Math.round(res.paceSecPerMile),
      durationMinutes: res.durationMinutes,
      grossKcalPerHour: Math.round(res.grossKcalPerHour),
      grossKcal: Math.round(res.grossKcal),
      netKcal: Math.round(res.netKcal),
      grossKcalPerMile: Math.round(res.grossKcalPerMile),
      netKcalPerMile: Math.round(res.netKcalPerMile),
    };
  });
}

export interface RunningFuelingRow {
  presetId: RacePresetId;
  durationMinutes: number;
  grossKcal: number;
  carbsBurnedGrams: number;
  fuelingTier: FuelingTier;
  recommendedIntakeGramsPerHour: number;
  recommendedIntakeTotalGrams: number;
  recommendedGels: number;
}

/**
 * Build the race-distance glycogen & in-run carb fueling summary for a 70 kg runner at 5:30 /km.
 */
export function buildRunningFuelingTable(
  weightKg = 70,
  paceSecPerKm = REFERENCE_PACE_SEC_PER_KM,
): RunningFuelingRow[] {
  return RACE_PRESETS.map((preset) => {
    const res = calculateRunningCalories({
      mode: "distance",
      weightKg,
      distanceKm: preset.distanceKm,
      paceSecPerKm,
      gradePercent: 0,
    })!;
    return {
      presetId: preset.id,
      durationMinutes: res.durationMinutes,
      grossKcal: Math.round(res.grossKcal),
      carbsBurnedGrams: res.fueling.carbsBurnedGrams,
      fuelingTier: res.fueling.fuelingTier,
      recommendedIntakeGramsPerHour: res.fueling.recommendedIntakeGramsPerHour,
      recommendedIntakeTotalGrams: res.fueling.recommendedIntakeTotalGrams,
      recommendedGels: res.fueling.recommendedGels,
    };
  });
}

export interface RunningQueryState {
  mode: RunningInputMode;
  weightUnit: WeightUnit;
  weightText: string;
  distanceUnit: RunningDistanceUnit;
  distanceText: string;
  durationText: string;
  paceUnit: RunningPaceUnit;
  paceMinText: string;
  paceSecText: string;
  terrainMode: RunningTerrainMode;
  gradeText: string;
  elevationText: string;
  elevationUnit: RunningElevationUnit;
}

export function createDefaultRunningQueryState(): RunningQueryState {
  return {
    mode: RUNNING_DEFAULTS.mode,
    weightUnit: RUNNING_DEFAULTS.weightUnit,
    weightText: String(RUNNING_DEFAULTS.weight),
    distanceUnit: RUNNING_DEFAULTS.distanceUnit,
    distanceText: String(RUNNING_DEFAULTS.distance),
    durationText: String(RUNNING_DEFAULTS.durationMinutes),
    paceUnit: RUNNING_DEFAULTS.paceUnit,
    paceMinText: String(RUNNING_DEFAULTS.paceMinutes),
    paceSecText: String(RUNNING_DEFAULTS.paceSeconds).padStart(2, "0"),
    terrainMode: RUNNING_DEFAULTS.terrainMode,
    gradeText: String(RUNNING_DEFAULTS.gradePercent),
    elevationText: String(RUNNING_DEFAULTS.elevationGain),
    elevationUnit: RUNNING_DEFAULTS.elevationUnit,
  };
}

function isNumericToken(raw: string | null): raw is string {
  return Boolean(raw && /^\d+(\.\d+)?$/.test(raw.trim()));
}

export function parseRunningQuery(search: string): RunningQueryState {
  const defaults = createDefaultRunningQueryState();
  const params = new URLSearchParams(search);

  const modeParam = params.get("mode");
  if (modeParam === "distance" || modeParam === "duration") {
    defaults.mode = modeParam;
  }

  const wu = params.get("wu");
  if (wu === "kg" || wu === "lbs") {
    defaults.weightUnit = wu;
    if (wu === "lbs" && !params.has("w")) {
      defaults.weightText = "155";
    }
  }
  const w = params.get("w");
  if (isNumericToken(w)) {
    defaults.weightText = w.trim();
  }

  const du = params.get("du");
  if (du === "km" || du === "mi") {
    defaults.distanceUnit = du;
    if (du === "mi" && !params.has("d")) {
      defaults.distanceText = "3.11";
    }
  }
  const d = params.get("d");
  if (isNumericToken(d)) {
    defaults.distanceText = d.trim();
  }

  const dur = params.get("dur");
  if (isNumericToken(dur)) {
    defaults.durationText = dur.trim();
  }

  const pu = params.get("pu");
  if (pu === "km" || pu === "min_per_km") {
    defaults.paceUnit = "min_per_km";
  } else if (pu === "mi" || pu === "min_per_mi") {
    defaults.paceUnit = "min_per_mi";
    if (!params.has("pm") && !params.has("ps")) {
      defaults.paceMinText = "8";
      defaults.paceSecText = "51";
    }
  }

  const pm = params.get("pm");
  if (pm && /^\d+$/.test(pm.trim())) {
    defaults.paceMinText = pm.trim();
  }
  const ps = params.get("ps");
  if (ps && /^\d+$/.test(ps.trim())) {
    defaults.paceSecText = ps.trim().padStart(2, "0");
  }

  const tm = params.get("tm");
  if (tm === "grade" || tm === "elevation") {
    defaults.terrainMode = tm;
  }
  const g = params.get("g");
  if (isNumericToken(g)) {
    defaults.gradeText = g.trim();
  }
  const eu = params.get("eu");
  if (eu === "m" || eu === "ft") {
    defaults.elevationUnit = eu;
  }
  const el = params.get("el");
  if (isNumericToken(el)) {
    defaults.elevationText = el.trim();
  }

  return defaults;
}

export function serializeRunningQuery(state: RunningQueryState): string {
  const defaults = createDefaultRunningQueryState();
  const isDefault =
    state.mode === defaults.mode &&
    state.weightUnit === defaults.weightUnit &&
    state.weightText.trim() === defaults.weightText &&
    state.distanceUnit === defaults.distanceUnit &&
    state.distanceText.trim() === defaults.distanceText &&
    state.durationText.trim() === defaults.durationText &&
    state.paceUnit === defaults.paceUnit &&
    state.paceMinText.trim() === defaults.paceMinText &&
    state.paceSecText.trim().padStart(2, "0") === defaults.paceSecText &&
    state.terrainMode === defaults.terrainMode &&
    state.gradeText.trim() === defaults.gradeText &&
    state.elevationText.trim() === defaults.elevationText &&
    state.elevationUnit === defaults.elevationUnit;

  if (isDefault) return "";

  const params = new URLSearchParams();
  if (state.mode !== defaults.mode) params.set("mode", state.mode);
  if (state.weightUnit !== defaults.weightUnit) {
    params.set("wu", state.weightUnit);
  }
  if (state.weightText.trim()) params.set("w", state.weightText.trim());

  if (state.mode === "distance") {
    if (state.distanceUnit !== defaults.distanceUnit) {
      params.set("du", state.distanceUnit);
    }
    if (state.distanceText.trim()) params.set("d", state.distanceText.trim());
  } else if (state.durationText.trim()) {
    params.set("dur", state.durationText.trim());
  }

  if (state.paceUnit !== defaults.paceUnit) {
    params.set("pu", state.paceUnit === "min_per_mi" ? "mi" : "km");
  }
  if (state.paceMinText.trim()) params.set("pm", state.paceMinText.trim());
  if (state.paceSecText.trim()) {
    params.set("ps", state.paceSecText.trim().padStart(2, "0"));
  }

  if (state.terrainMode === "elevation") {
    params.set("tm", "elevation");
    if (state.elevationUnit !== defaults.elevationUnit) {
      params.set("eu", state.elevationUnit);
    }
    if (state.elevationText.trim() && state.elevationText.trim() !== "0") {
      params.set("el", state.elevationText.trim());
    }
  } else if (state.gradeText.trim() && state.gradeText.trim() !== "0") {
    params.set("g", state.gradeText.trim());
  }

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
