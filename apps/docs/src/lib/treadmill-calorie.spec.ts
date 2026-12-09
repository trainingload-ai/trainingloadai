import { describe, expect, it } from "vitest";
import {
  AUTO_RUN_THRESHOLD_MPH,
  KG_PER_LB,
  MAX_SPEED_KPH,
  MAX_SPEED_MPH,
  MAX_WEIGHT_KG,
  MAX_WEIGHT_LBS,
  MIN_SPEED_KPH,
  MIN_SPEED_MPH,
  MIN_WEIGHT_KG,
  MIN_WEIGHT_LBS,
  TREADMILL_CALORIE_CHART_INCLINES,
  TREADMILL_CALORIE_PRESETS,
  buildTreadmillCalorieChartRows,
  buildTreadmillCalorieSearch,
  calculateAcsMVo2,
  calculateTreadmillCalories,
  kgToWeight,
  matchTreadmillPreset,
  mphToSpeed,
  parseTreadmillCalorieQuery,
  resolveTreadmillGait,
  speedToMph,
  weightToKg,
} from "./treadmill-calorie";

describe("ACSM treadmill calorie engine", () => {
  it("computes exact 12-3-30 workout values at 70 kg", () => {
    const result = calculateTreadmillCalories({
      weightKg: 70,
      speed: 3.0,
      speedUnit: "mph",
      inclinePct: 12,
      durationMin: 30,
      gaitMode: "auto",
    });

    expect(result).not.toBeNull();
    expect(result!.resolvedGait).toBe("walk");
    // v = 3.0 * 26.8224 = 80.4672 m/min
    // VO2 = 3.5 + 0.1*80.4672 + 1.8*80.4672*0.12 = 28.9276352 ml/kg/min
    expect(result!.vo2).toBeCloseTo(28.93, 2);
    // Gross = (28.9276352 * 70 / 1000) * 5 * 30 = 303.74 kcal -> 304 kcal
    expect(Math.round(result!.totalGrossKcal)).toBe(304);
    // Net = ((28.9276352 - 3.5) * 70 / 1000) * 5 * 30 = 266.99 kcal -> 267 kcal
    expect(Math.round(result!.totalNetKcal)).toBe(267);
    expect(result!.restingKcal).toBeCloseTo(36.75, 2);
    expect(result!.distanceMiles).toBeCloseTo(1.5, 4);
    expect(result!.handrailGrossMin).toBeCloseTo(result!.totalGrossKcal * 0.65, 4);
    expect(result!.handrailGrossMax).toBeCloseTo(result!.totalGrossKcal * 0.8, 4);
  });

  it("matches 155 lbs (~70.3 kg) cleanly when converted from imperial", () => {
    const weightKg = weightToKg(155, "lbs");
    expect(weightKg).toBeCloseTo(70.3068, 3);
    const result = calculateTreadmillCalories({
      weightKg,
      speed: 3.0,
      speedUnit: "mph",
      inclinePct: 12,
      durationMin: 30,
      gaitMode: "walk",
    })!;
    expect(result.vo2).toBeCloseTo(28.93, 2);
    expect(Math.round(result.totalGrossKcal)).toBe(305);
    expect(Math.round(result.totalNetKcal)).toBe(268);
  });

  it("switches automatically between walking (< 3.7 mph) and running (>= 3.7 mph)", () => {
    expect(resolveTreadmillGait(3.69, "auto")).toBe("walk");
    expect(resolveTreadmillGait(AUTO_RUN_THRESHOLD_MPH, "auto")).toBe("run");
    expect(resolveTreadmillGait(3.0, "run")).toBe("run");
    expect(resolveTreadmillGait(4.5, "walk")).toBe("walk");

    const walkAt4 = calculateTreadmillCalories({
      weightKg: 70,
      speed: 4.0,
      speedUnit: "mph",
      inclinePct: 10,
      durationMin: 30,
      gaitMode: "walk",
    })!;
    const runAt4 = calculateTreadmillCalories({
      weightKg: 70,
      speed: 4.0,
      speedUnit: "mph",
      inclinePct: 10,
      durationMin: 30,
      gaitMode: "run",
    })!;
    expect(walkAt4.resolvedGait).toBe("walk");
    expect(runAt4.resolvedGait).toBe("run");
    expect(walkAt4.vo2).not.toBeCloseTo(runAt4.vo2, 2);
  });

  it("preserves identical results across mph and km/h unit conversions", () => {
    const mphRes = calculateTreadmillCalories({
      weightKg: 70,
      speed: 6.0,
      speedUnit: "mph",
      inclinePct: 1,
      durationMin: 31,
      gaitMode: "auto",
    })!;
    const kphSpeed = mphToSpeed(6.0, "kph");
    const kphRes = calculateTreadmillCalories({
      weightKg: 70,
      speed: kphSpeed,
      speedUnit: "kph",
      inclinePct: 1,
      durationMin: 31,
      gaitMode: "auto",
    })!;

    expect(kphRes.resolvedGait).toBe("run");
    expect(kphRes.vo2).toBeCloseTo(mphRes.vo2, 6);
    expect(kphRes.totalGrossKcal).toBeCloseTo(mphRes.totalGrossKcal, 6);
    expect(kphRes.totalNetKcal).toBeCloseTo(mphRes.totalNetKcal, 6);
    expect(speedToMph(kphSpeed, "kph")).toBeCloseTo(6.0, 6);
    expect(kgToWeight(weightToKg(155, "lbs"), "lbs")).toBeCloseTo(155, 6);
    expect(KG_PER_LB).toBeCloseTo(0.45359237, 8);
  });

  it("validates ACSM running equation directly", () => {
    // 6.0 mph = 160.9344 m/min, 1% grade (0.01)
    // VO2 = 3.5 + 0.2*160.9344 + 0.9*160.9344*0.01 = 3.5 + 32.18688 + 1.4484096 = 37.1352896
    const vo2 = calculateAcsMVo2(6.0 * 26.8224, 0.01, "run");
    expect(vo2).toBeCloseTo(37.1353, 4);
  });

  it("rejects out-of-range and non-finite inputs cleanly", () => {
    expect(
      calculateTreadmillCalories({
        weightKg: 0,
        speed: 3,
        speedUnit: "mph",
        inclinePct: 12,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: 70,
        speed: 3,
        speedUnit: "mph",
        inclinePct: -1,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: 70,
        speed: 3,
        speedUnit: "mph",
        inclinePct: 35,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: 70,
        speed: 3,
        speedUnit: "mph",
        inclinePct: 12,
        durationMin: 0,
        gaitMode: "auto",
      }),
    ).toBeNull();
  });

  it("accepts every advertised metric and imperial boundary value and rejects values outside them", () => {
    expect(MIN_WEIGHT_LBS).toBe(67);
    expect(MAX_WEIGHT_LBS).toBe(551);
    expect(MIN_SPEED_KPH).toBe(0.9);
    expect(MAX_SPEED_KPH).toBe(24.9);

    for (const [weight, unit] of [
      [MIN_WEIGHT_KG, "kg"],
      [MAX_WEIGHT_KG, "kg"],
      [MIN_WEIGHT_LBS, "lbs"],
      [MAX_WEIGHT_LBS, "lbs"],
    ] as const) {
      const weightKg = weightToKg(weight, unit);
      expect(
        calculateTreadmillCalories({
          weightKg,
          speed: 3,
          speedUnit: "mph",
          inclinePct: 12,
          durationMin: 30,
          gaitMode: "auto",
        }),
      ).not.toBeNull();

      const parsed = parseTreadmillCalorieQuery(
        new URLSearchParams({ w: String(weight), wu: unit }),
      );
      expect(kgToWeight(parsed.weightKg, unit)).toBeCloseTo(weight, 4);
    }

    for (const [speed, unit] of [
      [MIN_SPEED_MPH, "mph"],
      [MAX_SPEED_MPH, "mph"],
      [MIN_SPEED_KPH, "kph"],
      [MAX_SPEED_KPH, "kph"],
    ] as const) {
      expect(
        calculateTreadmillCalories({
          weightKg: 70,
          speed,
          speedUnit: unit,
          inclinePct: 0,
          durationMin: 30,
          gaitMode: "auto",
        }),
      ).not.toBeNull();

      const parsed = parseTreadmillCalorieQuery(
        new URLSearchParams({ s: String(speed), su: unit }),
      );
      expect(mphToSpeed(parsed.speedMph, unit)).toBeCloseTo(speed, 4);
    }

    // Just outside advertised imperial/metric bounds should fail cleanly
    expect(
      calculateTreadmillCalories({
        weightKg: weightToKg(66, "lbs"),
        speed: 3,
        speedUnit: "mph",
        inclinePct: 0,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: weightToKg(552, "lbs"),
        speed: 3,
        speedUnit: "mph",
        inclinePct: 0,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: 70,
        speed: 0.8,
        speedUnit: "kph",
        inclinePct: 0,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
    expect(
      calculateTreadmillCalories({
        weightKg: 70,
        speed: 25.0,
        speedUnit: "kph",
        inclinePct: 0,
        durationMin: 30,
        gaitMode: "auto",
      }),
    ).toBeNull();
  });

  it("builds a consistent 10-row SSR chart with exact 12-3-30 highlight", () => {
    const rows = buildTreadmillCalorieChartRows(70, 30);
    expect(rows).toHaveLength(10);
    expect(rows.slice(0, 4).map((r) => [r.speedMph, r.gait])).toEqual([
      [2.5, "walk"],
      [3.0, "walk"],
      [3.5, "walk"],
      [4.0, "walk"],
    ]);
    expect(rows.slice(4).map((r) => [r.speedMph, r.gait])).toEqual([
      [4.5, "run"],
      [5.0, "run"],
      [6.0, "run"],
      [7.0, "run"],
      [8.0, "run"],
      [9.0, "run"],
    ]);

    const row3 = rows.find((r) => r.speedMph === 3.0)!;
    expect(row3.isTwelveThreeThirtyRow).toBe(true);
    expect(row3.caloriesByIncline.map((c) => c.inclinePct)).toEqual([
      ...TREADMILL_CALORIE_CHART_INCLINES,
    ]);
    const cell12 = row3.caloriesByIncline.find((c) => c.inclinePct === 12)!;
    expect(cell12.isTwelveThreeThirtyCell).toBe(true);
    expect(cell12.grossKcal).toBe(304);
    expect(cell12.netKcal).toBe(267);
  });

  it("matches all three presets and round-trips URL query params", () => {
    expect(TREADMILL_CALORIE_PRESETS).toHaveLength(3);
    for (const preset of TREADMILL_CALORIE_PRESETS) {
      expect(
        matchTreadmillPreset({
          speedMph: preset.speedMph,
          inclinePct: preset.inclinePct,
          durationMin: preset.durationMin,
          gaitMode: preset.gaitMode,
        }),
      ).toBe(preset.id);
    }

    const defaultParsed = parseTreadmillCalorieQuery(new URLSearchParams(""));
    expect(buildTreadmillCalorieSearch(defaultParsed)).toBe("");

    const customSearch = buildTreadmillCalorieSearch({
      weightKg: weightToKg(165, "lbs"),
      weightUnit: "lbs",
      speedMph: speedToMph(10, "kph"),
      speedUnit: "kph",
      inclinePct: 5,
      durationMin: 45,
      gaitMode: "run",
    });
    expect(customSearch).toBe("?w=165&wu=lbs&s=10&su=kph&inc=5&min=45&mode=run");

    const reparsed = parseTreadmillCalorieQuery(new URLSearchParams(customSearch));
    expect(reparsed.weightUnit).toBe("lbs");
    expect(kgToWeight(reparsed.weightKg, "lbs")).toBeCloseTo(165, 1);
    expect(reparsed.speedUnit).toBe("kph");
    expect(mphToSpeed(reparsed.speedMph, "kph")).toBeCloseTo(10, 1);
    expect(reparsed.inclinePct).toBe(5);
    expect(reparsed.durationMin).toBe(45);
    expect(reparsed.gaitMode).toBe("run");
  });
});
