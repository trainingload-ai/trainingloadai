"use client";

import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import type { UseChartPaletteResult } from "@/hooks/useChartPalette";

const ZONE_TOKEN_MAP: Record<string, string> = {
  zone1: tokenPalette["slate-400"],
  zone2: tokenPalette["sky-400"],
  zone3: tokenPalette["green-500"],
  zone4: tokenPalette["amber-500"],
  zone5: tokenPalette["red-500"],
  zone6: tokenPalette["purple-500"],
  zone7: tokenPalette["pink-500"],
};

export function resolveMetricColorToken(
  token: string | undefined,
  chartPalette: UseChartPaletteResult,
): string {
  if (!token) return chartPalette.colors.fitness;
  if (token in ZONE_TOKEN_MAP) {
    return ZONE_TOKEN_MAP[token];
  }
  switch (token) {
    case "fitness":
      return chartPalette.colors.fitness;
    case "fatigue":
      return chartPalette.colors.fatigue;
    case "form":
      return chartPalette.colors.form;
    case "recovery":
    case "optimal":
      return chartPalette.colors.recovery;
    case "warning":
      return chartPalette.colors.warning;
    case "danger":
      return chartPalette.colors.danger;
    case "actual":
      return chartPalette.colors.actual;
    case "planned":
      return chartPalette.plannedBarFill;
    case "muted":
      return chartPalette.plannedDashedStroke;
    default:
      return chartPalette.getMetricColor(token);
  }
}

export const METRIC_AXIS_TICK_STYLE = {
  fontSize: 10,
  fill: "currentColor",
  opacity: 0.45,
};

export const METRIC_INNER_Y_TICK_STYLE = {
  ...METRIC_AXIS_TICK_STYLE,
  dy: -6,
  textAnchor: "start" as const,
};

export const METRIC_CURSOR_STYLE = {
  stroke: "currentColor",
  strokeOpacity: 0.14,
  strokeWidth: 1,
};
