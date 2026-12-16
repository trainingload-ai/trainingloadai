import type { RouteMetricMode, RouteStudioThemeId } from "./types";

export type RgbTuple = [number, number, number];

export type TerrainRenderStyle =
  | "trailSign"
  | "nightRidge"
  | "surveyQuad"
  | "mangaInk"
  | "animeCel";

export type RouteStudioTheme = {
  id: RouteStudioThemeId;
  renderStyle: TerrainRenderStyle;
  isDark: boolean;
  defaultViewMode: "oblique3d" | "topDown2d";
  /** Canvas & paper background color. */
  canvasBgHex: string;
  /** Terrain slab top surface fill (lit tone). */
  surfaceHex: string;
  /** Primary cartographic ink / ridge line / cel outline color. */
  inkHex: string;
  /** How far side walls blend from surface toward ink (0..1). */
  wallShade: number;
  /** Directional slope shade intensity. */
  slopeShade: number;
  /** Whether to extrude architectural cut-out side skirts around the slab. */
  hasSkirt: boolean;
  /** Approximate number of ridge-slice lines across the terrain grid. */
  ridgeLineCount: number;
  /** Default classic route color (when colorMode === "route"). */
  routeDefaultHex: string;
  /** Clean inner halo behind route line. */
  routeHaloHex: string;
  /** Optional thin outer ink outline around the white halo (Manga Ink & Anime Cel). */
  routeOuterInkHex: string | null;
  /** Whether classic route renders dashed (Survey Quad). */
  routeDashed: boolean;
  /** Start ring stroke color & fill color. */
  startStrokeHex: string;
  startFillHex: string;
  /** Summit triangle fill & outline colors. */
  summitFillHex: string;
  summitOutlineHex: string;
  /** Interactive scrub marker fill & ring colors. */
  scrubFillHex: string;
  scrubRingHex: string;
  /** Contour line colors for 2D Survey Quad / fallback contours. */
  minorContourHex: string;
  majorContourHex: string;
  /** Poster typography & layout tokens. */
  posterBgHex: string;
  posterBorderHex: string;
  posterTitleHex: string;
  posterMutedHex: string;
  posterAccentHex: string;
  /** Swatch preview colors for UI theme buttons. */
  swatchBgHex: string;
  swatchAccentHex: string;
  /** Muted editorial cartographic ramps for optional FIT telemetry color modes. */
  metricRamps: Record<RouteMetricMode, string[]>;
};

export const ROUTE_STUDIO_THEME_ORDER: readonly RouteStudioThemeId[] = [
  "trailSign",
  "nightRidge",
  "surveyQuad",
  "mangaInk",
  "animeCel",
];

