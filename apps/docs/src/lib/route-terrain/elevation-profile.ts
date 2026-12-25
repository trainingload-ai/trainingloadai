import { chartColorsByScheme } from "@trainingloadai/design-tokens/charts";
import { colors } from "@trainingloadai/design-tokens/colors";
import { deriveSmoothedGrades } from "./metrics";
import type { ProjectedTrack, RouteStudioColorScheme } from "./types";

export type ElevationGradientTone = "flat" | "uphill" | "downhill";

export type ElevationGradientStop = {
  offset: number;
  tone: ElevationGradientTone;
  opacity: number;
};

export type ElevationDistanceTick = {
  ratio: number;
  distanceM: number;
};

export type ElevationProfileModel = {
  /** Starting distance of the source track segment in meters. */
  startDistanceM: number;
  /** Visible axis origin in meters (0 when rebased for privacy trim). */
  axisStartDistanceM: number;
  /** Horizontal distance span of the profile in meters. */
  spanM: number;
  /** Normalized horizontal positions in [0, 1] per track point. */
  xNorm: number[];
  /** Normalized vertical positions in [0, 1] per track point (0 = max, 1 = min, 0.5 = flat). */
  yNorm: number[];
  highIndex: number;
  lowIndex: number;
  highElevationM: number;
  lowElevationM: number;
  hasElevationVariation: boolean;
  grades: Array<number | null>;
  stops: ElevationGradientStop[];
  ticks: ElevationDistanceTick[];
};

export type BuildElevationProfileOptions = {
  /**
   * Rebase X-axis distance labels to start at 0 m so privacy-trimmed posters
   * never leak how many meters were stripped from the start of the route.
   */
  rebaseDistanceToZero?: boolean;
};

export type ElevationProfilePalette = {
  uphillHex: string;
  downhillHex: string;
  flatHex: string;
  cardHex: string;
  dividerHex: string;
};

const TICK_RATIOS = [0, 0.25, 0.5, 0.75, 1] as const;

export function resolveElevationProfilePalette(
  colorScheme: RouteStudioColorScheme,
): ElevationProfilePalette {
  const chart = chartColorsByScheme[colorScheme];
  const semantic = colors[colorScheme];
  return {
    uphillHex: chart.warning,
    downhillHex: chart.fitness,
    flatHex: semantic.mutedForeground,
    cardHex: semantic.card,
    dividerHex: semantic.divider,
  };
}

/**
 * Shared elevation profile geometry, distance-averaged slope gradient stops,
 * extrema, and axis ticks consumed by both the interactive web SVG profile
 * and the Canvas route poster renderer.
 */
export function buildElevationProfileModel(
  projected: ProjectedTrack,
  options?: BuildElevationProfileOptions,
): ElevationProfileModel | null {
  const { points, minElevationM, elevationRangeM, summitIndex } = projected;
  if (!projected.elevationAvailable || points.length < 2) return null;

  const startDistanceM = points[0].distanceM;
  const spanM = points[points.length - 1].distanceM - startDistanceM;
  if (!Number.isFinite(spanM) || spanM <= 0) return null;

  const hasElevationVariation =
    Number.isFinite(elevationRangeM) && elevationRangeM > 0;
  const xNorm = points.map((p) => (p.distanceM - startDistanceM) / spanM);
  const yNorm = points.map((p) =>
    hasElevationVariation
      ? 1 - (p.elevationM - minElevationM) / elevationRangeM
      : 0.5,
  );

  const highIndex =
    summitIndex >= 0 && summitIndex < points.length ? summitIndex : 0;
  const rawLowIndex = points.findIndex((p) => p.elevationM === minElevationM);
  const lowIndex = rawLowIndex >= 0 ? rawLowIndex : 0;

  // Average slope over distance rather than sample count so GPS noise or
  // denser recording on a bend never creates spurious color stripes.
  const grades = deriveSmoothedGrades(points);
  const count = Math.min(52, Math.max(1, Math.floor(spanM / 55)));
  const stops: ElevationGradientStop[] = [];
  let left = 0;
  for (let bin = 0; bin < count; bin += 1) {
    const from = startDistanceM + (bin * spanM) / count;
    const to = startDistanceM + ((bin + 1) * spanM) / count;
    while (left + 1 < points.length && points[left + 1].distanceM <= from) {
      left += 1;
    }
    let rise = 0;
    for (
      let i = left;
      i + 1 < points.length && points[i].distanceM < to;
      i += 1
    ) {
      const width =
        Math.min(to, points[i + 1].distanceM) -
        Math.max(from, points[i].distanceM);
      rise += (width * ((grades[i] ?? 0) + (grades[i + 1] ?? 0))) / 2;
    }
    const slope = rise / (to - from || 1);
    const flat = Math.abs(slope) < 2;
    stops.push({
      offset: (bin + 0.5) / count,
      tone: flat ? "flat" : slope > 0 ? "uphill" : "downhill",
      opacity: flat ? 0.1 : Math.min(0.32, 0.12 + Math.abs(slope) * 0.013),
    });
  }

  const axisStartDistanceM = options?.rebaseDistanceToZero ? 0 : startDistanceM;
  const ticks: ElevationDistanceTick[] = TICK_RATIOS.map((ratio) => ({
    ratio,
    distanceM: axisStartDistanceM + spanM * ratio,
  }));

  return {
    startDistanceM,
    axisStartDistanceM,
    spanM,
    xNorm,
    yNorm,
    highIndex,
    lowIndex,
    highElevationM: points[highIndex].elevationM,
    lowElevationM: points[lowIndex].elevationM,
    hasElevationVariation,
    grades,
    stops,
    ticks,
  };
}
