import { KM_PER_MILE, formatPaceClock } from "./running-pace.ts";

export const TREADMILL_CALORIE_PATH = "/treadmill-calorie-calculator";
export const TREADMILL_CALORIE_CHART_IMAGE =
  "/images/charts/treadmill-incline-calorie-chart.png";
export const TREADMILL_CALORIE_OG_IMAGE = "/og/treadmill-calorie-calculator.png";

/** Exact conversion: 1 mile = 1,609.344 m -> 1 mph = 26.8224 m/min. */
export const MPH_TO_M_PER_MIN = 26.8224;
/** Exact conversion: 1 km/h = 1,000 / 60 m/min (~16.6667 m/min). */
export const KPH_TO_M_PER_MIN = 1000 / 60;
/** Exact international avoirdupois pound in kilograms. */
export const KG_PER_LB = 0.45359237;
export const LBS_PER_KG = 1 / KG_PER_LB;

/** Resting oxygen uptake (1 MET) in ml/kg/min. */
export const RESTING_VO2_ML_KG_MIN = 3.5;
/** Standard aerobic caloric equivalent per liter of O2 consumed. */
export const KCAL_PER_LITER_O2 = 5.0;

/** ACSM walk-to-run transition speed in mph (~5.95 km/h). */
export const AUTO_RUN_THRESHOLD_MPH = 3.7;
export const AUTO_RUN_THRESHOLD_KPH = AUTO_RUN_THRESHOLD_MPH * KM_PER_MILE;

export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 250;
export const MIN_WEIGHT_LBS = Math.ceil(MIN_WEIGHT_KG * LBS_PER_KG);
export const MAX_WEIGHT_LBS = Math.floor(MAX_WEIGHT_KG * LBS_PER_KG);
export const MIN_SPEED_MPH = 0.5;
export const MAX_SPEED_MPH = 15.5;
export const MIN_SPEED_KPH = Math.ceil(MIN_SPEED_MPH * KM_PER_MILE * 10) / 10;
export const MAX_SPEED_KPH = Math.floor(MAX_SPEED_MPH * KM_PER_MILE * 10) / 10;
export const MIN_INCLINE_PCT = 0;
export const MAX_INCLINE_PCT = 30;
export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 600;

/** Estimated reduction range when holding treadmill handrails on an incline. */
export const HANDRAIL_REDUCTION_MIN = 0.2;
export const HANDRAIL_REDUCTION_MAX = 0.35;

export type TreadmillSpeedUnit = "mph" | "kph";
export type TreadmillWeightUnit = "kg" | "lbs";
export type TreadmillGaitMode = "auto" | "walk" | "run";
export type ResolvedTreadmillGait = "walk" | "run";

export type TreadmillCaloriePresetId =
  | "12-3-30"
  | "incline-power-walk"
  | "easy-5k-run";

export type TreadmillCaloriePreset = {
  id: TreadmillCaloriePresetId;
  speedMph: number;
  inclinePct: number;
  durationMin: number;
  gaitMode: ResolvedTreadmillGait;
};

export const TREADMILL_CALORIE_PRESETS: readonly TreadmillCaloriePreset[] = [
  {
    id: "12-3-30",
    speedMph: 3.0,
    inclinePct: 12,
    durationMin: 30,
    gaitMode: "walk",
  },
  {
    id: "incline-power-walk",
    speedMph: 3.5,
    inclinePct: 8,
    durationMin: 45,
    gaitMode: "walk",
  },
  {
    id: "easy-5k-run",
    speedMph: 6.0,
    inclinePct: 1,
    durationMin: 31,
    gaitMode: "run",
  },
] as const;

export type TreadmillCalorieInput = {
  weightKg: number;
  speed: number;
  speedUnit: TreadmillSpeedUnit;
  inclinePct: number;
  durationMin: number;
  gaitMode: TreadmillGaitMode;
};

export type TreadmillCalorieResult = {
  resolvedGait: ResolvedTreadmillGait;
  speedMph: number;
  speedKph: number;
  speedMPerMin: number;
  grade: number;
  vo2: number;
  mets: number;
  grossKcalPerMin: number;
  netKcalPerMin: number;
  totalGrossKcal: number;
  totalNetKcal: number;
  restingKcal: number;
  distanceMiles: number;
  distanceKm: number;
  pacePerMile: string;
  pacePerKm: string;
  grossKcalPerMile: number;
  grossKcalPerKm: number;
  handrailGrossMin: number;
  handrailGrossMax: number;
};

export const DEFAULT_TREADMILL_CALORIE_STATE = {
  weightKg: 70,
  weightUnit: "kg" as TreadmillWeightUnit,
  speedMph: 3.0,
  speedUnit: "mph" as TreadmillSpeedUnit,
  inclinePct: 12,
  durationMin: 30,
  gaitMode: "auto" as TreadmillGaitMode,
};

