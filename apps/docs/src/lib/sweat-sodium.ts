export const RUNNING_ELECTROLYTES_PATH = "/blog/running-electrolytes";
export const RUNNING_ELECTROLYTES_CHART_IMAGE =
  "/images/charts/running-electrolytes-hydration-chart.png";
export const RUNNING_ELECTROLYTES_OG_IMAGE = "/og/running-electrolytes.png";

export const LBS_PER_KG = 2.2046226218;
export const ML_PER_FL_OZ = 29.5735295625;
export const ML_PER_L = 1000;

export const MIN_DURATION_MIN = 15;
export const MAX_DURATION_MIN = 600;

export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 200;
export const MIN_WEIGHT_LBS = 66;
export const MAX_WEIGHT_LBS = 440;

export const MIN_FLUID_ML = 0;
export const MAX_FLUID_ML = 10000;
export const MIN_FLUID_OZ = 0;
export const MAX_FLUID_OZ = 338;

export const MIN_URINE_ML = 0;
export const MAX_URINE_ML = 3000;
export const MIN_URINE_OZ = 0;
export const MAX_URINE_OZ = 101;

export const EXTREME_SWEAT_RATE_L_PER_H = 3.5;

export const SODIUM_REPLACEMENT_MIN_RATIO = 0.5;
export const SODIUM_REPLACEMENT_MAX_RATIO = 0.7;
export const MAX_TARGET_SODIUM_MIN_MG_PER_H = 1000;
export const MAX_TARGET_SODIUM_MAX_MG_PER_H = 1200;

export const FLUID_REPLACEMENT_MIN_RATIO = 0.5;
export const FLUID_REPLACEMENT_MAX_RATIO = 0.7;
export const FLUID_SAFE_SWEAT_CAP_RATIO = 0.8;
export const MAX_SAFE_FLUID_MIN_ML_PER_H = 700;
export const MAX_SAFE_FLUID_MAX_ML_PER_H = 900;

export type CalculatorMode = "quick" | "weigh_in";
export type WeightFluidUnitSystem = "metric" | "imperial";
export type TemperatureBand = "cool" | "mild" | "warm" | "hot";
export type SweatRateLevel = "light" | "average" | "heavy";
export type SweatSaltinessLevel = "low" | "average" | "salty";
export type HydrationPriorityTier =
  | "water_only"
  | "electrolytes_recommended"
  | "electrolytes_plus_carbs"
  | "marathon_fueling";

/** Precision Hydration population sweat sodium concentration reference tiers (mg/L). */
export const SWEAT_SODIUM_CONCENTRATION_MG_PER_L: Readonly<
  Record<SweatSaltinessLevel, number>
> = {
  low: 500,
  average: 950,
  salty: 1500,
};

/** ACSM / Precision Hydration estimated sweat rates (L/h) by ambient temperature band and sweat rate profile. */
export const QUICK_SWEAT_RATE_L_PER_H: Readonly<
  Record<TemperatureBand, Readonly<Record<SweatRateLevel, number>>>
> = {
  cool: { light: 0.45, average: 0.7, heavy: 1.05 },
  mild: { light: 0.6, average: 0.9, heavy: 1.35 },
  warm: { light: 0.75, average: 1.1, heavy: 1.65 },
  hot: { light: 0.95, average: 1.4, heavy: 2.0 },
};

export const DURATION_QUICK_PRESETS_MIN = [45, 90, 120, 210] as const;

export const DEFAULT_QUICK_ESTIMATOR_INPUT = {
  durationMin: 90,
  temperatureBand: "warm" as TemperatureBand,
  sweatRateLevel: "average" as SweatRateLevel,
  saltinessLevel: "average" as SweatSaltinessLevel,
};

export const DEFAULT_WEIGH_IN_INPUT = {
  unitSystem: "metric" as WeightFluidUnitSystem,
  preWeight: 70.0,
  postWeight: 68.9,
  fluidConsumed: 500,
  urineLoss: 0,
  durationMin: 90,
  saltinessLevel: "average" as SweatSaltinessLevel,
};

