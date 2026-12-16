import { localMetersToLatLon } from "./projection";
import type {
  ContourSegment,
  ProjectedTrack,
  TerrainHeightfield,
} from "./types";

export const TERRARIUM_TILE_SIZE = 256;
export const TERRARIUM_TILE_URL_TEMPLATE =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export type TileCoord = {
  z: number;
  x: number;
  y: number;
};

export type DecodedTileElevation = {
  width: number;
  height: number;
  elevations: Float32Array;
};

export type TileFetcher = (
  coord: TileCoord,
  signal?: AbortSignal,
) => Promise<DecodedTileElevation | null>;

const MAX_CACHE_TILES = 96;
const tileCache = new Map<string, DecodedTileElevation>();

function cacheKey(coord: TileCoord) {
  return `${coord.z}/${coord.x}/${coord.y}`;
}

function putCachedTile(coord: TileCoord, tile: DecodedTileElevation) {
  const key = cacheKey(coord);
  if (tileCache.size >= MAX_CACHE_TILES) {
    const oldest = tileCache.keys().next().value;
    if (oldest !== undefined) tileCache.delete(oldest);
  }
  tileCache.set(key, tile);
}

/**
 * Decodes AWS Terrarium RGB channels into elevation in meters:
 * `(R * 256 + G + B / 256) - 32768`.
 */
export function decodeTerrariumRgb(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function decodeTerrariumRgbaBuffer(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): DecodedTileElevation {
  const count = width * height;
  const elevations = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const offset = i * 4;
    elevations[i] = decodeTerrariumRgb(
      rgba[offset],
      rgba[offset + 1],
      rgba[offset + 2],
    );
  }
  return { width, height, elevations };
}

export function latLonToTileFloat(
  lat: number,
  lon: number,
  zoom: number,
): { x: number; y: number } {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function latLonToTileXY(
  lat: number,
  lon: number,
  zoom: number,
): TileCoord {
  const { x, y } = latLonToTileFloat(lat, lon, zoom);
  const n = 2 ** zoom;
  return {
    z: zoom,
    x: Math.max(0, Math.min(n - 1, Math.floor(x))),
    y: Math.max(0, Math.min(n - 1, Math.floor(y))),
  };
}

export function selectTerrariumTiles(
  projected: ProjectedTrack,
  maxTiles = 16,
): { zoom: number; tiles: TileCoord[] } {
  const { terrainBounds, centerLat, centerLon } = projected;
  const nw = localMetersToLatLon(
    terrainBounds.minX,
    terrainBounds.minZ,
    centerLat,
    centerLon,
  );
  const se = localMetersToLatLon(
    terrainBounds.maxX,
    terrainBounds.maxZ,
    centerLat,
    centerLon,
  );
  const minLat = Math.min(nw.lat, se.lat);
  const maxLat = Math.max(nw.lat, se.lat);
  const minLon = Math.min(nw.lon, se.lon);
  const maxLon = Math.max(nw.lon, se.lon);

  let chosenZoom = 9;
  for (let zoom = 14; zoom >= 8; zoom -= 1) {
    const topLeft = latLonToTileXY(maxLat, minLon, zoom);
    const bottomRight = latLonToTileXY(minLat, maxLon, zoom);
    const countX = Math.abs(bottomRight.x - topLeft.x) + 1;
    const countY = Math.abs(bottomRight.y - topLeft.y) + 1;
    if (countX * countY <= maxTiles) {
      chosenZoom = zoom;
      break;
    }
  }

  const topLeft = latLonToTileXY(maxLat, minLon, chosenZoom);
  const bottomRight = latLonToTileXY(minLat, maxLon, chosenZoom);
  const startX = Math.min(topLeft.x, bottomRight.x);
  const endX = Math.max(topLeft.x, bottomRight.x);
  const startY = Math.min(topLeft.y, bottomRight.y);
  const endY = Math.max(topLeft.y, bottomRight.y);

  const tiles: TileCoord[] = [];
  for (let x = startX; x <= endX; x += 1) {
    for (let y = startY; y <= endY; y += 1) {
      tiles.push({ z: chosenZoom, x, y });
    }
  }
  return { zoom: chosenZoom, tiles };
}

async function decodePngArrayBufferInBrowser(
  buffer: ArrayBuffer,
): Promise<DecodedTileElevation | null> {
  if (typeof createImageBitmap === "undefined") return null;
  const blob = new Blob([buffer], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    let ctx:
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null = null;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    } else if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, width, height);
    return decodeTerrariumRgbaBuffer(imageData.data, width, height);
  } finally {
    bitmap.close();
  }
}

