import { kgToLbs, RESTING_VO2_ML_KG_MIN } from "./calorie-calculator.ts";

// 2024 Adult Compendium, Water Activities. The triathlon preset is a
// separate estimate, not activity 18285 (a 5 km open-water swim).
export const SWIM_MET = {
  freestyle_moderate: 5.8,
  freestyle_vigorous: 9.8,
  freestyle_sprint: 10.5,
  breaststroke_rec: 5.3,
  breaststroke_train: 10.3,
  backstroke_rec: 4.8,
  backstroke_train: 9.5,
  butterfly: 13.8,
  sidestroke: 7,
  leisure_general: 6,
  open_water_triathlon: 8.5,
} as const;

export type Stroke = keyof typeof SWIM_MET;
export const POOL_METERS = { "25m": 25, "25yd": 22.86, "50m": 50 } as const;
export type Pool = keyof typeof POOL_METERS;
export const SWIM_LIMITS = {
  kg: [30, 250],
  lbs: [kgToLbs(30), kgToLbs(250)],
  minutes: [1, 480],
  meters: [25, 20000],
  paceSeconds: [50, 360],
} as const;
export const CHART_WEIGHTS = [60, 70, 80, 95] as const;
export const CHART_STROKES = [
  "freestyle_moderate",
  "freestyle_vigorous",
  "breaststroke_rec",
  "backstroke_rec",
  "butterfly",
  "leisure_general",
] as const satisfies readonly Stroke[];

export function poolLimits(pool: Pool, lengths: boolean) {
  const [min, max] = SWIM_LIMITS.meters;
  if (lengths) {
    return [
      Math.ceil(min / POOL_METERS[pool]),
      Math.floor(max / POOL_METERS[pool]),
    ] as const;
  }
  return pool === "25yd"
    ? ([min / 0.9144, max / 0.9144] as const)
    : SWIM_LIMITS.meters;
}

export function swimCalories(
  stroke: Stroke,
  weightKg: number,
  durationMin: number,
) {
  const met = SWIM_MET[stroke];
  const kcalPerMin = (met * RESTING_VO2_ML_KG_MIN * weightKg) / 200;
  return {
    met,
    durationMin,
    kcalGross: kcalPerMin * durationMin,
    kcalNet:
      ((Math.max(0, met - 1) * RESTING_VO2_ML_KG_MIN * weightKg) / 200) *
      durationMin,
    kcalPerMin,
    kcalPerHour: kcalPerMin * 60,
  };
}

export function poolSwim(
  stroke: Stroke,
  weightKg: number,
  pool: Pool,
  quantity: { lengths: number } | { distance: number },
  paceSeconds: number,
) {
  const unitsPerLength = pool === "25yd" ? 25 : POOL_METERS[pool];
  const distance =
    "lengths" in quantity
      ? quantity.lengths * unitsPerLength
      : quantity.distance;
  const lengths = distance / unitsPerLength;
  const hundreds = distance / 100;
  const result = swimCalories(stroke, weightKg, (hundreds * paceSeconds) / 60);
  return {
    ...result,
    lengths,
    distance,
    totalMeters: lengths * POOL_METERS[pool],
    kcalPer100: result.kcalGross / hundreds,
    kcalPerLength: result.kcalGross / lengths,
  };
}