export type QuickEstimatorInput = {
  durationMin: number;
  temperatureBand: TemperatureBand;
  sweatRateLevel: SweatRateLevel;
  saltinessLevel: SweatSaltinessLevel;
};

export type WeighInInput = {
  unitSystem: WeightFluidUnitSystem;
  preWeight: number;
  postWeight: number;
  fluidConsumed: number;
  urineLoss: number;
  durationMin: number;
  saltinessLevel: SweatSaltinessLevel;
};

export type CarbTargetRangeGPerH = {
  min: number;
  max: number;
};

export type SweatSodiumResult = {
  status: "ok" | "non_positive_sweat_rate";
  durationMin: number;
  durationHours: number;
  sweatRateLPerH: number;
  sweatRateOzPerH: number;
  sweatSodiumConcMgPerL: number;
  hourlySodiumLossMg: number;
  totalSodiumLossMg: number;
  targetSodiumMinMgPerH: number;
  targetSodiumMaxMgPerH: number;
  totalSodiumMinMg: number;
  totalSodiumMaxMg: number;
  targetFluidMinMlPerH: number;
  targetFluidMaxMlPerH: number;
  targetFluidMinOzPerH: number;
  targetFluidMaxOzPerH: number;
  totalFluidMinMl: number;
  totalFluidMaxMl: number;
  totalFluidMinOz: number;
  totalFluidMaxOz: number;
  netFluidLossL: number;
  isExtremeSweatRate: boolean;
  hydrationPriority: HydrationPriorityTier;
  carbTargetGPerH: CarbTargetRangeGPerH | null;
};

export type DecisionTableRowId =
  | "under_60_cool"
  | "under_60_hot"
  | "60_to_90"
  | "90_to_150"
  | "marathon_150_plus";

export type DecisionTableRowSpec = {
  id: DecisionTableRowId;
  sodiumMinMgPerH: number;
  sodiumMaxMgPerH: number;
  fluidMinMlPerH: number;
  fluidMaxMlPerH: number;
  carbMinGPerH: number | null;
  carbMaxGPerH: number | null;
  isHighlighted?: boolean;
};

export const HYDRATION_DECISION_ROWS: readonly DecisionTableRowSpec[] = [
  {
    id: "under_60_cool",
    sodiumMinMgPerH: 0,
    sodiumMaxMgPerH: 250,
    fluidMinMlPerH: 250,
    fluidMaxMlPerH: 450,
    carbMinGPerH: null,
    carbMaxGPerH: null,
  },
  {
    id: "under_60_hot",
    sodiumMinMgPerH: 300,
    sodiumMaxMgPerH: 500,
    fluidMinMlPerH: 400,
    fluidMaxMlPerH: 600,
    carbMinGPerH: null,
    carbMaxGPerH: null,
  },
  {
    id: "60_to_90",
    sodiumMinMgPerH: 400,
    sodiumMaxMgPerH: 700,
    fluidMinMlPerH: 450,
    fluidMaxMlPerH: 700,
    carbMinGPerH: 30,
    carbMaxGPerH: 45,
  },
  {
    id: "90_to_150",
    sodiumMinMgPerH: 500,
    sodiumMaxMgPerH: 900,
    fluidMinMlPerH: 550,
    fluidMaxMlPerH: 800,
    carbMinGPerH: 45,
    carbMaxGPerH: 60,
    isHighlighted: true,
  },
  {
    id: "marathon_150_plus",
    sodiumMinMgPerH: 600,
    sodiumMaxMgPerH: 1200,
    fluidMinMlPerH: 600,
    fluidMaxMlPerH: 850,
    carbMinGPerH: 60,
    carbMaxGPerH: 90,
  },
] as const;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function lbsToKg(lbs: number): number {
  return lbs / LBS_PER_KG;
}

export function kgToLbs(kg: number): number {
  return kg * LBS_PER_KG;
}

export function mlToFlOz(ml: number): number {
  return ml / ML_PER_FL_OZ;
}

export function flOzToMl(oz: number): number {
  return oz * ML_PER_FL_OZ;
}

