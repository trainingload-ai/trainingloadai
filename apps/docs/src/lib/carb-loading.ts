export const CARB_LOADING_PATH = "/carb-loading-calculator" as const;
export const CARB_LOADING_OG_IMAGE = "/og/carb-loading-calculator.png" as const;

export const LB_TO_KG = 0.45359237;
export const KG_TO_LB = 1 / LB_TO_KG;
export const CARB_KCAL_PER_GRAM = 4;
export const FIBER_MAX_G_PER_DAY = 20;
export const FIBER_MIN_GUIDE_G_PER_DAY = 15;
export const FAT_MAX_G_PER_DAY = 50;
export const PROTEIN_MIN_G_PER_KG = 1.2;
export const PROTEIN_MAX_G_PER_KG = 1.5;
export const WATER_GAIN_MIN_RATIO = 0.015;
export const WATER_GAIN_MAX_RATIO = 0.025;

export type CarbWeightUnit = "kg" | "lb";
export type CarbLoadingDays = 1 | 2 | 3;
export type CarbRacePresetId =
  | "half_marathon"
  | "marathon"
  | "half_ironman"
  | "ironman_ultra";
export type CarbIntensityPresetId = "conservative" | "standard" | "aggressive";
export type CarbMealId =
  | "breakfast"
  | "mid_morning"
  | "lunch"
  | "afternoon"
  | "dinner"
  | "pre_bed";
export type CarbFoodId =
  | "white_rice"
  | "plain_bagel"
  | "banana"
  | "cooked_pasta"
  | "sports_drink"
  | "pretzels"
  | "energy_gel";

export interface CarbRacePresetSpec {
  readonly id: CarbRacePresetId;
  readonly defaultDays: CarbLoadingDays;
  readonly defaultGramsPerKg: number;
}

export const CARB_RACE_PRESETS: readonly CarbRacePresetSpec[] = [
  { id: "half_marathon", defaultDays: 1, defaultGramsPerKg: 8 },
  { id: "marathon", defaultDays: 2, defaultGramsPerKg: 10 },
  { id: "half_ironman", defaultDays: 2, defaultGramsPerKg: 10 },
  { id: "ironman_ultra", defaultDays: 3, defaultGramsPerKg: 11 },
] as const;

export const CARB_PROTOCOL_DAYS: readonly CarbLoadingDays[] = [1, 2, 3] as const;

export const CARB_INTENSITY_PRESETS: readonly {
  readonly id: CarbIntensityPresetId;
  readonly gramsPerKg: number;
}[] = [
  { id: "conservative", gramsPerKg: 8 },
  { id: "standard", gramsPerKg: 10 },
  { id: "aggressive", gramsPerKg: 12 },
] as const;

export const CARB_MEAL_WEIGHTS: readonly {
  readonly id: CarbMealId;
  readonly share: number;
  readonly percent: number;
}[] = [
  { id: "breakfast", share: 0.22, percent: 22 },
  { id: "mid_morning", share: 0.12, percent: 12 },
  { id: "lunch", share: 0.24, percent: 24 },
  { id: "afternoon", share: 0.14, percent: 14 },
  { id: "dinner", share: 0.22, percent: 22 },
  { id: "pre_bed", share: 0.06, percent: 6 },
] as const;

export interface CarbFoodSpec {
  readonly id: CarbFoodId;
  readonly carbsG: number;
  readonly carbsMaxG?: number;
}

export const CARB_FOOD_EQUIVALENTS: readonly CarbFoodSpec[] = [
  { id: "white_rice", carbsG: 45 },
  { id: "plain_bagel", carbsG: 55 },
  { id: "banana", carbsG: 30 },
  { id: "cooked_pasta", carbsG: 85 },
  { id: "sports_drink", carbsG: 35 },
  { id: "pretzels", carbsG: 40 },
  { id: "energy_gel", carbsG: 25, carbsMaxG: 80 },
] as const;

export const CARB_LOADING_LIMITS = {
  weightKg: { min: 35, max: 180 },
  weightLb: { min: 77, max: 400 },
  gramsPerKg: { min: 7, max: 12, step: 0.5 },
} as const;

export interface CarbLoadingQueryState {
  weightUnit: CarbWeightUnit;
  weightText: string;
  racePreset: CarbRacePresetId;
  days: CarbLoadingDays;
  gramsPerKg: number;
}

export function createDefaultCarbLoadingState(): CarbLoadingQueryState {
  return {
    weightUnit: "kg",
    weightText: "70",
    racePreset: "marathon",
    days: 2,
    gramsPerKg: 10,
  };
}

