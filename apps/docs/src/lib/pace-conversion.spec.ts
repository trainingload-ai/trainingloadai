import { describe, expect, it } from "vitest";
import {
  COMMON_RACE_DISTANCES,
  buildConversionRows,
  buildPrintableConversionRows,
  conversionRow,
  conversionSplitsHref,
  readConversionPace,
} from "./pace-conversion";
import { parsePaceCalculatorQuery, calculatePace } from "./running-pace";

describe("race pace conversion", () => {
  it("converts all four units using exact mile and race distances", () => {
    expect(conversionRow(readConversionPace("km", "5:00")!)).toMatchObject({
      km: "5:00",
      mi: "8:03",
      kph: "12.00",
      mph: "7.46",
      races: ["25:00", "50:00", "1:45:29", "3:30:59"],
    });
    expect(conversionRow(readConversionPace("mi", "8:00")!)).toMatchObject({
      km: "4:58",
      mi: "8:00",
      kph: "12.07",
      mph: "7.50",
      races: ["24:51", "49:43", "1:44:53", "3:29:45"],
    });
    expect(readConversionPace("kph", "12")).toBe(300);
    expect(readConversionPace("mph", "7.5")).toBeCloseTo(298.258172, 5);
    expect(conversionRow(readConversionPace("km", "5:30")!).mi).toBe("8:51");
  });

  it.each([
    ["km", ""],
    ["km", "5.30"],
    ["km", "5:60"],
    ["km", "0:00"],
    ["mi", "-8:00"],
    ["kph", "0"],
    ["kph", "-12"],
    ["mph", "Infinity"],
    ["mph", "1e1"],
    ["km", "20:01"],
    ["kph", "40.1"],
    ["kph", "12xyz"],
  ] as const)(
    "rejects invalid %s input %s without inventing a result",
    (unit, input) => {
      expect(readConversionPace(unit, input)).toBeNull();
    },
  );

  it("includes both chart endpoints, whole-minute paces and precise mile presets", () => {
    const rows = buildConversionRows();
    expect(rows[0].km).toBe("2:50");
    expect(rows.at(-1)?.km).toBe("9:45");
    for (const km of [
      "3:00",
      "3:30",
      "4:00",
      "4:30",
      "5:00",
      "5:30",
      "6:00",
      "6:30",
      "7:00",
      "8:00",
    ]) {
      expect(rows.some((row) => row.km === km)).toBe(true);
    }
    for (const mile of ["7:30", "8:00", "10:00"]) {
      const exact = readConversionPace("mi", mile);
      expect(rows.some((row) => row.secPerKm === exact)).toBe(true);
    }
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    expect(
      rows.every((row, i) => i === 0 || row.secPerKm > rows[i - 1].secPerKm),
    ).toBe(true);
    expect(buildPrintableConversionRows()).toHaveLength(35);
    expect(COMMON_RACE_DISTANCES).toHaveLength(12);
  });

  it.each([300, 480 / 1.609344, 3600 / (7.46 * 1.609344)])(
    "opens the existing split calculator with the converted pace (%s)",
    (pace) => {
      const url = new URL(
        conversionSplitsHref(pace),
        "https://www.trainingload.ai",
      );
      const result = calculatePace(parsePaceCalculatorQuery(url.search));
      expect(result?.secPerKm).toBeCloseTo(pace, 1);
      expect(url.hash).toBe("#splits");
    },
  );
});
