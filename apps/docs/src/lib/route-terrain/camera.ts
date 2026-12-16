import type {
  CameraFraming,
  ProjectedTrack,
  RouteCameraViewMode,
  TerrainHeightfield,
} from "./types";
import { sampleHeightfield } from "./terrarium";

/**
 * Computes centered bounding-box camera framing so the route reliably fills
 * ~65–75% of the viewport across any scale (400m track to 120km ride).
 */
export function computeCameraFraming(
  projected: ProjectedTrack,
  exaggeration: number,
  aspect: number,
  fovDeg: number,
  viewMode: RouteCameraViewMode,
  heightfield?: TerrainHeightfield | null,
): CameraFraming {
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) ? aspect : 16 / 9);
  const safeFovRad = (Math.max(20, Math.min(75, fovDeg)) * Math.PI) / 180;
  const halfVFov = safeFovRad / 2;
  const halfHFov = Math.atan(Math.tan(halfVFov) * safeAspect);

  const baseElevation = heightfield
    ? heightfield.minElevationM
    : projected.minElevationM;

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < projected.points.length; i += 1) {
    const p = projected.points[i];
    const elev = heightfield
      ? sampleHeightfield(heightfield, p.xM, p.zM)
      : p.elevationM;
    const y = (elev - baseElevation) * exaggeration;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    minY = 0;
    maxY = 0;
  }

  const { bounds } = projected;
  const targetX = bounds.centerX;
  const targetY = (minY + maxY) / 2;
  const targetZ = bounds.centerZ;
  const sizeX = Math.max(bounds.widthM, 20);
  const sizeY = Math.max(maxY - minY, 2);
  const sizeZ = Math.max(bounds.depthM, 20);

  // Fill ratio ~0.70 of viewport (65–75% target).
  const fillRatio = viewMode === "topDown2d" ? 0.72 : 0.7;

  if (viewMode === "topDown2d") {
    const distForWidth = sizeX / 2 / (Math.tan(halfHFov) * fillRatio);
    const distForDepth = sizeZ / 2 / (Math.tan(halfVFov) * fillRatio);
    const distance = Math.max(distForWidth, distForDepth, 60);
    // Tiny +Z offset prevents OrbitControls gimbal lock at exact 0 polar angle while staying North-up.
    const zEpsilon = distance * 0.002;
    return {
      position: [targetX, targetY + distance, targetZ + zEpsilon],
      target: [targetX, targetY, targetZ],
      near: Math.max(0.5, distance * 0.002),
      far: Math.max(
        distance * 18,
        projected.terrainBounds.horizontalExtentM * 6,
      ),
      minDistance: Math.max(15, distance * 0.18),
      maxDistance: Math.max(distance * 4.5, bounds.horizontalExtentM * 6),
    };
  }

  // Oblique 3D camera: pick a pleasing azimuth (~35° off the broader axis) and immersive pitch.
  const azimuthRad = sizeX >= sizeZ ? Math.PI * 0.19 : Math.PI * 0.34;
  const elevationRad = projected.isFlat ? (39 * Math.PI) / 180 : (34 * Math.PI) / 180;

  const cosAz = Math.cos(azimuthRad);
  const sinAz = Math.sin(azimuthRad);
  const cosEl = Math.cos(elevationRad);
  const sinEl = Math.sin(elevationRad);

  // Project the 3D bounding box extents onto camera right and camera up axes.
  const projectedWidth = Math.abs(sizeX * cosAz) + Math.abs(sizeZ * sinAz);
  const projectedDepth = Math.abs(sizeX * sinAz) + Math.abs(sizeZ * cosAz);
  const projectedHeight = projectedDepth * sinEl + sizeY * cosEl;

  const distH = projectedWidth / 2 / (Math.tan(halfHFov) * fillRatio);
  const distV = projectedHeight / 2 / (Math.tan(halfVFov) * fillRatio);
  // Add half the projected depth along the view ray so front vertices never clip.
  const depthBias = (projectedDepth * cosEl) * 0.25;
  const distance = Math.max(distH, distV, 60) + depthBias;

  const offsetX = distance * cosEl * sinAz;
  const offsetY = distance * sinEl;
  const offsetZ = distance * cosEl * cosAz;

  return {
    position: [targetX + offsetX, targetY + offsetY, targetZ + offsetZ],
    target: [targetX, targetY, targetZ],
    near: Math.max(0.5, distance * 0.002),
    far: Math.max(
      distance * 18,
      projected.terrainBounds.horizontalExtentM * 6,
    ),
    minDistance: Math.max(15, distance * 0.2),
    maxDistance: Math.max(distance * 4.5, bounds.horizontalExtentM * 6),
  };
}

/**
 * Picks a clean cartographic scale-bar length in meters that spans roughly
 * 12–24% of the visible horizontal width.
 */
export function chooseScaleBarMeters(visibleWidthMeters: number): number {
  const target = Math.max(10, visibleWidthMeters * 0.18);
  const niceSteps = [
    10, 20, 50, 100, 200, 250, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000,
  ];
  for (const step of niceSteps) {
    if (step >= target) return step;
  }
  return 50_000;
}
