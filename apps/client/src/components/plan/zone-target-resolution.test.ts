import { describe, expect, it } from "vitest";
import { BenchmarkType } from "@/api/settings";
import {
  buildZoneBasisSnapshot,
  buildZoneResolutionContext,
  resolveHrZonePercentToBpmRange,
  resolvePowerZonePercentToWattsRange,
} from "./zone-target-resolution";

describe("zone-target-resolution", () => {
  it("returns null instead of fabricating 200/60/250 when profile thresholds are missing", () => {
    const emptyCtx = buildZoneResolutionContext("RUN", {}, []);

    expect(resolveHrZonePercentToBpmRange(60, 70, emptyCtx)).toBeNull();
    expect(
      resolveHrZonePercentToBpmRange(60, 70, {
        sportType: "RUN",
        profile: {},
        hrBenchmark: BenchmarkType.HRR,
        powerBenchmark: undefined,
        paceBenchmark: undefined,
      }),
    ).toBeNull();
    expect(
      resolveHrZonePercentToBpmRange(80, 90, {
        sportType: "RUN",
        profile: {},
        hrBenchmark: BenchmarkType.LTHR,
        powerBenchmark: undefined,
        paceBenchmark: undefined,
      }),
    ).toBeNull();

    expect(resolvePowerZonePercentToWattsRange(70, 85, emptyCtx)).toBeNull();
    expect(
      resolvePowerZonePercentToWattsRange(70, 85, {
        sportType: "CYCLING",
        profile: {},
        hrBenchmark: undefined,
        powerBenchmark: BenchmarkType.CP,
        paceBenchmark: undefined,
      }),
    ).toBeNull();

    const mhrBasis = buildZoneBasisSnapshot({
      zoneType: "HEART_RATE",
      sportType: "RUN",
      benchmark: BenchmarkType.MHR,
      profile: {},
    });
    expect(mhrBasis.benchmarkValue).toBeUndefined();
    expect(mhrBasis.benchmarkSource).toBe("UNKNOWN");

    const hrrBasis = buildZoneBasisSnapshot({
      zoneType: "HEART_RATE",
      sportType: "RUN",
      benchmark: BenchmarkType.HRR,
      profile: { maxHeartRate: 190 },
    });
    expect(hrrBasis.benchmarkValue).toBeUndefined();
    expect(hrrBasis.benchmarkSource).toBe("UNKNOWN");

    const ftpBasis = buildZoneBasisSnapshot({
      zoneType: "POWER",
      sportType: "CYCLING",
      benchmark: BenchmarkType.FTP,
      profile: {},
    });
    expect(ftpBasis.benchmarkValue).toBeUndefined();
    expect(ftpBasis.benchmarkSource).toBe("UNKNOWN");
  });

  it("resolves HR and power percentages accurately when real profile thresholds exist", () => {
    const ctx = buildZoneResolutionContext(
      "RUN",
      { maxHeartRate: 190, restingHeartRate: 50, ftp: 240, cp: 250 },
      [],
    );

    expect(resolveHrZonePercentToBpmRange(60, 70, ctx)).toEqual({
      low: 114,
      high: 133,
    });
    expect(resolvePowerZonePercentToWattsRange(75, 90, ctx)).toEqual({
      low: 180,
      high: 216,
    });
  });

  it("supports VO2MAX, TP, and CS benchmarks in buildZoneBasisSnapshot for PACE", () => {
    expect(
      buildZoneBasisSnapshot({
        zoneType: "PACE",
        sportType: "RUN",
        benchmark: BenchmarkType.VO2MAX,
        profile: { vo2max: 48.5, tp: 4.1, cs: 3.9 },
      }),
    ).toMatchObject({
      benchmark: BenchmarkType.VO2MAX,
      benchmarkValue: 48.5,
      benchmarkUnit: "ml/kg/min",
      benchmarkSource: "PROFILE",
      inputs: { vo2max: 48.5 },
    });

    expect(
      buildZoneBasisSnapshot({
        zoneType: "PACE",
        sportType: "RUN",
        benchmark: BenchmarkType.TP,
        profile: { vo2max: 48.5, tp: 4.1, cs: 3.9 },
      }),
    ).toMatchObject({
      benchmark: BenchmarkType.TP,
      benchmarkValue: 4.1,
      benchmarkUnit: "m/s",
      benchmarkSource: "PROFILE",
      inputs: { tp: 4.1 },
    });

    expect(
      buildZoneBasisSnapshot({
        zoneType: "PACE",
        sportType: "SWIM",
        benchmark: BenchmarkType.CS,
        profile: { cs: 1.4 },
      }),
    ).toMatchObject({
      benchmark: BenchmarkType.CS,
      benchmarkValue: 1.4,
      benchmarkUnit: "m/s",
      benchmarkSource: "PROFILE",
      inputs: { cs: 1.4 },
    });

    expect(
      buildZoneBasisSnapshot({
        zoneType: "PACE",
        sportType: "RUN",
        benchmark: BenchmarkType.VO2MAX,
        profile: {},
      }),
    ).toMatchObject({
      benchmarkValue: undefined,
      benchmarkUnit: "ml/kg/min",
      benchmarkSource: "UNKNOWN",
    });
  });
});
