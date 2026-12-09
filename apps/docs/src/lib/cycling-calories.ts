import {
  KJ_PER_KCAL,
  caloriesPerHourFromMet,
  estimateCarbFractionByMet,
  estimateCarbFractionByWatts,
  estimateCarbFueling,
  grossCaloriesFromMet,
  lbsToKg,
  mphToKmh,
  netCaloriesFromMet,
  speedToMph,
  weightToKg,
  type FuelingEstimate,
  type SpeedUnit,
  type WeightUnit,
} from "./calorie-calculator.ts";

export const CYCLING_CALORIE_PATH = "/cycling-calorie-calculator";
export const CYCLING_CALORIE_CHART_IMAGE =
  "/images/charts/cycling-calorie-burned-chart.png";
export const CYCLING_CALORIE_OG_IMAGE = "/og/cycling-calorie-calculator.png";

export type CyclingCalculatorMode = "speed" | "power";
export type BikeType = "road" | "stationary" | "mtb";
export type StationaryIntensity = "light" | "moderate" | "vigorous";
export type RoadBikeMetBandId =
  | "leisure"
  | "light"
  | "moderate"
  | "vigorous"
  | "racing"
  | "pro";
export type CyclingEffortBandId =
  | `road_${RoadBikeMetBandId}`
  | `stationary_${StationaryIntensity}`
  | "mtb_general";

export type RoadBikeMetBand = {
  id: RoadBikeMetBandId;
  minMph: number;
  maxMph: number | null;
  met: number;
};

/**
 * Compendium of Physical Activities MET bands for outdoor / road cycling.
 */
export const ROAD_BIKE_MET_BANDS: readonly RoadBikeMetBand[] = [
  { id: "leisure", minMph: 0, maxMph: 10, met: 4.0 },
  { id: "light", minMph: 10, maxMph: 12, met: 6.8 },
  { id: "moderate", minMph: 12, maxMph: 14, met: 8.0 },
  { id: "vigorous", minMph: 14, maxMph: 16, met: 10.0 },
  { id: "racing", minMph: 16, maxMph: 20, met: 12.0 },
  { id: "pro", minMph: 20, maxMph: null, met: 15.8 },
] as const;

export const STATIONARY_BIKE_METS: Readonly<Record<StationaryIntensity, number>> =
  {
    light: 5.5,
    moderate: 7.0,
    vigorous: 10.5,
  };

export const MTB_GENERAL_TRAIL_MET = 8.5;

export const GROSS_EFFICIENCY_OPTIONS = [0.22, 0.23, 0.24, 0.25] as const;
export type GrossEfficiency = (typeof GROSS_EFFICIENCY_OPTIONS)[number];
export const DEFAULT_GROSS_EFFICIENCY: GrossEfficiency = 0.24;

export const CYCLING_DEFAULTS = {
  mode: "speed" as CyclingCalculatorMode,
  bikeType: "road" as BikeType,
  weightUnit: "lbs" as WeightUnit,
  weightLbs: 165,
  weightKg: 75,
  durationMin: 60,
  speedUnit: "mph" as SpeedUnit,
  speedMph: 15,
  speedKmh: 24,
  stationaryIntensity: "moderate" as StationaryIntensity,
  avgWatts: 180,
  grossEfficiency: DEFAULT_GROSS_EFFICIENCY,
} as const;

export const CYCLING_INPUT_LIMITS = {
  weightLbs: { min: 60, max: 450 },
  weightKg: { min: 27, max: 205 },
  durationMin: { min: 1, max: 1440 },
  speedMph: { min: 3, max: 35 },
  speedKmh: { min: 5, max: 56 },
  avgWatts: { min: 30, max: 600 },
} as const;

export function resolveRoadBikeMetBand(speedMph: number): RoadBikeMetBand {
  if (speedMph < 10) return ROAD_BIKE_MET_BANDS[0];
  if (speedMph < 12) return ROAD_BIKE_MET_BANDS[1];
  if (speedMph < 14) return ROAD_BIKE_MET_BANDS[2];
  if (speedMph < 16) return ROAD_BIKE_MET_BANDS[3];
  if (speedMph < 20) return ROAD_BIKE_MET_BANDS[4];
  return ROAD_BIKE_MET_BANDS[5];
}

