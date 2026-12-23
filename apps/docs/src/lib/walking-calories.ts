export const WALKING_CALORIE_PATH = "/walking-calorie-calculator";
export const WALKING_CALORIE_CHART_IMAGE =
  "/images/charts/walking-calorie-burned-chart.png";
export const WALKING_CALORIE_OG_IMAGE = "/og/walking-calorie-calculator.png";

export const KM_PER_MILE = 1.609344;
export const METERS_PER_MILE = 1609.344;
export const LBS_PER_KG = 2.2046226218;
export const CM_PER_INCH = 2.54;
export const INCHES_PER_FOOT = 12;

export const MPH_TO_METERS_PER_MIN = METERS_PER_MILE / 60; // 26.8224
export const KPH_TO_METERS_PER_MIN = 1000 / 60; // 16.666666...

export const DEFAULT_STRIDE_METERS = 0.72;
export const WALKING_HEIGHT_STRIDE_RATIO = 0.414;

export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 250;
export const MIN_WEIGHT_LBS = 66;
export const MAX_WEIGHT_LBS = 551;

export const MIN_PACK_WEIGHT = 0;
export const MAX_PACK_LBS = 40;
export const MAX_PACK_KG = 18;
const MAX_PACK_KG_INTERNAL = MAX_PACK_LBS / LBS_PER_KG;

export const MIN_SPEED_MPH = 1.0;
export const MAX_SPEED_MPH = 6.0;
export const MIN_SPEED_KPH = 1.6;
export const MAX_SPEED_KPH = 9.7;

export const MIN_GRADE_PERCENT = 0;
export const MAX_GRADE_PERCENT = 15;

export const MIN_DISTANCE_MI = 0.1;
export const MAX_DISTANCE_MI = 100;
export const MIN_DISTANCE_KM = 0.1;
export const MAX_DISTANCE_KM = 160;

export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 1440;

export const MIN_STEPS = 100;
export const MAX_STEPS = 200000;

export const MIN_HEIGHT_CM = 120;
export const MAX_HEIGHT_CM = 240;

export const MIN_STRIDE_METERS = 0.4;
export const MAX_STRIDE_METERS = 1.2;
export const MIN_STRIDE_INCHES = 16;
export const MAX_STRIDE_INCHES = 47;

export type WalkingInputMode = "distance" | "time" | "steps";
export type WeightUnit = "lbs" | "kg";
export type DistanceUnit = "mi" | "km";
export type SpeedUnit = "mph" | "kph";
export type StrideSource = "default" | "height" | "custom";
export type StrideUnit = "in" | "m";
export type HeightUnit = "imperial" | "metric";

export type SpeedPresetId =
  | "leisure"
  | "casual"
  | "moderate"
  | "brisk"
  | "power";

export interface SpeedPreset {
  id: SpeedPresetId;
  speedMph: number;
  speedKph: number;
}

export const SPEED_PRESETS: readonly SpeedPreset[] = [
  { id: "leisure", speedMph: 2.0, speedKph: 3.2 },
  { id: "casual", speedMph: 2.5, speedKph: 4.0 },
  { id: "moderate", speedMph: 3.0, speedKph: 4.8 },
  { id: "brisk", speedMph: 3.2, speedKph: 5.1 },
  { id: "power", speedMph: 4.0, speedKph: 6.4 },
] as const;

export type TerrainPresetId = "flat" | "rolling" | "steep";

export interface TerrainPreset {
  id: TerrainPresetId;
  gradePercent: number;
}

export const TERRAIN_PRESETS: readonly TerrainPreset[] = [
  { id: "flat", gradePercent: 0 },
  { id: "rolling", gradePercent: 3 },
  { id: "steep", gradePercent: 8 },
] as const;

export const DISTANCE_PRESETS_MI = [1, 2, 3, 5] as const;
export const DISTANCE_PRESETS_KM = [1, 3, 5, 10] as const;
export const DURATION_PRESETS_MIN = [15, 30, 45, 60] as const;
export const STEPS_PRESETS = [3000, 5000, 8000, 10000, 15000] as const;
export const PACK_PRESETS_LBS = [0, 10, 20, 30, 40] as const;
export const PACK_PRESETS_KG = [0, 5, 10, 14, 18] as const;

