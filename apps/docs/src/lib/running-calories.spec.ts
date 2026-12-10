import { describe, expect, it } from "vitest";
import {
  MAX_DISTANCE_KM,
  MAX_GRADE_PERCENT,
  MAX_PACE_SEC_PER_KM,
  MAX_WEIGHT_KG,
  MIN_DISTANCE_KM,
  MIN_PACE_SEC_PER_KM,
  MIN_WEIGHT_KG,
  RACE_PRESETS,
  REFERENCE_WEIGHTS_LBS,
  buildPaceComparisonTable,
  buildRunningCalorieReferenceTable,
  buildRunningFuelingTable,
  calculateRunningCalories,
  createDefaultRunningQueryState,
  estimateRunningCarbFueling,
  formatDurationClock,
  formatPaceMMSS,
  lbsToKg,
  parseRunningQuery,
  serializeRunningQuery,
} from "./running-calories";

describe("running-calories ACSM metabolic engine", () => {
  it("computes the exact default 70 kg / 5K / 5:30/km flat run", () => {
    const result = calculateRunningCalories({
      mode: "distance",
      weightKg: 70,
      distanceKm: 5,
      paceSecPerKm: 330,
      gradePercent: 0,
    });

    expect(result).not.toBeNull();
    // 5 km at 5:30/km = 27.5 min (27:30)
    expect(result!.durationMinutes).toBeCloseTo(27.5, 6);
    expect(formatDurationClock(result!.durationMinutes)).toBe("27:30");

    // v = 1000 / 5.5 = 181.818... m/min -> VO2 = 3.5 + 0.2*v = 39.8636... ml/kg/min
    expect(result!.speedMetersPerMin).toBeCloseTo(181.81818, 4);
    expect(result!.vo2).toBeCloseTo(39.86364, 4);

    // Exact ACSM identity: net_kcal = 1.0 * weight_kg * distance_km at 0% grade
    expect(result!.netKcal).toBeCloseTo(350.0, 6);
    // Gross = 350 + 0.0175 * 70 * 27.5 = 383.6875 (~384 kcal)
    expect(result!.grossKcal).toBeCloseTo(383.6875, 4);
    expect(Math.round(result!.grossKcal)).toBe(384);
    expect(Math.round(result!.netKcal)).toBe(350);

    // Per-distance rates
    expect(result!.netKcalPerKm).toBeCloseTo(70.0, 6);
    expect(Math.round(result!.grossKcalPerMile)).toBe(123);
    expect(Math.round(result!.netKcalPerMile)).toBe(113);

    // Short run (< 60 min): carbs burned computed, 0 mid-run gels
    expect(result!.fueling.fuelingTier).toBe("short");
    expect(result!.fueling.carbsBurnedGrams).toBe(67);
    expect(result!.fueling.recommendedIntakeGramsPerHour).toBe(0);
    expect(result!.fueling.recommendedGels).toBe(0);
  });

  it("matches exact ACSM equation at 5:00/km (v = 200 m/min) with 5% incline grade", () => {
    const result = calculateRunningCalories({
      mode: "duration",
      weightKg: 70,
      durationMinutes: 60,
      paceSecPerKm: 300,
      gradePercent: 5,
    });

    expect(result).not.toBeNull();
    expect(result!.speedMetersPerMin).toBeCloseTo(200, 6);
    // VO2 = 3.5 + 0.2*200 + 0.9*200*0.05 = 3.5 + 40 + 9 = 52.5 ml/kg/min
    expect(result!.vo2).toBeCloseTo(52.5, 6);
    // gross_kcal = (52.5 * 70 / 1000) * 5 * 60 = 1102.5 kcal
    expect(result!.grossKcal).toBeCloseTo(1102.5, 6);
    // net_kcal = (49 * 70 / 1000) * 5 * 60 = 1029 kcal
    expect(result!.netKcal).toBeCloseTo(1029.0, 6);
    expect(result!.distanceKm).toBeCloseTo(12.0, 6);
    // Exactly 60 min -> standard fueling tier (30 g/hr)
    expect(result!.fueling.fuelingTier).toBe("standard");
    expect(result!.fueling.recommendedIntakeGramsPerHour).toBe(30);
    expect(result!.fueling.recommendedGels).toBe(1);
  });

  it("converts elevation gain meters to effective grade and caps extreme grades cleanly", () => {
    // 500 m elevation gain over 10 km = 5% average grade
    const hilly = calculateRunningCalories({
      mode: "distance",
      weightKg: 70,
      distanceKm: 10,
      paceSecPerKm: 300,
      elevationGainMeters: 500,
    });
    const gradeEquiv = calculateRunningCalories({
      mode: "distance",
      weightKg: 70,
      distanceKm: 10,
      paceSecPerKm: 300,
      gradePercent: 5,
    });

    expect(hilly).not.toBeNull();
    expect(hilly!.effectiveGradePercent).toBeCloseTo(5, 6);
    expect(hilly!.gradeCapped).toBe(false);
    expect(hilly!.grossKcal).toBeCloseTo(gradeEquiv!.grossKcal, 6);

    // 1000 m over 2 km = 50% -> capped at MAX_GRADE_PERCENT (15%)
    const extreme = calculateRunningCalories({
      mode: "distance",
      weightKg: 70,
      distanceKm: 2,
      paceSecPerKm: 360,
      elevationGainMeters: 1000,
    });
    expect(extreme).not.toBeNull();
    expect(extreme!.effectiveGradePercent).toBe(MAX_GRADE_PERCENT);
    expect(extreme!.gradeCapped).toBe(true);
  });

  it("produces marathon preset calories and ultra fueling guidance", () => {
    const marathon = RACE_PRESETS.find((p) => p.id === "marathon")!;
    const result = calculateRunningCalories({
      mode: "distance",
      weightKg: 70,
      distanceKm: marathon.distanceKm,
      paceSecPerKm: 330,
      gradePercent: 0,
    });

    expect(result).not.toBeNull();
    expect(Math.round(result!.netKcal)).toBe(2954);
    expect(Math.round(result!.grossKcal)).toBe(3238);
    expect(result!.fueling.fuelingTier).toBe("ultra");
    expect(result!.fueling.recommendedIntakeGramsPerHour).toBe(75);
    expect(result!.fueling.recommendedGels).toBeGreaterThanOrEqual(10);
  });

  it("rejects out-of-range inputs with null", () => {
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: MIN_WEIGHT_KG - 5,
        distanceKm: 5,
        paceSecPerKm: 330,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: MAX_WEIGHT_KG + 10,
        distanceKm: 5,
        paceSecPerKm: 330,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: 70,
        distanceKm: MIN_DISTANCE_KM - 0.3,
        paceSecPerKm: 330,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: 70,
        distanceKm: MAX_DISTANCE_KM + 50,
        paceSecPerKm: 330,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: 70,
        distanceKm: 5,
        paceSecPerKm: MIN_PACE_SEC_PER_KM - 20,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: 70,
        distanceKm: 5,
        paceSecPerKm: MAX_PACE_SEC_PER_KM + 60,
      }),
    ).toBeNull();
    expect(
      calculateRunningCalories({
        mode: "distance",
        weightKg: 70,
        distanceKm: 5,
        paceSecPerKm: 330,
        gradePercent: MAX_GRADE_PERCENT + 1,
      }),
    ).toBeNull();
  });

  it("builds the 6-row × 4-weight SSR distance chart accurately", () => {
    const rows = buildRunningCalorieReferenceTable();
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.id)).toEqual([
      "dist_1mi",
      "dist_5k",
      "dist_10k",
      "dist_10mi",
      "dist_half",
      "dist_marathon",
    ]);

    for (const row of rows) {
      expect(row.cells).toHaveLength(REFERENCE_WEIGHTS_LBS.length);
      for (const cell of row.cells) {
        expect(cell.grossKcal).toBeGreaterThan(cell.netKcal);
        expect(cell.netKcal).toBeGreaterThan(0);
      }
    }

    const marathonRow = rows.find((r) => r.id === "dist_marathon")!;
    const cell150 = marathonRow.cells.find((c) => c.weightLbs === 150)!;
    // 150 lbs (68.04 kg) marathon at 5:30/km -> ~3,147 gross / 2,871 net
    expect(cell150.grossKcal).toBe(3147);
    expect(cell150.netKcal).toBe(2871);
    expect(lbsToKg(150)).toBeCloseTo(68.0389, 3);
  });

  it("demonstrates constant net kcal/distance across speeds in pace comparison table", () => {
    const rows = buildPaceComparisonTable(70, 10);
    expect(rows).toHaveLength(4);
    // Every pace for a 70 kg runner over 10K burns exactly 700 net kcal (113 net kcal/mi)
    for (const row of rows) {
      expect(row.netKcal).toBe(700);
      expect(row.netKcalPerMile).toBe(113);
    }
    // Faster paces burn strictly more kcal per hour
    expect(rows[3]!.grossKcalPerHour).toBeGreaterThan(
      rows[0]!.grossKcalPerHour,
    );
  });

  it("builds race fueling summary table across all 4 presets", () => {
    const rows = buildRunningFuelingTable(70, 330);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.fuelingTier).toBe("short");
    expect(rows[0]!.recommendedGels).toBe(0);
    expect(rows[2]!.fuelingTier).toBe("extended");
    expect(rows[2]!.recommendedIntakeGramsPerHour).toBe(60);
    expect(rows[3]!.fuelingTier).toBe("ultra");
    expect(rows[3]!.recommendedIntakeGramsPerHour).toBe(75);
  });

  it("formats paces and durations cleanly and round-trips query state", () => {
    expect(formatPaceMMSS(330)).toBe("5:30");
    expect(formatPaceMMSS(531)).toBe("8:51");
    expect(formatDurationClock(27.5)).toBe("27:30");
    expect(formatDurationClock(116.033)).toBe("1:56:02");

    const def = createDefaultRunningQueryState();
    expect(serializeRunningQuery(def)).toBe("");

    const custom = {
      ...def,
      mode: "duration" as const,
      weightUnit: "lbs" as const,
      weightText: "155",
      durationText: "60",
      paceUnit: "min_per_mi" as const,
      paceMinText: "8",
      paceSecText: "30",
      terrainMode: "elevation" as const,
      elevationUnit: "ft" as const,
      elevationText: "600",
    };
    const qs = serializeRunningQuery(custom);
    expect(qs).toContain("mode=duration");
    expect(qs).toContain("wu=lbs");
    expect(qs).toContain("pu=mi");
    expect(qs).toContain("tm=elevation");
    expect(qs).toContain("eu=ft");
    expect(qs).toContain("el=600");

    const parsed = parseRunningQuery(qs);
    expect(parsed.mode).toBe("duration");
    expect(parsed.weightUnit).toBe("lbs");
    expect(parsed.weightText).toBe("155");
    expect(parsed.durationText).toBe("60");
    expect(parsed.paceUnit).toBe("min_per_mi");
    expect(parsed.paceMinText).toBe("8");
    expect(parsed.paceSecText).toBe("30");
    expect(parsed.terrainMode).toBe("elevation");
    expect(parsed.elevationUnit).toBe("ft");
    expect(parsed.elevationText).toBe("600");
  });

  it("computes fueling tiers across duration thresholds", () => {
    expect(
      estimateRunningCarbFueling({
        grossKcal: 600,
        durationMinutes: 59,
        met: 11,
      }).fuelingTier,
    ).toBe("short");
    expect(
      estimateRunningCarbFueling({
        grossKcal: 700,
        durationMinutes: 60,
        met: 11,
      }).fuelingTier,
    ).toBe("standard");
    expect(
      estimateRunningCarbFueling({
        grossKcal: 1200,
        durationMinutes: 90,
        met: 11,
      }).fuelingTier,
    ).toBe("extended");
    expect(
      estimateRunningCarbFueling({
        grossKcal: 2500,
        durationMinutes: 180,
        met: 11,
      }).fuelingTier,
    ).toBe("ultra");
  });
});
