import type { RouteMetricMode, RouteStudioThemeId } from "./types";

export type RgbTuple = [number, number, number];

export type RouteStudioTheme = {
  id: RouteStudioThemeId;
  isDark: boolean;
  defaultViewMode: "oblique3d" | "topDown2d";
  canvasBgHex: string;
  fogHex: string;
  fogDensity: number;
  terrainStopsHex: [string, string, string, string];
  minorContourHex: string;
  minorContourOpacity: number;
  majorContourHex: string;
  majorContourOpacity: number;
  routeShadowHex: string;
  routeShadowOpacity: number;
  routeUniformHex: string;
  startMarkerHex: string;
  summitMarkerHex: string;
  scrubMarkerHex: string;
  scrubRingHex: string;
  ambientLightHex: string;
  ambientLightIntensity: number;
  sunLightHex: string;
  sunLightIntensity: number;
  rimLightHex: string;
  rimLightIntensity: number;
  posterBgHex: string;
  posterSurfaceHex: string;
  posterBorderHex: string;
  posterTitleHex: string;
  posterMutedHex: string;
  posterAccentHex: string;
  profileFillTop: string;
  profileFillBottom: string;
  profileStroke: string;
  profileClimbFill: string;
  profileClimbStroke: string;
  metricRamps: Record<RouteMetricMode, string[]>;
};

