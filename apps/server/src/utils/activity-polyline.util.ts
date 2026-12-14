import { createHash } from 'node:crypto';
import * as polyline from '@mapbox/polyline';

export const MAX_OVERVIEW_POLYLINE_POINTS = 250;

export function normalizeActivityPolylines(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function activityPolylineFingerprint(value: unknown) {
  const polylines = normalizeActivityPolylines(value);
  return createHash('sha1').update(JSON.stringify(polylines)).digest('hex');
}

/**
 * Uniformly decimates an encoded Google polyline when its point count exceeds
 * `maxPoints`, preserving both endpoints so overview/mini-maps stay smooth
 * while cutting response payload size and decode cost dramatically.
 */
export function decimateEncodedPolyline(
  encoded: string,
  maxPoints: number,
): string {
  if (!encoded || maxPoints < 2) return encoded;
  const coords = polyline.decode(encoded);
  if (coords.length <= maxPoints) return encoded;

  const lastIndex = coords.length - 1;
  const step = lastIndex / (maxPoints - 1);
  const sampled: Array<[number, number]> = new Array(maxPoints);
  for (let i = 0; i < maxPoints - 1; i++) {
    sampled[i] = coords[Math.round(i * step)];
  }
  sampled[maxPoints - 1] = coords[lastIndex];
  return polyline.encode(sampled);
}

/**
 * Computes map bounding box ([SW, NE] as [lat, lng]) and center ([lng, lat])
 * in a single linear pass with zero intermediate object allocations.
 */
export function computePolylineBoundsAndCenter(
  maps: ReadonlyArray<{ polyline: string }>,
): {
  bounds?: [[number, number], [number, number]];
  center?: [number, number];
} {
  if (!maps || maps.length === 0) {
    return {};
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let hasPoint = false;

  for (const item of maps) {
    if (!item.polyline) continue;
    const coords = polyline.decode(item.polyline);
    for (let i = 0; i < coords.length; i++) {
      const lat = coords[i][0];
      const lng = coords[i][1];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      hasPoint = true;
    }
  }

  if (!hasPoint) {
    return {};
  }

  const bounds: [[number, number], [number, number]] = [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
  const center: [number, number] = [
    (minLng + maxLng) / 2,
    (minLat + maxLat) / 2,
  ];
  return { bounds, center };
}
