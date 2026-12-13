import { describe, expect, it } from "vitest";
import {
  convertCanonicalKmToDisplayDistance,
  convertDisplayDistanceToCanonicalKm,
  convertDisplaySpeedToExpression,
  convertExpressionSpeedToDisplay,
  formatPaceKmhForSportDisplay,
  getDisplaySpeedUnitForSport,
  getDistanceDisplayUnitForSport,
} from "./workout-expression-codec";
import {
  countExpandedWorkoutSteps,
  createRepeatModule,
  createStepModule,
  formatRepeatUntilCondition,
  isSwimDistanceMultipleOfPool,
  setRepeatFixedCount,
  structureModulesFromBlocks,
  structureModulesToBlocks,
  validateWorkoutStructure,
} from "./plan-workout-builder-model";

describe("workout-expression-codec metric and imperial conversions", () => {
  it("resolves speed and distance display units across RUN, CYCLING, and SWIM", () => {
    expect(getDisplaySpeedUnitForSport("RUN", "metric")).toBe("sec/km");
    expect(getDisplaySpeedUnitForSport("RUN", "imperial")).toBe("sec/mi");
    expect(getDisplaySpeedUnitForSport("SWIM", "metric")).toBe("sec/100m");
    expect(getDisplaySpeedUnitForSport("SWIM", "imperial")).toBe("sec/100yd");
    expect(getDisplaySpeedUnitForSport("CYCLING", "metric")).toBe("km/h");
    expect(getDisplaySpeedUnitForSport("CYCLING", "imperial")).toBe("mph");

    expect(getDistanceDisplayUnitForSport("RUN", "metric")).toBe("km");
    expect(getDistanceDisplayUnitForSport("RUN", "imperial")).toBe("mi");
    expect(getDistanceDisplayUnitForSport("SWIM", "metric")).toBe("m");
    expect(getDistanceDisplayUnitForSport("SWIM", "imperial")).toBe("yd");
  });

  it("round-trips imperial running pace (sec/mi) and swim pace (sec/100yd) without distortion", () => {
    // 10:00/mi = 600 sec/mi -> ~372.82 sec/km -> back to 600 sec/mi
    const exprRun = convertDisplaySpeedToExpression(600, "RUN", "sec/mi", "imperial");
    expect(exprRun).toBeCloseTo(372.8227, 2);
    expect(
      convertExpressionSpeedToDisplay(exprRun!, "RUN", "sec/mi", "imperial"),
    ).toBe(600);

    // 1:45/100yd = 105 sec/100yd -> ~114.83 sec/100m -> back to 105 sec/100yd
    const exprSwim = convertDisplaySpeedToExpression(105, "SWIM", "sec/100yd", "imperial");
    expect(exprSwim).toBeCloseTo(114.8294, 2);
    expect(
      convertExpressionSpeedToDisplay(exprSwim!, "SWIM", "sec/100yd", "imperial"),
    ).toBe(105);

    // 20 mph cycling -> ~32.19 km/h -> back to 20 mph
    const exprBike = convertDisplaySpeedToExpression(20, "CYCLING", "mph", "imperial");
    expect(
      convertExpressionSpeedToDisplay(exprBike!, "CYCLING", "mph", "imperial"),
    ).toBeCloseTo(20, 1);
  });

  it("round-trips imperial distance (mi / yd) and formats pace/speed summaries", () => {
    const km = convertDisplayDistanceToCanonicalKm(5, "RUN", "imperial");
    expect(km).toBeCloseTo(8.04672, 4);
    expect(convertCanonicalKmToDisplayDistance(km, "RUN", "imperial")).toBeCloseTo(5, 3);

    const swimKm = convertDisplayDistanceToCanonicalKm(100, "SWIM", "imperial");
    expect(swimKm).toBeCloseTo(0.09144, 5);
    expect(convertCanonicalKmToDisplayDistance(swimKm, "SWIM", "imperial")).toBe(100);

    expect(formatPaceKmhForSportDisplay(10, "RUN", "metric")).toBe("6:00/km");
    expect(formatPaceKmhForSportDisplay(10, "RUN", "imperial")).toBe("9:39/mi");
    expect(formatPaceKmhForSportDisplay(32.18688, "CYCLING", "imperial")).toBe("20 mph");
  });
});

