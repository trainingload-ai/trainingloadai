import { describe, expect, it } from "vitest";
import { BenchmarkType } from "./zoneSettings";
import {
  calculateZoneAbsoluteValue,
  formatZoneBenchmarkReferenceValue,
  resolveExternalZoneSourceKey,
} from "./zone-editor-model";

describe("calculateZoneAbsoluteValue", () => {
  it("adds resting heart rate when computing Karvonen HRR zone boundaries", () => {
    // maxHr = 190, restingHr = 50 => HRR = 140; 50% HRR => 50 + 70 = 120 bpm
    expect(
      calculateZoneAbsoluteValue({
        benchmark: BenchmarkType.HRR,
        benchmarkVal: 140,
        restingHeartRate: 50,
        isCustom: false,
        pct: 50,
        sportType: "RUN",
        zoneType: "HEART_RATE",
      }),
    ).toBe(120);
  });

  it("rounds pace seconds before splitting minutes and seconds to prevent :60 overflow", () => {
    // 1000 / 3.337 = 299.67s => rounds to 300s => 5:00/km (not 4:60/km)
    expect(
      calculateZoneAbsoluteValue({
        benchmark: BenchmarkType.CS,
        benchmarkVal: 3.337,
        isCustom: false,
        pct: 100,
        sportType: "RUN",
        zoneType: "PACE",
      }),
    ).toBe("5:00/km");
  });

  it("formats cycling speed and imperial running pace in the reference column", () => {
    expect(
      calculateZoneAbsoluteValue({
        benchmark: BenchmarkType.TP,
        benchmarkVal: 10,
        isCustom: false,
        pct: 90,
        sportType: "CYCLING",
        zoneType: "PACE",
        systemUnit: "metric",
      }),
    ).toBe("32.4 km/h");
    expect(
      calculateZoneAbsoluteValue({
        benchmark: BenchmarkType.TP,
        benchmarkVal: 10,
        isCustom: false,
        pct: 100,
        sportType: "CYCLING",
        zoneType: "PACE",
        systemUnit: "imperial",
      }),
    ).toBe("22.4 mi/h");
    expect(
      calculateZoneAbsoluteValue({
        benchmark: BenchmarkType.TP,
        benchmarkVal: 3.000116953875632,
        isCustom: false,
        pct: 100,
        sportType: "RUN",
        zoneType: "PACE",
        systemUnit: "imperial",
      }),
    ).toBe("8:56/mi");
  });
});

describe("formatZoneBenchmarkReferenceValue", () => {
  it("formats power and heart rate with integer rounding and units", () => {
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 189.4,
        zoneType: "POWER",
        sportType: "CYCLING",
      }),
    ).toBe("189 W");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 171.6,
        zoneType: "HEART_RATE",
        sportType: "RUN",
      }),
    ).toBe("172 bpm");
  });

  it("formats running pace, swimming pace, and cycling speed across metric and imperial units", () => {
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 3.000116953875632,
        zoneType: "PACE",
        sportType: "RUN",
        systemUnit: "metric",
      }),
    ).toBe("5:33/km");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 3.000116953875632,
        zoneType: "PACE",
        sportType: "RUN",
        systemUnit: "imperial",
      }),
    ).toBe("8:56/mi");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 1.25,
        zoneType: "PACE",
        sportType: "SWIM",
        systemUnit: "metric",
      }),
    ).toBe("1:20/100m");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 10,
        zoneType: "PACE",
        sportType: "CYCLING",
        systemUnit: "metric",
      }),
    ).toBe("36.0 km/h");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 10,
        zoneType: "PACE",
        sportType: "CYCLING",
        systemUnit: "imperial",
      }),
    ).toBe("22.4 mi/h");
  });

  it("falls back to an em dash for missing or non-positive values", () => {
    expect(
      formatZoneBenchmarkReferenceValue({
        value: 0,
        zoneType: "POWER",
        sportType: "CYCLING",
      }),
    ).toBe("—");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: undefined,
        zoneType: "PACE",
        sportType: "RUN",
      }),
    ).toBe("—");
    expect(
      formatZoneBenchmarkReferenceValue({
        value: Number.NaN,
        zoneType: "HEART_RATE",
        sportType: "RUN",
      }),
    ).toBe("—");
  });
});

describe("resolveExternalZoneSourceKey", () => {
  it("hides redundant manual or empty sources on the manual zone editor", () => {
    expect(resolveExternalZoneSourceKey(null)).toBeNull();
    expect(resolveExternalZoneSourceKey({})).toBeNull();
    expect(
      resolveExternalZoneSourceKey({ changeSource: "USER_MANUAL" }),
    ).toBeNull();
  });

  it("retains external provider or system-synced sources when present", () => {
    expect(
      resolveExternalZoneSourceKey({
        changeSource: "SYSTEM_IMPORTED",
        originProvider: "intervals_icu",
      }),
    ).toBe("intervals_icu");
    expect(
      resolveExternalZoneSourceKey({ changeSource: "SYSTEM_IMPORTED" }),
    ).toBe("imported");
    expect(
      resolveExternalZoneSourceKey({ changeSource: "SYSTEM_CALCULATED" }),
    ).toBe("auto");
  });
});
