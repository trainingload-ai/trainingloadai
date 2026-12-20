import { describe, expect, it } from "vitest";
import {
  HIKING_DEFAULTS,
  HIKING_LIMITS,
  buildHikingPublicSearch,
  buildHikingReferenceRows,
  calculateHikingCalories,
  computeGradeFromElevation,
  convertHikingDistance,
  convertHikingElevation,
  convertHikingWeight,
  downhillMetabolicFactor,
  parseHikingNumber,
  parseHikingPublicQuery,
} from "./hiking-calories";

describe("hiking calories Pandolf 1977 + downhill math engine", () => {
  it("matches Truth Case 1: Default day hike (70kg + 5kg pack, 4.5 km/h, +5% grade, Dirt 1.1, 120 min)", () => {
    const result = calculateHikingCalories({
      bodyWeightKg: 70,
      packWeightKg: 5,
      speedKmh: 4.5,
      gradePct: 5,
      terrainId: "dirt",
      durationMinutes: 120,
    });
    expect(result).not.toBeNull();
    expect(result!.metabolicWatts).toBeCloseTo(479.6, 1);
    expect(Math.round(result!.kcalPerHour)).toBe(412);
    expect(Math.round(result!.totalKcal)).toBe(825);
    expect(Math.round(result!.netKcal)).toBe(644);
    expect(result!.distanceKm).toBeCloseTo(9.0, 5);
    expect(result!.carbsPerHourMin).toBe(30);
    expect(result!.carbsPerHourMax).toBe(60);
  });

  it("matches Truth Case 2: Flat light (70kg + 0kg pack, 4.8 km/h, 0% grade, Paved 1.0, 60 min)", () => {
    const result = calculateHikingCalories({
      bodyWeightKg: 70,
      packWeightKg: 0,
      speedKmh: 4.8,
      gradePct: 0,
      terrainId: "paved",
      durationMinutes: 60,
    });
    expect(result).not.toBeNull();
    expect(result!.metabolicWatts).toBeCloseTo(291.7, 1);
    expect(Math.round(result!.kcalPerHour)).toBe(251);
    expect(Math.round(result!.totalKcal)).toBe(251);
  });

  it("matches Truth Case 3: Heavy steep (80kg + 15kg pack, 4.0 km/h, +8% grade, Rocky 1.2, 180 min)", () => {
    const result = calculateHikingCalories({
      bodyWeightKg: 80,
      packWeightKg: 15,
      speedKmh: 4.0,
      gradePct: 8,
      terrainId: "rocky",
      durationMinutes: 180,
    });
    expect(result).not.toBeNull();
    expect(result!.metabolicWatts).toBeCloseTo(692.5, 1);
    expect(Math.round(result!.kcalPerHour)).toBe(595);
    expect(Math.round(result!.totalKcal)).toBe(1786);
  });

  it("matches Truth Case 4: Gentle downhill (70kg + 5kg pack, 5.0 km/h, -6% grade, Dirt 1.1, 60 min)", () => {
    const result = calculateHikingCalories({
      bodyWeightKg: 70,
      packWeightKg: 5,
      speedKmh: 5.0,
      gradePct: -6,
      terrainId: "dirt",
      durationMinutes: 60,
    });
    expect(result).not.toBeNull();
    expect(result!.downhillFactor).toBeCloseTo(0.85, 6);
    expect(result!.metabolicWatts).toBeCloseTo(292.8, 1);
    expect(Math.round(result!.kcalPerHour)).toBe(252);
    expect(Math.round(result!.totalKcal)).toBe(252);
  });

  it("applies steep downhill braking rebound below -10% grade", () => {
    expect(downhillMetabolicFactor(0)).toBe(1);
    expect(downhillMetabolicFactor(-10)).toBeCloseTo(0.75, 6);
    expect(downhillMetabolicFactor(-16)).toBeCloseTo(0.84, 6);
    expect(downhillMetabolicFactor(-20)).toBeCloseTo(0.9, 6);

    const moderate = calculateHikingCalories({
      bodyWeightKg: 70,
      packWeightKg: 5,
      speedKmh: 4.5,
      gradePct: -10,
      terrainId: "dirt",
      durationMinutes: 60,
    })!;
    const steep = calculateHikingCalories({
      bodyWeightKg: 70,
      packWeightKg: 5,
      speedKmh: 4.5,
      gradePct: -20,
      terrainId: "dirt",
      durationMinutes: 60,
    })!;
    expect(steep.metabolicWatts).toBeGreaterThan(moderate.metabolicWatts);
  });

  it("computes average grade from distance and elevation gain and clamps to valid bounds", () => {
    expect(computeGradeFromElevation(9, 450)).toBeCloseTo(5, 6);
    expect(computeGradeFromElevation(10, -600)).toBeCloseTo(-6, 6);
    expect(computeGradeFromElevation(1, 500)).toBe(HIKING_LIMITS.gradePct.max);
    expect(computeGradeFromElevation(1, -500)).toBe(HIKING_LIMITS.gradePct.min);
  });

  it("converts weight, distance, and elevation units cleanly", () => {
    expect(convertHikingWeight(70, "kg", "lb")).toBeCloseTo(154.3, 1);
    expect(convertHikingWeight(154.3, "lb", "kg")).toBeCloseTo(70.0, 1);
    expect(convertHikingDistance(4.5, "km", "mi")).toBeCloseTo(2.8, 1);
    expect(convertHikingElevation(450, "m", "ft")).toBe(1476);
  });

  it("rejects out-of-range and malformed inputs cleanly", () => {
    expect(parseHikingNumber("", HIKING_LIMITS.bodyWeightKg)).toEqual({
      ok: false,
      code: "empty",
    });
    expect(parseHikingNumber("abc", HIKING_LIMITS.bodyWeightKg)).toEqual({
      ok: false,
      code: "invalid_format",
    });
    expect(parseHikingNumber("-5", HIKING_LIMITS.packWeightKg)).toEqual({
      ok: false,
      code: "invalid_format",
    });
    expect(parseHikingNumber("-6", HIKING_LIMITS.gradePct, true)).toEqual({
      ok: true,
      value: -6,
    });
    expect(parseHikingNumber("45", HIKING_LIMITS.packWeightKg)).toEqual({
      ok: false,
      code: "out_of_range",
    });
    expect(
      calculateHikingCalories({
        bodyWeightKg: 10,
        packWeightKg: 5,
        speedKmh: 4.5,
        gradePct: 5,
        terrainId: "dirt",
        durationMinutes: 120,
      }),
    ).toBeNull();
  });

  it("builds reference rows containing the 4 canonical scenarios", () => {
    const rows = buildHikingReferenceRows();
    expect(rows).toHaveLength(6);
    const defaultRow = rows.find((r) => r.isDefault);
    expect(defaultRow?.id).toBe("dayHike");
    expect(Math.round(defaultRow!.totalKcal)).toBe(825);
    expect(Math.round(defaultRow!.netKcal)).toBe(644);
  });

  it("enforces privacy invariant: body weight is never read from or written to share URLs", () => {
    const query = buildHikingPublicSearch({
      packWeightKgText: "15",
      speedKmhText: "4",
      gradePctText: "8",
      terrainId: "rocky",
      durationMinutesText: "180",
    });
    expect(query).toContain("pack=15");
    expect(query).toContain("terrain=rocky");
    expect(query).not.toMatch(/weight|body|bw|kg|lb/i);

    const parsed = parseHikingPublicQuery(
      new URLSearchParams("weight=99&bw=88&pack=10&grade=-6&terrain=gravel&dur=90"),
    );
    expect(parsed).toEqual({
      packWeightKgText: "10",
      speedKmhText: HIKING_DEFAULTS.speedKmhText,
      gradePctText: "-6",
      terrainId: "gravel",
      durationMinutesText: "90",
    });
    expect(
      buildHikingPublicSearch({
        packWeightKgText: HIKING_DEFAULTS.packWeightKgText,
        speedKmhText: HIKING_DEFAULTS.speedKmhText,
        gradePctText: HIKING_DEFAULTS.gradePctText,
        terrainId: HIKING_DEFAULTS.terrainId,
        durationMinutesText: HIKING_DEFAULTS.durationMinutesText,
      }),
    ).toBe("");
  });
});
