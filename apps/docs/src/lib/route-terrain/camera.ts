import type {
  CameraFraming,
  ProjectedTrack,
  RouteCameraViewMode,
  TerrainHeightfield,
} from "./types";
import { sampleHeightfield } from "./terrarium";

/**
 * Evaluates candidate azimuth angles around the route centroid against the DEM
 * heightfield so the camera sits on the lower-elevation valley side looking
 * toward higher background peaks without foreground hills occluding the route.
 */
export function chooseOptimalCameraAzimuth(
  projected: ProjectedTrack,
  heightfield?: TerrainHeightfield | null,
): { azimuthRad: number; foregroundOcclusionRisk: number } {
  const { bounds } = projected;
  const sizeX = Math.max(bounds.widthM, 20);
  const sizeZ = Math.max(bounds.depthM, 20);
  const preferredAzimuth = sizeX >= sizeZ ? Math.PI * 0.19 : Math.PI * 0.34;

  if (!heightfield) {
    return { azimuthRad: preferredAzimuth, foregroundOcclusionRisk: 0 };
  }

  const fieldRange = Math.max(
    0,
    heightfield.maxElevationM - heightfield.minElevationM,
  );
  if (fieldRange < 3) {
    return { azimuthRad: preferredAzimuth, foregroundOcclusionRisk: 0 };
  }

  const cx = bounds.centerX;
  const cz = bounds.centerZ;
  const routeMeanElev =
    projected.points.reduce(
      (sum, pt) => sum + sampleHeightfield(heightfield, pt.xM, pt.zM),
      0,
    ) / Math.max(1, projected.points.length);

  const halfSpan = Math.max(bounds.horizontalExtentM * 0.55, 280);
  const candidates = 12;
  let bestAzimuth = preferredAzimuth;
  let bestScore = -Infinity;
  let bestOcclusion = 0;

  for (let i = 0; i < candidates; i += 1) {
    const az = (i / candidates) * Math.PI * 2;
    const sinAz = Math.sin(az);
    const cosAz = Math.cos(az);
    // Camera direction (+sinAz, +cosAz) = foreground; opposite = background peaks
    const rightX = cosAz;
    const rightZ = -sinAz;

    let fgSum = 0;
    let fgMax = -Infinity;
    let bgSum = 0;
    let bgMax = -Infinity;
    let sampleCount = 0;

    for (const distMult of [0.65, 1.0, 1.35]) {
      for (const latMult of [-0.45, 0, 0.45]) {
        const fgX = cx + sinAz * halfSpan * distMult + rightX * halfSpan * latMult;
        const fgZ = cz + cosAz * halfSpan * distMult + rightZ * halfSpan * latMult;
        const bgX = cx - sinAz * halfSpan * distMult + rightX * halfSpan * latMult;
        const bgZ = cz - cosAz * halfSpan * distMult + rightZ * halfSpan * latMult;

        const fgElev = sampleHeightfield(heightfield, fgX, fgZ);
        const bgElev = sampleHeightfield(heightfield, bgX, bgZ);

        fgSum += fgElev;
        if (fgElev > fgMax) fgMax = fgElev;
        bgSum += bgElev;
        if (bgElev > bgMax) bgMax = bgElev;
        sampleCount += 1;
      }
    }

    const fgMean = fgSum / sampleCount;
    const bgMean = bgSum / sampleCount;
    const fgExcessAboveRoute = Math.max(0, fgMax - routeMeanElev);
    const occlusionRisk = Math.min(1, fgExcessAboveRoute / Math.max(fieldRange, 20));

    // Gentle alignment tie-breaker toward the pleasing oblique angle when terrain is nearly level
    const angleDelta = Math.abs(Math.atan2(Math.sin(az - preferredAzimuth), Math.cos(az - preferredAzimuth)));
    const tieBreaker = (1 - angleDelta / Math.PI) * fieldRange * 0.08;

    // Strongly favor low foreground & dramatic rising background peaks, penalizing foreground walls
    const score =
      (bgMean - fgMean) * 1.15 +
      (bgMax - fgMax) * 0.45 -
      fgExcessAboveRoute * 1.65 +
      tieBreaker;

    if (score > bestScore) {
      bestScore = score;
      bestAzimuth = az;
      bestOcclusion = occlusionRisk;
    }
  }

  return {
    azimuthRad: bestAzimuth,
    foregroundOcclusionRisk: bestOcclusion,
  };
}

/**
 * Computes centered bounding-box camera framing so the route reliably fills
 * ~65–75% of the viewport across any scale (400m track to 120km ride),
 * using terrain-aware azimuth selection so the camera looks from valley toward peaks.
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

  // Terrain-aware oblique 3D camera: look from low valley toward high backdrop peaks
  const { azimuthRad, foregroundOcclusionRisk } = chooseOptimalCameraAzimuth(
    projected,
    heightfield,
  );
  // Slightly higher pitch on flat routes or if foreground hills are near the sightline;
  // scenic oblique ~32° when clear valley overlooks dramatic background peaks.
  const basePitchDeg = projected.isFlat ? 42 : 33;
  const pitchDeg = Math.min(50, basePitchDeg + foregroundOcclusionRisk * 11);
  const elevationRad = (pitchDeg * Math.PI) / 180;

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
  const depthBias = projectedDepth * cosEl * 0.25;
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