export function weightToKg(value: number, unit: TreadmillWeightUnit): number {
  return unit === "lbs" ? value * KG_PER_LB : value;
}

export function kgToWeight(kg: number, unit: TreadmillWeightUnit): number {
  return unit === "lbs" ? kg * LBS_PER_KG : kg;
}

export function speedToMph(value: number, unit: TreadmillSpeedUnit): number {
  return unit === "kph" ? value / KM_PER_MILE : value;
}

export function mphToSpeed(mph: number, unit: TreadmillSpeedUnit): number {
  return unit === "kph" ? mph * KM_PER_MILE : mph;
}

export function speedToMetersPerMin(
  speed: number,
  unit: TreadmillSpeedUnit,
): number {
  return unit === "mph"
    ? speed * MPH_TO_M_PER_MIN
    : speed * KPH_TO_M_PER_MIN;
}

export function resolveTreadmillGait(
  speedMph: number,
  gaitMode: TreadmillGaitMode,
): ResolvedTreadmillGait {
  if (gaitMode === "walk" || gaitMode === "run") return gaitMode;
  return speedMph < AUTO_RUN_THRESHOLD_MPH ? "walk" : "run";
}

/**
 * Official ACSM incline metabolic equations:
 * - Walking: VO2 (ml/kg/min) = 3.5 + 0.1 * v + 1.8 * v * grade
 * - Running: VO2 (ml/kg/min) = 3.5 + 0.2 * v + 0.9 * v * grade
 * where v is belt speed in meters/min and grade is decimal incline (12% = 0.12).
 */
export function calculateAcsMVo2(
  speedMPerMin: number,
  grade: number,
  gait: ResolvedTreadmillGait,
): number {
  if (gait === "walk") {
    return (
      RESTING_VO2_ML_KG_MIN + 0.1 * speedMPerMin + 1.8 * speedMPerMin * grade
    );
  }
  return (
    RESTING_VO2_ML_KG_MIN + 0.2 * speedMPerMin + 0.9 * speedMPerMin * grade
  );
}

export function calculateTreadmillCalories(
  input: TreadmillCalorieInput,
): TreadmillCalorieResult | null {
  const { weightKg, speed, speedUnit, inclinePct, durationMin, gaitMode } =
    input;
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(speed) ||
    !Number.isFinite(inclinePct) ||
    !Number.isFinite(durationMin)
  ) {
    return null;
  }

  const speedMph = speedToMph(speed, speedUnit);
  const speedKph = speedMph * KM_PER_MILE;

  if (
    weightKg < MIN_WEIGHT_KG ||
    weightKg > MAX_WEIGHT_KG ||
    speedMph < MIN_SPEED_MPH - 1e-6 ||
    speedMph > MAX_SPEED_MPH + 1e-6 ||
    inclinePct < MIN_INCLINE_PCT ||
    inclinePct > MAX_INCLINE_PCT ||
    durationMin < MIN_DURATION_MIN ||
    durationMin > MAX_DURATION_MIN
  ) {
    return null;
  }

  const resolvedGait = resolveTreadmillGait(speedMph, gaitMode);
  const speedMPerMin = speedToMetersPerMin(speed, speedUnit);
  const grade = inclinePct / 100;
  const vo2 = calculateAcsMVo2(speedMPerMin, grade, resolvedGait);
  const mets = vo2 / RESTING_VO2_ML_KG_MIN;

  const grossKcalPerMin = ((vo2 * weightKg) / 1000) * KCAL_PER_LITER_O2;
  const netKcalPerMin =
    (((vo2 - RESTING_VO2_ML_KG_MIN) * weightKg) / 1000) * KCAL_PER_LITER_O2;
  const totalGrossKcal = grossKcalPerMin * durationMin;
  const totalNetKcal = netKcalPerMin * durationMin;
  const restingKcal = totalGrossKcal - totalNetKcal;

  const durationHours = durationMin / 60;
  const distanceMiles = speedMph * durationHours;
  const distanceKm = speedKph * durationHours;
  const secPerMile = 3600 / speedMph;
  const secPerKm = 3600 / speedKph;

  return {
    resolvedGait,
    speedMph,
    speedKph,
    speedMPerMin,
    grade,
    vo2,
    mets,
    grossKcalPerMin,
    netKcalPerMin,
    totalGrossKcal,
    totalNetKcal,
    restingKcal,
    distanceMiles,
    distanceKm,
    pacePerMile: formatPaceClock(secPerMile),
    pacePerKm: formatPaceClock(secPerKm),
    grossKcalPerMile: totalGrossKcal / distanceMiles,
    grossKcalPerKm: totalGrossKcal / distanceKm,
    handrailGrossMin: totalGrossKcal * (1 - HANDRAIL_REDUCTION_MAX),
    handrailGrossMax: totalGrossKcal * (1 - HANDRAIL_REDUCTION_MIN),
  };
}

