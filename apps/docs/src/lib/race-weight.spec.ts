import { describe, expect, it } from "vitest";
import {
  PACE_GAIN_SEC_PER_KM_PER_KG,
  calculateRaceWeight,
  cmToFeetInches,
  createDefaultRaceWeightState,
  feetInchesToCm,
  formatDeltaDuration,
  formatRaceClock,
  parseRaceClock,
  parseRaceWeightQuery,
  serializeRaceWeightQuery,
} from "./race-weight";

describe("race-weight math engine", () => {
  it("computes Stillman default male runner range (175 cm, 72 kg) and marathon pace impact", () => {
    const result = calculateRaceWeight({
      sex: "male",
      sport: "running",
      heightCm: 175,
      currentWeightKg: 72,
      bodyFatPct: null,
      raceDistance: "marathon",
      finishTimeSec: parseRaceClock("3:45:00"),
    });

    expect(result.mode).toBe("stillman");
    expect(result.floorKg).toBeCloseTo(18.5 * 1.75 * 1.75, 4);
    expect(result.targetMinKg).toBeCloseTo(63.07, 1);
    expect(result.targetMaxKg).toBeCloseTo(67.97, 1);
    expect(result.isAtOrBelowFloor).toBe(false);
    expect(result.paceImpact).not.toBeNull();
    // deltaToMidKg ≈ 6.48 kg exceeds 8% of 72 kg (= 5.76 kg), so 8% cap activates
    expect(result.paceImpact?.wasCappedByEightPercent).toBe(true);
    expect(result.paceImpact?.effectiveLossKg).toBeCloseTo(72 * 0.08, 4);
    expect(result.paceImpact?.secPerKmGain).toBeCloseTo(
      72 * 0.08 * PACE_GAIN_SEC_PER_KM_PER_KG,
      4,
    );
  });

  it("computes exact LBM mode when body fat % is supplied and honors 4 kg marathon ~7m 42s example", () => {
    const lbm = calculateRaceWeight({
      sex: "male",
      sport: "running",
      heightCm: 175,
      currentWeightKg: 72,
      bodyFatPct: 15,
      raceDistance: "marathon",
      finishTimeSec: parseRaceClock("3:45:00"),
    });

    expect(lbm.mode).toBe("lbm");
    expect(lbm.leanMassKg).toBeCloseTo(61.2, 4);
    expect(lbm.targetMinKg).toBeCloseTo(61.2 / 0.94, 2);
    expect(lbm.targetMaxKg).toBeCloseTo(61.2 / 0.89, 2);
    expect(lbm.isAtOrBelowFloor).toBe(false);

    // Check 4 kg drop marathon math: 4 * 2.74 * 42.195 ≈ 462.46s ≈ 7m 42s
    const fourKgExample = calculateRaceWeight({
      sex: "male",
      sport: "running",
      heightCm: 175,
      currentWeightKg: 72,
      bodyFatPct: 14,
      raceDistance: "marathon",
      finishTimeSec: parseRaceClock("3:45:00"),
    });
    expect(fourKgExample.paceImpact?.wasCappedByEightPercent).toBe(false);
    expect(formatDeltaDuration(4 * 2.74 * 42.195)).toBe("7m 42s");
  });

  it("applies +5% sport multiplier for cycling and triathlon in Stillman mode and higher BF ranges", () => {
    const run = calculateRaceWeight({
      sex: "female",
      sport: "running",
      heightCm: 165,
      currentWeightKg: 60,
    });
    const bike = calculateRaceWeight({
      sex: "female",
      sport: "cycling",
      heightCm: 165,
      currentWeightKg: 60,
    });

    expect(run.targetBodyFat).toEqual({
      min: 13,
      max: 19,
      recreationalMin: 15,
      recreationalMax: 20,
    });
    expect(bike.targetBodyFat).toEqual({
      min: 14,
      max: 20,
      recreationalMin: 16,
      recreationalMax: 21,
    });
    expect(bike.rawMaxKg / run.rawMaxKg).toBeCloseTo(1.05, 5);
  });

  it("enforces BMI >= 18.5 RED-S floor and triggers RED-S alert when at or below floor or low body fat", () => {
    const lowWeight = calculateRaceWeight({
      sex: "female",
      sport: "running",
      heightCm: 170,
      currentWeightKg: 52,
      bodyFatPct: 16,
      raceDistance: "10k",
      finishTimeSec: parseRaceClock("42:00"),
    });

    const expectedFloor = 18.5 * 1.7 * 1.7;
    expect(lowWeight.floorKg).toBeCloseTo(expectedFloor, 4);
    expect(lowWeight.targetMinKg).toBeCloseTo(expectedFloor, 4);
    expect(lowWeight.wasClampedByFloor).toBe(true);
    expect(lowWeight.isAtOrBelowFloor).toBe(true);
    expect(lowWeight.paceImpact).toBeNull();

    const lowBodyFat = calculateRaceWeight({
      sex: "male",
      sport: "running",
      heightCm: 175,
      currentWeightKg: 68,
      bodyFatPct: 6,
      raceDistance: "5k",
      finishTimeSec: parseRaceClock("17:30"),
    });
    expect(lowBodyFat.isAtOrBelowFloor).toBe(true);
    expect(lowBodyFat.paceImpact).toBeNull();
  });

  it("converts cm <-> ft/in, parses/formats clocks, and round-trips query params", () => {
    const imp = cmToFeetInches(175);
    expect(imp).toEqual({ feet: 5, inches: 8.9 });
    expect(feetInchesToCm(5, 9)).toBeCloseTo(175.26, 2);

    expect(parseRaceClock("3:45:00")).toBe(13500);
    expect(parseRaceClock("22:30")).toBe(1350);
    expect(parseRaceClock("1:99:00")).toBeNull();
    expect(formatRaceClock(13500)).toBe("3:45:00");
    expect(formatRaceClock(1350)).toBe("22:30");

    expect(serializeRaceWeightQuery(createDefaultRaceWeightState())).toBe("");
    const custom = {
      sex: "female" as const,
      unitSystem: "imperial" as const,
      heightCmText: "165",
      heightFtText: "5",
      heightInText: "5",
      weightText: "132",
      sport: "triathlon" as const,
      bodyFatText: "20",
      raceDistance: "half_marathon" as const,
      raceTimeText: "1:42:00",
    };
    const parsed = parseRaceWeightQuery(serializeRaceWeightQuery(custom));
    expect(parsed.sex).toBe("female");
    expect(parsed.unitSystem).toBe("imperial");
    expect(parsed.heightFtText).toBe("5");
    expect(parsed.heightInText).toBe("5");
    expect(parsed.weightText).toBe("132");
    expect(parsed.sport).toBe("triathlon");
    expect(parsed.bodyFatText).toBe("20");
    expect(parsed.raceDistance).toBe("half_marathon");
    expect(parsed.raceTimeText).toBe("1:42:00");
  });
});
