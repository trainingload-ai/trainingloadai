import { describe, expect, it } from "vitest";
import {
  FL_OZ_TO_ML,
  LB_TO_KG,
  calculateSweatRate,
  classifyDehydrationTier,
  convertSweatVolume,
  convertSweatWeight,
  createDefaultSweatRateState,
  parseSweatRateQuery,
  serializeSweatRateQuery,
  volumeToMl,
  weightToKg,
} from "./sweat-rate";

describe("sweat-rate math engine", () => {
  it("computes exact default 70.0 -> 68.8 kg, 60 min, 300 ml fluid, 900 mg/L sodium truth values", () => {
    const result = calculateSweatRate({
      preWeightKg: 70.0,
      postWeightKg: 68.8,
      durationMinutes: 60,
      fluidIntakeMl: 300,
      urineOutputMl: 0,
      sodiumConcentrationMgL: 900,
    });

    expect(result.isOverHydrated).toBe(false);
    expect(result.bodyMassLossKg).toBe(1.2);
    expect(result.totalSweatLossL).toBe(1.5);
    expect(result.sweatRateLPerHr).toBe(1.5);
    expect(result.sweatRateOzPerHr).toBeCloseTo(50.7, 1);
    expect(result.dehydrationPct).toBe(1.71);
    expect(result.dehydrationTier).toBe("mild");

    // 60% of 1500 = 900 ml/hr (cap), 80% of 1500 = 1200 -> capped at 1000 ml/hr
    expect(result.targetFluidMinMlHr).toBe(900);
    expect(result.targetFluidMaxMlHr).toBe(1000);
    expect(result.hitsGastricCap).toBe(true);
    expect(result.per20MinMinMl).toBe(300);
    expect(result.per20MinMaxMl).toBe(333);

    // Sodium: 1.5 L/hr * 900 mg/L = 1350 mg/hr; 50-75% = 675 - 1015 mg/hr
    expect(result.sodiumLossMgHr).toBe(1350);
    expect(result.targetSodiumMinMgHr).toBe(675);
    expect(result.targetSodiumMaxMgHr).toBe(1015);
  });

  it("subtracts urine output and avoids gastric cap for moderate sweat rates", () => {
    const result = calculateSweatRate({
      preWeightKg: 65,
      postWeightKg: 64.4,
      durationMinutes: 60,
      fluidIntakeMl: 500,
      urineOutputMl: 300,
      sodiumConcentrationMgL: 1200,
    });

    // 0.6 + 0.5 - 0.3 = 0.80 L/hr
    expect(result.totalSweatLossL).toBe(0.8);
    expect(result.sweatRateLPerHr).toBe(0.8);
    expect(result.dehydrationPct).toBe(0.92);
    expect(result.dehydrationTier).toBe("optimal");
    expect(result.hitsGastricCap).toBe(false);
    expect(result.targetFluidMinMlHr).toBe(480);
    expect(result.targetFluidMaxMlHr).toBe(640);
    expect(result.per20MinMinMl).toBe(160);
    expect(result.per20MinMaxMl).toBe(213);
    expect(result.sodiumLossMgHr).toBe(960);
    expect(result.targetSodiumMinMgHr).toBe(480);
    expect(result.targetSodiumMaxMgHr).toBe(720);
  });

  it("flags over-hydration / hyponatremia guard cleanly when post weight > pre weight or net sweat <= 0", () => {
    const gainedWeight = calculateSweatRate({
      preWeightKg: 70,
      postWeightKg: 70.4,
      durationMinutes: 60,
      fluidIntakeMl: 800,
      urineOutputMl: 0,
      sodiumConcentrationMgL: 900,
    });

    expect(gainedWeight.isOverHydrated).toBe(true);
    expect(gainedWeight.dehydrationTier).toBe("overhydrated");
    expect(gainedWeight.sweatRateLPerHr).toBe(0);
    expect(gainedWeight.targetFluidMinMlHr).toBe(0);
    expect(gainedWeight.targetFluidMaxMlHr).toBe(0);
    expect(gainedWeight.sodiumLossMgHr).toBe(0);

    const negativeNet = calculateSweatRate({
      preWeightKg: 70,
      postWeightKg: 69.9,
      durationMinutes: 60,
      fluidIntakeMl: 100,
      urineOutputMl: 400,
      sodiumConcentrationMgL: 900,
    });
    expect(negativeNet.isOverHydrated).toBe(true);
    expect(negativeNet.totalSweatLossL).toBe(0);
  });

  it("classifies all 4 dehydration risk tiers accurately", () => {
    expect(classifyDehydrationTier(0.8, false)).toBe("optimal");
    expect(classifyDehydrationTier(1.5, false)).toBe("mild");
    expect(classifyDehydrationTier(2.5, false)).toBe("decline");
    expect(classifyDehydrationTier(3.4, false)).toBe("high");
    expect(classifyDehydrationTier(-0.3, true)).toBe("overhydrated");
  });

  it("converts metric <-> imperial units accurately and round-trips query state", () => {
    expect(weightToKg(154, "imperial")).toBeCloseTo(154 * LB_TO_KG, 6);
    expect(volumeToMl(16, "imperial")).toBeCloseTo(16 * FL_OZ_TO_ML, 4);
    expect(convertSweatWeight(70, "metric", "imperial")).toBe(154.3);
    expect(convertSweatVolume(300, "metric", "imperial")).toBe(10.1);
    expect(convertSweatVolume(10.1, "imperial", "metric")).toBe(299);

    expect(serializeSweatRateQuery(createDefaultSweatRateState())).toBe("");
    const custom = {
      unitSystem: "imperial" as const,
      preWeightText: "155",
      postWeightText: "152.5",
      hoursText: "1",
      minutesText: "30",
      fluidIntakeText: "20",
      urineOutputText: "10",
      sodiumPreset: "very_salty" as const,
    };
    expect(parseSweatRateQuery(serializeSweatRateQuery(custom))).toEqual(
      custom,
    );
  });
});