export const REFERENCE_SPEED_MPH = 3.2;
export const REFERENCE_GRADE_PERCENT = 0;
export const REFERENCE_WEIGHTS_LBS = [120, 150, 180, 210] as const;

export type ReferenceRowId =
  | "dist_1mi"
  | "dist_2mi"
  | "dist_3mi"
  | "dist_5mi"
  | "time_30m"
  | "time_60m"
  | "steps_5k"
  | "steps_10k";

export type ComparisonScenarioId =
  | "flat_no_pack"
  | "rolling_no_pack"
  | "steep_no_pack"
  | "flat_ruck_20"
  | "rolling_ruck_20"
  | "steep_ruck_20";

export interface WalkingCalorieDefaults {
  mode: WalkingInputMode;
  weightUnit: WeightUnit;
  weight: number;
  distanceUnit: DistanceUnit;
  distance: number;
  durationMinutes: number;
  steps: number;
  speedUnit: SpeedUnit;
  speed: number;
  gradePercent: number;
  packWeight: number;
  strideSource: StrideSource;
  heightUnit: HeightUnit;
  heightFeet: number;
  heightInches: number;
  heightCm: number;
  strideUnit: StrideUnit;
  customStrideValue: number;
}

export type WalkingUnitSystem = "imperial" | "metric";

export const WALKING_DEFAULTS: WalkingCalorieDefaults = {
  mode: "distance",
  weightUnit: "lbs",
  weight: 155,
  distanceUnit: "mi",
  distance: 3.0,
  durationMinutes: 45,
  steps: 10000,
  speedUnit: "mph",
  speed: 3.2,
  gradePercent: 0,
  packWeight: 0,
  strideSource: "default",
  heightUnit: "imperial",
  heightFeet: 5,
  heightInches: 8,
  heightCm: 173,
  strideUnit: "in",
  customStrideValue: 28.3,
};

export const WALKING_METRIC_DEFAULTS: WalkingCalorieDefaults = {
  ...WALKING_DEFAULTS,
  weightUnit: "kg",
  weight: 60,
  distanceUnit: "km",
  distance: 5.0,
  speedUnit: "kph",
  speed: 5.1,
  heightUnit: "metric",
  heightCm: 170,
  strideUnit: "m",
  customStrideValue: 0.72,
};

export interface WalkingCalorieInput {
  mode: WalkingInputMode;
  bodyWeightKg: number;
  packWeightKg?: number;
  speedMph: number;
  gradePercent?: number;
  distanceMiles?: number;
  durationMinutes?: number;
  steps?: number;
  strideMeters?: number;
}

export interface WalkingCalorieResult {
  effectiveKg: number;
  bodyWeightKg: number;
  packWeightKg: number;
  speedMph: number;
  speedKph: number;
  speedMetersPerMin: number;
  gradePercent: number;
  vo2: number;
  met: number;
  durationMinutes: number;
  distanceMiles: number;
  distanceKm: number;
  estimatedSteps: number;
  strideMeters: number;
  grossKcal: number;
  netKcal: number;
  kcalPerMile: number;
  netKcalPerMile: number;
  kcalPerKm: number;
  netKcalPerKm: number;
  kcalPerHour: number;
  netKcalPerHour: number;
}

export function lbsToKg(lbs: number): number {
  return lbs / LBS_PER_KG;
}

export function kgToLbs(kg: number): number {
  return kg * LBS_PER_KG;
}

export function mphToKph(mph: number): number {
  return mph * KM_PER_MILE;
}

export function kphToMph(kph: number): number {
  return kph / KM_PER_MILE;
}

export function milesToKm(miles: number): number {
  return miles * KM_PER_MILE;
}

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

export function inchesToMeters(inches: number): number {
  return (inches * CM_PER_INCH) / 100;
}

export function metersToInches(meters: number): number {
  return (meters * 100) / CM_PER_INCH;
}

