import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIER_BY_BIKE_TYPE,
  EFFICIENCY_PRESET_PCTS,
  QUICK_DURATION_PRESETS_MIN,
  REFERENCE_DURATIONS_MIN,
  REFERENCE_WEIGHTS_KG,
  STATIONARY_BIKE_DEFAULTS,
  STATIONARY_BIKE_LIMITS,
  STATIONARY_BIKE_TYPES,
  STATIONARY_EFFORT_TIERS,
  buildStationaryBikeChartRows,
  buildStationaryBikePngRows,
  buildStationaryBikeSearch,
  calculateMetGrossKcal,
  calculateMetNetKcal,
  calculateRestingBmrKcal,
  calculateStationaryBikeByEffort,
  calculateStationaryBikeByPower,
  convertAndClampWeight,
  getTiersForBikeType,
  kgToRoundedLbs,
  parseStationaryBikeQuery,
} from "./stationary-bike-calories";

describe("stationary-bike-calories math engine", () => {
  it("exposes all 3 bike types and all 12 2024 Compendium MET tiers", () => {
    expect(STATIONARY_BIKE_TYPES).toEqual(["upright", "recumbent", "airbike"]);
    expect(STATIONARY_EFFORT_TIERS).toHaveLength(12);

    const upright = getTiersForBikeType("upright");
    const recumbent = getTiersForBikeType("recumbent");
    const airbike = getTiersForBikeType("airbike");

    expect(upright.map((t) => [t.id, t.met])).toEqual([
      ["upright_very_light", 3.5],
      ["upright_light", 4.8],
      ["upright_moderate", 6.8],
      ["upright_vigorous", 8.8],
      ["upright_very_vigorous", 11.0],
      ["upright_max", 14.0],
    ]);
    expect(recumbent.map((t) => [t.id, t.met])).toEqual([
      ["recumbent_light", 4.0],
      ["recumbent_moderate", 5.5],
      ["recumbent_vigorous", 7.5],
    ]);
    expect(airbike.map((t) => [t.id, t.met])).toEqual([
      ["airbike_moderate", 7.0],
      ["airbike_hard", 10.5],
      ["airbike_hiit", 14.0],
    ]);

    expect(QUICK_DURATION_PRESETS_MIN).toEqual([20, 30, 45, 60]);
    expect(EFFICIENCY_PRESET_PCTS).toEqual([20, 22, 23.9, 25]);
    expect(DEFAULT_TIER_BY_BIKE_TYPE).toEqual({
      upright: "upright_moderate",
      recumbent: "recumbent_moderate",
      airbike: "airbike_moderate",
    });
  });

  it("matches exact default Effort mode outputs: Upright Moderate (6.8 MET), 75 kg, 45 min", () => {
    const res = calculateStationaryBikeByEffort({
      effortTierId: STATIONARY_BIKE_DEFAULTS.effortTierId,
      weight: STATIONARY_BIKE_DEFAULTS.weightKg,
      weightUnit: "kg",
      durationMin: STATIONARY_BIKE_DEFAULTS.durationMin,
    });

    expect(res).not.toBeNull();
    expect(res!.tier.met).toBe(6.8);
    // (6.8 * 3.5 * 75 / 200) * 45 = 401.625 -> 402 kcal
    expect(res!.grossKcal).toBeCloseTo(401.625, 6);
    expect(Math.round(res!.grossKcal)).toBe(402);
    // (5.8 * 3.5 * 75 / 200) * 45 = 342.5625 -> 343 kcal
    expect(res!.netKcal).toBeCloseTo(342.5625, 6);
    expect(Math.round(res!.netKcal)).toBe(343);
    // Gross - Net === Resting BMR (1.0 MET)
    expect(res!.restingBmrKcal).toBeCloseTo(59.0625, 6);
    expect(res!.grossKcal - res!.netKcal).toBeCloseTo(res!.restingBmrKcal, 6);
    // 535.5 -> 536 kcal/hr; 8.925 -> 8.9 kcal/min
    expect(Math.round(res!.kcalPerHour)).toBe(536);
    expect(res!.kcalPerMin.toFixed(1)).toBe("8.9");
  });

  it("computes valid monotonic gross & net burn across all 12 MET tiers", () => {
    for (const tier of STATIONARY_EFFORT_TIERS) {
      const res = calculateStationaryBikeByEffort({
        effortTierId: tier.id,
        weight: 70,
        weightUnit: "kg",
        durationMin: 30,
      });
      expect(res).not.toBeNull();
      const expectedGross = ((tier.met * 3.5 * 70) / 200) * 30;
      const expectedNet = (((tier.met - 1) * 3.5 * 70) / 200) * 30;
      expect(res!.grossKcal).toBeCloseTo(expectedGross, 6);
      expect(res!.netKcal).toBeCloseTo(expectedNet, 6);
      expect(res!.grossKcal).toBeGreaterThan(res!.netKcal);
      expect(res!.substrate.carbPct + res!.substrate.fatPct).toBe(100);
    }

    expect(calculateMetGrossKcal(0, 75, 45)).toBe(0);
    expect(calculateMetNetKcal(1.0, 75, 45)).toBe(0);
    expect(calculateRestingBmrKcal(0, 45)).toBe(0);
  });

  it("matches exact default Power/Watts outputs: 160 W, 45 min, 23.9% efficiency, 75 kg", () => {
    const res = calculateStationaryBikeByPower({
      avgWatts: STATIONARY_BIKE_DEFAULTS.avgWatts,
      durationMin: STATIONARY_BIKE_DEFAULTS.durationMin,
      grossEfficiencyPct: STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct,
      weight: STATIONARY_BIKE_DEFAULTS.weightKg,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    // 160 W * 45 * 60 / 1000 = 432 kJ
    expect(res!.workKj).toBeCloseTo(432, 6);
    // 432 / (4.184 * 0.239) = 432.010368... -> 432 kcal active
    expect(Math.round(res!.activeKcal)).toBe(432);
    // 432.01 / 45 * 60 = 576.01 -> 576 kcal/hr
    expect(Math.round(res!.activeKcalPerHour)).toBe(576);
    // BMR at 75 kg for 45 min = 59.0625; total gross = 491.07 -> 491 kcal
    expect(res!.restingBmrKcal).toBeCloseTo(59.0625, 6);
    expect(Math.round(res!.grossKcal!)).toBe(491);
    // Substrate split at 160 W -> 58% carbs / 42% fat
    expect(res!.substrate.carbPct).toBe(58);
    expect(res!.substrate.fatPct).toBe(42);
    // Sensitivity range (25% efficient -> lower burn, 20% efficient -> higher burn)
    expect(res!.activeKcalRangeLow).toBeLessThan(res!.activeKcal);
    expect(res!.activeKcalRangeHigh).toBeGreaterThan(res!.activeKcal);
  });

  it("supports Power/Watts mode with omitted weight (Active Cycling Calories only) and custom efficiency", () => {
    const noWeight = calculateStationaryBikeByPower({
      avgWatts: 200,
      durationMin: 60,
      grossEfficiencyPct: 22,
      weight: null,
    });
    expect(noWeight).not.toBeNull();
    expect(noWeight!.workKj).toBe(720);
    // 720 / (4.184 * 0.22) = 782.20059...
    expect(noWeight!.activeKcal).toBeCloseTo(720 / (4.184 * 0.22), 5);
    expect(noWeight!.restingBmrKcal).toBeNull();
    expect(noWeight!.grossKcal).toBeNull();

    // Lower efficiency (18%) burns more calories than higher efficiency (28%)
    const lowEff = calculateStationaryBikeByPower({
      avgWatts: 180,
      durationMin: 45,
      grossEfficiencyPct: 18,
    })!;
    const highEff = calculateStationaryBikeByPower({
      avgWatts: 180,
      durationMin: 45,
      grossEfficiencyPct: 28,
    })!;
    expect(lowEff.activeKcal).toBeGreaterThan(highEff.activeKcal);
  });

  it("enforces exact input bounds and clamps unit conversions safely", () => {
    // Reject out-of-range effort inputs
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 29.9,
        weightUnit: "kg",
        durationMin: 45,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 251,
        weightUnit: "kg",
        durationMin: 45,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 65,
        weightUnit: "lbs",
        durationMin: 45,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 552,
        weightUnit: "lbs",
        durationMin: 45,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 75,
        weightUnit: "kg",
        durationMin: 0,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByEffort({
        effortTierId: "upright_moderate",
        weight: 75,
        weightUnit: "kg",
        durationMin: 601,
      }),
    ).toBeNull();

    // Reject out-of-range power inputs
    expect(
      calculateStationaryBikeByPower({
        avgWatts: 19,
        durationMin: 45,
        grossEfficiencyPct: 23.9,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByPower({
        avgWatts: 801,
        durationMin: 45,
        grossEfficiencyPct: 23.9,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByPower({
        avgWatts: 160,
        durationMin: 45,
        grossEfficiencyPct: 17.9,
      }),
    ).toBeNull();
    expect(
      calculateStationaryBikeByPower({
        avgWatts: 160,
        durationMin: 45,
        grossEfficiencyPct: 28.1,
      }),
    ).toBeNull();

    // Boundary kg <-> lb unit toggles stay strictly within valid bounds
    expect(convertAndClampWeight(66, "lbs", "kg")).toBe(
      STATIONARY_BIKE_LIMITS.weightKg.min,
    );
    expect(convertAndClampWeight(551, "lbs", "kg")).toBeGreaterThanOrEqual(
      STATIONARY_BIKE_LIMITS.weightKg.min,
    );
    expect(convertAndClampWeight(551, "lbs", "kg")).toBeLessThanOrEqual(
      STATIONARY_BIKE_LIMITS.weightKg.max,
    );
    expect(convertAndClampWeight(30, "kg", "lbs")).toBe(
      STATIONARY_BIKE_LIMITS.weightLbs.min,
    );
    expect(convertAndClampWeight(250, "kg", "lbs")).toBe(
      STATIONARY_BIKE_LIMITS.weightLbs.max,
    );
  });

  it("builds consistent 30/45/60-min SSR rows and 30/60-min PNG rows across 60/70/80/95 kg", () => {
    const ssrRows = buildStationaryBikeChartRows();
    expect(ssrRows).toHaveLength(5 * REFERENCE_DURATIONS_MIN.length);
    expect(REFERENCE_WEIGHTS_KG).toEqual([60, 70, 80, 95]);
    expect(kgToRoundedLbs(60)).toBe(132);
    expect(kgToRoundedLbs(70)).toBe(154);
    expect(kgToRoundedLbs(80)).toBe(176);
    expect(kgToRoundedLbs(95)).toBe(209);

    const mod30 = ssrRows.find((r) => r.id === "upright_moderate_30m")!;
    const mod45 = ssrRows.find((r) => r.id === "upright_moderate_45m")!;
    const mod60 = ssrRows.find((r) => r.id === "upright_moderate_60m")!;
    expect(mod30.kcalByWeightKg[70]).toBe(250);
    expect(mod45.kcalByWeightKg[70]).toBe(375);
    expect(mod60.kcalByWeightKg[70]).toBe(500);
    expect(mod45.highlight).toBe(true);

    const pngRows = buildStationaryBikePngRows();
    expect(pngRows).toHaveLength(5);
    const pngMod = pngRows.find((r) => r.tierId === "upright_moderate")!;
    expect(pngMod.kcal30ByWeightKg[70]).toBe(mod30.kcalByWeightKg[70]);
    expect(pngMod.kcal60ByWeightKg[70]).toBe(mod60.kcalByWeightKg[70]);
  });

  it("serializes untouched defaults as an empty query string and round-trips custom URL params", () => {
    const defaultState = parseStationaryBikeQuery(new URLSearchParams());
    expect(buildStationaryBikeSearch(defaultState)).toBe("");

    const customPower = parseStationaryBikeQuery(
      new URLSearchParams("mode=power&watts=210&min=60&eff=22&w=175&wu=lbs"),
    );
    expect(customPower).toEqual({
      mode: "power",
      bikeType: "upright",
      effortTierId: "upright_moderate",
      weightUnit: "lbs",
      weightText: "175",
      durationText: "60",
      wattsText: "210",
      efficiencyPctText: "22",
    });
    expect(buildStationaryBikeSearch(customPower)).toBe(
      "?mode=power&watts=210&min=60&eff=22&w=175&wu=lbs",
    );

    const customAirbike = parseStationaryBikeQuery(
      new URLSearchParams("tier=airbike_hiit&w=80&min=20"),
    );
    expect(customAirbike.bikeType).toBe("airbike");
    expect(customAirbike.effortTierId).toBe("airbike_hiit");
  });
});
