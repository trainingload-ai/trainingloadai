import { describe, expect, it } from "vitest";
import {
  poolLimits,
  poolSwim,
  swimCalories,
  SWIM_MET,
} from "./swimming-calories";

describe("swimming energy estimates", () => {
  it("keeps the 2024 water activity values and separate triathlon estimate", () => {
    expect(SWIM_MET).toEqual({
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
    });
  });
  it("only rounds the calories for display", () => {
    const result = swimCalories("freestyle_moderate", 70, 45);
    expect(result.kcalGross).toBeCloseTo(319.725, 6);
    expect(result.kcalNet).toBeCloseTo(264.6, 6);
    expect(result.kcalPerHour).toBeCloseTo(426.3, 6);
    expect(result.kcalPerMin).toBeCloseTo(7.105, 6);
  });
  it("agrees across equivalent distance and length inputs", () => {
    const swim = poolSwim(
      "freestyle_moderate",
      70,
      "25m",
      { lengths: 60 },
      120,
    );
    expect(swim).toEqual(
      poolSwim("freestyle_moderate", 70, "25m", { distance: 1500 }, 120),
    );
    expect(swim.durationMin).toBe(30);
    expect(swim.kcalGross).toBeCloseTo(213.15);
    expect(swim.kcalNet).toBeCloseTo(176.4);
    expect(swim.kcalPer100).toBeCloseTo(14.21);
    expect(swim.kcalPerLength).toBeCloseTo(3.5525, 4);
    const long = poolSwim(
      "freestyle_moderate",
      70,
      "50m",
      { lengths: 30 },
      120,
    );
    expect(long.kcalGross).toEqual(swim.kcalGross);
    expect(long.kcalPerLength).toEqual(2 * swim.kcalPerLength);
  });
  it("uses yards for pace and distance in a 25 yd pool", () => {
    const swim = poolSwim("butterfly", 80, "25yd", { lengths: 40 }, 90);
    expect(swim.durationMin).toBe(15);
    expect(swim.totalMeters).toBeCloseTo(914.4);
    expect(swim.kcalGross).toBeCloseTo(289.8);
    expect(swim.kcalPerLength).toBeCloseTo(7.245, 3);
    expect(poolLimits("25yd", true)).toEqual([2, 874]);
    expect(poolLimits("25m", true)).toEqual([1, 800]);
    expect(poolLimits("50m", true)).toEqual([1, 400]);
  });
});
