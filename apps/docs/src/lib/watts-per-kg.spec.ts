import { describe, expect, it } from "vitest";
import {
  COGGAN_POWER_PROFILE,
  COGGAN_TIER_IDS,
  DEFAULT_FTP_WATTS,
  DEFAULT_WEIGHT_KG,
  HEALTHY_WEIGHT_FLOOR_KG,
  KG_PER_LB,
  POWER_DURATIONS,
  WEIGHT_MAX_KG,
  WEIGHT_MAX_LBS,
  WEIGHT_MIN_KG,
  WEIGHT_MIN_LBS,
  calculateWattsPerKg,
  classifyCogganTier,
  classifyZwiftCategory,
  convertWeightText,
  createDefaultWattsPerKgState,
  evaluatePowerProfile,
  formatCogganRange,
  formatZwiftRange,
  getNextCogganTier,
  parseWattsPerKgQuery,
  parseWeightInput,
  serializeWattsPerKgQuery,
  simulateWkgImprovement,
  toWeightKg,
} from "./watts-per-kg";

describe("watts-per-kg calculation engine", () => {
  it("computes the default Male 250 W / 70 kg profile as 3.57 W/kg · Moderate (Cat 4) · Zwift Cat B", () => {
    const wkg = calculateWattsPerKg(DEFAULT_FTP_WATTS, DEFAULT_WEIGHT_KG);
    expect(wkg).not.toBeNull();
    expect(wkg!.toFixed(2)).toBe("3.57");

    const coggan = classifyCogganTier(wkg!, "male", "ftp");
    expect(coggan.id).toBe("moderate");

    const zwift = classifyZwiftCategory(wkg!);
    expect(zwift.id).toBe("B");
  });

  it("uses exact 0.45359237 kg/lb conversion and clamps cleanly across unit switches", () => {
    expect(toWeightKg(154.3235835, "lbs")).toBeCloseTo(70, 5);
    expect(toWeightKg(100, "lbs")).toBeCloseTo(100 * KG_PER_LB, 8);

    // Boundary kg -> lbs -> kg must always remain valid within unit bounds
    const minLbs = convertWeightText(String(WEIGHT_MIN_KG), "kg", "lbs");
    expect(Number(minLbs)).toBeGreaterThanOrEqual(WEIGHT_MIN_LBS);
    expect(parseWeightInput(minLbs, "lbs")).not.toBeNull();

    const maxLbs = convertWeightText(String(WEIGHT_MAX_KG), "kg", "lbs");
    expect(Number(maxLbs)).toBeLessThanOrEqual(WEIGHT_MAX_LBS);
    expect(parseWeightInput(maxLbs, "lbs")).not.toBeNull();

    const backMinKg = convertWeightText(String(WEIGHT_MIN_LBS), "lbs", "kg");
    expect(Number(backMinKg)).toBeGreaterThanOrEqual(WEIGHT_MIN_KG);
    expect(parseWeightInput(backMinKg, "kg")).not.toBeNull();

    const backMaxKg = convertWeightText(String(WEIGHT_MAX_LBS), "lbs", "kg");
    expect(Number(backMaxKg)).toBeLessThanOrEqual(WEIGHT_MAX_KG);
    expect(parseWeightInput(backMaxKg, "kg")).not.toBeNull();
  });

  it("keeps all 8 Coggan tiers contiguous with zero gaps for Male and Female across 5s, 1m, 5m, and FTP", () => {
    for (const gender of ["male", "female"] as const) {
      const rows = COGGAN_POWER_PROFILE[gender];
      expect(rows.map((r) => r.id)).toEqual([...COGGAN_TIER_IDS]);

      for (const duration of POWER_DURATIONS) {
        for (let i = 0; i < rows.length - 1; i += 1) {
          const upper = rows[i][duration];
          const lower = rows[i + 1][duration];
          expect(lower.maxExclusive).toBe(upper.min);
          expect(upper.min).toBeGreaterThan(lower.min);
        }
        expect(rows[0][duration].maxExclusive).toBeNull();
        expect(rows[rows.length - 1][duration].min).toBe(0);

        // Dense sweep across [0.50, 26.00] to confirm every value matches cleanly
        for (let scaled = 50; scaled <= 2600; scaled += 7) {
          const wkg = scaled / 100;
          const matched = classifyCogganTier(wkg, gender, duration);
          expect(wkg).toBeGreaterThanOrEqual(matched[duration].min);
          if (matched[duration].maxExclusive != null) {
            expect(wkg).toBeLessThan(matched[duration].maxExclusive);
          }
        }
      }
    }
  });

  it("matches exact Male and Female FTP Coggan thresholds at every boundary", () => {
    const maleCases: readonly [number, string][] = [
      [2.82, "untrained"],
      [2.83, "fair"],
      [3.35, "fair"],
      [3.36, "moderate"],
      [3.89, "moderate"],
      [3.9, "good"],
      [4.43, "good"],
      [4.44, "very_good"],
      [4.97, "very_good"],
      [4.98, "excellent"],
      [5.5, "excellent"],
      [5.51, "exceptional"],
      [6.03, "exceptional"],
      [6.04, "world_class"],
    ];
    for (const [wkg, expected] of maleCases) {
      expect(classifyCogganTier(wkg, "male", "ftp").id).toBe(expected);
    }

    const femaleCases: readonly [number, string][] = [
      [2.39, "untrained"],
      [2.4, "fair"],
      [2.88, "fair"],
      [2.89, "moderate"],
      [3.38, "moderate"],
      [3.39, "good"],
      [3.87, "good"],
      [3.88, "very_good"],
      [4.37, "very_good"],
      [4.38, "excellent"],
      [4.86, "excellent"],
      [4.87, "exceptional"],
      [5.35, "exceptional"],
      [5.36, "world_class"],
    ];
    for (const [wkg, expected] of femaleCases) {
      expect(classifyCogganTier(wkg, "female", "ftp").id).toBe(expected);
    }

    expect(getNextCogganTier("moderate", "male")?.id).toBe("good");
    expect(getNextCogganTier("world_class", "male")).toBeNull();
  });

  it("classifies Zwift categories A, B, C, and D contiguously", () => {
    expect(classifyZwiftCategory(2.49).id).toBe("D");
    expect(classifyZwiftCategory(2.5).id).toBe("C");
    expect(classifyZwiftCategory(3.19).id).toBe("C");
    expect(classifyZwiftCategory(3.2).id).toBe("B");
    expect(classifyZwiftCategory(3.99).id).toBe("B");
    expect(classifyZwiftCategory(4.0).id).toBe("A");
    expect(formatZwiftRange(classifyZwiftCategory(3.57))).toBe("3.20–3.99");
    expect(formatCogganRange(classifyCogganTier(3.57, "male", "ftp").ftp)).toBe(
      "3.36–3.89",
    );
  });

  it("simulates Gain Watts vs. Lose Weight accurately and flags healthy floor / >10% drop", () => {
    // Default Male 250 W / 70 kg aiming for next Coggan tier (3.90 W/kg)
    const nextTierSim = simulateWkgImprovement({
      ftpWatts: 250,
      weightKg: 70,
      gender: "male",
      targetWkg: 3.9,
    });
    expect(nextTierSim.wattsNeeded).toBeCloseTo(23, 5);
    expect(nextTierSim.weightToLoseKg).toBeCloseTo(70 - 250 / 3.9, 5);
    expect(nextTierSim.warning).toBeNull();

    // Already met target
    const metSim = simulateWkgImprovement({
      ftpWatts: 300,
      weightKg: 70,
      gender: "male",
      targetWkg: 4.0,
    });
    expect(metSim.wattsNeeded).toBe(0);
    expect(metSim.weightToLoseKg).toBe(0);
    expect(metSim.warning).toBe("already_met");

    // Below healthy floor (< 55 kg male)
    const floorSim = simulateWkgImprovement({
      ftpWatts: 250,
      weightKg: 60,
      gender: "male",
      targetWkg: 5.0,
    });
    expect(floorSim.targetWeightKg).toBeLessThan(HEALTHY_WEIGHT_FLOOR_KG.male);
    expect(floorSim.warning).toBe("below_floor");

    // > 10% weight loss but above healthy floor
    const largeDropSim = simulateWkgImprovement({
      ftpWatts: 250,
      weightKg: 80,
      gender: "male",
      targetWkg: 4.0,
    });
    expect(largeDropSim.targetWeightKg).toBeGreaterThanOrEqual(
      HEALTHY_WEIGHT_FLOOR_KG.male,
    );
    expect(largeDropSim.weightLossPercent).toBeGreaterThan(10);
    expect(largeDropSim.warning).toBe("large_drop");
  });

  it("classifies 4-duration Power Profile rider types cleanly", () => {
    const sprinter = evaluatePowerProfile({
      gender: "male",
      weightKg: 70,
      watts: { "5s": 1520, "1m": 510, "5m": 310, ftp: 250 },
    });
    expect(sprinter.riderType).toBe("sprinter");
    expect(sprinter.strongestDuration).toBe("5s");

    const puncheur = evaluatePowerProfile({
      gender: "male",
      weightKg: 70,
      watts: { "5s": 900, "1m": 670, "5m": 420, ftp: 250 },
    });
    expect(puncheur.riderType).toBe("puncheur");

    const climberTt = evaluatePowerProfile({
      gender: "male",
      weightKg: 70,
      watts: { "5s": 800, "1m": 440, "5m": 360, ftp: 325 },
    });
    expect(climberTt.riderType).toBe("climber_tt");
    expect(climberTt.strongestDuration).toBe("ftp");

    const allRounder = evaluatePowerProfile({
      gender: "male",
      weightKg: 70,
      watts: { "5s": 920, "1m": 470, "5m": 300, ftp: 250 },
    });
    expect(allRounder.riderType).toBe("all_rounder");
  });

  it("keeps untouched defaults URL-clean and round-trips custom query params", () => {
    const defaults = createDefaultWattsPerKgState();
    expect(serializeWattsPerKgQuery(defaults)).toBe("");

    const custom = {
      ...defaults,
      gender: "female" as const,
      weightUnit: "lbs" as const,
      ftpText: "215",
      weightText: "130",
      targetWkgText: "4.0",
      profileExpanded: true,
      p5sText: "780",
      p1mText: "390",
      p5mText: "255",
    };
    const search = serializeWattsPerKgQuery(custom);
    expect(search).toContain("g=female");
    expect(search).toContain("u=lbs");
    expect(search).toContain("profile=1");

    const parsed = parseWattsPerKgQuery(search);
    expect(parsed).toEqual(custom);
  });
});
