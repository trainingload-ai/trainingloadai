import type {
  ProjectedRoutePoint,
  ProjectedTrack,
  RouteBounds2D,
  RouteTerrainPoint,
  RouteTerrainTrack,
} from "./types";

export const EARTH_RADIUS_M = 6_371_000;
export const FLAT_ELEVATION_THRESHOLD_M = 20;
export const MAX_PRIVACY_TRIM_M = 500;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeDefaultExaggeration(
  elevationRangeM: number,
  horizontalExtentM: number,
): number {
  const safeExtent = Math.max(horizontalExtentM, 200);
  if (!Number.isFinite(elevationRangeM) || elevationRangeM <= 0.5) {
    return 3.5;
  }

  const reliefRatio = elevationRangeM / safeExtent;

  // Low / gentle terrain (< 20m range): boost exaggeration (2.5x–4.0x)
  // so subtle valleys, embankments, and contours show crisp sculptural depth on smooth Terrarium DEMs.
  if (elevationRangeM < FLAT_ELEVATION_THRESHOLD_M) {
    const t = clamp(elevationRangeM / FLAT_ELEVATION_THRESHOLD_M, 0, 1);
    return round(clamp(3.8 - t * 1.2, 2.5, 4.0), 1);
  }

  // Medium hilly routes (20m–200m): balanced sculptural relief (1.8x–2.5x), nudging
  // slightly higher when horizontal span is wide relative to climb height.
  if (elevationRangeM <= 200) {
    const t = clamp((elevationRangeM - 20) / 180, 0, 1);
    const shallowBoost = clamp((0.025 - reliefRatio) * 8, 0, 0.25);
    return round(clamp(2.45 - t * 0.65 + shallowBoost, 1.8, 2.5), 1);
  }

  // Steep alpine / mountain routes (> 200m): majestic natural proportion (1.3x–1.6x).
  const t = clamp((elevationRangeM - 200) / 1000, 0, 1);
  const ratioPenalty = clamp((reliefRatio - 0.12) * 1.5, 0, 0.2);
  return round(clamp(1.6 - t * 0.25 - ratioPenalty, 1.3, 1.6), 1);
}

function buildBounds(xValues: number[], zValues: number[]): RouteBounds2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < xValues.length; i += 1) {
    const x = xValues[i];
    const z = zValues[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const widthM = Math.max(maxX - minX, 1);
  const depthM = Math.max(maxZ - minZ, 1);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    widthM,
    depthM,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    horizontalExtentM: Math.max(widthM, depthM),
  };
}

export function localMetersToLatLon(
  xM: number,
  zM: number,
  centerLat: number,
  centerLon: number,
): { lat: number; lon: number } {
  const centerLatRad = (centerLat * Math.PI) / 180;
  const cosLat = Math.max(Math.cos(centerLatRad), 1e-6);
  const lat = centerLat + (-zM / EARTH_RADIUS_M) * (180 / Math.PI);
  const lon = centerLon + (xM / (EARTH_RADIUS_M * cosLat)) * (180 / Math.PI);
  return { lat, lon };
}

export function latLonToLocalMeters(
  lat: number,
  lon: number,
  centerLat: number,
  centerLon: number,
): { xM: number; zM: number } {
  const centerLatRad = (centerLat * Math.PI) / 180;
  const xM =
    EARTH_RADIUS_M *
    (((lon - centerLon) * Math.PI) / 180) *
    Math.cos(centerLatRad);
  const zM = -EARTH_RADIUS_M * (((lat - centerLat) * Math.PI) / 180);
  return { xM, zM };
}