export function convertWeighInUnitValues(
  values: {
    preWeight: number;
    postWeight: number;
    fluidConsumed: number;
    urineLoss: number;
  },
  from: WeightFluidUnitSystem,
  to: WeightFluidUnitSystem,
): {
  preWeight: number;
  postWeight: number;
  fluidConsumed: number;
  urineLoss: number;
} {
  if (from === to) return values;
  if (to === "imperial") {
    return {
      preWeight: roundToDecimals(
        clampNumber(kgToLbs(values.preWeight), MIN_WEIGHT_LBS, MAX_WEIGHT_LBS),
        1,
      ),
      postWeight: roundToDecimals(
        clampNumber(kgToLbs(values.postWeight), MIN_WEIGHT_LBS, MAX_WEIGHT_LBS),
        1,
      ),
      fluidConsumed: roundToDecimals(
        clampNumber(mlToFlOz(values.fluidConsumed), MIN_FLUID_OZ, MAX_FLUID_OZ),
        1,
      ),
      urineLoss: roundToDecimals(
        clampNumber(mlToFlOz(values.urineLoss), MIN_URINE_OZ, MAX_URINE_OZ),
        1,
      ),
    };
  }
  return {
    preWeight: roundToDecimals(
      clampNumber(lbsToKg(values.preWeight), MIN_WEIGHT_KG, MAX_WEIGHT_KG),
      1,
    ),
    postWeight: roundToDecimals(
      clampNumber(lbsToKg(values.postWeight), MIN_WEIGHT_KG, MAX_WEIGHT_KG),
      1,
    ),
    fluidConsumed: Math.round(
      clampNumber(flOzToMl(values.fluidConsumed), MIN_FLUID_ML, MAX_FLUID_ML),
    ),
    urineLoss: Math.round(
      clampNumber(flOzToMl(values.urineLoss), MIN_URINE_ML, MAX_URINE_ML),
    ),
  };
}

function resolveHydrationPriority(
  durationMin: number,
  sweatRateLPerH: number,
  temperatureBand?: TemperatureBand,
): {
  hydrationPriority: HydrationPriorityTier;
  carbTargetGPerH: CarbTargetRangeGPerH | null;
} {
  if (durationMin >= 150) {
    return {
      hydrationPriority: "marathon_fueling",
      carbTargetGPerH: { min: 60, max: 90 },
    };
  }
  if (durationMin >= 90) {
    return {
      hydrationPriority: "electrolytes_plus_carbs",
      carbTargetGPerH: { min: 30, max: 60 },
    };
  }
  if (
    durationMin >= 60 ||
    temperatureBand === "warm" ||
    temperatureBand === "hot" ||
    sweatRateLPerH >= 1.0
  ) {
    return {
      hydrationPriority: "electrolytes_recommended",
      carbTargetGPerH: null,
    };
  }
  return {
    hydrationPriority: "water_only",
    carbTargetGPerH: null,
  };
}