export function resolveCyclingMet({
  bikeType,
  speedMph,
  stationaryIntensity = "moderate",
}: {
  bikeType: BikeType;
  speedMph?: number;
  stationaryIntensity?: StationaryIntensity;
}): { met: number; effortBandId: CyclingEffortBandId } {
  if (bikeType === "stationary") {
    return {
      met: STATIONARY_BIKE_METS[stationaryIntensity],
      effortBandId: `stationary_${stationaryIntensity}`,
    };
  }
  if (bikeType === "mtb") {
    return {
      met: MTB_GENERAL_TRAIL_MET,
      effortBandId: "mtb_general",
    };
  }
  const band = resolveRoadBikeMetBand(speedMph ?? CYCLING_DEFAULTS.speedMph);
  return {
    met: band.met,
    effortBandId: `road_${band.id}`,
  };
}

export type SpeedCalorieInput = {
  bikeType: BikeType;
  weight: number;
  weightUnit: WeightUnit;
  durationMin: number;
  speed?: number;
  speedUnit?: SpeedUnit;
  stationaryIntensity?: StationaryIntensity;
};

export type SpeedCalorieResult = {
  mode: "speed";
  met: number;
  effortBandId: CyclingEffortBandId;
  weightKg: number;
  durationMin: number;
  speedMph: number | null;
  speedKmh: number | null;
  distanceMiles: number | null;
  distanceKm: number | null;
  grossKcal: number;
  netKcal: number;
  kcalPerHour: number;
  kcalPerMile: number | null;
  kcalPerKm: number | null;
  fueling: FuelingEstimate;
};

export function calculateCyclingCaloriesBySpeed(
  input: SpeedCalorieInput,
): SpeedCalorieResult | null {
  if (
    !Number.isFinite(input.weight) ||
    !Number.isFinite(input.durationMin) ||
    input.weight <= 0 ||
    input.durationMin <= 0
  ) {
    return null;
  }

  const weightKg = weightToKg(input.weight, input.weightUnit);
  const speedUnit = input.speedUnit ?? "mph";

  let speedMph: number | null = null;
  let speedKmh: number | null = null;

  if (input.bikeType === "road" || input.bikeType === "mtb") {
    if (
      input.speed != null &&
      Number.isFinite(input.speed) &&
      input.speed > 0
    ) {
      speedMph = speedToMph(input.speed, speedUnit);
      speedKmh = mphToKmh(speedMph);
    } else if (input.bikeType === "road") {
      return null;
    }
  }

  const { met, effortBandId } = resolveCyclingMet({
    bikeType: input.bikeType,
    speedMph: speedMph ?? undefined,
    stationaryIntensity: input.stationaryIntensity,
  });

  const grossKcal = grossCaloriesFromMet(met, weightKg, input.durationMin);
  const netKcal = netCaloriesFromMet(met, weightKg, input.durationMin);
  const kcalPerHour = caloriesPerHourFromMet(met, weightKg);

  const durationHours = input.durationMin / 60;
  const distanceMiles = speedMph != null ? speedMph * durationHours : null;
  const distanceKm = speedKmh != null ? speedKmh * durationHours : null;
  const kcalPerMile =
    distanceMiles && distanceMiles > 0 ? grossKcal / distanceMiles : null;
  const kcalPerKm =
    distanceKm && distanceKm > 0 ? grossKcal / distanceKm : null;

  const fueling = estimateCarbFueling({
    grossKcal,
    durationMin: input.durationMin,
    carbFraction: estimateCarbFractionByMet(met),
  });

  return {
    mode: "speed",
    met,
    effortBandId,
    weightKg,
    durationMin: input.durationMin,
    speedMph,
    speedKmh,
    distanceMiles,
    distanceKm,
    grossKcal,
    netKcal,
    kcalPerHour,
    kcalPerMile,
    kcalPerKm,
    fueling,
  };
}

export type PowerCalorieInput = {
  avgWatts: number;
  durationMin: number;
  grossEfficiency?: number;
};

export type PowerCalorieResult = {
  mode: "power";
  avgWatts: number;
  durationMin: number;
  durationSec: number;
  grossEfficiency: number;
  kilojoules: number;
  grossKcal: number;
  kcalPerHour: number;
  /** Low end of 22%–25% efficiency range (higher 25% efficiency = fewer kcal). */
  kcalRangeLow: number;
  /** High end of 22%–25% efficiency range (lower 22% efficiency = more kcal). */
  kcalRangeHigh: number;
  /** Exact conversion multiplier kcal / kJ at the selected efficiency. */
  kcalPerKj: number;
  fueling: FuelingEstimate;
};

/**
 * Gold-standard cycling calorie formula using mechanical work from a power meter:
 *   kJ = avg_watts * duration_sec / 1000
 *   kcal = kJ / (4.184 * gross_efficiency)
 */
