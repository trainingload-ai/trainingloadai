export const WHAT_TO_EAT_BEFORE_RUNNING_PATH =
  "/blog/what-to-eat-before-running";
export const WHAT_TO_EAT_BEFORE_RUNNING_IMAGE =
  "/images/charts/what-to-eat-before-running-timing-chart.png";

export type FuelingRunType = "easy" | "tempo_5k_10k" | "long_run" | "marathon";
export type FuelingWindow = "15_30m" | "1_2h" | "3_4h";

export type FoodComboSuggestion = {
  title: string;
  carbsLabel: string;
  note: string;
};

export type PreRunFuelingResult = {
  weightKg: number;
  minCarbsG: number;
  maxCarbsG: number;
  targetCarbsG: number;
  gPerKgRange: string;
  hydrationMinMl: number;
  hydrationMaxMl: number;
  hydrationTiming: string;
  digestibilityNote: string;
  foodCombos: readonly FoodComboSuggestion[];
};

const LBS_PER_KG = 2.2046226218;

export function lbsToKg(lbs: number): number {
  return lbs / LBS_PER_KG;
}

const CARB_COEFFICIENTS: Record<
  FuelingWindow,
  Record<FuelingRunType, { min: number; max: number; target: number }>
> = {
  "3_4h": {
    easy: { min: 1.5, max: 2.5, target: 2.0 },
    tempo_5k_10k: { min: 2.0, max: 3.0, target: 2.5 },
    long_run: { min: 3.0, max: 4.0, target: 3.5 },
    marathon: { min: 3.0, max: 4.0, target: 3.5 },
  },
  "1_2h": {
    easy: { min: 0.8, max: 1.2, target: 1.0 },
    tempo_5k_10k: { min: 1.0, max: 1.8, target: 1.4 },
    long_run: { min: 1.0, max: 2.0, target: 1.5 },
    marathon: { min: 1.2, max: 2.0, target: 1.6 },
  },
  "15_30m": {
    easy: { min: 0.25, max: 0.4, target: 0.3 },
    tempo_5k_10k: { min: 0.3, max: 0.5, target: 0.4 },
    long_run: { min: 0.35, max: 0.5, target: 0.45 },
    marathon: { min: 0.35, max: 0.5, target: 0.45 },
  },
};

const FOOD_COMBOS_BY_WINDOW: Record<
  FuelingWindow,
  readonly FoodComboSuggestion[]
> = {
  "3_4h": [
    {
      title: "Oatmeal + 1 Banana + Honey + Small Yogurt",
      carbsLabel: "~85–110 g carbs",
      note: "Balanced slow-and-fast carbs with light protein",
    },
    {
      title: "Plain Bagel + Jam + 1 Cup Orange Juice",
      carbsLabel: "~95–115 g carbs",
      note: "Low-fiber race morning classic that digests cleanly",
    },
    {
      title: "White Rice Bowl + 2 Eggs + Soy Sauce + Banana",
      carbsLabel: "~90–105 g carbs",
      note: "Gentle on sensitive stomachs before long runs",
    },
  ],
  "1_2h": [
    {
      title: "Oatmeal + 1 Banana + Honey",
      carbsLabel: "~70–85 g carbs",
      note: "Steady blood glucose for 60–90+ minute efforts",
    },
    {
      title: "2 Slices White Toast + Honey + Thin Peanut Butter",
      carbsLabel: "~55–70 g carbs",
      note: "Keep peanut butter to 1 tbsp to avoid slow gastric emptying",
    },
    {
      title: "Plain Bagel + Jam or Applesauce Pouch",
      carbsLabel: "~65–80 g carbs",
      note: "Low fat, low fiber, easy to pair with 500 ml water",
    },
  ],
  "15_30m": [
    {
      title: "1 Medium Banana (or Half Banana)",
      carbsLabel: "~15–27 g carbs",
      note: "Fast-absorbing simple carbs with potassium",
    },
    {
      title: "1 Energy Gel or 3–4 Medjool Dates",
      carbsLabel: "~22–30 g carbs",
      note: "Zero fat and minimal volume right before the start",
    },
    {
      title: "2 Plain Rice Cakes + Honey or Sports Drink",
      carbsLabel: "~25–35 g carbs",
      note: "Ideal for early morning runs with no time to cook",
    },
  ],
};

function round5(value: number): number {
  return Math.max(10, Math.round(value / 5) * 5);
}

/**
 * Compute pre-run carbohydrate and fluid targets based on ACSM / ISSN endurance
 * nutrition guidelines.
 */
