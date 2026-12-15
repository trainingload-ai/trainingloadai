import { describe, expect, it } from "vitest";
import {
  COOPER_AGE_NORMS,
  COOPER_DEFAULTS,
  COOPER_DISTANCE_UNITS,
  COOPER_EXPERIENCED_NORMS,
  COOPER_MAX_AGE,
  COOPER_MAX_DISTANCE_M,
  COOPER_MIN_AGE,
  COOPER_MIN_DISTANCE_M,
  COOPER_SEXES,
  COOPER_UNIT_BOUNDS,
  buildTrackPacingRows,
  calculateCooper12Min,
  calculateCooper15Mile,
  calculateCooperTargetVo2,
  classifyCooperBand,
  classifyCooperDistance,
  convertCooperDistanceText,
  createDefaultCooperQueryState,
  distanceToMeters,
  formatCooperClock,
  formatCooperPace,
  parseCooperAge,
  parseCooperDistanceInput,
  parseCooperQuery,
  parseMile15TimeToSeconds,
  parseTargetVo2Input,
  serializeCooperQuery,
} from "./cooper-test";

describe("cooper-test math engine", () => {
  it("computes the exact default 12-minute run result (Male / Age 30 / 2,400 m)", () => {
    const result = calculateCooper12Min({
      distanceM: 2400,
      sex: "male",
      age: 30,
    });
    expect(result).not.toBeNull();
    expect(result!.vo2Max).toBe(42.4);
    expect(result!.rating).toBe("good");
    expect(result!.normRow.bracketId).toBe("30-39");
    expect(result!.normRow.goodMin).toBe(2300);
    expect(result!.normRow.goodMax).toBe(2700);
    expect(formatCooperPace(result!.paceSecPerKm)).toBe("5:00");
    expect(formatCooperPace(result!.paceSecPerMi)).toBe("8:03");
    expect(result!.masKmh).toBeCloseTo(12.0, 2);
    expect(result!.masMps).toBeCloseTo(3.3333, 3);
    expect(formatCooperPace(result!.lap400mSec)).toBe("2:00");
    expect(result!.laps400m).toBeCloseTo(6.0, 5);
    expect(result!.equivalent5kSec).not.toBeNull();
    expect(result!.equivalent10kSec).not.toBeNull();
    expect(formatCooperClock(result!.equivalent5kSec!)).toBe("26:10");
    expect(formatCooperClock(result!.equivalent10kSec!)).toBe("54:19");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=km&d=2.4&m=12&s=0",
    );
    expect(result!.vdotHref).toBe("/vdot-calculator?d=2400&t=720&unit=km");
  });

  it("computes exact Target VO2max -> Required Distance (default 50 mL/kg/min)", () => {
    const result = calculateCooperTargetVo2({
      targetVo2Max: 50,
      sex: "male",
      age: 30,
    });
    expect(result).not.toBeNull();
    expect(Math.round(result!.requiredDistanceM)).toBe(2741);
    expect(result!.requiredDistanceKm).toBeCloseTo(2.7414, 3);
    expect(result!.requiredDistanceMiles).toBeCloseTo(1.7034, 3);
    expect(result!.requiredLaps400m).toBeCloseTo(6.8535, 3);
    expect(formatCooperPace(result!.paceSecPerKm)).toBe("4:23");
    expect(formatCooperPace(result!.paceSecPerMi)).toBe("7:03");
    expect(formatCooperPace(result!.lap400mSec)).toBe("1:45");
    expect(result!.rating).toBe("excellent");
  });

  it("computes exact Cooper 1.5-Mile Run VO2max (default 12:00)", () => {
    const result = calculateCooper15Mile({
      totalSeconds: 720,
      sex: "male",
      age: 30,
    });
    expect(result).not.toBeNull();
    expect(result!.vo2Max).toBe(43.8);
    expect(formatCooperPace(result!.paceSecPerKm)).toBe("4:58");
    expect(formatCooperPace(result!.paceSecPerMi)).toBe("8:00");
    expect(result!.rating).toBe("good");
    expect(result!.normRow.bracketId).toBe("30-39");
  });

  it("verifies contiguous gap-free boundaries across every Cooper Institute age/sex bracket", () => {
    for (const sex of COOPER_SEXES) {
      const rows = COOPER_AGE_NORMS[sex];
      expect(rows).toHaveLength(7);
      // Verify full age coverage 13..100 with zero gaps
      for (let age = COOPER_MIN_AGE; age <= COOPER_MAX_AGE; age += 1) {
        const { normRow } = classifyCooperDistance(2400, sex, age);
        expect(age).toBeGreaterThanOrEqual(normRow.minAge);
        expect(age).toBeLessThanOrEqual(normRow.maxAge);
      }

      for (const row of rows) {
        expect(row.poorMin).toBeLessThan(row.fairMin);
        expect(row.fairMin).toBeLessThan(row.goodMin);
        expect(row.goodMin).toBeLessThan(row.goodMax);

        // Exact boundary checks at every threshold
        expect(classifyCooperBand(row.poorMin - 1, row)).toBe("very_poor");
        expect(classifyCooperBand(row.poorMin, row)).toBe("poor");
        expect(classifyCooperBand(row.fairMin - 1, row)).toBe("poor");
        expect(classifyCooperBand(row.fairMin, row)).toBe("fair");
        expect(classifyCooperBand(row.goodMin - 1, row)).toBe("fair");
        expect(classifyCooperBand(row.goodMin, row)).toBe("good");
        expect(classifyCooperBand(row.goodMax, row)).toBe("good");
        expect(classifyCooperBand(row.goodMax + 1, row)).toBe("excellent");
      }
    }

    for (const exp of COOPER_EXPERIENCED_NORMS) {
      expect(classifyCooperBand(exp.poorMin - 1, exp)).toBe("very_poor");
      expect(classifyCooperBand(exp.poorMin, exp)).toBe("poor");
      expect(classifyCooperBand(exp.fairMin - 1, exp)).toBe("poor");
      expect(classifyCooperBand(exp.fairMin, exp)).toBe("fair");
      expect(classifyCooperBand(exp.goodMin - 1, exp)).toBe("fair");
      expect(classifyCooperBand(exp.goodMin, exp)).toBe("good");
      expect(classifyCooperBand(exp.goodMax, exp)).toBe("good");
      expect(classifyCooperBand(exp.goodMax + 1, exp)).toBe("excellent");
    }
  });

  it("aligns per-unit bounds inside [800 m, 4,500 m] and auto-clamps unit conversions cleanly", () => {
    for (const unit of COOPER_DISTANCE_UNITS) {
      const bounds = COOPER_UNIT_BOUNDS[unit];
      const minMeters = distanceToMeters(bounds.min, unit);
      const maxMeters = distanceToMeters(bounds.max, unit);
      expect(minMeters).toBeGreaterThanOrEqual(COOPER_MIN_DISTANCE_M);
      expect(maxMeters).toBeLessThanOrEqual(COOPER_MAX_DISTANCE_M);
      expect(parseCooperDistanceInput(String(bounds.min), unit)).not.toBeNull();
      expect(parseCooperDistanceInput(String(bounds.max), unit)).not.toBeNull();
    }

    // Extreme boundary toggle: 800 m and 4,500 m across every unit pair must NEVER go invalid
    for (const edgeMeters of ["800", "2400", "4500"]) {
      for (const toUnit of COOPER_DISTANCE_UNITS) {
        const converted = convertCooperDistanceText(edgeMeters, "m", toUnit);
        expect(
          parseCooperDistanceInput(converted, toUnit),
          `Expected ${edgeMeters} m -> ${converted} ${toUnit} to stay valid`,
        ).not.toBeNull();

        // Round-trip to every other unit
        for (const nextUnit of COOPER_DISTANCE_UNITS) {
          const second = convertCooperDistanceText(converted, toUnit, nextUnit);
          expect(
            parseCooperDistanceInput(second, nextUnit),
            `Expected ${converted} ${toUnit} -> ${second} ${nextUnit} to stay valid`,
          ).not.toBeNull();
        }
      }
    }
  });

  it("enforces strict physiological validation bounds across all inputs", () => {
    expect(parseCooperAge("12")).toBeNull();
    expect(parseCooperAge("13")).toBe(13);
    expect(parseCooperAge("100")).toBe(100);
    expect(parseCooperAge("101")).toBeNull();
    expect(parseCooperAge("30.5")).toBeNull();

    expect(parseCooperDistanceInput("799", "m")).toBeNull();
    expect(parseCooperDistanceInput("800", "m")?.distanceM).toBe(800);
    expect(parseCooperDistanceInput("4500", "m")?.distanceM).toBe(4500);
    expect(parseCooperDistanceInput("4501", "m")).toBeNull();
    expect(parseCooperDistanceInput("2.80", "mi")).toBeNull();
    expect(parseCooperDistanceInput("2.79", "mi")).not.toBeNull();

    expect(parseTargetVo2Input("14.9")).toBeNull();
    expect(parseTargetVo2Input("15")).toBe(15);
    expect(parseTargetVo2Input("90")).toBe(90);
    expect(parseTargetVo2Input("90.1")).toBeNull();

    expect(parseMile15TimeToSeconds("5:59")).toBeNull();
    expect(parseMile15TimeToSeconds("6:00")).toBe(360);
    expect(parseMile15TimeToSeconds("30:00")).toBe(1800);
    expect(parseMile15TimeToSeconds("30:01")).toBeNull();
    expect(parseMile15TimeToSeconds("12:60")).toBeNull();
  });

  it("builds accurate 400m track pacing reference rows", () => {
    const rows = buildTrackPacingRows();
    expect(rows.map((r) => r.distanceM)).toEqual([2000, 2400, 2800, 3000, 3200]);
    const row2400 = rows.find((r) => r.distanceM === 2400)!;
    expect(row2400.laps400m).toBe(6);
    expect(formatCooperPace(row2400.lap400mSec)).toBe("2:00");
    expect(formatCooperPace(row2400.paceSecPerKm)).toBe("5:00");
    expect(row2400.vo2Max).toBeCloseTo(42.3675, 3);

    const row3000 = rows.find((r) => r.distanceM === 3000)!;
    expect(row3000.laps400m).toBe(7.5);
    expect(formatCooperPace(row3000.lap400mSec)).toBe("1:36");
    expect(formatCooperPace(row3000.paceSecPerKm)).toBe("4:00");
    expect(row3000.vo2Max).toBeCloseTo(55.781, 2);
  });

  it("keeps clean param-free default URL and round-trips query state for all 3 modes", () => {
    expect(serializeCooperQuery(createDefaultCooperQueryState())).toBe("");

    const q1 = "?mode=12min&unit=laps&dist=7.5&sex=female&age=35";
    const parsed1 = parseCooperQuery(q1);
    expect(parsed1.mode).toBe("12min");
    expect(parsed1.unit).toBe("laps");
    expect(parsed1.distanceText).toBe("7.5");
    expect(parsed1.sex).toBe("female");
    expect(parsed1.ageText).toBe("35");
    expect(serializeCooperQuery(parsed1)).toBe(q1);

    const q2 = "?mode=target&vo2=55&sex=male&age=28";
    const parsed2 = parseCooperQuery(q2);
    expect(parsed2.mode).toBe("target");
    expect(parsed2.targetVo2Text).toBe("55");
    expect(serializeCooperQuery(parsed2)).toBe(q2);

    const q3 = "?mode=mile15&time=10%3A30&sex=female&age=42";
    const parsed3 = parseCooperQuery(q3);
    expect(parsed3.mode).toBe("mile15");
    expect(parsed3.mile15TimeText).toBe("10:30");
    expect(serializeCooperQuery(parsed3)).toBe(q3);

    // Invalid query params fall back gracefully to defaults
    const bad = parseCooperQuery("?mode=bogus&unit=yards&dist=99999&age=5&sex=other");
    expect(bad).toEqual(COOPER_DEFAULTS);
  });
});