export function feetInchesToCm(feet: number, inches: number): number {
  return (feet * INCHES_PER_FOOT + inches) * CM_PER_INCH;
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(cm / CM_PER_INCH);
  return {
    feet: Math.floor(totalInches / INCHES_PER_FOOT),
    inches: totalInches % INCHES_PER_FOOT,
  };
}

export function strideMetersFromHeightCm(heightCm: number): number {
  return (heightCm * WALKING_HEIGHT_STRIDE_RATIO) / 100;
}

/**
 * ACSM Metabolic Equation for Walking:
 * v (m/min) = speed_mph * 26.8224
 * VO2 (mL/kg/min) = 3.5 + (0.1 * v) + (1.8 * v * grade_decimal)
 * gross_kcal = (VO2 * effective_kg / 1000) * 5.0 * duration_min
 * net_kcal   = ((VO2 - 3.5) * effective_kg / 1000) * 5.0 * duration_min
 */
export function calculateWalkingCalories(
  input: WalkingCalorieInput,
): WalkingCalorieResult | null {
  const bodyWeightKg = input.bodyWeightKg;
  const packWeightKg = input.packWeightKg ?? 0;
  const speedMph = input.speedMph;
  const gradePercent = input.gradePercent ?? 0;
  const strideMeters = input.strideMeters ?? DEFAULT_STRIDE_METERS;

  if (
    !Number.isFinite(bodyWeightKg) ||
    bodyWeightKg < MIN_WEIGHT_KG - 0.1 ||
    bodyWeightKg > MAX_WEIGHT_KG + 0.1
  ) {
    return null;
  }

  if (
    !Number.isFinite(packWeightKg) ||
    packWeightKg < 0 ||
    packWeightKg > MAX_PACK_KG_INTERNAL + 0.05
  ) {
    return null;
  }

  if (
    !Number.isFinite(speedMph) ||
    speedMph < MIN_SPEED_MPH - 0.05 ||
    speedMph > MAX_SPEED_MPH + 0.05
  ) {
    return null;
  }

  if (
    !Number.isFinite(gradePercent) ||
    gradePercent < MIN_GRADE_PERCENT ||
    gradePercent > MAX_GRADE_PERCENT
  ) {
    return null;
  }

  if (
    !Number.isFinite(strideMeters) ||
    strideMeters < MIN_STRIDE_METERS - 0.01 ||
    strideMeters > MAX_STRIDE_METERS + 0.01
  ) {
    return null;
  }

  let distanceMiles: number;
  let durationMinutes: number;
  let estimatedSteps: number;

  if (input.mode === "distance") {
    const miles = input.distanceMiles;
    if (
      miles == null ||
      !Number.isFinite(miles) ||
      miles < kmToMiles(MIN_DISTANCE_KM) - 1e-4 ||
      miles > MAX_DISTANCE_MI + 0.1
    ) {
      return null;
    }
    distanceMiles = miles;
    durationMinutes = (distanceMiles / speedMph) * 60;
    estimatedSteps = Math.round((distanceMiles * METERS_PER_MILE) / strideMeters);
  } else if (input.mode === "time") {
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
    distanceMiles = speedMph * (durationMinutes / 60);
    estimatedSteps = Math.round((distanceMiles * METERS_PER_MILE) / strideMeters);
  } else {
    const steps = input.steps;
    if (
      steps == null ||
      !Number.isFinite(steps) ||
      steps < MIN_STEPS ||
      steps > MAX_STEPS
    ) {
      return null;
    }
    estimatedSteps = Math.round(steps);
    const distanceMeters = steps * strideMeters;
    distanceMiles = distanceMeters / METERS_PER_MILE;
    durationMinutes = (distanceMiles / speedMph) * 60;
  }

  const effectiveKg = bodyWeightKg + packWeightKg;
  const speedMetersPerMin = speedMph * MPH_TO_METERS_PER_MIN;
  const gradeDecimal = gradePercent / 100;
  const vo2 =
    3.5 + 0.1 * speedMetersPerMin + 1.8 * speedMetersPerMin * gradeDecimal;
  const met = vo2 / 3.5;

  const grossKcalPerMin = ((vo2 * effectiveKg) / 1000) * 5.0;
  const netKcalPerMin = Math.max(0, (((vo2 - 3.5) * effectiveKg) / 1000) * 5.0);

  const grossKcal = grossKcalPerMin * durationMinutes;
  const netKcal = netKcalPerMin * durationMinutes;
  const distanceKm = milesToKm(distanceMiles);

  return {
    effectiveKg,
    bodyWeightKg,
    packWeightKg,
    speedMph,
    speedKph: mphToKph(speedMph),
    speedMetersPerMin,
    gradePercent,
    vo2,
    met,
    durationMinutes,
    distanceMiles,
    distanceKm,
    estimatedSteps,
    strideMeters,
    grossKcal,
    netKcal,
    kcalPerMile: distanceMiles > 0 ? grossKcal / distanceMiles : 0,
    netKcalPerMile: distanceMiles > 0 ? netKcal / distanceMiles : 0,
    kcalPerKm: distanceKm > 0 ? grossKcal / distanceKm : 0,
    netKcalPerKm: distanceKm > 0 ? netKcal / distanceKm : 0,
    kcalPerHour: grossKcalPerMin * 60,
    netKcalPerHour: netKcalPerMin * 60,
  };
}