export const TREADMILL_CALORIE_CHART_INCLINES = [0, 1, 5, 10, 12] as const;
export const TREADMILL_CALORIE_CHART_WEIGHT_KG = 70;
export const TREADMILL_CALORIE_CHART_DURATION_MIN = 30;

export type TreadmillCalorieChartRow = {
  id: string;
  speedMph: number;
  speedKph: number;
  gait: ResolvedTreadmillGait;
  isTwelveThreeThirtyRow: boolean;
  caloriesByIncline: Array<{
    inclinePct: number;
    grossKcal: number;
    netKcal: number;
    isTwelveThreeThirtyCell: boolean;
  }>;
};

const CHART_ROW_SPECS: ReadonlyArray<{
  id: string;
  speedMph: number;
  gait: ResolvedTreadmillGait;
}> = [
  { id: "walk_2_5", speedMph: 2.5, gait: "walk" },
  { id: "walk_3_0", speedMph: 3.0, gait: "walk" },
  { id: "walk_3_5", speedMph: 3.5, gait: "walk" },
  { id: "walk_4_0", speedMph: 4.0, gait: "walk" },
  { id: "run_4_5", speedMph: 4.5, gait: "run" },
  { id: "run_5_0", speedMph: 5.0, gait: "run" },
  { id: "run_6_0", speedMph: 6.0, gait: "run" },
  { id: "run_7_0", speedMph: 7.0, gait: "run" },
  { id: "run_8_0", speedMph: 8.0, gait: "run" },
  { id: "run_9_0", speedMph: 9.0, gait: "run" },
];

/**
 * Build the 10-row SSR reference chart across 0% / 1% / 5% / 10% / 12% incline
 * for a 30-minute workout at 70 kg (154 lbs) directly from the ACSM equations.
 */
export function buildTreadmillCalorieChartRows(
  weightKg = TREADMILL_CALORIE_CHART_WEIGHT_KG,
  durationMin = TREADMILL_CALORIE_CHART_DURATION_MIN,
): TreadmillCalorieChartRow[] {
  return CHART_ROW_SPECS.map((spec) => ({
    id: spec.id,
    speedMph: spec.speedMph,
    speedKph: spec.speedMph * KM_PER_MILE,
    gait: spec.gait,
    isTwelveThreeThirtyRow: spec.speedMph === 3.0 && spec.gait === "walk",
    caloriesByIncline: TREADMILL_CALORIE_CHART_INCLINES.map((inclinePct) => {
      const res = calculateTreadmillCalories({
        weightKg,
        speed: spec.speedMph,
        speedUnit: "mph",
        inclinePct,
        durationMin,
        gaitMode: spec.gait,
      })!;
      return {
        inclinePct,
        grossKcal: Math.round(res.totalGrossKcal),
        netKcal: Math.round(res.totalNetKcal),
        isTwelveThreeThirtyCell:
          spec.speedMph === 3.0 && spec.gait === "walk" && inclinePct === 12,
      };
    }),
  }));
}

export type TreadmillCalorieQueryState = {
  weightKg: number;
  weightUnit: TreadmillWeightUnit;
  speedMph: number;
  speedUnit: TreadmillSpeedUnit;
  inclinePct: number;
  durationMin: number;
  gaitMode: TreadmillGaitMode;
};

