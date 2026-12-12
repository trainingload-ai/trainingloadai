import { KM_PER_MILE, formatPaceClock } from "./running-pace.ts";

export const HEAT_ADJUSTED_PACE_PATH = "/heat-adjusted-pace-calculator";
export const HEAT_ADJUSTED_PACE_CHART_IMAGE =
  "/images/charts/heat-dew-point-running-pace-chart.png";
export const HEAT_ADJUSTED_PACE_OG_IMAGE =
  "/og/heat-adjusted-pace-calculator.png";

/** Magnus-Tetens saturation vapor pressure coefficients (Alduchov & Eskridge, 1996). */
export const MAGNUS_A = 17.625;
export const MAGNUS_B = 243.04;

export const MIN_TEMP_F = 32;
export const MAX_TEMP_F = 120;
export const MIN_TEMP_C = 0;
export const MAX_TEMP_C = 49;

/** -40°F === -40°C exactly; allows dry cold air (e.g. 32°F at 5% RH -> -31.6°F). */
export const MIN_DEW_POINT_F = -40;
export const MAX_DEW_POINT_F = MAX_TEMP_F;
export const MIN_DEW_POINT_C = -40;
export const MAX_DEW_POINT_C = MAX_TEMP_C;

export const MIN_HUMIDITY_PCT = 5;
export const MAX_HUMIDITY_PCT = 100;

/** Pace bounds aligned cleanly across min/km (2:30–20:00) and min/mi (4:02–32:11). */
export const MIN_PACE_SEC_PER_KM = 150;
export const MAX_PACE_SEC_PER_KM = 1200;
export const MIN_PACE_SEC_PER_MI = Math.ceil(MIN_PACE_SEC_PER_KM * KM_PER_MILE);
export const MAX_PACE_SEC_PER_MI = Math.floor(
  MAX_PACE_SEC_PER_KM * KM_PER_MILE,
);

export const HEAT_ACCLIMATED_FACTOR = 0.75;
export const HEAT_UNACCLIMATED_FACTOR = 1.0;

export const HIGH_HEAT_INDEX_F = 150;
export const EXTREME_HEAT_INDEX_F = 170;
export const MAX_SLOWDOWN_PCT = 15.0;

/**
 * Piecewise linear slowdown breakpoints indexed by Combined Heat Load Index
 * (Temperature °F + Dew Point °F). Above 180°F, continues at 0.2% per °F and
 * clamps at MAX_SLOWDOWN_PCT (15.0%).
 */
export const HEAT_SLOWDOWN_BREAKPOINTS: readonly (readonly [number, number])[] =
  [
    [100, 0.0],
    [110, 0.5],
    [120, 1.0],
    [130, 2.0],
    [140, 3.0],
    [150, 4.5],
    [160, 6.0],
    [170, 8.0],
    [180, 10.0],
  ] as const;

export const ABOVE_180_SLOPE_PCT_PER_F = 0.2;

export type HeatInputMode = "humidity" | "dew_point";
export type TemperatureUnit = "F" | "C";
export type HeatPaceUnit = "min_per_mi" | "min_per_km";
export type HeatRiskTierId =
  | "optimal"
  | "low"
  | "moderate"
  | "moderate_high"
  | "high"
  | "extreme";
export type HeatTrainingZoneId =
  | "easy"
  | "marathon"
  | "threshold"
  | "interval";
export type HeatWeatherPresetId =
  | "cool-race"
  | "summer-morning"
  | "hot-muggy"
  | "extreme-heat";

export type HeatWeatherPreset = {
  id: HeatWeatherPresetId;
  tempF: number;
  humidityPct: number;
};

export const HEAT_WEATHER_PRESETS: readonly HeatWeatherPreset[] = [
  { id: "cool-race", tempF: 55, humidityPct: 50 },
  { id: "summer-morning", tempF: 80, humidityPct: 70 },
  { id: "hot-muggy", tempF: 88, humidityPct: 75 },
  { id: "extreme-heat", tempF: 95, humidityPct: 75 },
] as const;

export const DEFAULT_HEAT_PACE_STATE = {
  inputMode: "humidity" as HeatInputMode,
  tempUnit: "F" as TemperatureUnit,
  paceUnit: "min_per_mi" as HeatPaceUnit,
  basePaceSecPerUnit: 480, // 8:00/mi (4:58/km)
  tempValue: 80, // 80°F (26.7°C)
  humidityPct: 70, // 70% RH -> dew point ~69.3°F, combined ~149.3°F
  dewPointValue: 69.3,
  acclimated: false,
};