export interface ReferenceWeightCell {
  weightLbs: number;
  weightKg: number;
  grossKcal: number;
  netKcal: number;
}

export interface WalkingReferenceRow {
  id: ReferenceRowId;
  mode: WalkingInputMode;
  distanceMiles: number;
  distanceKm: number;
  durationMinutes: number;
  estimatedSteps: number;
  highlight: boolean;
  cells: readonly ReferenceWeightCell[];
}

interface ReferenceRowSpec {
  id: ReferenceRowId;
  mode: WalkingInputMode;
  distanceMiles?: number;
  durationMinutes?: number;
  steps?: number;
  highlight?: boolean;
}

const REFERENCE_ROW_SPECS: readonly ReferenceRowSpec[] = [
  { id: "dist_1mi", mode: "distance", distanceMiles: 1 },
  { id: "dist_2mi", mode: "distance", distanceMiles: 2 },
  { id: "dist_3mi", mode: "distance", distanceMiles: 3, highlight: true },
  { id: "dist_5mi", mode: "distance", distanceMiles: 5 },
  { id: "time_30m", mode: "time", durationMinutes: 30 },
  { id: "time_60m", mode: "time", durationMinutes: 60 },
  { id: "steps_5k", mode: "steps", steps: 5000 },
  { id: "steps_10k", mode: "steps", steps: 10000, highlight: true },
];

export function buildWalkingCalorieReferenceTable(): WalkingReferenceRow[] {
  return REFERENCE_ROW_SPECS.map((spec) => {
    const cells = REFERENCE_WEIGHTS_LBS.map((weightLbs) => {
      const weightKg = lbsToKg(weightLbs);
      const result = calculateWalkingCalories({
        mode: spec.mode,
        bodyWeightKg: weightKg,
        packWeightKg: 0,
        speedMph: REFERENCE_SPEED_MPH,
        gradePercent: REFERENCE_GRADE_PERCENT,
        distanceMiles: spec.distanceMiles,
        durationMinutes: spec.durationMinutes,
        steps: spec.steps,
        strideMeters: DEFAULT_STRIDE_METERS,
      });
      if (!result) {
        throw new Error(`Invalid walking reference spec: ${spec.id}`);
      }
      return {
        weightLbs,
        weightKg: Math.round(weightKg),
        grossKcal: Math.round(result.grossKcal),
        netKcal: Math.round(result.netKcal),
        result,
      };
    });

    const sample = cells[0].result;
    return {
      id: spec.id,
      mode: spec.mode,
      distanceMiles: sample.distanceMiles,
      distanceKm: sample.distanceKm,
      durationMinutes: sample.durationMinutes,
      estimatedSteps: sample.estimatedSteps,
      highlight: Boolean(spec.highlight),
      cells: cells.map(({ weightLbs, weightKg, grossKcal, netKcal }) => ({
        weightLbs,
        weightKg,
        grossKcal,
        netKcal,
      })),
    };
  });
}

