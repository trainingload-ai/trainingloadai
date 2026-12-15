import {
  KG_PER_LB,
  KJ_PER_KCAL,
  RESTING_VO2_ML_KG_MIN,
  estimateCarbFractionByMet,
  estimateCarbFractionByWatts,
  estimateCarbFueling,
  kgToLbs,
  lbsToKg,
  weightToKg,
  type FuelingEstimate,
  type WeightUnit,
} from "./calorie-calculator.ts";

export const STATIONARY_BIKE_CALORIE_PATH =
  "/stationary-bike-calorie-calculator";
export const STATIONARY_BIKE_CHART_IMAGE =
  "/images/charts/stationary-bike-calories-burned-chart.png";
export const STATIONARY_BIKE_OG_IMAGE =
  "/og/stationary-bike-calorie-calculator.png";

export type StationaryBikeMode = "effort" | "power";
export type StationaryBikeType = "upright" | "recumbent" | "airbike";

export type UprightEffortTierId =
  | "upright_very_light"
  | "upright_light"
  | "upright_moderate"
  | "upright_vigorous"
  | "upright_very_vigorous"
  | "upright_max";

export type RecumbentEffortTierId =
  | "recumbent_light"
  | "recumbent_moderate"
  | "recumbent_vigorous";

export type AirBikeEffortTierId =
  | "airbike_moderate"
  | "airbike_hard"
  | "airbike_hiit";

export type StationaryEffortTierId =
  | UprightEffortTierId
  | RecumbentEffortTierId
  | AirBikeEffortTierId;

export type StationaryEffortTier = {
  id: StationaryEffortTierId;
  bikeType: StationaryBikeType;
  met: number;
  wattsMin: number;
  wattsMax: number;
  rpeMin: number;
  rpeMax: number;
};

/**
 * 2024 Compendium of Physical Activities MET constants for indoor stationary bikes.
 * Pure numeric data only — all display copy lives in packages/messages/docs/en.json.
 */
export const STATIONARY_EFFORT_TIERS: readonly StationaryEffortTier[] = [
  {
    id: "upright_very_light",
    bikeType: "upright",
    met: 3.5,
    wattsMin: 30,
    wattsMax: 50,
    rpeMin: 2,
    rpeMax: 3,
  },
  {
    id: "upright_light",
    bikeType: "upright",
    met: 4.8,
    wattsMin: 51,
    wattsMax: 89,
    rpeMin: 3,
    rpeMax: 4,
  },
  {
    id: "upright_moderate",
    bikeType: "upright",
    met: 6.8,
    wattsMin: 90,
    wattsMax: 100,
    rpeMin: 5,
    rpeMax: 6,
  },
  {
    id: "upright_vigorous",
    bikeType: "upright",
    met: 8.8,
    wattsMin: 101,
    wattsMax: 160,
    rpeMin: 7,
    rpeMax: 8,
  },
  {
    id: "upright_very_vigorous",
    bikeType: "upright",
    met: 11.0,
    wattsMin: 161,
    wattsMax: 200,
    rpeMin: 8,
    rpeMax: 9,
  },
  {
    id: "upright_max",
    bikeType: "upright",
    met: 14.0,
    wattsMin: 201,
    wattsMax: 270,
    rpeMin: 9,
    rpeMax: 10,
  },
  {
    id: "recumbent_light",
    bikeType: "recumbent",
    met: 4.0,
    wattsMin: 35,
    wattsMax: 65,
    rpeMin: 2,
    rpeMax: 4,
  },
  {
    id: "recumbent_moderate",
    bikeType: "recumbent",
    met: 5.5,
    wattsMin: 66,
    wattsMax: 105,
    rpeMin: 5,
    rpeMax: 6,
  },
  {
    id: "recumbent_vigorous",
    bikeType: "recumbent",
    met: 7.5,
    wattsMin: 106,
    wattsMax: 160,
    rpeMin: 7,
    rpeMax: 8,
  },
  {
    id: "airbike_moderate",
    bikeType: "airbike",
    met: 7.0,
    wattsMin: 95,
    wattsMax: 150,
    rpeMin: 5,
    rpeMax: 6,
  },
  {
    id: "airbike_hard",
    bikeType: "airbike",
    met: 10.5,
    wattsMin: 151,
    wattsMax: 240,
    rpeMin: 7,
    rpeMax: 8,
  },
  {
    id: "airbike_hiit",
    bikeType: "airbike",
    met: 14.0,
    wattsMin: 241,
    wattsMax: 400,
    rpeMin: 9,
    rpeMax: 10,
  },
] as const;