export function getCarbRacePreset(id: CarbRacePresetId): CarbRacePresetSpec {
  return (
    CARB_RACE_PRESETS.find((preset) => preset.id === id) ??
    CARB_RACE_PRESETS[1]
  );
}

export function weightToKg(value: number, unit: CarbWeightUnit): number {
  return unit === "kg" ? value : value * LB_TO_KG;
}

export function kgToWeight(kg: number, unit: CarbWeightUnit): number {
  return unit === "kg" ? kg : kg * KG_TO_LB;
}

export function convertCarbWeight(
  value: number,
  from: CarbWeightUnit,
  to: CarbWeightUnit,
): number {
  if (from === to) return value;
  const converted = from === "kg" ? value * KG_TO_LB : value * LB_TO_KG;
  return Math.round(converted * 10) / 10;
}

export function parseBoundedDecimal(
  raw: string,
  bounds: { min: number; max: number },
): { ok: true; value: number } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d*(?:\.\d+)?$/.test(trimmed)) return { ok: false };
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < bounds.min || value > bounds.max) {
    return { ok: false };
  }
  return { ok: true, value };
}

export function clampGramsPerKg(value: number): number {
  const clamped = Math.min(
    CARB_LOADING_LIMITS.gramsPerKg.max,
    Math.max(CARB_LOADING_LIMITS.gramsPerKg.min, value),
  );
  return Math.round(clamped * 2) / 2;
}

export interface CarbMealAllocation {
  readonly id: CarbMealId;
  readonly percent: number;
  readonly grams: number;
  readonly kcal: number;
}

export interface CarbFoodEquivalentResult {
  readonly id: CarbFoodId;
  readonly carbsG: number;
  readonly carbsMaxG?: number;
  readonly dailyPctMin: number;
  readonly dailyPctMax?: number;
  readonly servingsForDailyTarget: number;
}

export interface CarbLoadingResult {
  readonly weightKg: number;
  readonly weightLb: number;
  readonly days: CarbLoadingDays;
  readonly gramsPerKg: number;
  readonly dailyCarbsG: number;
  readonly dailyCarbKcal: number;
  readonly totalProtocolCarbsG: number;
  readonly totalProtocolCarbKcal: number;
  readonly meals: readonly CarbMealAllocation[];
  readonly waterGainMinKg: number;
  readonly waterGainMaxKg: number;
  readonly waterGainMinLb: number;
  readonly waterGainMaxLb: number;
  readonly proteinMinG: number;
  readonly proteinMaxG: number;
  readonly fiberMaxG: number;
  readonly fatMaxG: number;
  readonly foods: readonly CarbFoodEquivalentResult[];
}

/**
 * Allocate integer meal grams using the largest-remainder method so the six
 * meal buckets strictly sum to dailyCarbsG for every valid input.
 */