export async function fetchTerrariumTileDefault(
  coord: TileCoord,
  signal?: AbortSignal,
): Promise<DecodedTileElevation | null> {
  const key = cacheKey(coord);
  const cached = tileCache.get(key);
  if (cached) return cached;

  const url = TERRARIUM_TILE_URL_TEMPLATE.replace("{z}", String(coord.z))
    .replace("{x}", String(coord.x))
    .replace("{y}", String(coord.y));

  try {
    const response = await fetch(url, { mode: "cors", signal });
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    const decoded = await decodePngArrayBufferInBrowser(buffer);
    if (!decoded) return null;
    putCachedTile(coord, decoded);
    return decoded;
  } catch {
    return null;
  }
}

function sampleTileMosaic(
  tiles: Map<string, DecodedTileElevation>,
  zoom: number,
  lat: number,
  lon: number,
): number | null {
  const { x: xFloat, y: yFloat } = latLonToTileFloat(lat, lon, zoom);
  const n = 2 ** zoom;
  const tx = Math.max(0, Math.min(n - 1, Math.floor(xFloat)));
  const ty = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));
  const tile = tiles.get(`${zoom}/${tx}/${ty}`);
  if (!tile) return null;

  const px = Math.min(
    tile.width - 1,
    Math.max(0, (xFloat - tx) * tile.width),
  );
  const py = Math.min(
    tile.height - 1,
    Math.max(0, (yFloat - ty) * tile.height),
  );
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = Math.min(tile.width - 1, x0 + 1);
  const y1 = Math.min(tile.height - 1, y0 + 1);
  const fx = px - x0;
  const fy = py - y0;

  const h00 = tile.elevations[y0 * tile.width + x0];
  const h10 = tile.elevations[y0 * tile.width + x1];
  const h01 = tile.elevations[y1 * tile.width + x0];
  const h11 = tile.elevations[y1 * tile.width + x1];

  const top = h00 + (h10 - h00) * fx;
  const bottom = h01 + (h11 - h01) * fx;
  const elevation = top + (bottom - top) * fy;
  return Number.isFinite(elevation) ? elevation : null;
}

export function sampleHeightfield(
  field: TerrainHeightfield,
  xM: number,
  zM: number,
): number {
  const spanX = Math.max(field.maxX - field.minX, 1e-6);
  const spanZ = Math.max(field.maxZ - field.minZ, 1e-6);
  const u = Math.min(1, Math.max(0, (xM - field.minX) / spanX));
  const v = Math.min(1, Math.max(0, (zM - field.minZ) / spanZ));

  const gx = u * (field.cols - 1);
  const gz = v * (field.rows - 1);
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gz);
  const c1 = Math.min(field.cols - 1, c0 + 1);
  const r1 = Math.min(field.rows - 1, r0 + 1);
  const fc = gx - c0;
  const fr = gz - r0;

  const h00 = field.heights[r0 * field.cols + c0];
  const h10 = field.heights[r0 * field.cols + c1];
  const h01 = field.heights[r1 * field.cols + c0];
  const h11 = field.heights[r1 * field.cols + c1];

  const top = h00 + (h10 - h00) * fc;
  const bottom = h01 + (h11 - h01) * fc;
  return top + (bottom - top) * fr;
}

/**
 * Builds a clean, smooth local terrain mesh interpolated from the route's own
 * elevations when DEM tiles are unavailable or offline.
 */