export function projectTrackToLocal(
  rawPoints: readonly RouteTerrainPoint[],
  origin?: { centerLat: number; centerLon: number },
): ProjectedTrack | null {
  const valid = rawPoints.filter(
    (point) =>
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lon) &&
      Math.abs(point.lat) <= 90 &&
      Math.abs(point.lon) <= 180,
  );
  if (valid.length < 2) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const point of valid) {
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
    if (point.lon < minLon) minLon = point.lon;
    if (point.lon > maxLon) maxLon = point.lon;
  }
  const centerLat = origin ? origin.centerLat : (minLat + maxLat) / 2;
  const centerLon = origin ? origin.centerLon : (minLon + maxLon) / 2;

  const finiteElevations = valid
    .map((point) => point.elevationM)
    .filter((value): value is number => Number.isFinite(value));
  const elevationAvailable = finiteElevations.length >= 2;
  const fallbackElevation =
    finiteElevations.length > 0 ? finiteElevations[0] : 0;

  let cumulativeDistance = 0;
  const points: ProjectedRoutePoint[] = [];
  const xValues: number[] = [];
  const zValues: number[] = [];

  for (let index = 0; index < valid.length; index += 1) {
    const point = valid[index];
    if (index > 0) {
      const prev = valid[index - 1];
      const step = haversineDistanceM(prev.lat, prev.lon, point.lat, point.lon);
      cumulativeDistance += Number.isFinite(step) ? step : 0;
    }
    const distanceM =
      Number.isFinite(point.distanceM) && point.distanceM >= 0
        ? point.distanceM
        : cumulativeDistance;
    const { xM, zM } = latLonToLocalMeters(
      point.lat,
      point.lon,
      centerLat,
      centerLon,
    );
    const elevationM = Number.isFinite(point.elevationM)
      ? (point.elevationM as number)
      : index > 0
        ? points[index - 1].elevationM
        : fallbackElevation;
    xValues.push(xM);
    zValues.push(zM);
    points.push({
      ...point,
      index,
      xM,
      zM,
      distanceM,
      elevationM,
    });
  }

  const bounds = buildBounds(xValues, zValues);
  if (bounds.horizontalExtentM < 1) return null;

  // Expand terrain extent generously (~3.4x route span, minimum 1.7km half-extent)
  // so short 1-2km runs sit naturally inside a sweeping landscape instead of a small floating square tile.
  const halfSquare = Math.max(bounds.horizontalExtentM * 1.7, 1700);
  const terrainBounds: RouteBounds2D = {
    minX: bounds.centerX - halfSquare,
    maxX: bounds.centerX + halfSquare,
    minZ: bounds.centerZ - halfSquare,
    maxZ: bounds.centerZ + halfSquare,
    widthM: halfSquare * 2,
    depthM: halfSquare * 2,
    centerX: bounds.centerX,
    centerZ: bounds.centerZ,
    horizontalExtentM: halfSquare * 2,
  };

  let minElevationM = Infinity;
  let maxElevationM = -Infinity;
  let summitIndex = 0;
  for (let i = 0; i < points.length; i += 1) {
    const elev = points[i].elevationM;
    if (elev < minElevationM) minElevationM = elev;
    if (elev > maxElevationM) {
      maxElevationM = elev;
      summitIndex = i;
    }
  }
  const elevationRangeM = elevationAvailable
    ? Math.max(0, maxElevationM - minElevationM)
    : 0;
  const isFlat = elevationRangeM < FLAT_ELEVATION_THRESHOLD_M;
  const defaultExaggeration = computeDefaultExaggeration(
    elevationRangeM,
    bounds.horizontalExtentM,
  );
  const firstDist = points[0].distanceM;
  const lastDist = points[points.length - 1].distanceM;
  const totalDistanceM = Math.max(lastDist - firstDist, cumulativeDistance);

  return {
    points,
    centerLat,
    centerLon,
    bounds,
    terrainBounds,
    minElevationM,
    maxElevationM,
    elevationRangeM,
    elevationAvailable,
    summitIndex,
    isFlat,
    defaultExaggeration,
    totalDistanceM,
  };
}

/**
 * Trims up to `trimMeters` (0..500m) from both start and end of the track
 * without mutating the source track. Always preserves at least 2 points.
 */
export function trimTrackForPrivacy(
  track: RouteTerrainTrack,
  trimMeters: number,
): RouteTerrainTrack {
  const safeTrim = clamp(
    Number.isFinite(trimMeters) ? trimMeters : 0,
    0,
    MAX_PRIVACY_TRIM_M,
  );
  if (safeTrim <= 0 || track.points.length <= 2) {
    return {
      points: track.points.slice(),
      summary: { ...track.summary },
    };
  }

  // Ensure monotonic cumulative distance even if a caller omitted distanceM.
  const distances: number[] = [];
  let running = 0;
  for (let i = 0; i < track.points.length; i += 1) {
    const point = track.points[i];
    if (i > 0) {
      const prev = track.points[i - 1];
      running += haversineDistanceM(prev.lat, prev.lon, point.lat, point.lon);
    }
    const dist =
      Number.isFinite(point.distanceM) && point.distanceM >= 0
        ? point.distanceM
        : running;
    distances.push(dist);
  }

  const startDist = distances[0];
  const endDist = distances[distances.length - 1];
  const span = endDist - startDist;
  if (span <= 0) {
    return {
      points: track.points.slice(),
      summary: { ...track.summary },
    };
  }

  // Leave at least 20% of the route or 60m intact for very short tracks.
  const maxSafeTrim = Math.max(0, (span - Math.min(60, span * 0.25)) / 2);
  const effectiveTrim = Math.min(safeTrim, maxSafeTrim);
  const minAllowed = startDist + effectiveTrim;
  const maxAllowed = endDist - effectiveTrim;

  const trimmed = track.points.filter((_, index) => {
    const d = distances[index];
    return d >= minAllowed && d <= maxAllowed;
  });

  if (trimmed.length >= 2) {
    return {
      points: trimmed,
      summary: { ...track.summary },
    };
  }

  const mid = Math.floor(track.points.length / 2);
  const startIdx = Math.max(0, mid - 1);
  return {
    points: track.points.slice(startIdx, Math.min(track.points.length, startIdx + 2)),
    summary: { ...track.summary },
  };
}
