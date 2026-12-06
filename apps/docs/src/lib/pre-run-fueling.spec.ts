import { describe, expect, it } from "vitest";
import {
  PRE_RUN_FOOD_CHEAT_SHEET,
  PRE_RUN_TIMING_ROWS,
  calculatePreRunFueling,
} from "./pre-run-fueling";

describe("pre-run-fueling", () => {
  it("calculates ACSM/ISSN carb and fluid ranges for a 70 kg runner", () => {
    const oneToTwo = calculatePreRunFueling({
      weightKg: 70,
      runType: "long_run",
      window: "1_2h",
    });
    expect(oneToTwo.minCarbsG).toBe(70);
    expect(oneToTwo.maxCarbsG).toBe(140);
    expect(oneToTwo.hydrationMinMl).toBe(350);
    expect(oneToTwo.hydrationMaxMl).toBe(490);
    expect(oneToTwo.foodCombos).toHaveLength(3);

    const quick = calculatePreRunFueling({
      weightKg: 70,
      runType: "tempo_5k_10k",
      window: "15_30m",
    });
    expect(quick.minCarbsG).toBe(20);
    expect(quick.maxCarbsG).toBe(35);
  });

  it("exposes 3 timing windows and 12 classic pre-run foods", () => {
    expect(PRE_RUN_TIMING_ROWS).toHaveLength(3);
    expect(PRE_RUN_FOOD_CHEAT_SHEET).toHaveLength(12);
  });
});
