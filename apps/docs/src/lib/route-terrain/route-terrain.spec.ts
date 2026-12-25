import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  buildElevationProfileModel,
  buildSyntheticHeightfield,
  chooseOptimalCameraAzimuth,
  computeCameraFraming,
  computeDefaultExaggeration,
  computePosterLayoutMetrics,
  computeRouteMetricScale,
  cropHeightfield,
  decodeTerrariumRgb,
  decodeTerrariumRgbaBuffer,
  detectClimbs,
  extractContourSegments,
  fetchTerrariumHeightfield,
  fitRouteToPosterHero,
  formatDistanceM,
  formatPaceSecPerKm,
  getAvailableMetricModes,
  projectTrackToLocal,
  resolveElevationProfilePalette,
  sampleHeightfield,
  selectTerrariumTiles,
  trimTrackForPrivacy,
  type RouteTerrainPoint,
  type RouteTerrainTrack,
} from "./index";

function buildTrackPoints(options: {
  count: number;
  startLat: number;
  startLon: number;
  stepLatDeg: number;
  stepLonDeg: number;
  elevationAt: (index: number, total: number) => number;
  speedAt?: (index: number) => number;
  hrAt?: (index: number) => number;
  powerAt?: (index: number) => number;
}): RouteTerrainPoint[] {
  const points: RouteTerrainPoint[] = [];
  let distanceM = 0;
  for (let i = 0; i < options.count; i += 1) {
    const lat = options.startLat + i * options.stepLatDeg;
    const lon = options.startLon + i * options.stepLonDeg;
    if (i > 0) {
      const prev = points[i - 1];
      const dLatM = (lat - prev.lat) * 111_195;
      const dLonM =
        (lon - prev.lon) * 111_195 * Math.cos((lat * Math.PI) / 180);
      distanceM += Math.hypot(dLatM, dLonM);
    }
    const speedMps = options.speedAt ? options.speedAt(i) : 3.4;
    points.push({
      lat,
      lon,
      elevationM: options.elevationAt(i, options.count),
      distanceM,
      speedMps,
      paceSecPerKm: speedMps > 0 ? 1000 / speedMps : undefined,
      heartRateBpm: options.hrAt ? options.hrAt(i) : 150,
      powerW: options.powerAt ? options.powerAt(i) : 260,
    });
  }
  return points;
}