export interface InclineRuckingRow {
  id: ComparisonScenarioId;
  gradePercent: number;
  packWeightLbs: number;
  grossKcal: number;
  netKcal: number;
  percentDeltaVsFlat: number;
}

const INCLINE_RUCKING_SPECS: readonly {
  id: ComparisonScenarioId;
  gradePercent: number;
  packWeightLbs: number;
}[] = [
  { id: "flat_no_pack", gradePercent: 0, packWeightLbs: 0 },
  { id: "rolling_no_pack", gradePercent: 3, packWeightLbs: 0 },
  { id: "steep_no_pack", gradePercent: 8, packWeightLbs: 0 },
  { id: "flat_ruck_20", gradePercent: 0, packWeightLbs: 20 },
  { id: "rolling_ruck_20", gradePercent: 3, packWeightLbs: 20 },
  { id: "steep_ruck_20", gradePercent: 8, packWeightLbs: 20 },
];

export function buildInclineRuckingComparison(): InclineRuckingRow[] {
  const baseBodyKg = lbsToKg(WALKING_DEFAULTS.weight);
  const baseline = calculateWalkingCalories({
    mode: "distance",
    bodyWeightKg: baseBodyKg,
    packWeightKg: 0,
    speedMph: REFERENCE_SPEED_MPH,
    gradePercent: 0,
    distanceMiles: WALKING_DEFAULTS.distance,
  })!;

  return INCLINE_RUCKING_SPECS.map((spec) => {
    const result = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg: baseBodyKg,
      packWeightKg: lbsToKg(spec.packWeightLbs),
      speedMph: REFERENCE_SPEED_MPH,
      gradePercent: spec.gradePercent,
      distanceMiles: WALKING_DEFAULTS.distance,
    })!;
    const percentDeltaVsFlat = Math.round(
      ((result.grossKcal - baseline.grossKcal) / baseline.grossKcal) * 100,
    );
    return {
      id: spec.id,
      gradePercent: spec.gradePercent,
      packWeightLbs: spec.packWeightLbs,
      grossKcal: Math.round(result.grossKcal),
      netKcal: Math.round(result.netKcal),
      percentDeltaVsFlat,
    };
  });
}

export interface WalkingVsRunningRow {
  weightLbs: number;
  weightKg: number;
  walkGrossPerMile: number;
  walkNetPerMile: number;
  runGrossPerMile: number;
  runNetPerMile: number;
  grossRatio: number;
}

const REFERENCE_RUNNING_SPEED_MPH = 6.0;

/**
 * Compares 1 mile walking (ACSM walking at 3.2 mph, 0% grade) vs.
 * 1 mile running (ACSM running at 6.0 mph / 10:00 min/mi, 0% grade:
 * VO2 = 3.5 + 0.2 * v_m_per_min).
 */
export function buildWalkingVsRunningComparison(): WalkingVsRunningRow[] {
  const runSpeedMetersPerMin =
    REFERENCE_RUNNING_SPEED_MPH * MPH_TO_METERS_PER_MIN;
  const runVo2 = 3.5 + 0.2 * runSpeedMetersPerMin;
  const runDurationMin = 60 / REFERENCE_RUNNING_SPEED_MPH;

  return REFERENCE_WEIGHTS_LBS.map((weightLbs) => {
    const weightKg = lbsToKg(weightLbs);
    const walk = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg: weightKg,
      packWeightKg: 0,
      speedMph: REFERENCE_SPEED_MPH,
      gradePercent: 0,
      distanceMiles: 1,
    })!;
    const runGross = ((runVo2 * weightKg) / 1000) * 5.0 * runDurationMin;
    const runNet = (((runVo2 - 3.5) * weightKg) / 1000) * 5.0 * runDurationMin;

    return {
      weightLbs,
      weightKg: Math.round(weightKg),
      walkGrossPerMile: Math.round(walk.grossKcal),
      walkNetPerMile: Math.round(walk.netKcal),
      runGrossPerMile: Math.round(runGross),
      runNetPerMile: Math.round(runNet),
      grossRatio: Number((runGross / walk.grossKcal).toFixed(2)),
    };
  });
}

