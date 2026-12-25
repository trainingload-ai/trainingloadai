import { describe, expect, it } from "vitest";
import {
  buildChartWindow,
  buildFitVisualization,
} from "./fit-visualization-model";
import type { FitMessage } from "./fit-view-model";

function semicircles(degrees: number) {
  return Math.round((degrees * 2 ** 31) / 180);
}

describe("FIT viewer visualization model", () => {
  it("builds a local 3D route from FIT semicircle coordinates", () => {
    const records: FitMessage[] = [
      {
        timestamp: "2026-09-09T08:00:00.000Z",
        positionLat: semicircles(31.2304),
        positionLong: semicircles(121.4737),
        enhancedAltitude: 12,
        distance: 0,
      },
      {
        timestamp: "2026-09-09T08:00:10.000Z",
        positionLat: semicircles(31.2305),
        positionLong: semicircles(121.4738),
        enhancedAltitude: 16,
        distance: 20,
      },
    ];
    const result = buildFitVisualization(records);

    expect(result.route3d).toHaveLength(2);
    expect(result.route3d[0].lat).toBeCloseTo(31.2304, 4);
    expect(result.route3d[0].lon).toBeCloseTo(121.4737, 4);
    expect(result.route3d[1].xM).toBeGreaterThan(result.route3d[0].xM);
    expect(result.route3d[1].zM).toBeLessThan(result.route3d[0].zM);
    expect(result.route3d.map((point) => point.speedMps)).toEqual([2, 2]);
    // 4m low-elevation range uses adaptive relief boost (2.5x–4.0x) instead of extreme 8x spikes
    expect(result.verticalExaggeration).toBeGreaterThanOrEqual(2.5);
    expect(result.verticalExaggeration).toBeLessThanOrEqual(4.0);
  });

  it("exposes available record metrics and falls back without a route", () => {
    const result = buildFitVisualization([
      {
        timestamp: "2026-09-09T08:00:00.000Z",
        heartRate: 130,
        power: 210,
        cadence: 82,
        fractionalCadence: 0.5,
        temperature: 21,
        grade: 2.3,
      },
      {
        timestamp: "2026-09-09T08:00:01.000Z",
        heartRate: 132,
        power: 220,
        cadence: 83,
      },
    ]);

    expect(result.route3d).toEqual([]);
    expect(result.trends[0]).toMatchObject({
      elapsedSec: 0,
      heartRateBpm: 130,
      powerW: 210,
      cadenceRpm: 82.5,
      temperatureC: 21,
      gradePercent: 2.3,
    });
  });

  it("keeps short metric peaks when large record sets are reduced for charts", () => {
    const records = Array.from(
      { length: 5_000 },
      (_, index): FitMessage => ({
        timestamp: new Date(Date.UTC(2026, 8, 9, 8, 0, index)).toISOString(),
        distance: index * 3,
        heartRate: index === 2_503 ? 203 : 130,
        power: index === 1_337 ? 1_100 : 210,
      }),
    );

    const result = buildFitVisualization(records);

    expect(result.trends.length).toBeLessThanOrEqual(1_200);
    expect(result.trends.some((point) => point.heartRateBpm === 203)).toBe(
      true,
    );
    expect(result.trends.some((point) => point.powerW === 1_100)).toBe(true);
    expect(result.trends.at(0)?.index).toBe(0);
    expect(result.trends.at(-1)?.index).toBe(4_999);
  });
});

it("keeps real extrema after sampling, excludes distance resets and gaps from slopes", () => {
  const records = Array.from({ length: 5001 }, (_, i) => ({
    distance: i * 3,
    enhancedAltitude: i === 201 ? 350 : 100 + i * 0.03,
    positionLat: 100000000 + i * 100,
    positionLong: 40000000,
  }));
  const result = buildFitVisualization(records);
  expect(result.route3d.some((point) => point.altitudeM === 350)).toBe(true);
  const points = buildFitVisualization([
    { distance: 0, altitude: 30 },
    { distance: 25, altitude: 32 },
    { distance: 50, altitude: 34 },
    { distance: 50, altitude: 40 },
    { distance: 60 },
    { distance: 0, altitude: 50 },
    { distance: 25, altitude: 48 },
  ]).trends;
  expect(points[1].slope).toBeCloseTo(8);
  expect(points[3].slope).toBeUndefined();
  expect(points[4].slope).toBeUndefined();
  expect(points.at(-1)?.slope).toBeCloseTo(-8);
});

it("does not join speeds over missing samples, stops or a timer pause", () => {
  const records = Array.from(
    { length: 5000 },
    (_, i): FitMessage => ({
      timestamp: new Date(
        Date.UTC(2026, 0, 1, 0, 0, i + (i >= 2050 ? 600 : 0)),
      ).toISOString(),
      distance: i * 2,
      ...(i === 1234 ? {} : { enhancedSpeed: i === 3000 ? 0 : 2 }),
    }),
  );
  const { trends } = buildFitVisualization(records);
  expect(
    trends.some((p) => p.gaps?.includes("speedMps") || p.speedMps == null),
  ).toBe(true);
  expect(trends.some((p) => p.breakBefore)).toBe(true);
  expect(trends.find((p) => p.index === 3000)?.speedMps).toBe(0);
});

it("keeps full-resolution grades on route samples", () => {
  const rows = Array.from({ length: 2501 }, (_, i) => ({
    positionLat: 10000 + i * 10,
    positionLong: 24000,
    distance: i * 10,
    enhancedAltitude: i * 0.8,
  }));
  expect(buildFitVisualization(rows).route3d[50].gradePct).toBeCloseTo(8);
});

it("retains gaps, extrema and source indices when a large zoomed range is sampled again", () => {
  const rows = Array.from(
    { length: 16000 },
    (_, i): FitMessage => ({
      distance: i,
      ...(i >= 8030 && i < 8035 ? {} : { heartRate: i === 8111 ? 203 : 130 }),
      enhancedAltitude: i === 8123 ? 880 : 50,
    }),
  );
  const points = buildChartWindow(rows, [], {
    axis: "distance",
    from: 14,
    to: 5,
  });
  expect(points.length).toBeLessThanOrEqual(4096);
  expect(points[0].index).toBe(5000);
  expect(points.at(-1)?.index).toBe(14000);
  expect(points.find((p) => p.index === 8111)?.heartRateBpm).toBe(203);
  expect(points.find((p) => p.index === 8123)?.altitudeM).toBe(880);
  expect(
    points.some(
      (p) =>
        p.index >= 8030 &&
        p.index < 8060 &&
        (p.heartRateBpm === undefined || p.gaps?.includes("heartRateBpm")),
    ),
  ).toBe(true);
  expect(
    points
      .filter((p) => p.index > 8090)
      .every((p) => !p.gaps?.includes("heartRateBpm")),
  ).toBe(true);
});
