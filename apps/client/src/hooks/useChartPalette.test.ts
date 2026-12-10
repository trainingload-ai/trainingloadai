import {
  chartColorsByScheme,
  metricProgressColorsByScheme,
  progressColorsByScheme,
} from "@trainingloadai/design-tokens/charts";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  resolveChartColorScheme,
  useChartPalette,
} from "./useChartPalette";

const mockUseTheme = vi.fn();

vi.mock("next-themes", () => ({
  useTheme: () => mockUseTheme(),
}));

describe("useChartPalette", () => {
  it("resolves light scheme colors from chartColorsByScheme", () => {
    mockUseTheme.mockReturnValue({ resolvedTheme: "light" });

    const { result } = renderHook(() => useChartPalette());

    expect(result.current.scheme).toBe("light");
    expect(result.current.colors).toEqual(chartColorsByScheme.light);
    expect(result.current.progressColors).toEqual(progressColorsByScheme.light);
    expect(result.current.metricProgressColors).toEqual(
      metricProgressColorsByScheme.light,
    );
    expect(result.current.getMetricProgressColors("duration")).toEqual(
      metricProgressColorsByScheme.light.duration,
    );
    expect(result.current.getMetricProgressColors("heartRate")).toEqual(
      metricProgressColorsByScheme.light.cardio,
    );
    expect(result.current.getMetricProgressColors("sleep")).toEqual(
      metricProgressColorsByScheme.light.sleep,
    );
    // Large solid progress bars stay decoupled from 2px line stroke colors.
    expect(result.current.getMetricProgressColors("duration").fill).not.toBe(
      result.current.getMetricColor("duration"),
    );
    expect(result.current.getMetricColor("ctl")).toBe(
      chartColorsByScheme.light.fitness,
    );
    expect(result.current.getMetricColor("atl")).toBe(
      chartColorsByScheme.light.fatigue,
    );
    expect(result.current.getMetricColor("tsb")).toBe(
      chartColorsByScheme.light.form,
    );
  });

  it("switches to dark scheme colors when resolvedTheme is dark", () => {
    mockUseTheme.mockReturnValue({ resolvedTheme: "dark" });

    const { result } = renderHook(() => useChartPalette());

    expect(result.current.scheme).toBe("dark");
    expect(result.current.colors).toEqual(chartColorsByScheme.dark);
    expect(result.current.progressColors).toEqual(progressColorsByScheme.dark);
    expect(result.current.metricProgressColors).toEqual(
      metricProgressColorsByScheme.dark,
    );
    expect(result.current.getMetricProgressColors("power")).toEqual(
      metricProgressColorsByScheme.dark.power,
    );
    expect(result.current.getMetricProgressColors("calories")).toEqual(
      metricProgressColorsByScheme.dark.energy,
    );
    expect(result.current.getMetricProgressColors("duration")).toEqual(
      metricProgressColorsByScheme.dark.duration,
    );
    expect(result.current.getMetricProgressColors("power").fill).not.toBe(
      result.current.getMetricColor("power"),
    );
    expect(result.current.getMetricColor("ctl")).toBe(
      chartColorsByScheme.dark.fitness,
    );
    expect(result.current.getMetricColor("power")).toBe(
      tokenPalette["violet-400"],
    );
    expect(result.current.getMetricColor("calories")).toBe(
      tokenPalette["orange-400"],
    );
    expect(result.current.getMetricColor("climb")).toBe(
      tokenPalette["stone-400"],
    );
    expect(result.current.getMetricColor("heartRate")).toBe(
      tokenPalette["rose-400"],
    );
    expect(result.current.getMetricColor("weekPressure")).toBe(
      chartColorsByScheme.dark.actual,
    );
  });

  it("falls back cleanly when resolvedTheme is undefined", () => {
    expect(resolveChartColorScheme(undefined)).toBe("light");
  });
});