export const STATIONARY_BIKE_TYPES: readonly StationaryBikeType[] = [
  "upright",
  "recumbent",
  "airbike",
] as const;

export const DEFAULT_TIER_BY_BIKE_TYPE: Readonly<
  Record<StationaryBikeType, StationaryEffortTierId>
> = {
  upright: "upright_moderate",
  recumbent: "recumbent_moderate",
  airbike: "airbike_moderate",
};

export const QUICK_DURATION_PRESETS_MIN = [20, 30, 45, 60] as const;
export const EFFICIENCY_PRESET_PCTS = [20, 22, 23.9, 25] as const;

export const KCAL_PER_GRAM_FAT = 9;

export const STATIONARY_BIKE_DEFAULTS = {
  mode: "effort" as StationaryBikeMode,
  bikeType: "upright" as StationaryBikeType,
  effortTierId: "upright_moderate" as StationaryEffortTierId,
  weightUnit: "kg" as WeightUnit,
  weightKg: 75,
  weightLbs: 165,
  durationMin: 45,
  avgWatts: 160,
  grossEfficiencyPct: 23.9,
} as const;

/**
 * Exact kg <-> lb bounds:
 * 30 kg = 66.14 lb -> min 66 lb; 250 kg = 551.16 lb -> max 551 lb.
 * Unit toggles clamp converted values into these bounds so valid inputs never break.
 */
export const STATIONARY_BIKE_LIMITS = {
  weightKg: { min: 30, max: 250 },
  weightLbs: { min: 66, max: 551 },
  durationMin: { min: 1, max: 600 },
  avgWatts: { min: 20, max: 800 },
  grossEfficiencyPct: { min: 18, max: 28 },
} as const;

const TIER_MAP = new Map<StationaryEffortTierId, StationaryEffortTier>(
  STATIONARY_EFFORT_TIERS.map((tier) => [tier.id, tier]),
);

export function getStationaryEffortTier(
  tierId: StationaryEffortTierId,
): StationaryEffortTier {
  return TIER_MAP.get(tierId) ?? TIER_MAP.get("upright_moderate")!;
}

export function getTiersForBikeType(
  bikeType: StationaryBikeType,
): readonly StationaryEffortTier[] {
  return STATIONARY_EFFORT_TIERS.filter((tier) => tier.bikeType === bikeType);
}

