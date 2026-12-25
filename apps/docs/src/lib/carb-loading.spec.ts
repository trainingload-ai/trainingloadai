import { describe, expect, it } from "vitest";
import {
  CARB_RACE_PRESETS,
  LB_TO_KG,
  allocateCarbMeals,
  calculateCarbLoading,
  clampGramsPerKg,
  convertCarbWeight,
  createDefaultCarbLoadingState,
  parseCarbLoadingQuery,
  serializeCarbLoadingQuery,
  weightToKg,
} from "./carb-loading";

describe("carb-loading math engine", () => {
  it("computes exact default marathon 2-day 70 kg × 10 g/kg values", () => {
    const result = calculateCarbLoading({
      weightKg: 70,
      days: 2,
      gramsPerKg: 10,
    });

    expect(result.dailyCarbsG).toBe(700);
    expect(result.dailyCarbKcal).toBe(2800);
    expect(result.totalProtocolCarbsG).toBe(1400);
    expect(result.totalProtocolCarbKcal).toBe(5600);
    expect(result.waterGainMinKg).toBe(1.1);
    expect(result.waterGainMaxKg).toBe(1.8);
    expect(result.proteinMinG).toBe(84);
    expect(result.proteinMaxG).toBe(105);
    expect(result.fiberMaxG).toBe(20);
    expect(result.fatMaxG).toBe(50);

    expect(result.meals.map((meal) => meal.grams)).toEqual([
      154, 84, 168, 98, 154, 42,
    ]);
    expect(result.meals.reduce((sum, meal) => sum + meal.grams, 0)).toBe(700);
  });

  it("strictly conserves 6-meal sum === dailyCarbsG across edge weights and intensities", () => {
    const weights = [41.3, 53.7, 61.2, 67.8, 70, 73.5, 84.9, 99.1, 137.4];
    const intensities = [7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12];

    for (const weightKg of weights) {
      for (const gramsPerKg of intensities) {
        const result = calculateCarbLoading({
          weightKg,
          days: 2,
          gramsPerKg,
        });
        const sum = result.meals.reduce((acc, meal) => acc + meal.grams, 0);
        expect(sum).toBe(result.dailyCarbsG);
        expect(result.meals).toHaveLength(6);
      }
    }

    for (let daily = 250; daily <= 300; daily += 1) {
      const meals = allocateCarbMeals(daily);
      expect(meals.reduce((acc, meal) => acc + meal.grams, 0)).toBe(daily);
    }
  });

  it("converts kg <-> lbs with exact 0.45359237 factor and computes dynamic food percentages", () => {
    expect(weightToKg(154, "lb")).toBeCloseTo(154 * LB_TO_KG, 6);
    expect(convertCarbWeight(70, "kg", "lb")).toBe(154.3);
    expect(convertCarbWeight(154.3, "lb", "kg")).toBe(70);

    const result = calculateCarbLoading({
      weightKg: 70,
      days: 3,
      gramsPerKg: 11,
    });
    expect(result.dailyCarbsG).toBe(770);
    expect(result.totalProtocolCarbsG).toBe(2310);

    const rice = result.foods.find((item) => item.id === "white_rice");
    expect(rice?.carbsG).toBe(45);
    expect(rice?.dailyPctMin).toBe(Math.round((45 / 770) * 100));

    const gel = result.foods.find((item) => item.id === "energy_gel");
    expect(gel?.carbsG).toBe(25);
    expect(gel?.carbsMaxG).toBe(80);
    expect(gel?.dailyPctMin).toBe(Math.round((25 / 770) * 100));
    expect(gel?.dailyPctMax).toBe(Math.round((80 / 770) * 100));
  });

  it("clamps g/kg to [7, 12] in 0.5 steps and round-trips URL query params", () => {
    expect(clampGramsPerKg(5)).toBe(7);
    expect(clampGramsPerKg(14)).toBe(12);
    expect(clampGramsPerKg(9.3)).toBe(9.5);

    expect(CARB_RACE_PRESETS.map((p) => [p.id, p.defaultDays, p.defaultGramsPerKg])).toEqual([
      ["half_marathon", 1, 8],
      ["marathon", 2, 10],
      ["half_ironman", 2, 10],
      ["ironman_ultra", 3, 11],
    ]);

    expect(serializeCarbLoadingQuery(createDefaultCarbLoadingState())).toBe("");

    const custom = {
      weightUnit: "lb" as const,
      weightText: "160",
      racePreset: "ironman_ultra" as const,
      days: 3 as const,
      gramsPerKg: 11.5,
    };
    expect(parseCarbLoadingQuery(serializeCarbLoadingQuery(custom))).toEqual(
      custom,
    );
  });
});
