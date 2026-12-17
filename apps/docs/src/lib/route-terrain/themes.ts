import type {
  RouteMetricMode,
  RouteStudioColorScheme,
  RouteStudioThemeId,
} from "./types";

export type RgbTuple = [number, number, number];

export type RouteStudioTheme = {
  id: RouteStudioThemeId;
  colorScheme: RouteStudioColorScheme;
  isDark: boolean;
  defaultViewMode: "oblique3d" | "topDown2d";
  /** Canvas & atmospheric horizon fog background color. */
  canvasBgHex: string;
  /** Terrain top surface base tone. */
  surfaceHex: string;
  /** Primary ink / contour / cel keyline color. */
  inkHex: string;
  /** Approximate number of ridge lines across the terrain grid. */
  ridgeLineCount: number;
  /** Default classic route color (when colorMode === "route"). */
  routeDefaultHex: string;
  /** Clean inner halo behind route line. */
  routeHaloHex: string;
  /** Crisp thin outer ink outline around the inner halo. */
  routeOuterInkHex: string;
  /** Start ring stroke color & fill color. */
  startStrokeHex: string;
  startFillHex: string;
  /** Summit triangle fill & outline colors. */
  summitFillHex: string;
  summitOutlineHex: string;
  /** Interactive scrub marker fill & ring colors. */
  scrubFillHex: string;
  scrubRingHex: string;
  /** Poster typography & layout tokens. */
  posterBgHex: string;
  posterBorderHex: string;
  posterTitleHex: string;
  posterMutedHex: string;
  posterAccentHex: string;
  /** Swatch preview colors for UI theme buttons. */
  swatchBgHex: string;
  swatchAccentHex: string;
  /** Refined cartographic ramps for optional FIT telemetry color modes. */
  metricRamps: Record<RouteMetricMode, string[]>;
};

export const ROUTE_STUDIO_THEME_ORDER: readonly RouteStudioThemeId[] = [
  "animeCel",
  "mangaInk",
];

const LIGHT_THEMES: Record<RouteStudioThemeId, RouteStudioTheme> = {
  animeCel: {
    id: "animeCel",
    colorScheme: "light",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#EAF2F8",
    surfaceHex: "#E6ECD9",
    inkHex: "#1E2E42",
    ridgeLineCount: 44,
    routeDefaultHex: "#F05A28",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: "#1E2E42",
    startStrokeHex: "#1E2E42",
    startFillHex: "#FFFFFF",
    summitFillHex: "#1E2E42",
    summitOutlineHex: "#FFFFFF",
    scrubFillHex: "#F05A28",
    scrubRingHex: "#FFFFFF",
    posterBgHex: "#EAF2F8",
    posterBorderHex: "#1E2E42",
    posterTitleHex: "#1E2E42",
    posterMutedHex: "#4D6278",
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
  mangaInk: {
    id: "mangaInk",
    colorScheme: "light",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#FAFAFA",
    surfaceHex: "#FFFFFF",
    inkHex: "#111318",
    ridgeLineCount: 46,
    routeDefaultHex: "#E11D48",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: "#111318",
    startStrokeHex: "#111318",
    startFillHex: "#FFFFFF",
    summitFillHex: "#111318",
    summitOutlineHex: "#FFFFFF",
    scrubFillHex: "#E11D48",
    scrubRingHex: "#FFFFFF",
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
};

const DARK_THEMES: Record<RouteStudioThemeId, RouteStudioTheme> = {
  animeCel: {
    id: "animeCel",
    colorScheme: "dark",
    isDark: true,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#0F1722",
    surfaceHex: "#54767E",
    inkHex: "#8EB2CC",
    ridgeLineCount: 44,
    routeDefaultHex: "#FF7442",
    routeHaloHex: "#F8FAFC",
    routeOuterInkHex: "#0B121D",
    startStrokeHex: "#F8FAFC",
    startFillHex: "#0F1722",
    summitFillHex: "#F8FAFC",
    summitOutlineHex: "#0F1722",
    scrubFillHex: "#FF7442",
    scrubRingHex: "#F8FAFC",
    posterBgHex: "#0F1722",
    posterBorderHex: "#334A63",
    posterTitleHex: "#F1F5F9",
    posterMutedHex: "#94A8BE",
    posterAccentHex: "#FF7442",
    swatchBgHex: "#3E5D6B",
    swatchAccentHex: "#FF7442",
    metricRamps: {
      pace: ["#60A5D0", "#5CC2AE", "#F0B654", "#FF7442"],
      heartRate: ["#5CC2A8", "#B2CF6A", "#F2B857", "#F26B5B"],
      power: ["#64A3D4", "#5CC2B5", "#F0B654", "#FA7550"],
      grade: ["#60A5D0", "#76BF8E", "#F0B654", "#F26B5B"],
    },
  },
  mangaInk: {
    id: "mangaInk",
    colorScheme: "dark",
    isDark: true,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#11151B",
    surfaceHex: "#DCE3EE",
    inkHex: "#E2E8F0",
    ridgeLineCount: 46,
    routeDefaultHex: "#FB3767",
    routeHaloHex: "#FFFFFF",
    routeOuterInkHex: "#0B0E14",
    startStrokeHex: "#F8FAFC",
    startFillHex: "#11151B",
    summitFillHex: "#F8FAFC",
    summitOutlineHex: "#11151B",
    scrubFillHex: "#FB3767",
    scrubRingHex: "#FFFFFF",
    posterBgHex: "#11151B",
    posterBorderHex: "#E2E8F0",
    posterTitleHex: "#F8FAFC",
    posterMutedHex: "#94A3B8",
    posterAccentHex: "#FB3767",
    swatchBgHex: "#1E242E",
    swatchAccentHex: "#FB3767",
    metricRamps: {
      pace: ["#60A5FA", "#4FD1C5", "#F5B942", "#FB3767"],
      heartRate: ["#4FD1B8", "#B6D957", "#F5B942", "#F85C68"],
      power: ["#64A3E8", "#4FD1C5", "#F5B942", "#FB3767"],
      grade: ["#60A5FA", "#68C78D", "#F5B942", "#FB3767"],
    },
  },
};

export const ROUTE_STUDIO_THEMES: Record<RouteStudioThemeId, RouteStudioTheme> =
  LIGHT_THEMES;

export function resolveRouteStudioTheme(
  themeId: RouteStudioThemeId,
  colorScheme: RouteStudioColorScheme = "light",
): RouteStudioTheme {
  return colorScheme === "dark" ? DARK_THEMES[themeId] : LIGHT_THEMES[themeId];
}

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
  colorScheme: RouteStudioColorScheme = "light",
): RgbTuple {
  const theme = resolveRouteStudioTheme(themeId, colorScheme);
  if (normalized === null || !Number.isFinite(normalized)) {
    return hexToRgbTuple(theme.routeDefaultHex);
  }
  return interpolateHexRamp(theme.metricRamps[mode], normalized);
}

export function buildMetricGradientCss(
  themeId: RouteStudioThemeId,
  mode: RouteMetricMode,
  colorScheme: RouteStudioColorScheme = "light",
): string {
  const stops = resolveRouteStudioTheme(themeId, colorScheme).metricRamps[mode];
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}
