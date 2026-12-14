import { describe, expect, it } from "vitest";
import {
  DEFAULT_DURATION_MIN,
  DEFAULT_RPE_CALCULATOR_STATE,
  DEFAULT_RPE_VALUE,
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
  RPE_BORG_BANDS,
  RPE_LEVEL_MAP,
  RPE_VALUES,
  SRPE_LOAD_TIER_BOUNDS,
  buildRpeScaleSearch,
  calculateSessionRpe,
  calculateSessionRpeLoadAu,
  classifySrpeLoadTier,
  getBandIdForRpe,
  getRpeLevelMapping,
  isValidDurationMinutes,
  isValidRpeValue,
  parseRpeScaleQuery,
} from "./rpe-scale";

describe("rpe-scale Foster 1998 sRPE & Borg mapping engine", () => {
  it("computes the default prefilled state (RPE 6 × 45 min = 270 AU, Moderate, Borg 15)", () => {
    const result = calculateSessionRpe(DEFAULT_RPE_VALUE, DEFAULT_DURATION_MIN);
    expect(result).not.toBeNull();
    expect(result?.rpe).toBe(6);
    expect(result?.durationMin).toBe(45);
    expect(result?.srpeLoadAu).toBe(270);
    expect(result?.loadTier).toBe("moderate");
    expect(result?.mapping.borgDisplay).toBe("15");
    expect(result?.mapping.approxHrDisplay).toBe("150");
    expect(result?.mapping.zoneKey).toBe("zone3_4");
    expect(result?.mapping.hrPctDisplay).toBe("80–88%");
    expect(result?.mapping.bandId).toBe("band_6_7");
  });

  it("classifies sRPE load tiers contiguously with zero gaps at every boundary", () => {
    expect(classifySrpeLoadTier(0)).toBe("recovery");
    expect(classifySrpeLoadTier(149)).toBe("recovery");
    expect(classifySrpeLoadTier(149.9)).toBe("recovery");
    expect(classifySrpeLoadTier(150)).toBe("moderate");
    expect(classifySrpeLoadTier(270)).toBe("moderate");
    expect(classifySrpeLoadTier(300)).toBe("moderate");
    expect(classifySrpeLoadTier(300.1)).toBe("hard");
    expect(classifySrpeLoadTier(301)).toBe("hard");
    expect(classifySrpeLoadTier(500)).toBe("hard");
    expect(classifySrpeLoadTier(500.1)).toBe("very_high");
    expect(classifySrpeLoadTier(501)).toBe("very_high");
    expect(classifySrpeLoadTier(1800)).toBe("very_high");
    expect(SRPE_LOAD_TIER_BOUNDS.map((b) => b.tier)).toEqual([
      "recovery",
      "moderate",
      "hard",
      "very_high",
    ]);
  });

  it("maps every integer RPE 1–10 cleanly to Borg 6–20, approx HR (Borg × 10), HR zone, and table band", () => {
    expect(RPE_VALUES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const expectedBorg: Record<number, string> = {
      1: "6–7",
      2: "9",
      3: "10–11",
      4: "12",
      5: "13",
      6: "15",
      7: "16",
      8: "17",
      9: "18",
      10: "19–20",
    };

    for (const rpe of RPE_VALUES) {
      const mapping = getRpeLevelMapping(rpe);
      expect(mapping.rpe).toBe(rpe);
      expect(mapping.borgDisplay).toBe(expectedBorg[rpe]);
      expect(mapping.approxHrMin).toBe(mapping.borgMin * 10);
      expect(mapping.approxHrMax).toBe(mapping.borgMax * 10);
      expect(mapping.hrPctMin).toBeLessThan(mapping.hrPctMax);
      expect(getBandIdForRpe(rpe)).toBe(mapping.bandId);
    }
  });

  it("covers all 10 integer RPE values across the 6 Borg comparison bands without overlap", () => {
    expect(RPE_BORG_BANDS).toHaveLength(6);
    expect(RPE_BORG_BANDS.map((b) => b.rpeRange)).toEqual([
      "1",
      "2–3",
      "4–5",
      "6–7",
      "8–9",
      "10",
    ]);
    expect(RPE_BORG_BANDS.map((b) => b.borgRange)).toEqual([
      "6–7",
      "9–11",
      "12–13",
      "14–16",
      "17–18",
      "19–20",
    ]);

    const covered = RPE_BORG_BANDS.flatMap((b) => b.rpeValues);
    expect(covered).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const rpe of RPE_VALUES) {
      const band = RPE_BORG_BANDS.find((b) => b.id === RPE_LEVEL_MAP[rpe].bandId);
      expect(band?.rpeValues).toContain(rpe);
    }
  });

  it("validates RPE and duration boundaries strictly", () => {
    expect(isValidRpeValue(1)).toBe(true);
    expect(isValidRpeValue(10)).toBe(true);
    expect(isValidRpeValue(0)).toBe(false);
    expect(isValidRpeValue(11)).toBe(false);
    expect(isValidRpeValue(5.5)).toBe(false);
    expect(isValidRpeValue(null)).toBe(false);

    expect(isValidDurationMinutes(MIN_DURATION_MIN)).toBe(true);
    expect(isValidDurationMinutes(MAX_DURATION_MIN)).toBe(true);
    expect(isValidDurationMinutes(0)).toBe(false);
    expect(isValidDurationMinutes(-10)).toBe(false);
    expect(isValidDurationMinutes(601)).toBe(false);
    expect(isValidDurationMinutes(Number.NaN)).toBe(false);
    expect(isValidDurationMinutes(null)).toBe(false);

    expect(calculateSessionRpeLoadAu(0, 45)).toBeNull();
    expect(calculateSessionRpeLoadAu(6, 0)).toBeNull();
    expect(calculateSessionRpeLoadAu(6, 601)).toBeNull();
    expect(calculateSessionRpe(10, 60)?.srpeLoadAu).toBe(600);
    expect(calculateSessionRpe(10, 60)?.loadTier).toBe("very_high");
  });

  it("returns an empty query string on untouched default state and round-trips custom query params", () => {
    expect(buildRpeScaleSearch(DEFAULT_RPE_CALCULATOR_STATE)).toBe("");
    expect(buildRpeScaleSearch({ rpe: 8, durationMin: 60 })).toBe(
      "?rpe=8&duration=60",
    );
    expect(parseRpeScaleQuery("?rpe=8&duration=60")).toEqual({
      rpe: 8,
      durationMin: 60,
    });
    expect(parseRpeScaleQuery("?rpe=99&duration=-5")).toEqual(
      DEFAULT_RPE_CALCULATOR_STATE,
    );
    expect(parseRpeScaleQuery("")).toEqual(DEFAULT_RPE_CALCULATOR_STATE);
  });
});
