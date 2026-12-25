import { activitySpeed } from "./fit-value-format";
import {
  haversineDistanceM,
  type RouteTerrainPoint,
  type RouteTerrainTrack,
} from "@/lib/route-terrain";
import type { FitViewModel } from "./fit-view-model";

function formatFileNameAsTitle(fileName: string): string {
  const stem = fileName.replace(/\.fit$/i, "").trim();
  if (!stem) return "";
  return stem
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatSportLabel(sport: string | null): string | undefined {
  if (!sport) return undefined;
  return sport
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function computePositiveAscent(
  points: readonly RouteTerrainPoint[],
): number | undefined {
  let gain = 0;
  let lastElev: number | null = null;
  let validCount = 0;
  for (const point of points) {
    if (
      typeof point.elevationM !== "number" ||
      !Number.isFinite(point.elevationM)
    ) {
      continue;
    }
    validCount += 1;
    if (lastElev !== null) {
      const delta = point.elevationM - lastElev;
      // Ignore tiny < 0.8m GPS/baro flutter when summing ascent
      if (delta >= 0.8) {
        gain += delta;
        lastElev = point.elevationM;
      } else if (delta <= -0.8) {
        lastElev = point.elevationM;
      }
    } else {
      lastElev = point.elevationM;
    }
  }
  return validCount >= 2 ? Math.round(gain) : undefined;
}

function meanFinite(
  values: Array<number | undefined>,
  min: number,
  max: number,
): number | undefined {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max
    ) {
      sum += value;
      count += 1;
    }
  }
  return count > 0 ? sum / count : undefined;
}

/**
 * Adapts a parsed `FitViewModel` into the format-agnostic `RouteTerrainTrack`
 * consumed by `RouteTerrainStudio`.
 */
export function fitViewModelToRouteTerrainTrack(
  model: FitViewModel,
): RouteTerrainTrack | null {
  const rawRoute = model.visualization.route3d;
  const geolocated = rawRoute.filter(
    (point): point is typeof point & { lat: number; lon: number } =>
      typeof point.lat === "number" &&
      Number.isFinite(point.lat) &&
      typeof point.lon === "number" &&
      Number.isFinite(point.lon) &&
      Math.abs(point.lat) <= 90 &&
      Math.abs(point.lon) <= 180,
  );
  if (geolocated.length < 2) return null;

  let cumulativeDistance = 0;
  // Keep the scrubber monotonic if recorded distance resets or disappears.
  const useRecordedDistance =
    geolocated.every(
      (p, i) =>
        p.distanceM != null &&
        (!i || p.distanceM >= geolocated[i - 1].distanceM!),
    ) && geolocated.at(-1)!.distanceM! > geolocated[0].distanceM!;
  const points: RouteTerrainPoint[] = [];

  for (let i = 0; i < geolocated.length; i += 1) {
    const raw = geolocated[i];
    if (i > 0) {
      const prev = geolocated[i - 1];
      cumulativeDistance += haversineDistanceM(
        prev.lat,
        prev.lon,
        raw.lat,
        raw.lon,
      );
    }
    const distanceM =
      useRecordedDistance &&
      typeof raw.distanceM === "number" &&
      Number.isFinite(raw.distanceM) &&
      raw.distanceM >= 0
        ? raw.distanceM
        : cumulativeDistance;

    const validSpeed =
      typeof raw.speedMps === "number" &&
      Number.isFinite(raw.speedMps) &&
      raw.speedMps > 0
        ? raw.speedMps
        : undefined;

    points.push({
      lat: raw.lat,
      lon: raw.lon,
      elevationM:
        typeof raw.altitudeM === "number" && Number.isFinite(raw.altitudeM)
          ? raw.altitudeM
          : undefined,
      distanceM,
      speedMps: validSpeed,
      paceSecPerKm: validSpeed !== undefined ? 1000 / validSpeed : undefined,
      heartRateBpm: raw.heartRateBpm,
      powerW: raw.powerW,
      cadenceRpm: raw.cadenceRpm,
      gradePct: raw.gradePct,
      timestampMs: raw.timestampMs,
    });
  }

  const totalDistanceM =
    model.summary.distanceMeters != null && model.summary.distanceMeters > 0
      ? model.summary.distanceMeters
      : Math.max(
          cumulativeDistance,
          (points[points.length - 1]?.distanceM ?? 0) -
            (points[0]?.distanceM ?? 0),
        );

  const totalAscentM =
    model.summary.totalAscentMeters != null &&
    model.summary.totalAscentMeters >= 0
      ? Math.round(model.summary.totalAscentMeters)
      : computePositiveAscent(points);

  const avgSpeedFromSummary = activitySpeed(model.summary);
  const avgPaceSecPerKm = avgSpeedFromSummary
    ? 1000 / avgSpeedFromSummary
    : undefined;

  const avgHeartRateBpm =
    model.summary.averageHeartRate != null && model.summary.averageHeartRate > 0
      ? Math.round(model.summary.averageHeartRate)
      : (() => {
          const avg = meanFinite(
            points.map((p) => p.heartRateBpm),
            35,
            240,
          );
          return avg !== undefined ? Math.round(avg) : undefined;
        })();

  const avgPowerW =
    model.summary.averagePower != null && model.summary.averagePower > 0
      ? Math.round(model.summary.averagePower)
      : (() => {
          const avg = meanFinite(
            points.map((p) => p.powerW),
            10,
            2500,
          );
          return avg !== undefined ? Math.round(avg) : undefined;
        })();

  return {
    points,
    summary: {
      title: formatFileNameAsTitle(model.fileName),
      dateIso: model.summary.startedAt ?? model.identity.createdAt ?? undefined,
      sport: formatSportLabel(model.identity.sport),
      totalDistanceM,
      totalAscentM,
      avgPaceSecPerKm,
      avgSpeedMps: avgSpeedFromSummary,
      avgHeartRateBpm,
      avgPowerW,
      durationSec:
        model.summary.timerSeconds ?? model.summary.elapsedSeconds ?? undefined,
    },
  };
}