export const ROUTE_STUDIO_THEMES: Record<RouteStudioThemeId, RouteStudioTheme> = {
  trailSign: {
    id: "trailSign",
    renderStyle: "trailSign",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#E6EAEE",
    surfaceHex: "#EEF1F5",
    inkHex: "#1B2A3A",
    wallShade: 0.11,
    slopeShade: 0.14,
    hasSkirt: true,
    ridgeLineCount: 48,
    routeDefaultHex: "#D9480F",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: null,
    routeDashed: false,
    startStrokeHex: "#1B2A3A",
    startFillHex: "#FFFFFF",
    summitFillHex: "#1B2A3A",
    summitOutlineHex: "#FFFFFF",
    scrubFillHex: "#D9480F",
    scrubRingHex: "#FFFFFF",
    minorContourHex: "#5B6B7A",
    majorContourHex: "#1B2A3A",
    posterBgHex: "#E6EAEE",
    posterBorderHex: "#1B2A3A",
    posterTitleHex: "#1B2A3A",
    posterMutedHex: "#5B6875",
    posterAccentHex: "#C2410C",
    swatchBgHex: "#E6EAEE",
    swatchAccentHex: "#D9480F",
    metricRamps: {
      pace: ["#3B6E8C", "#2A8A7D", "#C77D20", "#C2410C"],
      heartRate: ["#2E7D6B", "#7C9A32", "#D97706", "#B91C1C"],
      power: ["#35658A", "#2B857B", "#C87D1D", "#B83B1D"],
      grade: ["#3B6E8C", "#4A7C59", "#C77D20", "#B91C1C"],
    },
  },
  nightRidge: {
    id: "nightRidge",
    renderStyle: "nightRidge",
    isDark: true,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#0F2233",
    surfaceHex: "#0F2233",
    inkHex: "#8EC5DA",
    wallShade: 0,
    slopeShade: 0,
    hasSkirt: false,
    ridgeLineCount: 64,
    routeDefaultHex: "#FFD9A0",
    routeHaloHex: "#FFD9A0",
    routeOuterInkHex: null,
    routeDashed: false,
    startStrokeHex: "#FFD9A0",
    startFillHex: "#0F2233",
    summitFillHex: "#FFD9A0",
    summitOutlineHex: "#0F2233",
    scrubFillHex: "#FFD9A0",
    scrubRingHex: "#0F2233",
    minorContourHex: "#5B8DA3",
    majorContourHex: "#8EC5DA",
    posterBgHex: "#0F2233",
    posterBorderHex: "#2C4C63",
    posterTitleHex: "#F4F7FA",
    posterMutedHex: "#8BA6BA",
    posterAccentHex: "#FFD9A0",
    swatchBgHex: "#0F2233",
    swatchAccentHex: "#FFD9A0",
    metricRamps: {
      pace: ["#67A8C9", "#7EC8C3", "#E6C77E", "#F59E6C"],
      heartRate: ["#6EC4B4", "#BBD37B", "#F2C472", "#EB7A6A"],
      power: ["#73B0D4", "#7CC8BA", "#EBC475", "#F0836B"],
      grade: ["#67A8C9", "#7BC2A8", "#ECC678", "#E87A64"],
    },
  },
  surveyQuad: {
    id: "surveyQuad",
    renderStyle: "surveyQuad",
    isDark: false,
    defaultViewMode: "topDown2d",
    canvasBgHex: "#F2EFE6",
    surfaceHex: "#F2EFE6",
    inkHex: "#1E1B18",
    wallShade: 0.08,
    slopeShade: 0.08,
    hasSkirt: false,
    ridgeLineCount: 44,
    routeDefaultHex: "#1E1B18",
    routeHaloHex: "#F7F4EC",
    routeOuterInkHex: null,
    routeDashed: true,
    startStrokeHex: "#1E1B18",
    startFillHex: "#F2EFE6",
    summitFillHex: "#1E1B18",
    summitOutlineHex: "#F2EFE6",
    scrubFillHex: "#C2410C",
    scrubRingHex: "#FFFFFF",
    minorContourHex: "#A4693D",
    majorContourHex: "#8D4D20",
    posterBgHex: "#F2EFE6",
    posterBorderHex: "#1E1B18",
    posterTitleHex: "#1E1B18",
    posterMutedHex: "#665E54",
    posterAccentHex: "#8D4D20",
    swatchBgHex: "#F2EFE6",
    swatchAccentHex: "#9A5B2E",
    metricRamps: {
      pace: ["#2E5F7A", "#2C7A68", "#B4691E", "#A63218"],
      heartRate: ["#2B705D", "#6F8A2E", "#B86B1A", "#A62828"],
      power: ["#2D5B80", "#2A786D", "#B86E1A", "#A33122"],
      grade: ["#2E5F7A", "#3D704C", "#B4691E", "#9F2A1F"],
    },
  },
  mangaInk: {
    id: "mangaInk",
    renderStyle: "mangaInk",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#FAFAFA",
    surfaceHex: "#FFFFFF",
    inkHex: "#111318",
    wallShade: 0.16,
    slopeShade: 0.25,
    hasSkirt: true,
    ridgeLineCount: 44,
    routeDefaultHex: "#E11D48",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: "#111318",
    routeDashed: false,
    startStrokeHex: "#111318",
    startFillHex: "#FFFFFF",
    summitFillHex: "#111318",
    summitOutlineHex: "#FFFFFF",
    scrubFillHex: "#E11D48",
    scrubRingHex: "#FFFFFF",
    minorContourHex: "#4B505A",
    majorContourHex: "#111318",
    posterBgHex: "#FAFAFA",
    posterBorderHex: "#111318",
    posterTitleHex: "#111318",
    posterMutedHex: "#555B66",
    posterAccentHex: "#E11D48",
    swatchBgHex: "#FFFFFF",
    swatchAccentHex: "#111318",
    metricRamps: {
      pace: ["#2B5D7C", "#1F7A6D", "#D97706", "#E11D48"],
      heartRate: ["#23705E", "#6F8C28", "#D97706", "#DC2626"],
      power: ["#285780", "#1E7873", "#D97706", "#E11D48"],
      grade: ["#2B5D7C", "#3A744B", "#D97706", "#BE123C"],
    },
  },
  animeCel: {
    id: "animeCel",
    renderStyle: "animeCel",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#EEF4F8",
    surfaceHex: "#E6ECD9",
    inkHex: "#1E2E42",
    wallShade: 0.22,
    slopeShade: 0.22,
    hasSkirt: true,
    ridgeLineCount: 42,
    routeDefaultHex: "#F05A28",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: "#1E2E42",
    routeDashed: false,
    startStrokeHex: "#1E2E42",
    startFillHex: "#FFFFFF",
    summitFillHex: "#1E2E42",
    summitOutlineHex: "#FFFFFF",
    scrubFillHex: "#F05A28",
    scrubRingHex: "#FFFFFF",
    minorContourHex: "#4E6882",
    majorContourHex: "#1E2E42",
    posterBgHex: "#EEF4F8",
    posterBorderHex: "#1E2E42",
    posterTitleHex: "#1E2E42",
    posterMutedHex: "#53687E",
    posterAccentHex: "#F05A28",
    swatchBgHex: "#C7D8BC",
    swatchAccentHex: "#F05A28",
    metricRamps: {
      pace: ["#3D7094", "#2E8A7A", "#DF8A24", "#F05A28"],
      heartRate: ["#32826B", "#7FA03B", "#E08E24", "#D94436"],
      power: ["#3B6994", "#2B867D", "#DF8A24", "#E6522C"],
      grade: ["#3D7094", "#558B5E", "#DF8A24", "#D94436"],
    },
  },
};