function parseFiniteParam(raw: string | null): number | null {
  if (!raw || !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function roundQueryNumber(value: number, decimals = 2): string {
  return String(Number(value.toFixed(decimals)));
}

export function parseTreadmillCalorieQuery(
  params: URLSearchParams,
): TreadmillCalorieQueryState {
  const wuParam = params.get("wu");
  const weightUnit: TreadmillWeightUnit = wuParam === "lbs" ? "lbs" : "kg";
  const suParam = params.get("su");
  const speedUnit: TreadmillSpeedUnit = suParam === "kph" ? "kph" : "mph";
  const modeParam = params.get("mode");
  const gaitMode: TreadmillGaitMode =
    modeParam === "walk" || modeParam === "run" || modeParam === "auto"
      ? modeParam
      : DEFAULT_TREADMILL_CALORIE_STATE.gaitMode;

  const rawWeight = parseFiniteParam(params.get("w"));
  const candidateWeightKg =
    rawWeight != null ? weightToKg(rawWeight, weightUnit) : null;
  const weightKg =
    candidateWeightKg != null &&
    candidateWeightKg >= MIN_WEIGHT_KG &&
    candidateWeightKg <= MAX_WEIGHT_KG
      ? candidateWeightKg
      : DEFAULT_TREADMILL_CALORIE_STATE.weightKg;

  const rawSpeed = parseFiniteParam(params.get("s"));
  const candidateSpeedMph =
    rawSpeed != null ? speedToMph(rawSpeed, speedUnit) : null;
  const speedMph =
    candidateSpeedMph != null &&
    candidateSpeedMph >= MIN_SPEED_MPH - 1e-6 &&
    candidateSpeedMph <= MAX_SPEED_MPH + 1e-6
      ? candidateSpeedMph
      : DEFAULT_TREADMILL_CALORIE_STATE.speedMph;

  const rawIncline = parseFiniteParam(params.get("inc"));
  const inclinePct =
    rawIncline != null &&
    rawIncline >= MIN_INCLINE_PCT &&
    rawIncline <= MAX_INCLINE_PCT
      ? rawIncline
      : DEFAULT_TREADMILL_CALORIE_STATE.inclinePct;

  const rawDuration = parseFiniteParam(params.get("min"));
  const durationMin =
    rawDuration != null &&
    rawDuration >= MIN_DURATION_MIN &&
    rawDuration <= MAX_DURATION_MIN
      ? rawDuration
      : DEFAULT_TREADMILL_CALORIE_STATE.durationMin;

  return {
    weightKg,
    weightUnit,
    speedMph,
    speedUnit,
    inclinePct,
    durationMin,
    gaitMode,
  };
}

export function buildTreadmillCalorieSearch(
  state: TreadmillCalorieQueryState,
): string {
  const isDefault =
    Math.abs(state.weightKg - DEFAULT_TREADMILL_CALORIE_STATE.weightKg) <
      0.01 &&
    state.weightUnit === DEFAULT_TREADMILL_CALORIE_STATE.weightUnit &&
    Math.abs(state.speedMph - DEFAULT_TREADMILL_CALORIE_STATE.speedMph) <
      0.01 &&
    state.speedUnit === DEFAULT_TREADMILL_CALORIE_STATE.speedUnit &&
    Math.abs(state.inclinePct - DEFAULT_TREADMILL_CALORIE_STATE.inclinePct) <
      0.01 &&
    Math.abs(state.durationMin - DEFAULT_TREADMILL_CALORIE_STATE.durationMin) <
      0.01 &&
    state.gaitMode === DEFAULT_TREADMILL_CALORIE_STATE.gaitMode;

  if (isDefault) return "";

  const params = new URLSearchParams();
  params.set(
    "w",
    roundQueryNumber(kgToWeight(state.weightKg, state.weightUnit), 1),
  );
  if (state.weightUnit !== "kg") params.set("wu", state.weightUnit);
  params.set(
    "s",
    roundQueryNumber(mphToSpeed(state.speedMph, state.speedUnit), 2),
  );
  if (state.speedUnit !== "mph") params.set("su", state.speedUnit);
  params.set("inc", roundQueryNumber(state.inclinePct, 1));
  params.set("min", roundQueryNumber(state.durationMin, 1));
  if (state.gaitMode !== "auto") params.set("mode", state.gaitMode);

  return `?${params.toString()}`;
}

export function matchTreadmillPreset(input: {
  speedMph: number | null;
  inclinePct: number | null;
  durationMin: number | null;
  gaitMode: TreadmillGaitMode;
}): TreadmillCaloriePresetId | null {
  const { speedMph, inclinePct, durationMin, gaitMode } = input;
  if (speedMph == null || inclinePct == null || durationMin == null) return null;
  const resolved = resolveTreadmillGait(speedMph, gaitMode);
  for (const preset of TREADMILL_CALORIE_PRESETS) {
    if (
      Math.abs(speedMph - preset.speedMph) < 0.05 &&
      Math.abs(inclinePct - preset.inclinePct) < 0.05 &&
      Math.abs(durationMin - preset.durationMin) < 0.05 &&
      resolved === preset.gaitMode
    ) {
      return preset.id;
    }
  }
  return null;
}

export const TREADMILL_CALORIE_RELATED_HREFS = [
  { key: "treadmillPace", href: "/treadmill-pace-calculator" },
  { key: "runningCalorie", href: "/running-calorie-calculator" },
  { key: "walkingCalorie", href: "/walking-calorie-calculator" },
  { key: "cyclingCalorie", href: "/cycling-calorie-calculator" },
  { key: "stationaryBikeCalorie", href: "/stationary-bike-calorie-calculator" },
  { key: "runningPace", href: "/running-pace-calculator" },
  { key: "stepsToMiles", href: "/steps-to-miles-calculator" },
  { key: "paceConversion", href: "/race-pace-conversion-chart" },
  { key: "zone2", href: "/zone-2-heart-rate-calculator" },
  { key: "vo2Max", href: "/vo2-max-calculator" },
  { key: "allTools", href: "/tools" },
] as const;