export function isValidStationaryEffortTierId(
  value: string,
): value is StationaryEffortTierId {
  return TIER_MAP.has(value as StationaryEffortTierId);
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function convertAndClampWeight(
  value: number,
  fromUnit: WeightUnit,
  toUnit: WeightUnit,
): number {
  if (fromUnit === toUnit) return value;
  if (toUnit === "kg") {
    const converted = Math.round(lbsToKg(value) * 10) / 10;
    return clampNumber(
      converted,
      STATIONARY_BIKE_LIMITS.weightKg.min,
      STATIONARY_BIKE_LIMITS.weightKg.max,
    );
  }
  const converted = Math.round(kgToLbs(value));
  return clampNumber(
    converted,
    STATIONARY_BIKE_LIMITS.weightLbs.min,
    STATIONARY_BIKE_LIMITS.weightLbs.max,
  );
}

/**
 * Standard ACSM / 2024 Compendium MET energy expenditure equation:
 *   kcalGross = (MET * 3.5 * weight_kg / 200) * duration_min
 */
export function calculateMetGrossKcal(
  met: number,
  weightKg: number,
  durationMin: number,
): number {
  if (met <= 0 || weightKg <= 0 || durationMin <= 0) return 0;
  return ((met * RESTING_VO2_ML_KG_MIN * weightKg) / 200) * durationMin;
}

/**
 * Net exercise energy expenditure above resting metabolic rate (1.0 MET):
 *   kcalNet = (max(0, MET - 1.0) * 3.5 * weight_kg / 200) * duration_min
 */
export function calculateMetNetKcal(
  met: number,
  weightKg: number,
  durationMin: number,
): number {
  const netMet = Math.max(0, met - 1.0);
  if (netMet <= 0 || weightKg <= 0 || durationMin <= 0) return 0;
  return ((netMet * RESTING_VO2_ML_KG_MIN * weightKg) / 200) * durationMin;
}

/**
 * Resting metabolic rate baseline (1.0 MET) during the session:
 *   bmrKcal = (1.0 * 3.5 * weight_kg / 200) * duration_min
 */
export function calculateRestingBmrKcal(
  weightKg: number,
  durationMin: number,
): number {
  if (weightKg <= 0 || durationMin <= 0) return 0;
  return ((RESTING_VO2_ML_KG_MIN * weightKg) / 200) * durationMin;
}

export type SubstrateSplit = {
  carbFraction: number;
  fatFraction: number;
  carbPct: number;
  fatPct: number;
  carbKcal: number;
  fatKcal: number;
  carbGrams: number;
  fatGrams: number;
};

export function calculateSubstrateSplit(
  kcal: number,
  carbFraction: number,
): SubstrateSplit {
  const clampedCarb = clampNumber(carbFraction, 0.2, 0.95);
  const fatFraction = 1 - clampedCarb;
  const safeKcal = Math.max(0, kcal);
  const carbKcal = safeKcal * clampedCarb;
  const fatKcal = safeKcal * fatFraction;
  return {
    carbFraction: clampedCarb,
    fatFraction,
    carbPct: Math.round(clampedCarb * 100),
    fatPct: Math.round(fatFraction * 100),
    carbKcal,
    fatKcal,
    carbGrams: Math.round(carbKcal / 4),
    fatGrams: Math.round(fatKcal / KCAL_PER_GRAM_FAT),
  };
}

export type StationaryEffortInput = {
  effortTierId: StationaryEffortTierId;
  weight: number;
  weightUnit: WeightUnit;
  durationMin: number;
};

export type StationaryEffortResult = {
  mode: "effort";
  tier: StationaryEffortTier;
  weightKg: number;
  durationMin: number;
  grossKcal: number;
  netKcal: number;
  restingBmrKcal: number;
  kcalPerHour: number;
  kcalPerMin: number;
  substrate: SubstrateSplit;
  fueling: FuelingEstimate;
};

export function calculateStationaryBikeByEffort(
  input: StationaryEffortInput,
): StationaryEffortResult | null {
  const weightLimits =
    input.weightUnit === "kg"
      ? STATIONARY_BIKE_LIMITS.weightKg
      : STATIONARY_BIKE_LIMITS.weightLbs;
  if (
    !Number.isFinite(input.weight) ||
    !Number.isFinite(input.durationMin) ||
    input.weight < weightLimits.min ||
    input.weight > weightLimits.max ||
    input.durationMin < STATIONARY_BIKE_LIMITS.durationMin.min ||
    input.durationMin > STATIONARY_BIKE_LIMITS.durationMin.max
  ) {
    return null;
  }

  const tier = getStationaryEffortTier(input.effortTierId);
  const weightKg = weightToKg(input.weight, input.weightUnit);
  const grossKcal = calculateMetGrossKcal(
    tier.met,
    weightKg,
    input.durationMin,
  );
  const netKcal = calculateMetNetKcal(tier.met, weightKg, input.durationMin);
  const restingBmrKcal = calculateRestingBmrKcal(weightKg, input.durationMin);
  const kcalPerMin = grossKcal / input.durationMin;
  const kcalPerHour = kcalPerMin * 60;
  const carbFraction = estimateCarbFractionByMet(tier.met);
  const substrate = calculateSubstrateSplit(grossKcal, carbFraction);
  const fueling = estimateCarbFueling({
    grossKcal,
    durationMin: input.durationMin,
    carbFraction,
  });

  return {
    mode: "effort",
    tier,
    weightKg,
    durationMin: input.durationMin,
    grossKcal,
    netKcal,
    restingBmrKcal,
    kcalPerHour,
    kcalPerMin,
    substrate,
    fueling,
  };
}

export type StationaryPowerInput = {
  avgWatts: number;
  durationMin: number;
  grossEfficiencyPct?: number;
  weight?: number | null;
  weightUnit?: WeightUnit;
};

export type StationaryPowerResult = {
  mode: "power";
  avgWatts: number;
  durationMin: number;
  durationSec: number;
  grossEfficiencyPct: number;
  grossEfficiency: number;
  workKj: number;
  activeKcal: number;
  activeKcalPerHour: number;
  activeKcalPerMin: number;
  restingBmrKcal: number | null;
  grossKcal: number | null;
  grossKcalPerHour: number | null;
  kcalPerKj: number;
  /** Efficiency sensitivity band across 20% (higher burn) to 25% (lower burn). */
  activeKcalRangeLow: number;
  activeKcalRangeHigh: number;
  substrate: SubstrateSplit;
  fueling: FuelingEstimate;
};

/**
 * Direct power meter / smart trainer calculation:
 *   workKj = (avgWatts * durationMin * 60) / 1000
 *   activeKcal = workKj / (4.184 * grossEfficiency)
 *   grossKcal = activeKcal + (3.5 * weightKg / 200) * durationMin (when weight is provided)
 */
export function calculateStationaryBikeByPower(
  input: StationaryPowerInput,
): StationaryPowerResult | null {
  const grossEfficiencyPct =
    input.grossEfficiencyPct ?? STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct;

  if (
    !Number.isFinite(input.avgWatts) ||
    !Number.isFinite(input.durationMin) ||
    !Number.isFinite(grossEfficiencyPct) ||
    input.avgWatts < STATIONARY_BIKE_LIMITS.avgWatts.min ||
    input.avgWatts > STATIONARY_BIKE_LIMITS.avgWatts.max ||
    input.durationMin < STATIONARY_BIKE_LIMITS.durationMin.min ||
    input.durationMin > STATIONARY_BIKE_LIMITS.durationMin.max ||
    grossEfficiencyPct < STATIONARY_BIKE_LIMITS.grossEfficiencyPct.min ||
    grossEfficiencyPct > STATIONARY_BIKE_LIMITS.grossEfficiencyPct.max
  ) {
    return null;
  }

  let restingBmrKcal: number | null = null;
  if (input.weight != null) {
    const unit = input.weightUnit ?? "kg";
    const weightLimits =
      unit === "kg"
        ? STATIONARY_BIKE_LIMITS.weightKg
        : STATIONARY_BIKE_LIMITS.weightLbs;
    if (
      !Number.isFinite(input.weight) ||
      input.weight < weightLimits.min ||
      input.weight > weightLimits.max
    ) {
      return null;
    }
    const weightKg = weightToKg(input.weight, unit);
    restingBmrKcal = calculateRestingBmrKcal(weightKg, input.durationMin);
  }

  const grossEfficiency = grossEfficiencyPct / 100;
  const durationSec = input.durationMin * 60;
  const workKj = (input.avgWatts * durationSec) / 1000;
  const kcalPerKj = 1 / (KJ_PER_KCAL * grossEfficiency);
  const activeKcal = workKj * kcalPerKj;
  const activeKcalPerMin = activeKcal / input.durationMin;
  const activeKcalPerHour = activeKcalPerMin * 60;

  const grossKcal =
    restingBmrKcal != null ? activeKcal + restingBmrKcal : null;
  const grossKcalPerHour =
    grossKcal != null ? (grossKcal / input.durationMin) * 60 : null;

  const activeKcalRangeLow = workKj / (KJ_PER_KCAL * 0.25);
  const activeKcalRangeHigh = workKj / (KJ_PER_KCAL * 0.2);

  const carbFraction = estimateCarbFractionByWatts(input.avgWatts);
  const substrate = calculateSubstrateSplit(activeKcal, carbFraction);
  const fueling = estimateCarbFueling({
    grossKcal: grossKcal ?? activeKcal,
    durationMin: input.durationMin,
    carbFraction,
  });

  return {
    mode: "power",
    avgWatts: input.avgWatts,
    durationMin: input.durationMin,
    durationSec,
    grossEfficiencyPct,
    grossEfficiency,
    workKj,
    activeKcal,
    activeKcalPerHour,
    activeKcalPerMin,
    restingBmrKcal,
    grossKcal,
    grossKcalPerHour,
    kcalPerKj,
    activeKcalRangeLow,
    activeKcalRangeHigh,
    substrate,
    fueling,
  };
}

export const REFERENCE_WEIGHTS_KG = [60, 70, 80, 95] as const;
export type ReferenceWeightKg = (typeof REFERENCE_WEIGHTS_KG)[number];
export const REFERENCE_DURATIONS_MIN = [30, 45, 60] as const;
export type ReferenceDurationMin = (typeof REFERENCE_DURATIONS_MIN)[number];

export type StationaryChartRowKey =
  | "upright_light"
  | "recumbent_moderate"
  | "upright_moderate"
  | "upright_vigorous"
  | "upright_max";

export type StationaryChartRow = {
  id: string;
  tierId: StationaryChartRowKey;
  met: number;
  durationMin: ReferenceDurationMin;
  highlight?: boolean;
  kcalByWeightKg: Record<ReferenceWeightKg, number>;
};

const CHART_TIER_SPECS: ReadonlyArray<{
  tierId: StationaryChartRowKey;
  highlightDuration?: ReferenceDurationMin;
}> = [
  { tierId: "upright_light" },
  { tierId: "recumbent_moderate" },
  { tierId: "upright_moderate", highlightDuration: 45 },
  { tierId: "upright_vigorous", highlightDuration: 30 },
  { tierId: "upright_max", highlightDuration: 30 },
];

export function kgToRoundedLbs(kg: number): number {
  return Math.round(kg / KG_PER_LB);
}

/**
 * Build the 15-row SSR reference chart (5 intensity/bike profiles x 30/45/60 min)
 * across 60 / 70 / 80 / 95 kg directly from the pure MET engine.
 */
export function buildStationaryBikeChartRows(): StationaryChartRow[] {
  const rows: StationaryChartRow[] = [];
  for (const spec of CHART_TIER_SPECS) {
    const tier = getStationaryEffortTier(spec.tierId);
    for (const durationMin of REFERENCE_DURATIONS_MIN) {
      const kcalByWeightKg = {
        60: Math.round(calculateMetGrossKcal(tier.met, 60, durationMin)),
        70: Math.round(calculateMetGrossKcal(tier.met, 70, durationMin)),
        80: Math.round(calculateMetGrossKcal(tier.met, 80, durationMin)),
        95: Math.round(calculateMetGrossKcal(tier.met, 95, durationMin)),
      };
      rows.push({
        id: `${spec.tierId}_${durationMin}m`,
        tierId: spec.tierId,
        met: tier.met,
        durationMin,
        highlight: spec.highlightDuration === durationMin,
        kcalByWeightKg,
      });
    }
  }
  return rows;
}

export type StationaryPngRow = {
  tierId: StationaryChartRowKey;
  met: number;
  highlight?: boolean;
  kcal30ByWeightKg: Record<ReferenceWeightKg, number>;
  kcal60ByWeightKg: Record<ReferenceWeightKg, number>;
};

/**
 * Build the 5-row x (30 min / 60 min) compact matrix for the printable 1200x900 PNG chart.
 */
export function buildStationaryBikePngRows(): StationaryPngRow[] {
  return CHART_TIER_SPECS.map((spec) => {
    const tier = getStationaryEffortTier(spec.tierId);
    const buildForDuration = (
      durationMin: number,
    ): Record<ReferenceWeightKg, number> => ({
      60: Math.round(calculateMetGrossKcal(tier.met, 60, durationMin)),
      70: Math.round(calculateMetGrossKcal(tier.met, 70, durationMin)),
      80: Math.round(calculateMetGrossKcal(tier.met, 80, durationMin)),
      95: Math.round(calculateMetGrossKcal(tier.met, 95, durationMin)),
    });
    return {
      tierId: spec.tierId,
      met: tier.met,
      highlight:
        spec.tierId === "upright_moderate" || spec.tierId === "upright_vigorous",
      kcal30ByWeightKg: buildForDuration(30),
      kcal60ByWeightKg: buildForDuration(60),
    };
  });
}

export type StationaryBikeQueryState = {
  mode: StationaryBikeMode;
  bikeType: StationaryBikeType;
  effortTierId: StationaryEffortTierId;
  weightUnit: WeightUnit;
  weightText: string;
  durationText: string;
  wattsText: string;
  efficiencyPctText: string;
};

export function parseStationaryBikeQuery(
  params: URLSearchParams,
): StationaryBikeQueryState {
  const modeParam = params.get("mode");
  const mode: StationaryBikeMode = modeParam === "power" ? "power" : "effort";

  const wuParam = params.get("wu");
  const weightUnit: WeightUnit = wuParam === "lbs" ? "lbs" : "kg";

  let bikeType: StationaryBikeType = STATIONARY_BIKE_DEFAULTS.bikeType;
  let effortTierId: StationaryEffortTierId =
    STATIONARY_BIKE_DEFAULTS.effortTierId;

  const bikeParam = params.get("bike");
  if (
    bikeParam === "upright" ||
    bikeParam === "recumbent" ||
    bikeParam === "airbike"
  ) {
    bikeType = bikeParam;
    effortTierId = DEFAULT_TIER_BY_BIKE_TYPE[bikeType];
  }

  const tierParam = params.get("tier");
  if (tierParam && isValidStationaryEffortTierId(tierParam)) {
    const tier = getStationaryEffortTier(tierParam);
    bikeType = tier.bikeType;
    effortTierId = tier.id;
  }

  const numericPattern = /^\d+(\.\d+)?$/;
  const weightParam = params.get("w");
  const defaultWeight =
    weightUnit === "kg"
      ? String(STATIONARY_BIKE_DEFAULTS.weightKg)
      : String(STATIONARY_BIKE_DEFAULTS.weightLbs);
  const weightText =
    weightParam === ""
      ? ""
      : weightParam && numericPattern.test(weightParam)
        ? weightParam
        : defaultWeight;

  const minParam = params.get("min");
  const durationText =
    minParam && numericPattern.test(minParam)
      ? minParam
      : String(STATIONARY_BIKE_DEFAULTS.durationMin);

  const wattsParam = params.get("watts");
  const wattsText =
    wattsParam && numericPattern.test(wattsParam)
      ? wattsParam
      : String(STATIONARY_BIKE_DEFAULTS.avgWatts);

  const effParam = params.get("eff");
  const efficiencyPctText =
    effParam && numericPattern.test(effParam)
      ? effParam
      : String(STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct);

  return {
    mode,
    bikeType,
    effortTierId,
    weightUnit,
    weightText,
    durationText,
    wattsText,
    efficiencyPctText,
  };
}

export function buildStationaryBikeSearch(
  state: StationaryBikeQueryState,
): string {
  const trimmedWeight = state.weightText.trim();
  const trimmedDuration = state.durationText.trim();
  const trimmedWatts = state.wattsText.trim();
  const trimmedEff = state.efficiencyPctText.trim();

  if (state.mode === "effort") {
    const isDefault =
      state.bikeType === STATIONARY_BIKE_DEFAULTS.bikeType &&
      state.effortTierId === STATIONARY_BIKE_DEFAULTS.effortTierId &&
      state.weightUnit === STATIONARY_BIKE_DEFAULTS.weightUnit &&
      trimmedWeight === String(STATIONARY_BIKE_DEFAULTS.weightKg) &&
      trimmedDuration === String(STATIONARY_BIKE_DEFAULTS.durationMin);

    if (isDefault) return "";

    const params = new URLSearchParams();
    if (state.bikeType !== STATIONARY_BIKE_DEFAULTS.bikeType) {
      params.set("bike", state.bikeType);
    }
    if (state.effortTierId !== STATIONARY_BIKE_DEFAULTS.effortTierId) {
      params.set("tier", state.effortTierId);
    }
    if (trimmedWeight) params.set("w", trimmedWeight);
    if (state.weightUnit !== STATIONARY_BIKE_DEFAULTS.weightUnit) {
      params.set("wu", state.weightUnit);
    }
    if (trimmedDuration) params.set("min", trimmedDuration);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }

  const params = new URLSearchParams();
  params.set("mode", "power");
  if (trimmedWatts) params.set("watts", trimmedWatts);
  if (trimmedDuration) params.set("min", trimmedDuration);
  if (
    trimmedEff &&
    trimmedEff !== String(STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct)
  ) {
    params.set("eff", trimmedEff);
  }
  if (trimmedWeight !== String(STATIONARY_BIKE_DEFAULTS.weightKg)) {
    params.set("w", trimmedWeight);
  }
  if (state.weightUnit !== STATIONARY_BIKE_DEFAULTS.weightUnit) {
    params.set("wu", state.weightUnit);
  }
  return `?${params.toString()}`;
}
