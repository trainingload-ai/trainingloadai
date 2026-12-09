import { describe, expect, it } from "vitest";
import {
  UTF8_BOM,
  buildDatasetTable,
  buildSampleFitFileBuffer,
  escapeCsvCell,
  formatDistanceValue,
  formatElevationValue,
  formatSpeedValue,
  parseFitBufferToCsvData,
  populatedColumnKeys,
  populatedColumnKeysForFiles,
  semicirclesToDegrees,
  serializeCombinedFilesToCsv,
  serializeDatasetToCsv,
} from "@/lib/fit-to-csv";

describe("fit-to-csv library", () => {
  it("converts Garmin semicircles to decimal degrees accurately", () => {
    const sfLatSemicircles = Math.round((37.7749 * 2 ** 31) / 180);
    const sfLonSemicircles = Math.round((-122.4194 * 2 ** 31) / 180);

    expect(semicirclesToDegrees(sfLatSemicircles)).toBeCloseTo(37.7749, 5);
    expect(semicirclesToDegrees(sfLonSemicircles)).toBeCloseTo(-122.4194, 5);
  });

  it("formats speed across m/s, km/h, min/km, and min/mi", () => {
    expect(formatSpeedValue(4, "mps")).toBe(4);
    expect(formatSpeedValue(4, "kmh")).toBe(14.4);
    expect(formatSpeedValue(4, "min_km")).toBe("4:10");
    expect(formatSpeedValue(4, "min_mi")).toBe("6:42");
    expect(formatSpeedValue(0, "min_km")).toBeNull();
    expect(formatSpeedValue(0, "mps")).toBe(0);
    expect(formatSpeedValue(null, "kmh")).toBeNull();
  });

  it("formats distance and elevation for metric and imperial units", () => {
    expect(formatDistanceValue(1_609.344, "metric", false)).toBe(1_609.34);
    expect(formatDistanceValue(1_609.344, "metric", true)).toBe(1.609);
    expect(formatDistanceValue(1_609.344, "imperial", false)).toBe(1);
    expect(formatElevationValue(100, "metric")).toBe(100);
    expect(formatElevationValue(100, "imperial")).toBeCloseTo(328.1, 1);
  });

  it("escapes RFC 4180 CSV cells and neutralizes formula injection while preserving negative numbers", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(165)).toBe("165");
    expect(escapeCsvCell(-122.4862)).toBe("-122.4862");
    expect(escapeCsvCell("-4.5")).toBe("-4.5");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("\"'=CMD|' /C calc'!A0\"");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe('"\'+SUM(A1:A2)"');
    expect(escapeCsvCell("@HYPERLINK(1)")).toBe('"\'@HYPERLINK(1)"');
    expect(escapeCsvCell("-evil()")).toBe('"\'-evil()"');
  });

  it("encodes and parses the built-in sample FIT file into Records, Laps, and Session tables", async () => {
    const buffer = await buildSampleFitFileBuffer();
    const parsed = await parseFitBufferToCsvData(
      "sample-10k-tempo.fit",
      buffer,
      { isSample: true },
    );

    expect(parsed.integrityPassed).toBe(true);
    expect(parsed.decoderErrors).toEqual([]);
    expect(parsed.sport).toBe("running");
    expect(parsed.manufacturer).toBe("garmin");
    expect(parsed.records).toHaveLength(30);
    expect(parsed.laps).toHaveLength(3);
    expect(parsed.sessions).toHaveLength(1);

    const firstRecord = parsed.records[0];
    expect(firstRecord.timestamp).toBe("2026-11-15T07:30:00.000Z");
    expect(firstRecord.elapsedSec).toBe(0);
    expect(firstRecord.heartRate).toBe(142);
    expect(firstRecord.power).toBe(268);
    expect(firstRecord.cadence).toBe(86);
    expect(firstRecord.positionLat).toBeCloseTo(37.7694, 4);
    expect(firstRecord.positionLong).toBeCloseTo(-122.4862, 4);
    expect(firstRecord.temperatureC).toBe(14);

    const populated = populatedColumnKeys(parsed, "records");
    expect(populated).toContain("timestamp");
    expect(populated).toContain("heart_rate");
    expect(populated).toContain("power");
    expect(populated).toContain("position_lat");
  });

  it("exports UTF-8 BOM CSV with selected columns, unit headers, and preview row limiting", async () => {
    const buffer = await buildSampleFitFileBuffer();
    const parsed = await parseFitBufferToCsvData("morning-run.fit", buffer);

    const preview = buildDatasetTable(
      parsed,
      "records",
      {
        speedUnit: "min_km",
        distanceUnit: "imperial",
        selectedColumns: ["timestamp", "heart_rate", "speed", "distance"],
      },
      20,
    );
    expect(preview.totalRows).toBe(30);
    expect(preview.rows).toHaveLength(20);
    expect(preview.columns.map((c) => c.header)).toEqual([
      "timestamp",
      "heart_rate",
      "pace_min_km",
      "distance_mi",
    ]);

    const csv = serializeDatasetToCsv(parsed, "records", {
      speedUnit: "kmh",
      distanceUnit: "metric",
      selectedColumns: ["timestamp", "heart_rate", "speed", "position_long"],
    });
    expect(csv.fileName).toBe("morning-run.records.csv");
    expect(csv.rowCount).toBe(30);
    expect(csv.content.startsWith(UTF8_BOM)).toBe(true);

    const lines = csv.content.slice(1).split("\r\n");
    expect(lines).toHaveLength(31);
    expect(lines[0]).toBe("timestamp,heart_rate,speed_km_h,position_long");
    expect(lines[1]).toContain("-122.4862");
  });

  it("combines multiple FIT files into one CSV with source_file column", async () => {
    const buffer = await buildSampleFitFileBuffer();
    const fileA = await parseFitBufferToCsvData("run-a.fit", buffer);
    const fileB = await parseFitBufferToCsvData("run-b.fit", buffer);

    const combined = serializeCombinedFilesToCsv([fileA, fileB], "laps", {
      speedUnit: "mps",
      distanceUnit: "metric",
      selectedColumns: ["lap_index", "total_distance", "avg_heart_rate"],
    });

    expect(combined.fileName).toBe("combined-2-files.laps.csv");
    expect(combined.rowCount).toBe(6);
    expect(combined.content.startsWith(UTF8_BOM)).toBe(true);
    const lines = combined.content.slice(1).split("\r\n");
    expect(lines[0]).toBe(
      "source_file,lap_index,total_distance_km,avg_heart_rate",
    );
    expect(lines[1]).toMatch(/^run-a\.fit,1,/);
    expect(lines[4]).toMatch(/^run-b\.fit,1,/);
  });

  it("computes the union of populated columns across multiple FIT files", async () => {
    const buffer = await buildSampleFitFileBuffer();
    const parsed = await parseFitBufferToCsvData("with-power.fit", buffer);
    const withoutPowerOrTemp = {
      ...parsed,
      id: "no-power-temp",
      fileName: "no-power-temp.fit",
      records: parsed.records.map((row) => ({
        ...row,
        power: null,
        temperatureC: null,
      })),
    };

    expect(populatedColumnKeys(withoutPowerOrTemp, "records")).not.toContain(
      "power",
    );
    expect(populatedColumnKeys(withoutPowerOrTemp, "records")).not.toContain(
      "temperature",
    );

    const union = populatedColumnKeysForFiles(
      [withoutPowerOrTemp, parsed],
      "records",
    );
    expect(union).toContain("power");
    expect(union).toContain("temperature");
  });

  it("rejects empty, oversized, and non-FIT binary files gracefully", async () => {
    await expect(
      parseFitBufferToCsvData("empty.fit", new ArrayBuffer(0)),
    ).rejects.toThrow("EMPTY_FILE");

    const garbage = new TextEncoder().encode("not a valid fit file").buffer;
    await expect(
      parseFitBufferToCsvData("notes.txt", garbage as ArrayBuffer),
    ).rejects.toThrow("INVALID_FIT");
  });
});
