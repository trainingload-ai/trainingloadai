import { describe, expect, it } from "vitest";
import {
  calculatePercentilePaceYRange,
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
