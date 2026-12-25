export type RouteTerrainPoint = {
  lat: number;
  lon: number;
  elevationM?: number;
  distanceM: number;
  paceSecPerKm?: number;
  speedMps?: number;
  heartRateBpm?: number;
  powerW?: number;
  cadenceRpm?: number;
  gradePct?: number;
  timestampMs?: number;
};

export type RouteTerrainSummary = {
  title?: string;
  dateIso?: string;
  sport?: string;
  totalDistanceM: number;
  totalAscentM?: number;
  avgPaceSecPerKm?: number;
  avgSpeedMps?: number;
  avgHeartRateBpm?: number;
  avgPowerW?: number;
  durationSec?: number;
};

export type RouteTerrainTrack = {
  points: RouteTerrainPoint[];
  summary: RouteTerrainSummary;
};

export type RouteMetricMode = "pace" | "heartRate" | "power" | "grade";

export type RouteColorMode = "route" | RouteMetricMode;

export type RouteStudioThemeId = "animeCel" | "mangaInk";

export type RouteStudioColorScheme = "light" | "dark";

export type LiveCameraSnapshot = {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
  aspect: number;
  /** True only when the user manually orbited, panned, or zoomed the 3D view. */
  userAdjusted?: boolean;
  /** Heightfield source active when the snapshot was captured. */
  heightfieldSource?: TerrainSource;
};

export type RouteCameraViewMode = "oblique3d" | "topDown2d";

export type RouteProfileOverlayMode = "none" | "heartRate" | "pace";

export type PosterAspectRatio = "16:9" | "4:5" | "9:16";

export type PosterStatKey =
  | "distance"
  | "ascent"
  | "avgPace"
  | "avgHeartRate"
  | "avgPower";

export type ProjectedRoutePoint = RouteTerrainPoint & {
  index: number;
  xM: number;
  zM: number;
  elevationM: number;
};

export type RouteBounds2D = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  widthM: number;
  depthM: number;
  centerX: number;
  centerZ: number;
  horizontalExtentM: number;
};

export type ProjectedTrack = {
  points: ProjectedRoutePoint[];
  centerLat: number;
  centerLon: number;
  bounds: RouteBounds2D;
  terrainBounds: RouteBounds2D;
  minElevationM: number;
  maxElevationM: number;
  elevationRangeM: number;
  elevationAvailable: boolean;
  summitIndex: number;
  isFlat: boolean;
  defaultExaggeration: number;
  totalDistanceM: number;
};

export type MetricScale = {
  mode: RouteMetricMode;
  available: boolean;
  variable: boolean;
  /** Value corresponding to normalized 0 (slow / low end of legend). */
  lowValue: number;
  /** Value corresponding to normalized 1 (fast / high end of legend). */
  highValue: number;
  values: Array<number | null>;
  normalized: Array<number | null>;
};

export type DetectedClimb = {
  id: number;
  startIndex: number;
  endIndex: number;
  startDistanceM: number;
  endDistanceM: number;
  gainM: number;
  avgGradePct: number;
  maxGradePct: number;
  summitElevationM: number;
};

export type TerrainSource = "terrarium" | "synthetic";

export type TerrainHeightfield = {
  cols: number;
  rows: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minElevationM: number;
  maxElevationM: number;
  heights: Float32Array;
  source: TerrainSource;
};

export type ContourSegment = [number, number, number, number, number, number];

export type CameraFraming = {
  position: [number, number, number];
  target: [number, number, number];
  near: number;
  far: number;
  minDistance: number;
  maxDistance: number;
};
