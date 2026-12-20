import { describe, expect, it } from "vitest";
import {
  COMMON_RACE_DISTANCES,
  buildConversionRows,
  buildPrintableConversionRows,
  buildUltra100kPaceRows,
  conversionRow,
  conversionSplitsHref,
  readConversionPace,
  searchConversionRows,
  PACE_CONVERSION_RANGES,
} from "./pace-conversion";
import { KM_PER_MILE, parsePaceCalculatorQuery, calculatePace } from "./running-pace";

describe("race pace conversion", () => {
  it("looks up exact paces and speeds in both unit systems or the selected one", () => {
    const rows = buildConversionRows();
    expect(
      searchConversionRows(rows, "5:30").rows.map((row) => row.matchedUnit),
    ).toEqual(["mi", "km"]);
    expect(searchConversionRows(rows, "5:30", "mi").rows[0]).toMatchObject({
      km: "3:25",
      mi: "5:30",
      matchedUnit: "mi",
    });
    expect(searchConversionRows(rows, "5:30", "km").rows[0]).toMatchObject({
      km: "5:30",
      mi: "8:51",
      matchedUnit: "km",
    });
    expect(searchConversionRows(rows, "12 mph").rows[0]).toMatchObject({
      mph: "12.00",
      matchedUnit: "mph",
    });
    expect(searchConversionRows(rows, "12", "km").rows[0]).toMatchObject({
      kph: "12.00",
      km: "5:00",
    });
    expect(searchConversionRows(rows, " 5:30 min/mile ").rows[0].mi).toBe(
      "5:30",
    );
    expect(searchConversionRows(rows, "0").rows).toEqual([]);
    expect(searchConversionRows(rows, "5:99").rows).toEqual([]);
    expect(searchConversionRows(rows, "").rows).toHaveLength(143);
    expect(
      PACE_CONVERSION_RANGES.find((range) => range.value === "fast")?.details,
    ).toBe("2:50–4:30 /km · 4:34–7:15 /mile");
  });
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
    expect(COMMON_RACE_DISTANCES).toHaveLength(16);
    const byName = Object.fromEntries(
      COMMON_RACE_DISTANCES.map((d) => [d.name, d.km]),
    );
    expect(byName["50K"]).toBe(50);
    expect((byName["50K"] / KM_PER_MILE).toFixed(2)).toBe("31.07");
    expect(byName["50 Miles"].toFixed(2)).toBe("80.47");
    expect((byName["50 Miles"] / KM_PER_MILE).toFixed(2)).toBe("50.00");
    expect(byName["100K"]).toBe(100);
    expect((byName["100K"] / KM_PER_MILE).toFixed(2)).toBe("62.14");
    expect(byName["100 Miles"].toFixed(2)).toBe("160.93");
    expect((byName["100 Miles"] / KM_PER_MILE).toFixed(2)).toBe("100.00");
  });

  it("computes exact 100K finish-time paces across 8h to 24h targets", () => {
    const ultraRows = buildUltra100kPaceRows();
    expect(ultraRows).toHaveLength(6);
    expect(ultraRows.map((row) => [row.hours, row.paceKm, row.paceMi])).toEqual([
      [8, "4:48", "7:43"],
      [10, "6:00", "9:39"],
      [12, "7:12", "11:35"],
      [15, "9:00", "14:29"],
      [18, "10:48", "17:23"],
      [24, "14:24", "23:10"],
    ]);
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
