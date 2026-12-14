import { describe, expect, it } from "vitest";
import {
  chartColorsByScheme,
  metricProgressColorsByScheme,
} from "@trainingloadai/design-tokens/charts";
import {
  calculatePercentilePaceYRange,
  getMetricColor,
  getMetricProgressColors,
  getSemanticDeltaTextClass,
  getSemanticDeltaTone,
  resolvePaceAreaFillBaseline,
} from "./chart-data-utils";

describe("pace chart Y-axis range and inverted area fill", () => {
  it("clips isolated slow outliers with P2-P98 percentiles", () => {
    const normalRunPaces = Array.from({ length: 98 }, (_, index) =>
      4.5 + (index % 10) * 0.1,
    );
    const withOutliers = [...normalRunPaces, 18.5, 19.8];

    const range = calculatePercentilePaceYRange(withOutliers);
    expect(range.min).toBeGreaterThanOrEqual(4);
    expect(range.max).toBeLessThan(7);
  });

  it("enforces a readable minimum span for steady pace data", () => {
    const steady = Array.from({ length: 30 }, () => 5.0);
    const range = calculatePercentilePaceYRange(steady);

    expect(range.min).toBeLessThan(5.0);
    expect(range.max).toBeGreaterThan(5.0);
    expect(range.max - range.min).toBeGreaterThanOrEqual(0.5);
  });

  it("handles empty or invalid values safely", () => {
    expect(calculatePercentilePaceYRange([null, undefined, 0, -2])).toEqual({
      min: 0,
      max: 10,
    });
  });

  it("fills inverted pace area downward toward the slowest pace baseline", () => {
    expect(resolvePaceAreaFillBaseline(6.4, 7.0)).toBe(6.4);
    expect(resolvePaceAreaFillBaseline(undefined, 7.0)).toBe(7.0);
  });
});

describe("theme-aware metric colors and semantic delta tones", () => {
  it("resolves scheme-specific colors from chartColorsByScheme", () => {
    expect(getMetricColor("ctl", "light")).toBe(
      chartColorsByScheme.light.fitness,
    );
    expect(getMetricColor("ctl", "dark")).toBe(
      chartColorsByScheme.dark.fitness,
    );
    expect(getMetricColor("atl", "dark")).toBe(
      chartColorsByScheme.dark.fatigue,
    );
    expect(getMetricColor("tsb", "dark")).toBe(chartColorsByScheme.dark.form);
  });

  it("assigns semantic delta colors based on sign and direction", () => {
    expect(getSemanticDeltaTone(-15, { higherIsBetter: false })).toBe(
      "positive",
    );
    expect(getSemanticDeltaTone(15, { higherIsBetter: false })).toBe(
      "warning",
    );
    expect(getSemanticDeltaTone(0, { higherIsBetter: false })).toBe("neutral");
    expect(getSemanticDeltaTextClass("positive")).toBe("text-success");
    expect(getSemanticDeltaTextClass("warning")).toBe("text-warning");
    expect(getSemanticDeltaTextClass("danger")).toBe("text-destructive");
    expect(getSemanticDeltaTextClass("neutral")).toBe("text-muted-foreground");
  });

  it("resolves Scheme A calibrated metric progress colors independently of 2px chart strokes", () => {
    expect(getMetricProgressColors("duration", "light")).toEqual(
      metricProgressColorsByScheme.light.duration,
    );
    expect(getMetricProgressColors("speed", "light")).toEqual(
      metricProgressColorsByScheme.light.locomotion,
    );
    expect(getMetricProgressColors("heartRate", "light")).toEqual(
      metricProgressColorsByScheme.light.cardio,
    );
    expect(getMetricProgressColors("climb", "light")).toEqual(
      metricProgressColorsByScheme.light.terrain,
    );
    expect(getMetricProgressColors("sleep", "light")).toEqual(
      metricProgressColorsByScheme.light.sleep,
    );
    expect(getMetricProgressColors("totalVolumeKg", "dark")).toEqual(
      metricProgressColorsByScheme.dark.locomotion,
    );
    expect(getMetricProgressColors("sessions", "dark")).toEqual(
      metricProgressColorsByScheme.dark.efficiency,
    );
    expect(getMetricProgressColors("totalSets", "dark")).toEqual(
      metricProgressColorsByScheme.dark.power,
    );
    expect(getMetricProgressColors("unknownMetric", "dark")).toEqual(
      metricProgressColorsByScheme.dark.neutral,
    );
  });
});
