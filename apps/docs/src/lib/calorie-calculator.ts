/**
 * Shared endurance calorie & fueling calculation primitives.
 *
 * Pure numeric constants, types, unit conversions, Compendium MET formulas,
 * and carbohydrate fueling calculations shared across calorie calculators.
 */

export const KG_PER_LB = 0.45359237;
export const KM_PER_MILE = 1.609344;
export const KJ_PER_KCAL = 4.184;
export const KCAL_PER_GRAM_CARB = 4;
export const GRAMS_CARB_PER_GEL = 25;

export type WeightUnit = "lbs" | "kg";
export type SpeedUnit = "mph" | "kmh";
export type FuelingTier = "short" | "standard" | "extended" | "ultra";

export function lbsToKg(lbs: number): number {
  return lbs * KG_PER_LB;
}

export function kgToLbs(kg: number): number {
  return kg / KG_PER_LB;
}

export function mphToKmh(mph: number): number {
  return mph * KM_PER_MILE;
}

export function kmhToMph(kmh: number): number {
  return kmh / KM_PER_MILE;
}

export function weightToKg(weight: number, unit: WeightUnit): number {
  return unit === "lbs" ? lbsToKg(weight) : weight;
}

export function speedToMph(speed: number, unit: SpeedUnit): number {
  return unit === "kmh" ? kmhToMph(speed) : speed;
}

/**
 * Total (gross) energy expenditure using the Compendium of Physical Activities formula:
 * gross_kcal = MET * weight_kg * (duration_min / 60)
 */
export function grossCaloriesFromMet(
  met: number,
  weightKg: number,
  durationMin: number,
): number {
  if (met <= 0 || weightKg <= 0 || durationMin <= 0) return 0;
  return met * weightKg * (durationMin / 60);
}

/**
 * Net energy expenditure above resting metabolic rate (1.0 MET):
 * net_kcal = max(0, MET - 1.0) * weight_kg * (duration_min / 60)
 */
export function netCaloriesFromMet(
  met: number,
  weightKg: number,
  durationMin: number,
): number {
  if (met <= 1 || weightKg <= 0 || durationMin <= 0) return 0;
  return (met - 1.0) * weightKg * (durationMin / 60);
}

/**
 * Hourly gross energy expenditure in kcal/hour.
 */
export function caloriesPerHourFromMet(met: number, weightKg: number): number {
  return grossCaloriesFromMet(met, weightKg, 60);
}

export type FuelingEstimate = {
  /** Estimated carbohydrate oxidation fraction of total energy (0..1). */
  carbFraction: number;
  /** Estimated grams of carbohydrate burned during the session. */
  carbsBurnedGrams: number;
  /** Duration-based fueling tier key for UI copy lookup. */
  fuelingTier: FuelingTier;
  /** Suggested on-bike carbohydrate intake rate (g/hr) for this duration. */
  recommendedIntakeGramsPerHour: number;
  /** Suggested total on-bike carbohydrate intake (g) across the session. */
  recommendedIntakeTotalGrams: number;
  /** Suggested number of 25 g energy gels (rounded to nearest 0.5, 0 if < 45 min). */
  recommendedGels: number;
};

/**
 * Estimate carbohydrate contribution fraction by exercise intensity (MET).
 * Higher relative intensity shifts substrate oxidation from fat toward glycogen.
 */
export function estimateCarbFractionByMet(met: number): number {
  if (met < 6.0) return 0.4;
  if (met < 8.5) return 0.55;
  if (met < 11.5) return 0.7;
  return 0.82;
}

/**
 * Estimate carbohydrate contribution fraction from average cycling power (Watts).
 */
export function estimateCarbFractionByWatts(avgWatts: number): number {
  if (avgWatts < 140) return 0.45;
  if (avgWatts < 200) return 0.58;
  if (avgWatts < 260) return 0.7;
  return 0.82;
}

/**
 * Translate gross calorie burn and duration into estimated carbs burned
 * plus duration-based endurance fueling targets.
 */
export function estimateCarbFueling({
  grossKcal,
  durationMin,
  carbFraction,
}: {
  grossKcal: number;
  durationMin: number;
  carbFraction: number;
}): FuelingEstimate {
  const safeKcal = Math.max(0, grossKcal);
  const safeDurationMin = Math.max(0, durationMin);
  const clampedFraction = Math.min(0.95, Math.max(0.2, carbFraction));
  const carbsBurnedGrams = Math.round(
    (safeKcal * clampedFraction) / KCAL_PER_GRAM_CARB,
  );
  const durationHours = safeDurationMin / 60;

  if (safeDurationMin < 45) {
    return {
      carbFraction: clampedFraction,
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
  } else if (safeDurationMin >= 75) {
    fuelingTier = "extended";
    recommendedIntakeGramsPerHour = 60;
  }

  const recommendedIntakeTotalGrams = Math.round(
    recommendedIntakeGramsPerHour * durationHours,
  );
  const recommendedGels = Math.max(
    1,
    Math.round((recommendedIntakeTotalGrams / GRAMS_CARB_PER_GEL) * 2) / 2,
  );

  return {
    carbFraction: clampedFraction,
    carbsBurnedGrams,
    fuelingTier,
    recommendedIntakeGramsPerHour,
    recommendedIntakeTotalGrams,
    recommendedGels,
  };
}