function buildTargetsFromSweatRate({
  sweatRateLPerH,
  netFluidLossL,
  sweatSodiumConcMgPerL,
  durationMin,
  temperatureBand,
}: {
  sweatRateLPerH: number;
  netFluidLossL: number;
  sweatSodiumConcMgPerL: number;
  durationMin: number;
  temperatureBand?: TemperatureBand;
}): SweatSodiumResult {
  const safeDurationMin = clampNumber(
    durationMin,
    MIN_DURATION_MIN,
    MAX_DURATION_MIN,
  );
  const durationHours = safeDurationMin / 60;
  const { hydrationPriority, carbTargetGPerH } = resolveHydrationPriority(
    safeDurationMin,
    Math.max(0, sweatRateLPerH),
    temperatureBand,
  );

  if (!Number.isFinite(sweatRateLPerH) || sweatRateLPerH <= 0) {
    return {
      status: "non_positive_sweat_rate",
      durationMin: safeDurationMin,
      durationHours,
      sweatRateLPerH: roundToDecimals(sweatRateLPerH, 2),
      sweatRateOzPerH: roundToDecimals(
        mlToFlOz(sweatRateLPerH * ML_PER_L),
        1,
      ),
      sweatSodiumConcMgPerL,
      hourlySodiumLossMg: 0,
      totalSodiumLossMg: 0,
      targetSodiumMinMgPerH: 0,
      targetSodiumMaxMgPerH: 0,
      totalSodiumMinMg: 0,
      totalSodiumMaxMg: 0,
      targetFluidMinMlPerH: 0,
      targetFluidMaxMlPerH: 0,
      targetFluidMinOzPerH: 0,
      targetFluidMaxOzPerH: 0,
      totalFluidMinMl: 0,
      totalFluidMaxMl: 0,
      totalFluidMinOz: 0,
      totalFluidMaxOz: 0,
      netFluidLossL: roundToDecimals(netFluidLossL, 2),
      isExtremeSweatRate: false,
      hydrationPriority,
      carbTargetGPerH,
    };
  }

  const hourlySodiumLossMg = Math.round(sweatRateLPerH * sweatSodiumConcMgPerL);
  const totalSodiumLossMg = Math.round(hourlySodiumLossMg * durationHours);

  const sodiumStep = hourlySodiumLossMg >= 400 ? 50 : 25;
  const rawSodiumMin = roundToStep(
    hourlySodiumLossMg * SODIUM_REPLACEMENT_MIN_RATIO,
    sodiumStep,
  );
  const rawSodiumMax = roundToStep(
    hourlySodiumLossMg * SODIUM_REPLACEMENT_MAX_RATIO,
    sodiumStep,
  );
  const targetSodiumMinMgPerH = Math.min(
    MAX_TARGET_SODIUM_MIN_MG_PER_H,
    Math.max(sodiumStep, rawSodiumMin),
  );
  const targetSodiumMaxMgPerH = Math.min(
    MAX_TARGET_SODIUM_MAX_MG_PER_H,
    Math.max(targetSodiumMinMgPerH + sodiumStep, rawSodiumMax),
  );

  const sweatRateMlPerH = sweatRateLPerH * ML_PER_L;
  const fluidStep = sweatRateMlPerH >= 400 ? 50 : 25;
  const maxAllowedFluidMlPerH = Math.min(
    MAX_SAFE_FLUID_MAX_ML_PER_H,
    Math.max(
      fluidStep,
      Math.floor((sweatRateMlPerH * FLUID_SAFE_SWEAT_CAP_RATIO) / fluidStep) *
        fluidStep,
    ),
  );
  const rawFluidMin = roundToStep(
    sweatRateMlPerH * FLUID_REPLACEMENT_MIN_RATIO,
    fluidStep,
  );
  const rawFluidMax = roundToStep(
    sweatRateMlPerH * FLUID_REPLACEMENT_MAX_RATIO,
    fluidStep,
  );
  const targetFluidMinMlPerH = Math.min(
    MAX_SAFE_FLUID_MIN_ML_PER_H,
    maxAllowedFluidMlPerH,
    Math.max(fluidStep, rawFluidMin),
  );
  const targetFluidMaxMlPerH = Math.min(
    maxAllowedFluidMlPerH,
    Math.max(targetFluidMinMlPerH, rawFluidMax),
  );

  const totalSodiumMinMg = Math.max(
    sodiumStep,
    roundToStep(targetSodiumMinMgPerH * durationHours, 25),
  );
  const totalSodiumMaxMg = Math.max(
    totalSodiumMinMg,
    roundToStep(targetSodiumMaxMgPerH * durationHours, 25),
  );
  const totalFluidMinMl = Math.max(
    fluidStep,
    roundToStep(targetFluidMinMlPerH * durationHours, 25),
  );
  const totalFluidMaxMl = Math.max(
    totalFluidMinMl,
    roundToStep(targetFluidMaxMlPerH * durationHours, 25),
  );

  return {
    status: "ok",
    durationMin: safeDurationMin,
    durationHours,
    sweatRateLPerH: roundToDecimals(sweatRateLPerH, 2),
    sweatRateOzPerH: roundToDecimals(mlToFlOz(sweatRateMlPerH), 1),
    sweatSodiumConcMgPerL,
    hourlySodiumLossMg,
    totalSodiumLossMg,
    targetSodiumMinMgPerH,
    targetSodiumMaxMgPerH,
    totalSodiumMinMg,
    totalSodiumMaxMg,
    targetFluidMinMlPerH,
    targetFluidMaxMlPerH,
    targetFluidMinOzPerH: Math.round(mlToFlOz(targetFluidMinMlPerH)),
    targetFluidMaxOzPerH: Math.round(mlToFlOz(targetFluidMaxMlPerH)),
    totalFluidMinMl,
    totalFluidMaxMl,
    totalFluidMinOz: Math.round(mlToFlOz(totalFluidMinMl)),
    totalFluidMaxOz: Math.round(mlToFlOz(totalFluidMaxMl)),
    netFluidLossL: roundToDecimals(netFluidLossL, 2),
    isExtremeSweatRate: sweatRateLPerH > EXTREME_SWEAT_RATE_L_PER_H,
    hydrationPriority,
    carbTargetGPerH,
  };
}