export function buildSyntheticHeightfield(
  projected: ProjectedTrack,
  resolution = 80,
): TerrainHeightfield {
  const cols = Math.max(16, resolution);
  const rows = Math.max(16, resolution);
  const { terrainBounds, points, minElevationM, elevationRangeM } = projected;
  const heights = new Float32Array(cols * rows);

  // Subsample route control points so IDW interpolation stays instant (< 5ms).
  const maxSamples = 64;
  const step = Math.max(1, Math.floor(points.length / maxSamples));
  const samples: Array<{ xM: number; zM: number; elevationM: number }> = [];
  for (let i = 0; i < points.length; i += step) {
    samples.push(points[i]);
  }
  const last = points[points.length - 1];
  if (samples[samples.length - 1] !== last) samples.push(last);

  const extent = Math.max(projected.bounds.horizontalExtentM, 260);
  const influenceRadiusSq = (extent * 0.45) ** 2;
  const baseElevation = minElevationM;

  let fieldMin = Infinity;
  let fieldMax = -Infinity;

  for (let r = 0; r < rows; r += 1) {
    const v = r / (rows - 1);
    const zM =
      terrainBounds.minZ + v * (terrainBounds.maxZ - terrainBounds.minZ);
    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const xM =
        terrainBounds.minX + u * (terrainBounds.maxX - terrainBounds.minX);

      let weightSum = 0;
      let elevSum = 0;
      let minDistSq = Infinity;
      for (let s = 0; s < samples.length; s += 1) {
        const dx = xM - samples[s].xM;
        const dz = zM - samples[s].zM;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) minDistSq = dSq;
        const w = 1 / (dSq + influenceRadiusSq * 0.08);
        weightSum += w;
        elevSum += w * samples[s].elevationM;
      }

      const idwElev = weightSum > 0 ? elevSum / weightSum : baseElevation;
      // Gently taper distant terrain outside the route corridor toward base elevation.
      const falloff = Math.exp(-minDistSq / (influenceRadiusSq * 2.2));
      const height = baseElevation + (idwElev - baseElevation) * falloff;

      // Add very subtle organic topographic contour undulation only when route is flat so contour grid reads cleanly.
      const subtleRipple =
        elevationRangeM < 10
          ? Math.sin(u * Math.PI * 3) * Math.cos(v * Math.PI * 3) * 0.4
          : 0;
      const finalHeight = height + subtleRipple;
      heights[r * cols + c] = finalHeight;
      if (finalHeight < fieldMin) fieldMin = finalHeight;
      if (finalHeight > fieldMax) fieldMax = finalHeight;
    }
  }

  return {
    cols,
    rows,
    minX: terrainBounds.minX,
    maxX: terrainBounds.maxX,
    minZ: terrainBounds.minZ,
    maxZ: terrainBounds.maxZ,
    minElevationM: fieldMin,
    maxElevationM: fieldMax,
    heights,
    source: "synthetic",
  };
}

export async function fetchTerrariumHeightfield(
  projected: ProjectedTrack,
  options: {
    resolution?: number;
    maxTiles?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    fetchTile?: TileFetcher;
  } = {},
): Promise<TerrainHeightfield> {
  const resolution = options.resolution ?? 128;
  const maxTiles = options.maxTiles ?? 16;
  const timeoutMs = options.timeoutMs ?? 6_500;
  const fetchTile = options.fetchTile ?? fetchTerrariumTileDefault;

  const { zoom, tiles } = selectTerrariumTiles(projected, maxTiles);

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onOuterAbort);
  const timer =
    typeof setTimeout !== "undefined"
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const results = await Promise.all(
      tiles.map(async (coord) => ({
        coord,
        decoded: await fetchTile(coord, controller.signal),
      })),
    );
    const tileMap = new Map<string, DecodedTileElevation>();
    for (const item of results) {
      if (item.decoded) {
        tileMap.set(cacheKey(item.coord), item.decoded);
      }
    }

    // Require all requested tiles so there are no sharp missing-tile cliffs.
    if (tileMap.size !== tiles.length || tileMap.size === 0) {
      return buildSyntheticHeightfield(projected, Math.min(resolution, 80));
    }

    const cols = resolution;
    const rows = resolution;
    const { terrainBounds, centerLat, centerLon } = projected;
    const heights = new Float32Array(cols * rows);
    let minElev = Infinity;
    let maxElev = -Infinity;

    for (let r = 0; r < rows; r += 1) {
      const v = r / (rows - 1);
      const zM =
        terrainBounds.minZ + v * (terrainBounds.maxZ - terrainBounds.minZ);
      for (let c = 0; c < cols; c += 1) {
        const u = c / (cols - 1);
        const xM =
          terrainBounds.minX + u * (terrainBounds.maxX - terrainBounds.minX);
        const { lat, lon } = localMetersToLatLon(xM, zM, centerLat, centerLon);
        const sampled = sampleTileMosaic(tileMap, zoom, lat, lon);
        if (sampled === null) {
          return buildSyntheticHeightfield(projected, Math.min(resolution, 80));
        }
        heights[r * cols + c] = sampled;
        if (sampled < minElev) minElev = sampled;
        if (sampled > maxElev) maxElev = sampled;
      }
    }

    return {
      cols,
      rows,
      minX: terrainBounds.minX,
      maxX: terrainBounds.maxX,
      minZ: terrainBounds.minZ,
      maxZ: terrainBounds.maxZ,
      minElevationM: minElev,
      maxElevationM: maxElev,
      heights,
      source: "terrarium",
    };
  } catch {
    return buildSyntheticHeightfield(projected, Math.min(resolution, 80));
  } finally {
    if (timer !== null) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
  }
}