export interface WalkingQueryState {
  mode: WalkingInputMode;
  weightUnit: WeightUnit;
  weightText: string;
  distanceUnit: DistanceUnit;
  distanceText: string;
  durationText: string;
  stepsText: string;
  speedUnit: SpeedUnit;
  speedText: string;
  gradeText: string;
  packText: string;
  strideSource: StrideSource;
  heightUnit: HeightUnit;
  heightFeetText: string;
  heightInchesText: string;
  heightCmText: string;
  strideUnit: StrideUnit;
  customStrideText: string;
}

export function createDefaultWalkingQueryState(
  unitSystem: WalkingUnitSystem = "imperial",
): WalkingQueryState {
  const defaults =
    unitSystem === "metric" ? WALKING_METRIC_DEFAULTS : WALKING_DEFAULTS;
  return {
    mode: defaults.mode,
    weightUnit: defaults.weightUnit,
    weightText: String(defaults.weight),
    distanceUnit: defaults.distanceUnit,
    distanceText: defaults.distance.toFixed(1),
    durationText: String(defaults.durationMinutes),
    stepsText: String(defaults.steps),
    speedUnit: defaults.speedUnit,
    speedText: defaults.speed.toFixed(1),
    gradeText: String(defaults.gradePercent),
    packText: String(defaults.packWeight),
    strideSource: defaults.strideSource,
    heightUnit: defaults.heightUnit,
    heightFeetText: String(defaults.heightFeet),
    heightInchesText: String(defaults.heightInches),
    heightCmText: String(defaults.heightCm),
    strideUnit: defaults.strideUnit,
    customStrideText:
      defaults.strideUnit === "m"
        ? defaults.customStrideValue.toFixed(2)
        : defaults.customStrideValue.toFixed(1),
  };
}

function readFiniteParam(
  params: URLSearchParams,
  key: string,
  min: number,
  max: number,
): string | null {
  const raw = params.get(key);
  if (!raw || !raw.trim()) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return raw.trim();
}

export function parseWalkingQuery(
  search: string,
  unitSystem: WalkingUnitSystem = "imperial",
): WalkingQueryState {
  const base = createDefaultWalkingQueryState(unitSystem);
  const params = new URLSearchParams(search);

  const mode = params.get("mode");
  if (mode === "distance" || mode === "time" || mode === "steps") {
    base.mode = mode;
  }

  const wu = params.get("wu");
  if (wu === "lbs" || wu === "kg") {
    base.weightUnit = wu;
    if (wu === "kg" && !params.has("w")) {
      base.weightText = "70";
    }
  }

  const w = readFiniteParam(
    params,
    "w",
    base.weightUnit === "kg" ? MIN_WEIGHT_KG : MIN_WEIGHT_LBS,
    base.weightUnit === "kg" ? MAX_WEIGHT_KG : MAX_WEIGHT_LBS,
  );
  if (w) base.weightText = w;

  const du = params.get("du");
  if (du === "mi" || du === "km") {
    base.distanceUnit = du;
    if (du === "km" && !params.has("d")) {
      base.distanceText = "5.0";
    }
  }

  const d = readFiniteParam(
    params,
    "d",
    base.distanceUnit === "km" ? MIN_DISTANCE_KM : MIN_DISTANCE_MI,
    base.distanceUnit === "km" ? MAX_DISTANCE_KM : MAX_DISTANCE_MI,
  );
  if (d) base.distanceText = d;

  const t = readFiniteParam(params, "t", MIN_DURATION_MIN, MAX_DURATION_MIN);
  if (t) base.durationText = t;

  const st = readFiniteParam(params, "st", MIN_STEPS, MAX_STEPS);
  if (st) base.stepsText = st;

  const su = params.get("su");
  if (su === "mph" || su === "kph") {
    base.speedUnit = su;
    if (su === "kph" && !params.has("sp")) {
      base.speedText = "5.1";
    }
  }

  const sp = readFiniteParam(
    params,
    "sp",
    base.speedUnit === "kph" ? MIN_SPEED_KPH : MIN_SPEED_MPH,
    base.speedUnit === "kph" ? MAX_SPEED_KPH : MAX_SPEED_MPH,
  );
  if (sp) base.speedText = sp;

  const g = readFiniteParam(params, "g", MIN_GRADE_PERCENT, MAX_GRADE_PERCENT);
  if (g) base.gradeText = g;

  const pk = readFiniteParam(
    params,
    "pk",
    MIN_PACK_WEIGHT,
    base.weightUnit === "kg" ? MAX_PACK_KG : MAX_PACK_LBS,
  );
  if (pk) base.packText = pk;

  const ss = params.get("ss");
  if (ss === "default" || ss === "height" || ss === "custom") {
    base.strideSource = ss;
  }

  const h = readFiniteParam(params, "h", MIN_HEIGHT_CM, MAX_HEIGHT_CM);
  if (h) {
    base.heightCmText = h;
    const { feet, inches } = cmToFeetInches(Number(h));
    base.heightFeetText = String(feet);
    base.heightInchesText = String(inches);
  }

  const hu = params.get("hu");
  if (hu === "imperial" || hu === "metric") {
    base.heightUnit = hu;
  }

  const slu = params.get("slu");
  if (slu === "in" || slu === "m") {
    base.strideUnit = slu;
    if (slu === "m" && !params.has("sl")) {
      base.customStrideText = DEFAULT_STRIDE_METERS.toFixed(2);
    }
  }

  const sl = readFiniteParam(
    params,
    "sl",
    base.strideUnit === "m" ? MIN_STRIDE_METERS : MIN_STRIDE_INCHES,
    base.strideUnit === "m" ? MAX_STRIDE_METERS : MAX_STRIDE_INCHES,
  );
  if (sl) base.customStrideText = sl;

  return base;
}