export function allocateCarbMeals(
  dailyCarbsG: number,
): readonly CarbMealAllocation[] {
  const base = CARB_MEAL_WEIGHTS.map((meal, index) => {
    const exact = dailyCarbsG * meal.share;
    const floored = Math.floor(exact);
    return {
      index,
      id: meal.id,
      percent: meal.percent,
      share: meal.share,
      grams: floored,
      remainder: exact - floored,
    };
  });

  const floorSum = base.reduce((acc, item) => acc + item.grams, 0);
  let deficit = dailyCarbsG - floorSum;

  const order = [...base].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-9) {
      return b.remainder - a.remainder;
    }
    if (b.share !== a.share) return b.share - a.share;
    return a.index - b.index;
  });

  for (let i = 0; i < order.length && deficit > 0; i += 1) {
    order[i].grams += 1;
    deficit -= 1;
  }

  return base.map((item) => ({
    id: item.id,
    percent: item.percent,
    grams: item.grams,
    kcal: item.grams * CARB_KCAL_PER_GRAM,
  }));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculateCarbLoading(input: {
  weightKg: number;
  days: CarbLoadingDays;
  gramsPerKg: number;
}): CarbLoadingResult {
  const gramsPerKg = clampGramsPerKg(input.gramsPerKg);
  const weightKg = input.weightKg;
  const weightLb = weightKg * KG_TO_LB;
  const dailyCarbsG = Math.round(weightKg * gramsPerKg);
  const dailyCarbKcal = dailyCarbsG * CARB_KCAL_PER_GRAM;
  const totalProtocolCarbsG = dailyCarbsG * input.days;
  const totalProtocolCarbKcal = dailyCarbKcal * input.days;
  const meals = allocateCarbMeals(dailyCarbsG);

  const rawWaterMinKg = weightKg * WATER_GAIN_MIN_RATIO;
  const rawWaterMaxKg = weightKg * WATER_GAIN_MAX_RATIO;

  const foods: CarbFoodEquivalentResult[] = CARB_FOOD_EQUIVALENTS.map(
    (food) => {
      const dailyPctMin =
        dailyCarbsG > 0 ? Math.round((food.carbsG / dailyCarbsG) * 100) : 0;
      const dailyPctMax =
        food.carbsMaxG != null && dailyCarbsG > 0
          ? Math.round((food.carbsMaxG / dailyCarbsG) * 100)
          : undefined;
      const midpointG =
        food.carbsMaxG != null
          ? (food.carbsG + food.carbsMaxG) / 2
          : food.carbsG;
      return {
        id: food.id,
        carbsG: food.carbsG,
        ...(food.carbsMaxG != null ? { carbsMaxG: food.carbsMaxG } : {}),
        dailyPctMin,
        ...(dailyPctMax != null ? { dailyPctMax } : {}),
        servingsForDailyTarget: round1(dailyCarbsG / midpointG),
      };
    },
  );

  return {
    weightKg,
    weightLb,
    days: input.days,
    gramsPerKg,
    dailyCarbsG,
    dailyCarbKcal,
    totalProtocolCarbsG,
    totalProtocolCarbKcal,
    meals,
    waterGainMinKg: round1(rawWaterMinKg),
    waterGainMaxKg: round1(rawWaterMaxKg),
    waterGainMinLb: round1(rawWaterMinKg * KG_TO_LB),
    waterGainMaxLb: round1(rawWaterMaxKg * KG_TO_LB),
    proteinMinG: Math.round(weightKg * PROTEIN_MIN_G_PER_KG),
    proteinMaxG: Math.round(weightKg * PROTEIN_MAX_G_PER_KG),
    fiberMaxG: FIBER_MAX_G_PER_DAY,
    fatMaxG: FAT_MAX_G_PER_DAY,
    foods,
  };
}

export function serializeCarbLoadingQuery(
  state: CarbLoadingQueryState,
): string {
  const defaults = createDefaultCarbLoadingState();
  const params = new URLSearchParams();
  if (state.weightUnit !== defaults.weightUnit) {
    params.set("unit", state.weightUnit);
  }
  if (state.weightText !== defaults.weightText) {
    params.set("w", state.weightText);
  }
  if (state.racePreset !== defaults.racePreset) {
    params.set("race", state.racePreset);
  }
  if (state.days !== defaults.days) {
    params.set("days", String(state.days));
  }
  if (state.gramsPerKg !== defaults.gramsPerKg) {
    params.set("gkg", String(state.gramsPerKg));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export function parseCarbLoadingQuery(search: string): CarbLoadingQueryState {
  const defaults = createDefaultCarbLoadingState();
  const params = new URLSearchParams(search);

  const rawUnit = params.get("unit");
  const weightUnit: CarbWeightUnit =
    rawUnit === "lb" || rawUnit === "kg" ? rawUnit : defaults.weightUnit;

  const rawWeight = params.get("w");
  const bounds =
    weightUnit === "kg"
      ? CARB_LOADING_LIMITS.weightKg
      : CARB_LOADING_LIMITS.weightLb;
  const weightText =
    rawWeight && parseBoundedDecimal(rawWeight, bounds).ok
      ? rawWeight.trim()
      : weightUnit === "lb"
        ? String(convertCarbWeight(70, "kg", "lb"))
        : defaults.weightText;

  const rawRace = params.get("race") as CarbRacePresetId | null;
  const racePreset: CarbRacePresetId = CARB_RACE_PRESETS.some(
    (preset) => preset.id === rawRace,
  )
    ? (rawRace as CarbRacePresetId)
    : defaults.racePreset;

  const rawDays = Number(params.get("days"));
  const days: CarbLoadingDays =
    rawDays === 1 || rawDays === 2 || rawDays === 3 ? rawDays : defaults.days;

  const rawGkg = Number(params.get("gkg"));
  const gramsPerKg =
    Number.isFinite(rawGkg) &&
    rawGkg >= CARB_LOADING_LIMITS.gramsPerKg.min &&
    rawGkg <= CARB_LOADING_LIMITS.gramsPerKg.max
      ? clampGramsPerKg(rawGkg)
      : defaults.gramsPerKg;

  return {
    weightUnit,
    weightText,
    racePreset,
    days,
    gramsPerKg,
  };
}
