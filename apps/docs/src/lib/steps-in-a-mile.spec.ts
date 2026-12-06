import { describe, expect, it } from "vitest";
import {
  calculateStepsPerMileByHeight,
  calculateStepsPerMileByPaceCadence,
  stepsInAMileTables,
} from "./steps-in-a-mile";
import { feetInchesToCm } from "./steps-to-miles";

describe("steps-in-a-mile", () => {
  it("estimates ~2,475 steps/mile for a 5'2\" woman walking", () => {
    const heightCm = feetInchesToCm(5, 2); // 157.48 cm
    const result = calculateStepsPerMileByHeight({
      heightCm,
      mode: "average_walk",
      sex: "female",
    });

    expect(result.stepsPerMile).toBeGreaterThanOrEqual(2460);
    expect(result.stepsPerMile).toBeLessThanOrEqual(2490);
    expect(result.stepsPerKm).toBeGreaterThan(1500);
  });

  it("cross-checks pace times cadence directly", () => {
    const res = calculateStepsPerMileByPaceCadence({
      paceMinutesPerMile: 10,
      cadenceSpm: 170,
    });
    expect(res.stepsPerMile).toBe(1700);
    expect(res.stepsPerKm).toBe(Math.round(1700 / 1.609344));
  });

  it("builds complete SSR reference tables", () => {
    const tables = stepsInAMileTables();
    expect(tables.heights).toHaveLength(11);
    expect(tables.paces).toHaveLength(9);
    expect(tables.distances).toHaveLength(9);
    // Faster running takes fewer steps per mile than slow walking
    expect(tables.paces.at(-1)!.stepsPerMile).toBeLessThan(
      tables.paces[0].stepsPerMile,
    );
  });
});