export function calculateQuickSweatSodium(
  input: QuickEstimatorInput,
): SweatSodiumResult {
  const safeDurationMin = clampNumber(
    input.durationMin,
    MIN_DURATION_MIN,
    MAX_DURATION_MIN,
  );
  const sweatRateLPerH =
    QUICK_SWEAT_RATE_L_PER_H[input.temperatureBand][input.sweatRateLevel];
  const sweatSodiumConcMgPerL =
    SWEAT_SODIUM_CONCENTRATION_MG_PER_L[input.saltinessLevel];
  const netFluidLossL = sweatRateLPerH * (safeDurationMin / 60);

  return buildTargetsFromSweatRate({
    sweatRateLPerH,
    netFluidLossL,
    sweatSodiumConcMgPerL,
    durationMin: safeDurationMin,
    temperatureBand: input.temperatureBand,
  });
}

export function calculateWeighInSweatSodium(
  input: WeighInInput,
): SweatSodiumResult {
  const safeDurationMin = clampNumber(
    input.durationMin,
    MIN_DURATION_MIN,
    MAX_DURATION_MIN,
  );
  const durationHours = safeDurationMin / 60;

  const preWeightKg =
    input.unitSystem === "imperial"
      ? lbsToKg(clampNumber(input.preWeight, MIN_WEIGHT_LBS, MAX_WEIGHT_LBS))
      : clampNumber(input.preWeight, MIN_WEIGHT_KG, MAX_WEIGHT_KG);
  const postWeightKg =
    input.unitSystem === "imperial"
      ? lbsToKg(clampNumber(input.postWeight, MIN_WEIGHT_LBS, MAX_WEIGHT_LBS))
      : clampNumber(input.postWeight, MIN_WEIGHT_KG, MAX_WEIGHT_KG);
  const fluidConsumedL =
    input.unitSystem === "imperial"
      ? flOzToMl(clampNumber(input.fluidConsumed, MIN_FLUID_OZ, MAX_FLUID_OZ)) /
        ML_PER_L
      : clampNumber(input.fluidConsumed, MIN_FLUID_ML, MAX_FLUID_ML) / ML_PER_L;
  const urineL =
    input.unitSystem === "imperial"
      ? flOzToMl(clampNumber(input.urineLoss, MIN_URINE_OZ, MAX_URINE_OZ)) /
        ML_PER_L
      : clampNumber(input.urineLoss, MIN_URINE_ML, MAX_URINE_ML) / ML_PER_L;

  const netFluidLossL = preWeightKg - postWeightKg + fluidConsumedL - urineL;
  const sweatRateLPerH = netFluidLossL / durationHours;
  const sweatSodiumConcMgPerL =
    SWEAT_SODIUM_CONCENTRATION_MG_PER_L[input.saltinessLevel];

  return buildTargetsFromSweatRate({
    sweatRateLPerH,
    netFluidLossL,
    sweatSodiumConcMgPerL,
    durationMin: safeDurationMin,
  });
}