export const ROUTE_STUDIO_THEMES: Record<RouteStudioThemeId, RouteStudioTheme> = {
  emeraldRidge: {
    id: "emeraldRidge",
    isDark: true,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#0B1210",
    fogHex: "#0B1210",
    fogDensity: 0.00014,
    terrainStopsHex: ["#122822", "#1E4239", "#2F6254", "#4A8A77"],
    minorContourHex: "#448B77",
    minorContourOpacity: 0.42,
    majorContourHex: "#6EE7B7",
    majorContourOpacity: 0.68,
    routeShadowHex: "#030706",
    routeShadowOpacity: 0.72,
    routeUniformHex: "#34D399",
    startMarkerHex: "#34D399",
    summitMarkerHex: "#F59E0B",
    scrubMarkerHex: "#10B981",
    scrubRingHex: "#FFFFFF",
    ambientLightHex: "#B5F2DF",
    ambientLightIntensity: 1.05,
    sunLightHex: "#F4FFF9",
    sunLightIntensity: 2.15,
    rimLightHex: "#2DD4BF",
    rimLightIntensity: 0.6,
    posterBgHex: "#0B1210",
    posterSurfaceHex: "#111C19",
    posterBorderHex: "#1F352E",
    posterTitleHex: "#F2FBF7",
    posterMutedHex: "#87A59B",
    posterAccentHex: "#34D399",
    profileFillTop: "rgba(52, 211, 153, 0.28)",
    profileFillBottom: "rgba(52, 211, 153, 0.02)",
    profileStroke: "#34D399",
    profileClimbFill: "rgba(245, 158, 11, 0.16)",
    profileClimbStroke: "#F59E0B",
    metricRamps: {
      pace: ["#38BDF8", "#2DD4BF", "#34D399", "#FACC15", "#F97316"],
      heartRate: ["#34D399", "#A3E635", "#FACC15", "#FB923C", "#F43F5E"],
      power: ["#38BDF8", "#22D3EE", "#34D399", "#FBBF24", "#FB7185"],
      grade: ["#38BDF8", "#34D399", "#D9F99D", "#F59E0B", "#EF4444"],
    },
  },
  alpinePaper: {
    id: "alpinePaper",
    isDark: false,
    defaultViewMode: "oblique3d",
    canvasBgHex: "#F6F5F0",
    fogHex: "#F6F5F0",
    fogDensity: 0.0001,
    terrainStopsHex: ["#CFCAC0", "#E0DDD3", "#EFECE4", "#FAF9F5"],
    minorContourHex: "#AEA99C",
    minorContourOpacity: 0.6,
    majorContourHex: "#6E695E",
    majorContourOpacity: 0.85,
    routeShadowHex: "#2F2C26",
    routeShadowOpacity: 0.28,
    routeUniformHex: "#059669",
    startMarkerHex: "#059669",
    summitMarkerHex: "#D9462F",
    scrubMarkerHex: "#0F172A",
    scrubRingHex: "#FFFFFF",
    ambientLightHex: "#FFFDF8",
    ambientLightIntensity: 0.92,
    sunLightHex: "#FFFFFF",
    sunLightIntensity: 1.75,
    rimLightHex: "#D6D3C7",
    rimLightIntensity: 0.35,
    posterBgHex: "#F6F5F0",
    posterSurfaceHex: "#ECEAE1",
    posterBorderHex: "#D6D2C5",
    posterTitleHex: "#171A18",
    posterMutedHex: "#626660",
    posterAccentHex: "#059669",
    profileFillTop: "rgba(5, 150, 105, 0.20)",
    profileFillBottom: "rgba(5, 150, 105, 0.02)",
    profileStroke: "#059669",
    profileClimbFill: "rgba(217, 70, 47, 0.14)",
    profileClimbStroke: "#D9462F",
    metricRamps: {
      pace: ["#0284C7", "#0D9488", "#059669", "#D97706", "#DC2626"],
      heartRate: ["#059669", "#65A30D", "#D97706", "#EA580C", "#DC2626"],
      power: ["#2563EB", "#0891B2", "#059669", "#D97706", "#E11D48"],
      grade: ["#0284C7", "#059669", "#84CC16", "#EA580C", "#B91C1C"],
    },
  },
  topoSurvey: {
    id: "topoSurvey",
    isDark: false,
    defaultViewMode: "topDown2d",
    canvasBgHex: "#F2F4EE",
    fogHex: "#F2F4EE",
    fogDensity: 0,
    terrainStopsHex: ["#DCE4D5", "#E6ECE0", "#EFF3EA", "#F7F9F4"],
    minorContourHex: "#9EB096",
    minorContourOpacity: 0.65,
    majorContourHex: "#556B50",
    majorContourOpacity: 0.88,
    routeShadowHex: "#1D2B1F",
    routeShadowOpacity: 0.22,
    routeUniformHex: "#047857",
    startMarkerHex: "#047857",
    summitMarkerHex: "#B45309",
    scrubMarkerHex: "#111827",
    scrubRingHex: "#FFFFFF",
    ambientLightHex: "#FFFFFF",
    ambientLightIntensity: 1.25,
    sunLightHex: "#FFFDF7",
    sunLightIntensity: 0.85,
    rimLightHex: "#C7D3BF",
    rimLightIntensity: 0.2,
    posterBgHex: "#F2F4EE",
    posterSurfaceHex: "#E7ECE1",
    posterBorderHex: "#C4D0BC",
    posterTitleHex: "#142018",
    posterMutedHex: "#526356",
    posterAccentHex: "#047857",
    profileFillTop: "rgba(4, 120, 87, 0.22)",
    profileFillBottom: "rgba(4, 120, 87, 0.03)",
    profileStroke: "#047857",
    profileClimbFill: "rgba(180, 83, 9, 0.14)",
    profileClimbStroke: "#B45309",
    metricRamps: {
      pace: ["#0369A1", "#0F766E", "#047857", "#B45309", "#BE123C"],
      heartRate: ["#047857", "#4D7C0F", "#B45309", "#C2410C", "#BE123C"],
      power: ["#1D4ED8", "#0E7490", "#047857", "#B45309", "#BE123C"],
      grade: ["#0369A1", "#047857", "#65A30D", "#C2410C", "#991B1B"],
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

export function sampleThemeMetricRgb(
  normalized: number | null,
  themeId: RouteStudioThemeId,
  mode: RouteMetricMode,
): RgbTuple {
  const theme = ROUTE_STUDIO_THEMES[themeId];
  if (normalized === null || !Number.isFinite(normalized)) {
    return hexToRgbTuple(theme.routeUniformHex);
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