/**
 * Relative pace multipliers anchored to the entered cool-weather pace as
 * marathon/steady goal pace (Daniels-aligned proportions).
 */
export const TRAINING_ZONE_MULTIPLIERS: readonly {
  id: HeatTrainingZoneId;
  factor: number;
}[] = [
  { id: "easy", factor: 1.12 },
  { id: "marathon", factor: 1.0 },
  { id: "threshold", factor: 0.93 },
  { id: "interval", factor: 0.86 },
] as const;

export type HeatTrainingZoneResult = {
  id: HeatTrainingZoneId;
  baseSecPerMile: number;
  baseSecPerKm: number;
  adjustedSecPerMile: number;
  adjustedSecPerKm: number;
  deltaSecPerMile: number;
  deltaSecPerKm: number;
  basePacePerMile: string;
  basePacePerKm: string;
  adjustedPacePerMile: string;
  adjustedPacePerKm: string;
};

export type HeatAdjustedPaceInput = {
  inputMode: HeatInputMode;
  tempUnit: TemperatureUnit;
  paceUnit: HeatPaceUnit;
  basePaceSecPerUnit: number;
  temperature: number;
  humidityPct?: number;
  dewPoint?: number;
  acclimated: boolean;
};

export type HeatAdjustedPaceResult = {
  tempF: number;
  tempC: number;
  dewPointF: number;
  dewPointC: number;
  humidityPct: number;
  combinedIndexF: number;
  combinedIndexC: number;
  baseSlowdownPct: number;
  effectiveSlowdownPct: number;
  acclimated: boolean;
  riskTier: HeatRiskTierId;
  isHighHeatWarning: boolean;
  isExtremeHeatCaution: boolean;
  baseSecPerMile: number;
  baseSecPerKm: number;
  adjustedSecPerMile: number;
  adjustedSecPerKm: number;
  deltaSecPerMile: number;
  deltaSecPerKm: number;
  basePacePerMile: string;
  basePacePerKm: string;
  adjustedPacePerMile: string;
  adjustedPacePerKm: string;
  zones: HeatTrainingZoneResult[];
};

export function fahrenheitToCelsius(tempF: number): number {
  return ((tempF - 32) * 5) / 9;
}

