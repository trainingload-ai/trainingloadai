import { describe, expect, it } from "vitest";
import { createDefaultZoneTemplate } from "@shared/zone-validation";
import { BenchmarkType } from "./zoneSettings";
import {
  calculateZoneAbsoluteValue,
  canonicalZoneValueToDisplay,
  convertZonesOnBenchmarkSwitch,
  createDefaultZones,
  displayZoneValueToCanonical,
  formatZoneBenchmarkReferenceValue,
  getZoneEditorSportLabel,
  getZoneEditorSportOptions,
  getZoneUnit,
  mapLoadedZones,
  resolveExternalZoneSourceKey,
  validateZoneEditorRows,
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

describe("zone validation, benchmark switching, and imperial conversions", () => {
  it("rejects dirty seconds under TP and validates CUSTOM physiological bounds", () => {
    expect(
      validateZoneEditorRows({
        sportType: "RUN",
        zoneType: "PACE",
        benchmark: BenchmarkType.TP,
        zones: [{ name: "Z1", min: 315, max: 360 }],
      }),
    ).toMatchObject({ valid: false, code: "INVALID_ZONE_PERCENT_RANGE" });

    expect(
      validateZoneEditorRows({
        sportType: "RUN",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [
          { name: "Z1", min: 360, max: 420 },
          { name: "Z2", min: 310, max: 360 },
        ],
      }),
    ).toEqual({ valid: true });

    expect(
      validateZoneEditorRows({
        sportType: "SWIM",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [{ name: "Z1", min: 20, max: 35 }],
      }),
    ).toMatchObject({ valid: false, code: "INVALID_CUSTOM_PACE_RANGE" });
  });

  it("converts CUSTOM pace seconds to percentages when switching to TP instead of keeping raw seconds", () => {
    // TP = 3.333 m/s (5:00/km = 300 sec/km). Custom 300..360 sec/km => ~83%..100%
    const switched = convertZonesOnBenchmarkSwitch({
      zones: [{ name: "Z1", min: 300, max: 360, id: "1" }],
      fromBenchmark: BenchmarkType.CUSTOM,
      toBenchmark: BenchmarkType.TP,
      toBenchmarkVal: 1000 / 300,
      zoneType: "PACE",
      sportType: "RUN",
    });
    expect(switched.mode).toBe("converted");
    expect(switched.zones[0]).toMatchObject({ min: 83, max: 100 });
  });

  it("falls back to default percentage template when switching from invalid/missing benchmark", () => {
    const switched = convertZonesOnBenchmarkSwitch({
      zones: [{ name: "Z1", min: 300, max: 360, id: "1" }],
      fromBenchmark: BenchmarkType.CUSTOM,
      toBenchmark: BenchmarkType.TP,
      toBenchmarkVal: 0,
      zoneType: "PACE",
      sportType: "RUN",
    });
    expect(switched.mode).toBe("template");
    expect(switched.zones[0].min).toBeGreaterThanOrEqual(30);
    expect(switched.zones[switched.zones.length - 1].max).toBeLessThanOrEqual(160);
  });

  it("supports imperial custom pace unit labels and bidirectional conversion", () => {
    expect(
      getZoneUnit({
        isCustom: true,
        sportType: "RUN",
        zoneType: "PACE",
        systemUnit: "imperial",
      }),
    ).toBe("sec/mi");
    expect(
      getZoneUnit({
        isCustom: true,
        sportType: "SWIM",
        zoneType: "PACE",
        systemUnit: "imperial",
      }),
    ).toBe("sec/100yd");

    const secPerMi = canonicalZoneValueToDisplay({
      value: 300,
      isCustom: true,
      zoneType: "PACE",
      sportType: "RUN",
      systemUnit: "imperial",
    });
    expect(secPerMi).toBe(483);
    expect(
      displayZoneValueToCanonical({
        value: secPerMi,
        isCustom: true,
        zoneType: "PACE",
        sportType: "RUN",
        systemUnit: "imperial",
      }),
    ).toBe(300);

    expect(
      formatZoneBenchmarkReferenceValue({
        value: 1.25,
        zoneType: "PACE",
        sportType: "SWIM",
        systemUnit: "imperial",
      }),
    ).toBe("1:13/100yd");
  });

  it("includes UNKNOWN general heart rate zones alongside RUN, CYCLING, and SWIM", () => {
    expect(getZoneEditorSportOptions("HEART_RATE")).toEqual([
      "UNKNOWN",
      "RUN",
      "CYCLING",
      "SWIM",
    ]);
    expect(getZoneEditorSportOptions("POWER")).not.toContain("UNKNOWN");
    expect(
      getZoneEditorSportLabel({
        sportType: "UNKNOWN",
        t: (key) => (key === "sports.general" ? "General (Default)" : key),
      }),
    ).toBe("General (Default)");
  });

  it("generates type-specific valid default templates when stored zones are undefined or empty", () => {
    const cases = [
      {
        zoneType: "PACE",
        sportType: "RUN",
        benchmark: BenchmarkType.TP,
        benchmarkVal: 3.288915,
      },
      {
        zoneType: "HEART_RATE",
        sportType: "RUN",
        benchmark: BenchmarkType.LTHR,
        benchmarkVal: 168,
        restingHeartRate: 56,
      },
      {
        zoneType: "HEART_RATE",
        sportType: "RUN",
        benchmark: BenchmarkType.MHR,
        benchmarkVal: 190,
        restingHeartRate: 56,
      },
      {
        zoneType: "POWER",
        sportType: "CYCLING",
        benchmark: BenchmarkType.FTP,
        benchmarkVal: 240,
      },
      {
        zoneType: "PACE",
        sportType: "RUN",
        benchmark: BenchmarkType.CUSTOM,
      },
    ] as const;

    for (const ctx of cases) {
      const expected = createDefaultZoneTemplate(ctx);
      for (const loaded of [
        createDefaultZones(ctx),
        mapLoadedZones(undefined, ctx),
        mapLoadedZones([], ctx),
      ]) {
        expect(loaded.map(({ name, min, max }) => ({ name, min, max }))).toEqual(
          expected,
        );
        expect(
          validateZoneEditorRows({
            sportType: ctx.sportType,
            zoneType: ctx.zoneType,
            benchmark: ctx.benchmark,
            zones: loaded,
          }),
        ).toEqual({ valid: true });
      }
    }
  });

  it("ZN02 & WE09 boundary: flags low-threshold 30% TP=2.5 m/s and falls back to valid CUSTOM template without placeholder=1", () => {
    expect(
      validateZoneEditorRows({
        sportType: "RUN",
        zoneType: "PACE",
        benchmark: BenchmarkType.TP,
        benchmarkVal: 2.5,
        zones: [
          { name: "Z1", min: 30, max: 78 },
          { name: "Z2", min: 78, max: 88 },
        ],
      }),
    ).toMatchObject({
      valid: false,
      code: "INVALID_ZONE_PERCENT_RANGE",
      zoneIndex: 0,
    });

    const switched = convertZonesOnBenchmarkSwitch({
      zones: [
        { name: "Z1", min: 30, max: 78, id: "1" },
        { name: "Z2", min: 78, max: 88, id: "2" },
      ],
      fromBenchmark: BenchmarkType.TP,
      toBenchmark: BenchmarkType.CUSTOM,
      fromBenchmarkVal: 2.5,
      toBenchmarkVal: 1, // legacy placeholder must never produce 1282-1538 sec/km
      zoneType: "PACE",
      sportType: "RUN",
    });
    expect(switched.mode).toBe("template");
    expect(switched.zones[0]).toMatchObject({ min: 360, max: 420 });
    expect(
      validateZoneEditorRows({
        sportType: "RUN",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: switched.zones,
      }),
    ).toEqual({ valid: true });
  });

  it("ZN03: aligns imperial and decimal cycling speed zones with integer km/h storage precision", () => {
    const lowKmh = displayZoneValueToCanonical({
      value: 10,
      isCustom: true,
      zoneType: "PACE",
      sportType: "CYCLING",
      systemUnit: "imperial",
    });
    const highKmh = displayZoneValueToCanonical({
      value: 20,
      isCustom: true,
      zoneType: "PACE",
      sportType: "CYCLING",
      systemUnit: "imperial",
    });
    expect(lowKmh).toBe(16);
    expect(highKmh).toBe(32);

    const collideLow = displayZoneValueToCanonical({
      value: 19.9,
      isCustom: true,
      zoneType: "PACE",
      sportType: "CYCLING",
      systemUnit: "imperial",
    });
    const collideHigh = displayZoneValueToCanonical({
      value: 20,
      isCustom: true,
      zoneType: "PACE",
      sportType: "CYCLING",
      systemUnit: "imperial",
    });
    expect(collideLow).toBe(32);
    expect(collideHigh).toBe(32);
    expect(
      validateZoneEditorRows({
        sportType: "CYCLING",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [{ name: "Z1", min: collideLow, max: collideHigh }],
      }),
    ).toMatchObject({ valid: false, code: "INVALID_ZONE_MONOTONICITY" });

    // Metric 20.1-20.4 km/h rounds to 20-20 and is rejected before submit
    expect(
      validateZoneEditorRows({
        sportType: "CYCLING",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [{ name: "Z1", min: 20.1, max: 20.4 }],
      }),
    ).toMatchObject({ valid: false, code: "INVALID_ZONE_MONOTONICITY" });
  });

  it("ZN04: validates single cycling 5-9 km/h zone consistently with multi-zone", () => {
    expect(
      validateZoneEditorRows({
        sportType: "CYCLING",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [{ name: "Z1", min: 5, max: 9 }],
      }),
    ).toEqual({ valid: true });

    expect(
      validateZoneEditorRows({
        sportType: "CYCLING",
        zoneType: "PACE",
        benchmark: BenchmarkType.CUSTOM,
        zones: [
          { name: "Z1", min: 5, max: 9 },
          { name: "Z2", min: 9, max: 15 },
        ],
      }),
    ).toEqual({ valid: true });
  });
});