export function hexToRgbTuple(hex: string): RgbTuple {
  const clean = hex.replace("#", "");
  const int = parseInt(clean, 16);
  return [
    ((int >> 16) & 255) / 255,
    ((int >> 8) & 255) / 255,
    (int & 255) / 255,
  ];
}

export function interpolateHexRamp(
  stops: readonly string[],
  t: number,
): RgbTuple {
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (stops.length - 1);
  const left = Math.floor(scaled);
  const right = Math.min(stops.length - 1, left + 1);
  const frac = scaled - left;
  const c1 = hexToRgbTuple(stops[left]);
  const c2 = hexToRgbTuple(stops[right]);
  return [
    c1[0] + (c2[0] - c1[0]) * frac,
    c1[1] + (c2[1] - c1[1]) * frac,
    c1[2] + (c2[2] - c1[2]) * frac,
  ];
}

export function rgbTupleToCss([r, g, b]: RgbTuple): string {
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

export function sampleThemeMetricRgb(
  normalized: number | null,
  themeId: RouteStudioThemeId,
  mode: RouteMetricMode,
): RgbTuple {
  const theme = ROUTE_STUDIO_THEMES[themeId];
  if (normalized === null || !Number.isFinite(normalized)) {
    return hexToRgbTuple(theme.routeDefaultHex);
  }
  return interpolateHexRamp(theme.metricRamps[mode], normalized);
}

export function buildMetricGradientCss(
  themeId: RouteStudioThemeId,
  mode: RouteMetricMode,
): string {
  const stops = ROUTE_STUDIO_THEMES[themeId].metricRamps[mode];
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}