export function celsiusToFahrenheit(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function convertTemperature(
  value: number,
  from: TemperatureUnit,
  to: TemperatureUnit,
): number {
  if (from === to) return value;
  return from === "F" ? fahrenheitToCelsius(value) : celsiusToFahrenheit(value);
}

export function clampTemperature(value: number, unit: TemperatureUnit): number {
  const min = unit === "F" ? MIN_TEMP_F : MIN_TEMP_C;
  const max = unit === "F" ? MAX_TEMP_F : MAX_TEMP_C;
  return Math.min(max, Math.max(min, value));
}

export function clampDewPoint(
  value: number,
  unit: TemperatureUnit,
  maxTempInUnit?: number,
): number {
  const min = unit === "F" ? MIN_DEW_POINT_F : MIN_DEW_POINT_C;
  const unitMax = unit === "F" ? MAX_DEW_POINT_F : MAX_DEW_POINT_C;
  const upper =
    maxTempInUnit != null && Number.isFinite(maxTempInUnit)
      ? Math.min(unitMax, maxTempInUnit)
      : unitMax;
  return Math.min(upper, Math.max(min, value));
}

export function paceBoundsForUnit(unit: HeatPaceUnit): {
  minSec: number;
  maxSec: number;
} {
  return unit === "min_per_mi"
    ? { minSec: MIN_PACE_SEC_PER_MI, maxSec: MAX_PACE_SEC_PER_MI }
    : { minSec: MIN_PACE_SEC_PER_KM, maxSec: MAX_PACE_SEC_PER_KM };
}

export function clampPaceSec(sec: number, unit: HeatPaceUnit): number {
  const { minSec, maxSec } = paceBoundsForUnit(unit);
  return Math.min(maxSec, Math.max(minSec, sec));
}

export function convertPaceSec(
  sec: number,
  from: HeatPaceUnit,
  to: HeatPaceUnit,
): number {
  if (from === to) return sec;
  const raw = from === "min_per_mi" ? sec / KM_PER_MILE : sec * KM_PER_MILE;
  return clampPaceSec(Math.round(raw), to);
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

export function isValidTemperature(
  value: number | null,
  unit: TemperatureUnit,
): value is number {
  if (value == null || !Number.isFinite(value)) return false;
  const min = unit === "F" ? MIN_TEMP_F : MIN_TEMP_C;
  const max = unit === "F" ? MAX_TEMP_F : MAX_TEMP_C;
  return value >= min - 1e-6 && value <= max + 1e-6;
}

export function isValidDewPoint(
  value: number | null,
  unit: TemperatureUnit,
  tempValue: number | null,
): value is number {
  if (value == null || !Number.isFinite(value)) return false;
  const min = unit === "F" ? MIN_DEW_POINT_F : MIN_DEW_POINT_C;
  const max = unit === "F" ? MAX_DEW_POINT_F : MAX_DEW_POINT_C;
  if (value < min - 1e-6 || value > max + 1e-6) return false;
  if (tempValue != null && Number.isFinite(tempValue) && value > tempValue + 1e-6) {
    return false;
  }
  return true;
}

export function isValidHumidity(value: number | null): value is number {
  return (
    value != null &&
    Number.isFinite(value) &&
    value >= MIN_HUMIDITY_PCT &&
    value <= MAX_HUMIDITY_PCT
  );
}

export function isValidPaceSec(
  sec: number | null,
  unit: HeatPaceUnit,
): sec is number {
  if (sec == null || !Number.isFinite(sec)) return false;
  const { minSec, maxSec } = paceBoundsForUnit(unit);
  return sec >= minSec - 1e-6 && sec <= maxSec + 1e-6;
}

/**
 * Magnus-Tetens dew point calculation from ambient temperature (°C) and
 * relative humidity (% in [5, 100]).
 */
export function calculateDewPointC(tempC: number, humidityPct: number): number {
  const rh = Math.min(100, Math.max(1, humidityPct));
  const gamma = Math.log(rh / 100) + (MAGNUS_A * tempC) / (MAGNUS_B + tempC);
  return (MAGNUS_B * gamma) / (MAGNUS_A - gamma);
}

export function calculateDewPointF(tempF: number, humidityPct: number): number {
  return celsiusToFahrenheit(
    calculateDewPointC(fahrenheitToCelsius(tempF), humidityPct),
  );
}

/** Inverse Magnus-Tetens formula: derive relative humidity (%) from tempC and dewPointC. */
export function calculateRelativeHumidityPct(
  tempC: number,
  dewPointC: number,
): number {
  const exponent =
    (MAGNUS_A * dewPointC) / (MAGNUS_B + dewPointC) -
    (MAGNUS_A * tempC) / (MAGNUS_B + tempC);
  const rh = 100 * Math.exp(exponent);
  return Math.min(100, Math.max(0, rh));
}

/**
 * Smooth piecewise linear slowdown percentage from Combined Heat Load Index
 * (Temp °F + Dew Point °F). Returns 0.0% at <= 100°F and clamps at 15.0%.
 */
export function calculateBaseSlowdownPct(combinedIndexF: number): number {
  if (!Number.isFinite(combinedIndexF) || combinedIndexF <= 100) return 0;

  for (let i = 1; i < HEAT_SLOWDOWN_BREAKPOINTS.length; i += 1) {
    const [x0, y0] = HEAT_SLOWDOWN_BREAKPOINTS[i - 1];
    const [x1, y1] = HEAT_SLOWDOWN_BREAKPOINTS[i];
    if (combinedIndexF <= x1) {
      const ratio = (combinedIndexF - x0) / (x1 - x0);
      return y0 + ratio * (y1 - y0);
    }
  }

  const [lastX, lastY] =
    HEAT_SLOWDOWN_BREAKPOINTS[HEAT_SLOWDOWN_BREAKPOINTS.length - 1];
  const extrapolated = lastY + (combinedIndexF - lastX) * ABOVE_180_SLOPE_PCT_PER_F;
  return Math.min(MAX_SLOWDOWN_PCT, extrapolated);
}

export function calculateEffectiveSlowdownPct(
  combinedIndexF: number,
  acclimated: boolean,
): number {
  const base = calculateBaseSlowdownPct(combinedIndexF);
  const factor = acclimated ? HEAT_ACCLIMATED_FACTOR : HEAT_UNACCLIMATED_FACTOR;
  return base * factor;
}

export function classifyHeatRiskTier(combinedIndexF: number): HeatRiskTierId {
  if (combinedIndexF <= 100) return "optimal";
  if (combinedIndexF <= 120) return "low";
  if (combinedIndexF <= 140) return "moderate";
  if (combinedIndexF <= 150) return "moderate_high";
  if (combinedIndexF <= 170) return "high";
  return "extreme";
}

export function calculateHeatAdjustedPace(
  input: HeatAdjustedPaceInput,
): HeatAdjustedPaceResult | null {
  const {
    inputMode,
    tempUnit,
    paceUnit,
    basePaceSecPerUnit,
    temperature,
    humidityPct,
    dewPoint,
    acclimated,
  } = input;

  if (
    !isValidTemperature(temperature, tempUnit) ||
    !isValidPaceSec(basePaceSecPerUnit, paceUnit)
  ) {
    return null;
  }

  const tempF =
    tempUnit === "F" ? temperature : celsiusToFahrenheit(temperature);
  const tempC =
    tempUnit === "C" ? temperature : fahrenheitToCelsius(temperature);

  let dewPointF: number;
  let dewPointC: number;
  let resolvedHumidityPct: number;

  if (inputMode === "humidity") {
    if (!isValidHumidity(humidityPct ?? null)) return null;
    resolvedHumidityPct = humidityPct!;
    dewPointC = calculateDewPointC(tempC, resolvedHumidityPct);
    dewPointF = celsiusToFahrenheit(dewPointC);
  } else {
    if (!isValidDewPoint(dewPoint ?? null, tempUnit, temperature)) return null;
    dewPointF = tempUnit === "F" ? dewPoint! : celsiusToFahrenheit(dewPoint!);
    dewPointC = tempUnit === "C" ? dewPoint! : fahrenheitToCelsius(dewPoint!);
    resolvedHumidityPct = calculateRelativeHumidityPct(tempC, dewPointC);
  }

  const combinedIndexF = tempF + dewPointF;
  const combinedIndexC = tempC + dewPointC;
  const baseSlowdownPct = calculateBaseSlowdownPct(combinedIndexF);
  const effectiveSlowdownPct = calculateEffectiveSlowdownPct(
    combinedIndexF,
    acclimated,
  );
  const multiplier = 1 + effectiveSlowdownPct / 100;

  const baseSecPerMile =
    paceUnit === "min_per_mi"
      ? basePaceSecPerUnit
      : basePaceSecPerUnit * KM_PER_MILE;
  const baseSecPerKm =
    paceUnit === "min_per_km"
      ? basePaceSecPerUnit
      : basePaceSecPerUnit / KM_PER_MILE;

  const adjustedSecPerMile = baseSecPerMile * multiplier;
  const adjustedSecPerKm = baseSecPerKm * multiplier;

  const zones: HeatTrainingZoneResult[] = TRAINING_ZONE_MULTIPLIERS.map(
    ({ id, factor }) => {
      const zBaseMi = baseSecPerMile * factor;
      const zBaseKm = baseSecPerKm * factor;
      const zAdjMi = zBaseMi * multiplier;
      const zAdjKm = zBaseKm * multiplier;
      return {
        id,
        baseSecPerMile: zBaseMi,
        baseSecPerKm: zBaseKm,
        adjustedSecPerMile: zAdjMi,
        adjustedSecPerKm: zAdjKm,
        deltaSecPerMile: zAdjMi - zBaseMi,
        deltaSecPerKm: zAdjKm - zBaseKm,
        basePacePerMile: formatPaceClock(zBaseMi),
        basePacePerKm: formatPaceClock(zBaseKm),
        adjustedPacePerMile: formatPaceClock(zAdjMi),
        adjustedPacePerKm: formatPaceClock(zAdjKm),
      };
    },
  );

  return {
    tempF,
    tempC,
    dewPointF,
    dewPointC,
    humidityPct: resolvedHumidityPct,
    combinedIndexF,
    combinedIndexC,
    baseSlowdownPct,
    effectiveSlowdownPct,
    acclimated,
    riskTier: classifyHeatRiskTier(combinedIndexF),
    isHighHeatWarning: combinedIndexF > HIGH_HEAT_INDEX_F,
    isExtremeHeatCaution: combinedIndexF > EXTREME_HEAT_INDEX_F,
    baseSecPerMile,
    baseSecPerKm,
    adjustedSecPerMile,
    adjustedSecPerKm,
    deltaSecPerMile: adjustedSecPerMile - baseSecPerMile,
    deltaSecPerKm: adjustedSecPerKm - baseSecPerKm,
    basePacePerMile: formatPaceClock(baseSecPerMile),
    basePacePerKm: formatPaceClock(baseSecPerKm),
    adjustedPacePerMile: formatPaceClock(adjustedSecPerMile),
    adjustedPacePerKm: formatPaceClock(adjustedSecPerKm),
    zones,
  };
}

export type HeatPaceChartRowId =
  | "le_100"
  | "101_110"
  | "111_120"
  | "121_130"
  | "131_140"
  | "141_150"
  | "151_160"
  | "161_170"
  | "171_180_plus";

export type HeatPaceChartRow = {
  id: HeatPaceChartRowId;
  lowIndexF: number | null;
  highIndexF: number;
  isOpenEndedUpper: boolean;
  minSlowdownPct: number;
  maxSlowdownPct: number;
  adjusted8MinMiLow: string;
  adjusted8MinMiHigh: string;
  adjusted5MinKmLow: string;
  adjusted5MinKmHigh: string;
  riskTier: HeatRiskTierId;
  isDefaultExampleRow: boolean;
  isWarningRow: boolean;
};

const REFERENCE_MILE_PACE_SEC = 8 * 60; // 8:00/mi
const REFERENCE_KM_PACE_SEC = 5 * 60; // 5:00/km

const CHART_BANDS: readonly {
  id: HeatPaceChartRowId;
  lowIndexF: number | null;
  highIndexF: number;
  isOpenEndedUpper: boolean;
  isDefaultExampleRow: boolean;
  isWarningRow: boolean;
}[] = [
  {
    id: "le_100",
    lowIndexF: null,
    highIndexF: 100,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "101_110",
    lowIndexF: 100,
    highIndexF: 110,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "111_120",
    lowIndexF: 110,
    highIndexF: 120,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "121_130",
    lowIndexF: 120,
    highIndexF: 130,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "131_140",
    lowIndexF: 130,
    highIndexF: 140,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "141_150",
    lowIndexF: 140,
    highIndexF: 150,
    isOpenEndedUpper: false,
    isDefaultExampleRow: true,
    isWarningRow: false,
  },
  {
    id: "151_160",
    lowIndexF: 150,
    highIndexF: 160,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "161_170",
    lowIndexF: 160,
    highIndexF: 170,
    isOpenEndedUpper: false,
    isDefaultExampleRow: false,
    isWarningRow: false,
  },
  {
    id: "171_180_plus",
    lowIndexF: 170,
    highIndexF: 180,
    isOpenEndedUpper: true,
    isDefaultExampleRow: false,
    isWarningRow: true,
  },
] as const;

export function buildHeatPaceChartRows(): HeatPaceChartRow[] {
  return CHART_BANDS.map((band) => {
    const minSlowdownPct =
      band.lowIndexF == null ? 0 : calculateBaseSlowdownPct(band.lowIndexF);
    const maxSlowdownPct = calculateBaseSlowdownPct(band.highIndexF);
    const riskTier = band.isWarningRow
      ? "extreme"
      : classifyHeatRiskTier(band.highIndexF);

    return {
      ...band,
      minSlowdownPct,
      maxSlowdownPct,
      adjusted8MinMiLow: formatPaceClock(
        REFERENCE_MILE_PACE_SEC * (1 + minSlowdownPct / 100),
      ),
      adjusted8MinMiHigh: formatPaceClock(
        REFERENCE_MILE_PACE_SEC * (1 + maxSlowdownPct / 100),
      ),
      adjusted5MinKmLow: formatPaceClock(
        REFERENCE_KM_PACE_SEC * (1 + minSlowdownPct / 100),
      ),
      adjusted5MinKmHigh: formatPaceClock(
        REFERENCE_KM_PACE_SEC * (1 + maxSlowdownPct / 100),
      ),
      riskTier,
    };
  });
}

export function matchHeatWeatherPreset(args: {
  inputMode: HeatInputMode;
  tempF: number | null;
  humidityPct: number | null;
}): HeatWeatherPresetId | null {
  if (
    args.inputMode !== "humidity" ||
    args.tempF == null ||
    args.humidityPct == null
  ) {
    return null;
  }
  const match = HEAT_WEATHER_PRESETS.find(
    (preset) =>
      Math.abs(preset.tempF - args.tempF!) < 0.25 &&
      Math.abs(preset.humidityPct - args.humidityPct!) < 0.5,
  );
  return match?.id ?? null;
}

export type HeatPaceQueryState = {
  inputMode: HeatInputMode;
  tempUnit: TemperatureUnit;
  paceUnit: HeatPaceUnit;
  basePaceSecPerUnit: number;
  tempValue: number;
  humidityPct: number;
  dewPointValue: number;
  acclimated: boolean;
};

export function parseHeatPaceQuery(params: URLSearchParams): HeatPaceQueryState {
  const modeParam = params.get("mode");
  const inputMode: HeatInputMode =
    modeParam === "dp" || modeParam === "dew_point" ? "dew_point" : "humidity";

  const tuParam = params.get("tu");
  const tempUnit: TemperatureUnit = tuParam === "C" || tuParam === "c" ? "C" : "F";

  const puParam = params.get("pu");
  const paceUnit: HeatPaceUnit =
    puParam === "km" || puParam === "min_per_km" ? "min_per_km" : "min_per_mi";

  const defaultPace =
    paceUnit === "min_per_mi"
      ? DEFAULT_HEAT_PACE_STATE.basePaceSecPerUnit
      : convertPaceSec(
          DEFAULT_HEAT_PACE_STATE.basePaceSecPerUnit,
          "min_per_mi",
          "min_per_km",
        );

  const rawPace = Number(params.get("p"));
  const basePaceSecPerUnit =
    params.has("p") && Number.isFinite(rawPace) && rawPace > 0
      ? clampPaceSec(Math.round(rawPace), paceUnit)
      : defaultPace;

  const defaultTemp =
    tempUnit === "F"
      ? DEFAULT_HEAT_PACE_STATE.tempValue
      : Number(fahrenheitToCelsius(DEFAULT_HEAT_PACE_STATE.tempValue).toFixed(1));
  const rawTemp = Number(params.get("t"));
  const tempValue =
    params.has("t") && Number.isFinite(rawTemp)
      ? Number(clampTemperature(rawTemp, tempUnit).toFixed(1))
      : defaultTemp;

  const rawRh = Number(params.get("rh"));
  const humidityPct =
    params.has("rh") && Number.isFinite(rawRh)
      ? Math.min(MAX_HUMIDITY_PCT, Math.max(MIN_HUMIDITY_PCT, Math.round(rawRh)))
      : DEFAULT_HEAT_PACE_STATE.humidityPct;

  const derivedDpC = calculateDewPointC(
    tempUnit === "C" ? tempValue : fahrenheitToCelsius(tempValue),
    humidityPct,
  );
  const defaultDp = Number(
    (tempUnit === "C" ? derivedDpC : celsiusToFahrenheit(derivedDpC)).toFixed(1),
  );
  const rawDp = Number(params.get("dp"));
  const dewPointValue =
    params.has("dp") && Number.isFinite(rawDp)
      ? Number(clampDewPoint(rawDp, tempUnit, tempValue).toFixed(1))
      : defaultDp;

  const acclimated = params.get("acc") === "1" || params.get("acc") === "true";

  return {
    inputMode,
    tempUnit,
    paceUnit,
    basePaceSecPerUnit,
    tempValue,
    humidityPct,
    dewPointValue,
    acclimated,
  };
}

export function buildHeatPaceSearch(state: HeatPaceQueryState): string {
  const params = new URLSearchParams();
  params.set("mode", state.inputMode === "dew_point" ? "dp" : "rh");
  params.set("tu", state.tempUnit);
  params.set("pu", state.paceUnit === "min_per_km" ? "km" : "mi");
  params.set("p", String(Math.round(state.basePaceSecPerUnit)));
  params.set("t", String(Number(state.tempValue.toFixed(1))));
  if (state.inputMode === "humidity") {
    params.set("rh", String(Math.round(state.humidityPct)));
  } else {
    params.set("dp", String(Number(state.dewPointValue.toFixed(1))));
  }
  if (state.acclimated) {
    params.set("acc", "1");
  }
  return `?${params.toString()}`;
}

export const HEAT_ADJUSTED_PACE_RELATED_HREFS = [
  { key: "altitudePace", href: "/altitude-pace-calculator" },
  { key: "runningPace", href: "/running-pace-calculator" },
  { key: "vdot", href: "/vdot-calculator" },
  { key: "heartRateZones", href: "/heart-rate-zones-calculator" },
  { key: "rpeScale", href: "/rpe-scale" },
  { key: "marathonPaceChart", href: "/pace-charts/marathon" },
  { key: "whatToEatBeforeRunning", href: "/blog/what-to-eat-before-running" },
  { key: "runningElectrolytes", href: "/blog/running-electrolytes" },
  { key: "allTools", href: "/tools" },
] as const;