export function calculatePreRunFueling({
  weightKg,
  runType,
  window,
}: {
  weightKg: number;
  runType: FuelingRunType;
  window: FuelingWindow;
}): PreRunFuelingResult {
  const safeWeight = Math.max(35, Math.min(180, weightKg));
  const coeff = CARB_COEFFICIENTS[window][runType];
  const minCarbsG = round5(safeWeight * coeff.min);
  const maxCarbsG = Math.max(minCarbsG + 5, round5(safeWeight * coeff.max));
  const targetCarbsG = round5(safeWeight * coeff.target);

  // ACSM pre-exercise hydration: 5–7 ml/kg 2–4 hours before exercise
  const hydrationMinMl = Math.round((safeWeight * 5) / 10) * 10;
  const hydrationMaxMl = Math.round((safeWeight * 7) / 10) * 10;

  const digestibilityNote =
    window === "3_4h"
      ? "Full pre-run meal: prioritize high carbs, moderate lean protein (15–20 g), and low-to-moderate fat and fiber."
      : window === "1_2h"
        ? "Medium snack: emphasize easily digested starches and fruit; keep fat and fiber low so food clears before start."
        : "Top-off fuel only: stick to simple, low-fiber, zero-fat carbohydrates (liquids, gels, banana, or dates).";

  const hydrationTiming =
    window === "15_30m"
      ? `Sip 150–250 ml now (target ${hydrationMinMl}–${hydrationMaxMl} ml over the 2–4 hours pre-run).`
      : `Drink ${hydrationMinMl}–${hydrationMaxMl} ml (5–7 ml/kg) steadily over the 2–4 hours before running.`;

  return {
    weightKg: safeWeight,
    minCarbsG,
    maxCarbsG,
    targetCarbsG,
    gPerKgRange: `${coeff.min.toFixed(1)}–${coeff.max.toFixed(1)} g/kg`,
    hydrationMinMl,
    hydrationMaxMl,
    hydrationTiming,
    digestibilityNote,
    foodCombos: FOOD_COMBOS_BY_WINDOW[window],
  };
}

export const PRE_RUN_TIMING_ROWS = [
  {
    window: "3–4 Hours Before",
    carbTarget: "3.0–4.0 g/kg (long / race)\n1.5–2.5 g/kg (easy)",
    guidelines: "Full meal · Moderate lean protein · Low-to-moderate fat & fiber",
    bestFoods: "Oatmeal + banana + honey; bagel + eggs; white rice + lean protein",
    avoid: "Heavy fried foods, large salads, spicy curries, high-bran cereals",
  },
  {
    window: "1–2 Hours Before",
    carbTarget: "1.0–2.0 g/kg",
    guidelines: "Carb-focused snack · Minimal fat & fiber · Easy digestion",
    bestFoods: "White toast + honey + thin peanut butter; plain bagel + jam; banana + granola bar",
    avoid: "Large dairy smoothies, high-fat pastries, beans, raw cruciferous veggies",
  },
  {
    window: "15–30 Minutes Before",
    carbTarget: "0.3–0.5 g/kg (~20–35 g)",
    guidelines: "Simple carbs only · Near-zero fat, protein & fiber",
    bestFoods: "Half or whole banana; energy gel; 2–3 dates; sports drink; applesauce pouch",
    avoid: "Peanut butter, nuts, cheese, protein shakes, high-fiber fruit skins",
  },
] as const;

export const PRE_RUN_FOOD_CHEAT_SHEET = [
  { food: "Banana (1 medium)", carbs: "27 g", bestWindow: "15–60 min before" },
  { food: "White Toast + 1 tbsp Honey (2 slices)", carbs: "45 g", bestWindow: "1–2 hours before" },
  { food: "Plain Bagel (1 medium)", carbs: "55 g", bestWindow: "1.5–3 hours before" },
  { food: "Rolled Oats (1/2 cup dry, cooked)", carbs: "27 g", bestWindow: "2–3 hours before" },
  { food: "Plain Rice Cakes + Honey (2 cakes)", carbs: "30 g", bestWindow: "30–60 min before" },
  { food: "Energy Gel (1 packet)", carbs: "22–30 g", bestWindow: "15–20 min before" },
  { food: "Medjool Dates (3 dates)", carbs: "54 g", bestWindow: "30–60 min before" },
  { food: "Applesauce Pouch (1 pouch)", carbs: "15–20 g", bestWindow: "15–45 min before" },
  { food: "White Toast + 1 tbsp Peanut Butter", carbs: "30 g", bestWindow: "1.5–2 hours before" },
  { food: "Cooked White Rice (1 cup)", carbs: "45 g", bestWindow: "2–4 hours before" },
  { food: "Sports Drink (500 ml / 16 oz)", carbs: "30 g", bestWindow: "15–45 min before" },
  { food: "Pretzels (1 oz / ~20 twists)", carbs: "23 g", bestWindow: "30–60 min before" },
] as const;