export function chooseContourIntervals(elevationRangeM: number): {
  minorM: number;
  majorM: number;
} {
  if (elevationRangeM <= 12) return { minorM: 2, majorM: 10 };
  if (elevationRangeM <= 40) return { minorM: 5, majorM: 25 };
  if (elevationRangeM <= 140) return { minorM: 10, majorM: 50 };
  if (elevationRangeM <= 520) return { minorM: 20, majorM: 100 };
  if (elevationRangeM <= 1100) return { minorM: 25, majorM: 125 };
  return { minorM: 50, majorM: 250 };
}

/**
 * Separable binomial smoothing pass over a TerrainHeightfield to remove raw DEM
 * quantization steps while preserving major ridges and valleys.
 */
export function smoothHeightfield(
  field: TerrainHeightfield,
  passes = 2,
): TerrainHeightfield {
  const { cols, rows } = field;
  if (passes <= 0 || cols < 3 || rows < 3) return field;

  let src = new Float32Array(field.heights);
  const tmp = new Float32Array(cols * rows);
  let dst = new Float32Array(cols * rows);

  for (let pass = 0; pass < passes; pass += 1) {
    // Horizontal [1, 2, 1] / 4
    for (let r = 0; r < rows; r += 1) {
      const rowOff = r * cols;
      tmp[rowOff] = (src[rowOff] * 3 + src[rowOff + 1]) * 0.25;
      for (let c = 1; c < cols - 1; c += 1) {
        tmp[rowOff + c] =
          (src[rowOff + c - 1] + src[rowOff + c] * 2 + src[rowOff + c + 1]) *
          0.25;
      }
      tmp[rowOff + cols - 1] =
        (src[rowOff + cols - 2] + src[rowOff + cols - 1] * 3) * 0.25;
    }
    // Vertical [1, 2, 1] / 4
    for (let c = 0; c < cols; c += 1) {
      dst[c] = (tmp[c] * 3 + tmp[cols + c]) * 0.25;
      for (let r = 1; r < rows - 1; r += 1) {
        dst[r * cols + c] =
          (tmp[(r - 1) * cols + c] +
            tmp[r * cols + c] * 2 +
            tmp[(r + 1) * cols + c]) *
          0.25;
      }
      const last = (rows - 1) * cols + c;
      dst[last] = (tmp[(rows - 2) * cols + c] + tmp[last] * 3) * 0.25;
    }
    const swap = src;
    src = dst;
    dst = swap;
  }

  let minElevationM = Infinity;
  let maxElevationM = -Infinity;
  for (let i = 0; i < src.length; i += 1) {
    const h = src[i];
    if (h < minElevationM) minElevationM = h;
    if (h > maxElevationM) maxElevationM = h;
  }

  return {
    ...field,
    minElevationM,
    maxElevationM,
    heights: src,
  };
}

/**
 * Bilinearly resamples a TerrainHeightfield onto a tighter local bounding box
 * (used by museum-print posters so a route framed inside a wide landscape DEM
 * still exports as a bold, well-proportioned sculptural slab without extra fetches).
 */
export function cropHeightfield(
  field: TerrainHeightfield,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  resolution = 104,
): TerrainHeightfield {
  const cols = Math.max(16, resolution);
  const rows = Math.max(16, resolution);
  const minX = Math.max(field.minX, bounds.minX);
  const maxX = Math.min(field.maxX, bounds.maxX);
  const minZ = Math.max(field.minZ, bounds.minZ);
  const maxZ = Math.min(field.maxZ, bounds.maxZ);
  if (maxX <= minX || maxZ <= minZ) return field;

  const heights = new Float32Array(cols * rows);
  let minElevationM = Infinity;
  let maxElevationM = -Infinity;

  for (let r = 0; r < rows; r += 1) {
    const v = r / (rows - 1);
    const zM = minZ + v * (maxZ - minZ);
    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const xM = minX + u * (maxX - minX);
      const h = sampleHeightfield(field, xM, zM);
      heights[r * cols + c] = h;
      if (h < minElevationM) minElevationM = h;
      if (h > maxElevationM) maxElevationM = h;
    }
  }

  return {
    cols,
    rows,
    minX,
    maxX,
    minZ,
    maxZ,
    minElevationM,
    maxElevationM,
    heights,
    source: field.source,
  };
}