describe("plan-workout-builder-model cycling dual target, step counts, and pool multiple checks", () => {
  it("preserves CYCLING primary power + secondary cadence and ignores secondary on RUN", () => {
    const step = {
      ...createStepModule("WORK"),
      duration: 600,
      primaryTarget: {
        kind: "POWER_CUSTOM" as const,
        value: "180",
        valueHigh: "210",
        relation: "RANGE" as const,
        unit: "W",
      },
      secondaryTarget: {
        kind: "CADENCE" as const,
        value: "85",
        valueHigh: "95",
        relation: "RANGE" as const,
        unit: "rpm",
      },
    };

    const cyclingBlocks = structureModulesToBlocks([step], "CYCLING");
    const cyclingStep = (cyclingBlocks[0] as any).steps[0];
    expect(cyclingStep.primaryTargetMeta).toMatchObject({
      kind: "POWER_CUSTOM",
      value: 180,
      valueHigh: 210,
      unit: "W",
    });
    expect(cyclingStep.secondaryTarget).toMatchObject({
      kind: "CADENCE",
      value: 85,
      valueHigh: 95,
      unit: "rpm",
    });

    const restored = structureModulesFromBlocks(cyclingBlocks, "CYCLING");
    expect((restored[0] as any).secondaryTarget).toMatchObject({
      kind: "CADENCE",
      value: "85",
      valueHigh: "95",
      unit: "rpm",
    });

    const runBlocks = structureModulesToBlocks([step], "RUN");
    expect((runBlocks[0] as any).steps[0].secondaryTarget).toBeUndefined();
  });

  it("counts expanded steps accurately and checks swim pool length multiples", () => {
    const repeat = { ...createRepeatModule(), count: 60 }; // 60 * 2 = 120 steps
    expect(countExpandedWorkoutSteps([createStepModule("WARMUP"), repeat])).toBe(121);

    expect(isSwimDistanceMultipleOfPool(0.1, 25, "METER")).toBe(true);
    expect(isSwimDistanceMultipleOfPool(0.075, 50, "METER")).toBe(false);
    expect(isSwimDistanceMultipleOfPool(0.09144, 25, "YARD")).toBe(true); // 100yd = 4 x 25yd
    expect(isSwimDistanceMultipleOfPool(0.1, 25, "YARD")).toBe(false);
  });

  it("WE01 & WE07: preserves sub-1km distances (100 yd, 100 m, 400 m, 0.5 mi) without 1000x inflation or 1km clamping", () => {
    const swim100Yd = {
      ...createStepModule("WORK"),
      durationKind: "DISTANCE" as const,
      duration: convertDisplayDistanceToCanonicalKm(100, "SWIM", "imperial"),
    };
    const swim100M = {
      ...createStepModule("WORK"),
      durationKind: "DISTANCE" as const,
      duration: convertDisplayDistanceToCanonicalKm(100, "SWIM", "metric"),
    };
    const run400M = {
      ...createStepModule("WORK"),
      durationKind: "DISTANCE" as const,
      duration: 0.4,
    };
    const runHalfMi = {
      ...createStepModule("WORK"),
      durationKind: "DISTANCE" as const,
      duration: convertDisplayDistanceToCanonicalKm(0.5, "RUN", "imperial"),
    };

    expect(validateWorkoutStructure([swim100Yd])).toBe(true);
    expect(validateWorkoutStructure([swim100M])).toBe(true);
    expect(validateWorkoutStructure([run400M])).toBe(true);
    expect(validateWorkoutStructure([runHalfMi])).toBe(true);
    expect(
      validateWorkoutStructure([
        { ...createStepModule("WORK"), durationKind: "DISTANCE", duration: 0 },
      ]),
    ).toBe(false);

    const swimYdBlocks = structureModulesToBlocks([swim100Yd], "SWIM", undefined, {
      systemUnit: "imperial",
    });
    expect((swimYdBlocks[0] as any).steps[0].durationMeta).toEqual({
      kind: "DISTANCE",
      value: 0.09144,
      unit: "KILOMETERS",
    });

    const run400Blocks = structureModulesToBlocks([run400M], "RUN");
    expect((run400Blocks[0] as any).steps[0].durationMeta).toEqual({
      kind: "DISTANCE",
      value: 0.4,
      unit: "KILOMETERS",
    });

    const halfMiBlocks = structureModulesToBlocks([runHalfMi], "RUN", undefined, {
      systemUnit: "imperial",
    });
    expect((halfMiBlocks[0] as any).steps[0].durationMeta.value).toBeCloseTo(
      0.804672,
      5,
    );

    const reopenedYd = structureModulesFromBlocks(swimYdBlocks, "SWIM", "imperial");
    expect(
      convertCanonicalKmToDisplayDistance(
        (reopenedYd[0] as any).duration,
        "SWIM",
        "imperial",
      ),
    ).toBe(100);
  });

  it("WE11: separates conditional repeat until from fixed repeat count and clears until only on explicit conversion", () => {
    const conditional = {
      ...createRepeatModule(),
      count: 1,
      until: { kind: "TIME" as const, value: 1800, unit: "SECONDS" as const },
    };
    expect(formatRepeatUntilCondition(conditional.until)).toBe("until 30m");
    expect(
      formatRepeatUntilCondition({
        kind: "DISTANCE",
        value: 5000,
        unit: "METERS",
      }),
    ).toBe("until 5km");
    expect(
      formatRepeatUntilCondition({
        kind: "HR_GREATER_THAN",
        value: 160,
        unit: "BPM",
      }),
    ).toBe("until hr>160bpm");

    const fixed = setRepeatFixedCount(conditional, 8);
    expect(fixed.until).toBeUndefined();
    expect(fixed.count).toBe(8);
    const fixedBlocks = structureModulesToBlocks([fixed], "CYCLING");
    expect((fixedBlocks[0] as any).until).toBeUndefined();
    expect((fixedBlocks[0] as any).count).toBe(8);
  });
});