export function calculateCyclingCaloriesByPower(
  input: PowerCalorieInput,
): PowerCalorieResult | null {
  const grossEfficiency = input.grossEfficiency ?? DEFAULT_GROSS_EFFICIENCY;
  if (
    !Number.isFinite(input.avgWatts) ||
    !Number.isFinite(input.durationMin) ||
    !Number.isFinite(grossEfficiency) ||
    input.avgWatts <= 0 ||
    input.durationMin <= 0 ||
    grossEfficiency < 0.15 ||
    grossEfficiency > 0.35
  ) {
    return null;
  }

  const durationSec = input.durationMin * 60;
  const kilojoules = (input.avgWatts * durationSec) / 1000;
  const kcalPerKj = 1 / (KJ_PER_KCAL * grossEfficiency);
  const grossKcal = kilojoules * kcalPerKj;
  const kcalPerHour = (grossKcal / input.durationMin) * 60;
  const kcalRangeLow = kilojoules / (KJ_PER_KCAL * 0.25);
  const kcalRangeHigh = kilojoules / (KJ_PER_KCAL * 0.22);

  const fueling = estimateCarbFueling({
    grossKcal,
    durationMin: input.durationMin,
    carbFraction: estimateCarbFractionByWatts(input.avgWatts),
  });

  return {
    mode: "power",
    avgWatts: input.avgWatts,
    durationMin: input.durationMin,
    durationSec,
    grossEfficiency,
    kilojoules,
    grossKcal,
    kcalPerHour,
    kcalRangeLow,
    kcalRangeHigh,
    kcalPerKj,
    fueling,
  };
}

export const REFERENCE_WEIGHTS_LBS = [120, 150, 180, 210] as const;

export type CyclingChartRowId =
  | "road_10"
  | "road_12"
  | "road_14"
  | "road_16"
  | "road_18"
  | "road_20"
  | "stationary_moderate"
  | "stationary_vigorous";

export type CyclingCalorieChartRow = {
  id: CyclingChartRowId;
  bikeType: BikeType;
  speedMph?: number;
  stationaryIntensity?: StationaryIntensity;
  met: number;
  highlight?: boolean;
  /** Rounded gross kcal/hour for 120 / 150 / 180 / 210 lbs. */
  kcalByWeightLbs: Record<(typeof REFERENCE_WEIGHTS_LBS)[number], number>;
};

const REFERENCE_ROW_SPECS: ReadonlyArray<{
  id: CyclingChartRowId;
  bikeType: BikeType;
  speedMph?: number;
  stationaryIntensity?: StationaryIntensity;
  highlight?: boolean;
}> = [
  { id: "road_10", bikeType: "road", speedMph: 10 },
  { id: "road_12", bikeType: "road", speedMph: 12 },
  { id: "road_14", bikeType: "road", speedMph: 14, highlight: true },
  { id: "road_16", bikeType: "road", speedMph: 16 },
  { id: "road_18", bikeType: "road", speedMph: 18 },
  { id: "road_20", bikeType: "road", speedMph: 20, highlight: true },
  {
    id: "stationary_moderate",
    bikeType: "stationary",
    stationaryIntensity: "moderate",
  },
  {
    id: "stationary_vigorous",
    bikeType: "stationary",
    stationaryIntensity: "vigorous",
    highlight: true,
  },
];

/**
 * Build the 8-row × 4-weight SSR reference table directly from the pure MET engine
 * so the interactive calculator, SSR HTML table, and printable PNG stay 100% consistent.
 */
export function buildCyclingCalorieChartRows(): CyclingCalorieChartRow[] {
  return REFERENCE_ROW_SPECS.map((spec) => {
    const { met } = resolveCyclingMet({
      bikeType: spec.bikeType,
      speedMph: spec.speedMph,
      stationaryIntensity: spec.stationaryIntensity,
    });
    const kcalByWeightLbs = {
      120: Math.round(caloriesPerHourFromMet(met, lbsToKg(120))),
      150: Math.round(caloriesPerHourFromMet(met, lbsToKg(150))),
      180: Math.round(caloriesPerHourFromMet(met, lbsToKg(180))),
      210: Math.round(caloriesPerHourFromMet(met, lbsToKg(210))),
    };
    return {
      id: spec.id,
      bikeType: spec.bikeType,
      speedMph: spec.speedMph,
      stationaryIntensity: spec.stationaryIntensity,
      met,
      highlight: spec.highlight,
      kcalByWeightLbs,
    };
  });
}