export function serializeWalkingQuery(
  state: WalkingQueryState,
  unitSystem: WalkingUnitSystem = "imperial",
): string {
  const defaults = createDefaultWalkingQueryState(unitSystem);
  const params = new URLSearchParams();

  if (state.mode !== defaults.mode) params.set("mode", state.mode);
  if (state.weightUnit !== defaults.weightUnit) {
    params.set("wu", state.weightUnit);
  }
  if (state.weightText !== defaults.weightText) {
    params.set("w", state.weightText);
  }

  if (state.mode === "distance") {
    if (state.distanceUnit !== defaults.distanceUnit) {
      params.set("du", state.distanceUnit);
    }
    if (state.distanceText !== defaults.distanceText) {
      params.set("d", state.distanceText);
    }
  } else if (state.mode === "time") {
    if (state.durationText !== defaults.durationText) {
      params.set("t", state.durationText);
    }
  } else if (state.mode === "steps") {
    if (state.stepsText !== defaults.stepsText) {
      params.set("st", state.stepsText);
    }
    if (state.strideSource !== defaults.strideSource) {
      params.set("ss", state.strideSource);
    }
    if (state.strideSource === "height") {
      if (state.heightUnit !== defaults.heightUnit) {
        params.set("hu", state.heightUnit);
      }
      const cm =
        state.heightUnit === "metric"
          ? Number(state.heightCmText)
          : feetInchesToCm(
              Number(state.heightFeetText),
              Number(state.heightInchesText),
            );
      if (Number.isFinite(cm) && cm >= MIN_HEIGHT_CM && cm <= MAX_HEIGHT_CM) {
        const rounded = String(Math.round(cm));
        if (rounded !== defaults.heightCmText) {
          params.set("h", rounded);
        }
      }
    } else if (state.strideSource === "custom") {
      if (state.strideUnit !== defaults.strideUnit) {
        params.set("slu", state.strideUnit);
      }
      if (state.customStrideText !== defaults.customStrideText) {
        params.set("sl", state.customStrideText);
      }
    }
  }

  if (state.speedUnit !== defaults.speedUnit) {
    params.set("su", state.speedUnit);
  }
  if (state.speedText !== defaults.speedText) {
    params.set("sp", state.speedText);
  }
  if (state.gradeText !== defaults.gradeText) {
    params.set("g", state.gradeText);
  }
  if (state.packText !== defaults.packText) {
    params.set("pk", state.packText);
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}
