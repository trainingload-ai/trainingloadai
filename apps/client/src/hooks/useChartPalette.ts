"use client";

import { useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import {
  chartColorsByScheme,
  progressColorsByScheme,
  type ProgressPalette,
} from "@trainingloadai/design-tokens/charts";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import {
  getMetricColor,
  getMetricComparisonColor,
  type ChartColorScheme,
  type ChartPalette,
} from "@/lib/chart-data-utils";

export type { ChartColorScheme, ChartPalette, ProgressPalette };

export function resolveChartColorScheme(
  resolvedTheme?: string,
  allowDomFallback = true,
): ChartColorScheme {
  if (resolvedTheme === "dark") return "dark";
  if (resolvedTheme === "light") return "light";
  if (
    allowDomFallback &&
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark")
  ) {
    return "dark";
  }
  return "light";
}

export interface UseChartPaletteResult {
  scheme: ChartColorScheme;
  colors: ChartPalette;
  /** Bright, airy progress bar fill & track tokens for status and zone bars. */
  progressColors: ProgressPalette;
  /** Neutral fill for planned/target bars (visual grammar: solid = actual, muted gray / dashed = planned). */
  plannedBarFill: string;
  /** Neutral stroke for dashed planned outlines or future slots. */
  plannedDashedStroke: string;
  getMetricColor: (metric: string) => string;
  getMetricComparisonColor: (metric: string) => string;
}

/**
 * Theme-aware chart palette hook backed by `@trainingloadai/design-tokens/charts`.
 * Avoids reading DOM `document.documentElement.classList` before hydration completes.
 */
export function useChartPalette(): UseChartPaletteResult {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const scheme = resolveChartColorScheme(resolvedTheme, mounted);

  return useMemo(
    () => ({
      scheme,
      colors: chartColorsByScheme[scheme],
      progressColors: progressColorsByScheme[scheme],
      plannedBarFill:
        scheme === "dark"
          ? tokenPalette["zinc-700"]
          : tokenPalette["zinc-300"],
      plannedDashedStroke:
        scheme === "dark"
          ? tokenPalette["zinc-500"]
          : tokenPalette["zinc-400"],
      getMetricColor: (metric: string) => getMetricColor(metric, scheme),
      getMetricComparisonColor: (metric: string) =>
        getMetricComparisonColor(metric, scheme),
    }),
    [scheme],
  );
}