describe("route-terrain core module", () => {
  describe("Terrarium DEM decoding & fallback", () => {
    it("decodes AWS Terrarium RGB values accurately via (R*256 + G + B/256) - 32768", () => {
      // Sea level: 32768 => R=128, G=0, B=0
      expect(decodeTerrariumRgb(128, 0, 0)).toBe(0);
      // Mont Blanc ~4808.5m => 37576.5 => R=146, G=200, B=128
      expect(decodeTerrariumRgb(146, 200, 128)).toBeCloseTo(4808.5, 4);
      // Below sea level (Death Valley -86m) => 32682 => R=127, G=170, B=0
      expect(decodeTerrariumRgb(127, 170, 0)).toBeCloseTo(-86, 4);
    });

    it("decodes RGBA tile buffers and samples bilinearly via fetchTerrariumHeightfield", async () => {
      const points = buildTrackPoints({
        count: 60,
        startLat: 45.925,
        startLon: 6.865,
        stepLatDeg: 0.0002,
        stepLonDeg: -0.0002,
        elevationAt: (i) => 1040 + i * 8,
      });
      const projected = projectTrackToLocal(points);
      expect(projected).not.toBeNull();

      const selection = selectTerrariumTiles(projected!, 9);
      expect(selection.tiles.length).toBeGreaterThan(0);
      expect(selection.tiles.length).toBeLessThanOrEqual(9);

      // Encode a uniform 1520.25m tile: 32768 + 1520.25 = 34288.25 -> R=133, G=240, B=64
      const width = 4;
      const height = 4;
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < width * height; i += 1) {
        rgba[i * 4] = 133;
        rgba[i * 4 + 1] = 240;
        rgba[i * 4 + 2] = 64;
        rgba[i * 4 + 3] = 255;
      }
      const decodedTile = decodeTerrariumRgbaBuffer(rgba, width, height);

      const field = await fetchTerrariumHeightfield(projected!, {
        resolution: 24,
        fetchTile: async () => decodedTile,
      });

      expect(field.source).toBe("terrarium");
      expect(
        sampleHeightfield(field, projected!.bounds.centerX, projected!.bounds.centerZ),
      ).toBeCloseTo(1520.25, 2);
    });

    it("falls back cleanly to a synthetic heightfield when DEM tiles fail", async () => {
      const points = buildTrackPoints({
        count: 50,
        startLat: 45.925,
        startLon: 6.865,
        stepLatDeg: 0.00015,
        stepLonDeg: 0.00015,
        elevationAt: (i) => 1100 + Math.sin(i / 8) * 60 + i * 4,
      });
      const projected = projectTrackToLocal(points)!;

      const field = await fetchTerrariumHeightfield(projected, {
        resolution: 24,
        fetchTile: async () => null,
      });

      expect(field.source).toBe("synthetic");
      expect(field.maxElevationM).toBeGreaterThan(field.minElevationM);
      const contours = extractContourSegments(field);
      expect(contours.minor.length + contours.major.length).toBeGreaterThan(0);
    });
  });

  describe("adaptive relief exaggeration across flat, hilly, and alpine routes", () => {
    it("boosts default exaggeration to 2.5x–4.0x on low-elevation / gentle routes (< 20m range)", () => {
      const zero = computeDefaultExaggeration(0, 5000);
      expect(zero).toBeGreaterThanOrEqual(2.5);
      expect(zero).toBeLessThanOrEqual(4.0);

      const flatUrban = computeDefaultExaggeration(4, 1400);
      expect(flatUrban).toBeGreaterThanOrEqual(2.5);
      expect(flatUrban).toBeLessThanOrEqual(4.0);

      const gentle = computeDefaultExaggeration(14, 10000);
      expect(gentle).toBeGreaterThanOrEqual(2.5);
      expect(gentle).toBeLessThanOrEqual(4.0);
    });

    it("uses moderate 1.8x–2.5x default relief on medium hilly routes (20m–200m)", () => {
      const rolling = computeDefaultExaggeration(85, 8000);
      expect(rolling).toBeGreaterThanOrEqual(1.8);
      expect(rolling).toBeLessThanOrEqual(2.5);
    });

    it("keeps natural 1.3x–1.6x relief on steep alpine routes (> 200m)", () => {
      const alpine = computeDefaultExaggeration(850, 12000);
      expect(alpine).toBeGreaterThanOrEqual(1.3);
      expect(alpine).toBeLessThanOrEqual(1.6);

      const ultraRide = computeDefaultExaggeration(2400, 100000);
      expect(ultraRide).toBeGreaterThanOrEqual(1.3);
      expect(ultraRide).toBeLessThanOrEqual(1.6);
    });
  });

  describe("terrain-aware auto camera azimuth", () => {
    it("places the camera on the low-elevation valley side looking toward rising backdrop peaks", () => {
      const points = buildTrackPoints({
        count: 40,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.0002,
        stepLonDeg: 0.0002,
        elevationAt: () => 1200,
      });
      const projected = projectTrackToLocal(points)!;
      const { terrainBounds } = projected;
      const cols = 32;
      const rows = 32;

      // Case A: High peaks to the North (minZ), low valley to the South (maxZ)
      const northPeakHeights = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r += 1) {
        const v = r / (rows - 1); // 0 = North, 1 = South
        const elev = 2000 - v * 900;
        for (let c = 0; c < cols; c += 1) {
          northPeakHeights[r * cols + c] = elev;
        }
      }
      const northField = {
        cols,
        rows,
        minX: terrainBounds.minX,
        maxX: terrainBounds.maxX,
        minZ: terrainBounds.minZ,
        maxZ: terrainBounds.maxZ,
        minElevationM: 1100,
        maxElevationM: 2000,
        heights: northPeakHeights,
        source: "terrarium" as const,
      };
      const southView = chooseOptimalCameraAzimuth(projected, northField);
      // Camera should sit on +Z (South valley) side: cos(azimuth) > 0.5
      expect(Math.cos(southView.azimuthRad)).toBeGreaterThan(0.5);

      // Case B: High peaks to the South (maxZ), low valley to the North (minZ)
      const southPeakHeights = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r += 1) {
        const v = r / (rows - 1);
        const elev = 1100 + v * 900;
        for (let c = 0; c < cols; c += 1) {
          southPeakHeights[r * cols + c] = elev;
        }
      }
      const southField = {
        ...northField,
        heights: southPeakHeights,
      };
      const northView = chooseOptimalCameraAzimuth(projected, southField);
      // Camera should flip to -Z (North valley) side: cos(azimuth) < -0.5
      expect(Math.cos(northView.azimuthRad)).toBeLessThan(-0.5);
    });
  });

  describe("bounding-box camera framing", () => {
    it("centers and frames both a 400m track and a 100km ride cleanly", () => {
      // 400m track loop (~127m diameter)
      const trackPoints: RouteTerrainPoint[] = Array.from({ length: 80 }, (_, i) => {
        const theta = (i / 79) * Math.PI * 2;
        return {
          lat: 37.7749 + (Math.sin(theta) * 64) / 111_195,
          lon: -122.4194 + (Math.cos(theta) * 64) / (111_195 * Math.cos((37.7749 * Math.PI) / 180)),
          elevationM: 12 + Math.sin(theta) * 0.8,
          distanceM: (i / 79) * 400,
        };
      });
      const smallProjected = projectTrackToLocal(trackPoints)!;
      const smallOblique = computeCameraFraming(
        smallProjected,
        smallProjected.defaultExaggeration,
        16 / 9,
        40,
        "oblique3d",
      );
      const smallTopDown = computeCameraFraming(
        smallProjected,
        smallProjected.defaultExaggeration,
        16 / 9,
        40,
        "topDown2d",
      );

      expect(smallOblique.target[0]).toBeCloseTo(smallProjected.bounds.centerX, 2);
      expect(smallOblique.target[2]).toBeCloseTo(smallProjected.bounds.centerZ, 2);
      expect(smallTopDown.position[1]).toBeGreaterThan(smallTopDown.target[1] + 50);

      // 100km alpine ride
      const ridePoints = buildTrackPoints({
        count: 200,
        startLat: 45.8,
        startLon: 6.4,
        stepLatDeg: 0.0032,
        stepLonDeg: 0.0045,
        elevationAt: (i) => 500 + Math.sin((i / 199) * Math.PI) * 1800,
      });
      const largeProjected = projectTrackToLocal(ridePoints)!;
      const largeOblique = computeCameraFraming(
        largeProjected,
        largeProjected.defaultExaggeration,
        16 / 9,
        40,
        "oblique3d",
      );

      const smallDist = Math.hypot(
        smallOblique.position[0] - smallOblique.target[0],
        smallOblique.position[1] - smallOblique.target[1],
        smallOblique.position[2] - smallOblique.target[2],
      );
      const largeDist = Math.hypot(
        largeOblique.position[0] - largeOblique.target[0],
        largeOblique.position[1] - largeOblique.target[1],
        largeOblique.position[2] - largeOblique.target[2],
      );

      expect(largeDist).toBeGreaterThan(smallDist * 100);
      expect(largeOblique.far).toBeGreaterThan(largeDist * 2);
    });
  });

  describe("P5–P95 metric filtering & clean pace legends", () => {
    it("strips zero-speed stops and GPS spikes so pace bounds never produce invalid labels", () => {
      const points = buildTrackPoints({
        count: 100,
        startLat: 31.23,
        startLon: 121.47,
        stepLatDeg: 0.0001,
        stepLonDeg: 0.0001,
        elevationAt: () => 5,
        speedAt: (i) => {
          if (i === 0 || i === 1 || i === 50) return 0; // Stopped at traffic light
          if (i === 99) return 75; // Impossible GPS teleport spike
          return 2.8 + (i % 20) * 0.06; // Realistic 5:57/km to 4:10/km
        },
      });

      const scale = computeRouteMetricScale(points, "pace");
      expect(scale.available).toBe(true);
      expect(scale.variable).toBe(true);
      expect(Number.isFinite(scale.lowValue)).toBe(true);
      expect(Number.isFinite(scale.highValue)).toBe(true);
      // Slower pace (higher sec/km) > faster pace (lower sec/km)
      expect(scale.lowValue).toBeGreaterThan(scale.highValue);
      expect(scale.lowValue).toBeLessThan(400);
      expect(scale.highValue).toBeGreaterThan(220);

      const slowLabel = formatPaceSecPerKm(scale.lowValue);
      const fastLabel = formatPaceSecPerKm(scale.highValue);
      expect(slowLabel).toMatch(/^\d+:\d{2}\/km$/);
      expect(fastLabel).toMatch(/^\d+:\d{2}\/km$/);
      expect(slowLabel).not.toContain("—");
      expect(fastLabel).not.toContain("NaN");

      // Stopped and spiked samples are filtered to null
      expect(scale.normalized[0]).toBeNull();
      expect(scale.normalized[50]).toBeNull();
      expect(scale.normalized[99]).toBeNull();
    });

    it("detects only available telemetry metrics", () => {
      const points = buildTrackPoints({
        count: 30,
        startLat: 45.9,
        startLon: 6.8,
        stepLatDeg: 0.0002,
        stepLonDeg: 0.0002,
        elevationAt: (i) => 1000 + i * 5,
        hrAt: () => Number.NaN,
        powerAt: () => 0,
      });

      const modes = getAvailableMetricModes(points);
      expect(modes).toContain("pace");
      expect(modes).toContain("grade");
      expect(modes).not.toContain("heartRate");
      expect(modes).not.toContain("power");
    });
  });

  describe("climb detection", () => {
    it("detects distinct climbs with gain, avg grade, and max grade on hilly routes", () => {
      // 200 points * ~40m = ~8km with two distinct climbs: +220m and +180m
      const points = buildTrackPoints({
        count: 200,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.00025,
        stepLonDeg: 0.00035,
        elevationAt: (i) => {
          if (i < 20) return 1000;
          if (i < 75) return 1000 + ((i - 20) / 55) * 220; // Climb 1: +220m
          if (i < 110) return 1220 - ((i - 75) / 35) * 140; // Descent: -140m
          if (i < 165) return 1080 + ((i - 110) / 55) * 190; // Climb 2: +190m
          return 1270 - ((i - 165) / 35) * 120; // Final descent
        },
      });

      const climbs = detectClimbs(points);
      expect(climbs.length).toBe(2);
      expect(climbs[0].id).toBe(1);
      expect(climbs[0].gainM).toBeGreaterThan(180);
      expect(climbs[0].avgGradePct).toBeGreaterThan(5);
      expect(climbs[0].maxGradePct).toBeGreaterThanOrEqual(climbs[0].avgGradePct);
      expect(climbs[1].id).toBe(2);
      expect(climbs[1].gainM).toBeGreaterThan(150);
      expect(climbs[1].startDistanceM).toBeGreaterThan(climbs[0].endDistanceM);
    });

    it("returns no climbs on flat routes", () => {
      const flatPoints = buildTrackPoints({
        count: 100,
        startLat: 31.23,
        startLon: 121.47,
        stepLatDeg: 0.00015,
        stepLonDeg: 0.00015,
        elevationAt: (i) => 6 + Math.sin(i / 6) * 1.5,
      });
      expect(detectClimbs(flatPoints)).toEqual([]);
    });
  });

  describe("privacy trim helper", () => {
    it("trims configurable distance from both ends without mutating the original track", () => {
      const points = buildTrackPoints({
        count: 101,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.0002,
        stepLonDeg: 0.0002,
        elevationAt: (i) => 1000 + i * 2,
      });
      const totalDistanceM = points[points.length - 1].distanceM;
      const track: RouteTerrainTrack = {
        points,
        summary: {
          title: "Morning Trail",
          totalDistanceM,
        },
      };

      const trimmed = trimTrackForPrivacy(track, 300);
      // Original track must remain untouched.
      expect(track.points).toHaveLength(101);
      expect(trimmed.points.length).toBeLessThan(track.points.length);
      expect(trimmed.points[0].distanceM).toBeGreaterThanOrEqual(300);
      expect(trimmed.points[trimmed.points.length - 1].distanceM).toBeLessThanOrEqual(
        totalDistanceM - 300,
      );
    });

    it("never crashes or empties a very short route when trim exceeds half the distance", () => {
      const shortPoints = buildTrackPoints({
        count: 12,
        startLat: 37.77,
        startLon: -122.42,
        stepLatDeg: 0.0001,
        stepLonDeg: 0.0001,
        elevationAt: () => 15,
      });
      const track: RouteTerrainTrack = {
        points: shortPoints,
        summary: {
          totalDistanceM: shortPoints[shortPoints.length - 1].distanceM,
        },
      };

      const trimmed = trimTrackForPrivacy(track, 500);
      expect(trimmed.points.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("synthetic heightfield sanity & expansive terrain bounds", () => {
    it("produces finite heights aligned to terrainBounds and expands short runs to >= 3.4km landscape", () => {
      const points = buildTrackPoints({
        count: 40,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.00012,
        stepLonDeg: 0.00012,
        elevationAt: (i) => 1200 + i * 0.1,
      });
      const projected = projectTrackToLocal(points)!;
      // Short ~750m span still gets a broad >= 3.4km surrounding terrain field (no floating square patch).
      expect(projected.terrainBounds.horizontalExtentM).toBeGreaterThanOrEqual(3400);

      const field = buildSyntheticHeightfield(projected, 32);
      expect(field.heights.length).toBe(32 * 32);
      expect(field.heights.every((v) => Number.isFinite(v))).toBe(true);

      // Poster slab crop resamples cleanly to a tighter corridor around the route.
      const cropped = cropHeightfield(
        field,
        {
          minX: projected.bounds.minX - 250,
          maxX: projected.bounds.maxX + 250,
          minZ: projected.bounds.minZ - 250,
          maxZ: projected.bounds.maxZ + 250,
        },
        24,
      );
      expect(cropped.cols).toBe(24);
      expect(cropped.rows).toBe(24);
      expect(cropped.maxX - cropped.minX).toBeLessThan(field.maxX - field.minX);
      expect(cropped.heights.every((v) => Number.isFinite(v))).toBe(true);
    });
  });

  describe("shared elevation profile model & poster layout", () => {
    it("produces uphill warm, downhill cool, and flat slope tones with exact extrema and ticks", () => {
      const points = buildTrackPoints({
        count: 120,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.00025,
        stepLonDeg: 0.00025,
        elevationAt: (i, total) => {
          const half = Math.floor(total / 2);
          return i <= half
            ? 1200 + (i / half) * 600
            : 1800 - ((i - half) / (total - 1 - half)) * 500;
        },
      });
      const projected = projectTrackToLocal(points)!;
      const model = buildElevationProfileModel(projected);

      expect(model).not.toBeNull();
      expect(model!.hasElevationVariation).toBe(true);
      expect(model!.highElevationM).toBeCloseTo(1800, 1);
      expect(model!.lowElevationM).toBeCloseTo(1200, 1);
      expect(model!.yNorm[model!.highIndex]).toBeCloseTo(0, 6);
      expect(model!.yNorm[model!.lowIndex]).toBeCloseTo(1, 6);
      expect(model!.stops.some((s) => s.tone === "uphill")).toBe(true);
      expect(model!.stops.some((s) => s.tone === "downhill")).toBe(true);
      expect(model!.ticks).toHaveLength(5);
      expect(model!.ticks[0].distanceM).toBe(0);
      expect(model!.ticks[4].distanceM).toBeCloseTo(projected.totalDistanceM, 1);
    });

    it("returns null without fabricating data when elevation is missing", () => {
      const noElevPoints: RouteTerrainPoint[] = Array.from({ length: 40 }, (_, i) => ({
        lat: 37.77 + i * 0.00015,
        lon: -122.42 + i * 0.00015,
        distanceM: i * 20,
      }));
      const projected = projectTrackToLocal(noElevPoints)!;
      expect(projected.elevationAvailable).toBe(false);
      expect(buildElevationProfileModel(projected)).toBeNull();
    });

    it("renders flat routes as centered neutral profile without variation flags", () => {
      const flatPoints = buildTrackPoints({
        count: 60,
        startLat: 31.23,
        startLon: 121.47,
        stepLatDeg: 0.00015,
        stepLonDeg: 0.00015,
        elevationAt: () => 18,
      });
      const projected = projectTrackToLocal(flatPoints)!;
      const model = buildElevationProfileModel(projected);
      expect(model).not.toBeNull();
      expect(model!.hasElevationVariation).toBe(false);
      expect(model!.yNorm.every((y) => y === 0.5)).toBe(true);
      expect(model!.stops.every((s) => s.tone === "flat")).toBe(true);
    });

    it("excludes trimmed start/end extrema and rebases distance ticks under privacy trim", () => {
      const points = buildTrackPoints({
        count: 101,
        startLat: 45.92,
        startLon: 6.86,
        stepLatDeg: 0.00025,
        stepLonDeg: 0.00025,
        elevationAt: (i, total) => {
          // Put distinctive sensitive spikes strictly inside the first and last 200m
          if (i <= 2) return 2900;
          if (i >= total - 3) return 400;
          return 1200 + Math.sin((i / total) * Math.PI) * 300;
        },
      });
      const track: RouteTerrainTrack = {
        points,
        summary: {
          title: "Privacy Test",
          totalDistanceM: points[points.length - 1].distanceM,
        },
      };

      const untrimmedProj = projectTrackToLocal(track.points)!;
      const untrimmedModel = buildElevationProfileModel(untrimmedProj)!;
      expect(untrimmedModel.highElevationM).toBe(2900);
      expect(untrimmedModel.lowElevationM).toBe(400);

      const trimmed = trimTrackForPrivacy(track, 200);
      const trimmedProj = projectTrackToLocal(trimmed.points)!;
      const trimmedModel = buildElevationProfileModel(trimmedProj, {
        rebaseDistanceToZero: true,
      })!;

      expect(trimmedModel.highElevationM).toBeLessThan(1600);
      expect(trimmedModel.lowElevationM).toBeGreaterThan(1100);
      expect(trimmedModel.ticks[0].distanceM).toBe(0);
      expect(trimmedModel.ticks[4].distanceM).toBeCloseTo(trimmedModel.spanM, 1);
      expect(trimmedModel.spanM).toBeLessThan(untrimmedModel.spanM - 300);
    });

    it("handles short routes in meters without NaN or empty gradient stops", () => {
      const shortPoints = buildTrackPoints({
        count: 20,
        startLat: 37.77,
        startLon: -122.42,
        stepLatDeg: 0.00008,
        stepLonDeg: 0.00008,
        elevationAt: (i) => 20 + i * 1.2,
      });
      const projected = projectTrackToLocal(shortPoints)!;
      const model = buildElevationProfileModel(projected)!;
      expect(model.stops.length).toBeGreaterThanOrEqual(1);
      expect(model.stops.every((s) => Number.isFinite(s.offset) && s.offset >= 0 && s.offset <= 1)).toBe(true);
      expect(formatDistanceM(model.ticks[4].distanceM, "zh")).toContain("m");
    });

    it("resolves light and dark elevation profile palettes from design tokens", () => {
      const light = resolveElevationProfilePalette("light");
      const dark = resolveElevationProfilePalette("dark");
      expect(light.uphillHex).not.toBe(light.downhillHex);
      expect(dark.uphillHex).not.toBe(dark.downhillHex);
      expect(light.cardHex).not.toBe(dark.cardHex);
    });

    it("allocates non-overlapping map, elevation profile, and footer bands for all 3 aspect ratios", () => {
      for (const aspectRatio of ["16:9", "4:5", "9:16"] as const) {
        const withProfile = computePosterLayoutMetrics({
          aspectRatio,
          scale: 1,
          hasElevationProfile: true,
        });
        expect(withProfile.profileBox).not.toBeNull();
        expect(withProfile.heroH).toBeLessThan(withProfile.profileBox!.y);
        expect(
          withProfile.profileBox!.y + withProfile.profileBox!.height,
        ).toBeLessThan(withProfile.footerY - withProfile.footerFontSize);
        expect(withProfile.profileBox!.height).toBeGreaterThanOrEqual(
          aspectRatio === "16:9" ? 190 : 310,
        );

        const withoutProfile = computePosterLayoutMetrics({
          aspectRatio,
          scale: 1,
          hasElevationProfile: false,
        });
        expect(withoutProfile.profileBox).toBeNull();
        expect(withoutProfile.heroH).toBeGreaterThan(withProfile.heroH);
      }
    });

    it("fits displaced 3D route vertices strictly inside poster hero safe margins across 16:9, 4:5, and 9:16", () => {
      const vertices: Array<[number, number, number]> = Array.from(
        { length: 60 },
        (_, i) => {
          const theta = (i / 59) * Math.PI * 2;
          return [
            Math.cos(theta) * 1400 + 300,
            600 + Math.sin(theta * 2) * 350,
            Math.sin(theta) * 1100 - 200,
          ];
        },
      );

      const cases: Array<{
        ratio: "16:9" | "4:5" | "9:16";
        isLandscape: boolean;
      }> = [
        { ratio: "16:9", isLandscape: true },
        { ratio: "4:5", isLandscape: false },
        { ratio: "9:16", isLandscape: false },
      ];

      for (const item of cases) {
        const layout = computePosterLayoutMetrics({
          aspectRatio: item.ratio,
          scale: 1,
          hasElevationProfile: true,
        });
        const camera = new THREE.PerspectiveCamera(
          36,
          layout.width / layout.heroH,
          0.5,
          250_000,
        );
        const target = new THREE.Vector3(0, 0, 0);
        camera.up.set(0, 1, 0);
        camera.position.set(1200, 1400, 2600);

        fitRouteToPosterHero(
          camera,
          target,
          vertices,
          layout.width,
          layout.heroH,
          item.isLandscape,
        );
        camera.lookAt(target);
        camera.updateMatrixWorld(true);
        camera.updateProjectionMatrix();

        const projectedNdc = vertices.map(([x, y, z]) =>
          new THREE.Vector3(x, y, z).project(camera),
        );
        const minNdcX = Math.min(...projectedNdc.map((v) => v.x));
        const maxNdcX = Math.max(...projectedNdc.map((v) => v.x));
        const minNdcY = Math.min(...projectedNdc.map((v) => v.y));
        const maxNdcY = Math.max(...projectedNdc.map((v) => v.y));

        const maxAllowedX = item.isLandscape ? 0.84 : 0.82;
        const maxAllowedTopY = item.isLandscape ? 0.52 : 0.58;
        const minAllowedBottomY = item.isLandscape ? -0.78 : -0.76;

        expect(minNdcX).toBeGreaterThanOrEqual(-maxAllowedX);
        expect(maxNdcX).toBeLessThanOrEqual(maxAllowedX);
        expect(minNdcY).toBeGreaterThanOrEqual(minAllowedBottomY);
        expect(maxNdcY).toBeLessThanOrEqual(maxAllowedTopY);
        // Centered horizontally within safe hero band
        expect(Math.abs((minNdcX + maxNdcX) / 2)).toBeLessThan(0.05);
      }
    });
  });
});
