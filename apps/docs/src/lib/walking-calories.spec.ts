import { describe, expect, it } from "vitest";
import {
  DEFAULT_STRIDE_METERS,
  KM_PER_MILE,
  LBS_PER_KG,
  MPH_TO_METERS_PER_MIN,
  REFERENCE_SPEED_MPH,
  REFERENCE_WEIGHTS_LBS,
  WALKING_DEFAULTS,
  buildInclineRuckingComparison,
  buildWalkingCalorieReferenceTable,
  buildWalkingVsRunningComparison,
  calculateWalkingCalories,
  createDefaultWalkingQueryState,
  kphToMph,
  lbsToKg,
  parseWalkingQuery,
  serializeWalkingQuery,
  strideMetersFromHeightCm,
} from "./walking-calories";

describe("walking calorie engine (ACSM + rucking)", () => {
  it("computes the default prefilled state accurately (155 lbs, 3.0 mi, 3.2 mph, 0% grade, 0 lb pack)", () => {
    const bodyWeightKg = lbsToKg(WALKING_DEFAULTS.weight);
    const result = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg,
      packWeightKg: 0,
      speedMph: WALKING_DEFAULTS.speed,
      gradePercent: 0,
      distanceMiles: WALKING_DEFAULTS.distance,
    });

    expect(result).not.toBeNull();
    // v = 3.2 * 26.8224 = 85.83168 m/min
    // VO2 = 3.5 + 0.1 * v = 12.083168 mL/kg/min
    // duration = (3.0 / 3.2) * 60 = 56.25 min
    const expectedV = 3.2 * MPH_TO_METERS_PER_MIN;
    const expectedVo2 = 3.5 + 0.1 * expectedV;
    const expectedGross = ((expectedVo2 * bodyWeightKg) / 1000) * 5.0 * 56.25;
    const expectedNet =
      (((expectedVo2 - 3.5) * bodyWeightKg) / 1000) * 5.0 * 56.25;

    expect(result!.durationMinutes).toBeCloseTo(56.25, 6);
    expect(result!.vo2).toBeCloseTo(expectedVo2, 6);
    expect(result!.grossKcal).toBeCloseTo(expectedGross, 6);
    expect(result!.netKcal).toBeCloseTo(expectedNet, 6);
    expect(Math.round(result!.grossKcal)).toBe(239);
    expect(Math.round(result!.netKcal)).toBe(170);
    expect(Math.round(result!.kcalPerMile)).toBe(80);
    expect(Math.round(result!.kcalPerHour)).toBe(255);
    expect(result!.estimatedSteps).toBe(6706);
  });

  it("matches Distance, Time, and Steps modes for equivalent inputs", () => {
    const bodyWeightKg = 70;
    const speedMph = 3.2;
    const steps = 10000;
    const distanceMeters = steps * DEFAULT_STRIDE_METERS;
    const distanceMiles = distanceMeters / 1609.344;
    const durationMinutes = (distanceMiles / speedMph) * 60;

    const bySteps = calculateWalkingCalories({
      mode: "steps",
      bodyWeightKg,
      speedMph,
      steps,
      strideMeters: DEFAULT_STRIDE_METERS,
    })!;
    const byDistance = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg,
      speedMph,
      distanceMiles,
      strideMeters: DEFAULT_STRIDE_METERS,
    })!;
    const byTime = calculateWalkingCalories({
      mode: "time",
      bodyWeightKg,
      speedMph,
      durationMinutes,
      strideMeters: DEFAULT_STRIDE_METERS,
    })!;

    expect(bySteps.grossKcal).toBeCloseTo(byDistance.grossKcal, 6);
    expect(bySteps.grossKcal).toBeCloseTo(byTime.grossKcal, 6);
    expect(bySteps.netKcal).toBeCloseTo(byDistance.netKcal, 6);
    expect(bySteps.netKcal).toBeCloseTo(byTime.netKcal, 6);
    expect(bySteps.distanceKm).toBeCloseTo(7.2, 6);
    expect(bySteps.estimatedSteps).toBe(10000);
  });

  it("applies ACSM incline multiplier and rucking effective_kg accurately", () => {
    const bodyWeightKg = 70;
    const packWeightKg = 10;
    const flat = calculateWalkingCalories({
      mode: "time",
      bodyWeightKg,
      packWeightKg: 0,
      speedMph: 3.0,
      gradePercent: 0,
      durationMinutes: 60,
    })!;
    const uphill = calculateWalkingCalories({
      mode: "time",
      bodyWeightKg,
      packWeightKg: 0,
      speedMph: 3.0,
      gradePercent: 8,
      durationMinutes: 60,
    })!;
    const ruckedUphill = calculateWalkingCalories({
      mode: "time",
      bodyWeightKg,
      packWeightKg,
      speedMph: 3.0,
      gradePercent: 8,
      durationMinutes: 60,
    })!;

    // Uphill at 8%: VO2 = 3.5 + 0.1*v + 1.8*v*0.08
    const v = 3.0 * MPH_TO_METERS_PER_MIN;
    expect(uphill.vo2).toBeCloseTo(3.5 + 0.1 * v + 1.8 * v * 0.08, 6);
    expect(uphill.grossKcal).toBeGreaterThan(flat.grossKcal * 1.9);

    // Rucking scales both gross and net proportionally to effective_kg = body + pack
    const loadRatio = (bodyWeightKg + packWeightKg) / bodyWeightKg;
    expect(ruckedUphill.effectiveKg).toBe(80);
    expect(ruckedUphill.grossKcal).toBeCloseTo(uphill.grossKcal * loadRatio, 6);
    expect(ruckedUphill.netKcal).toBeCloseTo(uphill.netKcal * loadRatio, 6);
  });

  it("handles metric speed and unit conversions consistently", () => {
    const speedKph = 5.15;
    const result = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg: 155 / LBS_PER_KG,
      speedMph: kphToMph(speedKph),
      distanceMiles: 5 / KM_PER_MILE,
    })!;

    expect(result.speedKph).toBeCloseTo(speedKph, 6);
    expect(result.distanceKm).toBeCloseTo(5, 6);
    expect(result.kcalPerMile).toBeCloseTo(result.kcalPerKm * KM_PER_MILE, 6);
    expect(strideMetersFromHeightCm(170)).toBeCloseTo(0.7038, 4);
  });

  it("rejects out-of-range inputs cleanly with null", () => {
    expect(
      calculateWalkingCalories({
        mode: "distance",
        bodyWeightKg: 10,
        speedMph: 3.2,
        distanceMiles: 3,
      }),
    ).toBeNull();
    expect(
      calculateWalkingCalories({
        mode: "distance",
        bodyWeightKg: 70,
        packWeightKg: 25,
        speedMph: 3.2,
        distanceMiles: 3,
      }),
    ).toBeNull();
    expect(
      calculateWalkingCalories({
        mode: "distance",
        bodyWeightKg: 70,
        speedMph: 0,
        distanceMiles: 3,
      }),
    ).toBeNull();
    expect(
      calculateWalkingCalories({
        mode: "time",
        bodyWeightKg: 70,
        speedMph: 3.2,
        gradePercent: 20,
        durationMinutes: 30,
      }),
    ).toBeNull();
    expect(
      calculateWalkingCalories({
        mode: "steps",
        bodyWeightKg: 70,
        speedMph: 3.2,
        steps: 10,
      }),
    ).toBeNull();
  });

  it("builds the 8x4 SSR reference table directly from the ACSM engine", () => {
    const rows = buildWalkingCalorieReferenceTable();
    expect(rows).toHaveLength(8);
    expect(rows.map((row) => row.id)).toEqual([
      "dist_1mi",
      "dist_2mi",
      "dist_3mi",
      "dist_5mi",
      "time_30m",
      "time_60m",
      "steps_5k",
      "steps_10k",
    ]);

    for (const row of rows) {
      expect(row.cells).toHaveLength(REFERENCE_WEIGHTS_LBS.length);
      expect(row.cells.map((cell) => cell.weightLbs)).toEqual([
        ...REFERENCE_WEIGHTS_LBS,
      ]);
      for (const cell of row.cells) {
        expect(cell.grossKcal).toBeGreaterThan(cell.netKcal);
        expect(cell.netKcal).toBeGreaterThan(0);
      }
    }

    // Verify 3 mi @ 150 lbs matches direct engine call
    const row3mi = rows.find((r) => r.id === "dist_3mi")!;
    const direct = calculateWalkingCalories({
      mode: "distance",
      bodyWeightKg: lbsToKg(150),
      speedMph: REFERENCE_SPEED_MPH,
      gradePercent: 0,
      distanceMiles: 3,
    })!;
    expect(row3mi.cells[1].grossKcal).toBe(Math.round(direct.grossKcal));
    expect(row3mi.cells[1].netKcal).toBe(Math.round(direct.netKcal));

    // Verify 10,000 steps doubles 5,000 steps
    const row5k = rows.find((r) => r.id === "steps_5k")!;
    const row10k = rows.find((r) => r.id === "steps_10k")!;
    expect(row10k.distanceKm).toBeCloseTo(row5k.distanceKm * 2, 6);
  });

  it("computes incline/rucking and walking-vs-running comparison tables", () => {
    const scenarios = buildInclineRuckingComparison();
    expect(scenarios).toHaveLength(6);
    expect(scenarios[0].percentDeltaVsFlat).toBe(0);
    expect(scenarios[2].percentDeltaVsFlat).toBeGreaterThan(95); // 8% incline roughly doubles burn
    expect(scenarios[3].percentDeltaVsFlat).toBeGreaterThan(10); // 20 lb ruck adds ~13%

    const comparison = buildWalkingVsRunningComparison();
    expect(comparison).toHaveLength(4);
    for (const row of comparison) {
      expect(row.runGrossPerMile).toBeGreaterThan(row.walkGrossPerMile);
      expect(row.runNetPerMile).toBeGreaterThan(row.walkNetPerMile);
      expect(row.grossRatio).toBeGreaterThan(1.4);
    }
  });

  it("serializes and parses URL query state cleanly without polluting default URLs", () => {
    const defaults = createDefaultWalkingQueryState();
    expect(serializeWalkingQuery(defaults)).toBe("");

    const custom = {
      ...defaults,
      mode: "steps" as const,
      stepsText: "12000",
      weightUnit: "kg" as const,
      weightText: "72",
      gradeText: "5",
      packText: "10",
      strideSource: "custom" as const,
      strideUnit: "m" as const,
      customStrideText: "0.75",
    };
    const search = serializeWalkingQuery(custom);
    expect(search).toContain("mode=steps");
    expect(search).toContain("st=12000");
    expect(search).toContain("wu=kg");
    expect(search).toContain("w=72");
    expect(search).toContain("g=5");
    expect(search).toContain("pk=10");
    expect(search).toContain("ss=custom");
    expect(search).toContain("sl=0.75");

    const parsed = parseWalkingQuery(search);
    expect(parsed.mode).toBe("steps");
    expect(parsed.stepsText).toBe("12000");
    expect(parsed.weightUnit).toBe("kg");
    expect(parsed.weightText).toBe("72");
    expect(parsed.gradeText).toBe("5");
    expect(parsed.packText).toBe("10");
    expect(parsed.strideSource).toBe("custom");
    expect(parsed.strideUnit).toBe("m");
    expect(parsed.customStrideText).toBe("0.75");
  });
});
