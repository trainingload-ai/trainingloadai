import { describe, expect, it } from "vitest";
import {
  buildHeightReferenceTable,
  buildStepsReferenceTable,
  calculateDistanceToSteps,
  calculateStepsToDistance,
  cmToFeetInches,
  estimateStepLengthCm,
  feetInchesToCm,
  formatDurationMinutes,
} from "./steps-to-miles";

describe("steps-to-miles calculations", () => {
  it("converts height between imperial and metric accurately", () => {
    const cm = feetInchesToCm(5, 4);
    expect(cm).toBeCloseTo(162.56, 2);
    expect(cmToFeetInches(cm)).toEqual({ feet: 5, inches: 4 });
  });

  it("estimates realistic walking distance for 5,000 steps by height and sex", () => {
    const woman54 = calculateStepsToDistance({
      steps: 5000,
      heightCm: feetInchesToCm(5, 4),
      sex: "female",
      mode: "average_walk",
      weightKg: 65,
    });
    expect(woman54).not.toBeNull();
    expect(woman54!.miles).toBeGreaterThan(2.0);
    expect(woman54!.miles).toBeLessThan(2.2);
    expect(woman54!.kilometers).toBeGreaterThan(3.2);
    expect(woman54!.durationMinutes).toBeGreaterThan(38);
    expect(woman54!.durationMinutes).toBeLessThan(46);

    const man59 = calculateStepsToDistance({
      steps: 5000,
      heightCm: feetInchesToCm(5, 9),
      sex: "male",
      mode: "average_walk",
      weightKg: 80,
    });
    expect(man59).not.toBeNull();
    expect(man59!.miles).toBeGreaterThan(2.2);
    expect(man59!.miles).toBeLessThan(2.4);
  });

  it("covers substantially more distance when running 5,000 steps vs walking", () => {
    const walk = calculateStepsToDistance({
      steps: 5000,
      heightCm: 175,
      mode: "average_walk",
    })!;
    const run = calculateStepsToDistance({
      steps: 5000,
      heightCm: 175,
      mode: "run",
    })!;

    expect(run.miles).toBeGreaterThan(walk.miles * 1.4);
    expect(run.durationMinutes).toBeLessThan(walk.durationMinutes);
    expect(run.caloriesGross).toBeGreaterThan(walk.caloriesGross);
  });

  it("supports custom step length override", () => {
    const custom = calculateStepsToDistance({
      steps: 5000,
      heightCm: 170,
      customStepLengthCm: 76.2, // 30 inches = 2.5 ft
    })!;
    // 5000 * 2.5 ft / 5280 ft/mi = 2.3674 miles
    expect(custom.miles).toBeCloseTo(2.367, 2);
  });

  it("supports reverse distance-to-steps conversion consistently", () => {
    const forward = calculateStepsToDistance({
      steps: 5000,
      heightCm: 172,
      sex: "average",
      mode: "brisk_walk",
    })!;
    const reverse = calculateDistanceToSteps({
      distance: forward.miles,
      unit: "mi",
      heightCm: 172,
      sex: "average",
      mode: "brisk_walk",
    })!;

    expect(reverse.steps).toBe(5000);
    expect(reverse.kilometers).toBeCloseTo(forward.kilometers, 2);
  });

  it("rejects non-positive inputs safely", () => {
    expect(
      calculateStepsToDistance({ steps: 0, heightCm: 170 }),
    ).toBeNull();
    expect(
      calculateStepsToDistance({ steps: -100, heightCm: 170 }),
    ).toBeNull();
    expect(
      calculateDistanceToSteps({ distance: 0, unit: "mi", heightCm: 170 }),
    ).toBeNull();
  });

  it("clamps extreme heights in step length estimation", () => {
    const short = estimateStepLengthCm(50, "average", "average_walk");
    const floor = estimateStepLengthCm(120, "average", "average_walk");
    expect(short).toBeCloseTo(floor, 5);
  });

  it("formats durations cleanly", () => {
    expect(formatDurationMinutes(45.2)).toBe("45 min");
    expect(formatDurationMinutes(60)).toBe("1 hr");
    expect(formatDurationMinutes(95)).toBe("1 hr 35 min");
  });

  it("builds complete milestone and height reference tables", () => {
    const stepsRows = buildStepsReferenceTable({
      heightCm: 172,
      sex: "average",
      mode: "average_walk",
    });
    expect(stepsRows.some((row) => row.steps === 5000 && row.highlight)).toBe(
      true,
    );
    expect(stepsRows.some((row) => row.steps === 10000 && row.highlight)).toBe(
      true,
    );

    const heightRows = buildHeightReferenceTable();
    expect(heightRows.length).toBeGreaterThanOrEqual(10);
    expect(heightRows[0]!.walk5kMiles).toBeLessThan(
      heightRows[heightRows.length - 1]!.walk5kMiles,
    );
  });
});