/**
 * Extracts minor and major contour line segments from a TerrainHeightfield via
 * Marching Squares. Coordinates are `[x1, elevationM, z1, x2, elevationM, z2]`.
 */
export function extractContourSegments(
  field: TerrainHeightfield,
  overrideMinorM?: number,
): {
  minor: ContourSegment[];
  major: ContourSegment[];
  minorStepM: number;
  majorStepM: number;
} {
  const rangeM = Math.max(0, field.maxElevationM - field.minElevationM);
  const auto = chooseContourIntervals(rangeM);
  const minorM = overrideMinorM ?? auto.minorM;
  const majorM = minorM * 5;
  if (rangeM < 0.5) {
    return { minor: [], major: [], minorStepM: minorM, majorStepM: majorM };
  }

  const startLevel = Math.ceil(field.minElevationM / minorM) * minorM;
  const endLevel = Math.floor(field.maxElevationM / minorM) * minorM;
  const maxLevels = 85;
  const levelCount = Math.max(0, Math.floor((endLevel - startLevel) / minorM) + 1);
  const effectiveMinor =
    levelCount > maxLevels
      ? minorM * Math.ceil(levelCount / maxLevels)
      : minorM;
  const effectiveMajor = Math.max(majorM, effectiveMinor * 5);

  const minor: ContourSegment[] = [];
  const major: ContourSegment[] = [];
  const dx = (field.maxX - field.minX) / (field.cols - 1);
  const dz = (field.maxZ - field.minZ) / (field.rows - 1);

  const interp = (a: number, b: number, level: number) => {
    const denom = b - a;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return Math.min(1, Math.max(0, (level - a) / denom));
  };

  for (let level = startLevel; level <= endLevel; level += effectiveMinor) {
    const isMajor = Math.abs(level % effectiveMajor) < 1e-3;
    const target = isMajor ? major : minor;

    for (let r = 0; r < field.rows - 1; r += 1) {
      const z0 = field.minZ + r * dz;
      const z1 = z0 + dz;
      const rowOffset = r * field.cols;
      const nextRowOffset = (r + 1) * field.cols;

      for (let c = 0; c < field.cols - 1; c += 1) {
        const h00 = field.heights[rowOffset + c];
        const h10 = field.heights[rowOffset + c + 1];
        const h11 = field.heights[nextRowOffset + c + 1];
        const h01 = field.heights[nextRowOffset + c];

        const mask =
          (h00 >= level ? 1 : 0) |
          (h10 >= level ? 2 : 0) |
          (h11 >= level ? 4 : 0) |
          (h01 >= level ? 8 : 0);
        if (mask === 0 || mask === 15) continue;

        const x0 = field.minX + c * dx;
        const x1 = x0 + dx;

        const crossings: Array<[number, number]> = [];
        // Top edge (00-10)
        if ((mask & 1) !== ((mask & 2) >> 1)) {
          crossings.push([x0 + interp(h00, h10, level) * dx, z0]);
        }
        // Right edge (10-11)
        if (((mask & 2) >> 1) !== ((mask & 4) >> 2)) {
          crossings.push([x1, z0 + interp(h10, h11, level) * dz]);
        }
        // Bottom edge (01-11)
        if (((mask & 8) >> 3) !== ((mask & 4) >> 2)) {
          crossings.push([x0 + interp(h01, h11, level) * dx, z1]);
        }
        // Left edge (00-01)
        if ((mask & 1) !== ((mask & 8) >> 3)) {
          crossings.push([x0, z0 + interp(h00, h01, level) * dz]);
        }

        if (crossings.length === 2) {
          target.push([
            crossings[0][0],
            level,
            crossings[0][1],
            crossings[1][0],
            level,
            crossings[1][1],
          ]);
        } else if (crossings.length === 4) {
          target.push([
            crossings[0][0],
            level,
            crossings[0][1],
            crossings[1][0],
            level,
            crossings[1][1],
          ]);
          target.push([
            crossings[2][0],
            level,
            crossings[2][1],
            crossings[3][0],
            level,
            crossings[3][1],
          ]);
        }
      }
    }
  }

  return {
    minor,
    major,
    minorStepM: effectiveMinor,
    majorStepM: effectiveMajor,
  };
}
