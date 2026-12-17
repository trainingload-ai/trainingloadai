import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeRouteMetricScale,
  detectClimbs,
  formatPaceSecPerKm,
  projectTrackToLocal,
} from "@/lib/route-terrain";
import { fitViewModelToRouteTerrainTrack } from "./fit-route-adapter";
import { parseFitFileForTest } from "./fit-view-worker";
import {
  buildFlatSampleFitBytes,
  buildScenicSampleFitBytes,
} from "./sample-fit-generator";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("FIT-to-RouteTerrainTrack adapter & sample FIT pipeline", () => {
  it("parses the scenic sample FIT through the real worker pipeline and adapts all telemetry", () => {
    const bytes = buildScenicSampleFitBytes();
    const model = parseFitFileForTest(
      "aiguilles-rouges-loop.fit",
      bytes.byteLength,
      toArrayBuffer(bytes),
    );

    expect(model.diagnostics.integrityPassed).toBe(true);
    const track = fitViewModelToRouteTerrainTrack(model);
    expect(track).not.toBeNull();
    expect(track!.summary.title).toBe("Aiguilles Rouges Loop");
    expect(track!.summary.sport).toBe("Running");
    expect(track!.summary.totalDistanceM).toBeGreaterThan(10_000);
    expect(track!.summary.totalAscentM).toBeGreaterThan(700);
    expect(track!.summary.avgPaceSecPerKm).toBeGreaterThan(180);
    expect(track!.summary.avgHeartRateBpm).toBeGreaterThan(120);
    expect(track!.summary.avgPowerW).toBeGreaterThan(150);

    const projected = projectTrackToLocal(track!.points);
    expect(projected).not.toBeNull();
    expect(projected!.isFlat).toBe(false);
    expect(projected!.defaultExaggeration).toBeGreaterThanOrEqual(1.3);
    expect(projected!.defaultExaggeration).toBeLessThanOrEqual(1.6);

    const climbs = detectClimbs(track!.points);
    expect(climbs.length).toBeGreaterThanOrEqual(2);
  });

  it("handles flat FIT routes with zero-speed stops without jagged exaggeration or invalid pace legends", () => {
    const bytes = buildFlatSampleFitBytes();
    const model = parseFitFileForTest(
      "riverside-flat-5k.fit",
      bytes.byteLength,
      toArrayBuffer(bytes),
    );

    const track = fitViewModelToRouteTerrainTrack(model);
    expect(track).not.toBeNull();
    const projected = projectTrackToLocal(track!.points);
    expect(projected).not.toBeNull();
    expect(projected!.isFlat).toBe(true);
    expect(projected!.defaultExaggeration).toBeGreaterThanOrEqual(2.5);
    expect(projected!.defaultExaggeration).toBeLessThanOrEqual(4.0);
    expect(model.visualization.verticalExaggeration).toBeGreaterThanOrEqual(2.5);
    expect(model.visualization.verticalExaggeration).toBeLessThanOrEqual(4.0);

    const paceScale = computeRouteMetricScale(track!.points, "pace");
    expect(paceScale.available).toBe(true);
    expect(formatPaceSecPerKm(paceScale.lowValue)).toMatch(/^\d+:\d{2}\/km$/);
    expect(formatPaceSecPerKm(paceScale.highValue)).toMatch(/^\d+:\d{2}\/km$/);
    expect(detectClimbs(track!.points)).toEqual([]);
  });

  it("parses the bundled public Tour du Mont-Blanc 170K sample FIT asset cleanly", () => {
    const samplePath = path.resolve(
      process.cwd(),
      "public/samples/tour-du-mont-blanc-170k-sample.fit",
    );
    const bytes = fs.readFileSync(samplePath);
    const model = parseFitFileForTest(
      "Tour-du-Mont-Blanc-170K-sample.fit",
      bytes.byteLength,
      toArrayBuffer(bytes),
    );

    expect(model.diagnostics.integrityPassed).toBe(true);
    const track = fitViewModelToRouteTerrainTrack(model);
    expect(track).not.toBeNull();
    expect(track!.summary.totalDistanceM).toBeGreaterThan(150_000);
    expect(track!.summary.totalAscentM).toBeGreaterThan(9_000);

    const projected = projectTrackToLocal(track!.points);
    expect(projected).not.toBeNull();
    expect(projected!.isFlat).toBe(false);
    expect(projected!.defaultExaggeration).toBeGreaterThanOrEqual(1.3);
    expect(projected!.defaultExaggeration).toBeLessThanOrEqual(1.6);
  });

  it("returns null when a FIT file contains no GPS coordinates", () => {
    const bytes = buildScenicSampleFitBytes();
    const model = parseFitFileForTest(
      "indoor-treadmill.fit",
      bytes.byteLength,
      toArrayBuffer(bytes),
    );
    const withoutGps = {
      ...model,
      visualization: { ...model.visualization, route3d: [] },
    };
    expect(fitViewModelToRouteTerrainTrack(withoutGps)).toBeNull();
  });
});
